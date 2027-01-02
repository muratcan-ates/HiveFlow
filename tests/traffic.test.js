'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {create,DT,RADIUS} = require('../src/engine.js');
const geo = require('../src/airspace.js');
const traffic = require('../src/traffic.js');
const network = require('../src/network.js');

const config = {scenario:'continuous',hiveMode:'smart',environment:'wind',policy:'fairDance',
  count:36,target:100,ports:12,power:'full',autoFail:false,autoOutage:false,autoSurge:false};
const meters = s => [s.time,s.airspace.distance,s.airspace.energy,s.airspace.rerouted];
const snapshot = s => JSON.stringify([meters(s),s.drones,s.tasks,s.hubs,s.operation,s.mesh,s.stats,
  s.airspace.closed,[...s.net.routes],[...s.net.reservations]]);
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);

function finish(s) {
  s.step(3000);
  assert.ok(s.finished && !s.stranded,s.endReason || 'incomplete');
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert.ok(s.stats.minDistance>2*RADIUS);
  const events = s.events.filter(e=>e.type==='delivered');
  assert.equal(events.length,s.operation.target);
  assert.equal(new Set(events.map(e=>e.taskId)).size,s.operation.target);
  assert.equal(s.stats.delivered,s.operation.target);
  assert.equal(s.net.pending+s.net.reservations.size+(s.mesh?.pending || 0),0);
  assert.equal(s.operation.sorties,s.events.filter(e=>e.type==='sortie').length);
  if (s.hubs) assert.equal(s.operation.sorties,s.hubs.reduce((n,h)=>n+h.departures,0));
}

test('environment is opt-in, bounded to continuous operations, and isolated between runs',()=>{
  const legacy = create({scenario:'continuous'});
  assert.equal(legacy.airspace,undefined);
  assert.equal(legacy.setRestriction,undefined);
  assert.throws(()=>create({environment:'wind'}),RangeError);
  assert.throws(()=>create({...config,environment:'storm'}),RangeError);
  const s = create(config);
  assert.throws(()=>{s.airspace.wind.x=9;},TypeError);
  for (const bad of [1,null,'true',false]) assert.equal(s.setRestriction(bad),false);
  assert.ok(s.setRestriction(true));
  assert.equal(create(config).airspace.closed,false);
  assert.equal(s.setRestriction(true),false);
});

test('weather drill respects every swept segment and battery debit, regardless of time batching',()=>{
  const s = create({drill:'weather'});
  const before = s.drones.map(d=>({x:d.x,y:d.y,battery:d.battery}));
  let length=0,energy=0;
  for (let frame=0;frame<9000 && !s.finished;frame++) {
    const blocks = s.airspace.closed ? geo.restricted : geo.buildings;
    s.step();
    for (const d of s.drones) {
      const p = before[d.id-1];
      const step = Math.hypot(d.x-p.x,d.y-p.y);
      if (step>0) {
        assert.ok(step<=2.5+1e-9);
        assert.ok(geo.clear(p,d,blocks));
      }
      assert.ok(d.battery>=s.net.reserve);
      length += step;
      energy += Math.max(0,p.battery-d.battery);
      p.x=d.x; p.y=d.y; p.battery=d.battery;
    }
  }
  assert.ok(s.finished);
  finish(s);
  close(length,s.airspace.distance);
  close(energy,s.airspace.energy);
  assert.deepEqual(s.events.filter(e=>e.type==='zoneClosed' || e.type==='zoneOpened')
    .map(e=>[e.time,e.type,e.amount]),[[17,'zoneClosed',7],[55,'zoneOpened',5]]);
  assert.equal(s.airspace.rerouted,12);
  assert.equal(s.events.filter(e=>e.type==='rerouted').length,12);
  assert.equal(s.setRestriction(true),false);
  const batch = create({drill:'weather',environment:'off',count:4});
  finish(batch);
  assert.deepEqual(meters(batch),meters(s));
  assert.deepEqual(batch.events,s.events);
});

test('wind changes at the exact boundary, and phase and crosswind affect the energy forecast',()=>{
  const s = create(config);
  const a = {x:100,y:200}, b = {x:220,y:200};
  const east = traffic.quote(s,a,b), west = traffic.quote(s,b,a);
  close(east.cost,120/24*36/(Math.sqrt(36**2-1)-4));
  assert.ok(east.seconds>west.seconds && east.cost>west.cost);
  s.step(8-DT);
  assert.deepEqual(s.airspace.wind,{x:-4,y:1});
  s.step();
  assert.deepEqual(s.airspace.wind,{x:2,y:-3});
  assert.ok(traffic.quote(s,a,b).cost<traffic.quote(s,b,a).cost);
});

test('calm air accounts for actual detours and one battery point per completed drop',()=>{
  for (const environment of ['clear','urban']) {
    const s = create({...config,count:12,target:24,hiveMode:'single',environment});
    finish(s);
    assert.equal(s.airspace.detours>0,environment==='urban');
    close(s.airspace.energy,s.airspace.distance/24+24);
  }
});

test('rejected restrictions conserve pending work, positions, charge and exact timings',()=>{
  const s = create({...config,target:24});
  const scout = s.drones[1], charge = scout.battery;
  scout.battery=s.net.reserve+1;
  const prev=snapshot(s);
  assert.equal(s.setRestriction(true),false);
  assert.equal(s.airspace.lastError,'energy');
  assert.equal(snapshot(s),prev);
  scout.battery=charge;
  s.step(16.5);
  const before=snapshot(s);
  assert.equal(s.setRestriction(true),false);
  assert.equal(s.airspace.lastError,'traffic');
  assert.equal(snapshot(s),before);
  s.step(5.5);
  assert.ok(s.setRestriction(true));
  assert.equal(s.airspace.lastError,null);
  finish(s);
});

test('a stranded pod inside R1 prevents closure until a real pickup',()=>{
  const s = create(config);
  let d;
  for (let tick=0;!d && tick<1200;tick++) {
    s.step();
    d=s.drones.find(r=>r.state==='flight' && !r.staged && !geo.clear(r,r,geo.restricted));
  }
  assert.ok(d);
  const task = s.tasks[d.taskId-1];
  assert.equal(s.setRestriction(true),false);
  assert.ok(s.fail(d.id));
  assert.deepEqual(task.pickup,{x:d.x,y:d.y});
  assert.equal(s.setRestriction(true),false);
  assert.equal(s.airspace.lastError,'occupied');
  finish(s);
  assert.equal(task.pickup,null);
  assert.equal(s.stats.recovered,1);
});

test('a detour can make a recovery round trip unaffordable even if the straight path fits',()=>{
  const s = create({...config,environment:'urban'});
  const d = {id:4,x:220,y:232,home:{x:220,y:232},battery:23};
  const task = {pickup:{x:360,y:232},slot:{x:380,y:232}};
  assert.ok(network.canLaunch(d,task));
  assert.equal(network.canLaunch(d,task,s),false);
  d.battery=30;
  assert.ok(network.canLaunch(d,task,s));
});

test('an unsafe hub diversion does not leave a half-closed hive or stop the operation',()=>{
  const s = create(config);
  assert.ok(s.setRestriction(true));
  s.step(40+19*DT);
  assert.ok(s.drones.some(d=>d.state==='returning' && d.hubId===2));
  const before = snapshot(s);
  assert.equal(s.setHub(2,false),false);
  assert.equal(s.events.at(-1).type,'hubRejected');
  assert.equal(s.airspace.lastError,'traffic');
  assert.equal(snapshot(s),before);
  assert.ok(!s.finished);
  finish(s);
});

test('a grounded reservation cancels cleanly on closure or failure without a phantom sortie',()=>{
  for (const fail of [false,true]) {
    const s = create(config);
    s.step(17);
    const d=s.drones[10];
    assert.ok(d.staged && d.pendingDeparture && d.hubId===2);
    const t=s.tasks[d.taskId-1];
    assert.ok(fail ? s.fail(d.id) : s.setHub(2,false));
    assert.equal(d.state,fail ? 'failed' : 'parked');
    assert.equal(t.status,'waiting');
    assert.equal(t.owner,null);
    assert.equal(t.pickup,null);
    assert.equal(d.itinerary,null);
    finish(s);
    assert.equal(s.operation.sorties,100);
    assert.equal(s.operation.returns,100);
    assert.equal(s.stats.recovered,0);
  }
});

test('airspace, a radio partition, a failed carrier and extra demand reconcile exactly once',()=>{
  const s = create({...config,autoFail:true,power:'mixed',autoOutage:true,autoSurge:true});
  s.step(12);
  assert.ok(s.setPartition(true));
  assert.ok(s.setRestriction(true));
  s.step(43);
  assert.ok(s.setRestriction(false));
  s.addNeed('C',3);
  s.step(95);
  assert.ok(s.setPartition(false));
  finish(s);
  assert.equal(s.stats.delivered,103);
  assert.equal(s.stats.recovered,1);
  assert.equal(s.stats.failed,1);
  assert.ok(s.mesh.replicas.every(r=>r.delivered===103));
});
