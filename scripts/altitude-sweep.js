#!/usr/bin/env node
'use strict';

// Compare three flight policies under identical wind and demand. The control
// actually climbs to 16 and descends, so both groups pay for vertical travel.
const assert = require('node:assert/strict');
const {create,RADIUS} = require('../src/engine.js');
const fmt = v => v.toFixed(2).replace('.',',');
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b);

function run(count,target,altitude,restricted) {
  const s = create({scenario:'continuous',hiveMode:'smart',policy:'fairDance',mode:'density',
    environment:'wind',power:'mixed',count,target,ports:12,altitude,
    autoFail:false,autoSurge:true,autoOutage:true});
  const a = s.airspace;
  if (restricted) {
    s.step(18);
    assert.ok(s.setRestriction(true),a.lastError);
    s.step(27);
    assert.ok(s.setRestriction(false));
  }
  s.step(6000);
  assert.ok(s.finished && !s.stranded,s.endReason || 'unfinished');
  assert.equal(s.stats.delivered,target);
  assert.equal(s.operation.sorties,target);
  assert.equal(s.operation.returns,target);
  assert.equal(s.tasks.length,target);
  assert.equal(s.net.pending+s.net.reservations.size+s.discovery.pending,0);
  const ids = new Set();
  let passes = 0,changes = 0;
  for (const e of s.events) {
    if (e.type==='overflight') {
      const b = a.buildings.find(b=>b.id===e.buildingId);
      assert.ok(b && b.height+8<=e.level);
      passes++;
    }
    if (e.type==='rerouted') changes++;
    if (e.type!=='delivered') continue;
    const t = s.tasks[e.taskId-1];
    assert.equal(t.status,'delivered');
    assert.equal(t.owner,e.robotId);
    assert.ok(!ids.has(e.taskId));
    ids.add(e.taskId);
  }
  assert.equal(ids.size,target);
  assert.equal(s.stats.collisions+a.violations+s.stats.failed,0);
  assert.ok(s.stats.minDistance>2*RADIUS);
  assert.ok(s.drones.every(d=>d.z===0 && d.battery>=s.net.reserve));
  assert.equal(a.rerouted,changes);
  assert.equal(changes>0,restricted);
  assert.equal(a.overflights,passes);
  if (altitude==='low') {
    assert.equal(passes,0);
    assert.equal(a.peakAltitude,16);
  }
  if (altitude==='layers') {
    assert.ok(passes>0);
    assert.equal(a.peakAltitude,48);
  }
  assert.ok(a.levels.includes(a.peakAltitude));
  assert.ok(a.levelCounts[0]>0 && (altitude==='low' || a.levelCounts[1]>0));
  near(a.climb,a.descent);
  near(a.verticalEnergy,a.climb/12+a.descent/48);
  assert.ok(a.energy>a.verticalEnergy+target);
  return s;
}

let total=0, runs=0;
for (const [count,target] of [[36,100],[100,1000]]) {
  console.log('\n### '+count+' robot · '+target+' kapsül\n');
  console.log('| Seyir (br) | R1 | Son teslim (sn) | Bitiş (sn) | Bina üstü | Yeni rota | Yatay yol (br) | Tırmanış (br) | Dikey pil | Toplam pil | En yakın geçiş (br) |');
  console.log('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const restricted of [false,true]) for (const altitude of ['low','layers','adaptive']) {
    const s = run(count,target,altitude,restricted);
    const a = s.airspace;
    console.log('| '+[{low:'16',layers:'16/32/48',adaptive:'Akıllı'}[altitude],restricted?'18–45 sn kapalı':'Açık',fmt(s.operation.lastDelivery),
      fmt(s.time),a.overflights,a.rerouted,fmt(a.distance-a.climb-a.descent),fmt(a.climb),
      fmt(a.verticalEnergy),fmt(a.energy),fmt(s.stats.minDistance)].join(' | ')+' |');
    total+=s.stats.delivered;
    runs++;
  }
}
console.log('\n'+runs+' koşu · '+total+' teslimat · 0 temas · 0 saha ihlali');
