#!/usr/bin/env node
'use strict';

// Each mode gets a fresh copy of the same scenario. Do not equate mission
// readiness with a fully charged fleet, or a forecast with elapsed time.
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine.js');
const base={scenario:'continuous',environment:'wind',altitude:'layers',coordination:'local',
  peerRange:120,ports:12,hiveMode:'smart',policy:'fairDance',mode:'density',power:'mixed',
  autoSurge:true,autoOutage:true,autoFail:false,channel:'adaptive',radioPower:true,
  delayMs:300,loss:20,seed:42,subswarm:true,elections:true,dispatch:'adaptive'};
const modes={full:['Tam',{}],mission:['Görev',{chargingPolicy:'mission'}],
  urgent:['Görev + acil',{chargingPolicy:'mission',emergency:true}]};
const fmt=x=>x.toFixed(2).replace('.',',');
const sum=(items,field)=>items.reduce((n,d)=>n+d[field],0);
const near=(a,b)=>assert(Math.abs(a-b)<1e-6,a+' vs '+b);

function check(s,initial) {
  const op=s.operation,e=s.energy,c=s.peers.channel,target=op.target;
  const events=type=>s.events.filter(x=>x.type===type);
  const carriers=s.drones.filter(d=>d.role==='carrier' && d.sorties);
  const shipments=events('delivered'), homes=events('home'), sorties=events('sortie');
  assert(s.finished && !s.stranded,s.endReason || 'unfinished');
  assert.equal(s.stats.failed+s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  assert.equal(s.mesh.merges,1);
  assert.equal(s.net.pending+s.net.reservations.size+s.mesh.pending+s.discovery.pending+c.pending+
    s.election.inFlight+op.docks.length+op.queue.length,0);
  assert(s.drones.every(d=>d.battery>=s.net.reserve && d.battery<=100 && d.z===0 && !d.staged));
  for (const n of [s.stats.delivered,op.sorties,op.returns,shipments.length,s.tasks.length,
    new Set(shipments.map(x=>x.taskId)).size,homes.length,sorties.length]) assert.equal(n,target);
  for (const x of shipments) assert.equal(s.tasks[x.taskId-1].owner,x.robotId);
  assert.equal(op.dispatch.unique,carriers.length);
  assert(op.dispatch.peak<=s.discovery.waveSize);
  assert.equal(c.energy.txCount,c.sent+s.election.sent);
  assert.equal(c.energy.rxCount,c.received+s.election.received);
  const used=s.airspace.energy+c.energy.total;
  const added=sum(s.drones,'battery')-initial+used;
  assert.equal(op.cycles,events('charged').length);
  if (e) {
    assert.equal(e.reservations.size,0);
    assert.equal(e.booked,e.used+e.cancelled);
    assert.equal(e.booked,events('chargeBooked').length);
    assert.equal(e.early,sorties.filter(x=>x.departureCharge<100-1e-9).length);
    assert.equal(e.partial,events('charged').filter(x=>x.partial).length);
    assert(events('charged').every(x=>x.battery>=x.goal-1e-9));
    assert(sorties.every(x=>x.departureCharge>=x.goal-1e-9));
    assert(carriers.every(d=>d.battery>=d.chargeGoal-1e-9));
    assert(e.fullAt>=s.time);
    near(e.added,added);
    const active=new Map();
    for (const x of s.events) {
      if (!['charging','charged'].includes(x.type)) continue;
      assert(x.port>=1 && x.port<=s.hubs[x.hubId-1].ports);
      const key=x.hubId+'-'+x.port;
      if (x.type==='charging') {
        assert(!active.has(key));
        active.set(key,x);
      } else {
        const before=active.get(key);
        assert.equal(before.robotId,x.robotId);
        const supplied=x.battery-before.battery;
        assert(supplied>=0 && supplied<=(x.time-before.time)*op.rate+1e-7);
        active.delete(key);
      }
    }
    assert.equal(active.size,0);
  } else assert(carriers.every(d=>d.battery===100));
  const zones=s.zones.map(z=>z.service.last);
  assert(zones.every(t=>t>0 && t<=op.lastDelivery));
  return {unique:carriers.length,home:homes.at(-1).time,zones,added,used};
}

function trial(count,mode) {
  const [label,options]=modes[mode];
  const demo=count===36;
  const s=create({...base,count,target:demo ? 100 : 1000,
    ...(demo ? {seed:4,ports:3} : {}),...options});
  const initial=sum(s.drones,'battery');
  for (const [time,control,value] of [[18,'setRestriction',true],[20,'setPartition',true],
    [45,'setRestriction',false],[60,'setPartition',false]]) {
    s.step(time-s.time);
    assert(s[control](value),s.airspace.lastError || control);
  }
  s.step(6000);
  const {unique,home,zones,added,used}=check(s,initial);
  const e=s.energy;
  const row=[count,label,unique,...zones.map(fmt),fmt(s.operation.lastDelivery),fmt(home),fmt(s.time),
    fmt(e ? e.fullAt : s.time),e?.early ?? '—',e?.used ?? '—',s.operation.peakQueue,fmt(added),fmt(used)];
  console.log('| '+row.join(' | ')+' |');
}
if (require.main===module) {
  const [n,...ids]=process.argv.slice(2);
  const counts=n ? [Number(n)] : [36,500,1000];
  const modesToRun=ids.length ? ids : Object.keys(modes);
  assert(counts.every(n=>[36,100,250,500,1000].includes(n)));
  assert(modesToRun.every(id=>Object.hasOwn(modes,id)));
  console.log('| Filo | Kural | Taşıyıcı | Sağlık | Su | Gıda | Son teslim | Dönüş | Bitiş | Tam dolum* | Kısmi çıkış | Rezervasyon | En uzun sıra | Yüklenen | Tüketilen |');
  console.log('|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const count of counts) for (const id of modesToRun) trial(count,id);
}
