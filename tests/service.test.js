'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {create} = require('../src/engine.js');
const run = extra => create({scenario:'continuous',count:12,target:100,...extra});
const events = (s,type) => s.events.filter(e => e.type === type);
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-7, a+' vs '+b);

test('an accumulated report preserves first sight times for each new pod', () => {
  for (const scenario of ['discovery','continuous']) {
    const s = run({scenario,autoFail:false,autoSurge:false});
    s.mute(2,true);
    s.step(30);
    s.addNeed('B',2);
    s.step(.1);
    assert(!s.tasks.some(t => t.target === 'B'));
    s.mute(2,false);
    s.step(1);
    const jobs = s.tasks.filter(t => t.target === 'B');
    const report = events(s,'reported').find(e => e.target==='B');
    assert.equal(report.amount,scenario === 'continuous' ? 35 : 4);
    near(report.wait,scenario === 'continuous' ? 19.44 : 10.45);
    near(report.oldestWait,20.60);
    near(report.latestWait,.30);
    assert.equal(jobs.length,report.amount);
    for (const [i,job] of jobs.entries()) {
      near(job.reportedAt,report.time);
      near(job.reportedAt-job.observedAt,i < jobs.length-2 ? report.oldestWait : report.latestWait);
    }
  }
});

test('a new batch cannot overwrite the timestamp of a packet already in flight', () => {
  const s = run({autoFail:false,autoSurge:false,autoOutage:false});
  s.step(9.8);
  s.addNeed('B',3);
  s.step(.8);
  const b = events(s,'reported').filter(e => e.target === 'B');
  assert.deepEqual(b.map(e => e.amount),[33,3]);
  const [first,second] = events(s,'detected').filter(e=>e.target === 'B');
  near(b[0].wait,b[0].time-first.time);
  near(b[1].wait,b[1].time-second.time);
  assert.equal(s.discovery.repeated,0);
});

test('a replacement counts repeated sightings separately and logs a missed failure', () => {
  const s = run();
  s.step(10);
  s.fail(2);
  s.step(40);
  assert.equal(s.discovery.observed,100);
  assert.equal(s.discovery.repeated,30);
  assert.equal(s.tasks.length,100);
  assert.deepEqual(events(s,'failed').map(e=>e.robotId),[2]);
  assert.deepEqual(events(s,'skippedFailure').map(e=>[e.time,e.reason]),[[20,'noFlight']]);
  const scans = events(s,'detected').filter(e=>e.target==='B');
  assert.deepEqual(scans.map(e=>[e.amount,e.repeated]),[[30,0],[0,30]]);
  const report = events(s,'reported').find(e=>e.target==='B');
  near(report.wait,report.time-scans[0].time);
  assert.equal(s.tasks.filter(t=>t.target==='B').length,30);
});

test('a replacement can report both previously seen and new pods in one reading', () => {
  const s = run({autoFail:false,autoSurge:false});
  s.step(10);
  s.fail(2);
  s.addNeed('B');
  s.step(20);
  const b = events(s,'detected').filter(e=>e.target==='B');
  assert.deepEqual(b.map(e=>[e.amount,e.repeated]),[[33,0],[2,33]]);
  assert.equal(s.discovery.observed,102);
  assert.equal(s.discovery.repeated,33);
  const report = events(s,'reported').find(e=>e.target==='B');
  near(report.wait,report.time-(33*b[0].time+2*b[1].time)/35);
  assert.equal(s.tasks.length,102);
  assert.equal(events(s,'skippedFailure').length,0);
});

test('drills preserve operator timing under batching, even with unrelated controls', () => {
  assert.throws(()=>create({drill:'bogus'}),RangeError);
  for (const drill of ['handover','scout']) {
    const a = create({drill,count:36,autoSurge:true,target:12,ports:1});
    const b = create({drill});
    a.step(90);
    for(let t=0;t<90;t++) b.step(1);
    assert.deepEqual(a.events,b.events);
    assert.deepEqual(a.tasks,b.tasks);
    assert.equal(a.drones.length,12);
    assert.equal(a.operation.ports,12);
    assert.equal(a.net.power,'full');
    assert.equal(a.stats.collisions,0);
    if (drill === 'scout') {
      assert.deepEqual(events(a,'surge').map(e=>[e.time,e.target,e.reason]),[[18,'A','drill']]);
      assert.equal(a.operation.target,102);
      assert.equal(a.stats.failed,9);
      assert.equal(a.discovery.resumed,1);
      assert.equal(a.tasks.length,102);
    } else {
      assert.equal(a.stats.recovered,1);
      assert.equal(events(a,'muted').length,7);
      assert.equal(events(a,'delivered')[1].taskId,35);
      assert.equal(a.net.invalidated,0);
    }
  }
});

test('manual additions cannot consume the two slots planned in the scout drill', () => {
  const s = create({drill:'scout'});
  assert(!s.addNeed('A',1100));
  assert(s.addNeed('C',1098));
  s.step(19);
  assert.equal(s.operation.target,1200);
  assert(!s.canAddNeed('A'));
});

test('fair scheduling apportions a group by demand and priority without changing older policies', () => {
  assert.throws(()=>create({scenario:'discovery',policy:'fairDance'}),RangeError);
  for (const [policy,counts] of [['dance',[14,2,1]],['fairDance',[9,5,3]],['roundRobin',[6,6,5]]]) {
    const s = run({count:36,autoFail:false,autoSurge:false,policy});
    s.step(17);
    assert.deepEqual(Object.values(events(s,'wave')[0].allocations),counts);
  }
});

test('fair scheduling resets empty queues, counts selections across waves and serves small signals', () => {
  const s = run({count:4,autoFail:false,autoSurge:false,autoOutage:false,policy:'fairDance',target:12,power:'full'});
  s.addNeed('A',50);
  s.step(360);
  const waves = events(s,'wave').slice(0,6);
  assert.equal(waves.length,6);
  // After five A selections B and C are tied for the oldest missed service.
  // One wins, then the other must go next, even across wave boundaries.
  s.step(100);
  const sectors = events(s,'wave').slice(0,7).map(e=>Object.keys(e.allocations).find(k=>e.allocations[k]));
  assert.deepEqual([...new Set(sectors)].sort(),['A','B','C']);
  s.step(6000);
  assert.equal(s.stats.delivered,62);
  assert(s.zones.every(z => z.skips===0 && z.credit===0));
  assert.equal(s.stats.collisions,0);
});

test('regional timing counts one delivery per pod, includes recovery and freezes the five-minute count', () => {
  const s = create({drill:'handover'});
  s.step(80);
  assert.equal(s.zones[1].service.first,null);
  s.step(10);
  assert.equal(s.zones[1].service.by300,1);
  assert.equal(s.zones[1].service.longestGap,null);
  near(s.zones[1].service.first,events(s,'recovered')[0].time);
  s.step(210);
  const early = s.zones.map(z => z.delivered);
  s.step(420);
  for (const [i,z] of s.zones.entries()) {
    const times = events(s,'delivered').filter(e => e.target===z.id).map(e=>e.time);
    assert.equal(z.service.by300,early[i]);
    assert.equal(z.service.first,times[0]);
    assert.equal(z.service.last,times.at(-1));
    if (times.length>1) near(z.service.longestGap,Math.max(...times.slice(1).map((t,j)=>t-times[j])));
    else assert.equal(z.service.longestGap,null);
  }
});
