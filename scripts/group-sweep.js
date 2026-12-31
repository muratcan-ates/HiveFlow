#!/usr/bin/env node
'use strict';

// Run each comparison in a new world. Only the group option changes
// within each pair. Shorter recovery drills are reported separately.
const {create,RADIUS}=require('../src/engine.js');
const assert=require('node:assert/strict');
const {fmt}=require('./channel-sweep.js');
const base={scenario:'continuous',environment:'wind',altitude:'layers',coordination:'local',
  peerRange:120,ports:12,hiveMode:'smart',policy:'fairDance',mode:'density',power:'mixed',
  autoSurge:true,autoOutage:true,autoFail:false,channel:'adaptive',radioPower:true,
  loss:20,delayMs:300,seed:42};
const cost=x=>x.toFixed(3).replace('.',',');
const sum=(items,key)=>items.reduce((n,d)=>n+d.radioEnergy[key],0);

function trial(count,subswarm,failure) {
  const target=failure ? 200 : 1000, start=performance.now();
  const s=create({...base,count,subswarm,target});
  const g=s.groups;
  const at=t=>s.step(t-s.time);
  at(18);
  assert(s.setRestriction(true));
  at(20);
  assert(s.setPartition(true));
  at(24);
  if (failure) {
    const leader=g.candidate, team=g.teamOf(leader);
    assert(s.failLeader());
    assert.equal(g.last.time,24);
    assert.equal(g.last.reason,'failed');
    assert.equal(g.last.from,leader);
    assert.equal(g.last.groupId,team.id);
    assert(leader!==g.last.robotId && team.members.includes(g.last.robotId));
    assert.equal(s.drones[leader-1].hubId,s.drones[g.last.robotId-1].hubId);
  }
  at(25);
  const airborne=s.drones.filter(d=>d.role==='carrier' && d.state!=='failed' && d.z>0).length;
  at(45);
  assert(s.setRestriction(false));
  at(60);
  assert(s.setPartition(false));
  s.step(6000);
  const elapsed=(performance.now()-start)/1000;
  const p=s.peers,c=p.channel,e=c.energy,f=s.airspace.energy;
  const events=type=>s.events.filter(x=>x.type===type);
  assert(s.finished && !s.stranded,s.endReason || 'unfinished');
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  assert.equal(s.mesh.merges,1);
  assert.equal(s.net.pending+s.discovery.pending+s.mesh.pending+c.pending+s.net.reservations.size,0);
  assert(s.drones.every(d=>d.state==='failed' || (d.z===0 && d.battery>=s.net.reserve && !d.staged)));
  const delivered=events('delivered');
  for (const n of [s.stats.delivered,s.operation.returns,s.tasks.length,delivered.length,
    new Set(delivered.map(x=>x.taskId)).size]) assert.equal(n,target);
  for (const x of delivered) {
    const task=s.tasks[x.taskId-1];
    assert.equal(task.owner,x.robotId);
    assert.equal(task.status,'delivered');
  }
  for (const n of [s.stats.failed,s.stats.handovers,s.stats.recovered,s.operation.sorties-target,
    g?.failovers || 0]) assert.equal(n,Number(failure));
  if (failure) {
    const fault=events('failed')[0], pickup=events('handover')[0], recovered=events('recovered')[0];
    assert.equal(pickup.from,fault.robotId);
    assert.equal(fault.taskId,pickup.taskId);
    assert.equal(recovered.taskId,fault.taskId);
    assert.equal(recovered.robotId,pickup.robotId);
    assert(pickup.time>fault.time && recovered.time>pickup.time);
  }
  assert.equal(c.sent,c.received+c.dropped+c.rejected);
  assert.equal(c.sent,e.txCount);
  assert.equal(c.received,e.rxCount);
  for (const k of ['txCount','rxCount','txCost','rxCost','total']) assert(Math.abs(e[k]-sum(s.drones,k))<1e-6);
  assert.equal(p.plans,p.coordinated+p.solo+p.fallbacks);
  if (g) {
    assert.equal(g.active+g.teams.length,0);
    assert.equal(g.formed,events('groupFormed').length);
    assert.equal(g.formed,events('groupClosed').length);
    assert.equal(g.guided,events('groupGuide').length);
    assert.equal(g.changes,events('groupLeader').length);
    assert(g.guided>0 && g.relays>0);
  }
  const carriers=s.drones.filter(d=>d.role==='carrier' && d.sorties>0).length;
  if (!failure) assert.equal(carriers,count-3);
  const mode=failure ? 'Arıza' : subswarm ? 'Açık' : 'Kapalı';
  console.log('| '+[count,target,mode,carriers,airborne,g?.peak||0,g?.guided||0,c.sent,
    cost(e.total),cost(f),cost(e.total+f),p.fallbacks,fmt(s.time)].join(' | ')+' |');
  console.error(count,mode,elapsed.toFixed(2)+' s');
  return s.stats.delivered;
}

const counts=process.argv.length>2 ? process.argv.slice(2).map(Number) : [100,250,500];
assert(counts.every(n=>[100,250,500].includes(n)));
console.log('| Filo | Kapsül | Grup | Taşıyıcı | 25. sn | Grup zirvesi | Rehberlik | Paket | Radyo | Uçuş | Toplam | Merkez | Bitiş (sn) |');
console.log('|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
let delivered=0;
for (const count of counts) {
  delivered+=trial(count,false,false);
  delivered+=trial(count,true,false);
  delivered+=trial(count,true,true);
}
console.log('\n'+counts.length*3+' koşu · '+delivered+' teslimat · 0 temas · 0 saha ihlali');
