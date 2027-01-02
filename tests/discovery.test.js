'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, DT, RADIUS } = require('../src/engine.js');

const fleet = (options = {}) => create({ scenario:'discovery', count:12, ...options });
const events = (s, type) => s.events.filter(e => e.type === type);
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);

function until(s, ready) {
  const deadline = s.time + 180;
  while (!s.finished && s.time < deadline && !ready()) s.step();
  assert.ok(ready(), 'Missing transition at t=' + s.time);
}

// Read the ledger in both directions. The number of reports is not the
// number of pods, and scouts do not themselves account for a delivery.
function audit(s) {
  const claims = new Map();
  for (const d of s.drones) {
    assert.ok(Number.isFinite(d.x) && Number.isFinite(d.y));
    assert.ok(d.battery >= 8 - 1e-8 && d.battery <= 100);
    if (d.muted || d.state === 'failed' || s.net.blackout) assert.equal(d.hops,null);
    for (const id of [d.taskId,...d.queue]) {
      if (id === null) continue;
      assert.ok(!claims.has(id), 'duplicate claim on task ' + id);
      assert.notEqual(d.state,'failed');
      claims.set(id,d.id);
    }
  }
  let delivered = 0;
  const ids = new Set();
  for (const task of s.tasks) {
    assert.ok(!ids.has(task.id));
    ids.add(task.id);
    if (task.status === 'delivered') {
      assert.ok(!claims.has(task.id));
      delivered++;
    } else {
      assert.equal(task.owner,claims.get(task.id) ?? null);
    }
  }
  assert.equal(delivered,s.stats.delivered);
  assert.equal(s.zones.reduce((n,z) => n+z.delivered,0),delivered);
  assert.equal(s.discovery.reported,s.zones.filter(z => z.announcedAt != null).length);
  assert.equal(s.discovery.pending,s.zones.reduce((n,z) => n+z.detected-z.demand,0));
  assert.equal(s.tasks.length,s.zones.reduce((n,z) => n+z.demand,0));
  for (const z of s.zones) {
    assert.ok(z.demand <= z.detected);
    assert.ok(z.assigned + z.delivered <= z.demand);
    assert.ok(z.delivered <= z.demand);
    const jobs = s.tasks.filter(t => t.target === z.id);
    assert.equal(jobs.length,z.demand);
    assert.equal(jobs.filter(t => claims.has(t.id)).length,z.assigned);
    assert.equal(jobs.filter(t => t.status === 'delivered').length,z.delivered);
  }
  assert.equal(s.net.connected,s.drones.filter(d => d.hops !== null).length);
  assert.equal(s.stats.failed,s.drones.filter(d => d.state === 'failed').length);
  assert.equal(s.stats.collisions,0);
}

function finish(s) {
  s.step(240);
  assert.ok(s.finished, 'Run has not terminated by t=' + s.time);
  assert.ok(s.stats.minDistance > 2 * RADIUS);
  audit(s);
}

function complete(s) {
  finish(s);
  assert.ok(!s.stranded);
  assert.equal(s.discovery.pending,0);
  assert.equal(s.discovery.reported,3);
  assert.ok(s.tasks.length > 0 && s.tasks.every(t => t.status === 'delivered'));
}

test('scouts start without announced needs or preassigned deliveries', () => {
  const s = fleet();
  assert.equal(s.discovery.scoutCount,3);
  assert.equal(s.discovery.policy,'dance');
  assert.equal(s.discovery.wave,0);
  assert.equal(s.discovery.radius,80);
  assert.equal(s.tasks.length,0);
  assert.equal(s.drones.filter(d => d.role === 'scout' && d.state === 'scouting').length,3);
  assert.equal(s.drones.filter(d => d.role === 'carrier' && d.state === 'done').length,9);
  for (const z of s.zones) {
    assert.equal(z.detected,0);
    assert.equal(z.discoveredAt,null);
    assert.equal(z.announcedAt,null);
    assert.equal(z.signal,0);
  }
  audit(s);
});

test('only proximity creates a report, and only its arrival creates tasks', () => {
  const s = fleet({ autoFail:false, autoSurge:false, autoOutage:false });
  const found = new Set(), announced = new Set();
  while (s.time < 14 - DT) {
    s.step();
    audit(s);
    assert.ok(s.drones.every(d => d.taskId === null));
    for (const z of s.zones) {
      if (z.detected && !found.has(z.id)) {
        const scout = s.drones.find(d => d.role === 'scout' && d.target === z.id);
        assert.ok(distance(scout,z) <= s.discovery.radius + 1e-8);
        assert.equal(z.discoveredAt,s.time);
        assert.equal(z.demand,0);
        found.add(z.id);
      }
      if (z.demand && !announced.has(z.id)) {
        assert.ok(found.has(z.id));
        assert.ok(z.announcedAt >= z.discoveredAt + 0.2 - 1e-8);
        assert.equal(z.announcedAt,s.time);
        assert.equal(z.demand,z.detected);
        announced.add(z.id);
      }
    }
  }
  assert.equal(found.size,3);
  assert.equal(announced.size,3);
  for (const e of events(s,'reported')) {
    const zone = s.zones.find(z => z.id === e.target);
    // Reconstruct the bearing clockwise from north on a y-down map.
    const angle = e.bearing * Math.PI / 180;
    assert.ok(Math.abs(s.hive.x + e.distance*Math.sin(angle) - zone.x) < 1e-8);
    assert.ok(Math.abs(s.hive.y - e.distance*Math.cos(angle) - zone.y) < 1e-8);
    assert.ok(Math.abs(e.wait - (zone.announcedAt-zone.discoveredAt)) < 1e-8);
  }
  const counts = s.zones.map(z => z.demand);
  complete(s);
  assert.deepEqual(s.zones.map(z => z.demand),counts);
});

test('a buffered report survives the blackout and waits for its scout to reconnect', () => {
  const s = fleet({ autoFail:false, autoSurge:false });
  const b = s.zones.find(z => z.id === 'B');
  s.step(10.9);
  assert.ok(s.net.blackout && b.detected > 0);
  assert.equal(b.demand,0);
  assert.ok(s.mute(2,true));
  s.step(2);
  assert.ok(!s.net.blackout);
  assert.equal(b.announcedAt,null);
  assert.ok(!s.tasks.some(t => t.target === b.id));
  const quantity = b.detected;
  const restored = s.time;
  assert.ok(s.mute(2,false));
  until(s, () => b.demand > 0);
  assert.ok(s.time >= restored + 0.2 - 1e-8);
  assert.equal(b.demand,quantity);
  assert.equal(s.tasks.filter(t => t.target === b.id).length,quantity);
  complete(s);
  assert.equal(b.demand,quantity);
});

test('a failed scout is replaced without double-counting the area or its report', () => {
  const s = fleet({ autoFail:false, autoSurge:false, power:'full' });
  s.step(10.9);
  const b = s.zones.find(z => z.id === 'B');
  const count = b.detected;
  assert.ok(count > 0 && !b.demand);
  assert.ok(s.fail(2));
  assert.equal(s.fail(2),false);
  until(s, () => s.drones.some(d => d.id !== 2 && d.role === 'scout' && d.target === b.id));
  assert.equal(s.drones[1].state,'failed');
  const [replacement] = events(s,'replacement');
  assert.equal(replacement.from,2);
  assert.equal(replacement.target,'B');
  complete(s);
  assert.equal(events(s,'reported').find(e => e.target === 'B').robotId,replacement.robotId);
  assert.equal(b.demand,count);
  assert.equal(s.stats.failed,1);
});

test('a surge during a flight does not duplicate or redirect a committed delivery', () => {
  const s = fleet({ count:36, autoFail:false });
  s.step(22 - DT);
  const c = s.zones.find(z => z.id === 'C');
  const before = { quantity:c.demand, priority:c.priority, signal:c.signal };
  const flight = s.tasks.filter(t => t.status === 'flight')
    .map(t => [t.id,t.owner,t.target,t.slot.x,t.slot.y]);
  assert.ok(flight.length > 0);
  s.step();
  until(s, () => c.demand > before.quantity);
  assert.ok(c.priority > before.priority && c.signal > before.signal);
  assert.deepEqual(s.tasks.filter(t => t.status === 'flight')
    .map(t => [t.id,t.owner,t.target,t.slot.x,t.slot.y]),flight);
  audit(s);
  complete(s);
  assert.ok(s.discovery.wave >= 2);
});

test('an outage cannot be mistaken for an empty mission', () => {
  const s = fleet({ autoFail:false });
  for (const d of s.drones) assert.ok(s.mute(d.id,true));
  finish(s);
  assert.ok(s.stranded);
  assert.equal(s.endReason,'unreported');
  assert.equal(s.stats.delivered,0);
  assert.equal(s.discovery.reported,0);
  assert.equal(s.tasks.length,0);
  assert.ok(s.discovery.pending > 0);
});

test('display frame batching leaves observations, allocations and deliveries unchanged', () => {
  const a = fleet(), b = fleet();
  for (let n = 0; n < 240 * 60 && !a.finished; n++) a.step(1/60);
  assert.ok(a.finished);
  complete(b);
  for (const key of ['time','stats','events','tasks','zones','drones']) {
    assert.deepEqual(a[key],b[key]);
  }
});

test('each reservation weakens the next dance signal, preserving the highest need first', () => {
  const settings = { count:36, autoFail:false, autoSurge:false };
  const dance = fleet(settings), uniform = fleet({ ...settings, policy:'roundRobin' });
  until(dance, () => dance.discovery.wave === 1);
  until(uniform, () => uniform.discovery.wave === 1);
  const [first] = events(dance,'wave'), [baseline] = events(uniform,'wave');
  assert.equal(first.amount,17);
  assert.equal(baseline.amount,first.amount);
  assert.deepEqual(dance.zones.map(z => z.demand),[8,7,7]);
  assert.deepEqual(dance.zones.map(z => z.priority),[3,2,1]);
  // All three sectors have reported and there are enough seats to cover
  // each once. Score only the remaining seats, repricing after each one.
  const pending = dance.zones.map(z => z.demand - 1);
  const expected = { A:1,B:1,C:1 };
  for (let i = 3; i < first.amount; i++) {
    const scores = dance.zones.map((z,j) => z.priority * pending[j] / (1 + z.distance/700));
    const choice = scores.indexOf(Math.max(...scores));
    expected[dance.zones[choice].id]++;
    pending[choice]--;
  }
  assert.deepEqual(first.allocations,expected);
  assert.ok(first.allocations.A > baseline.allocations.A);
  for (const [i,z] of dance.zones.entries()) {
    assert.equal(z.assigned,expected[z.id]);
    assert.ok(Math.abs(z.signal-z.priority*pending[i]/(1+z.distance/700)) < 1e-8);
  }
  complete(dance);
  complete(uniform);
  assert.equal(dance.stats.delivered,uniform.stats.delivered);
  assert.equal(dance.stats.delivered,22);
});

test('repeated observation during radio loss publishes only the cumulative change', () => {
  const s = fleet({ count:36, autoFail:false, autoSurge:false });
  s.step(10);
  const b = s.zones[1], quantity = 7;
  assert.ok(s.mute(2,true));
  assert.ok(s.addNeed('B',2));
  assert.ok(s.addNeed('B',1));
  s.step(3);
  assert.equal(b.demand,0);
  assert.equal(b.detected,quantity+3);
  assert.ok(s.mute(2,false));
  until(s, () => b.demand > 0);
  assert.ok(s.mute(2,true));
  s.step(0.4);
  assert.ok(s.mute(2,false));
  complete(s);
  assert.equal(b.delivered,quantity+3);
  const received = events(s,'reported').filter(e => e.target === 'B');
  assert.equal(received.reduce((n,e) => n+e.amount,0),quantity+3);
  assert.equal(s.stats.delivered,25);
});

test('dynamic demand is received from the field and cannot exceed the mission cap', () => {
  const s = fleet({ count:100, autoFail:false });
  for (const zone of ['', 'a', 'D', 1, null]) assert.equal(s.addNeed(zone,1),false);
  for (const value of [0,-1,1.5,NaN,Infinity,'2',null]) assert.equal(s.addNeed('A',value),false);
  // 64 initial capsules and 12 scheduled ones leave exactly 24 for operators.
  assert.equal(s.addNeed('A',25),false);
  assert.ok(s.addNeed('A',24));
  assert.equal(s.addNeed('B',1),false);
  assert.equal(s.tasks.length,0);
  assert.equal(s.discovery.reported,0);
  assert.equal(events(s,'surge').filter(e => e.reason === 'manual').length,1);
});

test('first-wave failure keeps a single record for the dropped pod', () => {
  const s = fleet();
  s.step(20 - DT);
  const live = new Map(s.drones.filter(d => d.taskId != null).map(d =>
    [d.id,{ job:d.taskId, x:d.x, y:d.y }]));
  s.step();
  const [failed] = events(s,'failed');
  assert.equal(failed.time,20);
  const original = live.get(failed.robotId);
  const task = s.tasks[failed.taskId-1];
  assert.equal(original.job,task.id);
  assert.equal(task.owner,null);
  assert.ok(distance(task.pickup,original) < 1e-8);
  audit(s);
  complete(s);
  assert.notEqual(task.owner,failed.robotId);
  assert.equal(events(s,'recovered').filter(e => e.taskId === task.id).length,1);
  assert.equal(s.stats.delivered,7);
  assert.equal(s.addNeed('B',1),false);
});

test('discovery rejects unusable settings and leaves legacy scenarios unchanged', () => {
  assert.throws(() => fleet({ count:3 }),RangeError);
  assert.throws(() => fleet({ policy:'unknown' }),RangeError);
  assert.throws(() => fleet({ autoSurge:'false' }),TypeError);
  const prior = create({ scenario:'recharge',count:12 });
  assert.equal(prior.discovery,undefined);
  assert.equal(prior.tasks.length,12);
  assert.equal(prior.addNeed,undefined);
});

test('turning a radio off and on cannot restore an already interrupted transmission', () => {
  const s = fleet({ autoFail:false, autoOutage:false, autoSurge:false });
  const a = s.zones[0];
  until(s, () => a.detected > 0);
  s.step(0.1);
  assert.equal(a.demand,0);
  assert.ok(s.mute(1,true));
  assert.ok(s.mute(1,false));
  const restored = s.time;
  until(s, () => a.demand > 0);
  assert.ok(a.announcedAt >= restored+0.2-1e-8);
  complete(s);
  assert.equal(events(s,'reported').filter(e => e.target === 'A').length,1);
});

test('a fleet with too few carriers still accounts for every unassigned need', () => {
  const s = fleet({ count:4, autoFail:false, autoSurge:false, power:'full' });
  finish(s);
  assert.ok(s.stranded);
  assert.equal(s.endReason,'capacity');
  assert.equal(s.tasks.length,3);
  assert.equal(s.stats.delivered,1);
  assert.equal(s.tasks.filter(t => t.status === 'waiting').length,2);
  assert.equal(s.discovery.reported,3);
});

test('muted carriers can receive no new dispatch despite published needs', () => {
  const s = fleet({ autoFail:false, autoSurge:false });
  for (const d of s.drones) if (d.role === 'carrier') assert.ok(s.mute(d.id,true));
  finish(s);
  assert.ok(s.stranded);
  assert.equal(s.endReason,'offline');
  assert.equal(s.discovery.reported,3);
  assert.equal(s.discovery.wave,0);
  assert.equal(s.stats.delivered,0);
});

test('late manual increase reaches an observing scout, retains deliveries and makes one new wave', () => {
  const s = fleet({ count:36, autoFail:false, autoSurge:false });
  until(s, () => s.discovery.wave === 2);
  const former = s.tasks.map(t => [t.id,t.owner,t.status]);
  assert.ok(s.addNeed('C'));
  assert.equal(s.tasks.length,former.length);
  until(s, () => s.tasks.length > former.length);
  assert.equal(s.tasks.length,former.length+2);
  assert.deepEqual(s.tasks.slice(0,former.length).map(t => [t.id,t.owner,t.status]),former);
  complete(s);
  assert.equal(s.discovery.wave,3);
  assert.equal(s.stats.delivered,24);
});

test('losing the only carrier during flight reports a capacity shortage', () => {
  const s = fleet({ count:4, power:'full' });
  finish(s);
  assert.ok(s.stranded);
  assert.equal(s.stats.failed,1);
  assert.equal(s.discovery.scoutCount,3);
  assert.equal(s.stats.delivered,0);
  assert.equal(s.net.pending,1);
  assert.equal(s.endReason,'capacity');
});

test('an over-capacity surge covers each sector once and keeps unmet needs visible', () => {
  for (const [policy,distribution] of [['dance',[1,1,7]], ['roundRobin',[2,2,5]]]) {
    const s = fleet({ autoFail:false, policy });
    s.step(10);
    assert.ok(s.addNeed('C',6));
    finish(s);
    assert.equal(s.endReason,'capacity');
    assert.equal(s.stats.delivered,9);
    assert.equal(s.tasks.length,13);
    assert.equal(s.tasks.filter(t => t.status === 'waiting' && t.owner === null).length,4);
    assert.equal(s.discovery.pending,0);
    assert.deepEqual(s.zones.map(z => z.demand),[2,2,9]);
    assert.deepEqual(s.zones.map(z => z.delivered),distribution);
    const [first] = events(s,'wave');
    assert.ok(Object.values(first.allocations).every(amount => amount > 0));
    const owners = s.tasks.filter(t => t.status === 'delivered').map(t => t.owner);
    assert.equal(new Set(owners).size,9);
  }
});

test('a newer observation supersedes an in-flight packet after two interrupted transmissions', () => {
  const s = fleet({ count:36, autoFail:false });
  const c = s.zones[2];
  s.step(22.1);
  const base = c.demand;
  assert.equal(c.detected,base+4);
  assert.ok(s.addNeed('C',2));
  for (let i = 0; i < 2; i++) {
    assert.ok(s.mute(3,true));
    s.step(0.1);
    assert.ok(s.mute(3,false));
    s.step(0.1);
    assert.equal(c.demand,base);
    assert.equal(s.discovery.pending,6);
    audit(s);
  }
  until(s, () => c.demand > base);
  assert.equal(c.demand,base+6);
  complete(s);
  const updates = events(s,'reported').filter(e => e.target === 'C' && e.time >= 22);
  assert.equal(updates.reduce((n,e) => n+e.amount,0),6);
  assert.equal(c.delivered,base+6);
  assert.equal(s.stats.delivered,28);
});

test('a reconnected scout can finish transmitting across the idle deadline', () => {
  const s = fleet({ autoSurge:false, autoFail:false });
  assert.ok(s.mute(2,true));
  until(s, () => s.stats.delivered === 4);
  const idle = s.time;
  s.step(4.9);
  assert.ok(!s.finished && s.discovery.pending === 2);
  assert.ok(s.mute(2,false));
  complete(s);
  assert.ok(s.zones[1].announcedAt > idle+5);
  assert.equal(s.stats.delivered,6);
});
