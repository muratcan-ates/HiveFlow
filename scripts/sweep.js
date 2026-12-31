#!/usr/bin/env node
'use strict';

// Deterministic acceptance sweep, not a statistical sample. Run with
// node scripts/sweep.js. A failed invariant exits nonzero with the case ID.
const assert = require('node:assert/strict');
const { create, DT, RADIUS } = require('../src/engine.js');
const scenarios = ['balanced', 'urgent', 'corridor', 'braking'];
const maxTicks = Math.ceil(40 / DT);

// Intersect the whole center trajectory with the gate's vertical strip. The
// two clipped endpoints give the extrema of y on this linear segment. Requiring
// a full radius of clearance throughout the strip is conservative near corners.
function gateMargin(a, b, gate) {
  const left = gate.x - RADIUS, right = gate.x + RADIUS;
  if (Math.max(a.x, b.x) < left || Math.min(a.x, b.x) > right) return Infinity;
  const dx = b.x - a.x, dy = b.y - a.y;
  const t1 = dx === 0 ? 0 : (left - a.x) / dx;
  const t2 = dx === 0 ? 1 : (right - a.x) / dx;
  const y1 = a.y + Math.max(0, Math.min(t1, t2)) * dy;
  const y2 = a.y + Math.min(1, Math.max(t1, t2)) * dy;
  return Math.min(Math.min(y1, y2) - gate.top, gate.bottom - Math.max(y1, y2)) - RADIUS;
}

// Every whole trajectory segment stays inside a convex rectangle if both
// endpoints do. Positive comparisons also reject non-finite positions.
function inBounds(d) {
  return d.x >= RADIUS && d.x <= 1000 - RADIUS && d.y >= RADIUS && d.y <= 600 - RADIUS;
}

function run(options) {
  const s = create(options);
  const label = JSON.stringify(options);
  const { count, scenario } = options;
  const gate = s.corridor;
  assert.equal(Boolean(gate), scenario === 'corridor', label);
  assert.equal(s.drones.length, count, label);
  assert.ok(s.drones.every(inBounds), label);
  const previous = gate && s.drones.map(({ x, y }) => ({ x, y }));
  if (gate) assert.ok(previous.every(p => p.x < gate.x - RADIUS), label);

  let clearance = Infinity;
  for (let t = 0; t < maxTicks && !s.finished; t++) {
    s.step(DT);
    for (let i = 0; i < count; i++) {
      const d = s.drones[i];
      if (!inBounds(d)) assert.fail(`${label} harita dışı, robot ${d.id}, t=${s.time}`);
      if (gate) {
        const before = previous[i];
        clearance = Math.min(clearance, gateMargin(before, d, gate));
        if (!(clearance > 0)) assert.fail(`${label} geçit ihlali, robot ${d.id}, t=${s.time}`);
        before.x = d.x;
        before.y = d.y;
      }
    }
  }
  if (gate) {
    assert.ok(Number.isFinite(clearance), label);
    assert.ok(s.drones.every(d => d.x > gate.x + RADIUS), label);
  }
  assert.ok(s.finished && s.time <= 40, label);
  assert.equal(s.stats.delivered, count, label);
  assert.ok(s.drones.every(d => d.state === 'done' && d.progress === 1), label);
  assert.equal(s.zones.reduce((sum, z) => sum + z.delivered, 0), count, label);
  for (const z of s.zones) assert.equal(z.delivered, z.demand, label);
  // Pairwise minima use the engine's swept metric. tests/engine.test.js also
  // measures these independently for 48 selected runs.
  assert.equal(s.stats.collisions, 0, label);
  assert.ok(s.stats.minDistance > 2 * RADIUS, label);
  assert.equal(Number.isFinite(s.stats.minDistance), count > 1, label);
  assert.equal(s.stats.interventions, s.drones.reduce((n, d) => n + d.holds, 0), label);
  assert.equal(s.stats.blocked, s.drones.filter(d => d.holds > 0).length, label);
  assert.ok(s.stats.maxHeld <= s.stats.blocked, label);
  return { ...s.stats, duration: s.time, clearance };
}

const modes = ['off', 'fixed', 'density'];
const braking = Object.fromEntries(modes.map(m => [m, { holds: 0, min: Infinity, time: 0 }]));
let faster = 0, slower = 0;
let runs = 0, drops = 0, contacts = 0, longest = 0, closest = Infinity, margin = Infinity;
for (const scenario of scenarios) {
  for (let count = 1; count <= 100; count++) {
    const results = {};
    for (const mode of modes) {
      const result = run({ scenario, count, mode });
      results[mode] = result;
      runs++;
      drops += result.delivered;
      contacts += result.collisions;
      longest = Math.max(longest, result.duration);
      closest = Math.min(closest, result.minDistance);
      margin = Math.min(margin, result.clearance);
      if (scenario === 'braking') {
        braking[mode].holds += result.interventions;
        braking[mode].min = Math.min(braking[mode].min, result.minDistance);
        braking[mode].time += result.duration;
      }
    }
    if (scenario === 'braking') {
      if (results.density.duration < results.fixed.duration) faster++;
      if (results.density.duration > results.fixed.duration) slower++;
    }
  }
  console.log(`${scenario} · ${100 * modes.length} koşu`);
}
console.log(`${runs} koşu tamamlandı · ${drops} teslimat · ${contacts} temas adımı`);
console.log(`En uzun süre ${longest.toFixed(2)} sn · En küçük merkez mesafesi ${closest.toFixed(6)} birim`);
console.log(`Harita sınırları korundu · Geçitte kalan en dar pay ${margin.toFixed(6)} birim`);
for (const [mode, b] of Object.entries(braking)) {
  console.log(`Ani fren · ${mode} · ortalama ${(b.time / 100).toFixed(3)} sn · ${b.holds} müdahale · en az ${b.min.toFixed(6)} birim`);
}
console.log(`Ani fren · uyarlı model sabite göre ${faster} daha hızlı, ${100 - faster - slower} eşit, ${slower} daha yavaş`);
