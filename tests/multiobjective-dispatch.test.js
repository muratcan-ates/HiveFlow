'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const dispatch=require('../src/dispatch.js');

function fixture({multi=true,fleet=true,first=50,second=100,firstBattery=100,
  future=[{id:99,arrival:400,work:40}]}={}) {
  const drones=[
    {id:1,x:first,y:100,home:{x:first,y:100},hubId:1,battery:firstBattery,sorties:0},
    {id:2,x:second,y:100,home:{x:second,y:100},hubId:1,battery:100,sorties:0},
  ];
  const projections=[];
  const s={multiObjective:multi,adaptiveFleet:fleet,predictiveCharging:true,time:20,events:[],
    discovery:{wave:3,waveSize:17},mesh:{split:false},net:{blackout:false,reserve:8},
    airspace:{mode:'clear',altitude:null,buildings:[],restricted:[],closed:false},
    operation:{rate:6},drones,hubs:[{id:1,online:true,queue:[],ports:1}],
    zones:[{id:'A',x:first,y:100,waiting:25}],
    tasks:[{id:1,target:'A',slot:{x:150,y:100},owner:null,status:'waiting'}],
    energy:{required:()=>90,goal:()=>100,calendar:()=>[0],outboundForecast:()=>future,
      project(hub,ignore,queue,proposals,stress=0) {
        assert.deepEqual(queue,[]);
        projections.push({stress,rows:structuredClone(proposals)});
        const free=Array(hub.ports).fill(0),done=new Map();
        for (const p of proposals.slice().sort((a,b)=>a.arrival-b.arrival || a.id-b.id)) {
          if (!p.work) { done.set(p.id,p.arrival);continue; }
          const i=free.indexOf(Math.min(...free));
          free[i]=Math.max(free[i],p.arrival)+p.work;
          done.set(p.id,free[i]);
        }
        return {free,done};
      }}};
  Object.defineProperty(s.operation,"target",{get:()=>s.tasks.length,configurable:true});
  dispatch.attach(s.operation,true,fleet,multi);
  const initial=[{robotId:1,taskId:1,bids:1}];
  return {s,initial,projections,future,choose:()=>dispatch.choose(s,drones,s.tasks,
    s.tasks.map(t=>({id:t.id,...t.slot})),initial)};
}

test('masked nominal horizon: save flight energy and charge work without moving known appointments',()=>{
  const {s,initial,projections,future,choose}=fixture();
  const snapshot=structuredClone({drones:s.drones,tasks:s.tasks,hubs:s.hubs,future});
  const winner=choose();
  assert.notEqual(winner,initial);
  assert.deepEqual(winner.map(o=>[o.robotId,o.taskId]),[[2,1]]);
  assert.equal(s.operation.dispatch.fleet.accepted,0);
  const m=s.operation.dispatch.multi;
  assert.equal(m.accepted,1);
  assert.equal(m.evaluated,1);
  assert.equal(m.readySaved,0);
  assert(m.energySaved>0);
  assert(m.robustSaved>=0);
  assert.equal(m.last.strategy,'standby');
  assert(m.last.beforeCharge>m.last.afterCharge);
  assert(m.last.beforeRobust>=m.last.afterRobust);
  assert.deepEqual({drones:s.drones,tasks:s.tasks,hubs:s.hubs,future},snapshot);
  assert(projections.some(p=>!p.stress && p.rows.some(j=>j.id===99 && j.arrival===400 && j.work===40)));
  assert(projections.some(p=>p.stress && p.rows.some(j=>j.id===99 && j.arrival===402 && j.work===42)));
  assert.equal(s.events.length,1);
  assert.equal(s.events[0],m.last);
  assert.equal(m.last.type,'objectiveDispatch');
});

test('stress queue non-regression rejects a cheap nominal-only proposal',()=>{
  const {s,initial,choose}=fixture();
  const project=s.energy.project;
  s.energy.project=(hub,ignore,queue,proposals,stress)=>{
    const p=project(hub,ignore,queue,proposals,stress);
    // Exaggerate the observed candidate arrival sensitivity in stress only.
    if (stress && p.done.has(2)) p.done.set(2,900);
    return p;
  };
  assert.equal(choose(),initial);
  assert.equal(s.operation.dispatch.multi.evaluated,1);
  assert.equal(s.operation.dispatch.multi.accepted,0);
  assert.equal(s.events.length,0);
});

test('v2.3 accepts a same-crew slot exchange with no standby when charging improves',()=>{
  const {s,initial,choose}=fixture({first:50,second:100});
  // Identical nominal outbound geometry for the auction's squared-distance
  // exchange tie; robot 1's home is next to task 2, robot 2's to task 1.
  s.drones[0].x=s.drones[1].x=100;
  s.drones[0].home={x:150,y:100};
  s.drones[1].home={x:50,y:100};
  s.tasks[0].slot={x:50,y:100};
  s.tasks[0].target='B';
  s.tasks.push({id:2,target:'B',slot:{x:150,y:100},owner:null,status:'waiting'});
  initial[0].bids=2;
  initial.push({robotId:2,taskId:2,bids:3});
  const winner=choose();
  assert.notEqual(winner,initial);
  assert.deepEqual(winner,[{robotId:1,taskId:2,bids:3},{robotId:2,taskId:1,bids:2}]);
  const m=s.operation.dispatch.multi;
  assert.equal(m.accepted,1);
  assert.equal(m.last.strategy,'exchange');
  assert(m.energySaved>0);
  assert(m.last.beforeCharge>m.last.afterCharge);
});

test('opt-out and unavailable authorities preserve v2.2 and its guards',()=>{
  const old=fixture({multi:false});
  assert.equal(old.choose(),old.initial);
  assert.equal(old.s.operation.dispatch.multi,undefined);
  for (const disable of [
    s=>{s.discovery.wave=0;},
    s=>{s.mesh.split=true;},
    s=>{s.net.blackout=true;},
    s=>{s.hubs[0].online=false;},
    s=>{delete s.energy.outboundForecast;}
  ]) {
    const {s,initial,projections,choose}=fixture();
    disable(s);
    assert.equal(choose(),initial);
    assert.equal(s.operation.dispatch.multi.evaluated,0);
    assert.equal(projections.length,0);
  }
});

test('fairness and per-hive authority restrict standby decisions',()=>{
  const fresh=fixture();
  fresh.s.drones[1].sorties=1;
  assert.equal(fresh.choose(),fresh.initial);
  assert.equal(fresh.s.operation.dispatch.multi.evaluated,0);
  const regional=fixture();
  regional.s.drones[1].hubId=2;
  regional.s.hubs.push({id:2,online:true,queue:[],ports:1});
  assert.equal(regional.choose(),regional.initial);
  assert.equal(regional.s.operation.dispatch.multi.evaluated,0);
});

test('richer candidates cannot bypass reserve, and prior fleet decisions are retained',()=>{
  const unsafe=fixture({first:30,second:100});
  unsafe.s.net.reserve=96;
  assert.equal(unsafe.choose(),unsafe.initial);
  assert.equal(unsafe.s.operation.dispatch.multi.accepted,0);
  const fleet=fixture({future:[{id:99,arrival:4,work:1}]});
  assert.equal(fleet.choose()[0].robotId,2);
  assert.equal(fleet.s.operation.dispatch.fleet.accepted,1);
  assert.equal(fleet.s.operation.dispatch.multi.evaluated,0);
  assert.deepEqual(fleet.s.events.map(e=>e.type),['fleetDispatch']);
});

test('an otherwise better slot swap cannot delay an individual medical capsule',()=>{
  const {s,initial,choose}=fixture({first:50,second:100});
  s.drones[0].x=s.drones[1].x=100;
  s.drones[0].home={x:150,y:100};
  s.drones[1].home={x:50,y:100};
  s.tasks[0].slot={x:50,y:100};
  s.tasks.push({id:2,target:'A',slot:{x:150,y:100},owner:null,status:'waiting'});
  initial.push({robotId:2,taskId:2,bids:1});
  assert.equal(choose(),initial,'task 1 would take longer with robot 2’s slower drop');
  assert.equal(s.operation.dispatch.multi.evaluated,1);
  assert.equal(s.operation.dispatch.multi.accepted,0);
});

test('unknown or unassigned demand prevents new dispatch choices',()=>{
  for (const inhibit of [
    s=>Object.defineProperty(s.operation,'target',{value:2}),
    s=>{s.tasks.push({id:2,status:'open'});},
    s=>{s.net.pending=1;},
  ]) {
    const {s,initial}=fixture();
    // Only task 1 is in the offered wave.
    inhibit(s);
    const offers=dispatch.choose(s,s.drones,[s.tasks[0]],[{id:1,...s.tasks[0].slot}],initial);
    assert.equal(offers,initial);
    assert.equal(s.operation.dispatch.multi.evaluated,0);
  }
});
