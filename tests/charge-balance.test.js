'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine');
const {options}=require('../scripts/dynamic-sweep');
const opts={...options,dynamicCapacity:true,predictiveCharging:true,adaptiveFleet:true,multiObjective:true,chargeBalance:true,count:36,target:100,ports:3,seed:4};
const events=(s,type)=>s.events.filter(e=>e.type===type);
const sum=s=>s.drones.reduce((n,d)=>n+d.battery,0);
const metrics=s=>[[s.operation.dispatch.balance,'balanceDispatch'],[s.operation.balanceReturn,'balanceReturn']];
const snapshot=s=>metrics(s).flatMap(([m])=>[m.evaluated,m.accepted]);
function check(s){
  const p=s.operation.parallel,e=s.energy,d=s.operation.dispatch.fleet,f=s.discovery.fleet;
  const ids=[...p.cohorts.values()].flatMap(c=>c.members);
  assert(ids.length<=s.discovery.waveSize);
  assert.equal(new Set(ids).size,ids.length);
  assert(p.cohorts.size<=3&&p.reservedPeak<=s.discovery.waveSize&&p.airbornePeak<=s.discovery.waveSize);
  const serv=s.hubs.flatMap(h=>[...h.docks,...h.queue,...h.parked]);
  assert.equal(new Set(serv).size,serv.length);
  for(const h of s.hubs){
    assert(h.docks.length<=h.ports);
    assert.equal(new Set(h.docks.map(id=>s.drones[id-1].chargePort)).size,h.docks.length);
  }
  assert.equal(e.booked,e.used+e.cancelled+e.reservations.size);
  const assigned=s.tasks.filter(t=>['loading','flight','drop','queued'].includes(t.status));
  assert.equal(new Set(assigned.map(t=>t.owner)).size,assigned.length);
  for(const t of assigned){
    const robot=s.drones[t.owner-1];
    assert(robot.taskId===t.id||robot.queue.includes(t.id));
    if(s.mesh.split)assert(s.mesh.owns(robot.hubId,t.id));
  }
  assert(f.accepted<=f.evaluated&&f.forecastSaved>=0);
  assert(d.accepted<=d.evaluated&&d.readySaved>=0&&d.energySaved>=0);
  assert.equal(f.accepted,events(s,'fleetCapacity').length);
  assert.equal(d.accepted,events(s,'fleetDispatch').length);
  for(const [m,type] of metrics(s)){
    assert(m.accepted<=m.evaluated);
    for(const [k,v] of Object.entries(m))if(k!=='last')assert(Number.isFinite(v)&&v>=0,k);
    assert.equal(m.accepted,events(s,type).length);
  }
  assert(s.operation.balanceReturn.guardRejected+s.operation.balanceReturn.accepted<=s.operation.balanceReturn.evaluated);
  const b=e.balance;assert(b.samples>=0&&Number.isFinite(b.peak)&&b.peak>=0);
  assert.equal(s.hubs.reduce((n,h)=>n+h.ports,0),s.operation.ports);
  for(const h of s.hubs){const m=b.byHive[h.id-1];assert(m.peakWork>=m.work&&m.peakQueue>=0&&m.busySeconds>=0&&m.idleSeconds>=0);assert(m.ready===null||Number.isFinite(m.ready)&&m.ready>=0);}
}
function finish(s,initial){
  s.step(3000);
  assert(s.finished&&!s.stranded,s.endReason||'unfinished');
  check(s);
  assert.equal(s.stats.delivered,s.operation.target);
  assert.equal(new Set(events(s,'delivered').map(e=>e.taskId)).size,s.operation.target);
  assert(s.tasks.every(t=>t.status==='delivered'));
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  assert(s.drones.every(d=>d.battery>=s.net.reserve&&d.battery<=100));
  assert.equal(s.operation.parallel.cohorts.size,0);
  assert.equal(s.operation.parallel.started,s.operation.parallel.completed);
  assert.equal(s.energy.reservations.size+s.operation.queue.length+s.operation.docks.length+
    s.net.pending+s.net.reservations.size+s.mesh.pending,0);
  assert(s.energy.balance.byHive.every(m=>m.work===0&&m.ready===0));
  for(const h of s.hubs){const m=s.energy.balance.byHive[h.id-1];assert(Math.abs(m.busySeconds+m.idleSeconds-h.ports*s.time)<1e-6);}
  if(initial!==undefined) assert(Math.abs(initial+s.energy.added-sum(s)-s.airspace.energy-s.peers.channel.energy.total)<1e-6);
}
test('charge balancing is opt-in and retains 2.3 controls and physics',()=>{
  for(const extra of [{chargeBalance:'yes'},{multiObjective:false},{adaptiveFleet:false},{predictiveCharging:false},{dispatch:'fixed'},{dynamicCapacity:false}])
    assert.throws(()=>create({...opts,...extra}),RangeError);
  const old=create({...opts,chargeBalance:false});
  assert(old.multiObjective&&!old.chargeBalance&&!old.operation.dispatch.balance&&!old.operation.balanceReturn&&!old.energy.balance);
  const demo=create({drill:'chargebalance'});
  assert(demo.chargeBalance&&demo.multiObjective&&demo.adaptiveFleet&&demo.predictiveCharging&&demo.dynamicCapacity&&demo.parallel);
  assert(metrics(demo).every(([m])=>m.evaluated===0&&m.accepted===0));
  const original=create({drill:'objective'});
  original.step(3000);demo.step(3000);
  assert.equal(original.time,demo.time);
  assert.deepEqual(original.tasks,demo.tasks);
  assert.equal(demo.stats.collisions,0);
});
test('charge balance preserves job identity, physical charge and deterministic replay',()=>{
  const a=create({drill:'chargebalance'}),b=create({drill:'chargebalance'}),initial=sum(a);
  finish(a,initial);
  while(!b.finished&&b.time<1500){b.step(.5);check(b);}
  finish(b,initial);
  assert.equal(a.time,b.time);
  assert.deepEqual(a.events,b.events);
  assert.deepEqual(a.discovery.fleet,b.discovery.fleet);
  assert.deepEqual(a.operation.dispatch.fleet,b.operation.dispatch.fleet);
  assert.deepEqual(metrics(a),metrics(b));
  const telemetry=s=>({samples:s.energy.balance.samples,peak:s.energy.balance.peak,byHive:s.energy.balance.byHive,last:s.energy.balance.last});
  assert.deepEqual(telemetry(a),telemetry(b));
});
test('charge balance forecasts abstain during a hard radio partition and recovery completes new demand',()=>{
  const s=create({...opts,seed:17,loss:50});
  const initial=sum(s);
  s.step(18);assert(s.setRestriction(true));
  s.step(2);assert(s.setPartition(true));const before=snapshot(s);
  for(let n=0;n<50&&!s.mesh.awaiting&&!s.finished;n++){s.step(.5);check(s);}
  assert.deepEqual(snapshot(s),before);
  assert(s.energy.balance.byHive.every(m=>m.ready===null));
  assert(s.setRestriction(false));assert(s.setPartition(false));
  assert(s.addNeed('A',2));
  finish(s,initial);
  assert.equal(s.stats.delivered,102);
  assert.equal(s.mesh.merges,1);
});
test('charge balance survives a lost carrier without duplicate recovery',()=>{
  const s=create({drill:'chargebalance'});
  while(s.time<80&&!s.drones.some(d=>d.state==='flight'&&d.leg==='deliver'&&!d.staged&&!d.pendingDeparture&&d.cohort!=null)) s.step(.1);
  const d=s.drones.find(d=>d.state==='flight'&&d.leg==='deliver'&&!d.staged&&!d.pendingDeparture&&d.cohort!=null);
  assert(d);const task=d.taskId;
  assert(s.fail(d.id));assert(s.addNeed('A',1));
  finish(s);
  assert.equal(s.stats.failed,1);
  assert.equal(s.stats.recovered,1);
  assert.equal(events(s,'recovered')[0].taskId,task);
});
