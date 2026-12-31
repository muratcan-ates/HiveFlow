'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, DT, RADIUS } = require('../src/engine.js');

const relay = (count, autoFail = false) => create({ count, scenario: 'relay', autoFail });
const robot = (s, id) => s.drones.find(d => d.id === id);
const task = (s, id) => s.tasks.find(t => t.id === id);
const events = (s, type) => s.events.filter(e => e.type === type);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const position = ({ x, y }) => ({ x, y });
const airborne = d => d.state === 'flight' || d.state === 'drop';

function until(s, condition) {
  for (let i = 0; i < 120 / DT && !s.finished; i++) {
    if (condition()) return;
    s.step();
  }
  assert.ok(condition(), 'Expected a state transition by t=' + s.time);
}

// Continuous closest approach over each linear step, independent of the guard.
// Only drones sharing the flight plane at the beginning of this tick move.
function advance(s) {
  const before = s.drones.map(d => airborne(d) ? position(d) : null);
  s.step();
  let min = Infinity;
  for (let i = 0; i < before.length; i++) {
    if (!before[i]) continue;
    for (let j = 0; j < i; j++) {
      if (!before[j]) continue;
      const x = before[i].x - before[j].x, y = before[i].y - before[j].y;
      const u = s.drones[i].x - s.drones[j].x - x, v = s.drones[i].y - s.drones[j].y - y;
      const q = u*u + v*v;
      const f = q ? Math.max(0, Math.min(1, -(x*u + y*v)/q)) : 0;
      min = Math.min(min, Math.hypot(x + f*u, y + f*v));
    }
  }
  assert.ok(min > 2 * RADIUS, 'contact at t=' + s.time);
  return min;
}

function completed(s) {
  const n = s.drones.length;
  assert.ok(s.finished && !s.stranded, 'Unfinished relay at t=' + s.time);
  assert.equal(s.stats.delivered, n);
  assert.equal(s.tasks.length, n);
  assert.ok(s.tasks.every(t => t.status === 'delivered'));
  for (const z of s.zones) {
    assert.equal(z.delivered, z.demand);
    assert.equal(z.delivered, s.tasks.filter(t => t.target === z.id).length);
  }
  assert.ok(s.drones.every(d => !airborne(d) && d.queue.length === 0));
  assert.equal(s.stats.failed, s.drones.filter(d => d.state === 'failed').length);
  assert.equal(s.stats.handovers, events(s, 'handover').length);
  assert.equal(s.stats.handovers, s.tasks.reduce((sum, t) => sum + t.transfers, 0));
  const recoveredIds = events(s, 'recovered').map(e => e.taskId);
  assert.equal(s.stats.recovered, recoveredIds.length);
  assert.equal(new Set(recoveredIds).size, recoveredIds.length);
  assert.deepEqual(new Set(recoveredIds), new Set(s.tasks.filter(t => t.transfers).map(t => t.id)));
  assert.equal(s.stats.collisions, 0);
  assert.ok(s.stats.minDistance > 2 * RADIUS);
}

test('peer bidding reserves one unique task and destination per robot before departure', () => {
  for (const count of [1, 2, 12, 36, 64, 100]) {
    const s = relay(count);
    assert.equal(s.tasks.length, count);
    assert.equal(new Set(s.tasks.map(t => t.id)).size, count);
    assert.equal(new Set(s.tasks.map(t => [t.slot.x, t.slot.y].join(','))).size, count);
    for (const d of s.drones) {
      const t = task(s, d.taskId);
      assert.ok(t.bids >= 1 && t.bids <= count);
      assert.equal(t.originalOwner, d.id);
      assert.equal(t.owner, d.id);
      assert.equal(t.target, d.target);
      assert.equal(distance(d.slot, t.slot), 0);
      assert.deepEqual(d.queue, []);
    }
    s.step(60);
    completed(s);
    assert.equal(s.stats.failed, 0);
    assert.equal(s.stats.handovers, 0);
  }
});

test('the default failure occurs exactly once at eight seconds and survives frame batching', () => {
  const a = create({ count: 12, scenario: 'relay' }), b = relay(12, true);
  a.step(8 - DT);
  assert.equal(a.stats.failed, 0);
  a.step();
  assert.equal(a.stats.failed, 1);
  assert.equal(events(a, 'failed')[0].time, 8);
  for (let i = 0; i < 120 * 60 && !a.finished; i++) a.step(1 / 60);
  b.step(128);
  completed(a);
  assert.equal(a.stats.handovers, 1);
  assert.equal(a.stats.recovered, 1);
  assert.equal(a.time, b.time);
  for (const key of ['drones', 'events', 'tasks', 'stats', 'zones']) assert.deepEqual(a[key], b[key]);
});

test('a takeover considers remaining work and leaves the winner’s current job intact', () => {
  const s = relay(12);
  s.step(6);
  for (const id of [0, -1, 13, 1.5, NaN, '1']) assert.equal(s.fail(id), false);
  assert.equal(s.stats.failed, 0);
  const lost = s.drones[0], t = task(s, lost.taskId);
  const site = position(lost);
  const candidates = s.drones.filter(d => d !== lost).map(d => ({
    id: d.id, current: d.taskId, cost: distance(d, d.slot) + distance(d.slot, site),
  })).sort((a,b) => a.cost - b.cost || a.id - b.id);
  const best = candidates[0];
  assert.equal(s.fail(lost.id), true);
  assert.equal(s.fail(lost.id), false);
  assert.equal(lost.state, 'failed');
  assert.equal(t.owner, best.id);
  assert.equal(t.status, 'queued');
  assert.equal(distance(t.pickup, site), 0);
  assert.equal(robot(s, best.id).taskId, best.current);
  assert.deepEqual(robot(s, best.id).queue, [t.id]);
  const [event] = events(s, 'handover');
  assert.equal(event.robotId, best.id);
  assert.equal(event.taskId, t.id);
  assert.equal(event.from, lost.id);
  assert.equal(event.bids, candidates.length);
  s.step(120);
  completed(s);
  assert.equal(distance(lost, site), 0);
  assert.equal(lost.neighbors, 0);
  assert.equal(s.fail(best.id), false);
});

test('failed peers leave the flight plane and a new carrier physically collects and lands the pod', () => {
  const s = relay(12);
  s.step(7);
  const lost = s.drones[2], site = position(lost), t = task(s, lost.taskId);
  const slot = position(t.slot);
  assert.ok(s.fail(lost.id));
  const carrier = robot(s, t.owner);
  let collected = false, descending = false;
  for (let tick = 0; tick < 120 / DT && !s.finished; tick++) {
    const last = position(carrier);
    advance(s);
    assert.ok(distance(last, carrier) <= 75 * DT + 1e-8, 'carrier jumped');
    if (events(s, 'pickup').length && !collected) {
      assert.ok(distance(carrier, site) < 1);
      assert.equal(events(s, 'pickup')[0].taskId, t.id);
      assert.equal(task(s, carrier.taskId), t);
      collected = true;
    }
    if (t.status === 'drop') {
      assert.ok(collected);
      assert.ok(distance(carrier, slot) < 1);
      if (carrier.progress > 0 && carrier.progress < 1) descending = true;
    }
    if (t.status === 'delivered') assert.ok(descending);
  }
  completed(s);
  assert.equal(events(s, 'pickup').length, 1);
  assert.ok(collected && descending);
  assert.equal(distance(t.slot, slot), 0);
});

test('losing a busy winner releases both its own delivery and its outstanding reservation', () => {
  const s = relay(12);
  s.step(5);
  const lost = s.drones[0], first = task(s, lost.taskId), site = position(lost);
  assert.ok(s.fail(lost.id));
  const winner = robot(s, first.owner), second = task(s, winner.taskId);
  s.step(1);
  assert.ok(s.fail(winner.id));
  assert.equal(distance(first.pickup, site), 0);
  assert.equal(distance(second.pickup, winner), 0);
  assert.deepEqual(winner.queue, []);
  for (const t of [first, second]) {
    assert.notEqual(robot(s, t.owner).state, 'failed');
    assert.equal(s.drones.filter(d => d.queue.includes(t.id)).length, 1);
  }
  s.step(180);
  completed(s);
  assert.equal(s.stats.failed, 2);
  assert.equal(s.stats.handovers, 3);
  assert.equal(s.stats.recovered, 2);
});

for (const leg of ['pickup', 'deliver']) {
  test('second failure on the ' + leg + ' leg keeps the pod at its actual location', () => {
    const s = relay(12);
    s.step(7);
    const first = s.drones[0], site = position(first), t = task(s, first.taskId);
    assert.ok(s.fail(first.id));
    const winner = robot(s, t.owner);
    until(s, () => winner.taskId === t.id && winner.leg === leg && distance(winner, site) > 12);
    const expected = leg === 'pickup' ? site : position(winner);
    assert.ok(s.fail(winner.id));
    assert.equal(distance(t.pickup, expected), 0);
    assert.notEqual(t.owner, winner.id);
    s.step(120);
    completed(s);
    assert.equal(s.stats.failed, 2);
    assert.equal(s.stats.handovers, 2);
    assert.equal(s.stats.recovered, 1);
    assert.equal(events(s, 'pickup').length, leg === 'pickup' ? 1 : 2);
  });
}

test('a partially descending capsule is recovered exactly once at its original destination', () => {
  const s = relay(2);
  const d = s.drones[0], t = task(s, d.taskId);
  until(s, () => d.state === 'drop' && d.progress > 0);
  const before = s.stats.delivered;
  assert.ok(s.fail(d.id));
  assert.equal(s.stats.delivered, before);
  assert.equal(distance(t.pickup, d), 0);
  s.step(120);
  completed(s);
  assert.equal(s.stats.recovered, 1);
  const snapshot = structuredClone([s.time, s.stats, s.zones, s.events, s.tasks]);
  s.step(60);
  assert.deepEqual([s.time, s.stats, s.zones, s.events, s.tasks], snapshot);
});

test('without an eligible carrier the run terminates with open tasks and unmet demand', () => {
  for (const count of [1, 2, 12]) {
    const s = relay(count);
    for (const d of s.drones) assert.ok(s.fail(d.id));
    s.step(60);
    assert.ok(s.finished && s.stranded);
    assert.equal(s.stats.failed, count);
    assert.equal(s.stats.delivered, 0);
    assert.equal(s.stats.recovered, 0);
    assert.ok(s.drones.every(d => d.state === 'failed' && !d.queue.length));
    assert.ok(s.tasks.every(t => t.status === 'open' && t.owner === null));
    assert.equal(s.zones.reduce((n, z) => n + z.demand - z.delivered, 0), count);
    assert.ok(events(s, 'stranded').length > 0);
  }
});

test('failure of the last carrier leaves earlier deliveries intact and only the lost task open', () => {
  const s = relay(2);
  s.step(7);
  const lost = s.drones[0], pending = task(s, lost.taskId);
  assert.ok(s.fail(lost.id));
  const winner = robot(s, pending.owner), delivered = task(s, winner.taskId);
  until(s, () => winner.leg === 'pickup');
  assert.equal(delivered.status, 'delivered');
  assert.ok(s.fail(winner.id));
  s.step(60);
  assert.ok(s.finished && s.stranded);
  assert.equal(s.stats.delivered, 1);
  assert.equal(s.stats.recovered, 0);
  assert.equal(delivered.status, 'delivered');
  assert.equal(pending.status, 'open');
  assert.equal(pending.owner, null);
  assert.equal(s.zones.find(z => z.id === delivered.target).delivered, 1);
  assert.equal(s.zones.reduce((n, z) => n + z.delivered, 0), 1);
});

test('a failed owner waiting on the pad transfers its queue without reopening completed tasks', () => {
  const s = relay(12);
  s.step(7);
  const lost = s.drones[0], pending = task(s, lost.taskId), site = position(lost);
  assert.ok(s.fail(lost.id));
  const winner = robot(s, pending.owner), previous = task(s, winner.taskId);
  until(s, () => winner.state === 'done' && winner.queue.includes(pending.id));
  assert.equal(previous.status, 'delivered');
  assert.ok(s.fail(winner.id));
  assert.equal(previous.status, 'delivered');
  assert.equal(distance(pending.pickup, site), 0);
  assert.notEqual(pending.owner, winner.id);
  s.step(120);
  completed(s);
  assert.equal(s.stats.handovers, 2);
  assert.equal(s.stats.recovered, 1);
});

test('independent recovery routes can fly together, with separation throughout both legs', () => {
  const s = relay(12);
  let minimum = Infinity, parallel = 0;
  for (let tick = 0; tick < 120 / DT && !s.finished; tick++) {
    // These tasks lead to disjoint pickup and return legs.
    if (s.time === 7) {
      assert.ok(s.fail(1));
      assert.ok(s.fail(10));
    }
    const recovering = s.drones.filter(d => airborne(d) && task(s, d.taskId).transfers);
    if (recovering.length === 2) parallel++;
    minimum = Math.min(minimum, advance(s));
  }
  completed(s);
  assert.equal(s.stats.recovered, 2);
  assert.ok(parallel > 0);
  assert.ok(Math.abs(s.stats.minDistance - minimum) < 1e-7);
});

test('bid history explains the winning price and stays stable through a second loss', () => {
  const s = relay(36, true);
  s.step(8);
  const decision = events(s, 'handover')[0];
  assert.equal(decision.bids, 35);
  assert.equal(decision.offers.length, 3);
  assert.equal(decision.offers[0].robotId, decision.robotId);
  assert.equal(decision.offers[0].cost, decision.cost);
  for (const [index, offer] of decision.offers.entries()) {
    assert.equal(offer.cost, offer.load + offer.distance);
    if (index) assert.ok(offer.cost >= decision.offers[index-1].cost);
  }
  const snapshot = structuredClone(decision);
  s.step(1);
  assert.ok(s.fail(decision.robotId));
  s.step(120);
  completed(s);
  assert.equal(s.stats.handovers, 3);
  assert.equal(s.stats.recovered, 2);
  assert.deepEqual(events(s, 'handover')[0], snapshot);
});

test('one surviving carrier can drain jobs in order without duplicating delivered pods', () => {
  const s = relay(12);
  s.step(4);
  for (let id = 1; id < 12; id++) assert.ok(s.fail(id));
  const survivor = robot(s, 12);
  const reserved = [...survivor.queue];
  assert.equal(new Set(reserved).size, 11);
  s.step(500);
  completed(s);
  assert.deepEqual(events(s, 'pickup').map(e => e.taskId), reserved);
  assert.deepEqual(events(s, 'recovered').map(e => e.taskId), reserved);
  assert.equal(s.stats.recovered, 11);
  assert.ok(s.tasks.every(t => t.owner === survivor.id));
});
