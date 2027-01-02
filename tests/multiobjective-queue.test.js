'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../src/engine');
const {options}=require('../scripts/dynamic-sweep');
function fixture(){
  const s=create({...options,count:36,target:100,ports:3,seed:4,dynamicCapacity:true,
    predictiveCharging:true,adaptiveFleet:true,multiObjective:true});
  const hub=s.hubs[0],robots=s.drones.filter(d=>d.role==='carrier'&&d.hubId===hub.id).slice(0,4);
  hub.docks=[];hub.queue=robots.slice(0,3).map(d=>d.id);
  s.stats.delivered=s.operation.target;
  robots.forEach((d,i)=>Object.assign(d,{state:'waiting',chargeGoal:85,battery:85-6*[8,1,1,2][i],
    chargePort:null,preflight:false,scoutTopup:false,rescueTopup:false,queuedAt:s.time,itinerary:null}));
  return {s,hub,robots};
}
test('terminal objective chooses shorter ready clocks without extending single-port makespan',()=>{
  const {s,hub,robots}=fixture(),m=s.energy.multiQueue;
  const tail=Math.max(...s.energy.forecast(hub)),battery=robots.map(d=>d.battery);
  assert.equal(tail,10);
  assert.equal(s.energy.admit(hub),robots[1].id);
  assert.deepEqual(hub.queue,[robots[0].id,robots[2].id]);
  assert.deepEqual(robots.map(d=>d.battery),battery);
  assert.equal(m.accepted,1);assert.equal(m.tailSaved,0);assert(m.readySaved>6);
  assert.equal(m.robustSaved,0);assert.equal(s.energy.predictive.queueReorders,0);
  assert.equal(s.events.at(-1).type,'objectiveQueue');
});
test('objective queue is disabled before completion, during isolation or specialist charging',()=>{
  for(const inhibit of [s=>s.stats.delivered--,s=>s.mesh.split=true,s=>s.net.blackout=true,
    (s,r)=>r[1].preflight=true,(s,r)=>r[1].scoutTopup=true,(s,r)=>r[1].rescueTopup=true]){
    const {s,hub,robots}=fixture();inhibit(s,robots);
    assert.equal(s.energy.admit(hub),robots[0].id);
    assert.equal(s.energy.multiQueue.evaluated,0);
  }
});
test('stress calendars are repeatable, nominally separate and never modify reservations',()=>{
  const {s,hub,robots}=fixture(),d=robots[3];
  d.state='returning';s.energy.reservations.set(d.id,{hubId:hub.id,port:1,eta:12,start:12,end:14,goal:85});
  const snapshot=()=>JSON.stringify({drones:s.drones,hubs:s.hubs,seats:[...s.energy.reservations],events:s.events});
  const before=snapshot(),a=s.energy.project(hub),b=s.energy.project(hub,undefined,hub.queue,[],1),c=s.energy.project(hub,undefined,hub.queue,[],2);
  assert.deepEqual(s.energy.project(hub,undefined,hub.queue,[],1),b);
  assert.deepEqual(s.energy.project(hub),a);assert.notDeepEqual(b,c);assert.equal(snapshot(),before);
});
