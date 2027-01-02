'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine');
const {options}=require('../scripts/dynamic-sweep');
const traffic=require('../src/traffic');

const optionsFor=(count=1000)=>({...options,count,ports:count<=100?3:12,
  target:count<=100?100:1000,seed:42,dynamicCapacity:true,predictiveCharging:true,
  adaptiveFleet:true,multiObjective:true,chargeBalance:true,relocation:true});
const key=p=>p.x+','+p.y;
const events=(s,type)=>s.events.filter(e=>e.type===type);
const battery=s=>s.drones.reduce((n,d)=>n+d.battery,0);

// Isolate physical terminal charging using the real initial dock/queue and
// battery ledgers without running a long delivery mission in every test.
// This synthetic zero-task phase is only used for short transaction tests,
// never to claim completed deliveries or benchmark readiness time.
const terminalQueue=(count=1000)=>{
  const s=create(optionsFor(count));
  s.operation.target=0;
  return s;
};

function invariant(s) {
  const op=s.operation,m=op.relocation,active=s.drones.filter(d=>d.relocating);
  assert.equal(m.active,active.length);
  assert.equal(m.accepted,m.arrived+m.failed+m.active);
  assert.equal(m.accepted,events(s,'relocateStart').length);
  assert.equal(m.arrived,events(s,'relocateArrive').length);
  assert.equal(m.failed,events(s,'relocateFailed').length);
  const occupied=s.drones.filter(d=>d.role==='carrier'&&d.state!=='failed').flatMap(d=>
    [d.home,d.relocating?.origin].filter(Boolean).map(key));
  assert.equal(new Set(occupied).size,occupied.length);
  const work=s.hubs.flatMap(h=>[...h.queue,...h.docks,...h.parked]);
  assert.equal(new Set(work).size,work.length);
  for(const d of active) {
    assert.equal(d.state,'returning');
    assert.equal(d.taskId,null);assert.equal(d.target,null);assert.equal(d.slot,null);
    assert.equal(d.leg,null);assert.equal(d.cohort,undefined);
    assert.equal(d.queue.length,0);assert.equal(d.chargePort,null);
    assert(!work.includes(d.id));
    assert.equal(s.energy.reservations.get(d.id)?.hubId,d.hubId);
    assert.equal(d.relocating.destHubId,d.hubId);
    assert(s.hubs[d.hubId-1].online);
    assert(d.battery>=s.net.reserve);
  }
  assert.equal(s.energy.booked,s.energy.used+s.energy.cancelled+s.energy.reservations.size);
  assert(op.parallel.reservedPeak<=s.discovery.waveSize&&op.parallel.airbornePeak<=s.discovery.waveSize);
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
}

test('relocation is opt-in, terminal-only and requires charge load balancing',()=>{
  assert.throws(()=>create({...optionsFor(36),chargeBalance:false}),RangeError);
  assert.throws(()=>create({...optionsFor(36),relocation:'yes'}),RangeError);
  const old=create({...optionsFor(36),relocation:false});
  old.step(4);
  assert(!old.operation.relocation&&!old.drones.some(d=>d.relocating));
  const mission=create(optionsFor(100));
  mission.step(4);
  assert.equal(mission.operation.relocation.evaluated,0);
  assert(!mission.drones.some(d=>d.relocating));
  const demo=create({drill:'relocation'});
  assert(demo.relocation&&demo.chargeBalance&&demo.multiObjective&&demo.parallel);
});

test('relocation reserves distinct pads, flies with battery expenditure and arrives without a fake sortie',()=>{
  const s=terminalQueue();
  const initial=battery(s);
  const homes=new Map(s.drones.map(d=>[d.id,key(d.home)]));
  s.step(1);invariant(s);
  const d=s.drones.find(d=>d.relocating);
  assert(d);const id=d.id,arrival=d.itinerary.arrival/30;
  assert.equal(key(d),homes.get(id));
  assert.notEqual(key(d.home),homes.get(id));
  assert.equal(s.operation.relocation.energy,0);
  assert.equal(s.operation.returns+s.operation.sorties,0);
  assert(s.setPartition(true));
  const accepted=s.operation.relocation.accepted;
  s.step(arrival-s.time-1/30);invariant(s);
  assert.equal(s.operation.relocation.accepted,accepted);
  assert(d.relocating&&d.battery<events(s,'relocateStart')[0].battery);
  s.step(1/30);invariant(s);
  assert.equal(s.operation.relocation.arrived,1);
  assert(!d.relocating&&key(d)===key(d.home)&&d.z===0);
  assert(['waiting','charging','done'].includes(d.state));
  assert.equal(s.operation.returns+s.operation.sorties,0);
  assert.equal(events(s,'home').length+events(s,'delivered').length+events(s,'sortie').length,0);
  const e=events(s,'relocateArrive')[0];
  assert.equal(e.robotId,id);
  assert(e.energy>0&&e.seconds>0&&e.taskId===null);
  assert(Math.abs(s.operation.relocation.energy-e.energy)<1e-9);
  assert(Math.abs(initial+s.energy.added-battery(s)-s.airspace.energy-s.peers.channel.energy.total)<1e-6);
});

test('a relocation refused by the independent traffic guard is atomic',()=>{
  const s=terminalQueue(100),baseline=create({...optionsFor(100),relocation:false});
  baseline.operation.target=0;
  const check=traffic.checkRelocation;
  traffic.checkRelocation=()=>({reason:'traffic'});
  try { s.step(1); } finally { traffic.checkRelocation=check; }
  baseline.step(1);
  assert(s.operation.relocation.evaluated>0);
  assert.equal(s.operation.relocation.rejected,1);
  assert.equal(s.operation.relocation.accepted,0);
  invariant(s);
  assert.deepEqual(s.events,baseline.events);
  assert.deepEqual(s.drones,baseline.drones);
  assert.deepEqual(s.hubs,baseline.hubs);
  assert.deepEqual(s.energy.reservations,baseline.energy.reservations);
  const counters=x=>Object.fromEntries(Object.entries(x.peers.channel.energy).filter(([,v])=>typeof v==='number'));
  assert.deepEqual(counters(s),counters(baseline));
});

test('an airborne relocation can divert when its destination closes, or fail without releasing any task',()=>{
  const s=terminalQueue(100);
  s.step(1);const d=s.drones.find(d=>d.relocating);assert(d);
  s.step(.5);invariant(s);
  const dest=d.hubId;
  assert(s.setHub(dest,false));
  assert.notEqual(d.hubId,dest);invariant(s);
  const accepted=s.operation.relocation.accepted;
  s.step(1);invariant(s);
  assert.equal(s.operation.relocation.accepted,accepted);
  assert(s.fail(d.id));invariant(s);
  assert(!d.relocating&&!d.itinerary&&!s.energy.reservations.has(d.id));
  assert.equal(s.operation.relocation.failed,1);
  assert.equal(s.operation.relocation.energy,events(s,'relocateFailed')[0].energy);
  assert.equal(s.stats.failed,1);
  assert.equal(s.stats.recovered+s.stats.handovers+s.operation.returns+s.operation.sorties,0);
});

test('relocation completes real jobs, preserves energy accounting and replays deterministically',()=>{
  const a=create(optionsFor(36)),b=create(optionsFor(36)),initial=battery(a);
  a.step(3000);while(!b.finished&&b.time<3000)b.step(.5);
  for(const s of [a,b]) {
    assert(s.finished&&!s.stranded,s.endReason||'unfinished');
    invariant(s);
    assert.equal(s.stats.delivered,s.operation.target);
    assert.equal(s.operation.returns,s.operation.target);
    assert.equal(s.operation.sorties,s.operation.target);
    assert.equal(s.operation.relocation.active+s.energy.reservations.size+s.operation.queue.length+s.operation.docks.length,0);
    assert.equal(s.operation.relocation.accepted,s.operation.relocation.arrived);
    assert(s.drones.every(d=>d.battery>=s.net.reserve&&d.battery<=100));
    assert(Math.abs(initial+s.energy.added-battery(s)-s.airspace.energy-s.peers.channel.energy.total)<1e-6);
  }
  assert.equal(a.time,b.time);
  assert.deepEqual(a.events,b.events);
  assert.deepEqual(a.operation.relocation,b.operation.relocation);
});
