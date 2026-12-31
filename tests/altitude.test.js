'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {create,DT,RADIUS,sweptDistance2} = require('../src/engine.js');
const {buildings,restricted,profiles,clear3D,enters} = require('../src/airspace.js');
const {connect} = require('../src/radio.js');
const {quote} = require('../src/traffic.js');

const options = {scenario:'continuous',environment:'wind',altitude:'layers',hiveMode:'smart',
  policy:'fairDance',power:'full',count:36,target:100,autoFail:false,autoSurge:false,autoOutage:false};
const p = (x,y,z=0) => ({x,y,z});
const point = d => p(d.x,d.y,d.z);
const near = (a,b,tolerance=1e-6) => assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b);
const active = d => !d.staged && ['flight','scouting','returning','drop'].includes(d.state);

function until(s,match,timeout=120) {
  const deadline=s.time+timeout;
  while (!s.finished && s.time<deadline) {
    s.step();
    const value = match();
    if (value) return value;
  }
  assert.fail('Expected state before '+deadline+' s, stopped at '+s.time+' s with '+s.endReason);
}

function complete(s) {
  s.step(6000);
  assert.ok(s.finished && !s.stranded,s.endReason || 'incomplete');
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert.ok(s.stats.minDistance>2*RADIUS);
  assert.equal(s.stats.delivered,s.operation.target);
  const deliveries=s.events.filter(e=>e.type==='delivered');
  assert.equal(deliveries.length,s.operation.target);
  assert.equal(new Set(deliveries.map(e=>e.taskId)).size,s.operation.target);
  assert.ok(s.drones.every(d=>d.state==='failed' || d.z===0));
  assert.equal(s.net.pending+s.net.reservations.size+(s.mesh?.pending ?? 0),0);
}

test('altitude is opt-in and needs an active continuous airspace',()=>{
  assert.throws(()=>create({altitude:'layers'}),RangeError);
  assert.throws(()=>create({...options,environment:'off'}),RangeError);
  assert.throws(()=>create({...options,altitude:'high'}),RangeError);
  const s = create({drill:'weather'});
  assert.equal(s.airspace.altitude,undefined);
  assert.ok(s.drones.every(d=>!('z' in d)));
  assert.deepEqual(create({...options,altitude:'low'}).airspace.levels,[16]);
  assert.deepEqual(create({drill:'altitude',count:4,altitude:'off'}).airspace.levels,[16,32,48]);
});

test('roof clearance applies to the entire segment, including ascent and oblique shortcuts',()=>{
  const a=p(260,230), b=p(375,230);
  assert.ok(!clear3D(a,b));
  assert.ok(!clear3D({...a,z:25.999},{...b,z:25.999}));
  assert.ok(clear3D({...a,z:26},{...b,z:26}));
  assert.ok(!clear3D(p(310,230,32),p(310,230,15)));
  assert.ok(clear3D(p(310,230,32),p(310,230,26)));
  assert.ok(!clear3D(a,p(375,230,32)));
  assert.ok(!clear3D(p(375,230,32),a));
  assert.ok(clear3D(p(250,230,25),p(375,230,32)));
  assert.ok(!clear3D(p(530,300,500),p(640,300,500),restricted));
  assert.ok(!clear3D(p(75,160,-1),p(75,160,0)));
  assert.ok(!clear3D(p(75,160,NaN),p(75,160,32)));
  assert.ok(!enters(p(272,206,32),p(312,206,32),buildings[0]));
  assert.ok(enters(p(272,220,32),p(314,220,32),buildings[0]));
  assert.ok(!enters(p(314,220,32),p(350,220,32),buildings[0]));
});

test('available layers clear B1 and B2, while B3 and a closed R1 always require a detour',()=>{
  for (const [y,first,detour] of [[230,32,false],[165,48,false],[430,16,true],[300,16,true]]) {
    const tracks = profiles(p(255,y),p(y===230 ? 390 : 690,y),restricted,[16,32,48]);
    assert.equal(tracks.length,3);
    assert.equal(tracks[0].level,first);
    assert.equal(tracks[0].detour,detour);
    for (const {path} of tracks) {
      assert.equal(path[0].z,0);
      assert.equal(path.at(-1).z,0);
      for (let i=1;i<path.length;i++) {
        const a=path[i-1],b=path[i];
        assert.ok(a.z===b.z || (a.x===b.x && a.y===b.y));
        assert.ok(clear3D(a,b,restricted));
      }
    }
  }
  assert.deepEqual(profiles(p(200,230),p(302,230),buildings,[16,32,48]),[]);
});

test('head-on horizontal traffic can cross in separate layers but vertical paths also conflict',()=>{
  const a=p(0,0,16),b=p(0,0,32);
  assert.equal(sweptDistance2(a,b,p(0,0,16),p(0,0,-16)),0);
  assert.equal(sweptDistance2(a,p(16,0,32),p(16,0),p(-16,0)),16**2);
  assert.equal(sweptDistance2(a,p(16,0,16),p(16,0),p(-16,0)),0);
  const station = {id:0,...p(0,0)};
  assert.equal(connect([{id:1,...p(3,0,4)}],[station],5).connected,1);
  assert.equal(connect([{id:1,...p(3,0,4.01)}],[station],5).connected,0);
});

test('a calm, low flight budgets both vertical legs and the cruise surcharge',()=>{
  const s = create({...options,count:12,target:24,altitude:'low',environment:'clear'});
  const estimate = quote(s,p(80,150),p(152,150));
  near(estimate.seconds,4);
  near(estimate.cost,16/12+72*1.02/24+16/48);
  complete(s);
  const a=s.airspace;
  near(a.climb,a.descent);
  near(a.verticalEnergy,a.climb/12+a.descent/48);
  near(a.energy,(a.distance-a.climb-a.descent)*1.02/24+a.verticalEnergy+24);
  assert.equal(a.peakAltitude,16);
  assert.equal(a.overflights,0);
});

test('3D drill has simultaneous layers, real vertical separation, and repeatable motion',()=>{
  const s=create({drill:'altitude'}), a=s.airspace;
  let simultaneous=false,crossing=false,up=0,down=0,length=0,spent=0;
  const before=s.drones.map(d=>({...point(d),battery:d.battery}));
  while (!s.finished && s.time<360) {
    const blocks=a.closed ? restricted : buildings;
    s.step();
    const airborne=[];
    const levels=new Set();
    for (const d of s.drones) {
      const prev=before[d.id-1];
      const dz=d.z-prev.z, horizontal=Math.hypot(d.x-prev.x,d.y-prev.y);
      if (horizontal || dz) {
        assert.ok(clear3D(prev,d,blocks));
        assert.ok(Math.abs(dz)<=16*DT+1e-9);
        if (horizontal>1e-8) {
          near(dz,0);
          assert.ok(a.levels.includes(d.z));
          levels.add(d.z);
        }
        up+=Math.max(0,dz);
        down+=Math.max(0,-dz);
        length+=Math.hypot(horizontal,dz);
      }
      spent+=Math.max(0,prev.battery-d.battery);
      assert.ok(d.battery>=s.net.reserve);
      if (active(d)) {
        for (const b of airborne) {
          const xy=(d.x-b.x)**2+(d.y-b.y)**2;
          if (xy<(2*RADIUS)**2) {
            crossing=true;
            assert.ok(xy+(d.z-b.z)**2>(2*RADIUS)**2);
          }
        }
        airborne.push(d);
      }
      prev.x=d.x; prev.y=d.y; prev.z=d.z; prev.battery=d.battery;
    }
    if (levels.size===3) simultaneous=true;
  }
  assert.ok(s.finished && simultaneous && crossing);
  complete(s);
  near(up,a.climb);
  near(down,a.descent);
  near(length,a.distance);
  near(spent,a.energy);
  near(a.verticalEnergy,up/12+down/48);
  assert.equal(a.peakAltitude,48);
  const passes=s.events.filter(e=>e.type==='overflight');
  assert.equal(passes.length,a.overflights);
  assert.deepEqual(new Set(passes.map(e=>e.buildingId)),new Set(['B1','B2']));
  assert.ok(passes.every(e=>e.level>=e.height+8));
  assert.deepEqual(s.events.filter(e=>['zoneClosed','zoneOpened'].includes(e.type)).map(e=>[e.time,e.amount]),
    [[18,4],[45,5]]);
  const batch=create({drill:'altitude'});
  complete(batch);
  assert.deepEqual([batch.time,batch.airspace,batch.events],[s.time,a,s.events]);
});

for (const phase of ['climb','roof','descent']) {
  test('a carrier failed during '+phase+' is replaced at the exact x, y and z of its pod',()=>{
    const s=create(options);
    const d=until(s,()=>s.drones.find(d=>d.state==='flight' && d.leg==='deliver' && d.z>0 &&
      (phase==='climb' ? d.vz>0 : phase==='descent' ? d.vz<0 :
        s.airspace.buildings.some(b=>d.x>b.x && d.x<b.x+b.w && d.y>b.y && d.y<b.y+b.h))));
    const location=point(d), task=s.tasks[d.taskId-1];
    assert.ok(s.fail(d.id));
    assert.deepEqual(task.pickup,location);
    const event=until(s,()=>s.events.find(e=>e.type==='pickup' && e.taskId===task.id));
    assert.deepEqual(event.position,location);
    assert.deepEqual(point(s.drones[event.robotId-1]),location);
    assert.notEqual(event.robotId,d.id);
    complete(s);
    assert.deepEqual(point(d),location);
    assert.equal(s.stats.recovered,1);
  });
}

test('an occupied R1 cannot close over a flight or its released pod',()=>{
  const s=create(options);
  const d=until(s,()=>s.drones.find(d=>d.state==='flight' && d.z>0 && !clear3D(d,d,restricted)));
  const original=d.itinerary;
  assert.equal(s.setRestriction(true),false);
  assert.equal(d.itinerary,original);
  assert.ok(s.fail(d.id));
  assert.equal(s.setRestriction(true),false);
  assert.equal(s.airspace.lastError,'occupied');
  assert.ok(!s.airspace.closed);
  complete(s);
});

test('adaptive mode uses more than one layer while avoiding unproductive climbs in the reference fleet',()=>{
  const s=create({...options,power:'mixed',autoOutage:true,autoSurge:true,altitude:'adaptive'});
  s.step(18);
  assert.ok(s.setRestriction(true));
  s.step(27);
  assert.ok(s.setRestriction(false));
  complete(s);
  assert.ok(s.airspace.levelCounts[1]>0);
  const first=create({drill:'altitude'});
  complete(first);
  assert.ok(s.airspace.verticalEnergy<first.airspace.verticalEnergy);
  assert.ok(s.time<first.time);
});

test('a partition, a closed hub and an extra request reconcile after altitude changes',()=>{
  const s=create({...options,autoFail:true,autoSurge:true,autoOutage:true,power:'mixed'});
  s.step(12);
  assert.ok(s.setPartition(true));
  s.step(4);
  assert.ok(s.setHub(2,false));
  assert.ok(s.setRestriction(true));
  s.step(60);
  assert.ok(s.setHub(2,true));
  assert.ok(s.setRestriction(false));
  s.addNeed('C',3);
  s.step(50);
  assert.ok(s.setPartition(false));
  complete(s);
  assert.equal(s.stats.delivered,103);
  assert.ok(s.mesh.replicas.every(r=>r.delivered===103));
});
