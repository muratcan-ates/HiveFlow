#!/usr/bin/env node
'use strict';
// Diagnostic only, on the same mission and physical charging model. Capture
// the actual last-return tick without changing any queue, route or battery.
// Disabling terminal relocation isolates the work that existed at that tick.
const assert=require('node:assert/strict');
const {create,DT,RADIUS}=require('../src/engine');
const {options}=require('./dynamic-sweep');
const HZ=Math.round(1/DT), EPS=1e-8;
function jobTicks(points,rate) {
  assert(Number.isFinite(points)&&points>=0);
  assert(Number.isFinite(rate)&&rate>0);
  return Math.max(0,Math.ceil(points*HZ/rate-1e-9));
}

// Fixed charging goals and physical ports, no further sorties, arrivals,
// failures, relocation, or charging preemption. An ideal pooled lower bound
// may combine the existing port capacity as if work were perfectly divisible;
// it is not a feasible physical cross-hive schedule. LPT is a feasible local
// non-preemptive list scheduling projection, not an observed engine outcome.
function computeBound(time,rate,sites,deadline=600) {
  assert(Number.isFinite(time)&&time>=0&&Number.isFinite(deadline)&&deadline>=0);
  assert(Number.isFinite(rate)&&rate>0&&sites.length>0);
  const perHive=sites.map(h=>{
    assert(Number.isInteger(h.ports)&&h.ports>0);
    const free=Array(h.ports).fill(0), occupied=new Set(),jobs=new Set();
    for(const j of h.docks) {
      assert(Number.isInteger(j.port)&&j.port>=1&&j.port<=h.ports&&!occupied.has(j.port));
      assert(!jobs.has(j.id));
      occupied.add(j.port);jobs.add(j.id);free[j.port-1]=jobTicks(j.points,rate);
    }
    for(const j of h.queue) { assert(!jobs.has(j.id));jobs.add(j.id); }
    const points=[...h.docks,...h.queue].reduce((sum,j)=>sum+j.points,0);
    const queued=h.queue.map(j=>({id:j.id,ticks:jobTicks(j.points,rate)}));
    const ticks=free.reduce((a,b)=>a+b,0)+queued.reduce((sum,j)=>sum+j.ticks,0);
    const lpt=free.slice();
    // All waiting jobs are available now. Preserve active dock residual
    // loads, then place longest remaining work on earliest-free port.
    queued.sort((a,b)=>b.ticks-a.ticks||a.id-b.id);
    for(const j of queued) lpt[lpt.indexOf(Math.min(...lpt))]+=j.ticks;
    return {id:h.id,ports:h.ports,docks:h.docks.length,queued:h.queue.length,points,
      portSeconds:ticks/HZ,lowerBound:time+ticks/(HZ*h.ports),lptFinish:time+Math.max(...lpt)/HZ};
  });
  const ports=perHive.reduce((sum,h)=>sum+h.ports,0);
  const points=perHive.reduce((sum,h)=>sum+h.points,0);
  const portSeconds=perHive.reduce((sum,h)=>sum+h.portSeconds,0);
  const budget=Math.max(0,deadline-time)*ports;
  return {time,rate,ports,deadline,deadlineBeforeReturn:deadline<time,
    remainingChargePoints:points,remainingPortSeconds:portSeconds,
    continuousPooledLowerBound:time+points/(rate*ports),
    idealPooledLowerBound:time+portSeconds/ports,
    fixedHiveLowerBound:Math.max(...perHive.map(h=>h.lowerBound)),
    localLptProjection:Math.max(...perHive.map(h=>h.lptFinish)),
    portSecondsOverBudget:Math.max(0,portSeconds-budget),
    equivalentChargePointsOverBudget:Math.max(0,portSeconds-budget)*rate,
    rawChargePointsOverBudget:Math.max(0,points-budget*rate),
    perHive};
}

function capture(s,deadline=600) {
  const op=s.operation, ids=new Set();
  assert(!s.relocation&&!s.relocationEfficiency,'bound requires no terminal relocation');
  assert.equal(s.stats.delivered,op.target);
  assert.equal(op.returns,op.target);
  assert.equal(s.tasks.length,op.target);
  assert(s.tasks.every(t=>t.status==='delivered'));
  assert.equal(op.parallel.cohorts.size,0);
  assert(s.hubs.every(h=>h.online));
  assert.equal(s.hubs.reduce((sum,h)=>sum+h.ports,0),op.ports);
  assert.equal(s.stats.collisions+s.stats.failed+s.airspace.violations,0);
  const sites=s.hubs.map(h=>{
    const job=(id,state)=>{
      const d=s.drones[id-1];
      assert(!ids.has(id));ids.add(id);
      assert.equal(d.role,'carrier');assert.equal(d.hubId,h.id);
      assert.equal(d.state,state);
      assert(!d.preflight&&!d.scoutTopup&&!d.rescueTopup&&!d.relocating&&!d.cohort);
      assert.equal(d.target,null);
      assert(Math.hypot(d.x-d.home.x,d.y-d.home.y)<EPS&&Math.abs(d.z??0)<EPS);
      assert(Number.isFinite(d.chargeGoal)&&Number.isFinite(d.battery));
      return {id,port:d.chargePort,points:Math.max(0,d.chargeGoal-d.battery)};
    };
    return {id:h.id,ports:h.ports,docks:h.docks.map(id=>job(id,'charging')),
      queue:h.queue.map(id=>job(id,'waiting'))};
  });
  // Count every unfinished ordinary carrier exactly once. Waiting inbound
  // appointments already correspond to queue jobs, not extra work.
  for(const d of s.drones.filter(d=>d.role==='carrier')) {
    assert(Number.isFinite(d.battery)&&Number.isFinite(d.chargeGoal));
    assert(!d.preflight&&!d.scoutTopup&&!d.rescueTopup&&!d.relocating&&!d.cohort);
    if(d.chargeGoal-d.battery>EPS) assert(ids.has(d.id),'unaccounted carrier work '+d.id);
    if(!ids.has(d.id)) assert.equal(d.state,'done');
  }
  for(const [id] of s.energy.reservations) assert(ids.has(id)&&s.drones[id-1].state==='waiting');
  const result=computeBound(s.time,op.rate,sites,deadline);
  const occupied=s.energy.balance.byHive.reduce((sum,h)=>sum+h.busySeconds,0);
  const idle=s.energy.balance.byHive.reduce((sum,h)=>sum+h.idleSeconds,0);
  assert(Math.abs(occupied+idle-result.ports*s.time)<1e-6,
    'all fixed ports must be continuously accounted for');
  // If early scheduling could reduce idle without changing total work,
  // this is the optimistic amount of *earlier idle-port time* to recover.
  // Equivalent charge points are not a requirement to save flight energy.
  const total=occupied+result.remainingPortSeconds;
  return {...result,observedBusyPortSecondsBeforeReturn:occupied,
    observedIdlePortSecondsBeforeReturn:idle,projectedTotalPortSeconds:total,
    allowableTotalIdlePortSecondsByDeadline:Math.max(0,deadline*result.ports-total),
    optimisticEarlierIdlePortSecondsToRecover:Math.max(0,idle-(deadline*result.ports-total))};
}

function diagnose(count=1000,seed=42,schedule='disrupted',deadline=600,target=count<=100?100:1000) {
  assert([36,100,250,500,1000].includes(count));
  assert(Number.isInteger(seed));
  assert(['disrupted','stress','clear'].includes(schedule));
  const s=create({...options,count,target,ports:count<=100?3:12,seed,
    loss:schedule==='stress'?50:20,dynamicCapacity:true,predictiveCharging:true,
    adaptiveFleet:true,multiObjective:true,chargeBalance:true,relocation:false});
  const initial=s.drones.reduce((sum,d)=>sum+d.battery,0);
  let bound;
  const sample=s.energy.balance.sample;
  // This read-only observation runs at the real tick where the last ordinary
  // return completed (after physical charging and queue fill). It avoids
  // forcing visible per-frame network refreshes, or guessing completion time.
  s.energy.balance.sample=function(...args) {
    if(!bound&&s.stats.delivered===target&&s.operation.returns===target) bound=capture(s,deadline);
    return sample.apply(this,args);
  };
  if(schedule!=='clear') for(const [t,cmd,value] of [[18,'setRestriction',true],[20,'setPartition',true],
    [45,'setRestriction',false],[60,'setPartition',false]]) {
    s.step(t-s.time);
    assert(s[cmd](value),cmd+' @'+t);
  }
  for(let i=0;i<200&&!s.finished;i++) s.step(30);
  assert(s.finished&&!s.stranded&&bound,'operation did not complete');
  assert.equal(s.stats.delivered,target);
  assert.equal(s.operation.returns,target);
  assert.equal(s.operation.sorties,target);
  assert.equal(s.stats.collisions+s.stats.failed+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  assert(s.drones.filter(d=>d.role==='carrier').every(d=>d.battery>=d.chargeGoal-EPS));
  const homes=s.events.filter(e=>e.type==='home');
  assert.equal(homes.length,target);
  assert.equal(new Set(s.events.filter(e=>e.type==='delivered').map(e=>e.taskId)).size,target);
  assert.equal(homes.at(-1).time,bound.time);
  assert(s.time+EPS>=bound.fixedHiveLowerBound);
  const observedBusy=s.energy.balance.byHive.reduce((sum,h)=>sum+h.busySeconds,0);
  assert(Math.abs(observedBusy-bound.projectedTotalPortSeconds)<1e-5,
    'terminal physical work changed after snapshot');
  assert.equal(s.energy.reservations.size,0);
  assert.equal(s.energy.booked,s.energy.used+s.energy.cancelled);
  const energy=s.airspace.energy+s.peers.channel.energy.total;
  assert(Math.abs(initial+s.energy.added-s.drones.reduce((sum,d)=>sum+d.battery,0)-energy)<1e-6);
  return {count,target,seed,schedule,relocation:false,lastMedical:s.zones[0].service.last,
    lastDelivery:s.operation.lastDelivery,lastNormalReturn:homes.at(-1).time,ready:s.time,energy,
    delivered:s.stats.delivered,returns:s.operation.returns,collisions:s.stats.collisions,
    failed:s.stats.failed,violations:s.airspace.violations,bound,
    assumptions:['fixed physical charging ports','fixed readiness goals at actual last return',
      'no new mission, relocation, failure or preemption','30 Hz charge-session work; ideal pooling is a lower bound, not an implementable route',
      'LPT is a projected local list schedule, not a new simulated policy']};
}

if(require.main===module) {
  const [n='1000',seed='42',schedule='disrupted',deadline='600',target]=process.argv.slice(2);
  console.log(JSON.stringify(diagnose(+n,+seed,schedule,+deadline,target===undefined?undefined:+target),null,2));
}
module.exports={jobTicks,computeBound,capture,diagnose};
