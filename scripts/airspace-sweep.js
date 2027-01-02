#!/usr/bin/env node
'use strict';

// Same timed controller, service demand, automatic radio outage, late request
// and fleet in each row. Only buildings, wind or the R1 schedule changes.
const assert = require('node:assert/strict');
const {create, RADIUS} = require('../src/engine.js');
const fmt = n => n.toFixed(2).replace('.',',');
const conditions = [
  ['Açık arazi','clear',false],
  ['Binalar','urban',false],
  ['Binalar + rüzgâr','wind',false],
  ['Binalar + rüzgâr + R1','wind',true],
];

function run(count,target,environment,closure) {
  const s = create({scenario:'continuous',hiveMode:'smart',count,target,ports:12,policy:'fairDance',
    power:'mixed',mode:'density',autoFail:false,autoOutage:true,autoSurge:true,environment});
  if (closure) {
    s.step(17);
    assert.ok(s.setRestriction(true),s.airspace.lastError);
    s.step(38);
    assert.ok(s.setRestriction(false));
  }
  s.step(6000);
  const a = s.airspace;
  assert.ok(s.finished && !s.stranded,s.endReason || 'incomplete');
  assert.equal(s.stats.failed+s.stats.collisions+a.violations,0);
  assert.ok(s.stats.minDistance > 2*RADIUS);
  assert.equal(s.net.pending+s.net.reservations.size+s.discovery.pending,0);
  assert.ok(s.drones.every(d=>d.battery>=s.net.reserve));
  assert.equal(s.stats.delivered,target);
  assert.equal(s.operation.sorties,target);
  assert.equal(s.operation.returns,target);
  assert.equal(s.tasks.length,target);
  const deliveries = s.events.filter(e=>e.type==='delivered');
  assert.equal(deliveries.length,target);
  assert.equal(new Set(deliveries.map(e=>e.taskId)).size,target);
  for (const e of deliveries) {
    const task = s.tasks[e.taskId-1];
    assert.equal(task.owner,e.robotId);
    assert.equal(task.status,'delivered');
  }
  assert.equal(s.events.filter(e=>e.type==='rerouted').length,a.rerouted);
  assert.equal(a.rerouted>0,closure);
  assert.equal(a.detours>0,environment!=='clear');
  if (environment!=='wind') assert.ok(Math.abs(a.energy-a.distance/24-target)<1e-6);
  return s;
}

let runs = 0, delivered = 0;
for (const [count,target] of [[36,100],[100,1000]]) {
  console.log('\n'+count+' robot · '+target+' kapsül · 12 şarj noktası');
  console.log('| Hava sahası | Son teslim (sn) | Bitiş (sn) | Yol (br) | Pil (puan) | Dolaylı rota | Yeni rota | En yakın geçiş (br) |');
  console.log('|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const [name,environment,closure] of conditions) {
    const s = run(count,target,environment,closure);
    const a = s.airspace;
    console.log('| '+[name,fmt(s.operation.lastDelivery),fmt(s.time),fmt(a.distance),fmt(a.energy),
      a.detours,a.rerouted,fmt(s.stats.minDistance)].join(' | ')+' |');
    runs++;
    delivered += s.stats.delivered;
  }
}
console.log('\n'+runs+' koşu · '+delivered+' teslim · 0 temas adımı · 0 saha ihlali');
