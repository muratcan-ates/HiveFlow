'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../src/engine');
const {plan}=require('../src/relocation');
const {allowance}=require('../src/radio-energy');
const {quote}=require('../src/traffic');
const {options}=require('../scripts/dynamic-sweep');

const fixture=()=>create({...options,count:1000,target:1000,ports:12,seed:42,loss:20,
  dynamicCapacity:true,predictiveCharging:true,adaptiveFleet:true,multiObjective:true,
  chargeBalance:true,relocation:true});
const key=p=>p.x+','+p.y;
const snapshot=s=>JSON.stringify({hubs:s.hubs,drones:s.drones,tasks:s.tasks,
  events:s.events,seats:[...s.energy.reservations],forecast:s.energy.predictive});

test('relocation proposes one safe ground carrier and improves known readiness and port tail without mutating',()=>{
  const s=fixture(),old=snapshot(s);
  const result=plan(s);
  assert(result.evaluated>0&&result.evaluated<=24);
  assert.equal(result.routes.length,1);
  const r=result.routes[0],d=s.drones[r.robotId-1],source=s.hubs[r.fromHubId-1],dest=s.hubs[r.hubId-1];
  assert.notEqual(source.id,dest.id);
  assert(source.queue.slice(source.ports*2).includes(d.id));
  assert.equal(d.state,'waiting');
  assert.equal(d.taskId,null);
  assert.equal(d.cohort,undefined);
  assert.equal(d.target,null);
  assert(dest.pads.some(p=>key(p)===key(r.home)));
  assert(!s.drones.some(x=>x.home&&key(x.home)===key(r.home)));
  assert(d.battery-allowance(s.airspace,d,r.home)>=s.net.reserve+1);
  assert.equal(r.cost,quote(s,d,r.home).cost);
  assert(r.readySaved>=5&&r.tailSaved>=1/30-1e-8);
  assert(r.quotedWork<=r.oldWork+2.5+1e-8);
  assert(r.work<=r.oldWork+4+1e-8);
  assert.deepEqual(plan(s),result);
  assert.equal(snapshot(s),old);
});

test('medical priorities, disabled mode, recovery, partition and offline hive suspend relocation',()=>{
  const s=fixture(),medical=s.zones.find(z=>z.id==='A');
  for (const mutate of [
    ()=>{s.relocation=false;return ()=>{s.relocation=true;};},
    ()=>{medical.waiting=1;return ()=>{medical.waiting=0;};},
    ()=>{s.net.requests.set(1,{});return ()=>s.net.requests.delete(1);},
    ()=>{s.net.blackout=true;return ()=>{s.net.blackout=false;};},
    ()=>{s.mesh.split=true;return ()=>{s.mesh.split=false;};},
    ()=>{s.hubs[2].online=false;return ()=>{s.hubs[2].online=true;};}
  ]) {
    const restore=mutate();
    assert.equal(plan(s).routes.length,0);
    restore();
  }
  assert.equal(plan(s).routes.length,1);
});

test('already committed inbound work and stressed ledgers leave no artificial idle capacity',()=>{
  const s=fixture(),known=s.energy.outboundForecast,project=s.energy.project;
  const stressful=[];
  s.energy.project=(h,ignore,order,proposals,stress)=>{
    stressful.push(stress);
    return project(h,ignore,order,proposals,stress);
  };
  assert.equal(plan(s).routes.length,1);
  assert(stressful.includes(1)&&stressful.includes(2));
  s.energy.outboundForecast=h=>h.id===1?known(h):[
    {id:1001+h.id,arrival:1,work:1000}];
  assert.equal(plan(s).routes.length,0);
});

test('occupied pads, relocation origin promises, moved robots and low batteries are respected',()=>{
  const s=fixture(),first=plan(s).routes[0];
  const other=s.drones.find(d=>d.hubId!==first.hubId);
  other.relocating={origin:first.home};
  assert(plan(s).routes.every(r=>key(r.home)!==key(first.home)));
  delete other.relocating;
  s.drones[first.robotId-1].relocationCount=1;
  assert(plan(s).routes.every(r=>r.robotId!==first.robotId));
  const h=s.hubs[first.fromHubId-1];
  for (const id of h.queue) s.drones[id-1].battery=s.net.reserve;
  assert.equal(plan(s).routes.length,0);
  // Even a large apparent work imbalance cannot invent an unused pad.
  const fresh=fixture();
  for (const dest of fresh.hubs.slice(1))
    dest.pads=fresh.drones.filter(d=>d.hubId===dest.id&&d.home).map(d=>d.home);
  assert.equal(plan(fresh).routes.length,0);
});

test('short or lightly populated queues do not sacrifice delivery seats to relocation',()=>{
  const small=create({...options,count:36,target:100,ports:3,seed:4,loss:20,
    dynamicCapacity:true,predictiveCharging:true,adaptiveFleet:true,multiObjective:true,
    chargeBalance:true,relocation:true});
  for (const h of small.hubs) h.queue.splice(3*h.ports);
  assert(small.hubs.every(h=>h.queue.length<4*h.ports));
  assert.equal(plan(small).routes.length,0);
  const s=fixture();
  // Plenty of queue members, but the modeled charging backlog has almost
  // cleared. Hysteresis suppresses low-value transfers at any fleet size.
  for (const h of s.hubs) for (const id of [...h.queue,...h.docks]) {
    const d=s.drones[id-1];d.battery=d.chargeGoal-1;
  }
  assert(Math.max(...s.hubs.map(h=>Math.max(...s.energy.project(h).free)))<25);
  assert.equal(plan(s).routes.length,0);
});
