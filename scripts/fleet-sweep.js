#!/usr/bin/env node
'use strict';

// Change one resource at a time, then compare policies at the original
// capacity. The mission clock includes every carrier's final recharge.
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine.js');

const standard={scenario:'continuous',environment:'wind',altitude:'layers',coordination:'local',
  peerRange:120,ports:12,hiveMode:'smart',policy:'fairDance',mode:'density',power:'mixed',
  autoSurge:true,autoOutage:true,autoFail:false,channel:'adaptive',radioPower:true,
  loss:20,delayMs:300,seed:42,subswarm:true,target:1000};
const cases={
  base:['Sabit',{}],
  ports:['24 yuva',{ports:24}],
  full:['Tam pil',{power:'full'}],
  vote:['Sabit + oy',{elections:true}],
  wave:['Uyarlı',{dispatch:'adaptive'}],
  both:['Uyarlı + oy',{dispatch:'adaptive',elections:true}],
};
const fmt=(x,d=2)=>x.toFixed(d).replace('.',',');
const near=(x,y)=>assert(Math.abs(x-y)<1e-6,x+' != '+y);

function verify(s) {
  const {target}=s.operation,p=s.peers,c=p.channel,e=s.election,m=s.operation.dispatch;
  const list=type=>s.events.filter(x=>x.type===type);
  const shipments=list('delivered'), waves=list('wave'), homes=list('home');
  assert(s.finished && !s.stranded,s.endReason || 'incomplete');
  assert.equal(s.stats.failed+s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  assert.equal(s.mesh.merges,1);
  assert.equal(s.mesh.pending+s.net.pending+s.net.reservations.size+s.discovery.pending+
    c.pending+s.groups.active+s.operation.docks.length+s.operation.queue.length,0);
  for (const n of [s.stats.delivered,s.operation.sorties,s.operation.returns,s.tasks.length,
    shipments.length,new Set(shipments.map(t=>t.taskId)).size,homes.length,
    waves.reduce((n,w)=>n+w.amount,0)]) assert.equal(n,target);
  for (const {taskId,robotId} of shipments) {
    const task=s.tasks[taskId-1];
    assert.equal(task.owner,robotId);
    assert.equal(task.status,'delivered');
  }
  assert(s.drones.every(d=>!d.staged && d.z===0 && d.battery>=s.net.reserve));
  const carriers=s.drones.filter(d=>d.role==='carrier');
  assert(carriers.every(d=>d.sorties>0 && d.battery===100));
  assert.equal(c.sent,c.received+c.dropped+c.rejected);
  assert.equal(p.plans,p.solo+p.fallbacks+p.coordinated);
  assert.equal(c.energy.txCount,c.sent+(e?.sent||0));
  assert.equal(c.energy.rxCount,c.received+(e?.received||0));
  for (const k of ['total','txCost','rxCost','txCount','rxCount']) {
    near(c.energy[k],s.drones.reduce((n,d)=>n+d.radioEnergy[k],0));
  }
  if (e) {
    assert.equal(e.inFlight+e.pending+e.confirmed+e.cooling,0);
    assert.equal(e.sent,e.received+e.dropped+e.rejected);
    assert.equal(e.started,e.won+e.timeouts+e.aborted);
    assert.equal(e.won,list('electionWon').length);
    assert(e.energy>0 && e.energy<=c.energy.total);
    for (const event of list('electionWon')) {
      assert(event.amount>=event.needed && event.needed>=2);
      near(event.wait,2*event.round*c.delayMs/1000);
    }
  }
  if (m) {
    assert.equal(waves.length,m.waves);
    assert.equal(m.unique,carriers.length);
    assert.equal(m.peak,Math.max(...waves.map(w=>w.amount)));
    assert(m.peak<=s.discovery.waveSize);
    const shares=list('dispatchShare');
    assert.equal(shares.length,m.shared);
    assert.equal(new Set(shares.map(x=>x.taskId)).size,m.shared);
    for (const x of shares) {
      assert(x.time<20 || x.time>=60);
      assert.notEqual(x.hubId,x.previousHubId);
      assert.equal(s.tasks[x.taskId-1].owner,x.robotId);
    }
  }
  const start=new Map();
  let busy=0;
  for (const x of s.events) {
    if (x.type==='charging') {
      assert(!start.has(x.robotId));
      start.set(x.robotId,x.time);
    }
    if (x.type==='charged') {
      assert(start.has(x.robotId));
      busy+=x.time-start.get(x.robotId);
      start.delete(x.robotId);
    }
  }
  assert.equal(start.size,0);
  const occupancy=100*busy/(s.operation.ports*s.time);
  assert(occupancy>0 && occupancy<=100+1e-7);
  const home=homes.at(-1).time;
  assert(home>=s.operation.lastDelivery && home<=s.time);
  return {home,occupancy};
}

function run(count,id) {
  const [label,options]=cases[id];
  const s=create({...standard,...options,count});
  for (const [t,op,value] of [[18,'setRestriction',true],[20,'setPartition',true],
      [45,'setRestriction',false],[60,'setPartition',false]]) {
    s.step(t-s.time);
    assert(s[op](value));
  }
  s.step(6000);
  const {home,occupancy}=verify(s);
  const c=s.peers.channel,e=s.election;
  const row=[count,label,fmt(s.operation.lastDelivery),fmt(home),fmt(s.time-home),fmt(s.time),
    fmt(occupancy),s.operation.dispatch?.shared||0,s.peers.fallbacks,c.sent,e?.sent||0,
    fmt(e?.energy||0,3),fmt(c.energy.total,3),fmt(s.airspace.energy+c.energy.total,3)];
  console.log('| '+row.join(' | ')+' |');
}

if (require.main===module) {
  const [size,...ids]=process.argv.slice(2);
  const counts=size ? [Number(size)] : [250,500];
  const modes=ids.length ? ids : Object.keys(cases);
  assert(counts.every(n=>[100,250,500].includes(n)) && modes.every(id=>Object.hasOwn(cases,id)));
  console.log('| Filo | Yöntem | Son teslim | Son dönüş | Son şarj | Bitiş | Yuva doluluğu % | Paylaşım | Merkez | Plan paketi | Seçim paketi | Seçim pili | Radyo pili | Toplam pil |');
  console.log('|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const count of counts) for (const id of modes) run(count,id);
}
