'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../src/engine');
const {allowance}=require('../src/radio-energy');
const {multiObjectivePlan}=require('../src/hubs');

function returnFixture({known=[],local=false,groupSize=1,occupied=false}={}) {
  const s=create({drill:'objective'});
  const p=(x,y)=>({x,y});
  const old=p(470,100),alternate=p(500,100),near=p(540,100);
  const h1={id:1,x:460,y:100,online:true,ports:1,docks:[],queue:[],
    pads:local ? [old,alternate,p(440,100),p(480,114)] : [old,p(456,114)]};
  const h2={id:2,x:450,y:200,online:true,ports:1,docks:[],queue:[],pads:[p(350,100),near,p(500,130)]};
  const h3={id:3,x:125,y:350,online:true,ports:1,docks:[],queue:[],pads:[p(125,350)]};
  const group=Array.from({length:groupSize},(_,i)=>({
    id:i+1,role:'carrier',state:'done',target:'A',cohort:1,hubId:1,
    x:700-i*14,y:100+i*14,z:0,home:h1.pads[i],battery:75,queue:[],hops:1,
  }));
  const drones=[...group];
  if (occupied) drones.push({id:groupSize+1,role:'carrier',state:'flight',hubId:2,home:near,
    diversionHome:h2.pads[2],queue:[]});
  const calls=[];
  const view={...s,hubs:[h1,h2,h3],drones,discovery:{...s.discovery,wave:3},
    energySafety:true,energy:{...s.energy,
      outboundForecast:h=>h.id===2?known:[],
      project:(hub,moving,order,proposals=[])=>{
        assert.equal(new Set(proposals.map(p=>p.id)).size,proposals.length,'moving forecast IDs must not be duplicated');
        calls.push({hubId:hub.id,proposals:proposals.slice()});
        return s.energy.project(hub,moving,order,proposals);
      }}};
  view.stats.delivered=view.operation.target;
  const baseline=group.map(d=>({robotId:d.id,hubId:1,home:{...d.home}}));
  return {view,group,baseline,calls};
}

const snapshot=s=>JSON.stringify({hubs:s.hubs,drones:s.drones,tasks:s.tasks,events:s.events,
  seats:[...s.energy.reservations],prediction:s.energy.predictive});
test('objective return is a read-only bounded Pareto offer with reserve-safe real pads',()=>{
  const {view,group,baseline}=returnFixture();
  const before=snapshot(view),old=JSON.stringify(baseline);
  const offer=multiObjectivePlan(view,group,baseline);
  assert(offer.evaluated>0&&offer.evaluated<=2&&offer.accepted);
  for (const key of ['energySaved','readySaved','tailSaved','arrivalSaved']) assert(offer[key]>0,key);
  assert.deepEqual(offer.routes,[{robotId:1,hubId:2,home:{x:540,y:100}}]);
  assert(group[0].battery-allowance(view.airspace,group[0],offer.routes[0].home)>=view.net.reserve);
  assert.equal(snapshot(view),before);
  assert.equal(JSON.stringify(baseline),old);
});

test('already committed outbound forecast is considered; current return is excluded by identity',()=>{
  // A real forecast is uncertain, but a candidate must also improve the
  // same charge projection when that committed outbound job is included.
  const absent=returnFixture(),present=returnFixture({known:[
    {id:17,arrival:0,work:999}, {id:1,arrival:0,work:1000},
  ]});
  absent.group[0].battery=present.group[0].battery=55;
  assert(multiObjectivePlan(absent.view,absent.group,absent.baseline).accepted);
  const offer=multiObjectivePlan(present.view,present.group,present.baseline);
  assert(offer.routes.every(r=>r.hubId===1));
  assert.notDeepEqual(offer.routes,multiObjectivePlan(absent.view,absent.group,absent.baseline).routes);
  assert(present.calls.some(c=>c.proposals.some(p=>p.id===17)));
  assert(!present.calls.some(c=>c.proposals.some(p=>p.id===1 && p.work===1000)));
});

test('active mission retains the baseline and terminal routes ignore occupied/promised homes',()=>{
  const {view,group,baseline}=returnFixture({local:true,groupSize:2,occupied:true});
  // Unknown demand remains, so even a better hub cannot drain the roster.
  view.stats.delivered--;
  const offer=multiObjectivePlan(view,group,baseline);
  assert(!offer.accepted&&!offer.evaluated);
  assert.equal(offer.routes,baseline);
  const terminal=returnFixture({local:true,groupSize:2,occupied:true});
  const routes=multiObjectivePlan(terminal.view,terminal.group,terminal.baseline).routes;
  assert.equal(new Set(routes.map(r=>r.home.x+','+r.home.y)).size,terminal.group.length);
  assert(!routes.some(r=>r.home.x===540&&r.home.y===100||r.home.x===500&&r.home.y===130));
  assert(routes.every(r=>terminal.group[r.robotId-1].battery-allowance(terminal.view.airspace,
    terminal.group[r.robotId-1],r.home)>=terminal.view.net.reserve));
});

test('disabled, initial, isolated, closure, urgent and recovery routes retain exact baseline',()=>{
  for (const inhibit of [
    s=>s.multiObjective=false,s=>s.discovery.wave=2,s=>s.mesh.split=true,s=>s.net.blackout=true,
    s=>s.hubs[2].online=false,s=>{s.emergency=true;s.zones[0].waiting=1;},
    s=>s.net.requests.set(12,{}),s=>s.net.reservations.set(12,{}),
    (s,g)=>g[0].queue.push(1),(s,g)=>g[0].diversionHome={x:540,y:100},
    (s,g)=>g[0].battery=0,
  ]) {
    const {view,group,baseline,calls}=returnFixture();
    inhibit(view,group);
    assert.deepEqual(multiObjectivePlan(view,group,baseline),{routes:baseline,evaluated:0,accepted:false,
      energySaved:0,readySaved:0,tailSaved:0,arrivalSaved:0});
    assert.equal(calls.length,0);
  }
});
