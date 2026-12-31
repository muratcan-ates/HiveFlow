'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, DT, RADIUS } = require('../src/engine.js');

const fleet = (options = {}) => create({ scenario:'recharge', count:12, ...options });
const events = (s, type) => s.events.filter(e => e.type === type);
const service = new Set(['staged','returning','waiting','charging']);
const airborne = new Set(['flight','drop','returning']);
const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);

function until(s, condition) {
  for (let i = 0; i < 240 / DT && !s.finished && !condition(); i++) s.step();
  assert.ok(condition(), 'Expected transition by t=' + s.time);
}

// Inspect both sides of each claim. A pod can be open, assigned or delivered.
// A carrier at the hive is not itself a new delivery.
function audit(s) {
  const claims = new Map();
  const { dock, queue } = s.charging;
  assert.equal(queue.length, new Set(queue).size);
  assert.equal(queue.length, s.drones.filter(d => d.state === 'waiting').length);
  assert.equal(s.drones.filter(d => d.state === 'charging').length, dock === null ? 0 : 1);
  for (const d of s.drones) {
    assert.ok(d.battery >= 8 - 1e-8 && d.battery <= 100);
    assert.equal(d.state === 'charging', dock === d.id);
    assert.equal(d.state === 'waiting', queue.includes(d.id));
    if (d.state === 'waiting' || d.state === 'charging') assert.ok(distance(d,s.hive) < 1e-8);
    if (d.state === 'failed' || service.has(d.state)) {
      assert.equal(d.taskId,null);
      assert.equal(d.leg,null);
      assert.equal(d.queue.length,0);
    }
    for (const id of [d.taskId,...d.queue]) {
      if (id === null) continue;
      assert.ok(!claims.has(id), 'duplicate claim on task ' + id);
      claims.set(id, d.id);
      assert.equal(s.tasks[id-1].status, id === d.taskId ? d.state : 'queued');
    }
  }
  for (const t of s.tasks) {
    if (t.status === 'delivered') assert.ok(!claims.has(t.id));
    else assert.equal(t.owner, claims.get(t.id) ?? null);
    assert.equal(t.status === 'open', s.net.requests.has(t.id));
  }
  assert.equal(s.stats.delivered + claims.size + s.net.pending, s.tasks.length);
  assert.equal(s.stats.failed, s.drones.filter(d => d.state === 'failed').length);
  assert.equal(s.stats.collisions, 0);
}

function finish(s, missing = 0) {
  s.step(240);
  if (s.charging) audit(s);
  assert.ok(s.finished, 'Did not terminate by t=' + s.time);
  assert.equal(s.stranded, missing > 0);
  assert.equal(s.stats.delivered, s.tasks.length - missing);
  assert.equal(s.net.pending, missing);
  assert.ok(s.stats.minDistance > 2 * RADIUS);
  const recovered = events(s,'recovered').map(e => e.taskId);
  assert.equal(recovered.length, s.stats.recovered);
  assert.equal(new Set(recovered).size, recovered.length);
  assert.deepEqual(new Set(recovered),
    new Set(s.tasks.filter(t => t.transfers && t.status === 'delivered').map(t => t.id)));
}

test('recharging recovers the pod left open by the same low-battery network mission', () => {
  const options = { count:36, power:'limited' };
  const baseline = fleet({ ...options, scenario:'network' });
  const s = fleet(options);
  assert.deepEqual(s.tasks,baseline.tasks);
  assert.deepEqual(s.drones.map(d => d.battery),baseline.drones.map(d => d.battery));
  finish(baseline,1);
  assert.equal(baseline.endReason,'energy');
  const [pod] = baseline.tasks.filter(t => t.status === 'open');
  finish(s);
  assert.equal(s.stats.failed,1);
  assert.equal(s.tasks[pod.id-1].status,'delivered');
  assert.equal(events(s,'recovered').filter(e => e.taskId === pod.id).length,1);
});

test('charging decisions are deterministic across frame sizes', () => {
  const a = fleet(), b = fleet();
  for (let i = 0; i < 240 * 60 && !a.finished; i++) a.step(1/60);
  b.step(240);
  assert.ok(a.finished && b.finished);
  for (const key of ['time','stats','events','tasks','drones','zones']) assert.deepEqual(a[key], b[key]);
});

test('manual recall releases the pod in place without counting a robot failure', () => {
  const s = fleet({ autoFail:false, power:'full' });
  s.step(5);
  const d = s.drones[0], task = s.tasks[d.taskId-1];
  const site = { x:d.x, y:d.y };
  assert.ok(s.canRecall(d.id));
  assert.ok(s.recall(d.id));
  assert.equal(s.recall(d.id),false);
  assert.equal(s.stats.failed,0);
  assert.equal(s.charging.returns,1);
  assert.equal(d.state,'staged');
  assert.equal(task.status,'open');
  assert.deepEqual(task.pickup,site);
  assert.equal(events(s,'recall')[0].reason,'manual');
  audit(s);
  until(s, () => task.owner !== null);
  assert.notEqual(task.owner,d.id);
  assert.deepEqual(task.pickup,site);
  finish(s);
  assert.equal(s.stats.failed,0);
  assert.equal(s.stats.recovered,1);
  assert.deepEqual(events(s,'pickup')[0].position,site);
});

test('invalid, disconnected and underpowered recalls never release a task', () => {
  const s = fleet({ autoFail:false });
  s.step(5);
  const d = s.drones[0], id = d.taskId;
  for (const invalid of [0,-1,13,'1',1.5,NaN]) {
    assert.equal(s.canRecall(invalid),false);
    assert.equal(s.recall(invalid),false);
  }
  assert.ok(s.mute(1,true));
  assert.equal(s.recall(1),false);
  assert.ok(s.mute(1,false));
  s.step(2);
  assert.equal(s.net.blackout,true);
  assert.equal(s.recall(1),false);
  s.step(4);
  assert.equal(s.net.blackout,false);
  d.battery = 8 + distance(d,s.hive)/24 - 0.1;
  assert.equal(s.canRecall(1),false);
  assert.equal(s.recall(1),false);
  assert.equal(s.charging.returns,0);
  assert.equal(d.taskId,id);
  assert.equal(s.net.pending,0);
  audit(s);
});

// Sum the actual motion and landing debits on each tick. The only positive
// delta allowed is the dock's charge, capped at a full battery.
function stepAndMeasure(s) {
  const before = s.drones.map(({ x,y,state,battery,progress }) => ({ x,y,state,battery,progress }));
  s.step();
  audit(s);
  for (const [i,d] of s.drones.entries()) {
    const prev = before[i], moved = distance(d,prev);
    assert.ok(moved <= 75 * DT + 1e-8, 'position jump at t=' + s.time);
    const drop = prev.state === 'drop' ? (d.state === 'drop' ? d.progress : 1) - prev.progress : 0;
    const expected = prev.state === 'charging' ? Math.min(100,prev.battery + 6*DT)
      : prev.battery - moved/24 - drop;
    assert.ok(Math.abs(expected-d.battery) < 1e-7, 'charge mismatch on ' + d.id + ' at t=' + s.time);
    if (prev.state !== 'returning') continue;
    assert.ok(moved <= 60 * DT + 1e-8);
    for (let j = 0; j < before.length; j++) {
      if (j === i || !airborne.has(before[j].state)) continue;
      const x = prev.x-before[j].x, y = prev.y-before[j].y;
      const vx = d.x-s.drones[j].x-x, vy = d.y-s.drones[j].y-y;
      const t = Math.max(0,Math.min(1,-(x*vx+y*vy)/(vx*vx+vy*vy || 1)));
      assert.ok(Math.hypot(x+t*vx,y+t*vy) > 2 * RADIUS, 'contact during return at t=' + s.time);
    }
  }
}

test('return travel consumes energy, a single dock fills gradually, then the carrier flies again', () => {
  const s = fleet({ power:'limited' });
  const seen = new Set();
  for (let tick = 0; tick < 240 / DT && !s.finished; tick++) {
    stepAndMeasure(s);
    for (const d of s.drones) seen.add(d.state);
  }
  assert.ok(s.finished);
  finish(s);
  for (const state of ['staged','returning','charging']) assert.ok(seen.has(state));
  assert.equal(s.charging.rate,6);
  const recall = events(s,'recall')[0];
  assert.equal(recall.reason,'energy');
  const { robotId } = recall;
  const history = s.events.filter(e => e.robotId === robotId).map(e => e.type);
  const expected = ['recall','returning','charging','charged','rejoined','pickup','recovered'];
  assert.deepEqual(history.filter(e => expected.includes(e)).slice(0,expected.length), expected);
  assert.equal(events(s,'charged')[0].battery,100);
  assert.ok(s.drones[robotId-1].charges >= 1);
  assert.ok(s.charging.rejoined >= 1);
  assert.ok(s.time > 30);
});

test('the last active robot failing during its return keeps the released pod open exactly once', () => {
  const s = fleet({ count:1, autoFail:false, autoOutage:false, power:'full' });
  s.step(4);
  assert.ok(s.recall(1));
  until(s, () => s.drones[0].state === 'returning');
  const pod = { ...s.tasks[0].pickup };
  assert.ok(s.fail(1));
  assert.equal(s.fail(1),false);
  finish(s,1);
  assert.equal(s.endReason,'failed');
  assert.deepEqual(s.tasks[0].pickup,pod);
  assert.equal(events(s,'pending').length,1);
  assert.equal(s.charging.dock,null);
  assert.equal(s.charging.cycles,0);
});

test('a muted carrier cannot bid during or after its own charging cycle until the radio is back', () => {
  const s = fleet({ count:1, autoFail:false, autoOutage:false, power:'limited' });
  s.step(4);
  assert.ok(s.recall(1));
  assert.ok(s.mute(1,true));
  until(s, () => s.charging.cycles === 1);
  assert.equal(s.stats.handovers,0);
  assert.equal(s.net.pending,1);
  assert.equal(s.drones[0].battery,100);
  assert.ok(s.mute(1,false));
  finish(s);
  assert.equal(s.charging.rejoined,1);
  assert.equal(s.recall(1),false);
});

function queueThree() {
  const s = fleet({ count:3, autoFail:false, autoOutage:false, power:'limited' });
  s.step(4);
  for (const d of s.drones) assert.ok(s.recall(d.id));
  until(s, () => s.charging.queue.length === 2);
  audit(s);
  assert.equal(s.stats.handovers,0);
  assert.equal(s.net.pending,3);
  return s;
}

test('three recalls share one charger in arrival order without concurrent charge or duplicate bids', () => {
  const s = queueThree();
  const order = [s.charging.dock,...s.charging.queue];
  for (let i = 0; i < 240 / DT && !s.finished; i++) stepAndMeasure(s);
  assert.ok(s.finished);
  finish(s);
  assert.deepEqual(events(s,'charging').map(e => e.robotId),order);
  assert.deepEqual(events(s,'charged').map(e => e.robotId),order);
  assert.equal(s.charging.dock,null);
  assert.equal(s.charging.cycles,3);
});

test('failures remove the queued robot and free the dock for the next waiting robot', () => {
  const s = queueThree();
  const { dock, queue:[first,second] } = s.charging;
  assert.ok(s.fail(first));
  assert.deepEqual(s.charging.queue,[second]);
  assert.ok(s.fail(dock));
  until(s, () => s.charging.dock === second);
  audit(s);
  assert.equal(s.charging.cycles,0);
  const charge = s.drones[dock-1].battery;
  until(s, () => s.charging.cycles === 1);
  assert.equal(s.drones[dock-1].battery,charge);
  assert.equal(events(s,'charged')[0].robotId,second);
  assert.equal(s.stats.failed,2);
  assert.equal(s.net.pending,3);
});

test('a recall cancels the bidder’s in-flight offer while keeping the capsule open', () => {
  const s = fleet({ autoFail:false, autoOutage:false, power:'full' });
  s.step(6);
  for (let id = 3; id <= 12; id++) assert.ok(s.mute(id,true));
  assert.ok(s.fail(1));
  s.step(0.2);
  assert.equal(s.net.pending,1);
  assert.equal(s.stats.handovers,0);
  const before = s.net.invalidated;
  assert.ok(s.recall(2));
  s.step(1);
  assert.ok(s.net.invalidated > before);
  assert.equal(s.stats.handovers,0);
  assert.equal(s.net.pending,2);
  audit(s);
  for (let id = 3; id <= 12; id++) assert.ok(s.mute(id,false));
  finish(s);
  assert.equal(s.stats.recovered,2);
});

test('an early drop to 25% automatically releases the job to another robot and sends its owner home', () => {
  const s = fleet({ autoFail:false, power:'full' });
  s.step(4);
  const d = s.drones[0], task = s.tasks[d.taskId-1];
  const site = { x:d.x, y:d.y };
  assert.ok(25 - distance(d,d.slot)/24 - 1 < 8);
  assert.ok(25 - distance(d,s.hive)/24 >= 8);
  assert.ok(s.canDrain(1));
  assert.ok(s.drain(1));
  assert.equal(d.battery,25);
  assert.equal(d.state,'staged');
  assert.deepEqual(task.pickup,site);
  assert.equal(events(s,'recall')[0].reason,'reserve');
  assert.equal(events(s,'drain').length,1);
  audit(s);
  until(s, () => task.owner !== null);
  assert.notEqual(task.owner,d.id);
  finish(s);
  assert.equal(s.stats.failed,0);
  assert.equal(s.stats.recovered,1);
  assert.equal(d.charges,1);
  assert.equal(d.battery,100);
  assert.ok(!s.drones.some(robot => service.has(robot.state)));
  assert.deepEqual(events(s,'pickup')[0].position,site);
});

test('drain rejects invalid or disconnected commands and skips a needless return late in flight', () => {
  const s = fleet({ autoFail:false, power:'mixed' });
  for (const id of [-1,0,13,1.1,'1',NaN]) {
    assert.equal(s.canDrain(id),false);
    assert.equal(s.drain(id),false);
  }
  const d = s.drones[0], id = d.taskId;
  assert.ok(s.mute(1,true));
  const initial = d.battery;
  assert.equal(s.drain(1),false);
  assert.equal(d.battery,initial);
  assert.ok(s.mute(1,false));
  s.step(7);
  assert.equal(s.drain(1),false);
  s.step(9);
  assert.ok(25 - distance(d,d.slot)/24 - 1 >= 8);
  assert.ok(s.canDrain(1));
  assert.ok(s.drain(1));
  assert.equal(d.battery,25);
  assert.equal(s.drain(1),false);
  assert.equal(d.taskId,id);
  finish(s);
  assert.equal(events(s,'drain').length,1);
  assert.equal(s.charging.returns,0);
  assert.equal(s.stats.handovers,0);
  assert.equal(s.drain(1),false);
});

test('after the final landing, losing a returning robot never reopens a delivered pod', () => {
  const s = fleet({ count:2, power:'full', autoFail:false, autoOutage:false });
  until(s, () => s.stats.delivered === 1);
  const first = s.drones.find(d => d.state === 'done');
  assert.ok(s.recall(first.id));
  until(s, () => s.stats.delivered === 2);
  const last = s.drones.find(d => d.state === 'done');
  assert.ok(s.recall(last.id));
  assert.ok(s.fail(first.id));
  assert.ok(s.fail(last.id));
  assert.ok(s.finished);
  finish(s);
  assert.equal(s.endReason,null);
  assert.equal(events(s,'stranded').length,0);
  assert.ok(s.tasks.every(t => t.status === 'delivered'));
});
