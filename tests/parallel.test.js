'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine');
const demo=()=>create({drill:'parallel'});
const opt={scenario:'continuous',environment:'wind',altitude:'layers',hiveMode:'smart',count:36,
  target:100,ports:3,power:'mixed',policy:'fairDance',dispatch:'adaptive',coordination:'local',
  channel:'adaptive',subswarm:true,elections:true,seed:4,autoFail:false,autoSurge:true,autoOutage:true,
  chargingPolicy:'mission',emergency:true,parallel:true};
const carrier=d=>d.role==='carrier'&&d.state!=='failed'&&d.state!=='parked';
const engaged=d=>carrier(d)&&(['loading','flight','drop','returning'].includes(d.state)||d.preflight||d.target);
const evt=(s,type)=>s.events.filter(e=>e.type===type);
const sum=s=>s.drones.reduce((n,d)=>n+d.battery,0);
const key=p=>p.x+','+p.y;
function invariant(s){
  const p=s.operation.parallel,e=s.energy;
  assert(p.cohorts.size<=3);
  assert(p.reservedPeak<=s.discovery.waveSize);
  assert(p.airbornePeak<=s.discovery.waveSize);
  assert(s.drones.filter(engaged).length<=s.discovery.waveSize);
  const slots=new Map();
  for(const t of s.tasks){
    if(t.status==='delivered'||t.status==='waiting'||!t.slot)continue;
    assert(!slots.has(key(t.slot)), 'duplicate destination '+t.id+' and '+slots.get(key(t.slot)));
    slots.set(key(t.slot),t.id);
  }
  const owners=new Set();
  for(const t of s.tasks){
    if(!['flight','drop','loading','queued'].includes(t.status))continue;
    assert(t.owner!=null&&!owners.has(t.owner));
    owners.add(t.owner);
    const d=s.drones[t.owner-1];
    assert(d.taskId===t.id||d.queue.includes(t.id));
    if(s.mesh.split)assert(s.mesh.owns(d.hubId,t.id));
  }
  const live=s.drones.filter(d=>d.state!=='failed'&&d.role==='carrier');
  assert.equal(new Set(live.map(d=>key(d.home))).size,live.length);
  const service=[];
  for(const h of s.hubs){
    assert(h.docks.length<=h.ports);
    assert.equal(new Set(h.docks.map(id=>s.drones[id-1].chargePort)).size,h.docks.length);
    service.push(...h.docks,...h.queue,...h.parked);
  }
  assert.equal(new Set(service).size,service.length);
  assert.equal(e.booked,e.used+e.cancelled+e.reservations.size);
  const last=new Map();
  for(const [id,r] of [...e.reservations].sort((a,b)=>a[1].start-b[1].start)){
    assert(s.hubs[r.hubId-1].online&&s.drones[id-1].hubId===r.hubId);
    const k=r.hubId+':'+r.port;
    assert(r.start+1e-8>=(last.get(k)||0));
    last.set(k,r.end);
  }
}
function finish(s){
  s.step(2000);
  assert(s.finished&&!s.stranded,s.endReason||'unfinished at '+s.time);
  invariant(s);
  assert.equal(s.stats.delivered,s.operation.target);
  assert.equal(new Set(evt(s,'delivered').map(e=>e.taskId)).size,s.operation.target);
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  assert(s.drones.every(d=>d.battery>=s.net.reserve&&d.battery<=100));
  assert.equal(s.operation.parallel.cohorts.size,0);
  assert.equal(s.operation.parallel.started,s.operation.parallel.completed);
  assert.equal(s.energy.reservations.size+s.operation.docks.length+s.operation.queue.length+s.net.pending+s.net.reservations.size,0);
}
test('independent hives require mission charging, are opt-in and preserve the original energy drill',()=>{
  for(const extra of [{parallel:'yes'},{chargingPolicy:'full',emergency:false},{hiveMode:'single'},{altitude:'low'}]){
    assert.throws(()=>create({...opt,...extra}),RangeError);
  }
  const s=create({drill:'energy'});
  assert.equal(s.parallel,false);
  assert(!s.operation.parallel);
  s.step(900);
  assert.equal(s.time,314.93333333333334);
  assert.equal(s.stats.delivered,100);
  assert.equal(s.energy.used,94);
  assert.equal(s.priority.last,120.1);
});
test('cohorts overlap with distinct physical destination/home reservations and bounded capacity',()=>{
  const s=demo(),initial=sum(s);
  let simultaneous=false;
  while(!s.finished&&s.time<1200){
    s.step(.5);
    invariant(s);
    const airborne=s.drones.filter(d=>carrier(d)&&!d.staged&&['flight','drop','returning'].includes(d.state));
    if(new Set(airborne.map(d=>d.cohort).filter(x=>x!=null)).size>=2)simultaneous=true;
  }
  finish(s);
  assert(simultaneous,'no physically overlapping flight groups');
  const p=s.operation.parallel;
  assert(p.peak>=2&&p.overlapSeconds>0&&p.overlap>0);
  assert(Math.abs(initial+s.energy.added-sum(s)-s.airspace.energy-s.peers.channel.energy.total)<1e-6);
  assert.equal(s.operation.returns,100);
  assert.equal(s.stats.failed,0);
});
test('the scheduler replays the same mission independent of UI step chunking',()=>{
  const a=demo(),b=demo();
  finish(a);
  while(!b.finished&&b.time<1200)b.step(.5);
  finish(b);
  assert.equal(a.time,b.time);
  assert.deepEqual(a.events,b.events);
  assert.equal(a.operation.parallel.overlapSeconds,b.operation.parallel.overlapSeconds);
});
test('during network partition each independently assigned task stays with its authoritative hive',()=>{
  const s=create(opt);
  s.step(18);assert(s.setRestriction(true));
  s.step(2);assert(s.setPartition(true));
  for(let t=0;t<50&&!s.mesh.awaiting&&!s.finished;t++){
    s.step(.5);invariant(s);
  }
  assert(s.setRestriction(false));
  assert(s.setPartition(false));
  finish(s);
  assert.equal(s.mesh.merges,1);
  assert.equal(s.mesh.pending,0);
});
test('a failed carrier is recovered once while other groups clear, without a leaked reservation',()=>{
  const s=demo();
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
test('loss and restoration of a hub during independent flight leaves no stale cohort or task',()=>{
  const s=demo();
  s.step(24);
  const h=s.hubs.find(h=>h.online&&s.drones.some(d=>d.hubId===h.id&&d.state==='flight'));
  assert(h);
  assert(s.setHub(h.id,false),s.airspace.lastError);
  s.step(12);
  invariant(s);
  assert(s.setHub(h.id,true));
  finish(s);
  assert.equal(s.stats.delivered,100);
});

test('local charging does not block ready cohorts at other hives',()=>{
  const s=demo();
  let independent=false;
  while(!s.finished&&s.time<240){
    s.step(.1);
    const cohorts=[...s.operation.parallel.cohorts.values()];
    if(cohorts.some(c=>c.phase==='loading'&&c.members.some(id=>s.drones[id-1].preflight))&&
      cohorts.some(c=>c.departedAt!=null&&c.phase==='flight')){
      independent=true;
      break;
    }
  }
  assert(independent,'expected a local extra charge concurrent with another hive flight');
  invariant(s);
  finish(s);
});

test('a second hub closure that violates a future return budget is rejected atomically',()=>{
  for(const time of [111,203]){
    const s=demo();
    s.step(time);
    assert(s.setHub(2,false),s.airspace.lastError);
    const before=s.drones.map(d=>[d.state,d.hubId,d.home,d.diversionHome,d.cohort,d.taskId,d.battery]);
    const ports=s.operation.activePorts;
    const seats=[...s.energy.reservations];
    assert(!s.setHub(3,false));
    assert.equal(s.airspace.lastError,'energy');
    assert(s.hubs[2].online);
    assert.equal(s.operation.activePorts,ports);
    assert.deepEqual(s.drones.map(d=>[d.state,d.hubId,d.home,d.diversionHome,d.cohort,d.taskId,d.battery]),before);
    assert.deepEqual([...s.energy.reservations],seats);
    assert(s.setHub(2,true));
    finish(s);
  }
});
