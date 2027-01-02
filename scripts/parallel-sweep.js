#!/usr/bin/env node
'use strict';
// Compare the independent cohort scheduler with the common wave.
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine.js');
const options={scenario:'continuous',environment:'wind',altitude:'layers',coordination:'local',
  peerRange:120,ports:12,hiveMode:'smart',policy:'fairDance',mode:'density',power:'mixed',
  autoSurge:true,autoOutage:true,autoFail:false,channel:'adaptive',radioPower:true,
  delayMs:300,loss:20,seed:42,subswarm:true,elections:true,dispatch:'adaptive',
  chargingPolicy:'mission',emergency:true};
const sum=s=>s.drones.reduce((n,d)=>n+d.battery,0);
const near=(a,b)=>assert(Math.abs(a-b)<1e-6,a+' vs '+b);
const fmt=x=>x==null?'—':x.toFixed(2).replace('.',',');
const events=(s,type)=>s.events.filter(e=>e.type===type);
function trial(count,parallel,disrupted=true){
  const small=count===36;
  const s=create({...options,count,target:small?100:1000,ports:small?3:12,seed:small?4:42,parallel});
  const initial=sum(s);
  if(disrupted)for(const [t,cmd,value] of [[18,'setRestriction',true],[20,'setPartition',true],
    [45,'setRestriction',false],[60,'setPartition',false]]){
    s.step(t-s.time);
    assert(s[cmd](value),s.airspace.lastError||cmd);
  }
  const start=performance.now();
  s.step(6000);
  const op=s.operation,e=s.energy,p=op.parallel;
  assert(s.finished&&!s.stranded,s.endReason||'unfinished');
  assert.equal(s.stats.collisions+s.stats.failed+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  assert.equal(s.net.pending+s.net.reservations.size+s.discovery.pending+s.mesh.pending+
    s.peers.channel.pending+s.election.inFlight+op.queue.length+op.docks.length+e.reservations.size,0);
  assert.equal(s.stats.delivered,op.target);
  assert.equal(op.returns,op.target);
  assert.equal(op.sorties,op.target);
  assert.equal(new Set(events(s,'delivered').map(x=>x.taskId)).size,op.target);
  assert.equal(new Set(events(s,'sortie').map(x=>x.taskId)).size,op.target);
  assert.equal(events(s,'home').length,op.target);
  assert(s.tasks.every(t=>t.status==='delivered'));
  assert(s.drones.every(d=>d.battery>=s.net.reserve && d.battery<=100 && !d.staged));
  assert.equal(e.booked,e.used+e.cancelled);
  near(initial+e.added,sum(s)+s.airspace.energy+s.peers.channel.energy.total);
  if(p){
    assert.equal(p.cohorts.size,0);
    assert.equal(p.started,p.completed);
    assert(p.peak<=3 && p.reservedPeak<=s.discovery.waveSize && p.airbornePeak<=s.discovery.waveSize);
    assert(p.overlapSeconds>0);
  }
  const row=[count,parallel?'Bağımsız':'Ortak',op.dispatch.unique,
    fmt(s.zones[0].service.last),fmt(op.lastDelivery),fmt(s.time),fmt(e.fullAt),
    p?.peak??'—',fmt(p?.overlapSeconds),p?.airbornePeak??'—',fmt(s.airspace.energy+s.peers.channel.energy.total),fmt(e.added)];
  console.log('| '+row.join(' | ')+' |');
  return {s,wall:performance.now()-start};
}
if(require.main===module){
  const [n,mode,schedule]=process.argv.slice(2);
  const counts=n?[Number(n)]:[36,500,1000];
  assert(counts.every(n=>[36,100,250,500,1000].includes(n)));
  assert(mode===undefined||['both','serial','parallel'].includes(mode));
  console.log('| Robot | Kalkış kuralı | Görev alan | Son sağlık | Son teslim | Hazır bitiş | Tam dolum* | Eşzamanlı grup | Örtüşme sn | Taşıyıcı tepe | Tüketilen | Yüklenen |');
  console.log('|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for(const n of counts)for(const parallel of mode==='serial'?[false]:mode==='parallel'?[true]:[false,true])trial(n,parallel,schedule!=='clear');
}
module.exports={trial};
