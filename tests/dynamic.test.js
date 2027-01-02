'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine');
const {options}=require('../scripts/dynamic-sweep');
const base={...options,count:36,target:100,seed:4,ports:3};
const evt=(s,type)=>s.events.filter(e=>e.type===type);
const key=p=>p.x+','+p.y;
const sum=s=>s.drones.reduce((n,d)=>n+d.battery,0);
function verify(s){
  const p=s.operation.parallel, c=s.discovery.dynamicCapacity;
  assert(p.cohorts.size<=3);
  assert(p.reservedPeak<=s.discovery.waveSize);
  assert(p.airbornePeak<=s.discovery.waveSize);
  assert([...p.cohorts.values()].reduce((n,x)=>n+x.members.length,0)<=s.discovery.waveSize);
  const IDs=[...p.cohorts.values()].flatMap(x=>x.members);
  assert.equal(new Set(IDs).size,IDs.length);
  const homes=s.drones.filter(d=>d.role==='carrier'&&d.state!=='failed').map(d=>key(d.home));
  assert.equal(new Set(homes).size,homes.length);
  const assigned=s.tasks.filter(t=>['loading','flight','drop','queued'].includes(t.status));
  assert.equal(new Set(assigned.map(t=>t.owner)).size,assigned.length);
  assert.equal(new Set(assigned.filter(t=>t.slot).map(t=>key(t.slot))).size,assigned.filter(t=>t.slot).length);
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
  const e=s.energy;
  assert.equal(e.booked,e.used+e.cancelled+e.reservations.size);
  assert(c.peakByHive.every(n=>n<=s.discovery.waveSize));
  assert.equal(c.borrowed,evt(s,'capacityShare').reduce((n,x)=>n+x.borrowed,0));
  for(const x of evt(s,'capacityShare')){
    assert(x.borrowed>0&&x.amount>x.base&&x.amount<=x.limit&&x.amount<=x.ready&&x.amount<=x.remaining&&x.amount<=x.backlog);
  }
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
test('dynamic allocation requires parallel mission charging and is off by default',()=>{
  for(const extra of [{dynamicCapacity:true,parallel:false},{dynamicCapacity:'yes'},{dynamicCapacity:true,chargingPolicy:'full',emergency:false},{dynamicCapacity:true,hiveMode:'single'}])
    assert.throws(()=>create({...base,...extra}),RangeError);
  const legacy=create({drill:'parallel'});
  assert.equal(legacy.dynamicCapacity,false);
  assert(!legacy.discovery.dynamicCapacity);
  legacy.step(1500);
  assert.equal(legacy.time,324.6);
  assert.equal(legacy.stats.delivered,100);
  const demo=create({drill:'dynamic'});
  assert.equal(demo.dynamicCapacity,true);
  assert.equal(demo.parallel,true);
  assert(demo.discovery.dynamicCapacity);
  assert(demo.operation.parallel.workload);
});
test('dynamic borrowing uses only real available capacity and keeps all physical reservations consistent',()=>{
  const s=create({drill:'dynamic'}),initial=sum(s);
  while(!s.finished&&s.time<1000){s.step(.5);verify(s);}
  finish(s);
  assert(s.discovery.dynamicCapacity.borrowed>0,'no actual borrowed seats');
  assert(s.discovery.dynamicCapacity.decisions>0);
  assert.equal(s.discovery.dynamicCapacity.byHive.reduce((n,x)=>n+x,0),s.operation.target);
  assert(s.discovery.dynamicCapacity.byHive.every(n=>n>0),'starved hive');
  assert(Math.abs(initial+s.energy.added-sum(s)-s.airspace.energy-s.peers.channel.energy.total)<1e-6);
  const w=s.operation.parallel.workload;
  assert.equal(w.moves,w.incoming.reduce((n,x)=>n+x,0));
  assert.equal(w.moves,w.outgoing.reduce((n,x)=>n+x,0));
  assert(w.adaptiveMoves<=w.moves);
});
test('mesh partition disables remote capacity borrowing while keeping local journal authority',()=>{
  const s=create({...base,dynamicCapacity:true,seed:17,loss:50});
  s.step(18);assert(s.setRestriction(true));
  s.step(2);assert(s.setPartition(true));
  const b=s.discovery.dynamicCapacity.borrowed;
  const moves=s.operation.parallel.workload.moves;
  const plans=s.operation.parallel.workload.plans;
  for(let i=0;i<80&&!s.mesh.awaiting&&!s.finished;i++){s.step(.5);verify(s);}
  assert.equal(s.discovery.dynamicCapacity.borrowed,b);
  assert.equal(s.operation.parallel.workload.moves,moves);
  assert.equal(s.operation.parallel.workload.plans,plans);
  assert(s.setRestriction(false));assert(s.setPartition(false));
  finish(s);
  assert.equal(s.mesh.merges,1);
});
test('newly reported medical work and a failed carrier are recovered without stale allocations',()=>{
  const s=create({drill:'dynamic'});
  while(s.time<80&&!s.drones.some(d=>d.state==='flight'&&d.leg==='deliver'&&!d.staged&&!d.pendingDeparture&&d.cohort!=null))s.step(.1);
  const d=s.drones.find(d=>d.state==='flight'&&d.leg==='deliver'&&!d.staged&&!d.pendingDeparture&&d.cohort!=null);
  assert(d);
  const task=d.taskId;
  assert(s.fail(d.id));
  assert(s.addNeed('A',2));
  finish(s);
  assert.equal(s.stats.failed,1);
  assert.equal(s.stats.recovered,1);
  assert.equal(evt(s,'recovered')[0].taskId,task);
  assert.equal(s.stats.delivered,102);
});
test('a hive outage and restoration keeps the adaptive planner bounded',()=>{
  const s=create({drill:'dynamic'});
  s.step(24);
  const h=s.hubs.find(h=>h.online&&s.drones.some(d=>d.hubId===h.id&&d.state==='flight'));
  assert(h);
  assert(s.setHub(h.id,false),s.airspace.lastError);
  s.step(12);
  verify(s);
  assert(s.setHub(h.id,true));
  finish(s);
});
test('dynamic scheduler replay does not depend on visual step chunking',()=>{
  const a=create({drill:'dynamic'}),b=create({drill:'dynamic'});
  finish(a);
  while(!b.finished&&b.time<1200)b.step(.5);
  finish(b);
  assert.equal(a.time,b.time);
  assert.deepEqual(a.events,b.events);
  assert.deepEqual(a.discovery.dynamicCapacity,b.discovery.dynamicCapacity);
  assert.deepEqual(a.operation.parallel.workload,b.operation.parallel.workload);
});
test('the first 1000-robot round is nominal so a new flight restriction can be applied safely',()=>{
  const s=create({...options,count:1000,target:1000,dynamicCapacity:true});
  s.step(18);
  assert.equal(s.discovery.wave,3);
  assert(s.operation.parallel.cohorts.size>0);
  assert(s.discovery.dynamicCapacity.peakByHive.every(n=>n<=32));
  assert.equal(s.discovery.dynamicCapacity.borrowed,0);
  assert(s.setRestriction(true),s.airspace.lastError);
  s.step(2);
  assert(s.setPartition(true));
  verify(s);
  s.step(25);
  assert(s.setRestriction(false),s.airspace.lastError);
  s.step(15);
  assert(s.setPartition(false));
  verify(s);
});
