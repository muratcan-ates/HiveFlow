'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const dispatch=require('../src/dispatch.js');

function fixture({predictive=true,first=50,second=100,firstBattery=100}={}) {
  const drones=[
    {id:1,x:first,y:100,home:{x:first,y:100},hubId:1,battery:firstBattery,sorties:0},
    {id:2,x:second,y:100,home:{x:second,y:100},hubId:1,battery:100,sorties:0},
  ];
  const calendar=[0];
  const s={predictiveCharging:predictive,discovery:{wave:3,waveSize:17},
    mesh:{split:false},net:{blackout:false,reserve:8},time:20,events:[],
    airspace:{mode:'clear',altitude:null,buildings:[],restricted:[],closed:false},
    operation:{rate:6},drones,hubs:[{id:1,online:true}],
    zones:[{id:'A',x:first,y:100,waiting:0}],
    tasks:[{id:1,target:'A',slot:{x:150,y:100},owner:null}],
    energy:{required:()=>90,goal:()=>100,calendar:()=>calendar}};
  dispatch.attach(s.operation,predictive);
  const initial=[{robotId:1,taskId:1,bids:1}];
  return {s,initial,calendar,choose:()=>dispatch.choose(s,drones,s.tasks,
    [{id:1,...s.tasks[0].slot}],initial)};
}

test('predictive dispatch forecasts a shorter ready tail for the same acknowledged ticket',()=>{
  const {s,calendar,choose}=fixture();
  const snapshot=structuredClone({drones:s.drones,tasks:s.tasks,calendar});
  const winner=choose();
  assert.equal(winner[0].robotId,2);
  assert.equal(winner[0].taskId,1);
  const m=s.operation.dispatch.predictive;
  assert.equal(m.evaluated,1);
  assert.equal(m.accepted,1);
  assert(m.readySaved>0.25);
  assert(m.energySaved>0);
  assert.equal(m.last,s.events.at(-1));
  assert.equal(m.last.type,'predictiveDispatch');
  assert.equal(m.last.amount,1);
  assert(m.last.afterReady<m.last.beforeReady);
  assert.deepEqual({drones:s.drones,tasks:s.tasks,calendar},snapshot);
});

test('predictive dispatch cannot trade higher aggregate energy for a shorter ready tail',()=>{
  const {s,initial,choose}=fixture({first:110,second:50,firstBattery:40});
  assert.equal(choose(),initial);
  const m=s.operation.dispatch.predictive;
  assert.equal(m.evaluated,1);
  assert.equal(m.accepted,0);
  assert.equal(m.readySaved,0);
  assert.equal(m.last,null);
  assert.equal(s.events.length,0);
});

test('predictive dispatch preserves the original crew during initial, split, blackout and large-backlog stages',()=>{
  for (const disable of [
    s=>{s.discovery.wave=0;},
    s=>{s.mesh.split=true;},
    s=>{s.net.blackout=true;},
    s=>{s.zones[0].waiting=s.discovery.waveSize;},
  ]) {
    const {s,initial,choose}=fixture();
    disable(s);
    assert.equal(choose(),initial);
    assert.equal(s.operation.dispatch.predictive.evaluated,0);
    assert.equal(s.events.length,0);
  }
  const {s,initial,choose}=fixture({predictive:false});
  assert.equal(choose(),initial);
  assert.equal(s.operation.dispatch.predictive,undefined);
});

test('a new carrier is not replaced by an extra sortie from a used carrier',()=>{
  const {s,initial,choose}=fixture();
  s.drones[1].sorties=1;
  assert.equal(choose(),initial);
  assert.equal(s.operation.dispatch.predictive.evaluated,0);
});
