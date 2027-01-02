'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create, DT, RADIUS } = require('../src/engine.js');

const fleet = (options = {}) => create({ scenario:'continuous', count:12, target:12, ...options });
const events = (s, type) => s.events.filter(e => e.type === type);
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-7, a+' ≠ '+b);

function until(s, ready, seconds = 360) {
  const end = s.time + seconds;
  while (!ready() && !s.finished && s.time < end) s.step();
  assert.ok(ready(), 'Missing transition at t=' + s.time);
}

// Audit both the service queue and the job ledger. Docking must neither
// duplicate a dispatch nor remove the record of an earlier delivery.
function audit(s) {
  const { docks, queue, ports } = s.operation;
  assert.ok(docks.length <= ports);
  assert.equal(new Set([...queue,...docks]).size,queue.length+docks.length);
  const claims = new Map();
  for (const d of s.drones) {
    assert.equal(d.state === 'charging', docks.includes(d.id));
    assert.equal(d.state === 'waiting', queue.includes(d.id));
    assert.ok(d.battery >= s.net.reserve-1e-8 && d.battery <= 100);
    if (['loading','waiting','charging'].includes(d.state)) near(distance(d,d.home),0);
    for (const id of [d.taskId,...d.queue]) {
      if (id === null) continue;
      assert.ok(!claims.has(id),'duplicate reservation of pod '+id);
      assert.equal(d.role,'carrier');
      assert.notEqual(d.state,'failed');
      assert.equal(s.tasks[id-1].status,id === d.taskId ? d.state : 'queued');
      claims.set(id,d.id);
    }
  }
  let delivered = 0;
  for (const [i,t] of s.tasks.entries()) {
    assert.equal(t.id,i+1);
    if (t.status === 'delivered') {
      assert.ok(!claims.has(t.id));
      delivered++;
    } else {
      assert.equal(t.owner,claims.get(t.id) ?? null);
    }
    assert.equal(t.status === 'open',s.net.requests.has(t.id));
  }
  assert.equal(delivered,s.stats.delivered);
  assert.equal(delivered,s.zones.reduce((n,z) => n+z.delivered,0));
  assert.equal(s.tasks.length,s.zones.reduce((n,z) => n+z.demand,0));
  assert.equal(s.stats.collisions,0);
}

function complete(s) {
  s.step(2400);
  assert.ok(s.finished && !s.stranded, 'Stopped at t='+s.time+' ('+s.endReason+')');
  audit(s);
  const op = s.operation;
  assert.equal(s.stats.delivered,op.target);
  assert.equal(s.tasks.length,op.target);
  assert.equal(s.net.pending,0);
  assert.equal(s.discovery.pending,0);
  assert.ok(s.stats.minDistance > 2*RADIUS);
  assert.equal(op.queue.length+op.docks.length,0);
  for (const d of s.drones) {
    if (d.state === 'failed' || d.role === 'scout') continue;
    assert.equal(d.state,'done');
    near(distance(d,d.home),0);
    if (d.sorties) assert.equal(d.battery,100);
  }
  const drops = events(s,'delivered');
  assert.equal(drops.length,op.target);
  assert.equal(new Set(drops.map(e => e.taskId)).size,op.target);
  for (const e of drops) assert.equal(s.tasks[e.taskId-1].owner,e.robotId);
  assert.equal(op.lastDelivery,drops.at(-1).time);
}

test('continuous operation validates fleet, port and demand limits separately', () => {
  const s = create({ scenario:'continuous' });
  assert.equal(s.operation.ports,12);
  assert.equal(s.operation.target,100);
  assert.equal(s.discovery.scoutCount,3);
  assert.equal(s.tasks.length,0);
  assert.throws(() => fleet({ count:3 }),RangeError);
  for (const ports of [0,-1,1.5,25,NaN,Infinity,'1',null]) {
    assert.throws(() => fleet({ ports }),RangeError);
  }
  for (const target of [11,12.5,1001,NaN,Infinity,'100',null]) {
    assert.throws(() => fleet({ target }),RangeError);
  }
  const large = fleet({ target:1000, ports:24 });
  assert.equal(large.addNeed('B',201),false);
  assert.equal(large.addNeed('B',200),true);
  assert.equal(large.operation.target,1200);
  assert.equal(large.addNeed('C',1),false);
  assert.equal(large.tasks.length,0);
  const survey = create({ scenario:'discovery', count:12 });
  assert.equal(survey.operation,undefined);
  assert.equal(survey.canAddNeed('B',100),false);
});

test('a buffered scan contributes once to the configured total, including the surge', () => {
  const s = fleet({ autoFail:false });
  s.step(10);
  const b = s.zones[1];
  assert.ok(s.net.blackout && b.detected > 0);
  assert.equal(b.demand,0);
  assert.ok(!s.tasks.some(t => t.target === b.id));
  s.step(3);
  assert.equal(s.discovery.reported,3);
  assert.equal(b.detected,b.demand);
  assert.ok(!s.drones.some(d => d.taskId !== null));
  const initial = s.tasks.length;
  assert.ok(initial < s.operation.target);
  s.step(10);
  assert.equal(s.tasks.length,12);
  assert.equal(events(s,'surge')[0].amount,12-initial);
  assert.equal(events(s,'reported').reduce((n,e) => n+e.amount,0),12);
  complete(s);
});

test('a two-second loading reservation cannot count as a flight or a delivery', () => {
  const s = fleet({ power:'full', autoFail:false });
  until(s, () => s.drones.some(d => d.state === 'loading'));
  const start = s.time;
  assert.equal(start,14);
  const crew = s.drones.filter(d => d.state === 'loading');
  assert.ok(crew.length > 0);
  const ids = crew.map(d => d.taskId);
  audit(s);
  s.step(2-DT);
  assert.ok(crew.every(d => d.state === 'loading' && d.battery === 100));
  assert.equal(s.operation.sorties,0);
  assert.equal(s.stats.delivered,0);
  s.step();
  assert.equal(events(s,'wave')[0].time,start+2);
  assert.ok(crew.every(d => d.state === 'flight'));
  assert.deepEqual(crew.map(d => d.taskId),ids);
  assert.equal(s.operation.sorties,crew.length);
  audit(s);
});

test('a failed loader returns its undeparted pod to normal dispatch without a rescue', () => {
  const s = fleet({ power:'full', autoFail:false });
  until(s, () => s.drones.some(d => d.state === 'loading'));
  const d = s.drones.find(d => d.state === 'loading');
  const t = s.tasks[d.taskId-1];
  assert.ok(s.fail(d.id));
  assert.equal(d.sorties,0);
  assert.equal(t.owner,null);
  assert.equal(t.status,'waiting');
  assert.equal(t.pickup,null);
  assert.equal(s.net.pending,0);
  audit(s);
  complete(s);
  assert.notEqual(t.owner,d.id);
  assert.equal(t.transfers,0);
  assert.equal(s.stats.recovered,0);
});

test('a carrier failing on its return leaves all completed jobs closed', () => {
  const s = fleet({ autoFail:false });
  until(s, () => s.drones.some(d => d.state === 'returning'));
  const d = s.drones.find(d => d.state === 'returning');
  const delivered = s.tasks.find(t => t.owner === d.id && t.status === 'delivered');
  assert.ok(delivered);
  assert.ok(s.fail(d.id));
  assert.equal(s.net.pending,0);
  complete(s);
  assert.equal(delivered.owner,d.id);
  assert.equal(delivered.transfers,0);
  assert.equal(s.stats.recovered,0);
});

test('a mid-flight failure is recovered at the original position exactly once', () => {
  const s = fleet({ power:'full' });
  s.step(20-DT);
  const previous = s.drones.map(d => ({ x:d.x, y:d.y, id:d.taskId }));
  s.step();
  const [loss] = events(s,'failed');
  const t = s.tasks[loss.taskId-1];
  const position = previous[loss.robotId-1];
  assert.equal(position.id,t.id);
  near(distance(position,t.pickup),0);
  complete(s);
  assert.notEqual(t.owner,loss.robotId);
  assert.equal(s.stats.recovered,1);
  assert.equal(events(s,'recovered')[0].taskId,t.id);
  assert.equal(events(s,'pickup').length,1);
  near(distance(position,events(s,'pickup')[0].position),0);
  assert.ok(events(s,'sortie').some(e => e.recovery && e.robotId === t.owner));
});

test('losing an entire airborne group reserves each recovery flight only once', () => {
  const s = fleet({ count:8, ports:1, power:'full', autoFail:false });
  s.step(19);
  const crew = s.drones.filter(d => d.state === 'flight');
  const lost = new Set(crew.map(d => d.taskId));
  assert.equal(lost.size,3);
  for (const d of crew) assert.ok(s.fail(d.id));
  assert.equal(s.net.pending,lost.size);
  audit(s);
  until(s, () => s.stats.handovers >= 2);
  audit(s);
  complete(s);
  assert.equal(s.stats.handovers,lost.size);
  assert.equal(s.stats.recovered,lost.size);
  assert.deepEqual(new Set(events(s,'recovered').map(e => e.taskId)),lost);
  assert.equal(s.operation.sorties,s.operation.target+lost.size);
});

test('losing a rescue carrier after pickup moves the same pod to its new position', () => {
  const s = fleet({ count:8, power:'full' });
  s.step(21);
  const t = s.tasks[events(s,'failed')[0].taskId-1];
  const initial = t.pickup;
  until(s, () => events(s,'pickup').length === 1);
  s.step(1);
  const owner = s.drones[t.owner-1];
  assert.equal(owner.leg,'deliver');
  assert.ok(distance(owner,initial) > 1);
  assert.ok(s.fail(owner.id));
  near(distance(t.pickup,owner),0);
  complete(s);
  const pickups = events(s,'pickup');
  assert.deepEqual(pickups.map(e => e.taskId),[t.id,t.id]);
  near(distance(pickups[0].position,initial),0);
  near(distance(pickups[1].position,owner),0);
  assert.equal(t.transfers,2);
  assert.equal(s.stats.recovered,1);
});

test('limited batteries share ports in FIFO order and each full charge has a real wait time', () => {
  const s = fleet({ power:'limited', ports:2, autoFail:false });
  const op = s.operation;
  const carriers = s.drones.filter(d => d.role === 'carrier');
  assert.equal(op.docks.length,2);
  assert.equal(op.queue.length,carriers.length-2);
  assert.equal(op.peakQueue,op.queue.length);
  const order = [...op.docks,...op.queue];
  audit(s);
  complete(s);
  const arrivals = events(s,'waiting'), starts = events(s,'charging');
  assert.deepEqual(starts.slice(0,carriers.length).map(e => e.robotId),order);
  // All requests on this run complete, so FIFO can be reconstructed
  // independently across repeated visits by the same carrier.
  assert.equal(arrivals.length,starts.length);
  assert.equal(op.started,op.cycles);
  assert.equal(op.cycles,starts.length);
  assert.equal(op.cycles,carriers.length+op.returns);
  const waits = starts.map((e,i) => {
    assert.equal(e.robotId,arrivals[i].robotId);
    const wait = e.time-arrivals[i].time;
    assert.ok(wait >= 0);
    near(e.wait,wait);
    return wait;
  });
  near(op.waitTotal,waits.reduce((n,x) => n+x,0));
  near(op.maxWait,Math.max(...waits));
  assert.ok(op.maxWait > 0);
  assert.equal(op.peakQueue,carriers.length-2);
});

test('failing a queued carrier and a charging carrier immediately releases the port in order', () => {
  const s = fleet({ power:'limited', ports:1, autoFail:false });
  s.step(1);
  const op = s.operation;
  const [charging] = op.docks;
  const [first,second,...rest] = op.queue;
  const charge = s.drones[charging-1].battery;
  assert.ok(s.fail(first));
  assert.ok(s.fail(charging));
  assert.equal(s.fail(charging),false);
  assert.deepEqual(op.docks,[second]);
  assert.deepEqual(op.queue,rest);
  assert.equal(op.cycles,0);
  audit(s);
  complete(s);
  assert.equal(s.drones[charging-1].battery,charge);
  for (const id of [first,charging]) {
    assert.equal(s.drones[id-1].charges,0);
    assert.equal(s.drones[id-1].sorties,0);
  }
  assert.equal(op.started,op.cycles+1);
});

test('a muted carrier can charge but cannot take a new task until reconnected', () => {
  const s = fleet({ power:'limited', ports:12, autoFail:false });
  const [id] = s.operation.docks;
  const d = s.drones[id-1];
  assert.ok(s.mute(id,true));
  for (const other of s.drones) {
    if (other.id !== id && other.role === 'carrier') assert.ok(s.mute(other.id,true));
  }
  s.step(15);
  assert.equal(d.battery,100);
  assert.equal(d.sorties,0);
  assert.equal(s.operation.sorties,0);
  assert.ok(s.mute(id,false));
  until(s, () => d.state === 'loading');
  assert.ok(d.taskId);
  for (const other of s.drones) if (other.muted) assert.ok(s.mute(other.id,false));
  complete(s);
});

test('a late request during the last return uses a fresh task and keeps every past delivery', () => {
  const s = fleet({ autoFail:false, autoSurge:false });
  until(s, () => s.stats.delivered === 12);
  assert.ok(!s.finished);
  const before = s.tasks.map(t => [t.id,t.owner,t.status]);
  const wave = s.discovery.wave;
  assert.ok(s.mute(1,true));
  assert.ok(s.addNeed('A'));
  s.step(1);
  assert.equal(s.operation.target,14);
  assert.equal(s.discovery.pending,2);
  assert.equal(s.tasks.length,12);
  assert.ok(s.mute(1,false));
  complete(s);
  assert.equal(s.tasks.length,14);
  assert.deepEqual(s.tasks.slice(0,12).map(t => [t.id,t.owner,t.status]),before);
  assert.ok(s.discovery.wave > wave);
  assert.equal(s.addNeed('A'),false);
});

test('a lost scout can be replaced while its unreported needs are still outstanding', () => {
  const s = fleet({ autoFail:false, power:'full' });
  s.step(10);
  const z = s.zones[1], seen = z.detected;
  assert.ok(seen > 0 && !z.demand);
  assert.ok(s.fail(z.scoutId));
  complete(s);
  const [replacement] = events(s,'replacement');
  assert.equal(z.scoutId,replacement.robotId);
  assert.equal(z.delivered,seen);
  assert.equal(events(s,'reported').filter(e => e.target === z.id).length,1);
  assert.equal(s.drones[z.scoutId-1].sorties,0);
});

test('losing all carriers before launch ends with missing demand instead of a false success', () => {
  const s = fleet({ power:'limited', ports:1 });
  for (const d of s.drones) if (d.role === 'carrier') assert.ok(s.fail(d.id));
  s.step(90);
  assert.ok(s.finished && s.stranded);
  assert.equal(s.endReason,'capacity');
  assert.equal(s.stats.delivered,0);
  assert.equal(s.tasks.length,12);
  assert.equal(s.operation.queue.length+s.operation.docks.length,0);
  audit(s);
});

test('frame batching leaves repeated trips, queue waits and allocation order unchanged', () => {
  const settings = { policy:'roundRobin', ports:4 };
  const a = fleet(settings), b = fleet(settings);
  while (!a.finished && a.time < 1200) a.step(0.25);
  assert.ok(a.finished);
  complete(b);
  for (const key of ['time','stats','operation','events','tasks','zones','drones']) {
    assert.deepEqual(a[key],b[key]);
  }
});

// Independently examine each flight segment. Both vehicles may move on
// the same tick and closest approach may occur between rendered frames.
function measureTick(s) {
  const before = s.drones.map(({ x,y,state,progress,battery }) => ({ x,y,state,progress,battery }));
  s.step();
  const airborne = [];
  for (const [i,d] of s.drones.entries()) {
    const p = before[i];
    const travel = distance(d,p);
    assert.ok(travel <= 75*DT+1e-8, 'position jump on robot '+d.id+' at t='+s.time);
    const drop = p.state === 'drop' ? (d.state === 'drop' ? d.progress : 1)-p.progress : 0;
    const expected = p.state === 'charging' ? Math.min(100,p.battery+6*DT)
      : p.battery - travel/24 - drop;
    near(d.battery,expected);
    if (!['flight','returning','drop','scouting'].includes(p.state)) continue;
    for (const j of airborne) {
      const x = p.x-before[j].x, y = p.y-before[j].y;
      const vx = d.x-s.drones[j].x-x, vy = d.y-s.drones[j].y-y;
      const t = Math.max(0,Math.min(1,-(x*vx+y*vy)/(vx*vx+vy*vy || 1)));
      assert.ok(Math.hypot(x+t*vx,y+t*vy) > 2*RADIUS,'contact at t='+s.time);
    }
    airborne.push(i);
  }
}

test('repeated delivery consumes real flight energy, returns to origin and reloads before reuse', () => {
  const s = fleet({ count:8, power:'full', autoFail:false, ports:2 });
  const op = s.operation;
  let peak = 0;
  for (let n = 0; n < 600/DT && !s.finished; n++) {
    measureTick(s);
    peak = Math.max(peak,op.queue.length);
    if (n % 15 === 0) audit(s);
  }
  assert.ok(s.finished && peak > 0);
  complete(s);
  assert.equal(op.peakQueue,peak);
  assert.equal(op.returns,12);
  assert.equal(op.cycles,12);
  assert.equal(op.sorties,12);
  assert.ok(op.reloads > 0);
  assert.ok(op.lastDelivery < s.time);
  let reuse = 0;
  for (const d of s.drones.filter(d => d.role === 'carrier')) {
    const history = s.events.filter(e => e.robotId === d.id);
    const turns = history.filter(e => ['sortie','delivered','home','charged'].includes(e.type));
    assert.equal(turns.length,4*d.sorties);
    assert.equal(d.charges,d.sorties);
    for (let i=0; i<turns.length; i+=4) {
      const trip = turns.slice(i,i+4);
      assert.deepEqual(trip.map(e => e.type),['sortie','delivered','home','charged']);
      assert.equal(trip[0].taskId,trip[1].taskId);
      assert.equal(trip[0].reload,i > 0);
      if (i) {
        reuse++;
        assert.ok(trip[0].time-turns[i-1].time >= 2-1e-8);
      }
    }
  }
  assert.equal(op.reloads,reuse);
});
