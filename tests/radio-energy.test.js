'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {attach}=require('../src/radio-energy.js');
const {create}=require('../src/engine.js');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' vs '+b);

function fixture() {
  const pad={x:200,y:100};
  const a={id:1,...pad,z:0,home:pad,state:'returning',battery:100,
    itinerary:{phase:'returning',goal:pad,segments:[],cost:0}};
  const b={id:2,x:272,y:100,z:96,home:pad,state:'returning',battery:100,
    itinerary:{phase:'returning',goal:pad,segments:[],cost:12}};
  const s={time:0,net:{reserve:8},airspace:{mode:'clear',closed:false,
    buildings:Object.freeze([]),levels:[48]},drones:[a,b]};
  const e=attach(s);
  return {s,a,b,e};
}

test('a radio debit is charged to the actual endpoint and scales with squared 3D range',()=>{
  const {a,b,e}=fixture();
  near(e.relayBudget(3,240),.0001+3*.0006);
  // 72 horizontal and 96 vertical gives 120 total.
  assert.ok(e.tx(a,b));
  near(a.battery,100-.0003);
  assert.equal(b.battery,100);
  assert.ok(e.rx(b));
  near(b.battery,100-.0001);
  assert.ok(e.tx(b,{x:b.x,y:b.y+240,z:b.z}));
  assert.ok(e.tx(a,{x:a.x,y:a.y,z:0}));
  assert.equal(e.txCount,3);
  assert.equal(e.rxCount,1);
  near(a.radioEnergy.txCost,.0005);
  near(b.radioEnergy.txCost,.0006);
  near(b.radioEnergy.rxCost,.0001);
  near(e.total,.0012);
  near(e.total,e.txCost+e.rxCost);
  near(e.total,a.radioEnergy.total+b.radioEnergy.total);
  near(e.total,200-a.battery-b.battery);
});

test('a booked return keeps the unspent fraction of each actual flight segment',()=>{
  const {a,b,e,s}=fixture();
  const p0={x:224,y:100,z:0},p1={...p0,z:48},p2={...a.home,z:48};
  a.itinerary={phase:'returning',goal:a.home,index:0,segments:[
    {start:0,end:90,a:p0,b:p1,ratio:0},
    {start:90,end:120,a:p1,b:p2,ratio:1.2},
    {start:120,end:210,a:p2,b:a.home,ratio:0},
  ]};
  near(e.available(a),100-8-4-1.2-1);
  s.time=1.5;
  a.battery=13;
  near(e.available(a),.8);
  a.battery=8+2+1.2+1;
  assert.equal(e.tx(a,b),false);
  assert.equal(e.rx(a),false);
  assert.deepEqual([e.blockedTx,e.blockedRx,a.radioEnergy.blockedTx,a.radioEnergy.blockedRx],[1,1,1,1]);
  assert.equal(e.total,0);
  near(a.battery,12.2);
  s.time=3.5;
  a.itinerary.index=1;
  near(e.available(a),12.2-8-.6-1);
  s.time=6;
  a.itinerary.index=2;
  near(e.available(a),12.2-8-1/3);
});

test('a staged listener protects the delivery, partial drop, return and reserve before paying',()=>{
  const {a,b,e,s}=fixture();
  const leg=4+1+1.06; // 48 up, 24 horizontal, 48 down.
  Object.assign(a,{state:'flight',leg:'deliver',slot:{x:224,y:100},staged:true,itinerary:null});
  near(e.available(a),100-8-2*leg-1);
  a.battery=8+2*leg+1+.00015;
  assert.ok(!e.tx(a,b));
  assert.ok(e.rx(a));
  assert.ok(!e.rx(a));
  near(e.available(a),.00005);
  a.state='drop';
  a.progress=.25;
  near(e.available(a),a.battery-8-.75-leg);
  a.battery=8+.75+leg;
  assert.ok(!e.tx(a,b));
  assert.ok(!e.rx(a));
  a.home={...a.slot};
  near(e.available(a),leg);
  assert.equal(s.airspace.energy,undefined);
});

test('a recovered capsule reserves both remaining legs until the pickup is complete',()=>{
  const {s,a,b,e}=fixture();
  const leg=4+1+1.06;
  const pickup={x:224,y:100};
  s.tasks=[{pickup}];
  Object.assign(a,{state:'flight',leg:'pickup',taskId:1,slot:{x:248,y:100},
    itinerary:{phase:'flight',leg:'pickup',goal:pickup,cost:3}});
  near(e.available(a),100-8-3-leg-1-(leg+1.06));
  a.battery=8+3+leg+1+leg+1.06;
  assert.ok(!e.tx(a,b));
  // The old reservation still exists between arrival and a new decision.
  a.x=224;
  a.leg='deliver';
  s.tasks[0].pickup=null;
  near(e.available(a),a.battery-8-leg-1-(leg+1.06));
  a.itinerary={phase:'flight',leg:'deliver',goal:a.slot,cost:2};
  near(e.available(a),a.battery-8-2-1-(leg+1.06));
});

test('wind and changed restrictions invalidate unbooked return allowances',()=>{
  const {s,a,b}=fixture();
  s.airspace.mode='wind';
  s.airspace.restricted=Object.freeze([Object.freeze({x:198,y:98,w:12,h:12})]);
  a.home={x:224,y:100};
  a.itinerary=null;
  const e=attach(s);
  near(e.available(a),100-8-5-1.06*36/31);
  s.airspace.closed=true;
  assert.equal(e.available(a),0);
  assert.equal(e.tx(a,b),false);
  s.airspace.closed=false;
  assert.ok(e.tx(a,b));
  a.state='failed';
  assert.equal(e.available(a),0);
});

test('radio accounting does not bill an ordinary v1.4 flight and preserves the flight-only meter',()=>{
  const s=create({drill:'regroup'});
  assert.ok(!s.drones.some(d=>d.radioEnergy));
  s.step(23);
  const e=attach(s);
  const from=s.drones[5],to=s.drones[8];
  const air=s.airspace.energy,battery=from.battery;
  assert.ok(e.tx(from,to));
  near(battery-from.battery,e.txCost);
  assert.equal(s.airspace.energy,air);
  const headroom=e.available(from);
  s.step(.5);
  near(e.available(from),headroom);
  assert.equal(e.txCount,1);
});

const settings={scenario:'continuous',environment:'wind',altitude:'layers',coordination:'local',
  count:12,target:12,channel:'adaptive',peerRange:240,power:'full',autoFail:false,autoSurge:false};

test('each battery reconciles movement, drop, radio and actual recharge through repeated sorties',()=>{
  const s=create(settings);
  const c=s.peers.channel, e=c.energy;
  const flight=s.drones.map(()=>0), charged=s.drones.map(()=>0);
  for (let step=0;step<12000 && !s.finished;step++) {
    const before=s.drones.map(d=>({x:d.x,y:d.y,z:d.z,state:d.state,battery:d.battery,
      ratio:d.itinerary?.segments[d.itinerary.index]?.ratio ?? 0,progress:d.progress}));
    s.step();
    for (let i=0;i<s.drones.length;i++) {
      const d=s.drones[i], b=before[i], dz=d.z-b.z;
      flight[i]+=Math.hypot(d.x-b.x,d.y-b.y)*b.ratio/24+(dz>0 ? dz/12 : -dz/48);
      if (b.state==='drop') flight[i]+=d.progress-b.progress;
      if (b.state==='charging') charged[i]+=Math.min(100-b.battery,s.operation.rate/30);
      assert.ok(d.battery>=s.net.reserve);
    }
  }
  assert.ok(s.finished && !s.stranded && s.operation.cycles>0);
  assert.equal(s.stats.delivered,12);
  assert.ok(c.received>0 && c.forwarded>0);
  assert.equal(e.txCount,c.sent);
  assert.equal(e.rxCount,c.received);
  for (let i=0;i<s.drones.length;i++) {
    const d=s.drones[i];
    near(d.battery,100+charged[i]-flight[i]-d.radioEnergy.total);
    near(d.radioEnergy.rxCost,d.radioEnergy.rxCount*.0001);
  }
  near(s.airspace.energy,flight.reduce((sum,v)=>sum+v,0));
  for (const key of ['txCount','rxCount','txCost','rxCost','total','blockedTx','blockedRx']) {
    near(e[key],s.drones.reduce((sum,d)=>sum+d.radioEnergy[key],0));
  }
});

test('a lost packet charges the sender, never the intended recipient',()=>{
  const s=create({...settings,channel:'direct',radioPower:true,loss:100});
  s.step(25);
  const c=s.peers.channel;
  assert.ok(c.sent>0 && c.energy.txCost>0);
  assert.equal(c.energy.txCount,c.dropped);
  assert.equal(c.energy.rxCount,0);
  assert.equal(c.energy.rxCost,0);
  assert.equal(c.energy.total,c.energy.txCost);
});
