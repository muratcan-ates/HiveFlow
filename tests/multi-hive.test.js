'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, RADIUS, DT } = require('../src/engine.js');

const mission = (options={}) => create({
  scenario:'continuous', hiveMode:'smart', count:12, target:30, power:'full',
  autoFail:false, autoOutage:false, autoSurge:false, ...options,
});
const events = (s,type) => s.events.filter(e => e.type === type);
const pose = s => s.drones.map(d => [d.x,d.y,d.battery]);
function until(s,predicate) {
  const cutoff = s.time+100;
  while (!predicate() && !s.finished && s.time < cutoff) s.step(DT);
  assert.ok(predicate(),'transition not observed at '+s.time);
}
function complete(s) {
  s.step(3000);
  assert.ok(s.finished && !s.stranded,s.endReason || 'stalled');
  assert.equal(s.stats.collisions,0);
  assert.ok(s.stats.minDistance > 2*RADIUS);
  assert.equal(s.net.pending+s.net.reservations.size+s.discovery.pending,0);
  const jobs = events(s,'delivered').map(e => e.taskId);
  assert.equal(jobs.length,s.operation.target);
  assert.equal(new Set(jobs).size,s.operation.target);
  assert.equal(s.stats.delivered,s.hubs.reduce((n,h)=>n+h.delivered,0));
  assert.ok(s.tasks.every(t => t.status === 'delivered'));
  assert.ok(s.drones.every(d => d.battery >= s.net.reserve));
}

test('multi-hive settings are opt-in, scoped to continuous service and preserve total ports', () => {
  const single = create({scenario:'continuous',ports:1});
  assert.equal(single.hiveMode,'single');
  assert.equal(single.setHub,undefined);
  assert.throws(()=>mission({ports:2}),RangeError);
  assert.throws(()=>mission({scenario:'discovery'}),RangeError);
  assert.throws(()=>mission({hiveMode:'bad'}),RangeError);
  const s = mission({ports:4,count:100,hiveMode:'nearest'});
  assert.deepEqual(s.hubs.map(h=>h.ports),[2,1,1]);
  assert.equal(new Set(s.drones.slice(3).map(d=>JSON.stringify(d.home))).size,97);
  assert.deepEqual(s.hubs.map(h=>s.drones.filter(d=>d.hubId===h.id).length),[33,32,32]);
  assert.ok(s.drones.slice(0,3).every(d=>!d.hubId && d.role==='scout'));
});

test('only online stations route messages and the last active hive cannot close', () => {
  const s = mission({ports:4});
  assert.ok(s.setHub(1,false));
  assert.ok(s.setHub(2,false));
  const snapshot = JSON.stringify([s.hubs,s.drones,s.events]);
  for (const args of [[0,true],[1,false],[2,'true'],[3,false],[3,true],['1',true],[4,false]]) {
    assert.equal(s.setHub(...args),false);
  }
  assert.equal(JSON.stringify([s.hubs,s.drones,s.events]),snapshot);
  assert.equal(s.operation.activePorts,1);
  assert.ok(s.net.routes.size);
  for (const route of s.net.routes.values()) {
    const root = s.net.stations[-route[0]];
    assert.ok(!root.hubId || root.hubId === 3);
    assert.ok(route.slice(1).every(id=>s.drones[id-1].state !== 'parked'));
  }
  assert.ok(s.setHub(1,true));
  assert.equal(s.operation.activePorts,3);
});

test('the K2 drill preserves six job IDs, dispatches all before reopening and replays identically', () => {
  const s = create({drill:'hub',ports:1,count:4});
  s.step(15);
  const lost = s.tasks.filter(t=>t.displacedFrom===2);
  assert.equal(lost.length,6);
  assert.ok(lost.every(t=>t.owner===null && t.status==='waiting'));
  assert.equal(s.operation.reassigned,0);
  assert.equal(s.operation.activePorts,8);
  assert.equal(s.hubs[1].parked.length,11);
  s.step(89);
  const transfers = events(s,'reassigned');
  assert.deepEqual(new Set(transfers.map(e=>e.taskId)),new Set(lost.map(t=>t.id)));
  assert.deepEqual(transfers.map(e=>e.hubId).sort(),[1,1,1,1,3,3]);
  assert.ok(transfers.every(e=>e.previousHubId===2 && e.time < 105));
  assert.equal(s.operation.reassigned,6);
  s.step(1);
  assert.equal(s.operation.activePorts,12);
  assert.equal(s.hubs[1].parked.length,0);
  complete(s);
  assert.equal(s.stats.failed,0);
  assert.equal(s.setHub(1,false),false);
  const replay = create({drill:'hub'});
  complete(replay);
  assert.deepEqual(replay.events,s.events);
});

test('charging resumes once, without losing time waiting before and during the outage', () => {
  const s = mission({power:'limited',ports:3});
  const h = s.hubs[1];
  s.step(7);
  const charge = s.drones[4].battery;
  assert.deepEqual(h.docks,[5]);
  assert.deepEqual(h.queue,[8,11]);
  s.setHub(2,false);
  s.step(1);
  assert.equal(s.drones[4].battery,charge);
  assert.deepEqual(h.parked,[5,8,11]);
  assert.equal(h.docks.length+h.queue.length,0);
  s.setHub(2,true);
  s.step(5);
  assert.deepEqual(events(s,'chargeResumed').map(e=>e.robotId),[5]);
  const starts = events(s,'charging').filter(e=>e.hubId===2);
  assert.deepEqual(starts.map(e=>e.robotId),[5,8]);
  assert.equal(starts[1].wait,starts[1].time);
  assert.equal(s.operation.started,6);
  assert.equal(s.operation.waitTotal,27);
  complete(s);
  assert.equal(s.operation.started,s.operation.cycles);
});

test('a failed parked robot cannot restart when the station opens', () => {
  const s = mission({power:'limited',ports:3});
  s.step(2);
  s.setHub(2,false);
  assert.ok(s.fail(5));
  s.step(1);
  s.setHub(2,true);
  assert.equal(s.drones[4].state,'failed');
  assert.deepEqual(s.hubs[1].docks,[8]);
  assert.deepEqual(s.hubs[1].queue,[11]);
  complete(s);
});

test('an airborne pod keeps its owner, redirects keep position, energy and distinct pads', () => {
  const s = mission();
  s.step(18);
  const d = s.drones.find(d=>d.state==='flight');
  const origin = d.hubId, task = s.tasks[d.taskId-1];
  const start = pose(s);
  s.setHub(origin,false);
  assert.equal(task.owner,d.id);
  assert.deepEqual(pose(s),start);
  until(s,()=>d.state==='returning');
  assert.notEqual(d.hubId,origin);
  assert.equal(task.status,'delivered');
  assert.equal(task.hubId,origin);
  assert.equal(task.owner,d.id);
  s.setHub(origin,true);
  s.step(3);
  const closed = d.hubId, before = pose(s), n = s.operation.diversions;
  assert.equal(d.state,'returning');
  s.setHub(closed,false);
  assert.deepEqual(pose(s),before);
  assert.ok(s.operation.diversions>n);
  assert.notEqual(d.hubId,closed);
  const group = s.drones.filter(r=>r.state==='returning');
  assert.ok(group.every(r=>r.hubId!==closed && r.returnFrom.x===r.x && r.returnFrom.y===r.y));
  assert.equal(new Set(group.map(r=>JSON.stringify(r.home))).size,group.length);
  s.step(DT);
  for (const r of group) {
    const [x,y,power] = before[r.id-1];
    const length = Math.hypot(r.x-x,r.y-y);
    assert.ok(length<=75*DT+1e-8);
    assert.ok(Math.abs(r.battery-power+length/24)<1e-8);
  }
  s.setHub(closed,true);
  complete(s);
});

test('closing the assigned recovery station preserves the pickup and releases the reservation', () => {
  const s = mission();
  s.step(18);
  const d = s.drones.find(d=>d.state==='flight'), task = s.tasks[d.taskId-1];
  assert.ok(s.fail(d.id));
  const pickup = {...task.pickup};
  until(s,()=>s.drones.some(r=>r.queue.length));
  const rescuer = s.drones.find(r=>r.queue.length);
  assert.ok(s.setHub(rescuer.hubId,false));
  assert.equal(task.owner,null);
  assert.equal(task.status,'open');
  assert.deepEqual(task.pickup,pickup);
  assert.ok(s.net.requests.has(task.id));
  assert.ok(!s.net.reservations.has(rescuer.id));
  complete(s);
  assert.equal(s.stats.recovered,1);
  assert.equal(s.operation.reassigned,1);
});

test('lack of a live carrier and lack of a reachable pad are explicit, separate failures', () => {
  const solo = mission({count:4,target:12});
  solo.step(15);
  solo.setHub(1,false);
  solo.step(10);
  assert.ok(solo.stranded);
  assert.equal(solo.endReason,'hubOffline');
  const s = mission({ports:3});
  s.step(42);
  let previous;
  for (let i=0;i<100 && !s.finished;i++) {
    const d = s.drones.find(r=>r.state==='returning');
    if (d) {
      if (previous) s.setHub(previous,true);
      previous = d.hubId;
      s.setHub(previous,false);
    }
    s.step(4);
  }
  assert.ok(s.stranded);
  assert.equal(s.endReason,'noHub');
  assert.equal(s.stats.failed+s.stats.collisions,0);
  assert.ok(s.drones.every(d=>d.battery>=s.net.reserve));
});
