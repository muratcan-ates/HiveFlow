#!/usr/bin/env node
'use strict';

// Same 72 fleet cases and two failure controls as the 0.4 network sweep.
// Count deliveries, distinct recovered pods and completed charges separately.
const assert = require('node:assert/strict');
const { create, RADIUS } = require('../src/engine.js');
const groups = new Map();
const profiles = { full:'Dolu', mixed:'Karışık', limited:'Düşük' };
const decimal = x => x.toFixed(2).replace('.', ',');

function run(count, power, autoOutage, failures, isolated = false) {
  const caseName = JSON.stringify({ count, power, autoOutage, failures, isolated });
  const s = create({ scenario:'recharge', count, power, autoOutage, autoFail:failures > 0 });
  if (isolated) for (const d of s.drones) assert.ok(s.mute(d.id, true), caseName);
  if (failures === 2) {
    s.step(9);
    assert.ok(s.fail(1), caseName);
  }
  s.step(240);
  const reason = count === 1 ? 'failed' : isolated ? 'offline' : null;
  const missing = reason ? 1 : 0;
  assert.ok(s.finished && s.time <= 240, caseName);
  assert.equal(s.endReason, reason, caseName);
  assert.equal(s.stranded, Boolean(missing), caseName);
  assert.equal(s.stats.failed, failures, caseName);
  assert.equal(s.stats.collisions, 0, caseName);
  assert.ok(s.stats.minDistance > 2 * RADIUS, caseName);
  assert.equal(s.stats.delivered, count - missing, caseName);
  assert.equal(s.net.pending, missing, caseName);
  assert.equal(s.tasks.filter(t => t.status === 'open' && t.owner == null).length, missing, caseName);
  for (const z of s.zones) {
    const tasks = s.tasks.filter(t => t.target === z.id);
    assert.equal(tasks.length, z.demand, caseName);
    assert.equal(tasks.filter(t => t.status === 'delivered').length, z.delivered, caseName);
  }
  assert.equal(s.zones.reduce((n,z) => n + z.delivered, 0), count - missing, caseName);
  for (const d of s.drones) {
    assert.ok(d.battery >= 8 - 1e-8 && d.battery <= 100, caseName);
    assert.ok(d.taskId === null && !d.queue.length, caseName);
  }

  const events = type => s.events.filter(e => e.type === type);
  const recovered = events('recovered').map(e => e.taskId);
  assert.equal(new Set(recovered).size, recovered.length, caseName);
  assert.equal(s.stats.recovered, recovered.length, caseName);
  // A self-pickup after charging is a recovered pod, not a change of carrier.
  // Count delivered pods by their original and final owners, not by bids.
  const rescued = s.tasks.filter(t => t.status === 'delivered' && t.transfers);
  assert.deepEqual(new Set(recovered), new Set(rescued.map(t => t.id)), caseName);
  const self = rescued.filter(t => t.owner === t.originalOwner).length;
  assert.equal(s.stats.handovers, events('handover').length, caseName);
  for (const e of events('handover')) {
    assert.equal(e.invited, e.invalidated + e.excluded + e.bids, caseName);
    assert.ok(e.hops >= 1 && e.wait + 1e-8 >= 0.4 * e.hops, caseName);
    assert.ok(e.offers.every(o => o.remaining >= 8 - 1e-8), caseName);
  }
  const { returns, cycles, rejoined } = s.charging;
  assert.equal(returns, events('recall').length, caseName);
  assert.equal(cycles, events('charged').length, caseName);
  assert.equal(rejoined, events('rejoined').length, caseName);
  assert.equal(cycles, s.drones.reduce((n,d) => n + d.charges, 0), caseName);
  if (!failures || isolated || count === 1) assert.equal(returns, 0, caseName);
  if (power === 'limited' && failures && !reason) assert.ok(cycles && rejoined, caseName);
  assert.equal(s.charging.dock,null,caseName);
  assert.equal(s.charging.queue.length,0,caseName);
  assert.ok(s.drones.every(d => d.state === 'done' || d.state === 'failed'),caseName);

  const name = count === 1 ? 'Tek robot' : isolated ? 'Radyolar kapalı' :
    profiles[power] + (autoOutage ? ' · 7–11 sn kesinti' : ' · otomatik kesinti kapalı');
  if (!groups.has(name)) groups.set(name, {
    runs:0, complete:0, delivered:0, missing:0, recovered:0, other:0, self:0,
    returns:0, cycles:0, rejoined:0, contacts:0,
  });
  const g = groups.get(name);
  g.runs++;
  if (!s.stranded) g.complete++;
  g.delivered += s.stats.delivered;
  g.missing += s.net.pending;
  g.recovered += s.stats.recovered;
  g.other += rescued.length - self;
  g.self += self;
  g.returns += returns;
  g.cycles += cycles;
  g.rejoined += rejoined;
  g.contacts += s.stats.collisions;
  if (power === 'limited' && autoOutage && failures === 1) {
    console.log(name + ' · ' + count + ' robot · ' + s.stats.delivered + ' teslim · ' +
      cycles + ' şarj · ' + rejoined + ' yeniden kalkış · bitiş ' + decimal(s.time) + ' sn');
  }
}

// Optional exhaustive check of fleet size, with the same battery budget
// that left a pod open in the previous version.
if (process.argv.includes('--range')) {
  for (const outage of [false,true]) {
    for (let count = 1; count <= 100; count++) run(count, 'limited', outage, 1);
  }
} else {
  for (const power of Object.keys(profiles)) {
    for (const outage of [false, true]) {
      for (const count of [12, 36, 64, 100]) {
        for (const failures of [0, 1, 2]) run(count, power, outage, failures);
      }
    }
  }
  run(1, 'full', true, 1);
  run(12, 'full', false, 1, true);
}
console.log('');
const totals = {};
function print(name, g) {
  console.log(name + ' · ' + g.complete + '/' + g.runs + ' tam · ' + g.delivered +
    ' teslim · ' + g.missing + ' açık · ' + g.recovered + ' kurtarılan (' +
    g.other + ' başka robot, ' + g.self + ' ilk taşıyıcı) · ' +
    g.returns + ' dönüş isteği · ' + g.cycles + ' şarj · ' + g.rejoined +
    ' yeniden kalkış · ' + g.contacts + ' temas');
}
for (const [name,g] of groups) {
  print(name,g);
  for (const [k,v] of Object.entries(g)) totals[k] = (totals[k] || 0) + v;
}
print('Toplam',totals);
