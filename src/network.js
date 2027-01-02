// Optional simulation of radio reachability and battery-constrained bids.
// The ground stations share a ledger. Confirmed jobs work offline.
(function () {
  'use strict';
  const radio = typeof module !== 'undefined' && module.exports
    ? require('./radio.js') : globalThis.HiveRadio;
  const { domain } = typeof module !== 'undefined' && module.exports
    ? require('./mesh.js') : globalThis.HiveMesh;
  const traffic = typeof module !== 'undefined' && module.exports
    ? require('./traffic.js') : globalThis.HiveTraffic;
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
    const isolated = s.mesh?.split;
    const hubId = isolated ? domain(previous) : previous.hubId;
    if (hubId && !s.hubs[hubId-1].online) return false;
    for (let i = 1; i < path.length; i++) {
      const d = s.drones[path[i] - 1];
      if (isolated && domain(d) !== hubId) return false;
      if (d.muted || d.state === 'failed' || d.state === 'parked' ||
          Math.hypot(d.x-previous.x,d.y-previous.y,(d.z ?? 0)-(previous.z ?? 0)) > RANGE) return false;
      previous = d;
    }
    return true;
  }

  // Keep one feasible responder free from dispatch until the replies arrive.
  // Idle carriers have no queued travel, so their projected bid is simply the
  // distance to the pod. A hold never gives ownership or bypasses the auction.
  function reserve(s, task, paths) {
    if (!s.operation) return;
    const holds = s.net.reservations;
    let best = null, cost = Infinity;
    for (const id of paths.keys()) {
      const d = s.drones[id-1];
      if (holds.has(id) || !canLaunch(d,task,s)) continue;
      const bid = distance(d,task.pickup);
      if (bid < cost || (bid === cost && id < best)) {
        best = id;
        cost = bid;
      }
    }
    if (best !== null) holds.set(best,task.id);
  }

  function refreshLinks(s) {
    const net = s.net;
    // Keep station IDs stable even when the original hive is down.
    const isolated = s.mesh?.split;
    const roots = s.hubs ? net.stations.filter(p => {
      const id = isolated ? domain(p) : p.hubId;
      return !id || s.hubs[id-1].online;
    }) : net.stations;
    const snapshot = radio.connect(s.drones, roots, RANGE, net.blackout, isolated ? domain : null);
    Object.assign(net, snapshot);
    for (const d of s.drones) {
      const route = snapshot.routes.get(d.id);
      d.hops = route ? route.length - 1 : null;
    }
    net.reservations.clear();
  }

  function checkPaths(s, request) {
    if (!request.round) return;
    const net = s.net, paths = request.round.paths;
    // A bidder may also have become an earlier request's fallback. Release
    // an empty round now so its task gets first choice of new responders.
    for (const [id,path] of paths) {
      if (net.blackout || net.reservations.has(id) || !eligible(s,s.drones[id-1]) || !intact(s,path)) {
        paths.delete(id);
        net.invalidated++;
      }
    }
    if (!paths.size) request.round = null;
  }

  // A manual mute or failure can occur between ticks. Update the holds
  // immediately without opening an auction or settling one ahead of time.
  function refresh(s) {
    refreshLinks(s);
    for (const [id,request] of s.net.requests) {
      checkPaths(s,request);
      if (request.round) reserve(s,s.tasks[id-1],request.round.paths);
    }
  }

  function attach(s, power, autoOutage) {
    if (!['mixed','full','limited'].includes(power)) throw new RangeError('Unknown battery profile');
    if (typeof autoOutage !== 'boolean') throw new TypeError('autoOutage must be a boolean');
    const stations = [s.hive,...s.zones].map(({x,y},i) => ({ id:i ? -i : 0, x, y }));
    if (s.hubs) {
      stations[0].hubId = 1;
      for (const h of s.hubs.slice(1)) {
        stations.push({ id:-stations.length, hubId:h.id, x:h.x, y:h.y });
      }
    }
    s.net = {
      power, autoOutage, stations, range:RANGE, blackout:false, reserve:RESERVE,
      requests:new Map(), reservations:new Map(), excluded:0, invalidated:0, idleSince:null,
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
    const cost = Math.hypot(movement.x,movement.y) / DISTANCE * (movement.ratio ?? 1) + (movement.verticalCost ?? 0) + drop;
    if (d.battery - cost < RESERVE - 1e-9) return false;
    d.battery = Math.max(RESERVE, d.battery - cost);
    return true;
  }

  function required(agent, task) {
    return (agent.load + distance(agent,task.pickup) + distance(task.pickup,task.slot)) / DISTANCE + 1;
  }

  function canLaunch(d, task, s) {
    if (s?.airspace) return d.battery-traffic.recoveryCost(s,d,task) >= RESERVE;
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
          const d = s.drones[id-1];
          if (!eligible(s,d) || net.reservations.has(id) ||
              (s.mesh?.split && !s.mesh.owns(d.hubId,task.id))) paths.delete(id);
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
      const remaining = s.airspace ? d.battery-traffic.recoveryCost(s,d,task) :
        remainingAfter(d, agent, task) - (s.operation ? travelCost(task.slot,d.home) : 0);
      if (remaining >= RESERVE) {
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
    refreshLinks(s);
    const net = s.net;
    if (s.finished || !net.pending) return;
    for (const [id,request] of net.requests) {
      const task = s.tasks[id-1];
      if (task.status !== 'open' || task.owner !== null) throw new Error('Invalid pending task');
      checkPaths(s,request);
      attempt(s, task, request, estimate, award);
      // Only earlier requests may exclude a bidder from this round.
      // Rebuild in ledger order, never retaining a closed request's hold.
      if (request.round) reserve(s,task,request.round.paths);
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
        if (d.state === 'failed' || !canLaunch(d,task,s)) continue;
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
