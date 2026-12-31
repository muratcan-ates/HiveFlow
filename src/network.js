// Optional simulation of radio reachability and battery-constrained bids.
// The ground stations share a ledger. Confirmed jobs work offline.
(function () {
  'use strict';
  const radio = typeof module !== 'undefined' && module.exports
    ? require('./radio.js') : globalThis.HiveRadio;
  const HOP = 0.2;           // seconds per edge in one direction
  const RANGE = 270;         // model distance units
  const RESERVE = 8;         // percentage points never offered to a task
  const DISTANCE = 24;       // model distance per battery point
  const GRACE = 5;
  const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);
  const travelCost = (a,b) => distance(a,b) / DISTANCE;
  // A docked or returning robot can relay a message but cannot promise work.
  const available = d => d.state === 'flight' || d.state === 'drop' || d.state === 'done';
  // In continuous service a pickup is a separate round trip from the
  // carrier's own pad. Never commit one carrier to two simultaneous sorties.
  const eligible = (s,d) => s.operation
    ? d.role === 'carrier' && d.state === 'done' && !d.target && !d.queue.length
    : available(d);
  const servicing = d => d.state === 'staged' || d.state === 'returning' ||
    d.state === 'waiting' || d.state === 'charging';

  function event(s, type, robotId = null, task = null, extra = {}) {
    s.events.push({ type, time:s.time, robotId, taskId:task?.id ?? null,
      target:task?.target ?? null, from:null, bids:0, ...extra });
  }

  // In-flight messages keep their original paths. A reconnect cannot
  // resurrect a packet that traversed a broken edge or a muted peer.
  function intact(s, path) {
    let previous = s.net.stations[-path[0]];
    for (let i = 1; i < path.length; i++) {
      const d = s.drones[path[i] - 1];
      if (d.muted || d.state === 'failed' || distance(previous,d) > RANGE) return false;
      previous = d;
    }
    return true;
  }

  function refresh(s) {
    const net = s.net;
    const snapshot = radio.connect(s.drones, net.stations, RANGE, net.blackout);
    Object.assign(net, snapshot);
    for (const d of s.drones) {
      const route = snapshot.routes.get(d.id);
      d.hops = route ? route.length - 1 : null;
    }
    for (const request of net.requests.values()) {
      if (!request.round) continue;
      const paths = request.round.paths;
      for (const [id,path] of paths) {
        if (net.blackout || !eligible(s,s.drones[id-1]) || !intact(s,path)) {
          paths.delete(id);
          net.invalidated++;
        }
      }
      if (!paths.size) request.round = null;
    }
  }

  function attach(s, power, autoOutage) {
    if (!['mixed','full','limited'].includes(power)) throw new RangeError('Unknown battery profile');
    if (typeof autoOutage !== 'boolean') throw new TypeError('autoOutage must be a boolean');
    const stations = [s.hive,...s.zones].map(({x,y},i) => ({ id:i ? -i : 0, x, y }));
    s.net = {
      power, autoOutage, stations, range:RANGE, blackout:false, reserve:RESERVE,
      requests:new Map(), excluded:0, invalidated:0, idleSince:null,
      get pending() { return this.requests.size; },
    };
    s.endReason = null;
    for (const d of s.drones) {
      d.battery = power === 'full' ? 100 : power === 'limited' ? 48 : 55 + (d.id*17 % 46);
      d.muted = false;
    }
    s.mute = (id, value) => {
      if (s.finished || typeof value !== 'boolean' || !Number.isInteger(id)) return false;
      const d = s.drones[id-1];
      if (!d || d.state === 'failed' || d.muted === value) return false;
      d.muted = value;
      refresh(s);
      event(s, value ? 'muted' : 'unmuted', id);
      return true;
    };
    refresh(s);
  }

  function beforeStep(s) {
    const blackout = s.net.autoOutage && s.time >= 7 && s.time < 11;
    if (blackout === s.net.blackout) return;
    s.net.blackout = blackout;
    event(s, blackout ? 'outage' : 'restored');
  }

  function enqueue(s, task, previous) {
    // Replacing the record also discards any bids for an older assignment.
    s.net.requests.set(task.id, {
      previous, time:s.time, round:null, eliminated:new Set(), retry:s.time,
    });
    s.net.idleSince = null;
    event(s, 'pending', previous.id, task);
  }

  // Charge actual displacement, not speed requested before the guard.
  // Each drop consumes one point, proportional to progress completed.
  function spend(d, movement, drop) {
    const cost = Math.hypot(movement.x,movement.y) / DISTANCE + drop;
    if (d.battery - cost < RESERVE - 1e-9) return false;
    d.battery = Math.max(RESERVE, d.battery - cost);
    return true;
  }

  function required(agent, task) {
    return (agent.load + distance(agent,task.pickup) + distance(task.pickup,task.slot)) / DISTANCE + 1;
  }

  function canLaunch(d, task) {
    return d.battery - required({ x:d.x, y:d.y, load:0 }, task) -
      (d.home ? travelCost(task.slot,d.home) : 0) >= RESERVE;
  }

  function remainingAfter(d, agent, task) {
    const drops = d.queue.length + (d.taskId === null ? 0 : 1-d.progress);
    return d.battery - required(agent,task) - drops;
  }

  function attempt(s, task, request, estimate, award) {
    const net = s.net;
    if (request.retry > s.time + 1e-9 || !net.connected) return;
    if (!request.round) {
      // Invitations and replies share one bounded collection window. A peer
      // that was offline when invitations went out must wait for a new round.
      const paths = new Map(net.routes);
      let maxHops = net.maxHops;
      if (s.charging || s.discovery) {
        maxHops = 0;
        for (const [id,path] of paths) {
          if (!eligible(s,s.drones[id-1])) paths.delete(id);
          else maxHops = Math.max(maxHops, path.length - 1);
        }
        if (!paths.size) return;
      }
      request.round = { invited:paths.size, paths, until:s.time + 2 * HOP * maxHops };
      return;
    }
    if (s.time + 1e-9 < request.round.until) return;
    const candidates = [];
    let excluded = 0;
    for (const [id, path] of request.round.paths) {
      const d = s.drones[id-1];
      // Multiple auctions can close on the same tick. Reprice the entire
      // remaining queue in ledger order so no unit pledges its energy twice.
      const agent = estimate(s,d);
      const remaining = remainingAfter(d, agent, task) - (s.operation ? travelCost(task.slot,d.home) : 0);
      if (remaining >= RESERVE && (!s.operation || eligible(s,d))) {
        candidates.push({ ...agent, remaining, hops:path.length-1 });
      } else {
        excluded++;
        if (!request.eliminated.has(id)) {
          request.eliminated.add(id);
          net.excluded++;
        }
      }
    }
    const { invited, paths } = request.round;
    request.round = null;
    if (!candidates.length) {
      if (s.charging) request.needsCharge = true;
      request.retry = s.time + 0.5;
      return;
    }
    award(s, task, request.previous, candidates, {
      wait:s.time-request.time, excluded, invited, invalidated:invited-paths.size,
    });
    net.requests.delete(task.id);
  }

  function afterStep(s, estimate, award) {
    refresh(s);
    const net = s.net;
    if (s.finished || !net.pending) return;
    for (const [id,request] of net.requests) {
      const task = s.tasks[id-1];
      if (task.status !== 'open' || task.owner !== null) throw new Error('Invalid pending task');
      attempt(s, task, request, estimate, award);
    }
    // Discovery may still have an unreported need or another wave to launch.
    if (s.discovery) return;
    const busy = s.drones.some(d => d.taskId !== null || d.queue.length || servicing(d));
    if (busy || !net.pending) {
      net.idleSince = null;
      return;
    }
    // Once nobody can move, give operators time to re-enable a radio.
    net.idleSince ??= s.time;
    if (s.time < net.idleSince + GRACE) return;
    // A radio can come back just before the deadline. Let a viable round
    // (including a retry after reconnection) finish while a bidder is reachable.
    // Check every open task so a costly one cannot hide an offline candidate.
    let offlineTask = null;
    for (const id of net.requests.keys()) {
      const task = s.tasks[id-1];
      for (const d of s.drones) {
        if (d.state === 'failed' || !canLaunch(d,task)) continue;
        if (d.hops !== null) return;
        offlineTask ??= task;
      }
    }
    const task = offlineTask ?? s.tasks[net.requests.keys().next().value-1];
    s.endReason = offlineTask ? 'offline' : 'energy';
    s.finished = s.stranded = true;
    event(s,'stranded',null,task,{reason:s.endReason});
  }

  const api = { attach, beforeStep, afterStep, enqueue, refresh, spend, canLaunch,
    available, servicing, travelCost, remainingAfter, intact, HOP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveNetwork = api;
})();
