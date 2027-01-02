#!/usr/bin/env node
'use strict';

// Reproducible acceptance cases. The singleton failure must report an unmet
// mission, not a fictitious delivery or an indefinitely running simulation.
const assert = require('node:assert/strict');
const { create, DT, RADIUS } = require('../src/engine.js');
const groups = new Map();

function run(count, mode, plan) {
  const s = create({ scenario: 'relay', count, mode, autoFail: plan === 'auto' });
  const label = JSON.stringify({ count, mode, plan });
  const failures = plan === 'auto' ? 1 : plan.length;
  const expected = failures === count ? 0 : count;
  const ids = new Set(s.tasks.map(t => t.id));
  assert.equal(ids.size, count, label);
  assert.equal(new Set(s.tasks.map(t => t.owner)).size, count, label);

  // Disable specified peers during their first outbound leg. A peer may
  // already have won a previous auction, so transfers can outnumber failures.
  const schedule = plan === 'auto' ? [] : plan;
  let next = 0;
  const limit = 60 + 60 * failures;
  for (let i = 0; !s.finished && i < limit / DT; i++) {
    if (next < schedule.length && s.time >= schedule[next][0]) {
      assert.equal(s.fail(schedule[next++][1]), true, label);
    }
    s.step();
    for (const d of s.drones) {
      if (!(d.x >= RADIUS && d.x <= 1000 - RADIUS && d.y >= RADIUS && d.y <= 600 - RADIUS)) {
        assert.fail(label + ' · harita dışı robot ' + d.id + ' · t=' + s.time);
      }
    }
  }
  assert.equal(next, schedule.length, label);
  assert.ok(s.finished && s.time <= limit, label + ' · zaman aşımı');
  assert.equal(s.stranded, expected === 0, label);
  assert.equal(s.stats.failed, failures, label);
  assert.equal(s.stats.collisions, 0, label);
  assert.ok(s.stats.minDistance > 2 * RADIUS, label);
  assert.equal(Number.isFinite(s.stats.minDistance), count > 1, label);
  assert.equal(s.stats.delivered, expected, label);
  assert.equal(s.stats.recovered, expected ? failures : 0, label);
  assert.equal(s.tasks.length, count, label);
  assert.deepEqual(new Set(s.tasks.map(t => t.id)), ids, label);
  assert.equal(s.tasks.filter(t => t.status === 'delivered').length, expected, label);
  assert.equal(s.tasks.filter(t => t.status === 'open').length, count - expected, label);
  assert.equal(s.zones.reduce((n,z) => n + z.demand, 0), count, label);
  for (const z of s.zones) {
    assert.equal(z.delivered, expected ? z.demand : 0, label);
    assert.equal(s.tasks.filter(t => t.target === z.id).length, z.demand, label);
  }
  const events = type => s.events.filter(e => e.type === type);
  const recovered = events('recovered').map(e => e.taskId);
  assert.equal(events('failed').length, failures, label);
  assert.equal(events('handover').length, s.stats.handovers, label);
  assert.equal(events('pickup').length, s.stats.recovered, label);
  assert.equal(recovered.length, s.stats.recovered, label);
  assert.equal(new Set(recovered).size, s.stats.recovered, label);
  for (const id of recovered) {
    assert.ok(events('pickup').some(e => e.taskId === id), label);
    assert.ok(events('handover').some(e => e.taskId === id), label);
  }

  const name = plan === 'auto' ? '1–100 robot, 8. saniyede arıza' :
    plan.length ? '4, 8 ve 12. saniyelerde arıza' : 'Arızasız';
  if (!groups.has(name)) groups.set(name, {
    runs: 0, complete: 0, stranded: 0, delivered: 0, recovered: 0,
    handovers: 0, contacts: 0, longest: 0, closest: Infinity,
  });
  const g = groups.get(name);
  g.runs++;
  if (s.stranded) g.stranded++;
  else g.complete++;
  g.delivered += s.stats.delivered;
  g.recovered += s.stats.recovered;
  g.handovers += s.stats.handovers;
  g.contacts += s.stats.collisions;
  g.longest = Math.max(g.longest, s.time);
  g.closest = Math.min(g.closest, s.stats.minDistance);
  if (plan === 'auto' && [1, 2, 12, 36, 64, 100].includes(count)) {
    console.log(count + ' robot · ' + s.stats.delivered + '/' + count + ' teslim · ' +
      s.time.toFixed(2) + ' sn · ' + (s.stranded ? 'devralan yok' : 'tamamlandı'));
  }
}

for (let count = 1; count <= 100; count++) run(count, 'density', 'auto');
for (const mode of ['density', 'fixed', 'off']) {
  for (const count of [4, 12, 36, 64, 100]) {
    run(count, mode, []);
    run(count, mode, [[4, 1], [8, 2], [12, 3]]);
  }
}
for (const [name, g] of groups) {
  console.log(name + ' · ' + g.runs + ' koşu · ' + g.complete + ' tam · ' + g.stranded +
    ' eksik · ' + g.delivered + ' teslim · ' + g.handovers + ' devir · ' + g.recovered +
    ' kurtarılan görev · ' + g.contacts + ' temas · en uzun ' + g.longest.toFixed(2) +
    ' sn · en küçük aralık ' + g.closest.toFixed(6) + ' birim');
}
