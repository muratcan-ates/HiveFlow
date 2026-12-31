'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {create,RADIUS} = require('../src/engine.js');
const dispatch = require('../src/dispatch.js');

const service = {scenario:'continuous',count:36,target:100,environment:'wind',altitude:'layers',
  hiveMode:'smart',ports:12,policy:'fairDance',autoFail:false,dispatch:'adaptive'};

test('adaptive dispatch is opt-in and requires a continuous, multi-hive, layered service',()=>{
  assert.equal(create({...service,dispatch:undefined}).operation.dispatch,undefined);
  for (const invalid of [{dispatch:true},{dispatch:'unknown'},{hiveMode:'single'},
    {altitude:'low'},{scenario:'discovery'}]) {
    assert.throws(()=>create({...service,...invalid}),RangeError);
  }
  assert.equal(create({...service,altitude:'adaptive',hiveMode:'nearest'}).operation.dispatch.unique,0);
});

test('wave balancing uses acknowledged backlog, honors availability and never exceeds the cap',()=>{
  const s = {discovery:{wave:0,waveSize:96},zones:[{waiting:260},{waiting:145}]};
  assert.equal(dispatch.size(s,400),96);
  s.discovery.wave++;
  assert.equal(dispatch.size(s,400),81);
  assert.equal(dispatch.size(s,20),20);
  for (let jobs=1;jobs<=1200;jobs++) {
    s.zones = [{waiting:jobs}];
    const count = dispatch.size(s,497);
    assert(count>=1 && count<=96 && count<=jobs);
    assert.equal(Math.ceil(jobs/count),Math.ceil(jobs/96));
  }
});

test('the standby proposal is accepted only for shorter routes to the actual pads',()=>{
  const s = {discovery:{wave:1},mesh:{split:false},time:17,events:[],operation:{},
    drones:[{id:1,x:40,y:0,hubId:1,sorties:0},{id:2,x:90,y:0,hubId:2,sorties:0}],
    zones:[{id:'A',x:100,y:0}],hubs:[{id:1},{id:2}],
    tasks:[{id:1,target:'A',slot:{x:40,y:0},owner:null}]};
  dispatch.attach(s.operation);
  const initial = [{robotId:1,taskId:1,bids:1}];
  const choose = ()=>dispatch.choose(s,s.drones,s.tasks,[{id:1,...s.tasks[0].slot}],initial);
  assert.equal(choose(),initial);
  s.tasks[0].slot.x = 65;
  assert.equal(choose(),initial);
  s.tasks[0].slot.x = 95;
  s.mesh.split = true;
  assert.equal(choose(),initial);
  s.mesh.split = false;
  s.drones[1].sorties = 1;
  assert.equal(choose(),initial);
  assert.equal(s.operation.dispatch.shared,0);
  s.drones[1].sorties = 0;
  assert.equal(choose()[0].robotId,2);
  assert.equal(s.operation.dispatch.shared,1);
  const share = s.operation.dispatch.lastShare;
  assert.equal(share.from,1);
  assert.equal(share.robotId,2);
  assert.equal(s.tasks[0].owner,null);
});

test('pad preference is a view, leaving physical positions and isolated hives unchanged',()=>{
  const s = create(service);
  const snapshot = s.hubs.map(h=>h.pads.slice());
  const origin = {x:700,y:340};
  const view = dispatch.returnView(s,[origin]);
  for (const [i,h] of view.hubs.entries()) {
    const dist = p=>Math.hypot(p.x-origin.x,p.y-origin.y);
    assert(h.pads.every((p,j)=>j===0 || dist(p)>=dist(h.pads[j-1])));
    assert.deepEqual(new Set(h.pads),new Set(snapshot[i]));
    assert.deepEqual(s.hubs[i].pads,snapshot[i]);
  }
  assert(s.setPartition(true));
  assert.equal(dispatch.returnView(s,[origin]),s);
});

test('an isolated wave stays local and never makes a cross-hive offer',()=>{
  const s = create(service);
  s.step(13);
  assert(s.setPartition(true));
  s.step(15);
  const dispatch = s.operation.dispatch;
  assert.equal(dispatch.reason,'local');
  assert.equal(dispatch.shared,0);
  const wave = s.tasks.filter(t=>t.wave===1);
  assert(wave.length>0);
  assert.equal(new Set(wave.map(t=>t.hubId)).size,1);
  assert(wave.every(t=>s.mesh.owns(t.hubId,t.id)));
});

test('the physical operation accounts for proposals, charging and deliveries separately',()=>{
  const s = create(service);
  s.step(1000);
  assert(s.finished && !s.stranded);
  const m = s.operation.dispatch;
  const events = type=>s.events.filter(e=>e.type===type);
  const shares = events('dispatchShare');
  assert(shares.length>0 && m.adjusted>0);
  assert.equal(m.shared,shares.length);
  assert.equal(m.lastShare,shares.at(-1));
  assert.equal(m.unique,new Set(events('sortie').map(e=>e.robotId)).size);
  assert.equal(m.waves,events('loading').length);
  assert.equal(m.peak,Math.max(...events('loading').map(e=>e.amount)));
  assert(m.peak<=s.discovery.waveSize);
  for (const e of shares) {
    assert.notEqual(e.from,e.robotId);
    assert.notEqual(e.previousHubId,e.hubId);
    assert.equal(e.robotId,s.tasks[e.taskId-1].originalOwner);
    assert.equal(events('sortie').find(x=>x.taskId===e.taskId).hubId,e.hubId);
  }
  assert.equal(s.stats.handovers+s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  assert.equal(new Set(events('delivered').map(e=>e.taskId)).size,100);
  assert.equal(s.stats.delivered,100);
  assert.equal(s.operation.returns,100);
  assert(s.drones.filter(d=>d.role==='carrier' && d.sorties).every(d=>d.battery===100));
});
