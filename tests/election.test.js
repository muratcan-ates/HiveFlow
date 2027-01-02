'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine.js');
const peers=require('../src/peers.js');
const groups=require('../src/groups.js');
const config={scenario:'continuous',count:36,target:100,hiveMode:'smart',environment:'wind',
  altitude:'layers',coordination:'local',policy:'fairDance',autoFail:false,seed:4,
  channel:'adaptive',subswarm:true,elections:true};
const near=(a,b)=>assert(Math.abs(a-b)<1e-8,a+' vs '+b);

// A cluster with stationary returning carriers. A zero-length home leg
// keeps the real radio reserve guard in the test without spending motion.
function cluster(n=4,overrides={}) {
  const drones=Array.from({length:n},(_,i)=>({id:i+1,role:'carrier',hubId:1,
    state:'returning',x:100+i*10,y:300,z:0,battery:100,home:{x:100+i*10,y:300,z:0}}));
  for (const d of drones) d.itinerary={phase:d.state,goal:d.home,cost:0,segments:[]};
  const s={time:0,drones,net:{blackout:false,reserve:8},events:[],
    mesh:{split:false},airspace:{buildings:[],levels:[16,32,48],mode:'clear'}};
  peers.attach(s,120,{channel:'adaptive',delayMs:300,loss:0,radioPower:true,seed:4,...overrides});
  groups.attach(s,true);
  let frame=0;
  const at=n=>{while(frame<n){s.time=++frame/30;s.groups.refresh();}};
  return {s,g:s.groups,e:s.election,at};
}

function verify(s) {
  const e=s.election,c=s.peers.channel;
  assert.equal(e.sent,e.requests+e.votes);
  assert.equal(e.sent,e.dropped+e.received+e.rejected+e.inFlight);
  assert.equal(e.started,e.won+e.aborted+e.timeouts+e.pending);
  assert.equal(e.pending+e.cooling+e.confirmed,s.groups.teams.length);
  assert.equal(c.energy.txCount,c.sent+e.sent);
  assert.equal(c.energy.rxCount,c.received+e.received);
  near(c.energy.total,s.drones.reduce((sum,d)=>sum+d.radioEnergy.total,0));
  assert(e.energy<=c.energy.total+1e-8);
  for (const t of s.groups.teams) {
    for (const id of t.members) assert.equal(s.groups.leaderOf(id),t.confirmed ? t.leader : undefined);
  }
}

test('ballots require groups and a metered adaptive channel, old drills are unchanged',()=>{
  for (const extra of [{subswarm:false},{elections:1},{radioPower:false},{channel:'relay'}]) {
    assert.throws(()=>create({...config,...extra}),RangeError);
  }
  assert.equal(create({drill:'leadership'}).election,undefined);
  assert.equal(create({...config,elections:false}).election,undefined);
});

test('votes require two real hops, bind the roster, and cannot guide prematurely',()=>{
  for (const delayMs of [100,300,600]) {
    const {s,g,e,at}=cluster(4,{delayMs});
    const step=delayMs*30/1000;
    g.refresh();
    assert.equal(g.teams[0].confirmed,false);
    assert.equal(e.sent,3);
    assert.equal(e.inFlight,3);
    assert.equal(e.received,0);
    const tx=3*.0002+.0001*(100+400+900)/120**2;
    near(e.energy,tx);
    g.record(s.drones[1],{peer:{guide:1,aligned:true,mode:'local'}});
    assert.equal(g.guided,0);
    at(step);
    assert.equal(e.received,3);
    assert.equal(e.votes,3);
    at(2*step-1);
    assert.equal(g.leaderOf(1),undefined);
    at(2*step);
    assert.equal(g.leaderOf(2),1);
    assert.equal(e.last.needed,3);
    assert.equal(e.last.amount,4);
    assert.equal(e.last.wait,2*delayMs/1000);
    assert.equal(e.inFlight,0);
    near(e.energy,2*tx+6*.0001);
    near(400-s.drones.reduce((sum,d)=>sum+d.battery,0),e.energy);
    verify(s);
  }
});

test('the third failed round times out, cools down and cannot issue leader advice',()=>{
  const {s,g,e,at}=cluster(3,{loss:100});
  g.refresh();
  at(54);
  assert.equal(e.retries,2);
  assert.equal(e.dropped,6);
  assert.equal(e.timeouts,1);
  assert.equal(e.cooling,1);
  assert.equal(e.confirmed+e.pending+e.votes,0);
  assert.equal(g.leaderOf(1),undefined);
  assert.equal(s.failLeader(1),false);
  at(113);
  assert.equal(e.started,1);
  at(114);
  assert.equal(e.started,2);
  assert.equal(e.pending,1);
  verify(s);
});

test('missing reserve blocks a vote and battery accounting excludes denied packets',()=>{
  const {s,g,e,at}=cluster(2);
  s.drones[1].battery=8;
  g.refresh();
  at(9);
  assert.equal(e.blockedRx,1);
  assert.equal(e.rejected,1);
  assert.equal(e.votes,0);
  assert.equal(s.drones[1].battery,8);
  s.drones[0].battery=8;
  at(18);
  assert.equal(e.blockedTx,1);
  assert.equal(e.sent,1);
  assert.equal(g.leaderOf(2),undefined);
  verify(s);
});

test('muting a voter discards already travelling votes, even when the candidate stays',()=>{
  const {s,g,e,at}=cluster();
  g.refresh();
  at(10);
  s.drones[2].muted=true;
  g.refresh(true);
  assert.equal(e.aborted,1);
  assert.equal(e.rejected,3);
  assert.equal(e.started,2);
  at(18);
  assert.equal(g.leaderOf(2),undefined);
  at(28);
  assert.equal(g.leaderOf(2),1);
  assert.equal(e.last.amount,3);
  assert.equal(g.changes,0);
  s.setPeerRadio(false);
  assert.equal(g.active+e.inFlight+e.pending+e.confirmed,0);
  s.setPeerRadio(true);
  assert.equal(g.leaderOf(1),undefined);
  verify(s);
});

test('failed candidate is not a confirmed leader and a split invalidates outstanding ballots',()=>{
  const {s,g,e,at}=cluster();
  g.refresh();
  at(9);
  s.drones[0].state='failed';
  g.refresh(true);
  at(18);
  assert.equal(e.won,0);
  assert.equal(g.failovers,0);
  at(27);
  assert.equal(e.won,1);
  assert.equal(g.failovers+g.changes,0);
  verify(s);
  const run=create(config);
  run.step(17.4);
  assert(run.election.inFlight>0);
  const rejected=run.election.rejected, old=run.election.inFlight;
  assert(run.setPartition(true));
  assert.equal(run.election.rejected,rejected+old);
  assert.equal(run.election.confirmed,0);
  assert(run.groups.teams.every(t=>t.members.every(id=>run.drones[id-1].hubId===run.drones[t.leader-1].hubId)));
  verify(run);
});

test('message-based handover, rescue and recharge replay exactly in short and batched steps',()=>{
  const s=create({drill:'election'}), b=create(config);
  for (const t of [18,20,24,24.6,45,60,800]) {
    while(!s.finished && s.time<t) s.step();
    b.step(t-b.time);
    if (t===18 || t===45) assert(b.setRestriction(t===18));
    if (t===20 || t===60) assert(b.setPartition(t===20));
    if (t===24) {
      assert(b.failLeader());
      assert.equal(s.groups.failovers,0);
      assert.equal(s.groups.leaderOf(25),undefined);
      assert.equal(s.failLeader(25),false);
    }
    if (t===24.6) {
      const change=s.groups.last;
      assert.equal(change.from,4);
      assert.equal(change.robotId,25);
      assert.equal(change.reason,'failed');
      assert.equal(change.wait,.6);
      assert.equal(s.groups.failovers,1);
      assert.equal(s.groups.leaderOf(25),25);
    }
    verify(s);
    verify(b);
    assert.deepEqual(s.events,b.events);
  }
  assert(s.finished && !s.stranded);
  assert.equal(s.election.inFlight+s.election.pending+s.election.confirmed+s.election.cooling,0);
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  const pickup=s.events.find(e=>e.type==='handover');
  assert.equal(pickup.robotId,34);
  assert(pickup.time>24 && pickup.time<24.6);
  assert.equal(s.stats.recovered,1);
  assert.equal(s.stats.delivered,100);
  assert.equal(s.operation.returns,100);
  assert(s.election.energy>0 && s.election.dropped>0);
});

test('total packet loss permits solo flight and a full delivery run with no leadership',()=>{
  const s=create({...config,loss:100});
  s.step(800);
  verify(s);
  assert.equal(s.stats.delivered,100);
  assert(s.election.sent>0 && s.election.timeouts>0);
  assert.equal(s.election.received+s.election.won+s.groups.guided+s.groups.relays,0);
  assert.equal(s.stats.collisions+s.airspace.violations,0);
});
