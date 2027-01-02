'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../src/engine');
const hubs=require('../src/hubs');
const network=require('../src/network');
const {allowance}=require('../src/radio-energy');

function proposalFixture() {
  const s=create({drill:'parallel'});
  const h1={id:1,x:460,y:100,online:true,ports:1,docks:[],queue:[],
    pads:[{x:470,y:100},{x:460,y:81},{x:445,y:100}]};
  const h2={id:2,x:450,y:200,online:true,ports:1,docks:[],queue:[],
    pads:[{x:350,y:100},{x:540,y:100}]};
  const h3={id:3,x:125,y:350,online:true,ports:1,docks:[],queue:[],
    pads:[{x:125,y:350},{x:145,y:350},{x:125,y:365}]};
  const group=[{id:1,role:'carrier',state:'done',target:'A',cohort:1,hubId:1,
    x:700,y:100,z:0,home:h1.pads[0],battery:75,queue:[],hops:1}];
  const standby=(id,h,p)=>({id,role:'carrier',state:'done',target:null,hubId:h.id,
    x:p.x,y:p.y,z:0,home:p,battery:90,queue:[],hops:1});
  const view={...s,hubs:[h1,h2,h3],
    drones:[...group,standby(2,h1,h1.pads[1]),standby(3,h1,h1.pads[2]),
      standby(4,h3,h3.pads[1]),standby(5,h3,h3.pads[2])],
    discovery:{...s.discovery,waveSize:6},energySafety:true};
  return {view,group,standby};
}

test('workload offer serves a ready-starved hive only with a non-dominated return forecast',()=>{
  const {view,group}=proposalFixture();
  const snap=()=>JSON.stringify({
    hubs:view.hubs,drones:view.drones,events:view.events,seats:[...view.energy.reservations]});
  const before=snap(),old=hubs.plan(view,group),result=hubs.workloadPlan(view,group);
  assert.equal(old[0].hubId,1);
  assert(result.evaluated&&result.accepted);
  assert.equal(result.routes.length,1);
  const route=result.routes[0],d=group[0];
  assert.equal(route.hubId,2);
  assert.deepEqual(route.home,{x:540,y:100});
  assert(d.battery-allowance(view.airspace,d,route.home)>=view.net.reserve);
  assert(!view.drones.some(r=>r.id!==d.id&&r.home.x===route.home.x&&r.home.y===route.home.y));
  assert(result.energySaved>0&&result.readySaved>0);
  assert.equal(snap(),before,'candidate planning cannot commit pads, custody or appointments');
});

test('extra workload rebalancing is skipped if every reachable ready pool meets quota',()=>{
  const {view,group,standby}=proposalFixture(),h=view.hubs[1];
  h.pads.push({x:410,y:100},{x:425,y:100});
  view.drones.push(standby(6,h,h.pads[2]),standby(7,h,h.pads[3]));
  const old=hubs.plan(view,group),result=hubs.workloadPlan(view,group);
  assert(!result.evaluated&&!result.accepted);
  assert.deepEqual(result.routes,old);
  assert.equal(result.energySaved+result.readySaved,0);
});

function finish(s) {
  s.step(1500);
  assert(s.finished&&!s.stranded,s.endReason);
  assert.equal(s.stats.delivered,s.operation.target);
  assert.equal(s.stats.collisions+s.stats.failed+s.airspace.violations,0);
  const w=s.operation.parallel.workload;
  assert(w.plans>=w.accepted&&w.moves>=w.adaptiveMoves);
  assert(w.forecastEnergySaved>=0&&w.forecastReadySaved>=0);
  assert.equal(w.incoming.reduce((a,b)=>a+b,0),w.moves);
  assert.equal(w.outgoing.reduce((a,b)=>a+b,0),w.moves);
  const events=s.events.filter(e=>e.type==='workloadMove');
  assert.equal(events.length,w.moves);
  assert.equal(events.filter(e=>e.adaptive).length,w.adaptiveMoves);
  assert.deepEqual(events.at(-1)??null,w.lastMove);
  for(const e of events) {
    assert(e.hubId!==e.previousHubId);
    assert.equal(e.taskId,null);
    assert(s.events.some(r=>r.type==='returnPlan'&&r.robotId===e.robotId&&r.time===e.time&&r.hubId===e.hubId&&r.previousHubId===e.previousHubId));
    // This no-failure run must subsequently reach the committed hive.
    const home=s.events.find(r=>r.type==='home'&&r.robotId===e.robotId&&r.time>=e.time);
    assert(home&&home.hubId===e.hubId);
  }
}

test('connected return workload records physical destination changes, never isolated task authority',()=>{
  const s=create({drill:'dynamic'}),w=s.operation.parallel.workload;
  s.step(20);
  assert(s.setPartition(true));
  const before=[w.plans,w.accepted,w.moves];
  s.step(40);
  assert.deepEqual([w.plans,w.accepted,w.moves],before);
  assert(s.events.some(e=>e.type==='returning'&&e.time>=20&&e.time<60));
  assert(s.setPartition(false));
  finish(s);
  assert(w.moves>0);
});

test('return workload proposals stop during blackout even while already committed carriers return',()=>{
  // Inject a later outage because the regular demo's 7–11 second outage
  // precedes flight. This only changes signal availability in this test.
  const beforeStep=network.beforeStep;
  network.beforeStep=s=>{
    if(s.time>=32&&s.time<45)s.net.blackout=true;
    else beforeStep(s);
  };
  try {
    const s=create({drill:'dynamic'}),w=s.operation.parallel.workload;
    s.step(31.9);
    const before=[w.plans,w.accepted,w.moves];
    s.step(13.1);
    assert.deepEqual([w.plans,w.accepted,w.moves],before);
    assert(s.events.some(e=>e.type==='returning'&&e.time>=32&&e.time<45));
    finish(s);
    assert(w.moves>0);
  } finally {
    network.beforeStep=beforeStep;
  }
});
