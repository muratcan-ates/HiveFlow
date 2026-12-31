// A carrier keeps its own pad at the hive. A port is a charging resource,
// independent of the number of pads. Only aircraft in the air share a plane.
(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const network = node ? require('./network.js') : globalThis.HiveNetwork;
  const relay = node ? require('./relay.js') : globalThis.HiveRelay;
  const LOAD_TIME = 2;
  const RETURN_TIME = 22;
  const MIN_START = 85;
  const point = ({x,y}) => ({x,y});

  function log(s,type,d,fields={}) {
    s.events.push({ type, time:s.time, robotId:d?.id ?? null, taskId:d?.taskId ?? null,
      target:d?.target ?? null, battery:d?.battery, from:null, bids:0, ...fields });
  }

  function enqueue(s,d) {
    d.state = 'waiting';
    d.queuedAt = s.time;
    s.operation.queue.push(d.id);
    log(s,'waiting',d);
  }

  function fill(s) {
    const hub = s.operation;
    while (hub.queue.length && hub.docks.length < hub.ports) {
      const id = hub.queue.shift();
      const d = s.drones[id-1];
      const wait = s.time-d.queuedAt;
      hub.docks.push(id);
      hub.started++;
      hub.waitTotal += wait;
      hub.maxWait = Math.max(hub.maxWait,wait);
      d.state = 'charging';
      log(s,'charging',d,{wait});
    }
    hub.peakQueue = Math.max(hub.peakQueue,hub.queue.length);
  }

  function attach(s,target,ports) {
    if (!Number.isInteger(target) || target < 12 || target > 1000) {
      throw new RangeError('target must be an integer from 12 to 1000');
    }
    if (!Number.isInteger(ports) || ports < 1 || ports > 24) {
      throw new RangeError('ports must be an integer from 1 to 24');
    }
    s.operation = { target, ports, rate:6, queue:[], docks:[], returns:0,
      cycles:0, started:0, reloads:0, peakQueue:0, waitTotal:0, maxWait:0,
      sorties:0, lastDelivery:null, loadingUntil:null, returnAt:null };
  }

  function prepare(s) {
    // Count physical deliveries including recoveries, never just assignments.
    for (const z of s.zones) {
      z.service = { first:null, last:null, by300:0, longestGap:null };
    }
    for (const d of s.drones) {
      d.home = point(d);
      d.charges = d.sorties = 0;
      if (d.role === 'carrier' && d.battery < MIN_START) enqueue(s,d);
    }
    fill(s);
  }

  function remove(s,id) {
    const hub = s.operation;
    for (const ids of [hub.queue,hub.docks]) {
      const i = ids.indexOf(id);
      if (i !== -1) ids.splice(i,1);
    }
    fill(s);
  }

  function load(s,count) {
    s.operation.loadingUntil = s.time + LOAD_TIME;
    log(s,'loading',null,{wave:s.discovery.wave+1,amount:count});
  }

  function depart(s,d,task) {
    const recovery = task.transfers > 0;
    const reload = !recovery && d.sorties > 0;
    if (reload) s.operation.reloads++;
    s.operation.sorties++;
    d.sorties++;
    log(s,'sortie',d,{wave:task.wave,recovery,reload});
  }

  function takeOff(s,frames) {
    s.operation.loadingUntil = null;
    const allocations = {A:0,B:0,C:0};
    const origins = s.drones.map(point);
    const goals = origins.slice();
    let amount = 0;
    for (const d of s.drones) {
      if (d.state !== 'loading') continue;
      const task = s.tasks[d.taskId-1];
      task.status = d.state = 'flight';
      d.leg = 'deliver';
      goals[d.id-1] = d.slot;
      allocations[d.target]++;
      amount++;
      depart(s,d,task);
    }
    // All members could have failed before taking off.
    if (!amount) return;
    frames[0] = { time:s.time, points:origins };
    frames[1] = { time:s.time+22, points:goals };
    log(s,'wave',null,{wave:++s.discovery.wave,amount,allocations});
  }

  function delivered(s,d,task) {
    const service = s.zones[task.zoneIndex].service;
    service.first ??= s.time;
    if (s.time <= 300) service.by300++;
    if (service.last !== null) {
      service.longestGap = Math.max(service.longestGap ?? 0,s.time-service.last);
    }
    service.last = s.time;
    s.operation.lastDelivery = s.time;
    log(s,'delivered',d,{taskId:task.id,wave:task.wave});
  }

  // A group returns together after its last drop. The paired pads from the
  // outward auction are retained. Move from actual positions, including any
  // small deviations during approach, with a common smooth time profile.
  function returnMove(s,d,m) {
    const t = Math.min(1, (s.time-s.operation.returnAt)/RETURN_TIME);
    const k = 1-t*t*(3-2*t);
    m.x = d.home.x+(d.returnFrom.x-d.home.x)*k-d.x;
    m.y = d.home.y+(d.returnFrom.y-d.home.y)*k-d.y;
    const length = Math.hypot(m.x,m.y);
    if (length > 2.5) {
      m.x *= 2.5/length;
      m.y *= 2.5/length;
    }
  }

  function advance(s,dt,frames) {
    const hub = s.operation;
    // Complete existing sessions before admitting new arrivals. A newly
    // filled port may supply energy only from the next simulation tick.
    for (let i = 0; i < hub.docks.length;) {
      const d = s.drones[hub.docks[i]-1];
      d.battery += hub.rate*dt;
      if (d.battery < 100-1e-9) { i++; continue; }
      d.battery = 100;
      d.charges++;
      hub.cycles++;
      hub.docks.splice(i,1);
      d.state = 'done';
      log(s,'charged',d);
    }
    if (hub.returnAt !== null && s.time+1e-9 >= hub.returnAt+RETURN_TIME) {
      let flying = false;
      for (const d of s.drones) {
        if (d.state !== 'returning') continue;
        if (network.travelCost(d,d.home) > 1e-10) { flying = true; continue; }
        d.vx = d.vy = d.progress = 0;
        d.target = d.slot = d.returnFrom = null;
        hub.returns++;
        log(s,'home',d);
        enqueue(s,d);
      }
      if (!flying) hub.returnAt = null;
    }
    fill(s);
    if (hub.loadingUntil !== null && s.time+1e-9 >= hub.loadingUntil) takeOff(s,frames);
  }

  function busy(s) {
    const hub = s.operation;
    if (hub.loadingUntil !== null || s.drones.some(d => d.state === 'flight' ||
        d.state === 'drop' || d.state === 'scouting' || d.state === 'returning')) return true;
    hub.returnAt = null;
    for (const d of s.drones) {
      if (d.role !== 'carrier' || d.state !== 'done' || !d.target) continue;
      hub.returnAt = s.time;
      d.returnFrom = point(d);
      d.state = 'returning';
      d.vx = d.vy = 0;
      log(s,'returning',d);
    }
    return hub.returnAt !== null;
  }

  function recover(s,diameter) {
    if (!s.drones.some(d => d.queue.length)) return false;
    // One recovered pod per flight. Its landing pad may be reused by a
    // different cohort, so keep that flight out of the regular traffic.
    relay.launch(s,diameter,depart,true);
    return s.drones.some(d => d.state === 'flight');
  }

  const api = { attach, prepare, remove, load, delivered, returnMove, advance, busy, recover };
  if (node) module.exports = api;
  else globalThis.HiveOperation = api;
})();
