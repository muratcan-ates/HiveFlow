'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,DT}=require('../src/engine.js');
const peers=require('../src/peers.js');
const adaptive=require('../src/adaptive.js');
const base={scenario:'continuous',environment:'wind',altitude:'layers',coordination:'local',
  peerRange:120,count:36,target:100,ports:12,hiveMode:'smart',policy:'fairDance',mode:'density',
  power:'mixed',autoSurge:true,autoOutage:true,autoFail:false,channel:'adaptive',seed:4};

function cell(xs,config={}) {
  const drones=xs.map((x,i)=>({id:i+1,x,y:0,z:16,state:'flight',hubId:1,leg:'deliver',
    target:'A',itinerary:{level:16,segments:[]}}));
  const s={time:0,drones,net:{blackout:false},mesh:{split:false},events:[]};
  peers.attach(s,60,{channel:'adaptive',delayMs:100,loss:0,seed:42,...config});
  const c=s.peers.channel, a=c.adaptive, [source]=drones;
  let tick=0;
  const advance=n=>{for(let i=0;i<n;i++){s.time=++tick*DT;c.advance();}};
  const send=()=>c.publish(source);
  const read=d=>c.lookup(source,d,source.itinerary)?.packet;
  return {s,c,a,drones,advance,send,read};
}

test('the power toggle is explicit on older channels, automatic on adaptive and fixed in the drill',()=>{
  for (const channel of ['direct','relay','instant']) {
    const s=create({...base,channel});
    assert.equal(s.peers.channel?.energy,undefined);
    assert.equal(s.peers.channel?.adaptive,undefined);
    assert.ok(!s.drones.some(d=>d.radioEnergy));
  }
  assert.ok(create(base).peers.channel.energy);
  assert.equal(create({...base,radioPower:false}).peers.channel.energy,undefined);
  assert.throws(()=>create({...base,channel:'instant',radioPower:true}),RangeError);
  for (const radioPower of [null,0,1,'false']) assert.throws(()=>create({...base,radioPower}),RangeError);
  const c=create({drill:'economy',seed:42,channel:'direct',radioPower:false}).peers.channel;
  assert.ok(c.energy && c.adaptive);
  assert.deepEqual([c.seed,c.delayMs,c.loss,c.mode],[4,300,20,'adaptive']);
});

test('sparse and dense cells have distinct refresh clocks, but a changed plan publishes immediately',()=>{
  for (const n of [1,3,4,9]) {
    const {c,a,drones,advance,send}=cell(Array.from({length:n+1},(_,i)=>i*3));
    const interval=n<4 ? 30 : 45;
    send();
    for (let i=15;i<interval;i+=15) {
      advance(15);send();
      assert.equal(c.sent,n);
    }
    advance(15);send();
    assert.equal(c.sent,2*n);
    drones[0].itinerary={level:48,segments:[]};
    send();send();
    assert.equal(c.sent,3*n);
    assert.equal(a.opportunities,c.sent+a.skipped);
    assert.equal(c.forwarded,0);
    assert.equal(a.elections,0);
  }
});

test('a new direct contact is served immediately even if the same plan was delegated before',()=>{
  const {c,drones,send,advance,read}=cell([0,38,80,-30,-40,-50]);
  send();advance(6);
  assert.equal(read(drones[2]).via,2);
  drones[2].x=59;
  advance(9);send();advance(3);
  assert.deepEqual(read(drones[2]),{from:1,via:null,to:3,ageMs:100});
  assert.equal(c.forwarded,1);
});

test('an unchanged second-hop target is not retransmitted every time a heartbeat is skipped',()=>{
  const {c,send,advance}=cell([0,38,80,-30,-40,-50]);
  for (const expected of [1,1,1,2,2,2,3]) {
    send();advance(15);
    assert.equal(c.forwarded,expected);
  }
});

test('when the active bridge disappears a different neighbor can cover its recipient at the next opportunity',()=>{
  for (const muted of [true,false]) {
    const {a,c,drones,s,advance,send,read}=cell([0,41,39,84]);
    send();advance(6);
    assert.equal(a.last.via,2);
    assert.equal(read(drones[3]).via,2);
    if (muted) {
      drones[1].muted=true;
      c.reset(2);
    } else drones[1].x=200;
    advance(9);send();advance(6);
    assert.equal(read(drones[3]).via,3);
    assert.equal(a.switches,1);
    const [ev]=s.events.filter(e=>e.type==='peerSwitch');
    assert.deepEqual([ev.robotId,ev.from,ev.via],[1,2,3]);
  }
});

test('backup packets are requested only when both hops can reach the listening slot',()=>{
  for (const [deadline,expected] of [[undefined,0],[5,0],[6,1],[9,1]]) {
    const {c,a,drones,send,advance}=cell([0,20,40],{loss:20});
    drones[2].listenUntil=deadline;
    send();advance(6);
    assert.equal(a.elections,expected);
    if (expected) assert.deepEqual([a.last.via,a.last.reach],[2,0]);
    assert.ok(c.forwarded<=1);
  }
});

// An abstract two-hop directory allows us to change only the number of
// passive neighbors without changing either bridge's coverage or load.
function directory(dense) {
  const drones=Array.from({length:19},(_,i)=>({id:i+1,itinerary:{}}));
  const edges=drones.map(()=>[]);
  function link(a,b) { edges[a-1].push(b);edges[b-1].push(a); }
  link(1,3);link(2,3);link(2,4);link(3,5);link(3,6);link(4,7);
  if (dense) for (let id=8;id<=19;id++) link(2,id);
  const c={loss:0};
  const s={drones,events:[],peers:{range:60},time:0};
  const policy=adaptive.attach(s,c,(_s,a,b)=>edges[a.id-1].includes(b.id) ? 10 : Infinity,3);
  const choose=(id,t=0)=>policy.select(drones[id-1],edges[id-1],t).winner;
  const first=choose(1);
  assert.equal(first.targets.length,3);
  policy.sent(drones[0],3,first,0);
  return {choose,c};
}

test('dense cells distribute work while sparse cells favor reach, and load ages out in one second',()=>{
  assert.equal(directory(false).choose(2).id,3);
  const {choose}=directory(true);
  assert.equal(choose(2).id,4);
  assert.equal(choose(2,29).id,4);
  assert.equal(choose(2,30).id,3);
});

test('an unaffordable relay is excluded and missing energy never invents a path',()=>{
  const {c,choose}=directory(false);
  const e=c.energy={available:d=>d.id===3 ? 0 : 100,relayBudget:n=>n*.001};
  assert.equal(choose(2).id,4);
  e.available=()=>0;
  assert.equal(choose(2),null);
});

test('split, silence and reunion each discard invalid pending plans and restart sharing cleanly',()=>{
  const {s,c,send,advance,drones,read}=cell([0,40,80]);
  send();advance(3);
  assert.ok(c.pending>0);
  assert.ok(s.setPeerRadio(false));
  assert.equal(c.pending,0);
  assert.ok(s.setPeerRadio(true));
  s.mesh.split=true;drones[2].hubId=2;c.reset();
  send();advance(6);
  assert.equal(read(drones[2]),undefined);
  s.mesh.split=false;c.reset();
  send();advance(6);
  assert.equal(read(drones[2]).via,2);
  assert.equal(c.sent,c.received+c.pending+c.dropped+c.rejected);
});

test('manual replay and the drill agree on radio charges, switching and decisions across batching',()=>{
  const a=create({drill:'economy'}), b=create(base);
  a.step(60);
  for (let tick=1;tick<=1800;tick++) {
    b.step();
    if (tick===540 || tick===1350) assert.ok(b.setRestriction(tick===540));
    if (tick===600 || tick===1800) assert.ok(b.setPartition(tick===600));
  }
  for (const key of ['stats','events','peers','drones','tasks','airspace']) {
    assert.equal(JSON.stringify(a[key]),JSON.stringify(b[key]),key);
  }
  assert.ok(a.peers.channel.adaptive.switches>0);
  assert.ok(a.peers.channel.adaptive.skipped>0);
  assert.equal(a.mesh.merges,1);
});

test('adaptive delivers the same jobs with fewer packets and less radio charge on the demo trace',()=>{
  const {run}=require('../scripts/channel-sweep.js');
  const trial=channel=>run(36,100,300,20,4,channel,{radioPower:true});
  const fixed=trial('relay'),smart=trial('adaptive');
  const c=smart.peers.channel, r=fixed.peers.channel;
  assert.equal(smart.stats.delivered,fixed.stats.delivered);
  assert.ok(c.sent<r.sent && c.energy.total<r.energy.total);
  assert.ok(c.usedRelay>0 && c.adaptive.forwardedGroups>0);
  assert.equal(c.adaptive.switches,smart.events.filter(e=>e.type==='peerSwitch').length);
  assert.equal(c.adaptive.opportunities-c.adaptive.skipped,c.sent-c.forwarded);
});

test('a moving recipient gets a new bridge even when the previous relay stays in direct range',()=>{
  const {a,drones,send,advance,read}=cell([0,25,58,80]);
  send();advance(15);
  assert.equal(read(drones[3]).via,2);
  drones[3].x=90;
  assert.equal(read(drones[3]),undefined);
  send();advance(6);
  assert.equal(read(drones[3]).via,3);
  assert.equal(a.switches,1);
});

test('dense adaptive waves suppress idle refreshes without extending packet life or skipping a listener',()=>{
  for (const degree of [11,12]) {
    const {s,c,drones,send,advance,read}=cell(Array.from({length:degree+1},(_,i)=>i*3));
    s.operation={dispatch:{}};
    send();
    advance(45);
    assert.equal(read(drones[1]).ageMs,1500);
    send();
    assert.equal(c.sent,degree===12 ? degree : degree*2);
    advance(15);
    if (degree===12) {
      assert.equal(read(drones[1]),undefined);
      drones[1].listenUntil=63;
      send();
      assert.equal(c.sent,degree+1);
      advance(3);
      assert.equal(read(drones[1]).ageMs,100);
      advance(27);
      send();
      assert.equal(c.sent,degree*2);
    } else assert.equal(read(drones[1]).ageMs,500);
  }
});

test('adaptive wave listening slots grow with the cohort and stay within three seconds',()=>{
  for (const [count,dispatch,seconds] of [[36,'adaptive',1.5],[100,'adaptive',2.5],
    [250,'adaptive',3],[250,'fixed',1.5]]) {
    const s=create({...base,count,dispatch,target:200});
    s.step(15);
    while (!s.discovery.wave && s.time<22) s.step();
    const now=Math.round(s.time*30);
    const waits=s.drones.filter(d=>d.listenUntil).map(d=>d.listenUntil);
    assert.equal(Math.max(...waits),now+30*seconds);
    assert(waits.every(t=>(t-now)%3===0 && t>now));
  }
});
