'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine.js');
const priority=require('../src/priority.js');
const service={scenario:'continuous',environment:'wind',altitude:'layers',hiveMode:'smart',
  count:36,target:100,ports:12,policy:'fairDance',autoFail:false,power:'full',
  chargingPolicy:'mission',emergency:true};
const smallFleet={...service,target:12,ports:3,power:'limited',dispatch:'adaptive',
  coordination:'local',channel:'adaptive',subswarm:true,elections:true,seed:4};
const events=(s,type)=>s.events.filter(e=>e.type===type);

function finish(s) {
  s.step(2000);
  assert(s.finished && !s.stranded,s.endReason || 'unfinished');
  assert.equal(s.stats.delivered,s.operation.target);
  assert.equal(s.operation.returns,s.operation.target);
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  const records=events(s,'delivered');
  assert.equal(records.length,s.operation.target);
  assert.equal(new Set(records.map(x=>x.taskId)).size,s.operation.target);
  if (!s.priority) return;
  const p=s.priority, medical=records.filter(e=>e.target==='A');
  assert.equal(p.delivered,medical.length);
  assert.equal(p.reported,medical.length);
  assert.equal(p.waiting+p.assigned,0);
  assert.equal(p.first,medical[0].time);
  assert.equal(p.last,medical.at(-1).time);
  assert.equal(p.by300,medical.filter(e=>e.time<=300).length);
  const decisions=events(s,'priorityWave');
  assert.equal(p.waves,decisions.filter(e=>e.amount>0).length);
  assert.equal(p.protected,decisions.reduce((sum,e)=>sum+e.protected,0));
  for (const e of decisions) {
    assert(e.amount+e.protected<=e.total);
    assert(e.total<=s.discovery.waveSize);
    assert(events(s,'loading').some(x=>x.time===e.time && x.wave===e.wave && x.amount===e.total));
  }
}
test('medical priority requires mission charging and leaves ordinary service untouched',()=>{
  for (const extra of [{chargingPolicy:'full'},{emergency:1},{emergency:'true'}]) {
    assert.throws(()=>create({...service,...extra}),RangeError);
  }
  const s=create({...service,emergency:false});
  s.step(25);
  assert.equal(s.priority,undefined);
  assert.equal(events(s,'priorityWave').length,0);
});

test('missed choices carry across wave boundaries and waiting water and food cannot starve',()=>{
  const zones=['A','B','C'].map(id=>({id,waiting:1000,skips:0,credit:0}));
  const letters=[], guard={protected:0};
  for (const wave of [1,2,1,3,17,1,96,49,37]) {
    for (let slot=0;slot<wave;slot++) {
      const i=priority.choose(zones,guard);
      letters.push(zones[i].id);
      zones[i].waiting--;
      assert(zones.every(z=>z.skips<=5));
    }
  }
  assert.equal(letters.slice(0,6).join(''),'AAAABC');
  assert.equal(guard.protected,letters.filter(x=>x!=='A').length);
  zones[0].waiting=0;
  const snapshot=JSON.stringify(zones);
  assert.equal(priority.choose(zones,guard),-1);
  assert.equal(JSON.stringify(zones),snapshot);
});

test('a large wave reserves distinct landing slots for all three sectors',()=>{
  const s=create({...service,count:250,target:1000,dispatch:'adaptive'});
  s.step(25);
  const first=events(s,'wave')[0], chosen=events(s,'priorityWave')[0];
  assert.equal(first.amount,96);
  assert.deepEqual(first.allocations,{A:58,B:19,C:19});
  assert.equal(chosen.amount,58);
  assert.equal(chosen.protected,38);
  assert.equal(s.priority.reported,300);
  const tasks=s.tasks.filter(t=>t.wave===1);
  assert.equal(new Set(tasks.map(t=>t.owner)).size,96);
  assert.equal(new Set(tasks.map(t=>t.slot.x+','+t.slot.y)).size,96);
  assert.equal(s.stats.collisions+s.airspace.violations,0);
});

test('medical reports take precedence in all policies, then the selected rule resumes',()=>{
  for (const policy of ['dance','fairDance','roundRobin']) {
    const s=create({...service,policy});
    s.step(23);
    assert.deepEqual(events(s,'wave')[0].allocations,{A:11,B:3,C:3});
    assert.equal(s.priority.assigned,11);
    assert.equal(s.priority.waiting,19);
    assert.equal(s.priority.protected,6);
    if (policy==='fairDance') finish(s);
  }
});

test('an unreported medical request stays invisible even when new pods are added',()=>{
  const s=create(service);
  assert(s.mute(1,true));
  s.step(23);
  assert(s.zones[0].detected>0);
  assert.equal(s.priority.reported+s.priority.waves+s.priority.assigned,0);
  assert.equal(events(s,'wave')[0].allocations.A,0);
  assert(s.addNeed('A',2));
  s.step(1);
  assert.equal(s.priority.reported,0);
  assert(!s.tasks.some(t=>t.target==='A'));
  assert(s.mute(1,false));
  s.step(1);
  assert.equal(s.priority.reported,32);
  assert.equal(s.operation.target,102);
  finish(s);
});

test('an isolated dispatch uses only local reports and retains physical custody across a merge',()=>{
  const s=create({...service,dispatch:'adaptive'});
  s.step(4);
  assert(s.setPartition(true));
  s.step(19);
  const local=s.tasks.filter(t=>t.wave===1);
  assert(local.length>0);
  assert(local.every(t=>t.target==='A' && t.hubId===1 && s.mesh.owns(1,t.id)));
  assert.equal(s.priority.protected,0);
  assert.equal(s.operation.dispatch.shared,0);
  assert(s.setPartition(false));
  finish(s);
});

test('a medical ticket dropped in flight is counted only after its physical recovery',()=>{
  const s=create(service);
  s.step(24);
  const carrier=s.drones.find(d=>d.leg==='deliver' && d.target==='A' && d.state==='flight' && !d.staged);
  const id=carrier.taskId;
  assert(s.fail(carrier.id));
  assert.equal(s.priority.delivered,0);
  finish(s);
  assert.equal(s.stats.recovered,1);
  assert.equal(events(s,'recovered')[0].taskId,id);
  assert.equal(s.priority.delivered,30);
});

test('the only remaining carrier can rescan two failed sectors on a mission charge',()=>{
  const s=create({...smallFleet,count:4});
  assert(s.fail(1) && s.fail(2));
  s.step(1400);
  assert(s.finished && !s.stranded);
  assert.equal(s.stats.delivered,12);
  assert.equal(s.discovery.reported,3);
  assert(s.discovery.temporaryScans>=2);
  assert.equal(s.discovery.temporaryScans,s.discovery.resumed);
  assert.equal(s.operation.returns,12+s.discovery.resumed);
  assert.equal(s.drones[3].role,'carrier');
  assert.equal(s.drones[3].state,'done');
  assert(!s.drones.some(d=>d.scoutTopup));
  assert.equal(s.energy.reservations.size+s.stats.collisions+s.airspace.violations,0);
  assert(s.drones.every(d=>d.battery>=s.net.reserve));
});

test('a depleted rescuer tops up for the whole recovery route before collecting a dropped pod',()=>{
  for (const [count,power] of [[5,'limited'],[6,'mixed']]) {
    const s=create({...smallFleet,count,power});
    s.step(21);
    const carrier=s.drones.find(d=>d.state==='flight' && d.leg==='deliver' && !d.staged);
    const id=carrier.taskId;
    assert(s.fail(carrier.id));
    finish(s);
    assert.equal(s.stats.recovered,1);
    assert.equal(events(s,'recovered')[0].taskId,id);
    assert.equal(s.energy.reservations.size+s.net.pending+s.net.reservations.size,0);
    assert(s.drones.every(d=>d.battery>=s.net.reserve));
  }
});

test('only one replacement charges at once and a failed volunteer releases its place',()=>{
  const s=create({...smallFleet,count:8});
  assert(s.fail(1) && s.fail(2));
  const volunteers=()=>s.drones.filter(d=>d.scoutTopup);
  while (!s.finished && s.time<100 && !volunteers().length) s.step(.1);
  s.step(.25);
  assert.equal(volunteers().length,1);
  const [d]=volunteers();
  assert.equal(d.state,'charging');
  assert(s.fail(d.id));
  assert(!d.scoutTopup);
  finish(s);
  assert.equal(volunteers().length,0);
  assert.equal(s.discovery.reported,3);
});
