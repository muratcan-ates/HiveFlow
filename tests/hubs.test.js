'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, duration, plan } = require('../src/hubs.js');
const { sweptDistance2 } = require('../src/engine.js');

// A square pad grid in known order makes ties and occupancy explicit.
function grid({x,y},n,pitch) {
  return Array.from({length:n},(_,i) => ({ x:x+(i%10-4)*pitch, y:y+(Math.floor(i/10)-4)*pitch }));
}

const robot = (id,x,y,battery=75) => ({ id, x, y, battery, hubId:1, state:'returning' });
const state = (drones,ports=3) => ({ drones, hubs:create(ports,grid),
  net:{ reserve:8 }, operation:{ rate:6 }, hiveMode:'smart' });

test('three independent charging calendars share exactly the requested capacity', () => {
  for (const n of [2,25,3.5,NaN]) assert.throws(()=>create(n,grid),RangeError);
  for (let n=3; n<=24; n++) {
    const hubs = create(n,grid);
    assert.deepEqual(hubs.map(h => [h.id,h.x,h.y]),[[1,125,300],[2,450,145],[3,450,455]]);
    assert.equal(hubs.reduce((sum,h)=>sum+h.ports,0),n);
    assert.equal(hubs.length,3);
    assert(hubs.every(h=>h.online && h.ports>=1 && h.pads.length===100));
    assert.equal(new Set(hubs.map(h=>h.queue)).size,3);
    assert.equal(new Set(hubs.map(h=>h.docks)).size,3);
  }
  assert.deepEqual(create(8,grid).map(h=>h.ports),[3,3,2]);
  assert.equal(duration(0),1);
  assert.equal(duration(64),2);
  assert.equal(duration(65),61/30);
});

test('a busy charging station can lose to a farther one, without changing actual state', () => {
  const d = robot(4,450,150);
  const s = state([d]);
  for (const id of [5,6,7]) {
    const home = s.hubs[1].pads[id];
    s.drones.push({id,home,...home,hubId:2,battery:25,state:id===5?'charging':'waiting'});
  }
  s.hubs[1].docks.push(5);
  s.hubs[1].queue.push(6,7);
  const original = structuredClone(s);
  const smart = plan(s,[d]);
  assert.notEqual(smart[0].hubId,2);
  assert.equal(plan({...s,hiveMode:'nearest'},[d])[0].hubId,2);
  assert.deepEqual(s,original);
  smart[0].home.x = 999;
  assert.deepEqual(s,original);
  s.hubs[1].online=false;
  assert.notEqual(plan({...s,hiveMode:'nearest'},[d])[0].hubId,2);
});

test('tentative reservations spread a cohort across ports before any robot lands', () => {
  const group = Array.from({length:16},(_,i)=>robot(i+4,700+20*(i%4),120+20*Math.floor(i/4),60));
  const s = state(group);
  const smart = plan(s,group);
  assert.deepEqual(plan(s,group.slice().reverse()),smart);
  assert.equal(new Set(smart.map(r=>r.hubId)).size,3);
  assert.equal(new Set(smart.map(r=>JSON.stringify(r.home))).size,group.length);
  const nearby = plan({...s,hiveMode:'nearest'},group);
  assert(nearby.every(r=>r.hubId===2));
  const moves = smart.map(({home},i)=>({ x:home.x-group[i].x, y:home.y-group[i].y }));
  for (let i=0;i<group.length;i++) {
    for (let j=0;j<i;j++) {
      const min2 = sweptDistance2(group[i],group[j],moves[i],moves[j]);
      assert(min2 >= 12.1**2);
    }
  }
});

test('a living carrier keeps its pad, a failed one releases it, and original scouts reserve none', () => {
  const d = robot(4,700,120);
  const s = state([d]);
  s.hubs[0].online = s.hubs[2].online = false;
  const pads = s.hubs[1].pads;
  s.drones.push({id:5,hubId:2,home:{...pads[0]},state:'charging'},
    {id:6,hubId:2,home:{...pads[1]},state:'loading'},
    {id:7,hubId:2,home:{...pads[2]},state:'returning'},
    {id:8,hubId:2,home:{...pads[3]},state:'failed'},
    {id:1,hubId:null,home:{...pads[3]},state:'watch'});
  assert.deepEqual(plan(s,[d])[0].home,pads[3]);
  assert.throws(()=>plan(s,[d,d]),RangeError);
  s.hubs[1].online = false;
  assert.equal(plan(s,[d]),null);
  assert.deepEqual(plan(s,[]),[]);
});

test('pad eligibility includes reserve, even if the center is unreachable', () => {
  const d = robot(4,760,145,18);
  const s = state([d]);
  s.hubs[1].pads=[{x:450,y:145},{x:520,y:145}];
  const [r] = plan(s,[d]);
  assert.equal(r.hubId,2);
  assert.equal(r.home.x,520);
  assert.equal(d.battery-Math.hypot(d.x-r.home.x,d.y-r.home.y)/24,8);
  d.battery-=.01;
  assert.equal(plan(s,[d]),null);
});

test('repair can displace a previously chosen pad to keep all robots above reserve', () => {
  const left=robot(4,450,145,9), right=robot(5,490,145,10);
  const s=state([left,right]);
  // Both can reach x=450. Only robot 4 can reach x=431.
  s.hubs[1].pads=[{x:450,y:145},{x:431,y:145}];
  const routes=plan(s,[left,right]);
  assert.deepEqual(routes.map(r=>r.home.x),[431,450]);
  right.battery=9;
  assert.equal(plan(s,[left,right]),null);
});

test('smart returns keep a shared short leg when a detour delays the full cohort', () => {
  const pair = [robot(4,500,120,40),robot(5,520,120,40)];
  const s = state(pair);
  // One port at K2. Individually the second carrier could finish sooner
  // at K3, but the shared arrival time would delay the first one as well.
  assert.deepEqual(plan(s,pair).map(r=>r.hubId),[2,2]);
  pair[0].battery = 25;
  assert.deepEqual(plan(s,pair).map(r=>r.hubId).sort(),[2,3]);
});
