#!/usr/bin/env node
'use strict';

// Re-run each schedule on the same fleet. Every interval is [cut,join]
// in simulated seconds. Count a modified ID once per synchronization.
const assert = require('node:assert/strict');
const { create, RADIUS } = require('../src/engine.js');
const fmt = value => value.toFixed(2).replace('.',',');
const schedules = [
  ['Bağlı',[]],
  ['Tek kesinti',[[12,150]]],
  ['Üç kesinti',[[12,70],[90,150],[170,220]]],
  ['Yerel başlangıç',[[0,250]]],
];
let runs = 0, delivered = 0;

function checkJoin(s) {
  const m = s.mesh;
  const changes = new Set();
  for (const r of m.replicas) {
    const rows = m.rows(r.hubId);
    assert.equal(rows.length,r.known);
    assert.equal(rows.filter(t=>t.status==='delivered').length,r.delivered);
    const written = rows.filter(t=>t.revision>0);
    assert.equal(written.length,r.pending);
    for (const row of written) {
      assert.equal(row.authority,r.hubId);
      assert.ok(!changes.has(row.taskId));
      changes.add(row.taskId);
    }
  }
  assert.equal(changes.size,m.pending);
  const before = m.merged;
  assert.ok(s.setPartition(false));
  assert.equal(m.merged-before,changes.size);
  assert.equal(m.pending,0);
  for (const r of m.replicas) {
    assert.equal(r.pending,0);
    assert.equal(r.known,s.tasks.length);
    assert.equal(r.delivered,s.stats.delivered);
  }
}

function run(count,target,ports,name,intervals) {
  const s = create({scenario:'continuous',hiveMode:'smart',count,target,ports,policy:'fairDance',
    power:'mixed',mode:'density',autoFail:true,autoOutage:true,autoSurge:true});
  for (const [cut,join] of intervals) {
    s.step(cut-s.time);
    assert.ok(s.setPartition(true));
    s.step(join-s.time);
    checkJoin(s);
  }
  s.step(6000);
  const m = s.mesh;
  assert.ok(s.finished && !s.stranded,s.endReason || 'incomplete');
  assert.equal(s.stats.delivered,target);
  assert.equal(s.tasks.length,target);
  assert.equal(s.stats.failed,1);
  assert.equal(s.stats.recovered,1);
  assert.equal(s.net.pending+s.net.reservations.size+s.discovery.pending+m.pending,0);
  assert.equal(s.stats.collisions,0);
  assert.ok(s.stats.minDistance > 2*RADIUS);
  assert.ok(s.drones.every(d=>d.battery>=s.net.reserve));
  assert.equal(m.merges,intervals.length);
  let split = false, local = 0, assigned = 0, merged = 0;
  const ids = new Set();
  for (const e of s.events) {
    if (e.type === 'split') split = true;
    if (e.type === 'merged') { split = false; merged += e.amount; }
    if (split && e.type === 'localWave') assigned += e.amount;
    if (split && e.type === 'handover') assigned++;
    if (e.type !== 'delivered') continue;
    const task = s.tasks[e.taskId-1];
    assert.ok(!ids.has(e.taskId));
    ids.add(e.taskId);
    assert.equal(task.owner,e.robotId);
    assert.equal(task.hubId,e.hubId);
    assert.equal(task.status,'delivered');
    if (split) local++;
  }
  assert.equal(ids.size,target);
  assert.equal(m.localDelivered,local);
  assert.equal(m.localAssigned,assigned);
  assert.equal(m.merged,merged);
  runs++;
  delivered += ids.size;
  console.log([count+' robot',target+' kapsül',ports+' nokta',name,assigned+' yerel atama',
    local+' yerel teslim',merged+' güncelleme','son teslim '+fmt(s.operation.lastDelivery),
    'bitiş '+fmt(s.time),'en yakın geçiş '+fmt(s.stats.minDistance)].join(' · '));
}

for (const config of [[36,100,12],[100,1000,12],[100,1000,3]]) {
  for (const [name,intervals] of schedules) run(...config,name,intervals);
}
console.log(runs+' koşu · '+delivered+' teslim · 0 temas adımı');
