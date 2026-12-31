#!/usr/bin/env node
'use strict';

// Paired experiments. Identical manual controls, including the same
// listening schedule for direct and relay. The demo seed is kept separate.
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine.js');
const base={scenario:'continuous',environment:'wind',altitude:'layers',coordination:'local',
  peerRange:120,ports:12,hiveMode:'smart',policy:'fairDance',mode:'density',
  power:'mixed',autoSurge:true,autoOutage:true,autoFail:false};

function verify(s) {
  const p=s.peers, c=p.channel;
  assert.ok(s.finished && !s.stranded,s.endReason || 'unfinished');
  assert.equal(s.stats.failed+s.stats.collisions+s.airspace.violations,0);
  assert.ok(s.stats.minDistance>2*RADIUS);
  assert.equal(s.mesh.merges,1);
  assert.equal(s.mesh.pending+s.net.pending+s.net.reservations.size+s.discovery.pending,0);
  assert.ok(s.drones.every(d=>d.z===0 && d.battery>=s.net.reserve && !d.staged));
  const n=s.operation.target;
  const records=s.events.filter(e=>e.type==='delivered');
  for (const value of [s.stats.delivered,s.operation.sorties,s.operation.returns,s.tasks.length,
    records.length,new Set(records.map(e=>e.taskId)).size]) assert.equal(value,n);
  for (const e of records) {
    assert.equal(s.tasks[e.taskId-1].owner,e.robotId);
    assert.equal(s.tasks[e.taskId-1].status,'delivered');
  }
  const relays=s.events.filter(e=>e.type==='peerRelay');
  assert.equal(p.plans,p.coordinated+p.fallbacks+p.solo);
  assert.equal(c.pending,0);
  assert.equal(c.sent,c.received+c.dropped+c.rejected);
  assert.equal(p.messages,c.usedDirect+c.usedRelay);
  assert.equal(c.usedRelay,relays.reduce((sum,e)=>sum+e.amount,0));
  assert.equal(c.recovered,relays.filter(e=>!e.direct).length);
  assert.ok(c.maxAgeMs<=1500);
  if (c.mode==='direct') assert.equal(c.forwarded+c.usedRelay,0);
  if (!c.loss) assert.equal(c.dropped,0);
  if (c.loss===100) assert.equal(c.received+c.rejected+p.messages,0);
  for (const e of relays) assert.equal(new Set([e.from,e.via,e.robotId]).size,3);
}

function run(count,target,delayMs,loss,seed,channel,options={}) {
  const s=create({...base,...options,count,target,delayMs,loss,seed,channel});
  for (const [t,control,value] of [[18,'setRestriction',true],[20,'setPartition',true],
    [45,'setRestriction',false],[60,'setPartition',false]]) {
    s.step(t-s.time);
    assert.ok(s[control](value),s.airspace.lastError || control);
  }
  s.step(6000);
  verify(s);
  return s;
}

const fmt=x=>x.toFixed(2).replace('.',',');
let runs=0, delivered=0;
function sweep(count,target,seeds,settings) {
  console.log('\n### '+count+' robot · '+target+' kapsül\n');
  console.log('| ms | Kayıp | Dizi | Kanal | Bitiş (sn) | Pil | Gönderim | Kayıp paket | Kullanılan aktarım | Sadece aktarma | Merkezde yenilenen |');
  console.log('|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const [delayMs,loss] of settings) for (const seed of seeds) {
    for (const channel of ['direct','relay']) {
      const s=run(count,target,delayMs,loss,seed,channel), c=s.peers.channel;
      const row=[delayMs,'%'+loss,seed,channel==='direct'?'Doğrudan':'Aktarmalı',fmt(s.time),
        fmt(s.airspace.energy),c.sent,c.dropped,c.usedRelay,c.recovered,s.peers.fallbacks];
      console.log('| '+row.join(' | ')+' |');
      runs++;
      delivered+=s.stats.delivered;
    }
  }
}

module.exports={run,fmt};
if (require.main===module) {
  sweep(36,100,[42,7,91],[[300,20],[300,50]]);
  sweep(100,100,[42],[[100,20],[300,20],[600,20],[300,0],[300,50],[300,100]]);
  sweep(100,1000,[42],[[300,20]]);
  console.log('\n'+runs+' koşu · '+delivered+' teslimat · 0 temas · 0 saha ihlali');
}
