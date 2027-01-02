'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine');
const {options}=require('../scripts/dynamic-sweep');
const base={...options,count:36,target:100,seed:4,ports:3,dynamicCapacity:true,predictiveCharging:true};
const evt=(s,type)=>s.events.filter(e=>e.type===type);
const key=p=>p.x+','+p.y;
const sum=s=>s.drones.reduce((n,d)=>n+d.battery,0);
function verify(s){
  const p=s.operation.parallel,e=s.energy;
  assert(p.cohorts.size<=3);
  assert(p.reservedPeak<=s.discovery.waveSize&&p.airbornePeak<=s.discovery.waveSize);
  assert([...p.cohorts.values()].reduce((n,c)=>n+c.members.length,0)<=s.discovery.waveSize);
  const ids=[...p.cohorts.values()].flatMap(c=>c.members);
  assert.equal(new Set(ids).size,ids.length);
  const homes=s.drones.filter(d=>d.role==='carrier'&&d.state!=='failed').map(d=>key(d.home));
  assert.equal(new Set(homes).size,homes.length);
  const assigned=s.tasks.filter(t=>['loading','flight','drop','queued'].includes(t.status));
  assert.equal(new Set(assigned.map(t=>t.owner)).size,assigned.length);
  const occupied=s.drones.filter(d=>d.role==='carrier'&&d.state!=='failed'&&d.state!=='parked'&&d.target&&d.slot).map(d=>key(d.slot));
  assert.equal(new Set(occupied).size,occupied.length);
  for(const t of assigned){
    const d=s.drones[t.owner-1];
    assert(d.taskId===t.id||d.queue.includes(t.id));
    if(s.mesh.split)assert(s.mesh.owns(d.hubId,t.id));
  }
  const service=s.hubs.flatMap(h=>[...h.docks,...h.queue,...h.parked]);
  assert.equal(new Set(service).size,service.length);
  for(const h of s.hubs){
    assert(h.docks.length<=h.ports);
    assert.equal(new Set(h.docks.map(id=>s.drones[id-1].chargePort)).size,h.docks.length);
  }
  assert.equal(e.booked,e.used+e.cancelled+e.reservations.size);
  const last=new Map();
  for(const [id,r] of [...e.reservations].sort((a,b)=>a[1].start-b[1].start)){
    assert(s.hubs[r.hubId-1].online&&s.drones[id-1].hubId===r.hubId);
    const k=r.hubId+':'+r.port;
    assert(r.start+1e-8>=(last.get(k)||0));
    last.set(k,r.end);
  }
  const q=e.predictive,m=s.operation.dispatch.predictive,early=s.operation.earlyReturn;
  assert(q.accepted+q.guardRejected<=q.plans);
  assert.equal(q.accepted,evt(s,'predictiveReturn').length);
  assert.equal(q.queueReorders,evt(s,'chargeQueueOptimized').length);
  assert.equal(m.accepted,evt(s,'predictiveDispatch').length);
  assert.equal(early.batches,evt(s,'earlyReturn').length);
  assert.equal(early.robots,evt(s,'earlyReturn').reduce((n,x)=>n+x.amount,0));
}
function finish(s){
  s.step(3000);
  assert(s.finished&&!s.stranded,s.endReason||'unfinished');
  verify(s);
  assert.equal(s.stats.delivered,s.operation.target);
  assert.equal(new Set(evt(s,'delivered').map(e=>e.taskId)).size,s.operation.target);
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  assert(s.drones.every(d=>d.battery>=s.net.reserve&&d.battery<=100));
  assert.equal(s.operation.parallel.cohorts.size,0);
  assert.equal(s.operation.parallel.started,s.operation.parallel.completed);
  assert.equal(s.energy.reservations.size+s.operation.docks.length+s.operation.queue.length+s.net.pending+s.net.reservations.size+s.mesh.pending,0);
}
test('predictive charging requires dynamic capacity and legacy mode is unchanged',()=>{
  for(const extra of [{predictiveCharging:true,dynamicCapacity:false},{predictiveCharging:'yes'},
    {predictiveCharging:true,parallel:false},{predictiveCharging:true,chargingPolicy:'full',emergency:false}])
    assert.throws(()=>create({...base,...extra}),RangeError);
  const legacy=create({drill:'dynamic'});
  assert.equal(legacy.predictiveCharging,false);
  assert(!legacy.energy.predictive);
  legacy.step(1500);
  assert.equal(legacy.time,286.1333333333333);
  assert.equal(legacy.stats.delivered,100);
  const demo=create({drill:'predictive'});
  assert(demo.predictiveCharging&&demo.dynamicCapacity&&demo.parallel);
  assert(demo.energy.predictive&&demo.operation.dispatch.predictive&&demo.operation.earlyReturn);
});
test('terminal early returns overlap outbound flight and preserve capacity and battery accounting',()=>{
  const s=create({drill:'predictive'}),initial=sum(s);
  let concurrent=false,activeEarly=false;
  while(!s.finished&&s.time<1500){
    s.step(.2);
    verify(s);
    for(const c of s.operation.parallel.cohorts.values()){
      const mem=c.members.map(id=>s.drones[id-1]);
      if(mem.some(d=>d.state==='returning')&&mem.some(d=>d.state==='flight'||d.state==='drop'))concurrent=true;
    }
    activeEarly ||= s.operation.earlyReturn.batches>0;
  }
  finish(s);
  assert(activeEarly&&concurrent,'early return not physically concurrent');
  assert.equal(s.energy.predictive.booked,s.energy.booked);
  assert.equal(s.energy.predictive.used,s.energy.used);
  assert(Math.abs(initial+s.energy.added-sum(s)-s.airspace.energy-s.peers.channel.energy.total)<1e-6);
  assert.equal(s.operation.returns,100);
});
test('partition disables predictive decisions and preserves the local journal',()=>{
  const s=create({...base,seed:17,loss:50});
  s.step(18);assert(s.setRestriction(true));
  s.step(2);assert(s.setPartition(true));
  const state=()=>[s.energy.predictive.plans,s.energy.predictive.queueReorders,
    s.operation.dispatch.predictive.evaluated,s.operation.earlyReturn.batches];
  const before=state();
  for(let i=0;i<80&&!s.mesh.awaiting&&!s.finished;i++){s.step(.5);verify(s);}
  assert.deepEqual(state(),before);
  assert(s.setRestriction(false));assert(s.setPartition(false));
  finish(s);
  assert.equal(s.mesh.merges,1);
});
test('new demand after a terminal early return restores service without duplicate delivery',()=>{
  const s=create({drill:'predictive'});
  while(s.time<1000&&!s.finished&&!s.operation.earlyReturn.batches)s.step(.1);
  assert(s.operation.earlyReturn.batches>0&&!s.finished);
  assert(s.addNeed('A',2));
  finish(s);
  assert.equal(s.stats.delivered,102);
  assert.equal(s.operation.returns,102);
});
test('predictive planning survives a carrier loss and closes all reservations',()=>{
  const s=create({drill:'predictive'});
  while(s.time<80&&!s.drones.some(d=>d.state==='flight'&&d.leg==='deliver'&&!d.staged&&!d.pendingDeparture&&d.cohort!=null))s.step(.1);
  const d=s.drones.find(d=>d.state==='flight'&&d.leg==='deliver'&&!d.staged&&!d.pendingDeparture&&d.cohort!=null);
  assert(d);const task=d.taskId;
  assert(s.fail(d.id));assert(s.addNeed('A',2));
  finish(s);
  assert.equal(s.stats.failed,1);
  assert.equal(s.stats.recovered,1);
  assert.equal(evt(s,'recovered')[0].taskId,task);
});
test('deterministic predictive replay is independent of the step size',()=>{
  const a=create({drill:'predictive'}),b=create({drill:'predictive'});
  finish(a);
  while(!b.finished&&b.time<1200)b.step(.5);
  finish(b);
  assert.equal(a.time,b.time);
  assert.deepEqual(a.events,b.events);
  assert.deepEqual(a.energy.predictive,b.energy.predictive);
  assert.deepEqual(a.operation.earlyReturn,b.operation.earlyReturn);
});
