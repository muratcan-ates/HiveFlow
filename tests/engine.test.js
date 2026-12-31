'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, DT, RADIUS, sweptDistance2 } = require('../src/engine.js');

test('rejects invalid inputs rather than silently changing the experiment', () => {
  for (const count of [0, 101, 2.5, NaN]) assert.throws(() => create({ count }), RangeError);
  assert.throws(() => create({ scenario: 'unknown' }), RangeError);
  assert.throws(() => create({ adaptive: 'false' }), TypeError);
  for (const dt of [-1, NaN, Infinity]) assert.throws(() => create().step(dt), RangeError);
});

test('swept distances include mid-step crossings, parallel tracks and closest endpoints', () => {
  const a = { x: 0, y: 0 }, b = { x: 40, y: 0 };
  const left = { x: -40, y: 0 };
  assert.equal(sweptDistance2(a, b, b, left), 0);
  assert.equal(sweptDistance2(a, b, b, b), 1600);
  assert.equal(sweptDistance2(a, b, left, b), 1600);
  assert.equal(sweptDistance2(a, b, { x: 20, y: 0 }, a), 400);
});

test('registration provides one distinct slot per drone and honors scarce quotas', () => {
  for (let count = 1; count <= 100; count++) {
    for (const scenario of ['urgent', 'balanced']) {
      const { zones, drones } = create({ scenario, count });
      const uniqueSlots = new Set(drones.map(d => [d.slot.x, d.slot.y].join(',')));
      assert.equal(uniqueSlots.size, count);
      assert.equal(zones.reduce((n, z) => n + z.demand, 0), count);
      for (const z of zones) {
        assert.equal(drones.filter(d => d.target === z.id).length, z.demand);
      }
    }
  }
  assert.deepEqual(create({ scenario: 'urgent', count: 100 }).zones.map(z => z.demand), [60, 20, 20]);
});

test('stepping with different display frame rates produces the same state', () => {
  const a = create({ scenario: 'braking' }), b = create({ scenario: 'braking' });
  for (let i = 0; i < 14 * 60; i++) a.step(1 / 60);
  b.step(14);
  assert.equal(a.time, b.time);
  assert.deepEqual(a.drones, b.drones);
  assert.deepEqual(a.stats, b.stats);
});

test('turning off local steering preserves waypoints but changes the actual motion', () => {
  const a = create(), b = create({ adaptive: false });
  assert.deepEqual(a.drones, b.drones);
  a.step(12);
  b.step(12);
  assert.ok(a.stats.avoidances > 0);
  assert.equal(b.stats.avoidances, 0);
  assert.ok(a.drones.some((d, i) => Math.abs(d.x - b.drones[i].x) > 0.01));
});

test('the imposed pause is identical in both modes and the guard remains active', () => {
  for (const adaptive of [false, true]) {
    const s = create({ scenario: 'braking', adaptive });
    const { id, start, end } = s.disruption;
    const leader = s.drones.find(d => d.id === id);
    assert.equal(leader.x, Math.max(...s.drones.map(d => d.x)));
    s.step(start - DT);
    const { x, y } = leader;
    s.step(end - start);
    assert.equal(leader.x, x);
    assert.equal(leader.y, y);
    s.step(5);
    assert.ok(leader.x > x);
    assert.ok(s.stats.interventions > 0);
    assert.equal(s.stats.collisions, 0);
  }
});

test('every courier crosses inside the corridor, including the disc margin', () => {
  const s = create({ count: 100, scenario: 'corridor' });
  const { x, top, bottom } = s.corridor;
  const crossed = new Set();
  for (let i = 0; i < 35 / DT && !s.finished; i++) {
    s.step();
    for (const d of s.drones) {
      if (Math.abs(d.x - x) <= RADIUS) {
        assert.ok(d.y >= top + RADIUS && d.y <= bottom - RADIUS);
        crossed.add(d.id);
      }
    }
  }
  assert.equal(crossed.size, 100);
});

test('capsules must descend at the reserved slot before counting once', () => {
  const s = create({ count: 36, scenario: 'urgent' });
  const descending = new Set();
  for (let i = 0; i < 35 / DT && !s.finished; i++) {
    s.step();
    let done = 0;
    for (const d of s.drones) {
      if (d.state === 'drop') {
        assert.ok(Math.hypot(d.x - d.slot.x, d.y - d.slot.y) < 1);
        if (d.progress > 0 && d.progress < 1) descending.add(d.id);
      }
      if (d.state === 'done') {
        assert.ok(descending.has(d.id));
        assert.equal(d.progress, 1);
        done++;
      }
    }
    assert.equal(s.stats.delivered, done);
  }
  assert.ok(s.finished);
  const finalTime = s.time;
  s.step(15);
  assert.equal(s.time, finalTime);
  assert.equal(s.stats.delivered, 36);
});

// Independently check the continuous minimum between consecutive samples by
// projecting the origin onto each relative path (2-D cross-product formula).
function observeMinimum(s) {
  let closest2 = Infinity;
  for (let tick = 0; tick < 40 / DT && !s.finished; tick++) {
    const before = s.drones.map(d => d.state === 'done' ? null : { x: d.x, y: d.y });
    s.step();
    for (let i = 0; i < before.length; i++) {
      if (!before[i]) continue;
      const a = s.drones[i];
      for (let j = 0; j < i; j++) {
        if (!before[j]) continue;
        const b = s.drones[j];
        const x = before[i].x - before[j].x, y = before[i].y - before[j].y;
        const X = a.x - b.x, Y = a.y - b.y;
        const u = X - x, v = Y - y;
        closest2 = Math.min(closest2, x*x + y*y, X*X + Y*Y);
        if (x*u + y*v < 0 && X*u + Y*v > 0) {
          closest2 = Math.min(closest2, (x*Y - y*X) ** 2 / (u*u + v*v));
        }
      }
    }
  }
  return Math.sqrt(closest2);
}

for (const scenario of ['balanced', 'urgent', 'corridor', 'braking']) {
  test(scenario + ' completes all reference fleet sizes with and without steering', () => {
    for (const count of [12, 36, 64, 100]) {
      for (const adaptive of [true, false]) {
        const s = create({ scenario, count, adaptive });
        const observed = observeMinimum(s);
        assert.ok(s.finished, JSON.stringify({ scenario, count, adaptive, stats: s.stats }));
        assert.ok(observed > 2 * RADIUS);
        assert.ok(Math.abs(s.stats.minDistance - observed) < 1e-7);
        assert.equal(s.stats.collisions, 0);
        assert.equal(s.stats.delivered, count);
        for (const z of s.zones) assert.equal(z.delivered, z.demand);
      }
    }
  });
}
