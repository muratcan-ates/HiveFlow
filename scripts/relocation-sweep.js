#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine.js');
const {options}=require('./dynamic-sweep.js');
const sum=s=>s.drones.reduce((n,d)=>n+d.battery,0);
const evt=(s,type)=>s.events.filter(e=>e.type===type);
const fmt=x=>x==null?'—':x.toFixed(2).replace('.',',');
function trial(count,relocation,seed=count===36?4:42,schedule='disrupted',target=count<=100?100:1000,efficiency=false,quiet=false) {
  const small=count<=100;
  const s=create({...options,count,target,ports:small?3:12,
    seed,loss:schedule==='stress'?50:20,dynamicCapacity:true,predictiveCharging:true,adaptiveFleet:true,multiObjective:true,chargeBalance:true,relocation,relocationEfficiency:efficiency});
  const initial=sum(s);
  if(schedule!=='clear')for(const [t,cmd,value] of [[18,'setRestriction',true],[20,'setPartition',true],
    [45,'setRestriction',false],[60,'setPartition',false]]){
    s.step(t-s.time);
    assert(s[cmd](value),cmd+' @'+t+' '+s.airspace.lastError);
  }
  const start=performance.now();
  for(let t=0;t<6000&&!s.finished;t+=30){
    s.step(30);
    if(process.env.HIVEFLOW_PROGRESS) console.error(s.time.toFixed(1),s.stats.delivered,Math.round(performance.now()-start));
  }
  const op=s.operation,e=s.energy,p=op.parallel,q=e.predictive,d=op.dispatch.predictive,early=op.earlyReturn;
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
  assert(s.drones.every(d=>d.battery>=s.net.reserve&&d.battery<=100&&!d.staged));
  assert(s.drones.filter(d=>d.role==='carrier').every(d=>d.battery>=d.chargeGoal-1e-8));
  assert.equal(e.booked,e.used+e.cancelled);
  assert(Math.abs(initial+e.added-sum(s)-s.airspace.energy-s.peers.channel.energy.total)<1e-6);
  assert.equal(p.cohorts.size,0);assert.equal(p.started,p.completed);
  assert(p.peak<=3&&p.reservedPeak<=s.discovery.waveSize&&p.airbornePeak<=s.discovery.waveSize);
  assert(p.overlapSeconds>0);
  {
    assert(q&&d&&early);
    assert(q.accepted+q.guardRejected<=q.plans&&q.forecastEnergySaved>=0&&q.forecastTailSaved>=0);
    assert.equal(q.accepted,evt(s,'predictiveReturn').length);
    assert.equal(q.queueReorders,evt(s,'chargeQueueOptimized').length);
    assert.equal(q.booked,e.booked);assert.equal(q.used,e.used);
    assert.equal(d.accepted,evt(s,'predictiveDispatch').length);
    assert.equal(early.batches,evt(s,'earlyReturn').length);
    assert.equal(early.robots,evt(s,'earlyReturn').reduce((n,x)=>n+x.amount,0));
  }
  const f=s.discovery.fleet,m=op.dispatch.fleet;
  {
    assert(f&&m);
    assert(f.accepted<=f.evaluated&&f.forecastSaved>=0);
    assert(m.accepted<=m.evaluated&&m.readySaved>=0&&m.energySaved>=0);
    assert.equal(f.accepted,evt(s,'fleetCapacity').length);
    assert.equal(m.accepted,evt(s,'fleetDispatch').length);
    assert(f.byHive.every(n=>Number.isFinite(n)&&n>=0));
  }
  const md=op.dispatch.multi,mr=op.multiReturn,mq=e.multiQueue;
  {
    for(const [v,type] of [[md,"objectiveDispatch"],[mr,"objectiveReturn"],[mq,"objectiveQueue"]]){
      assert(v&&v.accepted<=v.evaluated);
      assert.equal(v.accepted,evt(s,type).length);
      for(const [key,value] of Object.entries(v))if(key!=="last")assert(Number.isFinite(value)&&value>=0,key);
    }
    assert(mr.accepted+mr.guardRejected<=mr.evaluated);
  }
  const bd=op.dispatch.balance,br=op.balanceReturn,b=e.balance;
  {
    for(const [v,type] of [[bd,"balanceDispatch"],[br,"balanceReturn"]]){
      assert(v&&v.accepted<=v.evaluated);assert.equal(v.accepted,evt(s,type).length);
      for(const [key,value] of Object.entries(v))if(key!=="last")assert(Number.isFinite(value)&&value>=0,key);
    }
    assert(br.accepted+br.guardRejected<=br.evaluated);assert(b.samples>0&&b.peak>=0);
    for(const h of s.hubs){const m=b.byHive[h.id-1];assert(m.peakQueue>=0&&m.peakWork>=0&&m.work===0&&m.ready===0);assert(Math.abs(m.busySeconds+m.idleSeconds-h.ports*s.time)<1e-5);}
    assert.equal(s.hubs.reduce((sum,h)=>sum+h.ports,0),op.ports);
  }
  const r=op.relocation;
  if(relocation){
    assert(r&&r.evaluated>=r.accepted&&r.accepted>=0);
    assert.equal(r.accepted,evt(s,"relocateStart").length);
    assert.equal(r.arrived,evt(s,"relocateArrive").length);
    assert.equal(r.failed,0);assert.equal(r.active,0);assert.equal(r.accepted,r.arrived);
    assert(r.peak<=4&&r.energy>=0&&r.seconds>=0&&r.readySaved>=0);
    const starts=evt(s,"relocateStart"),arrivals=evt(s,"relocateArrive");
    assert(starts.every(x=>x.time>=Math.max(op.lastDelivery,evt(s,'home').at(-1).time)-1e-8));
    assert.equal(new Set(starts.map(x=>x.robotId)).size,starts.length);
    assert(s.drones.every(d=>!d.relocating));
    assert(Math.abs(r.energy-arrivals.reduce((n,x)=>n+x.energy,0))<1e-6);
    assert(Math.abs(r.seconds-arrivals.reduce((n,x)=>n+x.seconds,0))<1e-6);
    assert(Math.abs(r.readySaved-starts.reduce((n,x)=>n+x.readySaved,0))<1e-6);
    if(efficiency){
      assert(Number.isInteger(r.deferred)&&r.deferred>=0&&r.deferred<=r.evaluated);
      assert(Math.abs(r.plannedEnergy-starts.reduce((n,x)=>n+x.energy,0))<1e-6);
      assert(Math.abs(r.forecastTailSaved-starts.reduce((n,x)=>n+x.tailSaved,0))<1e-6);
      assert(starts.every(x=>x.tailSaved>0));
    } else assert(!('plannedEnergy' in r));
  } else assert(!r);
  const lastHome=evt(s,'home').at(-1).time;
  const row=[count,seed,schedule,efficiency?'2.6':relocation?'2.5':'2.4',op.dispatch.unique,
    fmt(s.zones[0].service.last),fmt(op.lastDelivery),fmt(lastHome),fmt(s.time),fmt(s.time-op.lastDelivery),
    fmt(s.time-lastHome),fmt(s.airspace.energy+s.peers.channel.energy.total),fmt(e.added),fmt(e.fullAt),
    d?.accepted??'—',q?.accepted??'—',q?.queueReorders??'—',early?.robots??'—',p.reservedPeak, f?.evaluated??'—',f?.accepted??'—',m?.evaluated??'—',m?.accepted??'—',md?.evaluated??'—',md?.accepted??'—',mr?.evaluated??'—',mr?.accepted??'—',mr?.guardRejected??'—',mq?.evaluated??'—',mq?.accepted??'—',bd?.evaluated??'—',bd?.accepted??'—',br?.evaluated??'—',br?.accepted??'—',br?.guardRejected??'—',b?.samples??'—',fmt(b?.peak),...(b?b.byHive.flatMap(h=>[fmt(h.peakWork),fmt(h.busySeconds),fmt(h.idleSeconds),h.peakQueue]):Array(12).fill('—')),r?.evaluated??'—',r?.accepted??'—',r?.arrived??'—',r?.failed??'—',r?.rejected??'—',fmt(r?.energy),fmt(r?.seconds),fmt(r?.readySaved),r?.peak??'—'];
  if(!quiet) console.log('| '+row.join(' | ')+' |');
  return {s,lastHome,wall:performance.now()-start};
}
if(require.main===module){
  const [n,mode='both',seedStr,schedule='disrupted',targetStr]=process.argv.slice(2);
  const counts=n?[Number(n)]:[36,500,1000];
  assert(counts.every(n=>[36,100,250,500,1000].includes(n)));
  assert(['both','base','relocation'].includes(mode));
  assert(['disrupted','clear','stress'].includes(schedule));
  console.log('| Robot | Tohum | Koşul | Kural | Görev alan | Son sağlık | Son teslim | Son dönüş | Hazır | Teslim sonrası | Dönüş sonrası | Tüketilen | Yüklenen | Tam dolum* | Görev seçimi | Yeni dönüş | Kuyruk | Erken dönüş | Tepe | Kapasite aday | Kapasite kabul | Görev aday | Görev kabul | Çok hedef görev aday | Görev kabul | Dönüş aday | Dönüş kabul | Trafik ret | Kuyruk aday | Kuyruk kabul | Denge görev aday | Denge görev kabul | Denge dönüş aday | Denge dönüş kabul | Trafik ret | Örnek | Tepe yük/port | K1 tepe iş | K1 meşgul | K1 boş | K1 tepe kuyruk | K2 tepe iş | K2 meşgul | K2 boş | K2 tepe kuyruk | K3 tepe iş | K3 meşgul | K3 boş | K3 tepe kuyruk | Transfer aday | Transfer başladı | Transfer ulaştı | Transfer kayıp | Transfer ret | Transfer enerji | Transfer süre | Öngörülen hazır kazancı | Tepe transfer |');
  console.log('|'+Array(58).fill('---:').join('|')+'|');
  for(const n of counts)for(const flag of mode==='base'?[false]:mode==='relocation'?[true]:[false,true]){
    trial(n,flag,seedStr===undefined?(n===36?4:42):Number(seedStr),schedule,targetStr===undefined?undefined:Number(targetStr));
  }
}
module.exports={trial};
