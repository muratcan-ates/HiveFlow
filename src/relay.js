// Awarding a task is atomic, even when the network delays the bids.
// A task keeps its ID and destination through every change of owner.
(function () {
  'use strict';
  const network = typeof module !== 'undefined' && module.exports
    ? require('./network.js') : globalThis.HiveNetwork;
  const auction = typeof module !== 'undefined' && module.exports
    ? require('./auction.js') : globalThis.HiveAuction;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const airborne = d => d.state === 'flight' || d.state === 'drop';
  const point = ({x, y, z}) => z == null ? {x,y} : {x,y,z};
  const taskOf = (s, id) => s.tasks[id - 1];

  function plan(start, slots) {
    const agents = start.map((p, i) => ({ ...p, id:i + 1 }));
    const requests = slots.map((p, i) => ({ ...p, id:i + 1 }));
    const tasks = [];
    const goals = [];
    for (const {robotId, taskId, bids} of auction.allocate(agents, requests)) {
      const slot = slots[taskId - 1];
      tasks[taskId - 1] = {
        id:taskId, target:slot.target, slot, owner:robotId, originalOwner:robotId,
        status:'flight', pickup:null, bids, transfers:0,
      };
      goals[robotId - 1] = slot;
    }
    return { tasks, goals };
  }

  // Submit the projected endpoint and outstanding travel before a new pickup.
  // The final pickup -> destination leg is common to all bidders.
  function estimate(s, d) {
    let end = d, load = 0;
    function visit(p) {
      load += distance(end, p);
      end = p;
    }
    if (d.taskId !== null) {
      if (d.leg === 'pickup') visit(taskOf(s, d.taskId).pickup);
      if (d.state !== 'drop') visit(d.slot);
    }
    for (const taskId of d.queue) {
      const task = taskOf(s, taskId);
      visit(task.pickup);
      visit(task.slot);
    }
    return { id:d.id, x:end.x, y:end.y, load };
  }

  function log(s, type, robot, task, extra = {}) {
    s.events.push({ time:s.time, type, robotId:robot.id, taskId:task?.id ?? null, target:task?.target ?? null,
      from:null, bids:0, ...extra });
  }

  function release(s, task, previous) {
    task.owner = null;
    task.status = 'open';
    if (s.mesh?.split) s.mesh.write(previous.hubId,task);
    if (s.net) return network.enqueue(s, task, previous);
    const agents = s.drones.filter(d => d.state !== 'failed').map(d => estimate(s, d));
    award(s, task, previous, agents);
  }

  function award(s, task, previous, agents, details = {}) {
    const offers = auction.bid(agents, task.pickup);
    if (!offers.length) return;
    const winner = s.drones[offers[0].robotId - 1];
    if (s.hubs) task.hubId = winner.hubId;
    task.owner = winner.id;
    task.status = 'queued';
    task.transfers++;
    if (s.mesh?.split) s.mesh.write(winner.hubId,task);
    winner.queue.push(task.id);
    s.stats.handovers++;
    // Snapshot only the best three bids for the inspector. Later flights
    // change the positions and queues, never the history of this decision.
    const shortlist = offers.slice(0, 3).map(offer => {
      const agent = agents.find(a => a.id === offer.robotId);
      const battery = s.net ? { remaining:agent.remaining, hops:agent.hops } : {};
      return { ...offer, load:agent.load, distance:distance(agent, task.pickup), ...battery };
    });
    log(s, 'handover', winner, task, {
      from:previous.id, bids:offers.length, cost:offers[0].cost,
      offers:shortlist, ...details, ...(s.net ? {hops:shortlist[0].hops} : {}),
    });
  }

  // Both a controlled return and a failure leave the pod at a real position.
  // A robot that has already left it can fail without opening it twice.
  function withdraw(s, d, state) {
    // A pod still on the loading pad needs another carrier, not a pickup
    // flight. Keep the original task ID and return it to the waiting list.
    if (d.state === 'loading' || d.preflight || (d.state === 'flight' && d.pendingDeparture && d.leg === 'deliver')) {
      const task = taskOf(s,d.taskId);
      Object.assign(task,{owner:null, originalOwner:null, status:'waiting', wave:null, slot:null});
      if (s.mesh?.split) s.mesh.write(d.hubId,task);
      d.taskId = d.leg = null;
    }
    // Before pickup the pod is still at its original position. Afterwards the
    // new carrier has it, including during an interrupted, unconfirmed drop.
    if (d.leg === 'deliver') taskOf(s,d.taskId).pickup = point(d);
    const released = d.taskId === null ? [...d.queue] : [d.taskId, ...d.queue];
    Object.assign(d, { state, taskId:null, leg:null, vx:0, vy:0, progress:0,
      held:false, heldBy:null, avoiding:false, neighbors:0, density:0 });
    if (s.airspace?.altitude) d.vz = 0;
    d.queue.length = 0;
    for (const taskId of released) release(s, taskOf(s, taskId), d);
  }

  function finished(s) {
    return s.stats.delivered === s.drones.length && (!s.charging || !s.drones.some(network.servicing));
  }

  function fail(s, id, reason) {
    if (s.finished || !Number.isInteger(id) || id < 1 || id > s.drones.length) return false;
    const d = s.drones[id - 1];
    if (d.state === 'failed' || (!s.discovery && !airborne(d) && !d.queue.length && !network.servicing(d))) return false;
    const taskId = d.taskId ?? d.queue[0];
    const task = taskId == null ? null : taskOf(s,taskId);
    s.stats.failed++;
    log(s, 'failed', d, task, reason ? {reason} : {});
    withdraw(s, d, 'failed');
    // A failure during a final charge never undoes a completed delivery.
    if (!s.discovery && finished(s)) {
      s.finished = true;
    } else if (s.stats.failed === s.drones.length) {
      s.stranded = s.finished = true;
      if (s.net) s.endReason = 'failed';
      log(s, 'stranded', d, task ?? s.tasks.find(t => t.status === 'open'),
        s.net ? {reason:s.endReason} : {});
    }
    return true;
  }

  function attach(s, tasks, autoFail) {
    Object.assign(s, { tasks, autoFail, events:[], stranded:false });
    Object.assign(s.stats, { failed:0, handovers:0, recovered:0 });
    for (const task of tasks) {
      const d = s.drones[task.owner - 1];
      Object.assign(d, { taskId:task.id, queue:[], leg:'deliver' });
    }
  }

  function beforeStep(s) {
    if (s.autoFail && s.time === (s.discovery ? 20 : 8)) {
      let front = null;
      for (const d of s.drones) {
        if (d.state === 'flight' && !d.staged && (!front || d.x > front.x)) front = d;
      }
      if (front) s.fail(front.id);
      else if (s.discovery) s.events.push({ type:'skippedFailure', time:s.time, robotId:null,
        taskId:null, target:null, from:null, bids:0, reason:'noFlight' });
    }
  }

  function arrive(s, d) {
    const task = taskOf(s, d.taskId);
    if (d.leg === 'pickup') {
      log(s, 'pickup', d, task, { position:point(task.pickup) });
      task.pickup = null;
      d.leg = 'deliver';
    } else {
      task.status = d.state = 'drop';
      if (s.mesh?.split) s.mesh.write(d.hubId,task);
    }
  }

  function complete(s, d) {
    const task = taskOf(s, d.taskId);
    if (task.status !== 'drop' || task.owner !== d.id) throw new Error('Invalid delivery claim');
    task.status = 'delivered';
    if (s.mesh?.split) s.mesh.write(d.hubId,task);
    if (task.transfers) {
      s.stats.recovered++;
      log(s, 'recovered', d, task);
    }
    d.taskId = d.leg = null;
    return task;
  }

  // Recovery uses straight legs. Two couriers can leave their landing pads
  // together only if both full routes have disjoint clearance envelopes.
  function pointDistance(p, a, b) {
    const x = b.x - a.x, y = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x-a.x)*x + (p.y-a.y)*y) / (x*x + y*y || 1)));
    return Math.hypot(p.x - a.x - t*x, p.y - a.y - t*y);
  }

  function cross(a, b, p) {
    return (b.x-a.x)*(p.y-a.y) - (b.y-a.y)*(p.x-a.x);
  }

  function overlap(path, other, margin) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i-1], b = path[i];
      for (let j = 1; j < other.length; j++) {
        const c = other[j-1], d = other[j];
        if (cross(a,b,c)*cross(a,b,d) < 0 && cross(c,d,a)*cross(c,d,b) < 0) return true;
        if (Math.min(pointDistance(a,c,d), pointDistance(b,c,d),
          pointDistance(c,a,b), pointDistance(d,a,b)) < margin) return true;
      }
    }
    return false;
  }

  function pathFor(d, task) {
    return task.pickup ? [d, task.pickup, task.slot] : [d, task.slot];
  }

  function launch(s, diameter, onLaunch, single = false) {
    if (!s.stats.handovers || s.finished) return;
    const moving = s.drones.filter(airborne);
    // First let outbound traffic clear the plane. Delivered vehicles wait at
    // their own pads until their next route can be reserved, with no teleport.
    if (moving.some(d => !taskOf(s, d.taskId).transfers)) return;
    const occupied = moving.map(d => pathFor(d, taskOf(s, d.taskId)));
    for (const d of s.drones) {
      if (d.state !== 'done' || !d.queue.length) continue;
      const task = taskOf(s, d.queue[0]);
      // Detours during the first flight may have changed the estimate.
      if (s.net && !network.canLaunch(d, task, s)) {
        d.queue.shift();
        release(s, task, d);
        continue;
      }
      const path = pathFor(d, task);
      if (occupied.some(other => overlap(path, other, diameter + 2))) continue;
      occupied.push(path);
      d.taskId = d.queue.shift();
      d.state = task.status = 'flight';
      d.leg = 'pickup';
      d.progress = d.vx = d.vy = 0;
      d.target = task.target;
      d.slot = task.slot;
      if (onLaunch) onLaunch(s,d,task);
      if (single) return;
    }
  }

  const api = { plan, attach, fail, finished, withdraw, beforeStep, arrive, complete, launch, estimate, award };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveRelay = api;
})();
