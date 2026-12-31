'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, RADIUS, SENSE, DT } = require('../src/engine.js');

// One stationary tick lets the public engine sense a chosen layout. Hovering
// couriers in the drop phase are still in the plane until the pod lands.
function layout(offsets, options = {}) {
  const s = create({ ...options, count: offsets.length });
  const { x, y } = s.drones[0];
  offsets.forEach(([dx, dy], i) => {
    Object.assign(s.drones[i], { x: x - 40 + dx, y: y + dy, state: 'drop' });
  });
  s.step();
  return s;
}

test('sensing weights nearer neighbors more and removes completed couriers', () => {
  const s = layout([[0, 0], [SENSE / 2, 0], [0, SENSE], [-SENSE - 1, 0]]);
  const [observer, near] = s.drones;
  assert.equal(observer.neighbors, 2); // radius inclusive, outer edge has zero weight
  assert.equal(observer.density, 0.1); // half weight divided by five
  near.progress = 1;
  s.step();
  assert.equal(near.state, 'done');
  assert.equal(near.neighbors, 0);
  assert.equal(near.density, 0);
  assert.equal(observer.neighbors, 1);
  assert.equal(observer.density, 0);
});

test('density saturates at one without truncating the neighbor count', () => {
  const ring = Array.from({ length: 10 }, (_, i) => {
    const angle = 2 * Math.PI * i / 10;
    return [24 * Math.cos(angle), 24 * Math.sin(angle)];
  });
  const [center] = layout([[0, 0], ...ring]).drones;
  assert.equal(center.neighbors, ring.length);
  assert.equal(center.density, 1);
  assert.equal(create({ count: 1 }).drones[0].density, 0);
});

test('moving a side neighbor closer changes following speed at fixed fleet size', () => {
  function follow(offset, densityOverride = null) {
    const s = layout([[0, 0], [20, 0], [0, offset]], { densityOverride });
    const follower = s.drones[0];
    const { density, neighbors } = follower;
    follower.state = 'flight';
    s.step();
    assert.equal(follower.held, false);
    assert.ok(follower.vx > 0);
    return { density, neighbors, speed: follower.vx };
  }
  // Both side positions are visible but outside the forward lane. Only
  // the density weight changes, not the count or the two vehicles in line.
  const near = follow(20), far = follow(45);
  assert.equal(near.neighbors, far.neighbors);
  assert.ok(near.density > far.density);
  assert.ok(near.speed < far.speed);

  // Fixing the controller input must leave measurement live. Zero is a
  // valid override, distinct from choosing automatic density.
  const fixed = follow(20, 0);
  assert.equal(fixed.density, near.density);
  assert.equal(fixed.speed, follow(45, 0).speed);
  assert.ok(fixed.speed > near.speed);
});

test('the guard catches an unexpected stop, then clears the active hold only', () => {
  const s = layout([[0, 0], [2 * RADIUS + 0.2, 0]]);
  const [follower, lead] = s.drones;
  const start = follower.x;
  follower.state = 'flight';
  // The lead's measured velocity is stale. It stays still during this tick.
  for (let n = 1; n <= 2; n++) {
    lead.vx = 35;
    s.step();
    assert.equal(follower.x, start);
    assert.ok(follower.held);
    assert.equal(follower.heldBy, lead.id);
    assert.equal(follower.holds, n);
    assert.equal(s.stats.interventions, n);
    assert.equal(s.stats.blocked, 1);
    assert.equal(s.stats.maxHeld, 1);
  }
  s.step();
  assert.equal(follower.held, false);
  assert.equal(follower.heldBy, null);
  assert.equal(follower.holds, 2);
  assert.equal(s.stats.collisions, 0);
  assert.ok(s.stats.minDistance > 2 * RADIUS);
});

test('density is the default and incompatible controller settings are rejected', () => {
  assert.equal(create().mode, 'density');
  for (const mode of ['auto', null, true]) {
    assert.throws(() => create({ mode }), RangeError);
  }
  assert.throws(() => create({ adaptive: false, mode: 'off' }), TypeError);
  for (const densityOverride of [-0.01, 1.01, NaN, Infinity, '0.5']) {
    assert.throws(() => create({ densityOverride }), RangeError);
  }
  for (const mode of ['off', 'fixed']) {
    assert.throws(() => create({ mode, densityOverride: 0 }), RangeError);
  }
});

test('legacy boolean options reproduce the explicit baseline modes including holds', () => {
  for (const [adaptive, mode] of [[true, 'fixed'], [false, 'off']]) {
    const options = { count: 37, scenario: 'braking' };
    const old = create({ ...options, adaptive });
    const current = create({ ...options, mode });
    assert.equal(old.mode, mode);
    assert.equal(current.adaptive, adaptive);
    old.step(11);
    current.step(11);
    assert.deepEqual(old.drones, current.drones);
    assert.deepEqual(old.stats, current.stats);
  }
});

test('100-robot brake clears the fixed-controller queue with room to spare', () => {
  const simulate = mode => {
    const s = create({ scenario: 'braking', count: 100, mode });
    s.step(40);
    assert.equal(s.stats.delivered, 100);
    assert.equal(s.stats.collisions, 0);
    return s;
  };
  const fixed = simulate('fixed'), density = simulate('density');
  // Anchor the historical regression so changing the baseline cannot mask it.
  assert.equal(fixed.stats.interventions, 1103);
  assert.equal(fixed.time.toFixed(2), '30.53');
  assert.ok(density.time < fixed.time);
  assert.equal(density.stats.interventions, 0);
  assert.ok(density.stats.minDistance > fixed.stats.minDistance);
  assert.ok(density.stats.slowSteps > 0 && density.stats.slowSteps < fixed.stats.slowSteps);
});

test('a saturated density signal does not leave peers stalled in opposite queues', () => {
  for (const count of [48, 85]) {
    const s = create({ scenario:'braking', count, densityOverride:1 });
    s.step(40);
    assert.ok(s.finished);
    assert.equal(s.stats.delivered, count);
    assert.equal(s.stats.collisions, 0);
    assert.ok(s.stats.minDistance > 2 * RADIUS);
  }
});

test('slow flight includes the tail of an early disruption, even without guard holds', () => {
  const s = create({ scenario:'braking', count:100 });
  Object.assign(s.disruption, { start:5, end:7.5 });
  const { id, start, end } = s.disruption;
  let slow = 0, late = 0;
  while (!s.finished && s.time < 40) {
    const before = s.drones.map(d => ({ x:d.x, y:d.y }));
    s.step();
    if (s.time < start) continue;
    s.drones.forEach((d,i) => {
      if (d.state !== 'flight' || (d.id === id && s.time < end)) return;
      if (Math.hypot(d.x-before[i].x, d.y-before[i].y) < DT) {
        slow++;
        if (s.time >= 22) late++;
      }
    });
  }
  assert.ok(s.finished && late > 0);
  assert.equal(s.stats.interventions, 0);
  assert.equal(s.stats.slowSteps, slow);
});
