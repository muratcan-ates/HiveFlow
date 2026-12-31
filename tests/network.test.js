'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, DT, RADIUS } = require('../src/engine.js');

const network = (options = {}) => create({ scenario:'network', count:12, ...options });
const events = (s, type) => s.events.filter(e => e.type === type);
const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);

function until(s, ready) {
  for (let n = 0; n < 120 / DT && !s.finished && !ready(); n++) s.step();
  assert.ok(ready(), 'Expected transition by t=' + s.time);
}

// Inspect both sides of the ledger. Checking only the final delivery count
// would miss a stale reservation or a task claimed twice during reconnection.
function audit(s) {
  const claims = new Map();
  for (const d of s.drones) {
    assert.ok(d.battery >= 8 - 1e-8 && d.battery <= 100);
    if (d.muted || d.state === 'failed' || s.net.blackout) assert.equal(d.hops, null);
    if (d.state === 'failed') assert.equal(d.queue.length, 0);
    for (const id of [d.taskId, ...d.queue]) {
      if (id === null) continue;
      assert.ok(!claims.has(id), 'duplicate claim on task ' + id);
      claims.set(id, d.id);
      assert.equal(s.tasks[id-1].status, id === d.taskId ? d.state : 'queued');
    }
  }
  for (const task of s.tasks) {
    if (task.status === 'delivered') assert.ok(!claims.has(task.id));
    else assert.equal(task.owner, claims.get(task.id) ?? null);
    assert.equal(task.status === 'open', task.owner === null);
  }
  assert.equal(s.net.connected, s.drones.filter(d => d.hops !== null).length);
  assert.equal(s.net.pending, s.tasks.filter(t => t.status === 'open').length);
  assert.equal(s.stats.delivered + s.net.pending + claims.size, s.drones.length);
  assert.equal(s.stats.collisions, 0);
}

function finish(s, missing = 0) {
  s.step(180);
  audit(s);
  assert.ok(s.finished);
  assert.equal(s.stranded, missing > 0);
  assert.equal(s.stats.delivered, s.tasks.length - missing);
  assert.equal(s.net.pending, missing);
  assert.ok(s.stats.minDistance > 2 * RADIUS);
  for (const zone of s.zones) {
    const delivered = s.tasks.filter(t => t.target === zone.id && t.status === 'delivered');
    assert.equal(zone.delivered, delivered.length);
    assert.ok(zone.delivered <= zone.demand);
  }
  const recovered = events(s, 'recovered').map(e => e.taskId);
  assert.equal(recovered.length, s.stats.recovered);
  assert.equal(new Set(recovered).size, recovered.length);
  const decisions = events(s, 'handover');
  assert.equal(decisions.length, s.stats.handovers);
  for (const e of decisions) {
    assert.equal(e.invited, e.invalidated + e.excluded + e.bids, 'unaccounted invitation');
    assert.ok(e.invited > 0 && e.bids > 0 && e.invalidated >= 0 && e.excluded >= 0);
  }
  assert.equal(s.tasks.reduce((n,t) => n+t.transfers, 0), s.stats.handovers);
}

test('blackout preserves flight, then reconnects through peers before awarding the task', () => {
  const s = network({ count:36 });
  assert.equal(s.net.power, 'mixed');
  s.step(7 - DT);
  assert.ok(!s.net.blackout);
  s.step();
  assert.ok(s.net.blackout);
  assert.equal(s.net.connected, 0);
  s.step(1);
  const [pending] = events(s, 'pending');
  assert.equal(pending.time, 8);
  const task = s.tasks[pending.taskId-1];
  assert.equal(task.status, 'open');
  const active = s.drones.find(d => d.state === 'flight');
  const origin = { x:active.x, y:active.y };
  s.step(3 - DT);
  assert.ok(distance(origin, active) > 1);
  assert.equal(s.stats.handovers, 0);
  assert.equal(s.net.pending, 1);
  audit(s);
  s.step();
  assert.equal(s.net.blackout, false);
  const hops = s.net.maxHops;
  assert.ok(hops >= 2);
  assert.equal(task.owner, null, 'a bid cannot arrive on the reconnect tick');
  until(s, () => task.owner !== null);
  const [decision] = events(s, 'handover');
  assert.ok(decision.time >= 11 + 0.4 * hops - 1e-8 && decision.hops >= 1);
  assert.ok(Math.abs(decision.wait - (decision.time - pending.time)) < 1e-8);
  assert.equal(decision.robotId, task.owner);
  assert.equal(decision.invited, 35);
  assert.ok(decision.excluded > 0 && decision.invalidated > 0);
  assert.ok(decision.offers.every(o => o.hops >= 1 && o.remaining >= 8));
  audit(s);
  finish(s);
  assert.equal(s.stats.handovers, 1);
  assert.equal(s.stats.recovered, 1);
});

test('a muted robot keeps its original job, and malformed radio changes have no effect', () => {
  const s = network({ autoFail:false, autoOutage:false });
  for (const id of [0, -1, 13, 1.1, '1', null]) assert.equal(s.mute(id,true),false);
  assert.equal(s.mute(1, 'true'), false);
  const d = s.drones[0], id = d.taskId;
  assert.ok(s.mute(1, true));
  assert.equal(s.mute(1, true), false);
  assert.equal(events(s,'muted').length, 1);
  assert.equal(d.hops, null);
  finish(s);
  assert.equal(s.tasks[id-1].owner, 1);
  assert.equal(s.stats.failed, 0);
  assert.equal(s.mute(1,false), false);
});

test('a lost in-flight radio offer cannot commit after its bidder disappears', () => {
  const s = network({ autoFail:false, autoOutage:false, power:'full' });
  s.step(5);
  for (let id = 3; id <= 12; id++) s.mute(id, true);
  assert.ok(s.fail(1));
  s.step();
  assert.equal(s.stats.handovers, 0);
  assert.ok(s.mute(2, true));
  assert.equal(s.mute(1,false), false);
  s.step(2);
  audit(s);
  assert.equal(s.net.pending, 1);
  assert.equal(s.stats.handovers, 0);
  assert.ok(s.mute(3, false));
  until(s, () => s.stats.handovers > 0);
  assert.equal(events(s,'handover')[0].robotId, 3);
  assert.ok(s.mute(2, false));
  assert.ok(s.mute(3, true)); // the confirmed carrier can still finish
  finish(s);
  assert.equal(s.stats.handovers, 1);
  assert.equal(s.stats.recovered, 1);
});

test('a second loss reopens current and reserved work without cloning a pod', () => {
  const s = network({ power:'full' });
  until(s, () => s.stats.handovers === 1);
  const [first] = events(s,'handover');
  const task = s.tasks[first.taskId-1];
  const pickup = { ...task.pickup };
  assert.ok(s.fail(first.robotId));
  assert.deepEqual(task.pickup,pickup);
  assert.equal(s.net.pending, 2);
  audit(s);
  for (let i = 0; i < 150 / DT && !s.finished; i++) {
    s.step();
    audit(s);
  }
  finish(s);
  assert.equal(s.stats.recovered, 2);
  assert.equal(s.stats.handovers, 3);
  assert.equal(task.transfers, 2);
  assert.notEqual(task.owner, first.robotId);
});

test('energy debits match measured flight distance and completed drops', () => {
  const s = network({ power:'full' });
  const flown = s.drones.map(() => 0);
  assert.ok(s.drones.every(d => d.battery === 100));
  for (let tick = 0; tick < 90 / DT && !s.finished; tick++) {
    const before = s.drones.map(d => ({ x:d.x, y:d.y, battery:d.battery }));
    s.step();
    s.drones.forEach((d, i) => {
      const moved = distance(d,before[i]);
      assert.ok(moved <= 75 * DT + 1e-8);
      assert.ok(d.battery <= before[i].battery);
      flown[i] += moved;
    });
  }
  assert.ok(s.finished);
  finish(s);
  for (const [i,d] of s.drones.entries()) {
    const drops = s.tasks.filter(t => t.owner === d.id).length;
    assert.ok(Math.abs(d.battery - (100 - flown[i]/24 - drops)) < 1e-7);
  }
});

test('insufficient reserve leaves the request open instead of forcing a delivery', () => {
  const s = network({ power:'limited', count:36 });
  finish(s,1);
  assert.equal(events(s,'stranded').at(-1).reason, 'energy');
  assert.equal(s.stats.handovers, 0);
  assert.ok(s.net.excluded > 0);
});

test('permanent radio isolation differs from loss of the last robot', () => {
  const isolated = network({ power:'full', autoOutage:false });
  for (const d of isolated.drones) assert.ok(isolated.mute(d.id, true));
  finish(isolated,1);
  assert.equal(events(isolated,'stranded').at(-1).reason,'offline');
  assert.equal(isolated.stats.failed, 1);
  const solo = network({ count:1 });
  finish(solo,1);
  assert.equal(events(solo,'stranded').at(-1).reason,'failed');
  assert.equal(solo.stats.failed, 1);
});

test('simulation steps and frame batching produce the same network and energy decisions', () => {
  const a = network(), b = network();
  for (let i = 0; i < 120 * 60 && !a.finished; i++) a.step(1/60);
  b.step(120);
  assert.ok(a.finished && b.finished);
  for (const key of ['time','stats','events','tasks','drones','zones']) assert.deepEqual(a[key], b[key]);
});

test('a quick reconnect still requires an entirely new bid round', () => {
  const s = network({ count:2, power:'full', autoFail:false, autoOutage:false });
  s.step(5);
  assert.ok(s.fail(1));
  s.step(0.2);
  assert.ok(s.mute(2, true));
  s.step();
  assert.ok(s.mute(2, false));
  assert.equal(s.drones[1].hops, 1);
  const restored = s.time;
  until(s, () => s.stats.handovers === 1);
  const [decision] = events(s,'handover');
  assert.ok(decision.time >= restored + 0.4 - 1e-8, 'accepted a stale bid');
  finish(s);
});

test('a broken intermediate link invalidates every invitation using it, including distant peers', () => {
  const s = network({ count:36, power:'full' });
  s.step(11);
  const routes = [...s.net.routes.values()];
  const relay = routes.find(path => path.length > 2)[1];
  const dependents = routes.filter(path => path.includes(relay)).map(path => path.at(-1));
  assert.ok(dependents.length >= 2);
  const lost = s.net.invalidated;
  assert.ok(s.mute(relay,true));
  assert.equal(s.net.invalidated - lost, dependents.length);
  assert.ok(s.mute(relay,false));
  until(s, () => s.stats.handovers === 1);
  assert.ok(events(s,'handover')[0].offers.every(o => !dependents.includes(o.robotId)));
  finish(s);
});

test('same-tick auctions cannot pledge the last carrier’s remaining charge twice', () => {
  const s = network({ count:3, power:'full', autoFail:false, autoOutage:false });
  s.step(6);
  assert.ok(s.fail(1));
  assert.ok(s.fail(2));
  assert.equal(s.net.pending, 2);
  s.step(2);
  assert.equal(s.drones[2].queue.length, 1);
  assert.equal(s.net.pending, 1);
  audit(s);
  finish(s,1);
  assert.equal(s.stats.recovered, 1);
  assert.equal(s.endReason, 'energy');
  assert.equal(s.net.excluded, 1, 'repeated attempts should not inflate distinct rejections');
});

test('reconnecting a landed robot during the grace period can save the remaining pod', () => {
  const s = network({ power:'full', autoOutage:false });
  for (const d of s.drones) s.mute(d.id,true);
  until(s, () => s.stats.delivered === 11);
  s.step(2);
  assert.ok(!s.finished && s.net.pending === 1);
  const volunteer = s.drones.find(d => d.state === 'done');
  assert.ok(s.mute(volunteer.id,false));
  finish(s);
  assert.equal(events(s,'handover')[0].robotId, volunteer.id);
  assert.equal(s.stats.recovered,1);
});

test('a bid launched just before the deadline must finish after the grace period', () => {
  const s = network({ power:'full', autoFail:true, autoOutage:false });
  for (const d of s.drones) assert.ok(s.mute(d.id,true));
  until(s, () => s.stats.delivered === 11);
  const idleSince = s.time;
  s.step(4.8);
  assert.ok(s.mute(1,false));
  s.step(0.2);
  assert.ok(!s.finished && s.net.pending === 1, 'premature timeout during a valid round');
  until(s, () => s.stats.handovers === 1);
  const [decision] = events(s,'handover');
  assert.equal(decision.robotId, 1);
  assert.ok(decision.time > idleSince + 5);
  assert.equal(decision.time.toFixed(2), '30.57');
  finish(s);
  assert.equal(s.stats.recovered, 1);
});

test('offline cause considers all pending tasks, even if the first has no energy-feasible carrier', () => {
  const s = network({ power:'limited', autoFail:false, autoOutage:false });
  for (const d of s.drones) assert.ok(s.mute(d.id,true));
  s.step(3);
  assert.ok(s.fail(1));
  s.step(17);
  assert.ok(s.fail(2));
  finish(s,2);
  const feasible = task => s.drones.some(d => {
    const travel = distance(d,task.pickup) + distance(task.pickup,task.slot);
    return d.state === 'done' && d.muted && d.battery - travel/24 - 1 >= 8;
  });
  const released = events(s,'pending').map(e => s.tasks[e.taskId-1]);
  assert.deepEqual(released.map(feasible), [false, true]);
  assert.equal(s.endReason, 'offline');
  const stranded = events(s,'stranded').at(-1);
  assert.equal(stranded.reason, 'offline');
  assert.equal(stranded.taskId, released[1].id);
});

test('an unexpected battery drain stops travel before consuming the reserve', () => {
  const s = network({ power:'full', autoFail:false, autoOutage:false });
  s.step(5);
  const carrier = s.drones[0];
  const position = { x:carrier.x, y:carrier.y };
  const task = s.tasks[carrier.taskId-1];
  carrier.battery = 8;
  s.step();
  assert.equal(carrier.battery,8);
  assert.equal(carrier.state,'failed');
  assert.equal(events(s,'failed')[0].reason, 'battery');
  assert.deepEqual(task.pickup,position);
  finish(s);
  assert.equal(s.stats.recovered,1);
});

test('unknown power profiles and malformed outage settings are rejected', () => {
  assert.throws(() => network({ power:'unknown' }), RangeError);
  assert.throws(() => network({ autoOutage:'false' }), TypeError);
});
