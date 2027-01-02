'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const dispatch=require('../src/dispatch');
const auction=require('../src/auction');

// Realizable standby positions (all robots at claimed home), seven
// available for four tickets. Prior v2.1--v2.3 proposals cannot improve the
// masked horizon; joint matching finds a different lower-work assignment.
function fixture({balance=true,multi=true,future=[{id:99,arrival:400,work:40}]}={}) {
  const drones=[
    [224,143,97],[163,153,98],[178,213,97],[140,220,100],
    [219,232,91],[188,177,97],[101,165,90]
  ].map(([x,y,battery],i)=>({id:i+1,x,y,home:{x,y},hubId:1,battery,sorties:0,queue:[]}));
  const tasks=[[265,145],[177,294],[234,221],[123,199]].map(([x,y],i)=>
    ({id:i+1,target:'B',slot:{x,y},owner:null,status:'waiting'}));
  const projections=[];
  const s={chargeBalance:balance,multiObjective:multi,adaptiveFleet:true,predictiveCharging:true,
    time:20,events:[],discovery:{wave:3,waveSize:17},mesh:{split:false},net:{blackout:false,reserve:8},
    airspace:{mode:'clear',altitude:null,buildings:[],restricted:[],closed:false},
    operation:{rate:6,target:tasks.length},drones,hubs:[{id:1,online:true,queue:[],ports:1}],
    zones:[{id:'B',x:100,y:100,waiting:25}],tasks,energy:{
      required:()=>80,goal:()=>100,calendar:()=>[0],outboundForecast:()=>future,
      project(h,ignore,queue,proposals,stress=0){
        projections.push({stress,rows:structuredClone(proposals)});
        const free=Array(h.ports).fill(0),done=new Map();
        for(const p of proposals.slice().sort((a,b)=>a.arrival-b.arrival || a.id-b.id)){
          if(!p.work){done.set(p.id,p.arrival);continue}
          const i=free.indexOf(Math.min(...free));free[i]=Math.max(free[i],p.arrival)+p.work;done.set(p.id,free[i]);
        }
        return {free,done};
      }
    }};
  dispatch.attach(s.operation,true,true,multi,balance);
  const jobs=tasks.slice(),slots=jobs.map(t=>({id:t.id,...t.slot}));
  const initial=auction.allocate(drones.slice(0,jobs.length),slots);
  const choose=()=>dispatch.choose(s,drones,jobs,slots,initial);
  return {s,initial,choose,future,projections,slots};
}

test('joint terminal assignment reduces modeled charge work per port with all old objectives protected',()=>{
  const {s,initial,choose,future,projections,slots}=fixture();
  const before=structuredClone({drones:s.drones,tasks:s.tasks,hubs:s.hubs,future});
  const winner=choose();
  assert.notEqual(winner,initial);
  assert.deepEqual(winner.map(o=>[o.robotId,o.taskId]),[[1,1],[3,2],[4,4],[6,3]]);
  assert.equal(new Set(winner.map(o=>o.robotId)).size,initial.length);
  assert.deepEqual(winner.map(o=>o.taskId).sort(),initial.map(o=>o.taskId).sort());
  const bids=new Map(auction.allocate(winner.map(o=>s.drones[o.robotId-1]),slots).map(o=>[o.taskId,o.bids]));
  assert(winner.every(o=>o.bids===bids.get(o.taskId)));
  assert.deepEqual(s.events.map(e=>e.type),['balanceDispatch']);
  const m=s.operation.dispatch.balance;
  assert(m.evaluated>=1 && m.evaluated<=2);
  assert.equal(m.accepted,1);assert(m.loadSaved>0&&m.energySaved>0);
  assert.equal(m.readySaved,0,'unrelated committed work masks horizon');
  assert.equal(m.last,s.events[0]);
  assert(m.last.afterLoad<m.last.beforeLoad && m.last.afterReady<=m.last.beforeReady);
  assert(m.last.afterEnergy<=m.last.beforeEnergy&&m.last.afterRobust<=m.last.beforeRobust);
  assert(projections.some(p=>p.stress&&p.rows.some(d=>d.id===99)));
  assert.deepEqual({drones:s.drones,tasks:s.tasks,hubs:s.hubs,future},before);
  assert.equal(s.operation.dispatch.multi.accepted,0);
  const second=fixture();assert.deepEqual(second.choose(),winner);
  assert.deepEqual(second.s.operation.dispatch.balance,m);
});

test('new dispatch flag off keeps v2.3 assignment unchanged',()=>{
  const {s,initial,choose}=fixture({balance:false});
  assert.equal(choose(),initial);
  assert.equal(s.operation.dispatch.balance,undefined);
  assert.equal(s.events.length,0);
});

test('unknown demand, recovery, partition and inactive hives disable the new proposal',()=>{
  for(const disable of [
    s=>s.operation.target++,s=>{s.tasks.push({id:5,status:'open'});s.operation.target++;},
    s=>{s.net.pending=1},s=>{s.net.requests=new Map([[1,{}]])},
    s=>{s.drones[0].queue.push(1)},s=>{s.mesh.split=true},s=>{s.net.blackout=true},
    s=>{s.hubs[0].online=false},s=>{s.discovery.wave=0}
  ]){
    const {s,choose}=fixture();disable(s);choose();
    assert.equal(s.operation.dispatch.balance.evaluated,0);
    assert(!s.events.some(e=>e.type==='balanceDispatch'));
  }
});

test('joint proposals do not replace fresher carriers with more used standbys',()=>{
  const {s,initial,choose}=fixture();
  for(const d of s.drones.slice(4)) d.sorties=3;
  const winner=choose();
  assert(winner.every(o=>s.drones[o.robotId-1].sorties===0));
  assert(winner.length===initial.length);
});

test('lower workload must not regress the delayed charging forecast',()=>{
  const {s,initial,choose}=fixture();
  const old=s.energy.project;
  s.energy.project=(h,ignore,q,proposals,stress=0)=>{
    const p=old(h,ignore,q,proposals,stress);
    if(stress&&p.done.has(6)) p.done.set(6,900);
    return p;
  };
  assert.equal(choose(),initial);
  assert(s.operation.dispatch.balance.evaluated>0);
  assert.equal(s.operation.dispatch.balance.accepted,0);
  assert(!s.events.some(e=>e.type==='balanceDispatch'));
});
