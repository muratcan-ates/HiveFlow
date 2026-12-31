#!/usr/bin/env node
'use strict';

// Reproducible matrix, including expected partial missions. Never equate
// "finished" with success when the fleet or the battery budget is exhausted.
const assert = require('node:assert/strict');
const { create, RADIUS } = require('../src/engine.js');

const groups = new Map();
const format = n => n.toFixed(2).replace('.', ',');
const profiles = { full:'Dolu', mixed:'Karışık', limited:'Düşük' };

function run(count, power, autoOutage, failures, isolated = false) {
  const label = JSON.stringify({ count, power, autoOutage, failures, isolated });
  const s = create({ scenario:'network', count, power, autoOutage, autoFail:failures > 0 });
  if (isolated) for (const d of s.drones) assert.ok(s.mute(d.id, true), label);
  if (failures === 2) {
    s.step(9);
    assert.ok(s.fail(1), label);
  }
  s.step(150);
  assert.ok(s.finished && s.time <= 150, label);
  assert.equal(s.stats.failed, failures, label);
  assert.equal(s.stats.collisions, 0, label);
  assert.ok(s.stats.minDistance > 2 * RADIUS, label);
  assert.equal(Number.isFinite(s.stats.minDistance), count > 1, label);
  for (const d of s.drones) {
    assert.ok(d.battery >= 8 - 1e-8 && d.battery <= 100, label);
    assert.ok(d.taskId === null && !d.queue.length, label);
  }

  const expected = count === 1 ? 'failed' : isolated ? 'offline' :
    failures && power === 'limited' ? 'energy' : null;
  const missing = expected ? failures : 0;
  assert.equal(s.endReason, expected, label);
  assert.equal(s.stranded, Boolean(missing), label);
  assert.equal(s.net.pending, missing, label);
  assert.equal(s.stats.delivered, count - missing, label);
  assert.equal(s.stats.recovered, failures - missing, label);
  if (expected === 'energy') assert.ok(s.net.excluded > 0, label);

  assert.equal(new Set(s.tasks.map(t => t.id)).size, count, label);
  assert.equal(s.tasks.filter(t => t.status === 'open' && t.owner === null).length, missing, label);
  for (const z of s.zones) {
    const tasks = s.tasks.filter(t => t.target === z.id);
    assert.equal(tasks.length, z.demand, label);
    assert.equal(tasks.filter(t => t.status === 'delivered').length, z.delivered, label);
  }
  assert.equal(s.zones.reduce((n,z) => n + z.delivered, 0), count - missing, label);
  const recovered = s.events.filter(e => e.type === 'recovered');
  assert.equal(recovered.length, s.stats.recovered, label);
  assert.equal(new Set(recovered.map(e => e.taskId)).size, recovered.length, label);
  const decisions = s.events.filter(e => e.type === 'handover');
  assert.equal(decisions.length, s.stats.handovers, label);
  for (const e of decisions) {
    assert.equal(e.invited, e.invalidated + e.excluded + e.bids, label);
    assert.ok(e.hops >= 1 && e.wait >= 0.4 * e.hops - 1e-8, label);
    if (autoOutage) assert.ok(e.time > 11, label);
    assert.equal(e.robotId, e.offers[0].robotId, label);
    assert.ok(e.offers.every(o => o.remaining >= 8 - 1e-8), label);
  }

  const name = count === 1 ? 'Tek robot' : isolated ? 'Tüm radyolar kapalı' :
    profiles[power] + (autoOutage ? ' · 7–11 sn kesinti' : ' · otomatik kesinti kapalı');
  if (!groups.has(name)) groups.set(name, {
    runs:0, complete:0, delivered:0, missing:0, recovered:0, contacts:0, waits:[],
  });
  const g = groups.get(name);
  g.runs++;
  if (!s.stranded) g.complete++;
  g.delivered += s.stats.delivered;
  g.missing += s.net.pending;
  g.recovered += s.stats.recovered;
  g.contacts += s.stats.collisions;
  g.waits.push(...decisions.map(e => e.wait));
  if (count === 36 && failures === 1 && !isolated) {
    const first = decisions[0];
    const detail = first ? 'ilk devir ' + format(first.time) + ' sn' : 'enerji yetersiz';
    console.log(name + ' · 36 robot · ' + s.stats.delivered + '/36 teslim · ' +
      detail + ' · bitiş ' + format(s.time) + ' sn');
  }
}

// Four fleet sizes × three profiles × two radio conditions × three failure
// plans. The second failure occurs at 9 s on robot 1 in each of these fleets.
for (const power of Object.keys(profiles)) {
  for (const outage of [false, true]) {
    for (const count of [12, 36, 64, 100]) {
      for (const n of [0, 1, 2]) run(count, power, outage, n);
    }
  }
}
run(1, 'full', true, 1);
run(12, 'full', false, 1, true);
console.log('');
const totals = { runs:0, complete:0, delivered:0, missing:0, recovered:0, contacts:0 };
for (const [name, g] of groups) {
  for (const key of Object.keys(totals)) totals[key] += g[key];
  const mean = g.waits.length ? format(g.waits.reduce((a,b) => a+b, 0) / g.waits.length) + ' sn' : '—';
  console.log(name + ' · ' + g.complete + '/' + g.runs + ' tam · ' + g.delivered +
    ' teslim · ' + g.missing + ' açık · ' + g.recovered + ' kurtarılan · ' +
    g.contacts + ' temas · ortalama devir bekleme süresi ' + mean);
}
console.log('Toplam ' + totals.runs + ' koşu · ' + totals.complete + ' tam · ' +
  (totals.runs - totals.complete) + ' eksik · ' + totals.delivered + ' teslim · ' +
  totals.missing + ' açık · ' + totals.recovered + ' kurtarılan · ' + totals.contacts + ' temas');
