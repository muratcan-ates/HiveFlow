#!/usr/bin/env node
'use strict';

// Identical controls within each pair. Times are simulated seconds.
const assert = require('node:assert/strict');
const { create, RADIUS } = require('../src/engine.js');
const fmt = x => x.toFixed(2).replace('.',',');
let runs = 0, deliveries = 0;

function check(s,label) {
  s.step(6000);
  const op = s.operation, n = op.target;
  assert.ok(s.finished && !s.stranded,label+' · '+s.endReason+' · '+s.time);
  assert.equal(s.net.pending+s.net.reservations.size+s.discovery.pending,0,label);
  assert.equal(s.stats.collisions,0,label);
  assert.ok(s.stats.minDistance > 2*RADIUS,label);
  assert.equal(s.stats.failed,s.drill === 'hub' ? 0 : 1,label);
  assert.equal(s.stats.failed,s.stats.recovered,label);
  assert.equal(s.stats.delivered,n,label);
  assert.equal(s.tasks.length,n,label);
  const drops = s.events.filter(e => e.type === 'delivered');
  assert.equal(drops.length,n,label);
  assert.equal(new Set(drops.map(e => e.taskId)).size,n,label);
  assert.equal(drops.at(-1).time,op.lastDelivery,label);
  for (const e of drops) {
    const task = s.tasks[e.taskId-1];
    assert.equal(task.status,'delivered',label);
    assert.equal(task.owner,e.robotId,label);
    assert.equal(task.hubId,e.hubId,label);
  }
  for (const d of s.drones) {
    assert.ok(d.battery >= s.net.reserve && d.battery <= 100,label);
    if (d.state === 'failed' || d.role !== 'carrier') continue;
    assert.equal(d.state,'done',label);
    assert.equal(d.battery,100,label);
    assert.ok(Math.hypot(d.x-d.home.x,d.y-d.home.y) < 1e-7,label);
  }
  // Rebuild local service from the log, independently of the counters.
  let wait = 0;
  for (const h of s.hubs) {
    const line = [], active = new Set();
    let cycles = 0, online = true;
    for (const e of s.events) {
      if (e.hubId !== h.id) continue;
      if (e.type === 'hubDown') online = false;
      if (e.type === 'hubUp') online = true;
      if (e.type === 'waiting') line.push(e);
      if (e.type === 'charging') {
        const entry = line.shift();
        assert.ok(online && !active.has(e.robotId) && active.size < h.ports,label);
        assert.equal(entry?.robotId,e.robotId,label);
        assert.equal(e.time-entry.time,e.wait,label);
        wait += e.wait;
        active.add(e.robotId);
      }
      if (e.type === 'charged') {
        assert.ok(online && active.delete(e.robotId),label);
        cycles++;
      }
    }
    assert.equal(line.length+active.size+h.docks.length+h.queue.length+h.parked.length,0,label);
    assert.equal(cycles,h.cycles,label);
    assert.equal(h.delivered,drops.filter(e => e.hubId === h.id).length,label);
  }
  assert.ok(Math.abs(op.waitTotal-wait)<1e-6,label);
  for (const [key,total] of [['ports',op.ports],['delivered',n],['departures',op.sorties],['cycles',op.started]]) {
    assert.equal(s.hubs.reduce((sum,h)=>sum+h[key],0),total,label);
  }
  runs++;
  deliveries += n;
  console.log([label, 'K1/K2/K3 '+s.hubs.map(h=>h.delivered).join('/'),
    'ortalama bekleme '+fmt(wait/op.started), 'son teslim '+fmt(op.lastDelivery),
    'bitiş '+fmt(s.time), 'en yakın geçiş '+fmt(s.stats.minDistance)].join(' · '));
}

const drill = create({drill:'hub'});
check(drill,'K2 arızası');
assert.equal(drill.operation.reassigned,6);
assert.deepEqual(drill.events.filter(e => e.type === 'reassigned').map(e=>e.hubId).sort(),[1,1,1,1,3,3]);
const cases = [[36,100,12],[100,1000,3],[100,1000,12],[100,1000,24],[100,1000,3,true],[100,1000,12,true]];
for (const [count,target,ports,outage] of cases) {
  for (const hiveMode of ['nearest','smart']) {
    const s = create({scenario:'continuous',count,target,ports,hiveMode,policy:'fairDance',
      power:'mixed',mode:'density',autoFail:true,autoOutage:true,autoSurge:true});
    if (outage) {
      s.step(15);
      assert.ok(s.setHub(2,false));
      assert.equal(s.operation.activePorts,ports-s.hubs[1].ports);
      s.step(90);
      assert.ok(s.setHub(2,true));
    }
    check(s,[count+' robot',target+' kapsül',ports+' şarj noktası',hiveMode,
      outage ? 'K2 arızası' : 'tümü açık'].join(' · '));
  }
}
console.log(runs+' koşu · '+deliveries+' teslim · 0 temas adımı');
