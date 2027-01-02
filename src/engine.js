// Unitless 2-D research model. Coordinates describe an illustrative map, not GPS.
(function () {
  'use strict';

  const network = typeof module !== 'undefined' && module.exports
    ? require('./network.js') : globalThis.HiveNetwork;
  const relay = typeof module !== 'undefined' && module.exports
    ? require('./relay.js') : globalThis.HiveRelay;
  const charging = typeof module !== 'undefined' && module.exports
    ? require('./charging.js') : globalThis.HiveCharging;
  const discovery = typeof module !== 'undefined' && module.exports
    ? require('./discovery.js') : globalThis.HiveDiscovery;
  const operation = typeof module !== 'undefined' && module.exports
    ? require('./operation.js') : globalThis.HiveOperation;
  const hubs = typeof module !== 'undefined' && module.exports
    ? require('./hubs.js') : globalThis.HiveHubs;
  const mesh = typeof module !== 'undefined' && module.exports
    ? require('./mesh.js') : globalThis.HiveMesh;
  const traffic = typeof module !== 'undefined' && module.exports
    ? require('./traffic.js') : globalThis.HiveTraffic;
  const peers = typeof module !== 'undefined' && module.exports
    ? require('./peers.js') : globalThis.HivePeers;
  const active = d => !d.staged && (d.state === 'flight' || d.state === 'drop' || d.state === 'returning' || d.state === 'scouting');
  const DT = 1 / 30;
  const RADIUS = 6;
  const SENSE = 55;
  const RELAX_TICKS = Math.round(1 / DT);
  const STOP = { x: 0, y: 0 };
  const MAX_STEP = 75 * DT;
  const DIAMETER = 2 * RADIUS;
  const GUARD_DISTANCE2 = (DIAMETER + 0.1) ** 2;
  const HIVE = { x: 125, y: 300 };
  const ZONES = [
    { id: 'A', x: 755, y: 120 },
    { id: 'B', x: 860, y: 300 },
    { id: 'C', x: 715, y: 480 },
  ];
  const GATE = { x: 475, top: 215, bottom: 385 };
  const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
  const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + ((a.z ?? 0)-(b.z ?? 0)) ** 2;

  // Closest center separation during one step, including a possible midpoint
  // crossing. da and db are displacements, not velocities.
  function sweptDistance2(a, b, da, db) {
    const x = a.x - b.x, y = a.y - b.y;
    const u = da.x - db.x, v = da.y - db.y;
    const z = (a.z ?? 0)-(b.z ?? 0), w = (da.z ?? 0)-(db.z ?? 0);
    const speed2 = u * u + v * v + w * w;
    const t = speed2 ? clamp(-(x * u + y * v + z * w) / speed2, 0, 1) : 0;
    return (x + t * u) ** 2 + (y + t * v) ** 2 + (z + t * w) ** 2;
  }

  // Fill successive radial shells on a triangular lattice. Leave the center
  // empty for the hive marker and an extra ring empty for the drop zone label.
  function lattice(center, n, pitch, inner) {
    const points = [];
    const bound = n<=100 ? 7 : Math.ceil(Math.sqrt(n));
    for (let q = -bound; q <= bound; q++) {
      for (let r = -bound; r <= bound; r++) {
        const d = q * q + q * r + r * r;
        if (d < inner) continue;
        points.push({ x: center.x + pitch * (q + r / 2),
          y: center.y + pitch * r * Math.sqrt(3) / 2, d });
      }
    }
    return points.sort((a, b) => a.d - b.d).slice(0, n).map(({ x, y }) => ({ x, y }));
  }

  // Reserve one capsule per request. Largest remainders keep the integer total
  // exact. Recruitment is a model choice, not a fit to real bee measurements.
  function requests(count, zones, urgent) {
    const shares = urgent ? [0.6, 0.2, 0.2] : [1 / 3, 1 / 3, 1 / 3];
    const quotas = shares.map(share => share * count);
    const remaining = quotas.map(Math.floor);
    const order = [0, 1, 2].sort((a, b) =>
      (quotas[b] - remaining[b]) - (quotas[a] - remaining[a]));
    const extra = count - remaining.reduce((a, b) => a + b, 0);
    for (let i = 0; i < extra; i++) remaining[order[i]]++;

    return zones.map((z, i) => {
      z.priority = urgent && i === 0 ? 2 : 1;
      z.demand = remaining[i];
      z.delivered = 0;
      return lattice(z, z.demand, 20, 3).map(p => ({ ...p, target: z.id }));
    });
  }

  function dispatch(origins, zones, urgent) {
    const slots = requests(origins.length, zones, urgent);
    const remaining = slots.map(group => group.length);
    return origins.map(origin => {
      let winner = 0, best = -1;
      zones.forEach((z, i) => {
        const signal = z.priority * remaining[i] / (1 + Math.sqrt(dist2(origin, z)));
        if (signal > best) { winner = i; best = signal; }
      });
      remaining[winner]--;
      return slots[winner].pop();
    });
  }

  // Repair inverted pair assignments. Swapping strictly decreases total squared
  // travel length when the two vectors have negative dot product. No slot is
  // duplicated. This is centralized pre-planning, not a property of a bee hive.
  function untangle(from, to) {
    let changed;
    do {
      changed = false;
      for (let i = 0; i < to.length; i++) {
        for (let j = 0; j < i; j++) {
          const dot = (from[i].x - from[j].x) * (to[i].x - to[j].x) +
            (from[i].y - from[j].y) * (to[i].y - to[j].y);
          if (dot < -1e-8) {
            [to[i], to[j]] = [to[j], to[i]];
            changed = true;
          }
        }
      }
    } while (changed);
    return to;
  }

  function routes(start, zones, scenario) {
    const frames = [{ time: 0, points: start }];
    let origins = start;
    if (scenario === 'corridor') {
      const rows = Math.min(9, Math.ceil(Math.sqrt(start.length)));
      const span = 20 * (Math.ceil(start.length / rows) - 1) + 10;
      const entry = untangle(start, start.map((_, i) => ({
        x: GATE.x - 33 - 20 * Math.floor(i / rows) - 10 * (i % rows % 2),
        y: 300 + 18 * (i % rows - (rows - 1) / 2),
      })));
      origins = entry.map(p => ({ x: p.x + 66 + span, y: p.y }));
      frames.push({ time: 8, points: entry }, { time: 15, points: origins });
    }
    const end = untangle(origins, dispatch(origins, zones, scenario === 'urgent'));
    frames.push({ time: scenario === 'corridor' ? 26 : 22, points: end });
    return frames;
  }

  // Keep the original controller as a baseline. For a small apparent
  // size proportional to 1/d, the fractional growth rate is -d'/d. Only
  // closing neighbors with a small predicted miss distance cause a response.
  function fixedSteer(drones, moves, controls) {
    for (let i = 0; i < drones.length; i++) {
      const a = drones[i];
      if (!active(a)) continue;
      for (let j = 0; j < i; j++) {
        const b = drones[j];
        if (!active(b)) continue;
        const x = a.x - b.x, y = a.y - b.y, d2 = x * x + y * y;
        if (d2 > SENSE ** 2 || d2 === 0) continue;
        const u = a.vx - b.vx, v = a.vy - b.vy;
        const closing = -(x * u + y * v);
        if (closing <= 0) continue;
        const looming = closing / d2;
        const t = Math.min(3, closing / (u * u + v * v));
        const miss = Math.hypot(x + t * u, y + t * v);
        const risk = clamp((28 - miss) / 14, 0, 1) * Math.min(1, 4 * looming);
        if (risk <= 0) continue;

        const d = Math.sqrt(d2);
        for (const [k, sign] of [[i, 1], [j, -1]]) {
          const m = moves[k];
          // Yield when the neighbor is ahead. Both can also move apart.
          if (sign * (x * m.x + y * m.y) < -0.5 * d * Math.hypot(m.x, m.y)) {
            m.brake = Math.max(m.brake, risk);
          }
          m.dx += sign * x / d * risk;
          m.dy += sign * y / d * risk;
          m.risk = Math.max(m.risk, risk);
        }
      }
    }
    moves.forEach((m, i) => {
      if (drones[i].state !== 'flight') return;
      // Low-pass the response to avoid alternating braking and acceleration.
      const c = controls[i];
      const alpha = DT / 0.4;
      c.risk += alpha * (m.risk - c.risk);
      c.brake += alpha * (m.brake - c.brake);
      c.dx += alpha * (clamp(m.dx, -1, 1) - c.dx);
      c.dy += alpha * (clamp(m.dy, -1, 1) - c.dy);
      m.avoiding = c.risk > (drones[i].avoiding ? 0.015 : 0.035);
      m.x = m.x * (1 - 0.08 * c.brake) + 6 * DT * c.dx;
      m.y = m.y * (1 - 0.08 * c.brake) + 6 * DT * c.dy;
    });
  }

  // Sample exactly once per state. A peer at the edge contributes no weight.
  // The observer's own ID, swarm size, destinations and scenario are irrelevant.
  function sense(drones) {
    for (const d of drones) d.neighbors = d.density = 0;
    const flying = drones.filter(active);
    for (let i = 0; i < flying.length; i++) {
      const a = flying[i];
      for (let j = 0; j < i; j++) {
        const b = flying[j];
        const d2 = dist2(a, b);
        if (d2 > SENSE * SENSE) continue;
        const weight = 1 - Math.sqrt(d2) / SENSE;
        a.neighbors++;
        b.neighbors++;
        a.density += weight;
        b.density += weight;
      }
    }
    for (const d of drones) d.density = Math.min(1, d.density / 5);
  }

  // Use the tightest forward constraint rather than summing pairwise pushes.
  // Read only the previous state, never a peer's partially updated move.
  function densitySteer(drones, moves, controls, densityOverride) {
    const flying = drones.filter(active);
    for (let i = 0; i < drones.length; i++) {
      const a = drones[i], m = moves[i], c = controls[i];
      if (a.state !== 'flight') continue;
      const speed = Math.hypot(m.x, m.y) / DT;
      if (!speed) {
        c.stall = Math.max(0, c.stall - 1);
        continue;
      }
      const ex = m.x / (DT * speed), ey = m.y / (DT * speed);
      const rho = densityOverride ?? a.density;
      // Peers crossing obliquely can both see the other as their leader.
      // Relax only the extra buffer over a second of stalled following.
      // The guard and the minimum preferred spacing remain unchanged.
      const spacing = DIAMETER + 2 + 2 * rho * (1 - c.stall / RELAX_TICKS);
      const headway = 0.2 + 0.3 * rho;
      let looming = 0, cap = speed, side = 0;
      for (const b of flying) {
        if (a === b) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const along = dx * ex + dy * ey;
        if (d2 > SENSE * SENSE || along <= 0) continue;
        const u = a.vx - b.vx, v = a.vy - b.vy;
        const closure = dx * u + dy * v;
        if (closure > 0) {
          const t = Math.min(3, closure / (u * u + v * v));
          const miss = Math.hypot(dx - t * u, dy - t * v);
          const risk = clamp((28 - miss) / 14, 0, 1) * Math.min(1, 4 * closure / d2);
          looming = Math.max(looming, risk);
        }

        // Distance along our path to the near edge of the peer's buffer.
        const cross = dx * ey - dy * ex;
        if (Math.abs(cross) >= spacing) continue;
        const gap = along - Math.sqrt(spacing * spacing - cross * cross);
        const leadSpeed = b.vx * ex + b.vy * ey;
        const candidate = Math.max(0, leadSpeed + gap / headway);
        if (candidate >= cap) continue;
        cap = candidate;
        // No sidestep against a stopped leader or one already at cruise limit.
        // Taper the correction at both ends and in a crowded neighborhood.
        const ratio = clamp(leadSpeed * DT / MAX_STEP, 0, 1);
        const passing = clamp(5 * (Math.min(ratio, 1 - ratio) - 0.15), 0, 1);
        side = passing * (cross / spacing) * Math.min(DIAMETER * (1 - rho * 0.5), speed - cap);
      }
      c.stall = clamp(c.stall + (cap < 1 && speed > 1 ? 1 : -1), 0, RELAX_TICKS);
      c.risk += (looming - c.risk) * DT / 0.4;
      const approach = speed * (1 - 0.08 * c.risk * (1 - rho));
      if (approach <= cap) { cap = approach; side = 0; }
      m.avoiding = cap < speed - 0.05;
      m.x = (ex * cap - ey * side) * DT;
      m.y = (ey * cap + ex * side) * DT;
    }
  }

  // A temporary external disturbance acts on the same leader and at the same
  // time in all modes. Bound catch-up speed for every drone after a delay.
  function limit(s, moves) {
    const pause = s.disruption;
    moves.forEach((m, i) => {
      if (pause && s.drones[i].id === pause.id && s.time >= pause.start && s.time < pause.end) {
        m.x = m.y = 0;
        return;
      }
      const length = Math.hypot(m.x, m.y);
      if (length > MAX_STEP) {
        m.x *= MAX_STEP / length;
        m.y *= MAX_STEP / length;
      }
    });
  }

  // Completed couriers exit the flight plane, leaving only their delivered pod.
  // A separate guard checks the whole relative line segment. Holding one pair
  // can invalidate a previous check, so recheck until no new hold is needed.
  function guard(s, moves) {
    // Keep stable robot order, but don't visit pairs on the ground. During
    // a charging bottleneck only a fraction of the fleet can be in the air.
    const indices = [];
    let travel = 0;
    for (let i = 0; i < s.drones.length; i++) {
      if (!active(s.drones[i])) continue;
      indices.push(i);
      travel = Math.max(travel,Math.abs(moves[i].x),Math.abs(moves[i].y));
    }
    // Each axis can close by at most twice the largest displacement. Only
    // discard pairs that cannot reach the guard OR lower the recorded minimum.
    // A hold only shortens this bound, including during a second pass.
    const bound = Math.max(DIAMETER+0.1,s.stats.minDistance)+2*travel+1e-9;
    let changed, min2;
    do {
      changed = false;
      min2 = Infinity;
      for (let u = 0; u < indices.length; u++) {
        const i = indices[u];
        const a = s.drones[i];
        for (let v = 0; v < u; v++) {
          const j = indices[v];
          const b = s.drones[j];
          if (Math.abs(a.x-b.x)>bound || Math.abs(a.y-b.y)>bound) continue;
          const d2 = sweptDistance2(a,b,moves[i],moves[j]);
          min2 = Math.min(min2, d2);
          if (d2 >= GUARD_DISTANCE2) continue;
          // Prefer holding just the follower, leaving the leader free to clear.
          const holdI = sweptDistance2(s.drones[i], s.drones[j], STOP, moves[j]);
          const holdJ = sweptDistance2(s.drones[i], s.drones[j], moves[i], STOP);
          const stopped = Math.max(holdI, holdJ) < GUARD_DISTANCE2
            ? [i, j] : [holdI >= holdJ ? i : j];
          for (const k of stopped) {
            const m = moves[k];
            if (!m.x && !m.y) continue;
            m.x = m.y = 0;
            m.avoiding = true;
            m.heldBy = s.drones[k === i ? j : i].id;
            changed = true;
            s.stats.interventions++;
          }
        }
      }
    } while (changed);
    s.stats.minDistance = Math.min(s.stats.minDistance, Math.sqrt(min2));
    // A collision count is the number of ticks with at least one contact.
    if (min2 <= DIAMETER ** 2) s.stats.collisions++;
    return indices;
  }

  function tick(s, frames, controls, survey, moves, last) {
    if (s.net) network.beforeStep(s);
    if (s.tasks) {
      relay.beforeStep(s);
      if (s.finished) return;
    }
    const recovery = s.tasks && s.drones.some(d => d.state === 'returning' ||
      (d.taskId != null && s.tasks[d.taskId - 1].transfers));
    const next = frames.findIndex(f => f.time >= s.time);
    const index = next < 0 ? frames.length - 1 : next;
    const a = frames[index - 1], b = frames[index];
    const t = clamp((s.time - a.time) / (b.time - a.time), 0, 1);
    const ease = t * t * (3 - 2 * t);
    for (let i = 0; i < s.drones.length; i++) {
      const d = s.drones[i];
      // A grounded robot without an itinerary cannot depart on this tick.
      // Clear its last landing velocity once before it sits at a charger.
      if (s.airspace && !d.itinerary && !active(d)) {
        d.vx = d.vy = 0;
        if (s.airspace.altitude) d.vz = 0;
        continue;
      }
      const p = a.points[i], q = b.points[i];
      const m = moves[i];
      m.x = m.y = m.dx = m.dy = m.brake = m.risk = 0;
      m.avoiding = false;
      m.heldBy = null;
      if (s.airspace) {
        traffic.move(s,d,m);
      } else if (s.operation && d.state === 'returning') {
        operation.returnMove(s,d,m);
      } else if (d.state === 'scouting' || d.state === 'returning' || (recovery && d.state === 'flight')) {
        // Fly exactly to the released pod, then exactly to its reserved pad.
        // Never cut a corner when a single tick would overshoot a waypoint.
        const nextPoint = d.state === 'returning' ? s.hive :
          d.leg === 'pickup' ? s.tasks[d.taskId - 1].pickup : d.slot;
        const dx = nextPoint.x - d.x, dy = nextPoint.y - d.y;
        const speed = d.state === 'scouting' ? d.scanSpeed : 60;
        const scale = Math.min(1, speed * DT / (Math.hypot(dx, dy) || 1));
        m.x = dx * scale;
        m.y = dy * scale;
      } else if (d.state === 'flight') {
        // Track each guide point with a finite response time. A pilot can lag
        // behind its guide during a maneuver and catch up gradually afterwards.
        m.x = (p.x + (q.x - p.x) * ease - d.x) * 2 * DT;
        m.y = (p.y + (q.y - p.y) * ease - d.y) * 2 * DT;
      }
    }
    // A reserved recovery leg uses its agreed path. The independent guard
    // remains active for both recovery and first-wave flights.
    if (!recovery && !s.airspace) {
      if (s.mode === 'fixed') fixedSteer(s.drones, moves, controls);
      if (s.mode === 'density') densitySteer(s.drones, moves, controls, s.densityOverride);
    }
    if (s.disruption) limit(s, moves);
    const flying = guard(s, moves);
    if (s.airspace && flying.some(i=>!traffic.valid(s,s.drones[i],moves[i]))) return;
    let held = 0;
    for (const i of s.airspace ? flying : s.drones.keys()) {
      const d = s.drones[i];
      const m = moves[i];
      const nextProgress = d.state === 'drop'
        ? Math.min(1, d.progress + DT / (2 + (d.id % 5) * 0.25)) : d.progress;
      if (d.pendingDeparture && !d.staged) operation.leave(s,d,s.tasks[d.taskId-1]);
      const charge = d.battery;
      if (s.net && active(d) && !network.spend(d, m, nextProgress - d.progress)) {
        if (s.parallel) {
          relay.fail(s,d.id,'battery');
          traffic.forget(d);
          s.peers?.channel?.reset(d.id);
          operation.remove(s,d.id);
          network.refresh(s);
          survey?.sync();
        } else relay.fail(s,d.id,'battery');
        continue;
      }
      if (s.airspace && active(d)) {
        s.airspace.distance += Math.hypot(m.x,m.y)+Math.abs(m.z ?? 0);
        if (s.airspace.altitude) traffic.recordAltitude(s,d,m);
        s.airspace.energy += charge-d.battery;
        if (d.relocating) {
          const spent=charge-d.battery;
          d.relocating.energy+=spent;
          s.operation.relocation.energy+=spent;
        }
      }
      d.heldBy = m.heldBy ?? null;
      d.held = d.heldBy !== null;
      if (d.held) {
        if (!d.holds) s.stats.blocked++;
        d.holds++;
        held++;
      }
      if (m.avoiding && !d.avoiding) s.stats.avoidances++;
      d.avoiding = m.avoiding;
      if (s.airspace?.altitude) {
        d.z += m.z;
        d.vz = m.z / DT;
      }
      d.x += m.x;
      d.y += m.y;
      d.vx = m.x / DT;
      d.vy = m.y / DT;
      if (d.state === 'scouting' && dist2(d,d.slot) < 1e-12) {
        d.state = 'watch';
        d.vx = d.vy = 0;
      } else if (d.state === 'flight' && !d.staged && (s.airspace || index === frames.length - 1)) {
        const goal = d.leg === 'pickup' ? s.tasks[d.taskId - 1].pickup : d.slot;
        if (dist2(d, goal) < (recovery || s.airspace ? 1e-12 : 1)) {
          if (s.tasks) relay.arrive(s, d);
          else d.state = 'drop';
        }
      } else if (d.state === 'drop') {
        d.progress = nextProgress;
        if (d.progress === 1) {
          if (s.tasks) {
            const task = relay.complete(s,d);
            if (s.operation) operation.delivered(s,d,task);
          }
          d.state = 'done';
          s.zones.find(z => z.id === d.target).delivered++;
          s.stats.delivered++;
        }
      }
      // A speed cap may stop a courier without triggering the guard. Track
      // near-stationary flight from brake onset through the last delivery.
      const pause = s.disruption;
      if (pause && s.time >= pause.start && d.state === 'flight' &&
          (d.id !== pause.id || s.time >= pause.end) && d.vx * d.vx + d.vy * d.vy < 1) {
        s.stats.slowSteps++;
      }
    }
    s.stats.maxHeld = Math.max(s.stats.maxHeld, held);
    if (s.charging) charging.advance(s,DT);
    if (s.operation) operation.advance(s,DT,frames);
    if (!survey) s.finished = s.stranded || relay.finished(s);
    // Confirmed carrier flights use no radio input. During a batched step
    // only the stationary observers need their direct station links. Always
    // rebuild for bids, scans, landing/dispatch and every visible snapshot.
    const inTransit = s.operation && !last && !s.net.pending && s.time > 14 &&
      !s.discovery.pending && !s.drones.some(d => d.state === 'scouting') &&
      s.drones.some(active) && s.time < 120000;
    // During final charging of a stationary large fleet the radio graph is
    // unchanged. Refresh it for visible samples, outages and new requests.
    const stationary = s.drones.length>500 && s.operation && !last &&
      !s.net.pending && s.time>14 && !s.discovery.pending &&
      s.stats.delivered===s.operation.target && !s.drones.some(d=>active(d) || d.state==='scouting');
    if (s.net && !inTransit && (!stationary || !s.finalNetwork)) network.afterStep(s, relay.estimate, relay.award);
    if (s.drones.length>500) s.finalNetwork=!!stationary;
    if (survey) survey.update(frames,DIAMETER);
    else if (s.charging) charging.dispatch(s, DIAMETER);
    else if (s.tasks) relay.launch(s, DIAMETER);
    // Sample before traffic.prepare stages the new departures. On large
    // fleets the density display only needs a sample for visible frames.
    if (s.drones.length>100 ? last || s.finished || s.mesh?.awaiting : !inTransit || !recovery) {
      sense(s.drones);
    }
  }

  // Drills replay operator actions on the same simulation clock as manual
  // runs. Defaults are fixed so an unrelated control cannot change a drill.
  function create(options = {}) {
    const { drill = 'none' } = options;
    const leaderDrill = drill==='leadership' || drill==='election';
    const splitDrill = drill==='regroup' || drill==='economy' || leaderDrill;
    const peerDrill = splitDrill || drill==='neighbors' || drill==='silence';
    const layeredDrill = drill === 'altitude' || peerDrill;
    if (!layeredDrill && !['none','energy','parallel','dynamic','predictive','fleetplan','objective','chargebalance','relocation','relocationefficiency','handover','scout','hub','partition','weather'].includes(drill)) throw new RangeError('Unknown drill');
    const { count = 36, scenario = 'balanced', adaptive, mode:requestedMode,
      densityOverride = null, autoFail = true, autoOutage = true,
      coordination = 'central', peerRange = 120,
      dispatch:dispatchMode = 'fixed', elections = false,
      chargingPolicy = 'full', emergency = false, parallel = false, dynamicCapacity = false, predictiveCharging = false, adaptiveFleet = false, multiObjective = false, chargeBalance = false, relocation = false, relocationEfficiency = false,
      subswarm = false, channel = 'instant', radioPower = channel==='adaptive', delayMs = 300, loss = 20, seed = 42,
      policy = 'dance', environment = 'off', altitude = 'off', autoSurge = true, target = 100, ports = 12, hiveMode = 'single',
      power = scenario === 'recharge' ? 'limited' : 'mixed' } = drill === 'none' ? options : ['energy','parallel','dynamic','predictive','fleetplan','objective','chargebalance','relocation','relocationefficiency'].includes(drill) ? {
        scenario:'continuous',environment:'wind',altitude:'layers',coordination:'local',
        channel:'adaptive',subswarm:true,elections:true,seed:drill==='relocationefficiency'?42:4,ports:drill==='relocationefficiency'?12:3,count:drill==='relocationefficiency'?500:36,hiveMode:'smart',
        dispatch:'adaptive',chargingPolicy:'mission',emergency:true,policy:'fairDance',autoFail:false,
        parallel:drill!=='energy',
        dynamicCapacity:!['energy','parallel'].includes(drill),
        predictiveCharging:!['energy','parallel','dynamic'].includes(drill),
        adaptiveFleet:['fleetplan','objective','chargebalance','relocation','relocationefficiency'].includes(drill),multiObjective:['objective','chargebalance','relocation','relocationefficiency'].includes(drill),chargeBalance:['chargebalance','relocation','relocationefficiency'].includes(drill),relocation:['relocation','relocationefficiency'].includes(drill),relocationEfficiency:drill==='relocationefficiency',
      } : layeredDrill || ['hub','partition','weather'].includes(drill) ? {
        environment:layeredDrill || drill === 'weather' ? 'wind' : 'off',
        altitude:layeredDrill ? 'layers' : 'off',
        coordination:peerDrill ? 'local' : 'central',
        subswarm:leaderDrill, elections:drill==='election',
        channel:drill==='regroup' ? 'relay' : splitDrill ? 'adaptive' : 'instant',
        // Seed 4 makes the alternate path visible at the first R1 closure.
        seed:splitDrill ? 4 : 42,
        scenario:'continuous', hiveMode:'smart', policy:'fairDance', autoFail:drill === 'partition',
      } : {
        scenario:'continuous', count:12, power:'full', autoFail:drill === 'handover',
        autoOutage:false, autoSurge:false,
      };
    if (!['off','low','layers','adaptive'].includes(altitude) || (altitude !== 'off' && environment === 'off')) {
      throw new RangeError('Altitude requires an active airspace and a valid layer policy');
    }
    if (environment !== 'off' && (scenario !== 'continuous' || !['clear','urban','wind'].includes(environment))) {
      throw new RangeError('Airspace controls require continuous service and a valid environment');
    }
    if (!['central','local'].includes(coordination) ||
        (coordination === 'local' && !['layers','adaptive'].includes(altitude))) {
      throw new RangeError('Local coordination requires multi-layer flights');
    }
    if (!['full','mission'].includes(chargingPolicy) || (chargingPolicy==='mission' &&
        (scenario!=='continuous' || hiveMode==='single' || !['layers','adaptive'].includes(altitude)))) {
      throw new RangeError('Mission charging requires continuous service, three hives and multiple layers');
    }
    if (typeof emergency!=='boolean' || (emergency && chargingPolicy!=='mission')) {
      throw new RangeError('Medical priority requires mission charging');
    }
    if (typeof parallel!=='boolean' || (parallel && chargingPolicy!=='mission')) {
      throw new RangeError('Independent hive departures require mission charging');
    }
    if (typeof dynamicCapacity!=='boolean' || (dynamicCapacity && !parallel)) {
      throw new RangeError('Dynamic hive capacity requires independent hive departures');
    }
    if (typeof predictiveCharging!=='boolean' || (predictiveCharging && !dynamicCapacity)) {
      throw new RangeError('Predictive charging requires dynamic hive capacity');
    }
    if (typeof adaptiveFleet!=='boolean' || (adaptiveFleet && (!predictiveCharging || dispatchMode!=='adaptive'))) {
      throw new RangeError('Adaptive fleet planning requires predictive charging and adaptive dispatch');
    }
    if (typeof multiObjective!=='boolean' || (multiObjective && !adaptiveFleet)) {
      throw new RangeError('Multi-objective planning requires adaptive fleet planning');
    }
    if (typeof chargeBalance!=='boolean' || (chargeBalance && !multiObjective)) {
      throw new RangeError('Charge load balancing requires multi-objective planning');
    }
    if (typeof relocation!=='boolean' || (relocation && !chargeBalance)) {
      throw new RangeError('Inter-hive relocation requires charge load balancing');
    }
    if (typeof relocationEfficiency!=='boolean' || (relocationEfficiency && !relocation)) {
      throw new RangeError('Energy-aware relocation requires inter-hive relocation');
    }
    if (!['fixed','adaptive'].includes(dispatchMode) || (dispatchMode==='adaptive' &&
        (scenario!=='continuous' || hiveMode==='single' || !['layers','adaptive'].includes(altitude)))) {
      throw new RangeError('Adaptive dispatch requires continuous service, three hives and multiple layers');
    }
    if (typeof elections!=='boolean' || (elections && (!subswarm || !radioPower))) {
      throw new RangeError('Ballot messages require subgroups and radio energy');
    }
    if (typeof subswarm!=='boolean' || (subswarm && channel!=='adaptive')) {
      throw new RangeError('Subgroups require the adaptive plan channel');
    }
    if (typeof radioPower!=='boolean' || (radioPower && channel==='instant')) {
      throw new RangeError('Radio energy requires the delayed plan channel');
    }
    if (!['instant','direct','relay','adaptive'].includes(channel) || (channel!=='instant' && coordination!=='local')) {
      throw new RangeError('Packet simulation requires local coordination');
    }
    if (![100,300,600].includes(delayMs) || ![0,20,50,100].includes(loss) ||
        !Number.isInteger(seed) || seed<1 || seed>2147483647) throw new RangeError('Invalid packet settings');
    if (![60,120,240].includes(peerRange)) throw new RangeError('Invalid peer range');
    if (hiveMode !== 'single' && (scenario !== 'continuous' || !['nearest','smart'].includes(hiveMode))) {
      throw new RangeError('Multiple hives require continuous service and a valid return policy');
    }
    let mode = requestedMode;
    const largeFleet = count>100;
    if (!Number.isInteger(count) || count < 1 || count > 1000) {
      throw new RangeError('count must be an integer from 1 to 1000');
    }
    if (largeFleet && (scenario!=='continuous' || hiveMode==='single' || !['layers','adaptive'].includes(altitude))) {
      throw new RangeError('More than 100 robots require continuous service, three hives and three flight layers');
    }
    if (!['balanced', 'urgent', 'corridor', 'braking', 'relay', 'network', 'recharge','discovery','continuous'].includes(scenario)) {
      throw new RangeError('Unknown scenario');
    }
    if (typeof autoFail !== 'boolean') throw new TypeError('autoFail must be a boolean');
    // Explicit legacy adaptive flags reproduce the v0.1 experiments.
    if (adaptive !== undefined) {
      if (typeof adaptive !== 'boolean') throw new TypeError('adaptive must be a boolean');
      if (mode !== undefined) throw new TypeError('Choose mode or adaptive, not both');
      mode = adaptive ? 'fixed' : 'off';
    }
    if (mode === undefined) mode = 'density';
    if (!['density', 'fixed', 'off'].includes(mode)) throw new RangeError('Unknown mode');
    // Hold density constant only for controlled experiments. Sensing stays live.
    if (densityOverride !== null && (mode !== 'density' || !Number.isFinite(densityOverride) ||
      densityOverride < 0 || densityOverride > 1)) throw new RangeError('Invalid density override');
    const zones = ZONES.map(z => ({ ...z }));
    const pitch = largeFleet ? hubs.PAD_PITCH : Math.min(32, 208 / Math.sqrt(count));
    const scouts = zones.map(discovery.scoutStart);
    const facilities = hiveMode==='single' ? null : hubs.create(ports,lattice,count,scouts);
    const start = largeFleet ? scouts.concat(Array.from({length:count-scouts.length},(_,i)=>
      facilities[i%3].pads[Math.floor(i/3)])) : lattice(HIVE,count,pitch,1);
    const exploring = scenario === 'discovery' || scenario === 'continuous';
    const connected = scenario === 'network' || scenario === 'recharge' || exploring;
    const plan = exploring ? {tasks:[],goals:start} :
      scenario === 'relay' || connected ? relay.plan(start, requests(count, zones, false).flat()) : null;
    const frames = plan
      ? [{ time:0, points:start }, { time:22, points:plan.goals }]
      : routes(start, zones, scenario);
    const slots = frames[frames.length - 1].points;
    const drones = start.map((p, i) => ({
      id: i + 1, ...p, vx: 0, vy: 0, slot: slots[i], target: slots[i].target,
      state: 'flight', progress: 0, avoiding: false, held: false, heldBy: null, holds: 0,
      neighbors: 0, density: 0,
    }));
    sense(drones);
    const front = drones.reduce((a, b) => {
      if (a.x !== b.x) return a.x > b.x ? a : b;
      return Math.abs(a.y - HIVE.y) <= Math.abs(b.y - HIVE.y) ? a : b;
    });
    const stats = { collisions: 0, minDistance: count === 1 ? Infinity : pitch,
      delivered: 0, avoidances: 0, interventions: 0, blocked: 0, maxHeld: 0, slowSteps: 0 };
    const controls = drones.map(() => ({ dx: 0, dy: 0, brake: 0, risk: 0, stall: 0 }));
    const moves = drones.map(() => ({ x:0, y:0, dx:0, dy:0, brake:0, risk:0, avoiding:false, heldBy:null }));
    let ticks = 0, remainder = 0, survey;
    const s = {
      time: 0, drones, zones, stats, scenario, drill, hiveMode, mode, dispatchMode, chargingPolicy, emergency, parallel, dynamicCapacity, predictiveCharging, adaptiveFleet, multiObjective, chargeBalance, relocation, relocationEfficiency, adaptive: mode !== 'off', densityOverride,
      hive: { ...HIVE },
      disruption: scenario === 'braking' ? { id: front.id, start: 9, end: 11.5 } : null,
      corridor: scenario === 'corridor' ? { ...GATE } : null, finished: false,
      step(seconds = DT) {
        if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid time step');
        if (s.mesh?.awaiting) return;
        remainder += seconds;
        while (!s.finished && remainder >= DT - 1e-10) {
          remainder -= DT;
          s.time = ++ticks * DT;
          tick(s, frames, controls, survey, moves, remainder < DT - 1e-10);
          const radio=s.peers?.channel;
          if (radio) radio.advance();
          s.groups?.refresh();
          if (s.airspace) traffic.prepare(s);
          if (radio) {
            if (s.finished && radio.pending) radio.reset();
            else for (const d of drones) if (d.itinerary) radio.publish(d);
          }
          if (drill === 'weather' && (s.time === 17 || s.time === 55)) s.setRestriction(s.time === 17);
          if (drill === 'silence' && (s.time === 16 || s.time === 19)) s.setPeerRadio(s.time === 19);
          if (layeredDrill && (s.time === 18 || s.time === 45)) s.setRestriction(s.time === 18);
          if (drill === 'partition' && (s.time === 12 || s.time === 150)) s.setPartition(s.time === 12);
          if (splitDrill && (s.time===20 || s.time===60)) s.setPartition(s.time===20);
          if (leaderDrill && s.time===24 && !s.failLeader()) {
            s.events.push({type:'skippedFailure',time:s.time,robotId:null,taskId:null,target:null,
              from:null,bids:0,reason:'noFlight'});
          }
          if (s.finished && s.net && (s.drones.length>500 || s.parallel)) network.refresh(s);
          if (s.finished && s.energy) s.energy.finish();
          if (s.finished && s.groups?.active) s.groups.refresh(true);
          // A manual split may exhaust all local work. Stop here instead
          // of consuming the remaining batch or timing out during the pause.
          if (s.mesh?.awaiting) { remainder = 0; break; }
          if (drill === 'scout' && s.time === 13) s.fail(1);
          if (drill === 'hub' && (s.time === 15 || s.time === 105)) s.setHub(2,s.time === 105);
        }
      },
    };
    if (plan) {
      relay.attach(s, plan.tasks, autoFail);
      if (scenario === 'continuous') operation.attach(s,target,ports);
      if (exploring) survey = discovery.attach(s, policy, autoSurge, lattice);
      if (hiveMode !== 'single') {
        s.hubs = facilities;
        for (const h of s.hubs) h.parked = [];
        // Keep the three original scouts. Distribute carriers before charging
        // or building the first radio snapshot, without moving them later.
        for (const [i,d] of drones.slice(3).entries()) {
          const h = s.hubs[i%3];
          const pad = h.pads[Math.floor(i/3)];
          Object.assign(d,{hubId:h.id,x:pad.x,y:pad.y,slot:null});
        }
        mesh.attach(s);
        s.setPartition = value => {
          if (!s.mesh.toggle(value)) return false;
          s.peers?.channel?.reset();
          s.election?.reset();
          network.refresh(s);
          survey.sync(true);
          s.groups?.refresh(true);
          sense(s.drones);
          return true;
        };
        s.setHub = (id,online) => {
          if (!operation.setHub(s,id,online)) return false;
          s.groups?.refresh(true);
          if (s.airspace) traffic.prepare(s);
          network.refresh(s);
          survey.sync();
          sense(s.drones);
          return true;
        };
      }
      if (connected) network.attach(s, power, autoOutage);
      if (chargingPolicy==='mission') {
        const energy=typeof module!=='undefined' && module.exports ? require('./energy.js') : globalThis.HiveEnergy;
        energy.attach(s,environment);
      }
      if (s.operation) operation.prepare(s);
      if (coordination === 'local') peers.attach(s,peerRange,{channel,delayMs,loss,seed,radioPower});
      if (subswarm) (typeof module!=='undefined' && module.exports ? require('./groups.js') : globalThis.HiveGroups).attach(s,elections);
      if (environment !== 'off') traffic.attach(s,environment,altitude);
      if (scenario === 'recharge') charging.attach(s);
      s.fail = id => {
        if (!relay.fail(s, id)) return false;
        if (s.airspace) traffic.forget(s.drones[id-1]);
        s.peers?.channel?.reset(id);
        if (s.charging) charging.remove(s,id);
        if (s.operation) operation.remove(s,id);
        if (s.net) network.refresh(s);
        if (survey) survey.sync();
        s.groups?.refresh(true);
        sense(s.drones);
        return true;
      };
      if (survey) {
        const mute = s.mute;
        s.mute = (id,value) => {
          if (!mute(id,value)) return false;
          if (value) s.peers?.channel?.reset(id);
          s.groups?.refresh(true);
          survey.sync();
          return true;
        };
        sense(s.drones);
      }
    }
    if (drill === 'handover') for (let id=6; id<=12; id++) s.mute(id,true);
    if (drill === 'scout') for (let id=5; id<=12; id++) s.fail(id);
    return s;
  }

  const api = { create, sweptDistance2, DT, RADIUS, SENSE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveEngine = api;
})();
