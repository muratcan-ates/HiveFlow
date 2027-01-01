'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine.js');
const setup={scenario:'continuous',hiveMode:'smart',environment:'wind',altitude:'layers',
  count:36,target:100,ports:6,power:'mixed',policy:'fairDance',autoFail:false};
const demo=()=>create({drill:'energy'});
const sum=s=>s.drones.reduce((n,d)=>n+d.battery,0);
const near=(a,b)=>assert(Math.abs(a-b)<1e-7,a+' vs '+b);
const events=(s,type)=>s.events.filter(x=>x.type===type);

function ledger(s) {
  const e=s.energy;
  assert.equal(e.booked,e.used+e.cancelled+e.reservations.size);
  const work=[];
  for (const h of s.hubs) {
    const ports=new Set();
    assert(h.docks.length<=h.ports);
    for (const id of h.docks) {
      const d=s.drones[id-1];
      assert.equal(d.state,'charging');
      assert.equal(d.hubId,h.id);
      assert(d.chargePort>=1 && d.chargePort<=h.ports && !ports.has(d.chargePort));
      ports.add(d.chargePort);
    }
    for (const id of h.queue) {
      const d=s.drones[id-1];
      assert.equal(d.state,'waiting');
      assert.equal(d.chargePort,null);
      assert.equal(d.hubId,h.id);
    }
    work.push(...h.docks,...h.queue,...h.parked);
  }
  assert.equal(new Set(work).size,work.length);
  const ends=new Map();
  for (const [id,r] of [...e.reservations].sort((a,b)=>a[1].start-b[1].start)) {
    const d=s.drones[id-1], h=s.hubs[r.hubId-1];
    assert(h.online && r.port>=1 && r.port<=h.ports);
    assert.equal(d.hubId,h.id);
    assert(['returning','waiting'].includes(d.state));
    assert(r.end>r.start && r.start>=r.eta);
    const key=h.id+'-'+r.port;
    assert(r.start+1e-8>=(ends.get(key) || 0));
    ends.set(key,r.end);
  }
}

function complete(s) {
  s.step(2000);
  assert(s.finished && !s.stranded,s.endReason || 'unfinished');
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  assert.equal(s.stats.delivered,s.operation.target);
  assert.equal(new Set(events(s,'delivered').map(x=>x.taskId)).size,s.operation.target);
  assert.equal(s.energy.reservations.size+s.operation.queue.length+s.operation.docks.length,0);
  ledger(s);
}

test('mission charging is explicit and requires three hives and multiple flight layers',()=>{
  for (const opts of [{chargingPolicy:'auto'},{hiveMode:'single'},{altitude:'low'},
    {scenario:'discovery',environment:'off',altitude:'off'}]) {
    assert.throws(()=>create({...setup,chargingPolicy:'mission',...opts}),RangeError);
  }
  const s=create(setup);
  assert.equal(s.chargingPolicy,'full');
  assert.equal(s.energy,undefined);
  assert(!s.emergency);
  s.step(60);
  assert(!events(s,'chargeBooked').length);
  assert(events(s,'charged').every(x=>x.battery===100));
  const m=create({...setup,chargingPolicy:'mission'});
  const clear=create({...setup,environment:'clear',chargingPolicy:'mission'});
  assert(m.energy.goal(m.drones[4].home)>clear.energy.goal(clear.drones[4].home));
  assert(new Set(m.drones.slice(3).map(d=>d.chargeGoal)).size>1);
});

test('real ports supply exactly the recorded energy, including preflight top-ups',()=>{
  const s=demo(), initial=sum(s);
  for (let t=0;!s.finished && t<500;t++) {
    s.step(1);
    ledger(s);
  }
  complete(s);
  const e=s.energy;
  const charged=events(s,'charged'), sorties=events(s,'sortie');
  assert(charged.every(x=>x.battery>=x.goal-1e-9 && x.battery<=100));
  assert.equal(e.partial,charged.filter(x=>x.battery<100-1e-9).length);
  assert.equal(e.early,sorties.filter(x=>x.departureCharge<100-1e-9).length);
  assert(sorties.every(x=>x.departureCharge+1e-9>=x.goal));
  assert(e.topups>0 && e.partial>0 && e.early>0 && e.early<sorties.length);
  assert(e.booked>0 && e.used===e.booked && e.moved>0);
  assert.equal(s.operation.returns,s.operation.target);
  assert(s.drones.every(d=>d.battery>=s.net.reserve));
  near(initial+e.added,sum(s)+s.airspace.energy+s.peers.channel.energy.total);
  const atRest=sum(s);
  // One charger per hive. Round each outstanding session to a whole tick.
  const ticks=s.hubs.map(h=>s.drones.filter(d=>d.hubId===h.id)
    .reduce((n,d)=>n+Math.ceil((100-d.battery)*30/s.operation.rate-1e-9),0));
  assert(e.fullAt>s.time);
  near(e.fullAt,s.time+Math.max(...ticks)/30);
  s.step(300);
  assert.equal(sum(s),atRest);
  const replay=demo();
  complete(replay);
  assert.deepEqual(replay.events,s.events);
  assert.equal(s.time,replay.time);
  assert.equal(e.fullAt,replay.energy.fullAt);
});

test('a failed return cancels its booking without creating another delivery',()=>{
  const s=demo();
  s.step(50);
  const [id,r]=s.energy.reservations.entries().next().value;
  assert(s.time<r.eta);
  assert(s.fail(id));
  assert(!s.energy.reservations.has(id));
  assert.equal(s.energy.cancelled,1);
  assert.equal(events(s,'chargeCancelled')[0].robotId,id);
  complete(s);
  assert.equal(s.operation.returns,s.operation.target-1);
  assert.equal(s.stats.recovered,0);
});

test('a hub outage pauses physical charging and releases inbound bookings',()=>{
  const s=create({...setup,chargingPolicy:'mission'});
  s.step(1);
  const h=s.hubs.find(h=>h.docks.length && h.queue.length);
  const active=h.docks.map(id=>s.drones[id-1]);
  const before=active.map(d=>[d.battery,d.chargePort]);
  assert(s.setHub(h.id,false));
  s.step(2);
  assert.deepEqual(active.map(d=>[d.battery,d.chargePort]),before);
  assert(s.setHub(h.id,true));
  ledger(s);
  assert(active.every(d=>d.state==='charging'));
  while (!s.energy.reservations.size && s.time<90) s.step(.1);
  const [id,r]=s.energy.reservations.entries().next().value;
  assert(s.setHub(r.hubId,false));
  assert(s.energy.cancelled>0);
  assert(s.drones[id-1].hubId!==r.hubId);
  assert(![...s.energy.reservations.values()].some(x=>x.hubId===r.hubId));
  ledger(s);
  assert(s.setHub(r.hubId,true));
  while (!s.finished && s.time<600) { s.step(.5); ledger(s); }
  complete(s);
  assert.equal(s.operation.returns,100);
});

test('failure during extra charging releases an unloaded pod exactly once',()=>{
  const s=demo();
  while (!s.drones.some(d=>d.preflight) && s.time<280) s.step(.1);
  const d=s.drones.find(d=>d.preflight);
  const task=s.tasks[d.taskId-1];
  assert.equal(task.status,'loading');
  assert(s.fail(d.id));
  assert(!d.preflight && !d.chargePort);
  assert.equal(task.status,'waiting');
  assert.equal(task.owner,null);
  assert.equal(s.net.pending,0);
  complete(s);
  assert.equal(s.operation.sorties,100);
  assert.equal(s.stats.recovered,0);
  assert.notEqual(task.owner,d.id);
});

test('no full-charge forecast is claimed when an offline hive holds depleted robots',()=>{
  const s=demo();
  assert(s.setHub(2,false));
  complete(s);
  assert(s.drones.some(d=>d.state==='parked' && d.battery<100));
  assert.equal(s.energy.fullAt,null);
});

test('two hive closures cannot leave a partly charged outbound carrier without a return pad',()=>{
  // These times put an outbound wave that has already used part of its
  // mission reserve over the eastern landing area.
  for (const t of [111,203]) {
    const s=demo();
    s.step(t);
    for (const id of [2,3]) {
      const snapshot=()=>JSON.stringify({
        ports:s.operation.activePorts, queue:s.operation.queue, docks:s.operation.docks,
        robots:s.drones.map(d=>({id:d.id,state:d.state,battery:d.battery,home:d.home,
          hubId:d.hubId,taskId:d.taskId,chargePort:d.chargePort,chargeGoal:d.chargeGoal})),
        sites:s.hubs.map(h=>({id:h.id,online:h.online,docks:h.docks,queue:h.queue,parked:h.parked})),
        orders:s.tasks.map(x=>({id:x.id,status:x.status,owner:x.owner,hubId:x.hubId})),
        seats:[...s.energy.reservations], booked:s.energy.booked, cancelled:s.energy.cancelled
      });
      const before=snapshot();
      if (!s.setHub(id,false)) {
        assert(['energy','capacity','traffic'].includes(s.airspace.lastError));
        assert.equal(s.events.at(-1).type,'hubRejected');
        assert.equal(snapshot(),before);
      }
      ledger(s);
    }
    complete(s);
  }
});
