'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {create}=require('../src/engine');
const {options}=require('../scripts/dynamic-sweep');
const {trial}=require('../scripts/relocation-sweep');

const opts={...options,count:500,target:100,ports:12,seed:42,
  dynamicCapacity:true,predictiveCharging:true,adaptiveFleet:true,
  multiObjective:true,chargeBalance:true,relocation:true};
const history=(s,type)=>s.events.filter(e=>e.type===type).map(e=>
  [e.taskId,e.robotId,e.hubId,e.time]);

test('energy-aware relocation is opt-in, requires relocation and has an observable matching preset',()=>{
  assert.throws(()=>create({...opts,relocation:false,relocationEfficiency:true}),RangeError);
  assert.throws(()=>create({...opts,relocationEfficiency:1}),RangeError);
  const base=create(opts),efficient=create({...opts,relocationEfficiency:true});
  assert.equal(base.relocationEfficiency,false);
  assert(!('plannedEnergy' in base.operation.relocation));
  assert.equal(efficient.operation.relocation.plannedEnergy,0);
  assert.equal(efficient.operation.relocation.forecastTailSaved,0);
  assert.equal(efficient.operation.relocation.deferred,0);
  const demo=create({drill:'relocationefficiency'});
  assert(demo.relocationEfficiency&&demo.relocation&&demo.chargeBalance&&demo.multiObjective);
  assert.equal(demo.drones.length,500);
  assert.equal(demo.operation.target,100);
  assert.equal(demo.operation.ports,12);
});

test('energy-aware relocation cannot create a transfer during a delivery mission',()=>{
  const base=create(opts),efficient=create({...opts,relocationEfficiency:true});
  for(const s of [base,efficient]) s.step(4);
  assert.equal(efficient.operation.relocation.evaluated,0);
  assert.equal(efficient.operation.relocation.accepted,0);
  assert.equal(efficient.operation.relocation.deferred,0);
  assert(!efficient.drones.some(d=>d.relocating));
  assert.deepEqual(efficient.events,base.events);
  assert.deepEqual(efficient.drones,base.drones);
});

test('500 real robots/100 capsules keep exact mission history and reduce terminal transfer energy',()=>{
  const old=trial(500,true,42,'disrupted',100,false,true).s;
  const now=trial(500,true,42,'disrupted',100,true,true).s;
  const none=trial(500,false,42,'disrupted',100,false,true).s;
  for(const type of ['sortie','delivered','home']) {
    assert.deepEqual(history(old,type),history(now,type));
    assert.deepEqual(history(none,type),history(now,type));
  }
  const r=now.operation.relocation;
  assert(r.accepted>0&&r.accepted===r.arrived&&r.failed===0);
  assert(r.energy<old.operation.relocation.energy);
  assert(now.time<none.time);
  assert(r.plannedEnergy>0&&r.forecastTailSaved>0);
  assert.equal(now.stats.collisions+now.airspace.violations,0);
});
