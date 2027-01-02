'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const peers=require('../src/peers.js');
const {create,DT,RADIUS}=require('../src/engine.js');

const standard={scenario:'continuous',environment:'wind',altitude:'layers',coordination:'local',
  count:36,target:100,ports:12,hiveMode:'smart',policy:'fairDance',mode:'density',
  power:'mixed',autoSurge:true,autoOutage:true,autoFail:false,channel:'relay',seed:4};

function fixture(xs=[0,42,84,126],options={}) {
  const drones=xs.map((x,i)=>({id:i+1,x,y:10,z:16,state:'flight',hubId:1,leg:'deliver',
    target:'A',itinerary:{level:16,segments:[]}}));
  const s={time:0,drones,net:{blackout:false},mesh:{split:false},events:[]};
  peers.attach(s,60,{channel:'relay',delayMs:100,loss:0,seed:42,...options});
  const c=s.peers.channel;
  let ticks=0;
  const step=n=>{for(let i=0;i<n;i++){s.time=++ticks*DT;c.advance();}};
  const [a,b,d,e]=drones;
  const read=to=>c.lookup(a,to,a.itinerary)?.packet;
  return {s,c,a,b,d,e,step,read};
}

function balance(c) {
  assert.equal(c.sent,c.pending+c.dropped+c.rejected+c.received);
  assert.ok(c.maxAgeMs<=1500 && c.forwarded<=c.sent);
}

function finish(s) {
  s.step(6000);
  const c=s.peers.channel;
  assert.ok(s.finished && !s.stranded,s.endReason || 'unfinished');
  assert.equal(s.net.pending+s.mesh.pending+s.airspace.violations+s.stats.collisions,0);
  assert.ok(s.stats.minDistance>2*RADIUS);
  assert.ok(s.drones.every(d=>!d.listenUntil && d.battery>=s.net.reserve));
  assert.equal(s.stats.delivered,s.operation.target);
  const ids=s.events.filter(e=>e.type==='delivered').map(e=>e.taskId);
  assert.equal(ids.length,s.operation.target);
  assert.equal(new Set(ids).size,ids.length);
  assert.equal(s.peers.messages,c.usedDirect+c.usedRelay);
  assert.equal(c.pending,0);
  const events=s.events.filter(e=>e.type==='peerRelay');
  assert.equal(c.usedRelay,events.reduce((sum,e)=>sum+e.amount,0));
  assert.equal(c.recovered,events.filter(e=>!e.direct).length);
  balance(c);
}

test('packet settings require opt-in, exact supported values and an integer seed',()=>{
  for (const patch of [{coordination:'central'},{channel:'maybe'},{loss:-1},{loss:'20'},{loss:1},
    {delayMs:0},{delayMs:200},{seed:0},{seed:2.5},{seed:2**31},{seed:NaN}]) {
    assert.throws(()=>create({...standard,...patch}),RangeError);
  }
  const s=create({drill:'neighbors',channel:'relay'});
  assert.equal(s.peers.channel,undefined);
  const a=create({drill:'regroup',seed:1,loss:100,delayMs:600}).peers.channel;
  assert.deepEqual([a.mode,a.seed,a.loss,a.delayMs],['relay',4,20,300]);
});

test('each hop pays a full delay and no packet is forwarded twice',()=>{
  for (const delayMs of [100,300,600]) {
    const {a,b,d,e,c,read,step}=fixture(undefined,{delayMs});
    const ticks=delayMs*30/1000;
    c.publish(a);
    step(ticks-1);assert.equal(read(b),undefined);
    step(1);assert.deepEqual(read(b),{from:1,via:null,to:2,ageMs:delayMs});
    step(ticks-1);assert.equal(read(d),undefined);
    step(1);assert.deepEqual(read(d),{from:1,via:2,to:3,ageMs:2*delayMs});
    step(ticks);assert.equal(read(e),undefined);
    assert.deepEqual([c.sent,c.received,c.forwarded,c.pending],[2,2,1,0]);
    balance(c);
  }
});

test('expiry includes exactly 1.5 seconds, measured from the original sender',()=>{
  const {a,b,d,c,read,step}=fixture();
  c.publish(a);
  step(45);
  assert.equal(read(d).ageMs,1500);
  assert.equal(read(b).ageMs,1500);
  step(1);
  assert.equal(read(d),undefined);
  assert.equal(read(b),undefined);
  assert.deepEqual(c.routes,[]);
});

test('one vote per sender even when a second copy arrives by another route',()=>{
  const {s,a,d,c,step,read}=fixture([0,42,59]);
  c.publish(a);step(6);
  assert.equal(c.forwarded,1);
  assert.equal(read(d).via,null);
  const exchange=()=>peers.exchange(s,d,[{d:a,plan:a.itinerary}]);
  assert.equal(exchange().inbox.length,1);
  d.x=70;
  assert.equal(read(d).via,2);
  d.x=103;
  assert.equal(read(d),undefined);
  assert.equal(exchange().hidden.length,1);
  balance(c);
});

test('after a bridge fails, the next broadcast elects a reachable replacement',()=>{
  const {a,b,d,e,c,step,read}=fixture([0,42,38,90]);
  c.publish(a);step(6);
  assert.equal(read(e).via,b.id);
  b.state='failed';c.reset(b.id);
  assert.equal(read(e),undefined);
  step(9);c.publish(a);step(6);
  assert.equal(read(e).via,d.id);
  assert.equal(c.forwarded,3);
  balance(c);
});

test('superseded routes, broken links and disconnected domains never enter an inbox',()=>{
  for (const change of [
    ({a})=>{a.itinerary={...a.itinerary,segments:[]};},
    ({a})=>{a.target='B';},
    ({b})=>{b.z=90;},
    ({b})=>{b.muted=true;},
    ({s,d})=>{s.mesh.split=true;d.hubId=2;},
    ({s})=>{s.net.blackout=true;},
    ({s})=>{s.setPeerRadio(false);s.setPeerRadio(true);},
  ]) {
    const f=fixture();
    f.c.publish(f.a);f.step(3);
    assert.equal(f.c.pending,1);
    change(f);
    f.step(3);
    assert.equal(f.read(f.d),undefined);
    assert.deepEqual(f.c.routes,[]);
    assert.equal(f.c.rejected,1);
    balance(f.c);
  }
});

test('a superseded plan is ignored at selection even if a former packet still exists',()=>{
  const {s,a,d,c,step}=fixture();
  c.publish(a);step(6);
  const entry={d:a,plan:{...a.itinerary,segments:[]}};
  const {inbox,hidden}=peers.exchange(s,d,[entry]);
  assert.deepEqual(inbox,[]);
  assert.deepEqual(hidden,[entry]);
  assert.equal(c.pending,0);
});

test('direct and relay use identical first-hop loss draws and different seeds vary the trace',()=>{
  function trace(channel,seed) {
    const {a,c,step,read,b}=fixture(undefined,{loss:50,channel,seed});
    const outcomes=[];
    for (let i=0;i<100;i++) {
      c.publish(a);step(3);outcomes.push(read(b)?.ageMs===100);
      step(12);
    }
    balance(c);
    return outcomes;
  }
  const direct=trace('direct',42);
  assert.ok(direct.some(Boolean) && !direct.every(Boolean));
  assert.deepEqual(direct,trace('relay',42));
  assert.notDeepEqual(direct,trace('relay',7));
});

test('direct-only radios cannot cross a gap even with a working bridge',()=>{
  const {a,b,d,c,step,read}=fixture(undefined,{channel:'direct'});
  c.publish(a);step(9);
  assert.ok(read(b));
  assert.equal(read(d),undefined);
  assert.equal(c.forwarded,0);
  balance(c);
});

test('the regroup drill visibly uses a two-hop packet and the verifier can still veto it',()=>{
  const s=create({drill:'regroup'});
  s.step(18);
  for (const id of [6,12]) {
    const peer=s.drones[id-1].itinerary.peer;
    assert.deepEqual(peer.ids,[9]);
    assert.deepEqual(peer.packets,[{from:9,via:27,to:id,ageMs:633}]);
  }
  assert.equal(s.drones[5].itinerary.peer.mode,'local');
  assert.equal(s.drones[11].itinerary.peer.mode,'fallback');
  assert.equal(s.drones[11].itinerary.peer.blocker,6);
  assert.equal(s.peers.channel.recovered,2);
  s.step(2);assert.ok(s.mesh.split);
  assert.equal(s.peers.channel.pending,0);
  assert.deepEqual(s.peers.channel.routes,[]);
  s.step(40);assert.ok(!s.mesh.split);
  assert.equal(s.mesh.merges,1);
  assert.ok(s.peers.channel.isolated>0);
  finish(s);
});

test('a tickwise manual replay agrees with a single batched drill including packet outcomes',()=>{
  const a=create({drill:'regroup'}),b=create(standard);
  a.step(60);
  for (let tick=1;tick<=1800;tick++) {
    b.step();
    if (tick===540 || tick===1350) assert.ok(b.setRestriction(tick===540));
    if (tick===600 || tick===1800) assert.ok(b.setPartition(tick===600));
    balance(b.peers.channel);
  }
  for (const key of ['peers','events','stats','drones','tasks','airspace']) {
    assert.equal(JSON.stringify(a[key]),JSON.stringify(b[key]),key);
  }
});

test('muting or changing membership purges delayed copies without altering committed decisions',()=>{
  const s=create(standard);
  s.step(18.7);
  const c=s.peers.channel;
  assert.ok(c.pending>0);
  const plans=s.drones.map(d=>d.itinerary);
  const d=s.drones.find(d=>d.itinerary?.peer.ids.length);
  assert.ok(s.mute(d.id,true));
  assert.ok(!c.routes.some(r=>[r.from,r.via,r.to].includes(d.id)));
  assert.ok(s.mute(d.id,false));
  assert.ok(s.setPeerRadio(false));
  assert.equal(c.pending,0);
  assert.deepEqual(c.routes,[]);
  assert.equal(s.net.blackout,false);
  assert.ok(s.setPeerRadio(true));
  assert.ok(s.drones.every((d,i)=>d.itinerary===plans[i]));
  s.step(.2);
  assert.ok(c.pending>0);
  assert.ok(s.setPartition(true));
  assert.equal(c.pending,0);
  assert.ok(s.setPartition(false));
  assert.equal(c.pending,0);
  balance(c);
});

test('a grounded listener failure returns its task without creating a phantom pickup',()=>{
  const s=create(standard);
  s.step(17.2);
  const waiting=s.drones.find(d=>d.listenUntil && d.pendingDeparture);
  assert.ok(waiting.staged && !waiting.itinerary);
  const task=s.tasks[waiting.taskId-1];
  assert.ok(s.fail(waiting.id));
  assert.equal(task.status,'waiting');
  assert.equal(task.owner,null);
  assert.ok(!task.pickup && !waiting.listenUntil);
  finish(s);
  assert.equal(s.stats.recovered,0);
  assert.equal(s.operation.sorties,100);
});

test('complete plan packet loss still permits delivery with the independent guard',()=>{
  const s=create({...standard,target:24,count:12,loss:100});
  finish(s);
  const c=s.peers.channel;
  assert.ok(c.sent>0);
  assert.equal(c.dropped,c.sent);
  assert.equal(c.forwarded+c.received+c.rejected+s.peers.messages,0);
  assert.ok(s.peers.solo>0);
});

test('a rejected operation cannot create speculative transmissions',()=>{
  const s=create(standard);
  s.step(18);
  assert.ok(s.setRestriction(true));
  const before=JSON.stringify(s.peers);
  assert.equal(s.setRestriction(true),false);
  assert.equal(s.setHub(7,false),false);
  assert.equal(s.setPartition(false),false);
  assert.equal(JSON.stringify(s.peers),before);
});

test('tentative return bookings never send packets, even after some candidate routes succeed',()=>{
  const traffic=require('../src/traffic.js');
  const s=create({drill:'regroup'});
  s.step(47);
  const [a,b]=s.drones.filter(d=>d.state==='returning' && d.itinerary);
  const routes=[a,b].map(d=>({robotId:d.id,hubId:d.hubId,home:{...d.home}}));
  const before=JSON.stringify([s.peers,s.events,s.drones]);
  assert.equal(traffic.checkReturn(s,routes),null);
  const lowPower={...s,drones:s.drones.map(d=>d===b ? {...d,battery:s.net.reserve} : d)};
  assert.equal(traffic.checkReturn(lowPower,routes),'energy');
  assert.equal(JSON.stringify([s.peers,s.events,s.drones]),before);
});
