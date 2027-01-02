'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const dispatch=require('../src/dispatch.js');

function fixture({fleet=true,first=50,second=100,firstBattery=100,future=[{id:99,arrival:4,work:1}]}={}) {
  const drones=[
    {id:1,x:first,y:100,home:{x:first,y:100},hubId:1,battery:firstBattery,sorties:0},
    {id:2,x:second,y:100,home:{x:second,y:100},hubId:1,battery:100,sorties:0},
  ];
  const projections=[];
  const s={adaptiveFleet:fleet,predictiveCharging:true,time:20,events:[],
    discovery:{wave:3,waveSize:17},mesh:{split:false},net:{blackout:false,reserve:8},
    airspace:{mode:'clear',altitude:null,buildings:[],restricted:[],closed:false},
    operation:{rate:6},drones,hubs:[{id:1,online:true,queue:[],ports:1}],
    zones:[{id:'A',x:first,y:100,waiting:25}],
    tasks:[{id:1,target:'A',slot:{x:150,y:100},owner:null,status:'waiting'}],
    energy:{required:()=>90,goal:()=>100,calendar:()=>[0],outboundForecast:()=>future,
      project(hub,ignore,queue,proposals) {
        assert.deepEqual(queue,[]);
        projections.push(structuredClone(proposals));
        const free=Array(hub.ports).fill(0),done=new Map();
        for (const p of proposals.slice().sort((a,b)=>a.arrival-b.arrival || a.id-b.id)) {
          if (!p.work) { done.set(p.id,p.arrival);continue; }
          const i=free.indexOf(Math.min(...free));
          free[i]=Math.max(free[i],p.arrival)+p.work;
          done.set(p.id,free[i]);
        }
        return {free,done};
      }}};
  dispatch.attach(s.operation,true,fleet);
  const initial=[{robotId:1,taskId:1,bids:1}];
  return {s,initial,projections,future,choose:()=>dispatch.choose(s,drones,s.tasks,
    [{id:1,...s.tasks[0].slot}],initial)};
}

test('fleet planning uses future committed charging work with backlog beyond the last wave',()=>{
  const {s,initial,projections,future,choose}=fixture();
  const snapshot=structuredClone({drones:s.drones,tasks:s.tasks,hubs:s.hubs,future});
  const winner=choose();
  assert.notEqual(winner,initial);
  assert.deepEqual(winner.map(o=>[o.robotId,o.taskId]),[[2,1]]);
  assert.equal(s.operation.dispatch.predictive.evaluated,0,'v2.1 cannot reconsider this wave');
  assert.equal(s.operation.dispatch.fleet.evaluated,1);
  assert.equal(s.operation.dispatch.fleet.accepted,1);
  assert(s.operation.dispatch.fleet.readySaved>=.25);
  assert(s.operation.dispatch.fleet.energySaved>0);
  assert.deepEqual({drones:s.drones,tasks:s.tasks,hubs:s.hubs,future},snapshot);
  assert(projections.length>=2);
  assert(projections.every(rows=>rows.some(p=>p.id===99 && p.arrival===4 && p.work===1)));
  assert.equal(s.events.length,1);
  assert.equal(s.operation.dispatch.fleet.last,s.events[0]);
  assert.equal(s.events[0].type,'fleetDispatch');
  assert.equal(s.events[0].hubId,1);
  assert.equal(s.events[0].wave,4);
});

test('existing future charge horizon is not ignored just to approve a faster crew',()=>{
  const {s,initial,choose}=fixture({future:[{id:99,arrival:400,work:40}]});
  assert.equal(choose(),initial);
  assert.equal(s.operation.dispatch.fleet.evaluated,1);
  assert.equal(s.operation.dispatch.fleet.accepted,0);
  assert.equal(s.events.length,0);
});

test('preflight and return of the same carrier are distinct projected sessions',()=>{
  const {s,initial,projections,choose}=fixture({first:50,second:250,firstBattery:65});
  const winner=choose();
  assert.notEqual(winner,initial);
  assert.equal(winner[0].robotId,2);
  const prior=projections.find(rows=>rows.filter(p=>p.id===1).length===2);
  assert(prior,'baseline should contain real preflight and post-flight charge projections');
  const visits=prior.filter(p=>p.id===1);
  assert.equal(visits[0].arrival,0);
  assert(visits[0].work>0);
  assert(visits[1].arrival>visits[0].work+2);
  assert(visits[1].work>=0);
  assert.equal(s.operation.dispatch.fleet.accepted,1);
  assert(Math.abs(s.operation.dispatch.fleet.energySaved)<1e-8,'same length flight should use same energy');
});

test('fleet planning does not trade extra flight energy for faster charging',()=>{
  const {s,initial,choose}=fixture({first:110,second:50,firstBattery:40});
  assert.equal(choose(),initial);
  assert.equal(s.operation.dispatch.fleet.evaluated,1);
  assert.equal(s.operation.dispatch.fleet.accepted,0);
  assert.equal(s.events.length,0);
});

test('rollout retains unchanged behavior during blackout, split, initial round or offline hub',()=>{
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
    assert.equal(s.operation.dispatch.fleet.evaluated,0);
    assert.equal(s.events.length,0);
    assert.equal(projections.length,0);
  }
  const {s,initial,choose}=fixture({fleet:false});
  assert.equal(choose(),initial);
  assert.equal(s.operation.dispatch.fleet,undefined);
});

test('fleet proposal keeps fresh carriers and hive quotas unchanged',()=>{
  const fresh=fixture();
  fresh.s.drones[1].sorties=1;
  assert.equal(fresh.choose(),fresh.initial);
  assert.equal(fresh.s.operation.dispatch.fleet.evaluated,0);
  const regional=fixture();
  regional.s.drones[1].hubId=2;
  regional.s.hubs.push({id:2,online:true,queue:[],ports:1});
  assert.equal(regional.choose(),regional.initial);
  assert.equal(regional.s.operation.dispatch.fleet.evaluated,0);
});

test('accepted v2.1 tail decision is preserved without double acceptance telemetry',()=>{
  const {s,choose,projections}=fixture();
  s.zones[0].waiting=0;
  assert.equal(choose()[0].robotId,2);
  assert.equal(s.operation.dispatch.predictive.accepted,1);
  assert.equal(s.operation.dispatch.fleet.accepted,0);
  assert.equal(s.operation.dispatch.fleet.evaluated,0);
  assert.equal(projections.length,0);
  assert.deepEqual(s.events.map(e=>e.type),['predictiveDispatch']);
});
