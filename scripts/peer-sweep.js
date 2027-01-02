#!/usr/bin/env node
'use strict';

// Reproduce the 1.2 R1 experiment for each altitude policy, changing only
// who proposes flight plans and the range of the direct radio exchange.
const assert = require('node:assert/strict');
const {create,RADIUS} = require('../src/engine.js');
const fmt = n=>n.toFixed(2).replace('.',',');
const settings={scenario:'continuous',environment:'wind',policy:'fairDance',hiveMode:'smart',
  ports:12,power:'mixed',mode:'density',autoFail:false,autoOutage:true,autoSurge:true};

function audit(s) {
  const p=s.peers;
  const rounds=s.events.filter(e=>e.type==='peerRound');
  const fallback=s.events.filter(e=>e.type==='peerFallback');
  const switches=s.events.filter(e=>e.type==='peerChoice');
  if (!p) {
    assert.equal(rounds.length+fallback.length+switches.length,0);
    return;
  }
  assert.equal(p.rounds,rounds.length);
  assert.equal(p.plans,s.airspace.levelCounts.reduce((a,b)=>a+b,0));
  assert.equal(p.plans,p.coordinated+p.solo+p.fallbacks);
  assert.equal(p.fallbacks,fallback.length);
  assert.equal(p.switches,switches.length);
  assert.ok(p.switches<=p.aligned && p.aligned<=p.coordinated && p.coordinated<=p.messages);
  for (const key of ['messages','coordinated','solo','fallbacks','aligned','switches','localChecks','remoteChecks']) {
    assert.equal(rounds.reduce((n,e)=>n+e[key],0),p[key]);
  }
  for (const e of rounds) {
    assert.equal(e.amount,e.coordinated+e.solo+e.fallbacks);
    if (e.time>=7 && e.time<11) assert.equal(e.messages,0);
  }
  for (const e of switches) {
    assert.ok(e.amount>0 && e.oldLevel!==e.level);
    assert.ok(s.airspace.levels.includes(e.level));
  }
  for (const e of fallback) assert.ok(e.from>0 && e.from!==e.robotId);
}

function run(count,target,altitude,range) {
  const s = create({...settings,count,target,altitude,
    ...(range ? {coordination:'local',peerRange:range} : {coordination:'central'})});
  s.step(18);
  assert.ok(s.setRestriction(true),s.airspace.lastError);
  s.step(27);
  assert.ok(s.setRestriction(false));
  s.step(6000);
  assert.ok(s.finished && !s.stranded,s.endReason || 'unfinished');
  assert.equal(s.stats.delivered,target);
  assert.equal(s.operation.sorties,target);
  assert.equal(s.operation.returns,target);
  assert.equal(s.tasks.length,target);
  assert.equal(s.net.pending+s.net.reservations.size+s.discovery.pending,0);
  assert.equal(s.stats.failed+s.stats.collisions+s.airspace.violations,0);
  assert.ok(s.stats.minDistance>2*RADIUS);
  assert.ok(s.drones.every(d=>d.z===0 && d.battery>=s.net.reserve));
  const deliveries=s.events.filter(e=>e.type==='delivered');
  assert.equal(deliveries.length,target);
  assert.equal(new Set(deliveries.map(e=>e.taskId)).size,target);
  for (const e of deliveries) {
    const task=s.tasks[e.taskId-1];
    assert.equal(task.status,'delivered');
    assert.equal(task.owner,e.robotId);
  }
  audit(s);
  return s;
}

let total=0, runs=0;
for (const [count,target] of [[36,100],[100,1000]]) {
  console.log('\n### '+count+' robot · '+target+' kapsül\n');
  console.log('| İrtifa | Planlama | Son teslim (sn) | Bitiş (sn) | Pil | Mesaj | Komşuyla | Tek başına | Merkezde yenilenen | İrtifa değişimi | En yakın (br) |');
  console.log('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const altitude of ['layers','adaptive']) for (const range of [0,60,120,240]) {
    const s=run(count,target,altitude,range);
    const p=s.peers;
    const results=p ? [p.messages,p.coordinated,p.solo,p.fallbacks,p.switches] : Array(5).fill('—');
    console.log('| '+[altitude==='layers'?'Üç katman':'Akıllı',range ? range+' br' : 'Merkez',
      fmt(s.operation.lastDelivery),fmt(s.time),fmt(s.airspace.energy),...results,fmt(s.stats.minDistance)].join(' | ')+' |');
    total+=s.stats.delivered;
    runs++;
  }
}
console.log('\n'+runs+' koşu · '+total+' teslimat · 0 temas · 0 saha ihlali');
