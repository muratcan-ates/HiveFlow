// A snapshot of the radio network. Stations are roots, with no relay cost
// between stations. Each connected robot contributes one incoming tree edge.
(function () {
  'use strict';

  function validate(nodes, robots) {
    const ids = new Set();
    for (const { id, x, y } of nodes) {
      if (!Number.isSafeInteger(id) || (id > 0) !== robots || ids.has(id)) {
        throw new RangeError('Expected distinct positive robot IDs and nonpositive station IDs');
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new TypeError('Radio coordinates must be finite');
      }
      ids.add(id);
    }
  }

  function connect(drones, stations, range, blackout = false, domain = null) {
    if (!Number.isFinite(range) || range < 0) throw new RangeError('Invalid radio range');
    if (typeof blackout !== 'boolean') throw new TypeError('blackout must be a boolean');
    validate(drones, true);
    validate(stations, false);
    const links = [], routes = new Map();
    let maxHops = 0;
    let frontier = blackout ? [] : stations;
    let remaining = drones.filter(d => d.state !== 'failed' && d.state !== 'parked' && d.muted !== true)
      .sort((a, b) => a.id - b.id);

    // Multi-source BFS. Finish a whole layer before accepting new relays.
    // Ties prefer a shorter final link, then the lower parent ID.
    while (frontier.length && remaining.length) {
      const next = [], pending = [];
      for (const d of remaining) {
        let parent = null, best = Infinity;
        for (const p of frontier) {
          if (domain && domain(p) !== domain(d)) continue;
          const dx = d.x-p.x, dy = d.y-p.y;
          // A smaller component bound cannot exclude a nearer relay or
          // an exact tie. Keep the original metric at the range boundary.
          const bound = Math.min(range,best);
          if (Math.abs(dx) > bound || Math.abs(dy) > bound) continue;
          const distance = Math.hypot(dx,dy,(d.z ?? 0)-(p.z ?? 0));
          if (distance > range) continue;
          if (distance < best || (distance === best && p.id < parent.id)) {
            parent = p;
            best = distance;
          }
        }
        if (!parent) {
          pending.push(d);
          continue;
        }
        const route = routes.get(parent.id) || [parent.id];
        routes.set(d.id, [...route, d.id]);
        links.push({ from:parent.id, to:d.id });
        maxHops = route.length;
        next.push(d);
      }
      remaining = pending;
      frontier = next;
    }
    return { links, routes, connected:routes.size, maxHops };
  }

  const api = { connect };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveRadio = api;
})();
