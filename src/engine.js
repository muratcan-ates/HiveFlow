// Unitless 2-D research model. Coordinates describe an illustrative map, not GPS.
(function () {
  'use strict';

  const DT = 1 / 30;
  const RADIUS = 6;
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
  const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

  // Closest center separation during one step, including a possible midpoint
  // crossing. da and db are displacements, not velocities.
  function sweptDistance2(a, b, da, db) {
    const x = a.x - b.x, y = a.y - b.y;
    const u = da.x - db.x, v = da.y - db.y;
    const speed2 = u * u + v * v;
    const t = speed2 ? clamp(-(x * u + y * v) / speed2, 0, 1) : 0;
    return (x + t * u) ** 2 + (y + t * v) ** 2;
  }

  // Fill successive radial shells on a triangular lattice. Leave the center
  // empty for the hive marker and an extra ring empty for the drop zone label.
  function lattice(center, n, pitch, inner) {
    const points = [];
    for (let q = -7; q <= 7; q++) {
      for (let r = -7; r <= 7; r++) {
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
  function dispatch(origins, zones, urgent) {
    const shares = urgent ? [0.6, 0.2, 0.2] : [1 / 3, 1 / 3, 1 / 3];
    const quotas = shares.map(share => share * origins.length);
    const remaining = quotas.map(Math.floor);
    const order = [0, 1, 2].sort((a, b) =>
      (quotas[b] - remaining[b]) - (quotas[a] - remaining[a]));
    const extra = origins.length - remaining.reduce((a, b) => a + b, 0);
    for (let i = 0; i < extra; i++) remaining[order[i]]++;

    const slots = zones.map((z, i) => {
      z.priority = urgent && i === 0 ? 2 : 1;
      z.demand = remaining[i];
      z.delivered = 0;
      return lattice(z, z.demand, 20, 3).map(p => ({ ...p, target: z.id }));
    });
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

  // Compute looming from relative velocity and position. For a small apparent
  // size proportional to 1/d, the fractional growth rate is -d'/d. Only
  // closing neighbors with a small predicted miss distance cause a response.
  function steer(drones, moves, controls) {
    for (let i = 0; i < drones.length; i++) {
      const a = drones[i];
      if (a.state === 'done') continue;
      for (let j = 0; j < i; j++) {
        const b = drones[j];
        if (b.state === 'done') continue;
        const x = a.x - b.x, y = a.y - b.y, d2 = x * x + y * y;
        if (d2 > 55 ** 2 || d2 === 0) continue;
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

  // A temporary external disturbance acts on the same leader and at the same
  // time in both modes. Bound catch-up speed for every drone after a delay.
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
    let changed, min2;
    do {
      changed = false;
      min2 = Infinity;
      for (let i = 0; i < s.drones.length; i++) {
        for (let j = 0; j < i; j++) {
          if (s.drones[i].state === 'done' || s.drones[j].state === 'done') continue;
          const d2 = sweptDistance2(s.drones[i], s.drones[j], moves[i], moves[j]);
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
            changed = true;
            s.stats.interventions++;
          }
        }
      }
    } while (changed);
    s.stats.minDistance = Math.min(s.stats.minDistance, Math.sqrt(min2));
    // A collision count is the number of ticks with at least one contact.
    if (min2 <= DIAMETER ** 2) s.stats.collisions++;
  }

  function tick(s, frames, controls) {
    const next = frames.findIndex(f => f.time >= s.time);
    const index = next < 0 ? frames.length - 1 : next;
    const a = frames[index - 1], b = frames[index];
    const t = clamp((s.time - a.time) / (b.time - a.time), 0, 1);
    const ease = t * t * (3 - 2 * t);
    const moves = s.drones.map((d, i) => {
      const p = a.points[i], q = b.points[i];
      const m = { x: 0, y: 0, dx: 0, dy: 0, brake: 0, risk: 0, avoiding: false };
      if (d.state === 'flight') {
        // Track each guide point with a finite response time. A pilot can lag
        // behind its guide during a maneuver and catch up gradually afterwards.
        m.x = (p.x + (q.x - p.x) * ease - d.x) * 2 * DT;
        m.y = (p.y + (q.y - p.y) * ease - d.y) * 2 * DT;
      }
      return m;
    });
    if (s.adaptive) steer(s.drones, moves, controls);
    if (s.disruption) limit(s, moves);
    guard(s, moves);
    s.drones.forEach((d, i) => {
      const m = moves[i];
      if (m.avoiding && !d.avoiding) s.stats.avoidances++;
      d.avoiding = m.avoiding;
      d.x += m.x;
      d.y += m.y;
      d.vx = m.x / DT;
      d.vy = m.y / DT;
      if (d.state === 'flight' && index === frames.length - 1 && dist2(d, d.slot) < 1) {
        d.state = 'drop';
      } else if (d.state === 'drop') {
        d.progress = Math.min(1, d.progress + DT / (2 + (d.id % 5) * 0.25));
        if (d.progress === 1) {
          d.state = 'done';
          s.zones.find(z => z.id === d.target).delivered++;
          s.stats.delivered++;
        }
      }
    });
    s.finished = s.stats.delivered === s.drones.length;
  }

  function create({ count = 36, scenario = 'balanced', adaptive = true } = {}) {
    if (!Number.isInteger(count) || count < 1 || count > 100) {
      throw new RangeError('count must be an integer from 1 to 100');
    }
    if (!['balanced', 'urgent', 'corridor', 'braking'].includes(scenario)) {
      throw new RangeError('Unknown scenario');
    }
    if (typeof adaptive !== 'boolean') throw new TypeError('adaptive must be a boolean');
    const zones = ZONES.map(z => ({ ...z }));
    const pitch = Math.min(32, 208 / Math.sqrt(count));
    const start = lattice(HIVE, count, pitch, 1);
    const frames = routes(start, zones, scenario);
    const slots = frames[frames.length - 1].points;
    const drones = start.map((p, i) => ({
      id: i + 1, ...p, vx: 0, vy: 0, slot: slots[i], target: slots[i].target,
      state: 'flight', progress: 0, avoiding: false,
    }));
    const front = drones.reduce((a, b) => {
      if (a.x !== b.x) return a.x > b.x ? a : b;
      return Math.abs(a.y - HIVE.y) <= Math.abs(b.y - HIVE.y) ? a : b;
    });
    const stats = { collisions: 0, minDistance: count === 1 ? Infinity : pitch,
      delivered: 0, avoidances: 0, interventions: 0 };
    const controls = drones.map(() => ({ dx: 0, dy: 0, brake: 0, risk: 0 }));
    let ticks = 0, remainder = 0;
    const s = {
      time: 0, drones, zones, stats, scenario, adaptive, hive: { ...HIVE },
      disruption: scenario === 'braking' ? { id: front.id, start: 9, end: 11.5 } : null,
      corridor: scenario === 'corridor' ? { ...GATE } : null, finished: false,
      step(seconds = DT) {
        if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid time step');
        remainder += seconds;
        while (!s.finished && remainder >= DT - 1e-10) {
          remainder -= DT;
          s.time = ++ticks * DT;
          tick(s, frames, controls);
        }
      },
    };
    return s;
  }

  const api = { create, sweptDistance2, DT, RADIUS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveEngine = api;
})();
