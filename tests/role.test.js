'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, DT } = require('../src/engine.js');

const fleet = overrides => create({ scenario:'continuous', count:4, target:12, power:'full',
  autoFail:false, autoOutage:false, autoSurge:false, ...overrides });
const events = (s,type) => s.events.filter(e => e.type === type);
const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);
function until(s,ready,seconds=1200) {
  const deadline = s.time+seconds;
  while (!ready() && !s.finished && s.time < deadline) s.step();
  assert.ok(ready(), 'Missing state at '+s.time+' ('+s.endReason+')');
}

function checkComplete(s,target) {
  s.step(9000);
  assert.ok(s.finished && !s.stranded, 'Unexpected end at '+s.time+' ('+s.endReason+')');
  assert.equal(s.stats.delivered,target);
  assert.equal(s.tasks.length,target);
  assert.equal(new Set(events(s,'delivered').map(e => e.taskId)).size,target);
  assert.equal(s.discovery.pending,0);
  assert.equal(s.net.pending,0);
  assert.equal(s.stats.collisions,0);
  assert.equal(s.operation.queue.length+s.operation.docks.length,0);
  for (const d of s.drones) {
    if (d.role !== 'carrier' || d.state === 'failed') continue;
    assert.equal(d.state,'done');
    assert.ok(distance(d,d.home)<1e-7);
    assert.equal(d.battery,100);
  }
}

test('one carrier covers a failed scout and still delivers 100 pods, including a separate +2 run', () => {
  for (const extra of [0,2]) {
    const s = fleet({ count:12, target:100 });
    for (let id=5; id<=12; id++) assert.ok(s.fail(id));
    s.step(13);
    assert.equal(s.discovery.reported,3);
    assert.ok(s.fail(1));
    s.step(5);
    if (extra) assert.ok(s.addNeed('A',extra));
    assert.equal(s.tasks.length,100);
    assert.equal(s.drones[3].temporaryScout,true);
    checkComplete(s,100+extra);
    const d = s.drones[3];
    assert.equal(d.role,'carrier');
    assert.equal(s.discovery.resumed,s.discovery.temporaryScans);
    assert.equal(s.discovery.resumed,events(s,'resumed').length);
    assert.equal(d.sorties,100+extra);
    assert.equal(s.operation.returns,d.sorties+s.discovery.resumed);
    assert.equal(d.charges,s.operation.returns);
    assert.ok(events(s,'replacement').every(e => e.temporary && e.robotId === 4));
    assert.ok(events(s,'resumed').every(e => e.reason === 'reported' && e.robotId === 4));
    const newReports = events(s,'reported').filter(e => e.robotId === 4);
    assert.equal(newReports.length,extra ? 1 : 0);
    if (extra) {
      assert.equal(newReports[0].amount,2);
      assert.ok(newReports[0].time < events(s,'resumed')[0].time);
    }
  }
});

test('the temporary scout follows the sensor strip and returns to its own pad before loading', () => {
  const s = fleet({power:'limited',ports:1});
  const d = s.drones[3], z = s.zones[0];
  assert.ok(s.fail(1));
  let scanned = false;
  until(s, () => d.temporaryScout);
  for (let n=0; n<90/DT && d.state !== 'loading'; n++) {
    const { x,y,battery,state } = d;
    s.step();
    const travel = distance(d,{x,y});
    assert.ok(travel <= 75*DT+1e-8);
    assert.ok(d.battery >= s.net.reserve);
    const expected = state === 'charging' ? Math.min(100,battery+6*DT) : battery-travel/24;
    assert.ok(Math.abs(expected-d.battery)<1e-7);
    if (!scanned && z.detected) {
      assert.ok(distance(d,z)<=s.discovery.radius);
      scanned = true;
    }
    if (d.state === 'charging' || d.state === 'loading') assert.ok(distance(d,d.home)<1e-8);
    if (d.temporaryScout) assert.equal(d.taskId,null);
  }
  assert.ok(scanned);
  assert.equal(d.state,'loading');
  assert.equal(d.battery,100);
  assert.equal(d.role,'carrier');
  assert.equal(d.temporaryScout,false);
  const transitions = s.events.filter(e => e.robotId===d.id && e.type!=='detected').map(e => e.type);
  assert.deepEqual(transitions.slice(-8),[
    'replacement','reported','resumed','returning','home','waiting','charging','charged',
  ]);
  checkComplete(s,12);
});

test('a new need remains invisible until the next scheduled visit or the final patrol', () => {
  const s = fleet();
  s.step(13);
  assert.ok(s.fail(1));
  until(s, () => s.discovery.wave === 1);
  assert.ok(s.addNeed('A'));
  until(s, () => s.discovery.wave === 4);
  assert.equal(s.tasks.length,12);
  assert.equal(s.discovery.temporaryScans,1);
  until(s, () => s.tasks.length === 14);
  assert.equal(s.discovery.wave,4);
  assert.equal(s.discovery.temporaryScans,2);
  until(s, () => s.stats.delivered === 14);
  assert.ok(s.addNeed('A'));
  assert.equal(s.tasks.length,14);
  checkComplete(s,16);
  assert.equal(events(s,'reported').filter(e => e.target === 'A').length,3);
});

test('a permanent replacement returns to transport if the remaining carrier later fails', () => {
  const s = fleet({count:5});
  s.step(13);
  assert.ok(s.fail(1));
  until(s, () => events(s,'replacement').length === 1);
  const [replacement] = events(s,'replacement');
  assert.equal(replacement.temporary,false);
  const scout = s.drones[replacement.robotId-1];
  until(s, () => scout.state === 'watch');
  const carrier = s.drones.find(d => d.role === 'carrier');
  assert.ok(s.fail(carrier.id));
  checkComplete(s,12);
  assert.equal(scout.role,'carrier');
  assert.equal(events(s,'resumed')[0].robotId,scout.id);
  assert.equal(scout.sorties,12);
});

test('an offline temporary scan times out, returns, and rereads its unsent demand on site', () => {
  const s = fleet();
  s.step(13);
  assert.ok(s.fail(1));
  s.step(5);
  assert.ok(s.addNeed('A'));
  assert.ok(s.mute(4,true));
  until(s, () => s.drones[3].state === 'watch');
  const start = s.time;
  until(s, () => s.discovery.resumed === 1,6);
  assert.equal(events(s,'resumed')[0].reason,'timeout');
  assert.ok(Math.abs(s.time-start-5)<=DT);
  assert.equal(s.tasks.length,12);
  assert.ok(s.mute(4,false));
  until(s, () => s.discovery.wave === 1);
  assert.equal(s.tasks.length,12);
  checkComplete(s,14);
  const [report] = events(s,'reported').filter(e => e.robotId === 4);
  assert.equal(report.amount,2);
  assert.ok(report.time>events(s,'replacement')[1].time);
});

test('an unrelated silent scout cannot cause an endless series of empty patrols', () => {
  const s = fleet();
  assert.ok(s.mute(2,true));
  s.step(13);
  assert.ok(s.fail(1));
  s.step(1800);
  assert.ok(s.finished && s.stranded);
  assert.equal(s.endReason,'unreported');
  assert.equal(s.stats.delivered,8);
  assert.equal(s.discovery.temporaryScans,3);
  assert.equal(s.stats.collisions,0);
});

test('a failed temporary scout never resumes transport or occupies a charger', () => {
  const s = fleet();
  s.step(13);
  assert.ok(s.fail(1));
  s.step(5);
  assert.ok(s.drones[3].temporaryScout);
  assert.ok(s.fail(4));
  s.step(120);
  assert.ok(s.stranded);
  assert.equal(s.endReason,'capacity');
  assert.equal(s.discovery.resumed,0);
  assert.equal(s.operation.cycles,0);
  assert.equal(s.drones[3].state,'failed');
});
