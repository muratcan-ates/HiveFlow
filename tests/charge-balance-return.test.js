'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../src/engine');
const {allowance}=require('../src/radio-energy');
const {balancePlan}=require('../src/hubs');

function fixture({known=[],occupy=false,battery=55}={}) {
  const s=create({drill:'objective'});
  const point=(x,y)=>({x,y});
  const h1={id:1,x:460,y:100,online:true,ports:1,docks:[],queue:[],
    pads:[point(470,100),point(470,114),point(450,100)]};
  const h2={id:2,x:500,y:200,online:true,ports:1,docks:[],queue:[],
    pads:[point(540,100),point(540,114),point(510,100),point(510,114)]};
  const h3={id:3,x:125,y:350,online:true,ports:1,docks:[],queue:[],
    pads:[point(125,350)]};
  const group=[0,1].map(i=>({id:i+1,role:'carrier',state:'done',target:'A',cohort:1,hubId:1,
    x:700,y:100+i*14,z:0,home:h1.pads[i],battery,queue:[],hops:1}));
  const drones=group.slice(),calls=[];
  if(occupy)drones.push({id:3,state:'flight',role:'carrier',hubId:2,
    home:h2.pads[0],diversionHome:h2.pads[1],queue:[]});
  const view={...s,chargeBalance:true,hubs:[h1,h2,h3],drones,discovery:{...s.discovery,wave:3},
    energySafety:true,energy:{...s.energy,
      outboundForecast:h=>h.id===2?known:[],
      project:(hub,moving,order,proposals=[],stress=0)=>{
        assert.equal(new Set(proposals.map(p=>p.id)).size,proposals.length);
        calls.push({hub:hub.id,proposals:structuredClone(proposals),stress});
        return s.energy.project(hub,moving,order,proposals,stress);
      }}};
  view.stats.delivered=view.operation.target;
  const baseline=group.map(d=>({robotId:d.id,hubId:1,home:{...d.home}}));
  return {view,group,baseline,calls};
}
const snapshot=s=>JSON.stringify({hubs:s.hubs,drones:s.drones,tasks:s.tasks,events:s.events,
  seats:[...s.energy.reservations],prediction:s.energy.predictive});

test('terminal return balancing moves only selected carriers to less loaded hives with safe real pads',()=>{
  const {view,group,baseline,calls}=fixture();
  const old=snapshot(view),oldRoutes=JSON.stringify(baseline);
  const offer=balancePlan(view,group,baseline);
  assert(offer.accepted,JSON.stringify(offer));
  assert(offer.evaluated>0&&offer.evaluated<=48);
  assert(offer.routes.some(r=>r.hubId===2));
  assert.equal(offer.routes.length,group.length);
  assert.equal(new Set(offer.routes.map(r=>r.home.x+','+r.home.y)).size,group.length);
  assert(offer.routes.every(r=>group[r.robotId-1].battery-allowance(view.airspace,group[r.robotId-1],r.home)>=view.net.reserve));
  assert(offer.tailSaved>=1/30-1e-8);
  assert(offer.loadAfter<offer.loadBefore);
  assert(offer.energySaved>=0&&offer.readySaved>=0&&offer.arrivalSaved>=0);
  assert(calls.some(x=>x.stress===1)&&calls.some(x=>x.stress===2));
  assert.equal(snapshot(view),old);
  assert.equal(JSON.stringify(baseline),oldRoutes);
  assert.deepEqual(balancePlan(view,group,baseline),offer);
});

test('already committed outbound jobs are priced and current group forecast IDs are excluded',()=>{
  const free=fixture();
  assert(balancePlan(free.view,free.group,free.baseline).accepted);
  const busy=fixture({known:[{id:17,arrival:0,work:200},{id:1,arrival:0,work:1234}]});
  assert(!balancePlan(busy.view,busy.group,busy.baseline).accepted);
  assert(busy.calls.some(x=>x.proposals.some(p=>p.id===17&&p.work===200)));
  assert(!busy.calls.some(x=>x.proposals.some(p=>p.id===1&&p.work===1234)));
});

test('occupied and promised pads remain unavailable',()=>{
  const {view,group,baseline}=fixture({occupy:true});
  const offer=balancePlan(view,group,baseline);
  assert(offer.routes.every(r=>!(r.home.x===540&&(r.home.y===100||r.home.y===114))));
  assert(offer.routes.every(r=>group[r.robotId-1].battery-allowance(view.airspace,group[r.robotId-1],r.home)>=view.net.reserve));
});

test('new demand, isolation, pending recovery, closure, unsafe reserve and duplicate identities retain baseline',()=>{
  for(const inhibit of [
    s=>s.chargeBalance=false,s=>s.stats.delivered--,s=>s.mesh.split=true,s=>s.net.blackout=true,
    s=>s.hubs[2].online=false,s=>s.net={...s.net,pending:1},s=>s.net.requests.set(12,{}),
    (s,g)=>g[0].queue.push(1),(s,g)=>g[0].diversionHome={x:540,y:100},
    (s,g)=>g[0].battery=0,(s,g)=>g[1].id=g[0].id,
  ]) {
    const {view,group,baseline,calls}=fixture();
    inhibit(view,group);
    const offer=balancePlan(view,group,baseline);
    assert.equal(offer.routes,baseline);
    assert.equal(offer.evaluated,0);
    assert(!offer.accepted);
    assert.equal(calls.length,0);
  }
});

test('an adverse stress forecast vetoes an otherwise beneficial move',()=>{
  const {view,group,baseline}=fixture();
  const project=view.energy.project;
  view.energy.project=(hub,moving,order,proposals,stress=0)=>{
    const q=project(hub,moving,order,proposals,stress);
    if(stress===2&&hub.id===2&&proposals.length) {
      for(const p of proposals)q.done.set(p.id,1000);
    }
    return q;
  };
  const offer=balancePlan(view,group,baseline);
  assert(offer.evaluated>0);
  assert(!offer.accepted);
  assert.equal(offer.routes,baseline);
});
