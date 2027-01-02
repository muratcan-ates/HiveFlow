'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {create,RADIUS}=require('../src/engine.js');
const geo=require('../src/airspace.js');
const radio=require('../src/radio.js');
const {domain}=require('../src/mesh.js');
const service={count:1000,target:100,scenario:'continuous',environment:'wind',altitude:'layers',
  hiveMode:'smart',ports:24,policy:'fairDance',power:'full',autoFail:false};
function checkRadio(s){
  const isolated=s.mesh.split;
  const roots=s.net.stations.filter(p=>{
    const id=isolated ? domain(p) : p.hubId;
    return !id || s.hubs[id-1].online;
  });
  const current=radio.connect(s.drones,roots,s.net.range,s.net.blackout,isolated ? domain : null);
  assert.equal(s.net.connected,current.connected);
  assert.equal(s.net.maxHops,current.maxHops);
  assert.deepEqual(s.net.routes,current.routes);
  assert.deepEqual(s.net.links,current.links);
}
test('1,000 robots share the 500-robot map and remain within the aircraft limit',()=>{
  const ref=create({...service,count:500});
  for(const [count,environment,altitude] of [[501,'clear','layers'],[750,'urban','adaptive'],[1000,'wind','layers']]){
    const s=create({...service,count,environment,altitude});
    assert.equal(s.drones.length,count);
    assert.equal(s.net.connected,count);
    assert.equal(s.drones.filter(d=>d.role==='scout').length,3);
    assert.equal(s.discovery.waveSize,96);
    assert.deepEqual(s.hubs.map(h=>h.pads),ref.hubs.map(h=>h.pads));
    assert.equal(new Set(s.drones.map(d=>d.home.x+','+d.home.y)).size,count);
    assert(s.drones.every(d=>d.x===d.home.x&&d.y===d.home.y&&geo.clear(d,d,geo.restricted)));
  }
  assert.throws(()=>create({...service,count:1001}),RangeError);
  assert.throws(()=>create({...service,hiveMode:'single'}),RangeError);
  assert.throws(()=>create({...service,altitude:'low'}),RangeError);
});
test('a second closure cannot overbook the remaining site',()=>{
  const s=create({...service,target:96,autoSurge:false});
  s.step(14);
  assert(s.setRestriction(true));
  s.step(6);
  assert(s.setPartition(true));
  s.step(5);
  assert.equal(s.operation.sorties,96);
  assert(s.setHub(2,false));
  const pads=s.hubs[0].pads;
  s.hubs[0].pads=pads.slice(0,333);
  const before=s.drones.map(d=>[d.state,d.hubId,d.taskId,d.home]),ports=s.operation.activePorts;
  assert.equal(s.setHub(3,false),false);
  assert.equal(s.airspace.lastError,'capacity');
  assert.equal(s.events.at(-1).type,'hubRejected');
  assert(s.hubs[2].online);
  assert.equal(s.operation.activePorts,ports);
  assert.deepEqual(s.drones.map(d=>[d.state,d.hubId,d.taskId,d.home]),before);
  s.hubs[0].pads=pads;
  assert(s.setHub(3,false));
  s.step(20);
  assert(s.setRestriction(false));
  s.step(15);
  assert(s.operation.diversions>0);
  assert(s.drones.filter(d=>d.state==='returning').every(d=>d.hubId===1));
  assert.equal(new Set(s.drones.map(d=>d.home.x+','+d.home.y)).size,1000);
  assert(s.setHub(2,true));
  assert(s.setHub(3,true));
  assert(s.setPartition(false));
  s.step(500);
  assert(s.finished&&!s.stranded);
  assert.equal(s.stats.delivered,96);
  assert.equal(s.operation.returns,96);
  assert.equal(s.stats.collisions+s.airspace.violations,0);
  assert(s.stats.minDistance>2*RADIUS);
  checkRadio(s);
});
test('final charging keeps radio snapshots and manual controls live',()=>{
  const s=create({...service,count:501,target:12,ports:3});
  s.step(8);
  assert(s.net.blackout);
  checkRadio(s);
  s.step(5);
  checkRadio(s);
  while(s.operation.returns<12&&s.time<120)s.step(1);
  assert.equal(s.operation.returns,12);
  assert(!s.finished);
  s.step(1);
  checkRadio(s);
  assert(s.mute(17,true));
  assert(!s.net.routes.has(17));
  assert(s.setPartition(true));
  s.step(1);
  checkRadio(s);
  assert(s.mute(17,false));
  assert(s.setPartition(false));
  s.step(500);
  checkRadio(s);
  assert(s.finished&&!s.stranded);
  assert.equal(s.stats.delivered,12);
  assert.equal(s.operation.docks.length+s.operation.queue.length,0);
});
