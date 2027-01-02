'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../src/engine');
const {adaptiveQuota}=require('../src/discovery');

function fixture(){
  const s=create({drill:'fleetplan'});
  s.discovery.wave=3;
  s.discovery.waveSize=8;
  // A controlled, unobstructed route comparison: hive 1 is farther
  // from the reported work than hive 2, and both have spare carriers.
  s.airspace={...s.airspace,mode:'clear',altitude:null,buildings:[],restricted:[],closed:false};
  s.hubs=s.hubs.map((h,i)=>({...h,x:100+i*250,y:100,ports:1,queue:[],docks:[],online:true}));
  s.drones=Array.from({length:12},(_,i)=>{
    const hubId=Math.floor(i/6)+1,x=s.hubs[hubId-1].x,y=100+i%6*15;
    return {id:i+1,x,y,z:0,hubId,home:{x,y},battery:100,chargeGoal:100,sorties:0,
      role:'carrier',state:'done',target:null,queue:[],hops:1};
  });
  s.zones=s.zones.map((z,i)=>({...z,x:650,y:100+i*50,waiting:i===1?8:0,assigned:0,
    delivered:0,credit:0,skips:0,signal:1,priority:1,distance:500}));
  s.tasks=Array.from({length:8},(_,i)=>({id:i+1,target:'B',zoneIndex:1,status:'waiting',owner:null,slot:null}));
  const records=s.zones.map((z,i)=>({index:i,slots:Array.from({length:8},(_,j)=>({x:z.x,y:z.y+j*15}))}));
  const teams=new Map([[1,s.drones.slice(0,6)],[2,s.drones.slice(6)],[3,[]]]);
  return {s,records,teams};
}
const snapshot=s=>JSON.stringify({drones:s.drones,hubs:s.hubs,zones:s.zones,tasks:s.tasks,
  reservations:[...s.energy.reservations],cohorts:[...s.operation.parallel.cohorts],events:s.events,
  cursor:s.discovery.cursor,wave:s.discovery.wave,priority:s.priority});
test('a same-tick quota exchange retains every acknowledged ticket and total seats without committing the forecast',()=>{
  const {s,records,teams}=fixture(),before=snapshot(s);
  const result=adaptiveQuota(s,teams,4,8,records);
  assert(result);
  assert.deepEqual([...result.shares],[[1,3],[2,5],[3,0]]);
  assert.equal([...result.shares.values()].reduce((a,b)=>a+b,0),8);
  assert.equal(result.from,1);assert.equal(result.to,2);
  assert.equal(result.base,4);assert.equal(result.limit,5);
  assert(result.beforeReady>result.afterReady && result.forecastSaved>4);
  assert.equal(s.discovery.fleet.evaluated,1);
  assert.equal(s.discovery.fleet.accepted,0,'a dry-run is not a committed launch');
  assert.equal(snapshot(s),before);
});
test('quota planning abstains during isolation, priority service, recovery, first wave and offline hive',()=>{
  const blockers=[
    s=>{s.mesh.split=true;}, s=>{s.net.blackout=true;}, s=>{s.discovery.wave=0;},
    s=>{s.zones[0].waiting=1;}, s=>{s.tasks[0].displacedFrom=1;},
    s=>{s.hubs[2].online=false;}, s=>{s.net.requests.set(1,{});},
  ];
  for (const inhibit of blockers) {
    const {s,records,teams}=fixture();inhibit(s);const before=snapshot(s);
    assert.equal(adaptiveQuota(s,teams,4,8,records),null);
    assert.equal(s.discovery.fleet.evaluated+s.discovery.fleet.accepted,0);
    assert.equal(snapshot(s),before);
  }
});
test('known outbound forecast uses real assigned cohorts and never reserves a speculative arrival',()=>{
  const s=create({drill:'fleetplan'});
  s.step(20);
  const before=snapshot(s), all=[];
  for (const h of s.hubs) {
    const rows=s.energy.outboundForecast(h);
    for (const item of rows) {
      const d=s.drones[item.id-1];
      assert(d.cohort!=null && d.target && d.state!=='returning');
      assert.equal(d.diversionHubId??d.hubId,h.id);
      assert(!s.energy.reservations.has(d.id));
      assert(Number.isFinite(item.arrival)&&item.arrival>0);
      assert(Number.isFinite(item.work)&&item.work>=0);
      all.push(item.id);
    }
    const projected=s.energy.project(h,undefined,h.queue,rows);
    assert(projected.free.every(x=>Number.isFinite(x)&&x>=0));
    for (const row of rows) assert(projected.done.get(row.id)>=row.arrival);
  }
  assert(all.length>0 && new Set(all).size===all.length);
  assert.equal(snapshot(s),before);
  assert(s.setPartition(true));
  for (const h of s.hubs) assert.deepEqual(s.energy.outboundForecast(h),[]);
});
test('a preflight in service postpones the whole forecast cohort without crediting charge',()=>{
  const {s}=fixture(),h=s.hubs[0],a=s.drones[0],b=s.drones[1];
  for (const [i,d] of [a,b].entries()) {
    const task=s.tasks[i];Object.assign(task,{owner:d.id,wave:4,slot:{x:650,y:150+i*15},status:'loading'});
    Object.assign(d,{state:'loading',cohort:4,target:'B',taskId:task.id,slot:task.slot});
  }
  s.operation.parallel.cohorts.set(4,{id:4,hubId:1,members:[a.id,b.id],phase:'loading',loadingUntil:s.time+2});
  const initial=s.energy.outboundForecast(h);
  assert.equal(initial.length,2);
  b.state='charging';b.preflight=true;b.chargePort=1;b.chargeGoal=100;b.battery=60;
  h.docks=[b.id];
  const before=snapshot(s),forecast=s.energy.outboundForecast(h);
  assert.equal(forecast.length,2);
  for (const item of forecast) assert(item.arrival>initial.find(x=>x.id===item.id).arrival+5);
  const withFuture=s.energy.project(h,undefined,h.queue,forecast);
  for (const item of forecast) assert(withFuture.done.get(item.id)>=item.arrival);
  assert.equal(b.battery,60);
  assert.equal(snapshot(s),before);
});
