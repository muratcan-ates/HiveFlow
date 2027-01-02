#!/usr/bin/env node
'use strict';
// Same initial batteries, demand and disruptions. The two modes must leave
// every delivery and ordinary return identity and timestamp unchanged.
const assert=require('node:assert/strict');
const {trial}=require('./relocation-sweep');
const f=x=>x==null?'—':x.toFixed(2).replace('.',',');
const events=(s,t)=>s.events.filter(e=>e.type===t).map(e=>[e.taskId,e.robotId,e.hubId,e.time]);
const summary=({s,lastHome})=> {
  const r=s.operation.relocation;
  return {ready:s.time,medical:s.zones[0].service.last,last:s.operation.lastDelivery,home:lastHome,
    total:s.airspace.energy+s.peers.channel.energy.total,energy:r.energy,moves:r.arrived,
    evaluated:r.evaluated,deferred:r.deferred,planned:r.plannedEnergy,tail:r.forecastTailSaved,
    peak:r.peak,rSeconds:r.seconds};
};
function compare(count,target,seed=42,schedule='disrupted',mode='both'){
  const results=[];
  for(const efficient of mode==='both'?[false,true]:[mode==='efficiency']){
    const result=trial(count,true,seed,schedule,target,efficient,true);
    const x=summary(result);
    console.log('| '+[count,target,seed,schedule,efficient?'2.6':'2.5',
      f(x.medical),f(x.last),f(x.home),f(x.ready),f(x.total),x.moves,f(x.energy),
      x.evaluated,x.deferred??'—',f(x.planned),f(x.tail),x.peak,f(x.rSeconds)].join(' | ')+' |');
    results.push(result);
  }
  if(results.length===2) for(const t of ['sortie','delivered','home']) {
    assert.deepEqual(events(results[0].s,t),events(results[1].s,t),t+' changed');
  }
  return results.map(summary);
}
if(require.main===module){
  const [n='1000',target='100',seed='42',schedule='disrupted',mode='both']=process.argv.slice(2);
  assert(['both','base','efficiency'].includes(mode));
  assert(['disrupted','clear','stress'].includes(schedule));
  assert([36,100,250,500,1000].includes(+n));
  console.log('| Robot | Kapsül | Tohum | Koşul | Sürüm | Son sağlık | Son teslim | Normal dönüş | Hazır | Tüketim | Transfer | Transfer enerjisi | Aday | Ekonomi ret | Planlanan enerji | Öngörülen kuyruk kazancı | Tepe | Robot·sn |');
  console.log('|'+Array(18).fill('---:').join('|')+'|');
  compare(+n,+target,+seed,schedule,mode);
}
module.exports={compare};
