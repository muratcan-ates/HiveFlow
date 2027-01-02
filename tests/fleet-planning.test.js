'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine');
const {options}=require('../scripts/dynamic-sweep');
const opts={...options,dynamicCapacity:true,predictiveCharging:true,adaptiveFleet:true,count:36,target:100,ports:3,seed:4};
const events=(s,type)=>s.events.filter(e=>e.type===type);
const sum=s=>s.drones.reduce((n,d)=>n+d.battery,0);
const snapshot=s=>[s.discovery.fleet.evaluated,s.discovery.fleet.accepted,
  s.operation.dispatch.fleet.evaluated,s.operation.dispatch.fleet.accepted];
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
  if(initial!==undefined) assert(Math.abs(initial+s.energy.added-sum(s)-s.airspace.energy-s.peers.channel.energy.total)<1e-6);
}
test('adaptive fleet is opt-in and requires predictive charging and adaptive dispatch',()=>{
  for (const extra of [{adaptiveFleet:'yes'},{predictiveCharging:false},{dispatch:'fixed'},{dynamicCapacity:false}])
    assert.throws(()=>create({...opts,...extra}),RangeError);
  const old=create({...opts,adaptiveFleet:false});
  assert(!old.adaptiveFleet&&!old.discovery.fleet&&!old.operation.dispatch.fleet);
  const legacy=create({drill:'predictive'});legacy.step(3000);
  assert.equal(legacy.time,285.9);assert.equal(legacy.operation.lastDelivery,260.6);
  assert.equal(legacy.stats.delivered,100);assert(!legacy.discovery.fleet&&!legacy.operation.dispatch.fleet);
  const demo=create({drill:'fleetplan'});
  assert(demo.adaptiveFleet&&demo.predictiveCharging&&demo.dynamicCapacity&&demo.parallel);
  assert(demo.discovery.fleet&&demo.operation.dispatch.fleet);
});
test('forecast-aware planning preserves job identity, physical charge and deterministic replay',()=>{
  const a=create({drill:'fleetplan'}),b=create({drill:'fleetplan'}),initial=sum(a);
  finish(a,initial);
  while(!b.finished&&b.time<1500){b.step(.5);check(b);}
  finish(b,initial);
  assert.equal(a.time,b.time);
  assert.deepEqual(a.events,b.events);
  assert.deepEqual(a.discovery.fleet,b.discovery.fleet);
  assert.deepEqual(a.operation.dispatch.fleet,b.operation.dispatch.fleet);
});
test('forecasts abstain during a hard radio partition and recovery completes new demand',()=>{
  const s=create({...opts,seed:17,loss:50});
  const initial=sum(s);
  s.step(18);assert(s.setRestriction(true));
  s.step(2);assert(s.setPartition(true));const before=snapshot(s);
  for(let n=0;n<50&&!s.mesh.awaiting&&!s.finished;n++){s.step(.5);check(s);}
  assert.deepEqual(snapshot(s),before);
  assert(s.setRestriction(false));assert(s.setPartition(false));
  assert(s.addNeed('A',2));
  finish(s,initial);
  assert.equal(s.stats.delivered,102);
  assert.equal(s.mesh.merges,1);
});
test('fleet planning survives a lost carrier without duplicate recovery',()=>{
  const s=create({drill:'fleetplan'});
  while(s.time<80&&!s.drones.some(d=>d.state==='flight'&&d.leg==='deliver'&&!d.staged&&!d.pendingDeparture&&d.cohort!=null)) s.step(.1);
  const d=s.drones.find(d=>d.state==='flight'&&d.leg==='deliver'&&!d.staged&&!d.pendingDeparture&&d.cohort!=null);
  assert(d);const task=d.taskId;
  assert(s.fail(d.id));assert(s.addNeed('A',1));
  finish(s);
  assert.equal(s.stats.failed,1);
  assert.equal(s.stats.recovered,1);
  assert.equal(events(s,'recovered')[0].taskId,task);
});
