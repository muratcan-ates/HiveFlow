#!/usr/bin/env node
'use strict';

// Match radio outage, carrier failure, late demand, allocation policy and
// power profile across runs. All durations are simulated seconds.
const assert = require('node:assert/strict');
const { create, RADIUS } = require('../src/engine.js');
const decimal = x => x.toFixed(2).replace('.', ',');
const sum = (items, key) => items.reduce((n,item) => n+item[key],0);

// Replay the arrival and service events independently of the UI counters.
// Every queue entry in this matrix should receive exactly one full charge.
function checkService(s, label) {
  const op = s.operation;
  const queue = [], active = new Set();
  let peak = 0, starts = 0, total = 0, longest = 0;
  for (const e of s.events) {
    if (e.type === 'waiting') {
      queue.push(e);
      // Arrivals and admissions happen together. A free port is not a wait.
      peak = Math.max(peak,queue.length+active.size-op.ports);
    } else if (e.type === 'charging') {
      const entry = queue.shift();
      assert.equal(entry?.robotId,e.robotId,label);
      assert.ok(!active.has(e.robotId) && active.size < op.ports,label);
      active.add(e.robotId);
      const wait = e.time-entry.time;
      assert.equal(wait,e.wait,label);
      assert.ok(wait >= 0,label);
      starts++;
      total += wait;
      longest = Math.max(longest,wait);
    } else if (e.type === 'charged') {
      assert.ok(active.delete(e.robotId),label);
      assert.equal(e.battery,100,label);
    }
  }
  assert.equal(queue.length+active.size+op.queue.length+op.docks.length,0,label);
  assert.equal(starts,op.started,label);
  assert.equal(starts,op.cycles,label);
  assert.equal(peak,op.peakQueue,label);
  assert.equal(longest,op.maxWait,label);
  assert.equal(total,op.waitTotal,label);
}

function run(count,target,ports) {
  const label = count+' robot · '+target+' kapsül · '+ports+' şarj noktası';
  const s = create({ scenario:'continuous', count, target, ports, power:'mixed',
    policy:'dance', autoFail:true, autoOutage:true, autoSurge:true });
  const op = s.operation;
  const initialCharges = s.drones.filter(d => d.role === 'carrier' && d.battery < 85).length;
  assert.equal(s.tasks.length,0,label);
  s.step(120000);
  assert.ok(s.finished && !s.stranded,label+' · '+s.endReason+' · '+s.time);
  assert.equal(s.stats.collisions,0,label);
  assert.ok(s.stats.minDistance > 2*RADIUS,label);
  assert.equal(s.stats.failed,1,label);
  assert.equal(s.stats.recovered,1,label);
  assert.equal(s.net.pending+s.discovery.pending,0,label);
  assert.equal(s.discovery.reported,3,label);
  assert.equal(s.stats.delivered,target,label);
  assert.equal(s.tasks.length,target,label);
  assert.equal(sum(s.zones,'delivered'),target,label);
  for (const z of s.zones) {
    assert.equal(z.delivered,z.demand,label);
    assert.equal(z.assigned+z.waiting,0,label);
    assert.equal(s.tasks.filter(t => t.target === z.id).length,z.demand,label);
  }
  for (const d of s.drones) {
    assert.ok(d.battery >= s.net.reserve-1e-8 && d.battery <= 100,label);
    assert.ok(d.taskId === null && !d.queue.length,label);
    if (d.state === 'failed' || d.role === 'scout') continue;
    assert.equal(d.state,'done',label);
    assert.ok(Math.hypot(d.x-d.home.x,d.y-d.home.y) < 1e-8,label);
    if (d.sorties) assert.equal(d.battery,100,label);
  }
  const events = type => s.events.filter(e => e.type === type);
  const drops = events('delivered'), flights = events('sortie');
  assert.equal(drops.length,target,label);
  assert.equal(new Set(drops.map(e => e.taskId)).size,target,label);
  for (const e of drops) {
    const t = s.tasks[e.taskId-1];
    assert.equal(t.id,e.taskId,label);
    assert.equal(t.status,'delivered',label);
    assert.equal(t.owner,e.robotId,label);
  }
  assert.equal(events('failed')[0].taskId,events('recovered')[0].taskId,label);
  assert.equal(op.lastDelivery,drops.at(-1).time,label);
  assert.ok(op.lastDelivery < s.time,label);
  assert.equal(op.sorties,flights.length,label);
  assert.equal(op.sorties,sum(s.drones,'sorties'),label);
  assert.equal(op.sorties,target+1,label); // One failed departure.
  assert.equal(op.reloads,flights.filter(e => e.reload).length,label);
  assert.equal(op.returns,events('home').length,label);
  assert.equal(op.returns,target,label);
  assert.equal(op.cycles,sum(s.drones,'charges'),label);
  assert.equal(op.cycles,initialCharges+op.returns,label);
  checkService(s,label);
  console.log(label+' · '+s.stats.delivered+' teslim · '+s.discovery.wave+' dalga · '+
    op.reloads+' yeniden yükleme · '+op.cycles+' şarj · en uzun sıra '+op.peakQueue+
    ' · ortalama bekleme '+decimal(op.waitTotal/op.started)+' sn · en uzun bekleme '+
    decimal(op.maxWait)+' sn · son teslim '+decimal(op.lastDelivery)+
    ' sn · kovan hazır '+decimal(s.time)+' sn');
  return { delivered:s.stats.delivered, recovered:s.stats.recovered, returns:op.returns,
    cycles:op.cycles, reloads:op.reloads, contacts:s.stats.collisions };
}

const rows = [];
for (const count of [12,36,64,100]) rows.push(run(count,100,12));
for (const ports of [1,4,24]) rows.push(run(36,100,ports));
for (const count of [36,100]) rows.push(run(count,1000,12));
console.log('Toplam · '+rows.length+' tam koşu · '+sum(rows,'delivered')+' teslim · '+
  sum(rows,'recovered')+' kurtarılan · '+sum(rows,'returns')+' dönüş · '+
  sum(rows,'cycles')+' şarj · '+sum(rows,'reloads')+' yeniden yükleme · '+
  sum(rows,'contacts')+' temas');
