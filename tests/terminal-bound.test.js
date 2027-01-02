'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {jobTicks,computeBound,diagnose}=require('../scripts/terminal-bound');
const near=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('terminal bound distinguishes continuous energy, rounded tick work, and fixed local capacity',()=>{
  const r=computeBound(20,6,[
    {id:1,ports:2,docks:[{id:1,port:1,points:6}],queue:[{id:2,points:12},{id:3,points:6.01}]},
    {id:2,ports:1,docks:[],queue:[{id:4,points:1}]}
  ],21);
  assert.equal(jobTicks(6.01,6),31);
  near(r.remainingChargePoints,25.01);
  near(r.remainingPortSeconds,4.2);
  near(r.continuousPooledLowerBound,20+25.01/18);
  near(r.idealPooledLowerBound,21.4);
  near(r.fixedHiveLowerBound,20+121/60);
  near(r.localLptProjection,20+61/30);
  near(r.portSecondsOverBudget,1.2);
  near(r.equivalentChargePointsOverBudget,7.2);
  near(r.rawChargePointsOverBudget,7.01);
});
test('terminal bound preserves active port assignments and rejects duplicate job IDs or invalid ports',()=>{
  const s=[{id:1,ports:2,docks:[{id:1,port:2,points:12}],queue:[{id:2,points:24}]}];
  const r=computeBound(5,6,s,4);
  assert(r.deadlineBeforeReturn);
  near(r.idealPooledLowerBound,8);
  near(r.localLptProjection,9);
  assert.throws(()=>computeBound(5,6,[{...s[0],queue:[{id:1,points:1}]}]));
  assert.throws(()=>computeBound(5,6,[{...s[0],docks:[{id:1,port:3,points:2}]}]));
});
test('exact last-return observation leaves the deterministic small operation intact',()=>{
  const r=diagnose(36,4,'disrupted',600);
  assert.equal(r.delivered,100);
  assert.equal(r.returns,100);
  assert.equal(r.relocation,false);
  near(r.lastDelivery,257+5/30);
  near(r.lastNormalReturn,269+.1);
  near(r.bound.time,r.lastNormalReturn);
  near(r.ready,297+.1);
  assert(r.ready>=r.bound.fixedHiveLowerBound-1e-8);
  assert.equal(r.collisions+r.failed+r.violations,0);
});
