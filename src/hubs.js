// Pure return planning. The operation owns live queues, charging and flight.
(function () {
  'use strict';
  const { travelCost } = typeof module !== 'undefined' && module.exports
    ? require('./network.js') : globalThis.HiveNetwork;
  const { quote } = typeof module !== 'undefined' && module.exports
    ? require('./traffic.js') : globalThis.HiveTraffic;
  const {allowance} = typeof module !== 'undefined' && module.exports
    ? require('./radio-energy.js') : globalThis.HiveRadioEnergy;
  const geo = typeof module !== 'undefined' && module.exports
    ? require('./airspace.js') : globalThis.HiveAirspace;
  const centers = [{ x:125, y:300 }, { x:450, y:145 }, { x:450, y:455 }];
  const PAD_PITCH = 14;
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const duration = length => Math.max(1,Math.ceil(length/32*30)/30);
  const key = p => p.x+','+p.y;
  // Preserve the dispatch heuristic for comparable trials. Check the actual
  // route and wind forecast before offering or swapping a landing pad.
  const reachable = (s,d,p) => d.battery-(s.energySafety ? allowance(s.airspace,d,p) :
    s.airspace ? quote(s,d,p).cost : travelCost(d,p)) >= s.net.reserve;

  // Disjoint ground areas. Keep a 14-unit aisle between neighboring
  // facilities and leave the three scout entry points unoccupied. The
  // same 1,500 physical pads serve all fleets of 500 to 1,000 robots.
  function pads(center,lattice,count,scouts) {
    if (count<=100) return lattice(center,100,19,1);
    const half = PAD_PITCH/2, splitX = 229, splitY = centers[0].y;
    // Generate spare shells so clipping the map and the neighboring grounds
    // never forces two sites to share a pad. Retain the original radial order.
    const available=lattice(center,3*count,PAD_PITCH,1).filter(p=>{
      if (center===centers[0]) {
        if (p.x>splitX-half) return false;
      } else {
        if (p.x<splitX+half || p.x>geo.restriction.x-geo.margin) return false;
        if (center===centers[1] ? p.y>splitY-half : p.y<splitY+half) return false;
      }
      if (scouts.some(start=>distance(p,start)<PAD_PITCH)) return false;
      return geo.clear(p,p,geo.restricted);
    });
    if (available.length<count) throw new RangeError('Not enough clear pads for this fleet');
    return available.slice(0,count);
  }

  function create(ports,lattice,count=100,scouts=[]) {
    if (!Number.isInteger(ports) || ports < 3 || ports > 24) {
      throw new RangeError('Three hives need 3 to 24 charging ports');
    }
    return centers.map((center,i) => ({
      ...center, id:i+1, online:true,
      ports:Math.floor(ports/3)+(i < ports%3 ? 1 : 0),
      docks:[], queue:[], departures:0, delivered:0, cycles:0,
      pads:pads(center,lattice,Math.min(count,500),scouts),
    }));
  }

  // Availability in seconds from now, first for current sessions, then for
  // the waiting line. Only this snapshot receives tentative reservations.
  function calendar(hub,byId,rate) {
    const free = Array(hub.ports).fill(0);
    const remaining = id => (100-byId.get(id).battery)/rate;
    hub.docks.forEach((id,i) => { free[i] = remaining(id); });
    for (const id of hub.queue) {
      const i = free.indexOf(Math.min(...free));
      free[i] += remaining(id);
    }
    return free;
  }

  function option(s,d,site) {
    // Pads are ordered from the innermost lattice shell outwards. A robot
    // low on energy may still reach a pad on the near edge of a live hive.
    const index = site.pads.findIndex(p => reachable(s,d,p));
    if (index === -1) return null;
    const length = distance(d,site.pads[index]);
    const next = Math.min(...site.free);
    const goal=s.energy ? s.energy.goal(site.pads[index]) : 100;
    const ready = Math.max(duration(length),next)+Math.max(0,goal-d.battery+travelCost(d,site.pads[index]))/s.operation.rate;
    const score = s.hiveMode === 'nearest' ? distance(d,site.hub) : ready;
    return { site, index, ready, score, port:site.free.indexOf(next) };
  }

  // The last reachable pad may have gone to a robot with other options.
  // Only in that case, try an augmenting path through the tentative plan.
  // No partial assignments reach the operation if the matching fails.
  function repair(s,priority,sites,routes) {
    const free = sites.flatMap(site => site.pads.map(pad => ({ pad, hubId:site.hub.id })));
    function place(robot,seen) {
      const i = free.findIndex(r => reachable(s,robot,r.pad));
      if (i !== -1) {
        routes.push({ robot, ...free.splice(i,1)[0] });
        return true;
      }
      for (const r of routes) {
        if (seen.has(r) || !reachable(s,robot,r.pad)) continue;
        seen.add(r);
        if (!place(r.robot,seen)) continue;
        r.robot = robot;
        return true;
      }
      return false;
    }
    for (const robot of priority.slice(routes.length)) {
      if (!place(robot,new Set())) return false;
    }
    return true;
  }

  // Equal-phase straight returns must not cross. As in the outbound auction,
  // swapping an inverted pair strictly decreases total squared path length.
  // Keep both robots within reserve, even when their hives differ.
  function untangle(s,routes) {
    let changed;
    do {
      changed = false;
      for (let i=0; i<routes.length; i++) {
        const a = routes[i];
        for (let j=0; j<i; j++) {
          const b = routes[j];
          const dot = (a.robot.x-b.robot.x)*(a.pad.x-b.pad.x) +
            (a.robot.y-b.robot.y)*(a.pad.y-b.pad.y);
          if (dot >= -1e-8 || !reachable(s,a.robot,b.pad) ||
              !reachable(s,b.robot,a.pad)) continue;
          [a.pad,b.pad] = [b.pad,a.pad];
          [a.hubId,b.hubId] = [b.hubId,a.hubId];
          changed = true;
        }
      }
    } while (changed);
  }

  function allocate(s,robots) {
    if (!robots.length) return [];
    const moving = new Set(robots.map(d => d.id));
    if (moving.size !== robots.length) throw new RangeError('Duplicate returning robot');
    const byId = new Map(s.drones.map(d => [d.id,d]));
    const occupied = new Set();
    for (const d of s.drones) {
      if (!moving.has(d.id) && d.state !== 'failed' && d.hubId != null && d.home) {
        occupied.add(key(d.home));
        if (s.parallel && d.diversionHome) occupied.add(key(d.diversionHome));
      }
    }
    const sites = s.hubs.filter(hub => hub.online).map(hub => ({
      hub, free:s.energy ? s.energy.calendar(hub,moving) : calendar(hub,byId,s.operation.rate),
      pads:hub.pads.filter(p => !occupied.has(key(p))),
    }));
    const routes = [];
    const priority = robots.slice().sort((a,b) => a.battery-b.battery || a.id-b.id);
    for (const robot of priority) {
      const best = sites.map(site => option(s,robot,site)).filter(Boolean)
        .sort((a,b) => a.score-b.score || a.site.hub.id-b.site.hub.id)[0];
      if (!best) {
        if (!repair(s,priority,sites,routes)) return null;
        break;
      }
      const { site, index, port, ready } = best;
      site.free[port] = ready;
      const [pad] = site.pads.splice(index,1);
      routes.push({ robot, pad, hubId:site.hub.id });
    }
    routes.sort((a,b) => a.robot.id-b.robot.id);
    untangle(s,routes);
    return routes.map(({robot,pad,hubId}) => ({
      robotId:robot.id, hubId, home:{ x:pad.x, y:pad.y },
    }));
  }

  // Compare complete fleets after pad exchanges. Drones in the same wave
  // land together, then join the real FIFO in robot-ID order.
  function estimate(s,plan) {
    const byId = new Map(s.drones.map(d => [d.id,d]));
    const moving=s.energy && new Set(plan.map(r=>r.robotId));
    const service = s.hubs.map(h => s.energy ? s.energy.calendar(h,moving) : calendar(h,byId,s.operation.rate));
    const flight = duration(Math.max(...plan.map(r => distance(byId.get(r.robotId),r.home))));
    let sum = 0;
    for (const {robotId,hubId,home} of plan) {
      const d = byId.get(robotId);
      const free = service[hubId-1];
      const j = free.indexOf(Math.min(...free));
      const goal=s.energy ? s.energy.goal(home) : 100;
      const cost = Math.max(0,goal-d.battery+travelCost(d,home))/s.operation.rate;
      free[j] = Math.max(flight,free[j])+cost;
      sum += free[j];
    }
    return sum;
  }

  function plan(s,robots) {
    if (s.mesh?.split) {
      // Keep the original pad for every isolated sortie. The independent
      // traffic guard handles emergency diversions if a facility goes down.
      if (robots.every(d => s.hubs[d.hubId-1].online && reachable(s,d,d.home))) {
        return robots.map(d=>({robotId:d.id,hubId:d.hubId,home:{...d.home}}));
      }
      return allocate({...s,hiveMode:'nearest'},robots);
    }
    const first = allocate(s,robots);
    if (s.hiveMode !== 'smart' || !first || !robots.length) return first;
    const near = allocate({...s,hiveMode:'nearest'},robots);
    return near && estimate(s,near) < estimate(s,first) ? near : first;
  }

  const api = { create, duration, plan, PAD_PITCH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveHubs = api;
})();
