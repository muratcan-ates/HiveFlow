// One charging port at the hive. Landed and docked vehicles are off the
// flight plane. A return uses the same distance accounting as a delivery.
(function () {
  'use strict';
  const network = typeof module !== 'undefined' && module.exports
    ? require('./network.js') : globalThis.HiveNetwork;
  const relay = typeof module !== 'undefined' && module.exports
    ? require('./relay.js') : globalThis.HiveRelay;

  function record(s, type, d, task, extra = {}) {
    s.events.push({ type, time:s.time, robotId:d.id, battery:d.battery,
      taskId:task?.id ?? null, target:task?.target ?? null, from:null, bids:0, ...extra });
  }

  function canRecall(s, d) {
    if (s.finished || !d || d.hops == null || d.queue.length) return false;
    // Keep confirmed recovery trips intact. An idle robot at the destination
    // may also volunteer if it still has enough charge for a complete return.
    if (d.state === 'done') {
      if (d.battery >= 100 || network.travelCost(d,s.hive) === 0) return false;
    } else if (d.state !== 'flight' || s.tasks[d.taskId-1].transfers) return false;
    return d.battery - network.travelCost(d,s.hive) >= s.net.reserve;
  }

  function recall(s, d, reason, forTaskId = null) {
    const task = d.taskId === null ? null : s.tasks[d.taskId-1];
    relay.withdraw(s,d,'staged');
    d.target = null;
    d.recalledAt = s.time;
    s.charging.returns++;
    // A recall opens at most one extra job. Neither job should pull the
    // rest of the fleet home recursively while this volunteer is in service.
    if (task) s.net.requests.get(task.id).volunteer = d;
    if (forTaskId != null) s.net.requests.get(forTaskId).volunteer = d;
    network.refresh(s);
    record(s,'recall',d,task,{ reason, forTaskId });
  }

  // Check the robot's own assignment independently of unmet demand.
  // The new charge level is not by itself a reason to abort a short flight.
  function checkReserve(s, d) {
    if (d.state !== 'flight' || d.leg !== 'deliver' || d.queue.length) return;
    if (d.battery - network.travelCost(d,d.slot) - 1 >= s.net.reserve) return;
    if (canRecall(s,d)) recall(s,d,'reserve');
  }

  function attach(s) {
    s.charging = { rate:6, dock:null, queue:[], returns:0, cycles:0, rejoined:0 };
    for (const d of s.drones) {
      d.charges = 0;
      d.readyAfterCharge = false;
    }
    s.canRecall = id => Number.isInteger(id) && canRecall(s,s.drones[id-1]);
    s.recall = id => {
      if (!s.canRecall(id)) return false;
      recall(s,s.drones[id-1],'manual');
      return true;
    };
    s.canDrain = id => {
      if (s.finished || !Number.isInteger(id)) return false;
      const d = s.drones[id-1];
      return d?.state === 'flight' && d.battery > 25 && d.hops != null &&
        !d.queue.length && !s.tasks[d.taskId-1].transfers;
    };
    s.drain = id => {
      if (!s.canDrain(id)) return false;
      const d = s.drones[id-1], before = d.battery;
      d.battery = 25;
      record(s,'drain',d,s.tasks[d.taskId-1],{ before });
      checkReserve(s,d);
      return true;
    };
  }

  // Trigger only after an actual round failed for lack of energy. A lost
  // message by itself is not evidence that the fleet needs another charge.
  function recruit(s) {
    for (const [id, request] of s.net.requests) {
      if (!request.needsCharge) continue;
      request.needsCharge = false;
      const standby = request.volunteer;
      if (standby && network.servicing(standby)) continue;
      const task = s.tasks[id-1];
      const canBid = s.drones.some(d => network.available(d) && d.hops != null &&
        network.remainingAfter(d,relay.estimate(s,d),task) >= s.net.reserve);
      if (canBid) continue;
      // Prefer an idle volunteer, then the shortest flight to the hive.
      // Stable iteration by ID resolves ties.
      let best = null, cost = Infinity;
      for (const d of s.drones) {
        if (!canRecall(s,d)) continue;
        const next = network.travelCost(d,s.hive);
        const idle = d.taskId === null;
        if (!best || (idle && best.taskId !== null) || (idle === (best.taskId === null) && next < cost)) {
          best = d;
          cost = next;
        }
      }
      if (best) recall(s,best,'energy',id);
    }
  }

  function fillPort(s) {
    const hub = s.charging;
    if (hub.dock != null || !hub.queue.length) return;
    hub.dock = hub.queue.shift();
    const d = s.drones[hub.dock-1];
    d.state = 'charging';
    record(s,'charging',d);
  }

  function remove(s, id) {
    const hub = s.charging;
    if (hub.dock === id) hub.dock = null;
    const index = hub.queue.indexOf(id);
    if (index >= 0) hub.queue.splice(index,1);
    fillPort(s);
  }

  function advance(s, dt) {
    const hub = s.charging;
    if (hub.dock !== null) {
      const d = s.drones[hub.dock-1];
      d.battery = Math.min(100,d.battery + dt*hub.rate);
      if (d.battery >= 100 - 1e-9) {
        d.battery = 100;
        d.charges++;
        hub.cycles++;
        d.state = 'done';
        d.readyAfterCharge = true;
        hub.dock = null;
        record(s,'charged',d);
      }
    }
    for (const d of s.drones) {
      if (d.state !== 'returning' || network.travelCost(d,s.hive) > 1e-10) continue;
      d.vx = d.vy = 0;
      d.state = 'waiting';
      hub.queue.push(d.id);
      if (hub.dock !== null || hub.queue.length > 1) record(s,'waiting',d);
    }
    fillPort(s);
  }

  function rejoin(s,d,task) {
    if (!d.readyAfterCharge) return;
    d.readyAfterCharge = false;
    s.charging.rejoined++;
    record(s,'rejoined',d,task);
  }

  // Reserve the flight plane for one direct trip home at a time. Charging
  // itself never blocks another return or a recovery launch.
  function dispatch(s, diameter) {
    if (s.finished) return;
    for (const d of s.drones) checkReserve(s,d);
    if (s.net.pending) recruit(s);
    let first = null;
    for (const d of s.drones) {
      if (d.state === 'returning') return;
      if (d.state === 'staged' && (!first || d.recalledAt < first.recalledAt)) first = d;
    }
    if (first) {
      if (s.drones.some(d => d.state === 'flight' || d.state === 'drop')) return;
      first.state = 'returning';
      record(s,'returning',first);
      return;
    }
    relay.launch(s,diameter,rejoin);
  }

  const api = { attach, advance, dispatch, remove };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveCharging = api;
})();
