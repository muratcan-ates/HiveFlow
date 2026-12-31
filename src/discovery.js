// Spatial observations and a shared, versioned ledger. Only the sensor reads
// the local need. Dispatch sees the acknowledged totals, never the scenario.
(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const network = node ? require('./network.js') : globalThis.HiveNetwork;
  const relay = node ? require('./relay.js') : globalThis.HiveRelay;
  const auction = node ? require('./auction.js') : globalThis.HiveAuction;
  const operation = node ? require('./operation.js') : globalThis.HiveOperation;
  const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);
  const standby = d => d.role === 'carrier' && d.state === 'done' && !d.target && !d.queue.length;
  const position = ({x,y}) => ({x,y});
  const MAX_NEEDS = 100;
  const FIRST_WAVE = 14;
  const SURGE_AT = 22;
  const GRACE = 5;
  const ENTRY = 245;
  const LIMIT = 920;

  function event(s, type, fields) {
    s.events.push({ type, time:s.time, robotId:null, taskId:null, target:null,
      from:null, bids:0, ...fields });
  }

  function startScout(d, zone, speed) {
    d.role = 'scout';
    d.target = zone.id;
    d.state = 'scouting';
    d.scanSpeed = speed;
    // Follow a predetermined search strip. The site only becomes a
    // waypoint once the sensor is close enough to make an observation.
    d.slot = { x:d.x === ENTRY && d.y === zone.y ? LIMIT : ENTRY, y:zone.y };
    zone.scoutId = d.id;
  }

  function strength(zone) {
    return zone.waiting * zone.priority / (1 + zone.distance / 700);
  }

  function refreshTotals(s) {
    const info = s.discovery;
    info.scoutCount = s.drones.filter(d => d.role === 'scout' && d.state !== 'failed').length;
    info.pending = 0;
    info.reported = 0;
    for (const z of s.zones) {
      z.assigned = 0;
      z.waiting = 0;
      if (z.announcedAt !== null) info.reported++;
      info.pending += z.detected - z.demand;
    }
    for (const task of s.tasks) {
      if (task.status === 'delivered' || task.status === 'open') continue;
      const z = s.zones[task.zoneIndex];
      if (task.status === 'waiting') z.waiting++;
      else z.assigned++;
    }
    for (const z of s.zones) z.signal = strength(z);
  }

  function publish(s,z,record,packet) {
    // Absolute observations make a retransmission or a new scout idempotent.
    const delta = packet.total - z.demand;
    if (delta <= 0) return;
    for (let i = z.demand; i < packet.total; i++) {
      s.tasks.push({ id:s.tasks.length+1, target:z.id, zoneIndex:record.index,
        slot:s.operation ? null : record.slots[i], status:'waiting', wave:null, owner:null, originalOwner:null,
        bids:0, pickup:null, transfers:0, reportedAt:s.time });
    }
    z.announcedAt ??= s.time;
    z.demand = packet.total;
    z.priority = packet.priority;
    z.distance = distance(s.hive,z);
    z.bearing = (Math.atan2(z.x-s.hive.x,s.hive.y-z.y)*180/Math.PI+360)%360;
    z.waiting += delta;
    z.signal = strength(z);
    event(s,'reported',{ robotId:z.scoutId, target:z.id, amount:delta, total:z.demand,
      priority:z.priority, signal:z.signal, bearing:z.bearing, distance:z.distance,
      wait:s.time-packet.observedAt, hops:packet.path.length-1 });
  }

  function observe(s,z,record) {
    const scout = s.drones[z.scoutId-1];
    if (scout.state === 'failed') return;
    if (scout.state === 'watch' && scout.slot.x === ENTRY) {
      scout.slot = { x:LIMIT, y:z.y };
      scout.state = 'scouting';
    }
    if (distance(scout,z) > s.discovery.radius) return;
    if (scout.slot.x === LIMIT) scout.slot = { x:z.x-30, y:z.y };
    if (record.total > record.seen) {
      const previous = record.seen;
      record.seen = record.total;
      record.observedAt = s.time;
      z.detected = record.seen;
      z.discoveredAt ??= s.time;
      event(s,'detected',{ robotId:scout.id, target:z.id, amount:record.seen-previous,
        total:record.seen, priority:record.priority });
    }
    if (record.packet && s.time + 1e-9 >= record.packet.until) {
      publish(s,z,record,record.packet);
      record.packet = null;
    }
    if (!record.packet && record.seen > z.demand && scout.hops != null) {
      record.packet = { total:record.seen, priority:record.priority,
        observedAt:record.observedAt, path:s.net.routes.get(scout.id),
        until:s.time + network.HOP*scout.hops };
    }
  }

  // Pick a quota one capsule at a time. A strong source fades as its need is
  // met. The round-robin control changes only this ordering, not flight rules.
  function recruit(s, count) {
    const info = s.discovery;
    const selected = [];
    const waiting = s.zones.map(z => s.tasks.filter(t => t.target === z.id && t.status === 'waiting'));
    // A single large backlog should not monopolize every aircraft. Give
    // each reported sector a first slot, ordered by signal if space is tight.
    const covered = s.zones.map(z => z.delivered+z.assigned > 0);
    while (selected.length < count) {
      let index = -1;
      const firstPass = info.policy === 'dance' && waiting.some((jobs,k) => jobs.length && !covered[k]);
      for (let j = 0; j < s.zones.length; j++) {
        const k = info.policy === 'dance' ? j : (info.cursor+j) % s.zones.length;
        if (!waiting[k].length || (firstPass && covered[k])) continue;
        if (index === -1 || s.zones[k].signal > s.zones[index].signal) index = k;
        if (info.policy === 'roundRobin') break;
      }
      if (index === -1) break;
      const z = s.zones[index];
      const task = waiting[index].shift();
      task.signal = z.signal;
      selected.push(task);
      covered[index] = true;
      z.waiting--;
      z.signal = strength(z);
      info.cursor = (index+1) % s.zones.length;
    }
    return selected;
  }

  function launchWave(s,frames,records) {
    const info = s.discovery;
    const available = s.drones.filter(d => standby(d) && d.hops != null);
    if (!available.length) return false;
    if (s.operation) {
      // Balance usage and keep proposals deterministic for equal loads.
      available.sort((a,b) => a.sorties-b.sorties || b.battery-a.battery || a.id-b.id);
    }
    const selected = recruit(s,Math.min(info.waveSize,available.length));
    if (!selected.length) return false;
    // Nearby pads in the same cohort have fewer crossings. Existing peer
    // auctions and the final swept-distance guard still apply within a wave.
    const crew = available.slice(0,selected.length);
    if (s.operation) {
      // Destinations are reusable pads. A new group may visit them only
      // after the previous one has cleared the flight plane.
      const counts = s.zones.map(() => 0);
      for (const t of selected) t.slot = records[t.zoneIndex].slots[counts[t.zoneIndex]++];
    }
    const offers = auction.allocate(crew, selected.map(t => ({ id:t.id, ...t.slot })));
    const allocations = { A:0, B:0, C:0 };
    const origins = s.drones.map(position);
    const goals = origins.slice();
    const wave = info.wave+1;
    const status = s.operation ? 'loading' : 'flight';
    for (const {robotId,taskId,bids} of offers) {
      const d = s.drones[robotId-1], task = s.tasks[taskId-1];
      Object.assign(task, { wave, owner:d.id, originalOwner:d.id, bids, status });
      Object.assign(d, { state:status, slot:task.slot, taskId, target:task.target,
        leg:s.operation ? null : 'deliver', progress:0, vx:0, vy:0 });
      goals[d.id-1] = task.slot;
      allocations[task.target]++;
    }
    if (s.operation) {
      operation.load(s,selected.length);
      return true;
    }
    info.wave = wave;
    frames[0] = { time:s.time, points:origins };
    frames[1] = { time:s.time+22, points:goals };
    event(s,'wave',{ wave, amount:selected.length, allocations });
    return true;
  }

  function replaceScout(s) {
    for (const zone of s.zones) {
      if (s.drones[zone.scoutId-1].state !== 'failed') continue;
      const candidates = s.drones.filter(d => standby(d) && d.hops != null &&
        d.battery-network.travelCost(d,zone) >= s.net.reserve);
      if (!candidates.length) continue;
      const d = candidates.sort((a,b) => distance(a,zone)-distance(b,zone) || a.id-b.id)[0];
      const from = zone.scoutId;
      startScout(d,zone,70);
      event(s,'replacement',{ from, robotId:d.id, target:zone.id });
      return true;
    }
    return false;
  }

  function attach(s, policy, autoSurge, lattice) {
    if (s.drones.length < 4) throw new RangeError('Discovery needs three scouts and at least one carrier');
    if (!['dance','roundRobin'].includes(policy)) throw new RangeError('Unknown recruitment policy');
    if (typeof autoSurge !== 'boolean') throw new TypeError('autoSurge must be a boolean');
    const carriers = s.drones.length-3;
    const hub = s.operation;
    const surge = hub ? Math.floor(hub.target/10) : Math.max(1,Math.floor(carriers/8));
    let planned = autoSurge ? surge : 0;
    const base = hub ? hub.target-planned : Math.max(3, Math.floor(2*carriers/3));
    let total = base;
    let idleSince = null;
    const info = s.discovery = { radius:80, scoutCount:3, wave:0, waveSize:Math.ceil(carriers/2),
      pending:0, reported:0, autoSurge, policy, cursor:0 };
    for (const d of s.drones) {
      Object.assign(d,{ role:'carrier', state:'done', taskId:null, leg:null,
        target:null, slot:null, queue:[] });
    }
    // Records stay local to the environment and cannot enter the task ledger
    // until the scout has been in range and a message has reached a station.
    const records = s.zones.map((z,index) => {
      const d = s.drones[index];
      Object.assign(d,{x:ENTRY,y:z.y});
      startScout(d,z,[65,55,35][index]);
      Object.assign(z,{ delivered:0, demand:0, detected:0, waiting:0, assigned:0, priority:0,
        signal:0, discoveredAt:null, announcedAt:null, distance:null, bearing:null });
      return { index, total:Math.floor(base/3)+(index < base%3 ? 1 : 0), priority:3-index,
        seen:0, observedAt:null, packet:null, slots:lattice(z,MAX_NEEDS,18,3) };
    });
    s.stats.minDistance = Math.min(s.zones[1].y-s.zones[0].y,s.zones[2].y-s.zones[1].y);

    function add(target,amount,reason) {
      const record = records[s.zones.findIndex(z => z.id === target)];
      record.total += amount;
      if (reason === 'automatic') record.priority = 4;
      if (hub && reason === 'manual') hub.target += amount;
      total += amount;
      idleSince = null;
      event(s,'surge',{ target, amount, reason });
    }
    s.canAddNeed = (target,amount=2) => !s.finished && s.zones.some(z => z.id === target) &&
      Number.isInteger(amount) && amount > 0 && total+amount+planned <= (hub ? 1200 : MAX_NEEDS);
    s.addNeed = (target,amount=2) => {
      if (!s.canAddNeed(target,amount)) return false;
      add(target,amount,'manual');
      return true;
    };

    function checkPaths() {
      for (const record of records) {
        const z = s.zones[record.index];
        if (record.packet && (s.net.blackout || !network.intact(s,record.packet.path))) {
          record.packet = null;
        }
        // A failed scout cannot transmit a cached reading. A replacement
        // must fly to the sector and observe it again, including any updates.
        if (s.drones[z.scoutId-1].state === 'failed') record.seen = z.demand;
      }
    }

    function sync() {
      checkPaths();
      refreshTotals(s);
    }

    function stop(reason) {
      s.finished = s.stranded = true;
      s.endReason = reason;
      event(s,'stranded',{reason});
    }

    let latestEvent = -1;
    function update(frames,diameter) {
      if (s.finished) return;
      if (planned && s.time >= SURGE_AT) {
        add('C',planned,'automatic');
        planned = 0;
      }
      checkPaths();
      for (const record of records) observe(s,s.zones[record.index],record);
      // A long mission can have 1,200 tasks. Only rescan the ledger on
      // transitions, including the per-drop records of continuous service.
      if (!hub || latestEvent !== s.events.length) {
        refreshTotals(s);
        latestEvent = s.events.length;
      }
      if (s.time >= (hub ? 120000 : 300)) return stop('timeout');
      const busy = hub ? operation.busy(s) :
        s.drones.some(d => d.state === 'flight' || d.state === 'drop' || d.state === 'scouting');
      if (busy) {
        idleSince = null;
        return;
      }
      const servicing = hub && (hub.docks.length || hub.queue.length);
      if (!planned && total === s.stats.delivered) {
        if (servicing) return;
        s.finished = true;
        return;
      }
      if (hub && operation.recover(s,diameter)) return;
      if (replaceScout(s)) {
        refreshTotals(s);
        return;
      }
      if (s.time < FIRST_WAVE) return;
      if (s.zones.some(z => z.waiting) && launchWave(s,frames,records)) {
        refreshTotals(s);
        return;
      }
      if (!hub) relay.launch(s,diameter);
      if (servicing || s.drones.some(d => d.taskId !== null || d.queue.length) ||
          planned || records.some(r => r.packet)) {
        idleSince = null;
        return;
      }
      idleSince ??= s.time;
      if (s.time < idleSince+GRACE) return;
      if (s.tasks.length < total) return stop('unreported');
      if (!s.drones.some(network.available)) return stop('capacity');
      if (s.net.pending) {
        let offline = false;
        for (const id of s.net.requests.keys()) {
          const task = s.tasks[id-1];
          const fit = s.drones.filter(d => network.available(d) && network.canLaunch(d,task));
          if (fit.some(d => d.hops != null)) return;
          if (fit.length) offline = true;
        }
        return stop(offline ? 'offline' : 'energy');
      }
      stop(s.drones.some(standby) ? 'offline' : 'capacity');
    }
    return { sync, update };
  }

  const api = { attach };
  if (node) module.exports = api;
  else globalThis.HiveDiscovery = api;
})();
