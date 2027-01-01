'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, RADIUS, sweptDistance2 } = require('../src/engine.js');
const geo = require('../src/airspace.js');

const service = {
  scenario:'continuous', hiveMode:'smart', policy:'fairDance', ports:24,
  environment:'wind', altitude:'layers', coordination:'local', channel:'adaptive',
  autoFail:false, autoSurge:true, autoOutage:true, power:'mixed', seed:42,
};

function checkGround(points) {
  for (let i=0; i<points.length; i++) {
    const p = points[i];
    assert(geo.clear(p,p,geo.restricted));
    for (let j=0; j<i; j++) {
      const q = points[j];
      assert((p.x-q.x)**2+(p.y-q.y)**2 >= 14**2-1e-8);
    }
  }
}

test('the legacy weather snapshot samples neighbors before staging the next departures', () => {
  const s = create({drill:'weather'});
  s.step(16);
  assert.equal(s.drones[3].neighbors,5);
  assert(Math.abs(s.drones[3].density-0.5163636363636365)<1e-12);
});

test('large fleets require a three-hive continuous operation with multiple layers', () => {
  for (const count of [100.5,1001,Infinity]) assert.throws(()=>create({...service,count}),RangeError);
  assert.throws(()=>create({count:101}),RangeError);
  assert.throws(()=>create({...service,count:101,hiveMode:'single'}),RangeError);
  assert.throws(()=>create({...service,count:101,altitude:'low',coordination:'central',channel:'instant'}),RangeError);
  const small = create({...service,count:100});
  assert.equal(small.discovery.waveSize,49);
  assert(small.hubs.every(h=>h.pads.length===100));
  const next = create({...service,count:101,hiveMode:'nearest',altitude:'adaptive'});
  assert.equal(next.drones.length,101);
  assert.equal(next.discovery.waveSize,49);
});

test('all 500 launch positions and every spare diversion pad are clear even with R1 closed', () => {
  const s = create({...service,count:500});
  assert.equal(s.net.connected,500);
  const scouts = s.drones.filter(d=>d.role==='scout');
  assert.equal(scouts.length,3);
  assert.deepEqual(s.hubs.map(h=>s.drones.filter(d=>d.hubId===h.id).length),[166,166,165]);
  for (const h of s.hubs) {
    assert.equal(h.pads.length,500);
    assert(h.pads.every(p=>Math.hypot(p.x-h.x,p.y-h.y)<=s.net.range));
  }
  for (const d of s.drones) assert.deepEqual(d.home,{x:d.x,y:d.y});
  checkGround(s.drones);
  checkGround([...scouts,...s.hubs.flatMap(h=>h.pads)]);
});

test('250 robots reserve 96 distinct deliveries and preserve swept separation in a split network', () => {
  const s = create({...service,count:250,target:1000});
  s.step(18);
  assert(s.setRestriction(true));
  s.step(2);
  assert(s.setPartition(true));
  s.step(5);
  const wave = s.tasks.filter(t=>t.wave===1);
  assert.equal(wave.length,96);
  assert.equal(new Set(wave.map(t=>t.owner)).size,96);
  checkGround(wave.map(t=>t.slot));
  const flying = s.drones.filter(d=>d.state==='flight' && !d.staged);
  assert.equal(flying.length,96);
  assert(flying.some(d=>d.id>100));
  const before = flying.map(({x,y,z})=>({x,y,z}));
  let minimum = s.stats.minDistance;
  s.step();
  const moves = flying.map((d,i)=>({x:d.x-before[i].x,y:d.y-before[i].y,z:d.z-before[i].z}));
  for (let i=0; i<flying.length; i++) {
    for (let j=0; j<i; j++) {
      minimum = Math.min(minimum,Math.sqrt(sweptDistance2(before[i],before[j],moves[i],moves[j])));
    }
  }
  assert(Math.abs(s.stats.minDistance-minimum)<1e-9);
  assert(s.stats.minDistance>2*RADIUS);
  assert.equal(s.airspace.violations,0);
  assert.equal(s.stats.collisions,0);
});

test('500 robots divert to the only open hive and rotate fresh couriers into the next wave', () => {
  const s = create({...service,count:500,target:120});
  s.step(18);
  assert(s.setRestriction(true));
  s.step(2);
  assert(s.setPartition(true));
  s.step(5);
  assert.equal(s.operation.sorties,96);
  assert(s.setHub(2,false));
  assert(s.setHub(3,false));
  s.step(20);
  assert(s.setRestriction(false));
  s.step(15);
  assert(s.operation.diversions>0);
  assert(s.drones.filter(d=>d.state==='returning').every(d=>d.hubId===1));
  checkGround(s.drones.map(d=>d.home));
  assert(s.setHub(2,true));
  assert(s.setHub(3,true));
  assert(s.setPartition(false));
  s.step(500);
  assert(s.finished && !s.stranded);
  assert.equal(s.stats.delivered,120);
  assert.equal(s.operation.returns,120);
  assert.equal(s.drones.filter(d=>d.sorties===1).length,120);
  assert(s.tasks.every(t=>t.status==='delivered'));
  assert.equal(s.airspace.violations,0);
  assert.equal(s.stats.collisions,0);
  assert(s.stats.minDistance>2*RADIUS);
});
