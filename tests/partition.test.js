'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, DT, RADIUS } = require('../src/engine.js');
const { domain } = require('../src/mesh.js');

const createRun = (options={}) => create({
  scenario:'continuous', hiveMode:'smart', count:12, target:30, power:'full',
  autoFail:false, autoOutage:false, autoSurge:false, ...options,
});
const events = (s,type) => s.events.filter(e=>e.type===type);
const row = (s,hubId,taskId) => s.mesh.rows(hubId).find(t=>t.taskId===taskId);
const pose = s => s.drones.map(d=>[d.id,d.x,d.y,d.battery,d.state,d.taskId]);
function until(s,predicate) {
  const stop = s.time+150;
  while (!predicate() && !s.finished && !s.mesh.awaiting && s.time<stop) s.step(DT);
  assert.ok(predicate(),'transition not observed at '+s.time);
}
function checkRadios(s) {
  assert.ok(s.mesh.split);
  for (const [id,path] of s.net.routes) {
    const home = domain(s.drones[id-1]);
    assert.equal(domain(s.net.stations[-path[0]]),home);
    assert.ok(s.hubs[home-1].online);
    for (const member of path.slice(1)) assert.equal(domain(s.drones[member-1]),home);
  }
}
function finish(s) {
  s.step(4000);
  assert.ok(s.finished && !s.stranded,s.endReason || 'unfinished');
  assert.equal(s.stats.delivered,s.operation.target);
  assert.equal(s.net.pending+s.net.reservations.size+s.mesh.pending,0);
  assert.equal(s.mesh.epoch,s.mesh.merges);
  assert.equal(s.stats.collisions,0);
  assert.ok(s.stats.minDistance>2*RADIUS);
  const drops = events(s,'delivered');
  assert.equal(new Set(drops.map(e=>e.taskId)).size,s.operation.target);
  assert.equal(drops.length,s.operation.target);
  for (const r of s.mesh.replicas) assert.equal(r.delivered,s.operation.target);
}

test('partition drill isolates reports, keeps recovery local and reconciles during flight', () => {
  const s = create({drill:'partition',count:4,autoFail:false,ports:1});
  s.step(12);
  assert.ok(s.mesh.split);
  assert.equal(s.mesh.epoch,1);
  assert.equal(s.net.blackout,false);
  assert.equal(events(s,'split')[0].amount,90);
  s.step(13);
  assert.deepEqual(s.mesh.replicas.map(r=>r.known),[90,90,100]);
  assert.equal(row(s,1,91),undefined);
  assert.equal(row(s,2,91),undefined);
  assert.equal(row(s,3,91).authority,3);
  const failed = events(s,'failed')[0];
  assert.equal(row(s,1,failed.taskId).status,'open');
  assert.equal(row(s,2,failed.taskId).status,'waiting');
  assert.equal(s.mesh.pending,21);
  checkRadios(s);
  s.step(124);
  const handover = events(s,'handover')[0];
  assert.equal(handover.taskId,failed.taskId);
  assert.equal(row(s,1,failed.taskId).owner,handover.robotId);
  assert.equal(row(s,1,failed.taskId).status,'delivered');
  assert.deepEqual(s.mesh.replicas.map(r=>r.delivered),[11,11,0]);
  assert.equal(s.mesh.localAssigned,34);
  assert.equal(s.mesh.localDelivered,22);
  assert.equal(s.mesh.pending,43);
  assert.deepEqual(events(s,'localWave').map(e=>e.hubId),[1,2,3]);
  const flights = s.drones.filter(d=>d.state==='flight').map(d=>[d.id,d.taskId]);
  assert.ok(flights.length);
  s.step(1);
  assert.ok(!s.mesh.split);
  assert.equal(s.mesh.merged,43);
  assert.equal(s.mesh.pending,0);
  assert.deepEqual(s.mesh.replicas.map(r=>[r.known,r.delivered]),[[100,22],[100,22],[100,22]]);
  for (const [id,taskId] of flights) assert.equal(s.tasks[taskId-1].owner,id);
  finish(s);
  const replay = create({drill:'partition'});
  finish(replay);
  assert.deepEqual(replay.events,s.events);
});

test('station tickets survive a different report order and a muted scout', () => {
  function read(muted) {
    const s = createRun();
    s.mute(muted,true);
    s.setPartition(true);
    s.step(13);
    const missing = s.mesh.replicas[muted-1];
    assert.equal(missing.known,0);
    s.mute(muted,false);
    s.step(1);
    const tickets = [];
    for (const h of s.mesh.replicas) {
      const rows = s.mesh.rows(h.hubId);
      assert.equal(rows.length,10);
      assert.ok(rows.every(t=>t.authority===h.hubId));
      for (const t of rows) {
        assert.equal(t.ticket,s.tasks[t.taskId-1].ticket);
        assert.equal((t.ticket-1)%3,h.hubId-1);
        tickets.push([t.target,t.ticket]);
      }
    }
    assert.equal(new Set(tickets.map(t=>t[1])).size,30);
    s.setPartition(false);
    assert.equal(s.mesh.merged,30);
    finish(s);
    return [s.tasks[0].target,tickets];
  }
  const [first,a] = read(1), [other,b] = read(2);
  assert.notEqual(first,other);
  assert.deepEqual(a,b);
});

test('each short outage starts with the next eligible hive rather than restarting the rotation', () => {
  const s = createRun();
  s.step(12);
  s.setPartition(true);
  s.step(5);
  s.setPartition(false);
  s.step(1);
  s.setPartition(true);
  s.step(85);
  assert.deepEqual(events(s,'localWave').map(e=>[e.epoch,e.hubId]),[[1,1],[2,2],[2,3]]);
  const pending = s.mesh.pending, previous = s.mesh.merged;
  s.setPartition(false);
  assert.equal(s.mesh.merged,previous+pending);
  finish(s);
});

test('a cut discards pending bids and remote reservations without moving the pickup', () => {
  const s = createRun();
  s.step(18);
  const victim = s.drones.find(d=>d.state==='flight');
  const job = s.tasks[victim.taskId-1];
  s.fail(victim.id);
  until(s,()=>s.net.reservations.size);
  const req = s.net.requests.get(job.id);
  assert.ok([...req.round.paths.keys()].some(id=>s.drones[id-1].hubId!==victim.hubId));
  const pickup = {...job.pickup}, before = pose(s);
  s.setPartition(true);
  assert.deepEqual(pose(s),before);
  assert.equal(s.net.reservations.size,0);
  assert.equal(req.round,null);
  s.step(DT);
  assert.ok(req.round.paths.size);
  for (const id of req.round.paths.keys()) assert.equal(s.drones[id-1].hubId,victim.hubId);
  until(s,()=>job.status==='queued');
  assert.equal(s.drones[job.owner-1].hubId,victim.hubId);
  assert.deepEqual(job.pickup,pickup);
  s.setPartition(false);
  finish(s);
  assert.equal(s.stats.recovered,1);
});

test('a closed hive retains authority for interrupted loads until the next merge', () => {
  const s = createRun();
  s.step(12);
  s.setPartition(true);
  s.step(3);
  const jobs = s.tasks.filter(t=>t.status==='loading');
  assert.equal(jobs.length,3);
  assert.ok(jobs.every(t=>t.hubId===1));
  s.setHub(1,false);
  s.step(120000);
  assert.ok(s.mesh.awaiting && !s.finished);
  assert.equal(s.stats.delivered,20);
  assert.ok(jobs.every(t=>t.status==='waiting' && t.owner===null));
  assert.equal(s.operation.reassigned,0);
  checkRadios(s);
  const paused = s.time;
  s.step(25);
  assert.equal(s.time,paused);
  s.setPartition(false);
  s.step(DT);
  assert.equal(s.time,paused+DT);
  assert.equal(s.operation.reassigned,3);
  assert.ok(jobs.every(t=>t.hubId!==1));
  finish(s);
});

test('a diversion updates radio domains on the exact tick when the destination changes', () => {
  const s = createRun({target:100});
  s.step(18);
  s.setPartition(true);
  s.setHub(2,false);
  until(s,()=>s.operation.diversions>0);
  checkRadios(s);
  s.setHub(2,true);
  s.setPartition(false);
  finish(s);
});

test('all deliveries can finish locally, wait for sync and take new demand without duplication', () => {
  const s = createRun({target:12});
  s.setPartition(true);
  s.step(120000);
  assert.ok(s.mesh.awaiting && !s.finished);
  assert.equal(s.mesh.localDelivered,12);
  assert.equal(s.mesh.pending,12);
  assert.ok(s.addNeed('B',2));
  assert.ok(!s.mesh.awaiting);
  s.step(120000);
  assert.ok(s.mesh.awaiting);
  assert.equal(s.mesh.localDelivered,14);
  assert.deepEqual(s.mesh.replicas.map(r=>r.known),[4,6,4]);
  assert.equal(events(s,'syncWait').length,2);
  s.setPartition(false);
  assert.equal(s.mesh.merged,14);
  finish(s);
});

test('repeated or invalid toggles cannot fork a new epoch or reapply a merge', () => {
  assert.equal(create({scenario:'continuous'}).setPartition,undefined);
  const s = createRun();
  s.step(8);
  for (const bad of [null,0,1,{},'true',undefined,false]) assert.equal(s.setPartition(bad),false);
  const before = pose(s);
  assert.ok(s.setPartition(true));
  assert.equal(s.setPartition(true),false);
  assert.equal(s.setPartition(false),true);
  assert.equal(s.setPartition(false),false);
  assert.deepEqual(pose(s),before);
  assert.equal(s.mesh.merged,0);
  assert.equal(s.mesh.epoch,1);
  assert.throws(()=>s.mesh.rows(4),RangeError);
  finish(s);
  assert.equal(s.setPartition(true),false);
});
