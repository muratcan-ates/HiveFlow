#!/usr/bin/env node
'use strict';

// The number of carriers, announced needs and delivered pods are separate
// quantities. Derive results from task owners and compare to the counters.
const assert = require('node:assert/strict');
const { create, RADIUS } = require('../src/engine.js');
const decimal = n => n.toFixed(2).replace('.', ',');
const profiles = { full:'Dolu', mixed:'Karışık', limited:'Düşük' };
const groups = new Map();

function verify(s, label) {
  assert.ok(s.finished, label);
  assert.ok(s.stats.minDistance > 2 * RADIUS, label);
  assert.equal(s.stats.collisions,0,label);
  assert.equal(s.stats.failed,s.drones.filter(d => d.state === 'failed').length,label);
  assert.equal(s.net.connected,s.drones.filter(d => d.hops !== null).length,label);
  for (const d of s.drones) {
    assert.ok(d.battery >= 8 - 1e-8 && d.battery <= 100,label);
    assert.ok(d.taskId === null && !d.queue.length,label);
  }
  assert.equal(new Set(s.tasks.map(t => t.id)).size,s.tasks.length,label);
  const completed = s.tasks.filter(t => t.status === 'delivered');
  assert.equal(completed.length,s.stats.delivered,label);
  assert.equal(s.zones.reduce((n,z) => n + z.delivered,0),completed.length,label);
  for (const z of s.zones) {
    assert.equal(completed.filter(t => t.target === z.id).length,z.delivered,label);
    assert.ok(z.delivered <= z.demand,label);
  }
}

function run(count, power, policy, autoFail, autoOutage) {
  const settings = { scenario:'discovery', count, power, policy, autoFail, autoOutage };
  const label = JSON.stringify(settings);
  const s = create(settings);
  assert.equal(s.tasks.length,0,label);
  assert.ok(s.zones.every(z => !z.detected && !z.demand && !z.assigned),label);
  s.step(180);
  verify(s,label);

  const carriers = count - 3;
  const base = Math.floor(carriers * 2/3);
  const extra = Math.floor(carriers/8);
  const demand = [Math.ceil(base/3),Math.ceil((base-1)/3),Math.floor(base/3)+extra];
  assert.ok(!s.stranded && s.endReason === null,label);
  assert.equal(s.stats.delivered,base+extra,label);
  assert.equal(s.stats.failed,Number(autoFail),label);
  assert.equal(s.tasks.length,s.stats.delivered,label);
  assert.equal(s.net.pending,0,label);
  assert.equal(s.discovery.reported,3,label);
  assert.equal(s.discovery.pending,0,label);
  const reports = s.events.filter(e => e.type === 'reported');
  let maxWait = 0;
  for (const [i,z] of s.zones.entries()) {
    const local = reports.filter(e => e.target === z.id);
    assert.ok(z.announcedAt >= z.discoveredAt + 0.2 - 1e-8,label);
    assert.equal(local.reduce((n,e) => n+e.amount,0),demand[i],label);
    assert.equal(z.detected,demand[i],label);
    assert.equal(z.demand,demand[i],label);
    assert.equal(z.delivered,demand[i],label);
    assert.equal(z.assigned,0,label);
    assert.equal(z.signal,0,label);
    for (const e of local) {
      assert.ok(e.wait >= 0.2 - 1e-8 && Number.isFinite(e.signal),label);
      maxWait = Math.max(maxWait,e.wait);
      if (autoOutage) assert.ok(e.time < 7 || e.time >= 11,label);
    }
  }
  assert.equal(s.events.filter(e => e.type === 'surge' && e.reason === 'automatic').length,1,label);
  const waves = s.events.filter(e => e.type === 'wave');
  assert.ok(waves.length >= 2 && waves[0].time >= 14,label);
  assert.equal(waves.length,s.discovery.wave,label);
  assert.ok(waves[0].amount <= Math.ceil(carriers/2),label);
  for (const e of waves) assert.equal(Object.values(e.allocations).reduce((a,b) => a+b,0),e.amount,label);
  assert.equal(waves.reduce((n,e) => n+e.amount,0),s.tasks.length,label);
  const recovered = s.events.filter(e => e.type === 'recovered').map(e => e.taskId);
  assert.equal(new Set(recovered).size,recovered.length,label);
  assert.equal(s.stats.recovered,recovered.length,label);
  if (autoFail) assert.ok(recovered.includes(s.events.find(e => e.type === 'failed').taskId),label);

  const name = (policy === 'dance' ? 'Sinyal' : 'Sırayla') + ' · ' + profiles[power];
  if (!groups.has(name)) groups.set(name,{
    runs:0, delivered:0, recovered:0, reports:0, contacts:0, longest:0, maxWait:0,
  });
  const g = groups.get(name);
  g.runs++;
  g.delivered += s.stats.delivered;
  g.recovered += s.stats.recovered;
  g.reports += reports.length;
  g.contacts += s.stats.collisions;
  g.maxWait = Math.max(g.maxWait,maxWait);
  g.longest = Math.max(g.longest,s.time);
  if (power === 'mixed' && autoOutage && autoFail) {
    const { A,B,C } = waves[0].allocations;
    console.log(name + ' · ' + count + ' robot · ilk kalkış A/B/C ' + [A,B,C].join('/') +
      ' · ' + s.stats.delivered + '/' + (base+extra) + ' teslim · ' + decimal(s.time) + ' sn');
  }
}

// Each policy replays the same starting locations, demand and disturbances.
for (const policy of ['dance','roundRobin']) {
  for (const power of Object.keys(profiles)) {
    for (const count of [12,36,64,100]) {
      for (const fail of [false,true]) {
        for (const outage of [false,true]) run(count,power,policy,fail,outage);
      }
    }
  }
}
function print(name,g) {
  console.log(name + ' · ' + g.runs + ' tam koşu · ' + g.delivered + ' teslim · ' +
    g.recovered + ' kurtarılan · ' + g.reports + ' rapor · ' + g.contacts + ' temas · ' +
    'en uzun rapor bekleyişi ' + decimal(g.maxWait) + ' sn · en uzun koşu ' +
    decimal(g.longest) + ' sn');
}
console.log('');
const totals = {};
for (const [name,g] of groups) {
  print(name,g);
  for (const [k,v] of Object.entries(g)) {
    totals[k] = k === 'longest' || k === 'maxWait' ? Math.max(totals[k] || 0,v) : (totals[k] || 0)+v;
  }
}
print('Toplam',totals);
