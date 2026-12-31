#!/usr/bin/env node
'use strict';

// Replay the public controls. All times are simulation seconds, including the
// regional 300-second checkpoint. No policy can read the future demand.
const assert = require('node:assert/strict');
const { create, RADIUS } = require('../src/engine.js');
const decimal = n => n.toFixed(2).replace('.',',');

function run(options,expected) {
  const s = create(options);
  s.step(120000);
  const drops = s.events.filter(e => e.type === 'delivered');
  assert(s.finished && !s.stranded, s.endReason || 'timeout');
  assert.equal(s.stats.collisions,0);
  assert(s.stats.minDistance >= 2*RADIUS);
  assert.equal(s.operation.target,expected);
  assert.equal(s.stats.delivered,expected);
  assert.equal(s.tasks.length,expected);
  assert.equal(drops.length,expected);
  assert.equal(new Set(drops.map(e => e.taskId)).size,expected);
  assert.equal(s.net.pending + s.net.reservations.size,0);
  assert.equal(s.operation.queue.length+s.operation.docks.length,0);
  assert(s.tasks.every(t => t.status === 'delivered' && t.reportedAt >= t.observedAt));
  assert(s.drones.every(d => d.battery >= s.net.reserve));
  return { s, drops };
}

const handover = run({drill:'handover'},100);
const hand = handover.s.events.find(e => e.type === 'handover');
const rank = handover.drops.findIndex(e => e.taskId === hand.taskId)+1;
const firstCharge = handover.s.events.find(e => e.type === 'charged' && e.robotId === hand.robotId);
assert.equal(hand.taskId,35);
assert.equal(hand.robotId,5);
assert.equal(handover.s.net.invalidated,0);
assert(hand.time - firstCharge.time <= .4 + 1e-8);
assert.equal(rank,2);
console.log('Kapsül devri · B·35 · '+decimal(hand.wait)+' sn bekleme · '+rank+'. teslim · '+
  decimal(handover.drops[rank-1].time)+' sn · 100/100');

const patrol = run({drill:'scout'},102);
const {temporaryScans,resumed} = patrol.s.discovery;
const late = patrol.s.events.find(e => e.type === 'reported' && e.target === 'A' && e.time > 18);
assert(late && late.amount === 2 && late.robotId === 4);
assert(temporaryScans > 0 && temporaryScans === resumed);
assert(patrol.drops.every(e => e.robotId === 4));
console.log('Son taşıyıcı · HF-004 · ek rapor '+decimal(late.time)+' sn · '+resumed+' kez taşıyıcı rolüne döndü · 102/102');

for (const [policy,name] of [['dance','Dans sinyali'],['fairDance','Dengeli dans'],['roundRobin','Sırayla']]) {
  const {s,drops} = run({scenario:'continuous',count:100,target:1000,ports:12,policy},1000);
  assert.equal(s.stats.recovered,1);
  const byZone = s.zones.map(z => drops.filter(d => d.target === z.id));
  const early = byZone.map(jobs => jobs.filter(d => d.time <= 300).length);
  const half = byZone.map(jobs => decimal(jobs[Math.ceil(jobs.length/2)-1].time));
  const longest = byZone.map(jobs => decimal(jobs.reduce((worst,d,i) =>
    i ? Math.max(worst,d.time-jobs[i-1].time) : worst,0)));
  assert.deepEqual(s.zones.map(z => z.service.by300),early);
  assert.deepEqual(s.zones.map(z => decimal(z.service.longestGap)),longest);
  assert.deepEqual(s.zones.map(z => z.service.first),byZone.map(jobs => jobs[0].time));
  console.log(name+' · 300. sn A/B/C '+early.join('/')+' · yarı hedef (sn) '+half.join('/')+
    ' · en uzun iki teslim arası (sn) '+longest.join('/')+' · son teslim '+decimal(s.operation.lastDelivery)+' sn · 1.000/1.000');
}
