'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../src/engine');
const {options}=require('../scripts/dynamic-sweep');
const hubs=require('../src/hubs');
const {allowance}=require('../src/radio-energy');

function fixture(ports=6) {
  const s=create({...options,count:36,target:100,ports,seed:4,dynamicCapacity:true,predictiveCharging:true});
  const hub=s.hubs[0],robots=s.drones.filter(d=>d.role==='carrier'&&d.hubId===hub.id).slice(0,3);
  hub.docks=[]; hub.queue=[];
  for (const d of robots) Object.assign(d,{chargeGoal:85,chargePort:null,preflight:false,
    scoutTopup:false,rescueTopup:false,queuedAt:s.time,itinerary:null});
  return {s,hub,robots};
}

const snapshot=s=>JSON.stringify({hubs:s.hubs,drones:s.drones,events:s.events,
  seats:[...s.energy.reservations],prediction:s.energy.predictive});

test('read-only charger projection interleaves proposed and booked arrivals by ETA',()=>{
  const {s,hub,robots:[queued,booked,proposed]}=fixture(3);
  Object.assign(queued,{state:'waiting',battery:73});
  hub.queue=[queued.id];
  booked.state='returning';
  s.energy.reservations.set(booked.id,{hubId:hub.id,port:1,eta:s.time+4,start:s.time+4,end:s.time+6,goal:85});
  proposed.state='done';
  const before=snapshot(s),projected=s.energy.project(hub,new Set([proposed.id]),hub.queue,
    [{id:proposed.id,arrival:1,work:2}]);
  assert.deepEqual(s.energy.forecast(hub),[6]);
  assert.deepEqual(projected.free,[6]);
  assert.deepEqual([...projected.done],[[queued.id,2],[proposed.id,4],[booked.id,6]]);
  const zero=s.energy.project(hub,undefined,hub.queue,[{id:proposed.id,arrival:1,work:0}]);
  assert.equal(zero.done.get(proposed.id),1);
  assert.deepEqual(zero.free,[6]);
  assert.equal(snapshot(s),before);
});

function queueFixture() {
  const {s,hub,robots}=fixture();
  s.stats.delivered=s.operation.target;
  robots.forEach((d,i)=>Object.assign(d,{state:'waiting',battery:85-s.operation.rate*[1,1,8][i]}));
  hub.queue=robots.map(d=>d.id);
  return {s,hub,robots};
}

test('terminal charging selects only the exact next job when it reduces the horizon',()=>{
  const {s,hub,robots:[first,second,long]}=queueFixture();
  const before=s.energy.forecast(hub);
  assert.equal(Math.max(...before),9);
  assert.equal(s.energy.admit(hub),long.id);
  assert.deepEqual(hub.queue,[first.id,second.id]);
  assert.equal(long.chargePort,1);
  assert.equal(long.battery,85-8*s.operation.rate,'no forecast may grant battery');
  assert.equal(s.energy.predictive.queueReorders,1);
  assert.equal(s.energy.predictive.forecastQueueTailSaved,1);
  assert.equal(s.events.at(-1).type,'chargeQueueOptimized');
});

test('nonterminal, partitioned, blacked-out or priority queues retain physical FIFO',()=>{
  for (const inhibit of [s=>s.stats.delivered--,s=>s.mesh.split=true,s=>s.net.blackout=true,
      (s,robots)=>robots[1].preflight=true,(s,robots)=>robots[1].scoutTopup=true,
      (s,robots)=>robots[1].rescueTopup=true]) {
    const {s,hub,robots}=queueFixture();
    inhibit(s,robots);
    assert.equal(s.energy.admit(hub),robots[0].id);
    assert.equal(s.energy.predictive.queueReorders,0);
    assert.equal(s.energy.predictive.forecastQueueTailSaved,0);
  }
});

function returnFixture() {
  const s=create({drill:'predictive'});
  const h1={id:1,x:460,y:100,online:true,ports:1,docks:[],queue:[],pads:[{x:470,y:100}]};
  const h2={id:2,x:450,y:200,online:true,ports:1,docks:[],queue:[],pads:[{x:350,y:100},{x:540,y:100}]};
  const h3={id:3,x:125,y:350,online:true,ports:1,docks:[],queue:[],pads:[{x:125,y:350}]};
  const group=[{id:1,role:'carrier',state:'done',target:'A',cohort:1,hubId:1,
    x:700,y:100,z:0,home:h1.pads[0],battery:75,queue:[],hops:1}];
  const view={...s,hubs:[h1,h2,h3],drones:group,energySafety:true};
  view.stats.delivered=view.operation.target;
  const baseline=[{robotId:1,hubId:1,home:{x:470,y:100}}];
  return {view,group,baseline};
}

test('predictive return offers a reserve-safe earlier ready pad without mutating the fleet',()=>{
  const {view,group,baseline}=returnFixture();
  const before=snapshot(view),offer=hubs.predictivePlan(view,group,baseline);
  assert(offer.evaluated&&offer.accepted);
  assert(offer.energySaved>0&&offer.readySaved>0&&offer.tailSaved>0);
  assert.deepEqual(offer.routes,[{robotId:1,hubId:2,home:{x:540,y:100}}]);
  assert(group[0].battery-allowance(view.airspace,group[0],offer.routes[0].home)>=view.net.reserve);
  assert.equal(snapshot(view),before);
  assert.equal(hubs.predictivePlan(view,group,offer.routes).accepted,false);
});

test('predictive return is gated by all acknowledged demand and connected online hives',()=>{
  const cases=[s=>s.stats.delivered--,s=>s.mesh.split=true,s=>s.net.blackout=true,s=>s.hubs[2].online=false];
  for (const inhibit of cases) {
    const {view,group,baseline}=returnFixture();
    inhibit(view);
    const offer=hubs.predictivePlan(view,group,baseline);
    assert(!offer.evaluated&&!offer.accepted);
    assert.equal(offer.routes,baseline);
  }
  const {view,group,baseline}=returnFixture();
  view.stats.delivered--;
  view.tasks=Array.from({length:view.operation.target},(_,i)=>({id:i+1,status:i?'delivered':'flight'}));
  view.zones.forEach(z=>z.waiting=0);
  assert(hubs.predictivePlan(view,group,baseline).evaluated);
  view.tasks[0].status='open';
  assert(!hubs.predictivePlan(view,group,baseline).evaluated);
});
