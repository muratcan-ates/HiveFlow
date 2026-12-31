'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {create,DT,RADIUS} = require('../src/engine.js');
const peers = require('../src/peers.js');
const {domain} = require('../src/mesh.js');

const standard={scenario:'continuous',environment:'wind',altitude:'layers',coordination:'local',
  count:36,target:100,ports:12,hiveMode:'smart',policy:'fairDance',mode:'density',
  power:'mixed',autoSurge:true,autoOutage:true,autoFail:false};
const snapshot = s => JSON.stringify([s.peers,s.airspace.closed,s.hubs,s.operation,s.tasks,s.drones,s.stats]);
const flight = d => [d.x,d.y,d.z,d.battery,d.state,d.taskId,d.itinerary?.level,
  d.itinerary?.depart,d.itinerary?.arrival,d.path];
const positions = s => s.drones.map(flight);
const rounds = s => s.events.filter(e=>e.type==='peerRound');

function finish(s) {
  s.step(6000);
  assert.ok(s.finished && !s.stranded,s.endReason || 'unfinished');
  assert.equal(s.stats.failed,s.events.filter(e=>e.type==='failed').length);
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert.ok(s.stats.minDistance>2*RADIUS);
  assert.ok(s.drones.every(d=>d.battery>=s.net.reserve));
  assert.equal(s.stats.delivered,s.operation.target);
  const deliveries=s.events.filter(e=>e.type==='delivered');
  assert.equal(deliveries.length,s.operation.target);
  assert.equal(new Set(deliveries.map(e=>e.taskId)).size,s.operation.target);
  assert.equal(s.net.pending+s.net.reservations.size+(s.mesh?.pending ?? 0),0);
  const p=s.peers;
  if (!p) return;
  assert.deepEqual(p.links,[]);
  assert.equal(p.plans,p.coordinated+p.solo+p.fallbacks);
  assert.equal(p.plans,s.airspace.levelCounts.reduce((a,b)=>a+b,0));
  assert.ok(p.switches<=p.aligned && p.aligned<=p.coordinated);
  assert.equal(p.switches,s.events.filter(e=>e.type==='peerChoice').length);
  assert.equal(p.fallbacks,s.events.filter(e=>e.type==='peerFallback').length);
  assert.equal(p.rounds,rounds(s).length);
  for (const key of ['coordinated','solo','fallbacks','switches','aligned','messages','localChecks','remoteChecks']) {
    assert.equal(p[key],rounds(s).reduce((n,e)=>n+e[key],0));
  }
}

test('the one-hop channel is opt-in, requires a multi-layer environment and validates range',()=>{
  for (const patch of [{altitude:'off'},{altitude:'low'},{environment:'off'},{coordination:'unknown'},
    ...[0,-1,61,NaN,Infinity,'120',null].map(peerRange=>({peerRange}))]) {
    assert.throws(()=>create({...standard,...patch}),RangeError);
  }
  const old = create({drill:'altitude'});
  assert.equal(old.peers,undefined);
  assert.equal(old.setPeerRadio,undefined);
  assert.ok(old.drones.every(d=>!d.itinerary?.peer));
  const fixed=create({drill:'neighbors',peerRange:60,coordination:'central',count:4});
  assert.equal(fixed.peers.range,120);
  assert.equal(fixed.drones.length,36);
  assert.equal(fixed.airspace.altitude,'layers');
});

test('direct radio includes the 3D boundary, never relays via a neighbor and obeys split domains',()=>{
  const drone=(id,x,z,hubId=1)=>({id,x,y:100,z,state:'flight',leg:'deliver',target:'A',hubId});
  const a=drone(1,0,0),b=drone(2,48,36),c=drone(3,96,0,2);
  const s={time:0,net:{blackout:false},mesh:{split:false},drones:[a,b,c],events:[]};
  peers.attach(s,60);
  const edges=()=>s.peers.links.map(l=>[l.from,l.to,l.distance]);
  assert.deepEqual(edges(),[[1,2,60],[2,3,60]]);
  const plan={level:16,segments:[]};
  const {inbox,hidden}=peers.exchange(s,a,[{d:b,plan},{d:c,plan}]);
  assert.deepEqual(inbox.map(m=>m.id),[2]);
  assert.equal(hidden[0].d.id,3);
  assert.ok(!('d' in inbox[0]) && !('battery' in inbox[0]));
  b.z+=0.01;
  assert.deepEqual(edges(),[]);
  b.z=36;
  s.mesh.split=true;
  assert.deepEqual(edges(),[[1,2,60]]);
  b.muted=true;assert.deepEqual(edges(),[]);
  b.muted=false;s.net.blackout=true;assert.deepEqual(edges(),[]);
  s.net.blackout=false;b.state='failed';assert.deepEqual(edges(),[]);
});

test('only peers heading for the same destination vote and the one-second cost limit is inclusive',()=>{
  const d={state:'flight',leg:'deliver',target:'B'};
  const message=(id,destination,level)=>({id,destination,level,segments:[]});
  const inbox=[message(1,'zone-A',48),message(2,'zone-B',32),message(3,'zone-B',16),
    message(4,'zone-A',48),message(5,'home-1',48)];
  function decide(cost,actor=d) {
    return peers.propose(actor,inbox,level=>level && cost===null ? 'traffic' :
      {plan:{level:level || 48,cost:level ? cost : 10}},p=>p.cost);
  }
  const result=decide(11);
  assert.equal(result.peer.preferred,16);
  assert.ok(result.peer.aligned && result.peer.switched);
  assert.equal(result.plan.level,16);
  assert.equal(decide(11.001).plan.level,48);
  assert.equal(decide(null).peer.aligned,false);
  assert.equal(decide(11,{...d,leg:'pickup'}).peer.preferred,null);
  assert.equal(decide(11,{state:'returning',hubId:1}).peer.preferred,48);
  assert.equal(decide(11,{state:'returning',hubId:2}).peer.preferred,null);
});

test('a moving group remembers its inbox even after individual peers go silent',()=>{
  const s=create({drill:'neighbors'});
  s.step(23);
  const d=s.drones.find(d=>d.itinerary?.peer.switched);
  assert.ok(d);
  const plan=d.itinerary;
  const direct=s.peers.links.find(l=>l.from===d.id || l.to===d.id);
  assert.ok(direct);
  assert.equal(plan.peer.preferred,plan.level);
  assert.notEqual(plan.peer.initial,plan.level);
  const seen=plan.peer.ids.slice(), count=s.peers.messages;
  assert.ok(s.mute(d.id,true));
  assert.ok(!s.peers.links.some(l=>l.from===d.id || l.to===d.id));
  assert.ok(s.setPeerRadio(false));
  assert.deepEqual(s.peers.links,[]);
  assert.equal(d.itinerary,plan);
  assert.deepEqual(d.itinerary.peer.ids,seen);
  assert.equal(s.peers.messages,count);
  assert.ok(s.setPeerRadio(true));
  assert.ok(s.mute(d.id,false));
  assert.ok(s.peers.links.length>0);
  finish(s);
});

test('a planner can only hear previous reservations within direct range',()=>{
  const s=create(standard);
  s.step(17+2*DT);
  const crew=s.drones.filter(d=>d.state==='flight');
  assert.equal(crew.length,17);
  const links=s.peers.links;
  for (const d of crew) {
    const heard=crew.filter(x=>x.id<d.id && links.some(l=>l.from===x.id && l.to===d.id)).map(x=>x.id);
    assert.deepEqual(d.itinerary.peer.ids,heard);
    assert.equal(d.itinerary.peer.mode,heard.length ? 'local' : 'solo');
  }
  assert.ok(crew.some(d=>d.itinerary.peer.switched));
});

test('a blacked-out station network and a paused peer channel are independent',()=>{
  const s=create(standard);
  for(const invalid of [1,'yes',true,null])assert.equal(s.setPeerRadio(invalid),false);
  s.step(7);
  assert.ok(s.net.blackout && s.peers.enabled);
  const n=s.peers.messages;
  assert.deepEqual(s.peers.links,[]);
  s.setRestriction(true);
  s.step(4);
  assert.equal(s.peers.messages,n);
  assert.ok(!s.net.blackout);
  assert.ok(s.setPeerRadio(false));
  assert.equal(s.setPeerRadio(false),false);
  assert.equal(s.net.blackout,false);
  s.step(8);
  assert.equal(s.peers.messages,n);
  assert.ok(s.drones.some(d=>d.state==='flight'));
  assert.deepEqual(s.peers.links,[]);
  assert.ok(s.setPeerRadio(true));
  assert.ok(s.peers.links.length>0);
  finish(s);
  assert.equal(s.setPeerRadio(false),false);
});

test('silent launch retains conflict-free local proposals and retries only hidden conflicts centrally',()=>{
  const s=create({drill:'silence'}), reference=create({drill:'altitude'});
  for (const t of [16,17.1,18,19]) {
    s.step(t-s.time); reference.step(t-reference.time);
    assert.deepEqual(positions(s),positions(reference));
    assert.equal(s.peers.enabled,t===19);
    assert.equal(s.peers.messages,0);
    if (t<19) assert.deepEqual(s.peers.links,[]);
  }
  const launch=rounds(s).find(e=>e.time>16 && e.time<18);
  assert.deepEqual([launch.amount,launch.solo,launch.fallbacks,launch.localChecks],[17,12,5,0]);
  assert.equal(s.peers.fallbacks,6);
  assert.ok(s.peers.links.length>0);
  assert.ok(s.events.filter(e=>e.type==='peerFallback').every(e=>e.from && e.from!==e.robotId));
  finish(s);
  assert.ok(s.peers.messages>0);
  assert.deepEqual(s.events.filter(e=>['peerPaused','peerResumed'].includes(e.type)).map(e=>e.time),[16,19]);
});

test('rejected R1 changes do not leak speculative votes, reservations or counters',()=>{
  const s=create({...standard,target:24,power:'full',autoOutage:false,autoSurge:false});
  s.step(18);
  const before=snapshot(s), events=s.events.length;
  assert.equal(s.setRestriction(true),false);
  assert.equal(s.airspace.lastError,'traffic');
  assert.equal(snapshot(s),before);
  assert.deepEqual(s.events.slice(events).map(e=>e.type),['zoneRejected']);
  finish(s);
});

test('peer decisions are deterministic across batching and frame-sized steps',()=>{
  const a=create({drill:'neighbors'}),b=create({drill:'neighbors'});
  let max=0;
  for(let n=0;n<12000 && !a.finished;n++) {
    a.step();
    if (n%30===0) max=Math.max(max,a.peers.links.length);
  }
  assert.ok(a.finished && max>0);
  finish(a);finish(b);
  assert.equal(snapshot(a),snapshot(b));
  assert.deepEqual(a.events,b.events);
  assert.deepEqual(a.events.filter(e=>e.type==='zoneClosed'||e.type==='zoneOpened').map(e=>e.time),[18,45]);
  assert.ok(a.peers.localChecks>0 && a.peers.remoteChecks>0);
});

test('adaptive peers respect domain boundaries through a failure and reconciliation',()=>{
  const s=create({...standard,altitude:'adaptive',peerRange:240,autoFail:true});
  s.step(12);
  assert.ok(s.setPartition(true));
  s.step(6);
  s.setRestriction(true);
  for(let i=0;i<27;i++) {
    s.step(1);
    for (const {from,to} of s.peers.links) {
      assert.equal(domain(s.drones[from-1]),domain(s.drones[to-1]));
    }
  }
  if(s.airspace.closed) assert.ok(s.setRestriction(false));
  s.addNeed('C',3);
  s.step(105);
  assert.ok(s.setPartition(false));
  finish(s);
  assert.equal(s.stats.delivered,103);
  assert.equal(s.stats.recovered,1);
  assert.ok(s.mesh.replicas.every(r=>r.delivered===103));
});

test('after multiple failures, a short-range fleet still delivers each job exactly once',()=>{
  const s=create({...standard,count:100,peerRange:60,autoFail:true});
  s.step(18);
  assert.ok(s.setRestriction(true));
  s.step(5);
  const d=s.drones.find(d=>d.state==='flight' && !d.staged && d.z>0);
  assert.ok(s.fail(d.id));
  assert.ok(!s.peers.links.some(e=>e.from===d.id || e.to===d.id));
  s.step(22);
  assert.ok(s.setRestriction(false));
  finish(s);
  assert.equal(s.stats.failed,2);
  assert.equal(s.stats.recovered,2);
  assert.ok(s.peers.fallbacks>0);
});
