'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, DT } = require('../src/engine.js');

const fleet = (count, options = {}) => create({ scenario:'continuous', count, target:12,
  ports:12, power:'full', autoFail:true, autoOutage:false, autoSurge:false, ...options });
const events = (s,type) => s.events.filter(e => e.type === type);
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-7, a+' ≠ '+b);

function audit(s) {
  const holds = s.net.reservations;
  assert.equal(new Set(holds.values()).size,holds.size);
  for (const [id,taskId] of holds) {
    const d = s.drones[id-1], task = s.tasks[taskId-1];
    assert.equal(d.role,'carrier');
    assert.equal(d.state,'done');
    assert.equal(d.taskId,null);
    assert.equal(d.queue.length,0);
    assert.notEqual(d.hops,null);
    assert.ok(s.net.requests.get(taskId).round.paths.has(id));
    assert.equal(task.status,'open');
    assert.equal(task.owner,null);
  }
}

function finish(s) {
  s.step(6500);
  assert.ok(s.finished && !s.stranded);
  assert.equal(s.net.pending,0);
  assert.equal(s.net.reservations.size,0);
  assert.equal(s.stats.collisions,0);
  const delivered = events(s,'delivered').map(e => e.taskId);
  assert.equal(delivered.length,s.operation.target);
  assert.equal(new Set(delivered).size,delivered.length);
}

test('a lone responder accepts the rescue instead of loading a fresh pod', () => {
  const s = fleet(5);
  s.step(20);
  assert.deepEqual([...s.net.reservations],[[5,1]]);
  audit(s);
  s.step(0.4-DT);
  audit(s);
  assert.equal(s.stats.handovers,0);
  s.step();
  assert.equal(s.net.reservations.size,0);
  assert.equal(s.drones[4].taskId,1);
  near(events(s,'handover')[0].wait,0.4);
  assert.equal(s.net.invalidated,0);
  finish(s);
  assert.equal(events(s,'delivered')[0].taskId,1);
});

test('B·35 is accepted one bid window after charging, not after the other 99 deliveries', () => {
  const s = fleet(12,{ target:100 });
  for (let id = 6; id <= 12; id++) assert.ok(s.mute(id,true));
  s.step(20);
  const [loss] = events(s,'failed');
  assert.deepEqual([loss.robotId,loss.target,loss.taskId],[4,'B',35]);
  assert.equal(s.net.reservations.size,0);
  while (!s.net.reservations.size && s.time < 72) s.step();
  const [charge] = events(s,'charged');
  assert.equal(charge.robotId,5);
  near(s.time,charge.time);
  assert.deepEqual([...s.net.reservations],[[5,35]]);
  audit(s);
  s.step(0.4);
  const [award] = events(s,'handover');
  assert.deepEqual([award.robotId,award.taskId],[5,35]);
  near(award.time,charge.time+0.4);
  near(award.wait,award.time-loss.time);
  assert.equal(s.net.invalidated,0);
  finish(s);
  assert.equal(events(s,'delivered')[1].taskId,35);
  assert.equal(s.stats.recovered,1);
});

test('other idle responders cannot launch a regular wave ahead of an imminent rescue', () => {
  const s = fleet(12);
  for (let id = 5; id <= 12; id++) assert.ok(s.mute(id,true));
  s.step(20-DT);
  for (const id of [5,6]) assert.ok(s.mute(id,false));
  s.step();
  assert.equal(s.net.reservations.size,1);
  audit(s);
  s.step(0.4);
  const [award] = events(s,'handover');
  assert.equal(award.bids,2);
  assert.equal(s.net.invalidated,0);
  const rescue = events(s,'sortie').find(e => e.recovery);
  assert.equal(rescue.time,award.time);
  assert.equal(rescue.robotId,award.robotId);
  finish(s);
});

test('a dropped invitation releases the pad immediately and reconnect starts a fresh window', () => {
  const s = fleet(5);
  s.step(20.3);
  assert.ok(s.net.reservations.has(5));
  assert.ok(s.mute(5,true));
  assert.equal(s.net.reservations.size,0);
  assert.ok(s.mute(5,false));
  assert.equal(s.net.reservations.size,0);
  s.step();
  audit(s);
  assert.ok(s.net.reservations.has(5));
  const reopened = s.time;
  s.step(0.4-DT);
  assert.equal(s.stats.handovers,0);
  s.step();
  near(events(s,'handover')[0].time,reopened+0.4);
  assert.equal(s.net.invalidated,1);
  finish(s);
});

test('a failed or power-limited responder yields its hold to another live bidder', () => {
  for (const fail of [true,false]) {
    const s = fleet(12);
    s.step(20);
    const [[first,task]] = s.net.reservations;
    if (fail) assert.ok(s.fail(first));
    else {
      s.drones[first-1].battery = s.net.reserve;
      s.step();
    }
    audit(s);
    const [[fallback]] = s.net.reservations;
    assert.notEqual(fallback,first);
    assert.equal(s.net.reservations.get(fallback),task);
    s.step(0.4);
    const [award] = events(s,'handover');
    assert.equal(award.robotId,fallback);
    assert.equal(award.excluded,fail ? 0 : 1);
    assert.equal(award.invalidated,fail ? 1 : 0);
    assert.equal(s.net.reservations.size,0);
  }
});

function loseWave() {
  const s = fleet(8,{ autoFail:false });
  s.step(19);
  const group = s.drones.filter(d => d.state === 'flight');
  const lost = group.map(d => d.taskId);
  for (const d of group) assert.ok(s.fail(d.id));
  s.step();
  assert.equal(s.net.pending,3);
  audit(s);
  assert.deepEqual([...s.net.reservations.values()],lost.slice(0,2));
  return { s, lost };
}

test('simultaneous losses reserve distinct responders in request order', () => {
  const { s, lost } = loseWave();
  s.step(0.4);
  const awards = events(s,'handover');
  assert.deepEqual(awards.map(e => e.taskId),lost.slice(0,2));
  assert.equal(new Set(awards.map(e => e.robotId)).size,2);
  assert.equal(s.net.reservations.size,0);
  assert.equal(s.net.invalidated,0);
  finish(s);
  assert.deepEqual(events(s,'handover').map(e => e.taskId),lost);
});

test('a fallback cannot be booked twice and a reconnect cannot skip an older request', () => {
  const { s, lost } = loseWave();
  const [first,second] = s.net.reservations.keys();
  assert.ok(s.mute(first,true));
  assert.deepEqual([...s.net.reservations],[[second,lost[0]]]);
  assert.ok(s.mute(first,false));
  s.step();
  audit(s);
  assert.deepEqual([...s.net.reservations],[[second,lost[0]],[first,lost[1]]]);
  s.step(0.4-DT);
  assert.deepEqual(events(s,'handover').map(e => e.robotId),[second]);
  s.step();
  assert.deepEqual(events(s,'handover').map(e => e.robotId),[second,first]);
  finish(s);
  assert.deepEqual(events(s,'handover').map(e => e.taskId),lost);
});
