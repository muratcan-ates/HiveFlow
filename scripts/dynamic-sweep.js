#!/usr/bin/env node
'use strict';
// Same physical mission, radio seed and disruption schedule for both modes.
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine.js');
const options={scenario:'continuous',environment:'wind',altitude:'layers',coordination:'local',
  peerRange:120,ports:12,hiveMode:'smart',policy:'fairDance',mode:'density',power:'mixed',
  autoSurge:true,autoOutage:true,autoFail:false,channel:'adaptive',radioPower:true,
  delayMs:300,loss:20,seed:42,subswarm:true,elections:true,dispatch:'adaptive',
  chargingPolicy:'mission',emergency:true,parallel:true};
const sum=s=>s.drones.reduce((n,d)=>n+d.battery,0);
const evt=(s,type)=>s.events.filter(e=>e.type===type);
const fmt=x=>x==null?'—':x.toFixed(2).replace('.',',');
function trial(count,dynamicCapacity,seed=count===36?4:42,schedule='disrupted',engine=create) {
  const small=count<=100;
  const s=engine({...options,count,target:small?100:1000,ports:small?3:12,
    seed,loss:schedule==='stress'?50:20,dynamicCapacity});
  const initial=sum(s);
  if(schedule!=='clear')for(const [t,cmd,value] of [[18,'setRestriction',true],[20,'setPartition',true],
    [45,'setRestriction',false],[60,'setPartition',false]]){
    s.step(t-s.time);
    assert(s[cmd](value),s.airspace.lastError||cmd);
  }
  const start=performance.now();
  s.step(6000);
  const op=s.operation,e=s.energy,p=op.parallel,c=s.discovery.dynamicCapacity,w=p.workload;
  assert(s.finished&&!s.stranded,s.endReason||'unfinished');
  assert.equal(s.stats.collisions+s.stats.failed+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  assert.equal(s.net.pending+s.net.reservations.size+s.discovery.pending+s.mesh.pending+
    s.peers.channel.pending+s.election.inFlight+op.queue.length+op.docks.length+e.reservations.size,0);
  assert.equal(s.stats.delivered,op.target);
  assert.equal(op.returns,op.target);
  assert.equal(op.sorties,op.target);
  assert.equal(new Set(evt(s,'delivered').map(x=>x.taskId)).size,op.target);
  assert.equal(new Set(evt(s,'sortie').map(x=>x.taskId)).size,op.target);
  assert.equal(evt(s,'home').length,op.target);
  assert(s.tasks.every(t=>t.status==='delivered'));
  assert(s.drones.every(d=>d.battery>=s.net.reserve && d.battery<=100 && !d.staged));
  assert.equal(e.booked,e.used+e.cancelled);
  assert(Math.abs(initial+e.added-sum(s)-s.airspace.energy-s.peers.channel.energy.total)<1e-6);
  assert.equal(p.cohorts.size,0);
  assert.equal(p.started,p.completed);
  assert(p.peak<=3 && p.reservedPeak<=s.discovery.waveSize && p.airbornePeak<=s.discovery.waveSize);
  assert(p.overlapSeconds>0);
  if(dynamicCapacity) {
    assert(c&&w,'dynamic metrics missing');
    assert(c.peakByHive.every(n=>n<=s.discovery.waveSize));
    assert(c.borrowed>=0&&w.moves>=0&&w.adaptiveMoves>=0&&w.adaptiveMoves<=w.moves);
    assert.equal(w.moves,evt(s,'workloadMove').length);
    assert.equal(w.adaptiveMoves,evt(s,'workloadMove').filter(x=>x.adaptive).length);
    assert(w.accepted<=w.plans&&w.forecastEnergySaved>=0&&w.forecastReadySaved>=0);
  }
  const row=[count,seed,schedule,dynamicCapacity?'Dinamik':'Sabit pay',op.dispatch.unique,
    fmt(s.zones[0].service.last),fmt(op.lastDelivery),fmt(s.time),fmt(e.fullAt),
    c?.borrowed??'—',w?.moves??'—',w?.adaptiveMoves??'—',p.reservedPeak,fmt(s.airspace.energy+s.peers.channel.energy.total),fmt(e.added)];
  console.log('| '+row.join(' | ')+' |');
  return {s,wall:performance.now()-start};
}
if(require.main===module){
  const [n,mode='both',seedStr,schedule='disrupted']=process.argv.slice(2);
  const counts=n?[Number(n)]:[36,500,1000];
  assert(counts.every(n=>[36,100,250,500,1000].includes(n)));
  assert(['both','fixed','dynamic'].includes(mode));
  assert(['disrupted','clear','stress'].includes(schedule));
  console.log('| Robot | Tohum | Koşul | Kural | Görev alan | Son sağlık | Son teslim | Hazır bitiş | Tam dolum* | Ek koltuk | Dönüş paylaşımı | Uyarlı dönüş | Tepe | Tüketilen | Yüklenen |');
  console.log('|---:|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for(const n of counts)for(const modeFlag of mode==='fixed'?[false]:mode==='dynamic'?[true]:[false,true]) {
    const seed=seedStr===undefined?(n===36?4:42):Number(seedStr);
    trial(n,modeFlag,seed,schedule);
  }
}
module.exports={trial,options};
