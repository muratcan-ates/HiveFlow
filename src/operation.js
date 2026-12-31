// Charging ports and parking pads are separate resources. Flight groups
// share one plane. Each operating hive owns its own service queue.
(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const network = node ? require('./network.js') : globalThis.HiveNetwork;
  const relay = node ? require('./relay.js') : globalThis.HiveRelay;
  const hubs = node ? require('./hubs.js') : globalThis.HiveHubs;
  const traffic = node ? require('./traffic.js') : globalThis.HiveTraffic;
  const dispatch = node ? require('./dispatch.js') : globalThis.HiveDispatch;
  const LOAD_TIME = 2;
  const RETURN_TIME = 22;
  const MIN_START = 85;
  const point = ({x,y}) => ({x,y});

  function log(s,type,d,fields={}) {
    s.events.push({ type, time:s.time, robotId:d?.id ?? null, taskId:d?.taskId ?? null,
      target:d?.target ?? null, battery:d?.battery, from:null, bids:0,
      ...(s.hubs ? {hubId:d?.hubId ?? null} : {}), ...fields });
  }

  function site(s,d) {
    return s.hubs ? s.hubs[d.hubId-1] : s.operation;
  }

  function enqueue(s,d) {
    d.state = 'waiting';
    d.queuedAt = s.time;
    site(s,d).queue.push(d.id);
    log(s,'waiting',d);
  }

  function admit(s,h) {
    const op = s.operation;
    while (h.queue.length && h.docks.length < h.ports) {
      const id = h.queue.shift();
      const d = s.drones[id-1];
      const wait = s.time-d.queuedAt;
      h.docks.push(id);
      op.started++;
      op.waitTotal += wait;
      op.maxWait = Math.max(op.maxWait,wait);
      d.state = 'charging';
      log(s,'charging',d,{wait});
    }
  }

  function fill(s) {
    const op = s.operation;
    if (s.hubs) {
      // Aggregates are read-only views for the controls and completion test.
      for (const h of s.hubs) if (h.online) admit(s,h);
      op.docks = s.hubs.flatMap(h => h.docks);
      op.queue = s.hubs.flatMap(h => h.queue);
    } else admit(s,op);
    op.peakQueue = Math.max(op.peakQueue,op.queue.length);
  }

  function attach(s,target,ports) {
    if (!Number.isInteger(target) || target < 12 || target > 1000) {
      throw new RangeError('target must be an integer from 12 to 1000');
    }
    if (!Number.isInteger(ports) || ports < 1 || ports > 24) {
      throw new RangeError('ports must be an integer from 1 to 24');
    }
    s.operation = { target, ports, activePorts:ports, reassigned:0, diversions:0, rate:6, queue:[], docks:[], returns:0,
      cycles:0, started:0, reloads:0, peakQueue:0, waitTotal:0, maxWait:0,
      sorties:0, lastDelivery:null, loadingUntil:null, returnAt:null };
    if (s.dispatchMode==='adaptive') dispatch.attach(s.operation);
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
    const h = site(s,s.drones[id-1]);
    if (!h) return; // Original scouts do not occupy a pad.
    for (const ids of [h.queue,h.docks,h.parked || []]) {
      const i = ids.indexOf(id);
      if (i !== -1) ids.splice(i,1);
    }
    fill(s);
  }

  function assignHub(s,d,task) {
    task.hubId = d.hubId;
    if (task.displacedFrom && task.displacedFrom !== d.hubId) {
      s.operation.reassigned++;
      log(s,'reassigned',d,{taskId:task.id,target:task.target,previousHubId:task.displacedFrom});
    }
    delete task.displacedFrom;
  }

  // Closing a facility does not fail its robots. Grounded work is released
  // exactly once; airborne work keeps its owner and its physical destination.
  function setHub(s,id,online) {
    if (s.finished || !Number.isInteger(id) || typeof online !== 'boolean') return false;
    const h = s.hubs[id-1];
    if (!h || h.online === online || (!online && !s.hubs.some(k => k !== h && k.online))) return false;
    // Try the diversion on a snapshot before changing queues, task ownership
    // or radio journals. Keep the reservations of all other flights intact.
    let routes;
    const affected = s.drones.filter(d => d.state === 'returning' && d.hubId === id);
    if (s.airspace && !online && affected.length) {
      const preview = {...s, hubs:s.hubs.map(k => k === h ? {...k, online:false} : k)};
      routes = hubs.plan(preview,affected);
      const reason = routes ? traffic.checkReturn(preview,routes) : 'energy';
      if (reason) {
        s.airspace.lastError = reason;
        log(s,'hubRejected',null,{hubId:id,reason});
        return false;
      }
    }
    if (s.airspace) s.airspace.lastError = null;
    h.online = online;
    s.operation.activePorts += online ? h.ports : -h.ports;
    if (online) {
      log(s,'hubUp',null,{hubId:id,amount:h.parked.length});
      for (const robotId of h.parked) {
        const d = s.drones[robotId-1];
        // Paused sessions retain their port. Waiting robots keep their
        // original timestamp so an outage cannot erase time in line.
        d.state = d.resumeState;
        delete d.resumeState;
        if (d.state === 'charging') {
          h.docks.push(d.id);
          log(s,'chargeResumed',d);
        } else if (d.state === 'waiting') h.queue.push(d.id);
      }
      h.parked.length = 0;
      fill(s);
      return true;
    }
    const ground = s.drones.filter(d => d.hubId === id && d.role === 'carrier' &&
      (d.state === 'loading' || (d.pendingDeparture && d.state === 'flight') || (d.state === 'done' && !d.target)));
    log(s,'hubDown',null,{hubId:id,amount:ground.filter(d => d.taskId != null).length});
    // Retain progress, and place interrupted sessions before the waiting line
    // at restoration. The other sites never borrow the failed site's ports.
    h.parked.push(...h.docks,...h.queue,...ground.map(d => d.id));
    h.docks.length = h.queue.length = 0;
    for (const robotId of h.parked) {
      const d = s.drones[robotId-1];
      d.resumeState = d.state === 'charging' || d.state === 'waiting' ? d.state : 'done';
      const job = d.taskId ?? d.queue[0];
      if (job != null) {
        const task = s.tasks[job-1];
        task.displacedFrom = id;
        task.hubId = null;
        relay.withdraw(s,d,'parked');
        d.slot = d.target = null;
      }
      d.state = 'parked';
    }
    fill(s);
    if (affected.length) {
      const returning = routes ? affected : s.drones.filter(d => d.state === 'returning');
      startReturn(s,returning,true,routes);
    }
    return true;
  }

  function load(s,count) {
    s.operation.loadingUntil = s.time + LOAD_TIME;
    log(s,'loading',null,{wave:s.discovery.wave+1,amount:count});
  }

  function depart(s,d,task) {
    if (s.airspace) {
      // The task has a reservation but is still grounded until its first tick.
      d.pendingDeparture = true;
      if (s.mesh?.split) s.mesh.write(d.hubId,task);
    } else leave(s,d,task);
  }

  function leave(s,d,task) {
    if (s.airspace) d.pendingDeparture = false;
    const recovery = task.transfers > 0;
    const reload = !recovery && d.sorties > 0;
    if (s.hubs) {
      assignHub(s,d,task);
      if (s.mesh?.split && !s.airspace) s.mesh.write(d.hubId,task);
      site(s,d).departures++;
    }
    if (reload) s.operation.reloads++;
    if (s.operation.dispatch && d.sorties===0) s.operation.dispatch.unique++;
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
    const travel = s.hubs ? hubs.duration(Math.max(...origins.map((p,i) =>
      Math.hypot(goals[i].x-p.x,goals[i].y-p.y)))) : 22;
    frames[1] = { time:s.time+travel, points:goals };
    log(s,'wave',null,{wave:++s.discovery.wave,amount,allocations});
  }

  function delivered(s,d,task) {
    if (s.hubs) site(s,d).delivered++;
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

  // Plan the cohort atomically. A diversion starts from the true position,
  // including for members whose pad changes when crossing paths are untangled.
  function startReturn(s,group,reroute=false,preset) {
    const op = s.operation;
    if (s.hubs) {
      const view = op.dispatch && !reroute && !preset ? dispatch.returnView(s,group) : s;
      const routes = preset ?? hubs.plan(view,group);
      if (!routes) {
        s.finished = s.stranded = true;
        s.endReason = 'noHub';
        log(s,'stranded',null,{reason:s.endReason});
        return;
      }
      for (const {robotId,hubId,home} of routes) {
        const d = s.drones[robotId-1];
        const previousHubId = d.hubId;
        d.hubId = hubId;
        d.home = home;
        if (hubId !== previousHubId) {
          const diverted = !s.hubs[previousHubId-1].online || reroute;
          if (diverted) op.diversions++;
          log(s,diverted ? 'diverted' : 'returnPlan',d,{previousHubId});
        }
      }
    }
    op.returnAt = s.time;
    op.returnDuration = s.hubs ? hubs.duration(Math.max(...group.map(d =>
      Math.hypot(d.x-d.home.x,d.y-d.home.y)))) : RETURN_TIME;
    for (const d of group) {
      d.returnFrom = point(d);
      d.state = 'returning';
      d.vx = d.vy = 0;
      if (!reroute) log(s,'returning',d);
    }
    // The ordinary radio snapshot was taken before dispatch. An emergency
    // landing at a different hive changes the robot's isolated network now.
    if (s.mesh?.split) network.refresh(s);
  }

  function returnMove(s,d,m) {
    const t = Math.min(1, (s.time-s.operation.returnAt)/s.operation.returnDuration);
    const k = 1-t*t*(3-2*t);
    m.x = d.home.x+(d.returnFrom.x-d.home.x)*k-d.x;
    m.y = d.home.y+(d.returnFrom.y-d.home.y)*k-d.y;
    const length = Math.hypot(m.x,m.y);
    if (length > 2.5) {
      m.x *= 2.5/length;
      m.y *= 2.5/length;
    }
  }

  function charge(s,h,dt) {
    let changed = false;
    for (let i = 0; i < h.docks.length;) {
      const d = s.drones[h.docks[i]-1];
      d.battery += s.operation.rate*dt;
      if (d.battery < 100-1e-9) { i++; continue; }
      d.battery = 100;
      d.charges++;
      h.cycles++;
      if (s.hubs) s.operation.cycles++;
      h.docks.splice(i,1);
      d.state = 'done';
      log(s,'charged',d);
      changed = true;
    }
    return changed;
  }

  function advance(s,dt,frames) {
    const op = s.operation;
    let changed = false;
    // Complete the current sessions at every site before admitting arrivals.
    if (s.hubs) {
      for (const h of s.hubs) if (h.online && charge(s,h,dt)) changed = true;
    } else changed = charge(s,op,dt);
    if (op.returnAt !== null && (s.airspace || s.time+1e-9 >= op.returnAt+op.returnDuration)) {
      let flying = false;
      for (const d of s.drones) {
        if (d.state !== 'returning') continue;
        if (d.z>1e-9 || network.travelCost(d,d.home) > 1e-10) { flying = true; continue; }
        d.vx = d.vy = 0;
        d.target = d.slot = d.returnFrom = null;
        op.returns++;
        log(s,'home',d);
        enqueue(s,d);
        changed = true;
      }
      if (!flying) op.returnAt = null;
    }
    if (changed) fill(s);
    if (op.loadingUntil !== null && s.time+1e-9 >= op.loadingUntil) takeOff(s,frames);
  }

  function busy(s) {
    const op = s.operation;
    if (op.loadingUntil !== null || s.drones.some(d => d.state === 'flight' ||
        d.state === 'drop' || d.state === 'scouting' || d.state === 'returning')) return true;
    op.returnAt = null;
    const group = s.drones.filter(d => d.role === 'carrier' && d.state === 'done' && d.target);
    if (!group.length) return false;
    startReturn(s,group);
    return true;
  }

  function recover(s,diameter) {
    if (!s.drones.some(d => d.queue.length)) return false;
    // One recovered pod per flight. Its landing pad may be reused by a
    // different cohort, so keep that flight out of the regular traffic.
    relay.launch(s,diameter,depart,true);
    return s.drones.some(d => d.state === 'flight');
  }

  const api = { attach, prepare, remove, setHub, assignHub, load, leave, delivered, returnMove, advance, busy, recover };
  if (node) module.exports = api;
  else globalThis.HiveOperation = api;
})();
