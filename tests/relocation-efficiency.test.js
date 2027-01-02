'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../src/engine');
const {plan}=require('../src/relocation');
const {allowance}=require('../src/radio-energy');
const {quote}=require('../src/traffic');
const {options}=require('../scripts/dynamic-sweep');

const fixture=(extra={})=>create({...options,count:1000,target:1000,ports:12,seed:42,loss:20,
  dynamicCapacity:true,predictiveCharging:true,adaptiveFleet:true,multiObjective:true,
  chargeBalance:true,relocation:true,relocationEfficiency:true,...extra});
const snapshot=s=>JSON.stringify({drones:s.drones,hubs:s.hubs,tasks:s.tasks,events:s.events,
  reservations:[...s.energy.reservations],forecast:s.energy.predictive});
const key=p=>p.x+','+p.y;

test('energy-aware relocation is deterministic, read-only and pays for conservative target-port recharge burden',()=>{
  const s=fixture(),old=snapshot(s);
  const result=plan(s);
  assert.equal(result.routes.length,1);
  assert(result.evaluated>0&&result.evaluated<=24);
  assert(Number.isInteger(result.deferred)&&result.deferred>=0&&result.deferred<result.evaluated);
  const r=result.routes[0],d=s.drones[r.robotId-1],source=s.hubs[r.fromHubId-1],dest=s.hubs[r.hubId-1];
  assert(source.queue.slice(2*source.ports).includes(d.id));
  assert.equal(d.state,'waiting');
  assert.equal(d.taskId,null);
  assert.notEqual(source.id,dest.id);
  assert(dest.pads.some(p=>key(p)===key(r.home)));
  assert(!s.drones.some(other=>other.home&&key(other.home)===key(r.home)));
  assert.equal(r.cost,quote(s,d,r.home).cost);
  assert.equal(r.allowance,allowance(s.airspace,d,r.home));
  assert(d.battery-Math.max(r.allowance,r.cost)>=s.net.reserve+1);
  const burden=Math.max(1,r.allowance,r.cost)/(s.operation.rate*dest.ports);
  assert(r.tailSaved>=burden);
  assert(r.readySaved>=5&&r.quotedWork<=r.oldWork+2.5+1e-8&&r.work<=r.oldWork+4+1e-8);
  assert.deepEqual(plan(s),result);
  assert.equal(snapshot(s),old);
});

test('positive but marginal global forecast gains defer rather than purchasing negligible improvement',()=>{
  const s=fixture(),original=s.energy.project;
  // In this sensitivity fixture, source work removal saves just one
  // forecast tick on the critical tail. The physical queue, batteries
  // and destination forecasts are unchanged. Existing policy still
  // accepts a safe positive gain; energy mode refuses its economics.
  s.energy.project=(h,ignore,order,proposals,stress=0)=>{
    const result=original(h,ignore,order,proposals,stress);
    if (ignore?.size&&order?.length===h.queue.length-1) {
      const base=original(h,undefined,h.queue,undefined,stress);
      const most=result.free.indexOf(Math.max(...result.free));
      result.free[most]=Math.max(...base.free)-1/30;
    }
    return result;
  };
  const old=snapshot(s),economic=plan(s);
  assert(economic.evaluated>0&&economic.evaluated<=24);
  assert(economic.deferred>0&&economic.deferred<=economic.evaluated);
  assert.equal(economic.routes.length,0);
  assert.equal(snapshot(s),old);
  s.relocationEfficiency=false;
  const fast=plan(s);
  assert.equal(fast.routes.length,1);
  assert(!Object.hasOwn(fast,'deferred'));
  assert(Math.abs(fast.tailSaved-1/30)<1e-8);
});

test('energy-aware policy does not relax emergency, connectivity, or reserve gates',()=>{
  const s=fixture();
  s.mesh.split=true;
  assert.deepEqual(plan(s),{evaluated:0,routes:[],readySaved:0,tailSaved:0,deferred:0});
  s.mesh.split=false;
  s.net.blackout=true;
  assert.equal(plan(s).routes.length,0);
  s.net.blackout=false;
  const medical=s.zones.find(z=>z.id==='A');
  medical.waiting=1;
  assert.equal(plan(s).routes.length,0);
  medical.waiting=0;
  for (const h of s.hubs) for (const id of h.queue) s.drones[id-1].battery=s.net.reserve;
  assert.equal(plan(s).routes.length,0);
});
