// Deterministic, synchronous simulation of reliable peer broadcasts.
(function () {
  'use strict';

  function byId(a, b) {
    if (typeof a !== typeof b) return typeof a === 'number' ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function checkPoint(p) {
    if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) {
      throw new TypeError('A finite position is required');
    }
  }

  function checkGroup(group) {
    const ids = new Set();
    for (const item of group) {
      checkPoint(item);
      const id = item.id;
      if (!Number.isSafeInteger(id) && !(typeof id === 'string' && id.length)) {
        throw new TypeError('Each participant needs an ID');
      }
      if (ids.has(id)) throw new RangeError('Duplicate ID');
      ids.add(id);
    }
  }

  // For a released pod, each eligible robot advertises its remaining route
  // length plus travel from its projected endpoint to the pickup position.
  function bid(agents, pickup) {
    checkGroup(agents);
    checkPoint(pickup);
    return agents.map(({ id, x, y, load }) => {
      if (!Number.isFinite(load) || load < 0) throw new RangeError('Invalid remaining distance');
      const cost = load + Math.hypot(x - pickup.x, y - pickup.y);
      return { robotId: id, cost };
    }).sort((a, b) => a.cost - b.cost || byId(a.robotId, b.robotId));
  }

  // A pair can exchange destinations without changing either task's quota.
  // A negative dot product makes the sum of squared route lengths strictly
  // decrease. Iterate to a pairwise fixed point in canonical robot order.
  function exchange(peers) {
    let changed;
    do {
      changed = false;
      for (let i = 0; i < peers.length; i++) {
        const a = peers[i];
        for (let j = 0; j < i; j++) {
          const b = peers[j];
          const dot = (a.robot.x - b.robot.x) * (a.task.x - b.task.x) +
            (a.robot.y - b.robot.y) * (a.task.y - b.task.y);
          if (dot < -1e-8) {
            [a.task, b.task] = [b.task, a.task];
            changed = true;
          }
        }
      }
    } while (changed);
  }

  function allocate(agents, tasks) {
    if (agents.length !== tasks.length || !agents.length || agents.length > 100) {
      throw new RangeError('Expected one task per robot in a fleet of 1 to 100');
    }
    checkGroup(agents);
    checkGroup(tasks);
    const peers = agents.map(robot => ({
      robot, task: null, next: 0,
      choices: tasks.map(task => ({
        task, cost: Math.hypot(robot.x - task.x, robot.y - task.y),
      })).sort((a, b) => a.cost - b.cost || byId(a.task.id, b.task.id)),
    })).sort((a, b) => byId(a.robot.id, b.robot.id));

    // Only a free peer sends a bid. The same minimum is visible to all peers
    // after each round. A displaced peer tries its next choice next round.
    // Each robot-task pair can send at most one proposal.
    const claims = new Map(), counts = new Map();
    while (claims.size < tasks.length) {
      const free = peers.filter(p => !p.task);
      for (const peer of free) {
        const { task, cost } = peer.choices[peer.next++];
        counts.set(task.id, (counts.get(task.id) || 0) + 1);
        const best = claims.get(task.id);
        if (best && (best.cost < cost ||
            (best.cost === cost && byId(best.peer.robot.id, peer.robot.id) < 0))) continue;
        if (best) best.peer.task = null;
        peer.task = task;
        claims.set(task.id, { peer, cost });
      }
    }

    // Counts belong to the original task, independent of subsequent swaps.
    exchange(peers);
    return peers.map(({ robot, task }) => ({
      robotId: robot.id, taskId: task.id, bids: counts.get(task.id),
    }));
  }

  const api = { allocate, bid };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveAuction = api;
})();
