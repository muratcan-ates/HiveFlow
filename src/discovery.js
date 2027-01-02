// Spatial observations and a shared, versioned ledger. Only the sensor reads
// the local need. Dispatch sees the acknowledged totals, never the scenario.
(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const network = node ? require('./network.js') : globalThis.HiveNetwork;
  const relay = node ? require('./relay.js') : globalThis.HiveRelay;
  const auction = node ? require('./auction.js') : globalThis.HiveAuction;
  const operation = node ? require('./operation.js') : globalThis.HiveOperation;
  const dispatch = node ? require('./dispatch.js') : globalThis.HiveDispatch;
  const priority = node ? require('./priority.js') : globalThis.HivePriority;
  const {quote} = node ? require('./traffic.js') : globalThis.HiveTraffic;
  const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);
  const standby = d => d.role === 'carrier' && d.state === 'done' && !d.target && !d.queue.length;
  const position = ({x,y}) => ({x,y});
  const MAX_NEEDS = 100;
  const MAX_SKIPS = 5;
  const FIRST_WAVE = 14;
  const SURGE_AT = 22;
  const GRACE = 5;
  const REVISIT_WAVES = 4;
  const ENTRY = 245;
  const LIMIT = 920;
  const scoutStart = zone => ({x:ENTRY,y:zone.y});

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
    // Measure only the new part of this packet, even when a later observation
    // or a replacement scout merged multiple batches before transmission.
    const oldestWait = s.time-record.firstSeen[z.demand];
    const latestWait = s.time-record.firstSeen[packet.total-1];
    let totalWait = 0;
    for (let i = z.demand; i < packet.total; i++) {
      totalWait += s.time-record.firstSeen[i];
      s.tasks.push({ id:s.tasks.length+1, target:z.id, zoneIndex:record.index,
        // The observer's array index depends on report order. A journal
        // ticket only needs this station's sector and observation count.
        ...(s.mesh ? {ticket:i*s.zones.length+record.index+1} : {}),
        slot:s.operation ? null : record.slots[i], status:'waiting', wave:null, owner:null, originalOwner:null,
        bids:0, pickup:null, transfers:0, observedAt:record.firstSeen[i], reportedAt:s.time });
    }
    z.announcedAt ??= s.time;
    z.demand = packet.total;
    z.priority = packet.priority;
    z.distance = distance(s.hive,z);
    z.bearing = (Math.atan2(z.x-s.hive.x,s.hive.y-z.y)*180/Math.PI+360)%360;
    z.waiting += delta;
    z.signal = strength(z);
    if (s.mesh?.split) s.mesh.report(z,delta);
    event(s,'reported',{ robotId:z.scoutId, target:z.id, amount:delta, total:z.demand,
      priority:z.priority, signal:z.signal, bearing:z.bearing, distance:z.distance,
      wait:totalWait/delta, oldestWait, latestWait, hops:packet.path.length-1 });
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
      // firstSeen is a measurement log only. It cannot restore lost radio
      // packets or let dispatch learn about a need before the report arrives.
      const amount = record.seen-record.firstSeen.length;
      const repeated = record.seen-previous-amount;
      for (let i=0; i<amount; i++) record.firstSeen.push(s.time);
      s.discovery.observed += amount;
      s.discovery.repeated += repeated;
      z.detected = record.seen;
      z.discoveredAt ??= s.time;
      event(s,'detected',{ robotId:scout.id, target:z.id, amount, repeated,
        total:record.seen, priority:record.priority });
    }
    if (record.packet && s.time + 1e-9 >= record.packet.until) {
      publish(s,z,record,record.packet);
      record.packet = null;
    }
    if (!record.packet && record.seen > z.demand && scout.hops != null) {
      record.packet = { total:record.seen, priority:record.priority,
        path:s.net.routes.get(scout.id),
        until:s.time + network.HOP*scout.hops };
    }
  }

  // Smooth weighted round robin, using the live dance signal as a weight.
  // Carry the fractional credit between waves. A missed slot counts only
  // while the zone has reported work, never during a network blackout alone.
  function fairChoice(zones) {
    const live = zones.filter(z => z.waiting > 0);
    if (!live.length) return -1;
    const total = live.reduce((n,z) => n+z.signal,0);
    for (const z of live) z.credit += z.signal/total;
    const oldest = live.reduce((a,b) => b.skips > a.skips ? b : a);
    const best = oldest.skips >= MAX_SKIPS ? oldest :
      live.reduce((a,b) => b.credit > a.credit ? b : a);
    for (const z of live) {
      if (z !== best) z.skips++;
      else {
        z.skips = 0;
        z.credit = z.waiting === 1 ? 0 : z.credit-1;
      }
    }
    return zones.indexOf(best);
  }

  // Only recruitment order varies. Flight, bidding and charging rules stay
  // the same for all three policies.
  function nextZone(s,waiting,covered) {
    const {policy,cursor} = s.discovery;
    if (policy === 'fairDance') return fairChoice(s.zones);
    const firstPass = policy === 'dance' && waiting.some((jobs,k) => jobs.length && !covered[k]);
    let index = -1;
    for (let j=0; j<s.zones.length; j++) {
      const k = policy === 'dance' ? j : (cursor+j) % s.zones.length;
      if (!waiting[k].length || (firstPass && covered[k])) continue;
      if (policy === 'roundRobin') return k;
      if (index === -1 || s.zones[k].signal > s.zones[index].signal) index = k;
    }
    return index;
  }

  function recruit(s, count, guard) {
    const info = s.discovery;
    const selected = [];
    // These slots have already been charged to the region's allocation.
    // Restore an interrupted load before granting new slots, in ledger order.
    if (s.hubs) {
      for (const t of s.tasks) {
        if (t.status !== 'waiting' || !t.displacedFrom) continue;
        const z = s.zones[t.zoneIndex];
        selected.push(t);
        z.waiting--;
        z.signal = strength(z);
        if (selected.length === count) return selected;
      }
    }
    const waiting = s.zones.map(z => s.tasks.filter(t =>
      t.target === z.id && t.status === 'waiting' && !t.displacedFrom));
    // The original dance rule covers every sector once when capacity permits.
    const covered = s.zones.map(z => z.delivered+z.assigned > 0 || selected.some(t => t.target === z.id));
    while (selected.length < count) {
      const preferred = guard ? priority.choose(s.zones,guard) : -1;
      const index = preferred<0 ? nextZone(s,waiting,covered) : preferred;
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
    const guard = s.emergency ? {protected:0} : null;
    const available = s.drones.filter(d => standby(d) && d.hops != null);
    if (!available.length) return false;
    if (s.operation) {
      // Balance usage and keep proposals deterministic for equal loads.
      available.sort((a,b) => a.sorties-b.sorties || b.battery-a.battery || a.id-b.id);
    }
    const adaptive = s.operation?.dispatch;
    const capacity = Math.min(info.waveSize,available.length);
    let crew, selected;
    if (s.mesh?.split) {
      const batch = s.mesh.select(available,(view,tasks,count) => {
        for (const z of view.zones) z.signal = strength(z);
        return recruit({...view,tasks,hubs:s.hubs},count,guard);
      });
      if (!batch) return false;
      ({crew,selected} = batch);
    } else {
      const limit = adaptive ? dispatch.size(s,available.length) : capacity;
      selected = recruit(s,limit,guard);
      if (!selected.length) return false;
      crew = available.slice(0,selected.length);
    }
    if (s.operation) {
      // Destinations are reusable pads. A new group may visit them only
      // after the previous one has cleared the flight plane.
      const counts = s.zones.map(() => 0);
      for (const t of selected) t.slot = records[t.zoneIndex].slots[counts[t.zoneIndex]++];
    }
    const slots = selected.map(t => ({ id:t.id, ...t.slot }));
    let offers = auction.allocate(crew,slots);
    if (adaptive) {
      const pending = s.mesh.split ? selected.length : selected.length+s.zones.reduce((n,z)=>n+z.waiting,0);
      dispatch.record(s,selected.length,Math.min(capacity,pending));
      offers = dispatch.choose(s,available,selected,slots,offers);
    }
    const allocations = { A:0, B:0, C:0 };
    const origins = s.drones.map(position);
    const goals = origins.slice();
    const wave = info.wave+1;
    const status = s.operation ? 'loading' : 'flight';
    for (const {robotId,taskId,bids} of offers) {
      const d = s.drones[robotId-1], task = s.tasks[taskId-1];
      if (s.hubs) operation.assignHub(s,d,task);
      Object.assign(task, { wave, owner:d.id, originalOwner:d.id, bids, status });
      if (s.mesh?.split) s.mesh.write(d.hubId,task);
      Object.assign(d, { state:status, slot:task.slot, taskId, target:task.target,
        leg:s.operation ? null : 'deliver', progress:0, vx:0, vy:0 });
      goals[d.id-1] = task.slot;
      allocations[task.target]++;
    }
    if (s.operation) {
      if (guard) priority.commit(s,selected,guard);
      operation.load(s,selected.length);
      return true;
    }
    info.wave = wave;
    frames[0] = { time:s.time, points:origins };
    frames[1] = { time:s.time+22, points:goals };
    event(s,'wave',{ wave, amount:selected.length, allocations });
    return true;
  }

  // Destination pads remain reserved until the aircraft returns home, or a
  // failed delivery's pod is recovered. A split clipboard cannot allocate
  // a pad twice: this is a physical safety reservation shared by the model,
  // independent of the task journal's local authority.
  function openPads(s,records) {
    const key=p=>p.x+','+p.y;
    const occupied = new Set();
    for (const t of s.tasks) {
      if (t.slot && t.status!=='waiting' && t.status!=='delivered') occupied.add(key(t.slot));
    }
    for (const d of s.drones) {
      if (d.role==='carrier' && d.state!=='failed' && d.state!=='parked' && d.target && d.slot) {
        occupied.add(key(d.slot));
      }
    }
    // Watching scouts are grounded after their scan. Keep a pad clear
    // around each one; relief flights run on the drained shared plane.
    const scouts=s.drones.filter(d=>d.role==='scout' && d.state==='watch');
    return records.map(record=>record.slots.filter(p=>!occupied.has(key(p)) &&
      scouts.every(d=>distance(d,p)>=14)));
  }

  // Clip recruitment to the number of physically free delivery pads. Keep
  // each region's real reported waiting count and dance credits separate
  // from this temporary capacity bound, even on an isolated replica.
  function recruitLimited(s,tasks,count,guard,pads) {
    const real = s.zones.map(z=>z.waiting);
    const eligible = s.zones.flatMap((z,i)=>{
      const available = tasks.filter(t=>t.zoneIndex===i && t.status==='waiting');
      available.sort((a,b)=>Number(!!b.displacedFrom)-Number(!!a.displacedFrom) || a.id-b.id);
      const clipped = available.slice(0,pads[i].length);
      z.waiting = clipped.length;
      z.signal = strength(z);
      return clipped;
    }).sort((a,b)=>a.id-b.id);
    const selected = recruit({...s,tasks:eligible},Math.min(count,eligible.length),guard);
    const used = s.zones.map(()=>0);
    for (const t of selected) used[t.zoneIndex]++;
    for (let i=0;i<s.zones.length;i++) {
      s.zones[i].waiting = real[i]-used[i];
      s.zones[i].signal = strength(s.zones[i]);
    }
    return selected;
  }

  // Proposals consume only acknowledged, pad-clipped work. The common
  // traffic controller can lend spare seats but the mesh replica never
  // imports another hive's backlog during a partition.
  function adjustableLimit(s,teams,hubId,base,remaining,pads) {
    const team=teams.get(hubId);
    // Initial reports, radio neighbors and launch paths are still settling.
    // Keep the first round on the known nominal allocation. Like shared
    // wave sizing, adaptation begins only after an initial cohort history.
    if (s.mesh.split || s.discovery.wave<s.hubs.filter(h=>h.online).length) {
      return Math.min(team.length,base,remaining);
    }
    const jobs=s.zones.map((z,i)=>Math.min(z.waiting,pads[i].length));
    const backlog=jobs.reduce((n,x)=>n+x,0);
    if (!backlog) return 0;
    // A free hive's bid is its useful ready supply, tempered by estimated
    // round-trip length and battery. Cap the supply factor so a populous
    // station cannot permanently starve a small one. Estimates influence
    // admission only; the physical route and energy guards still decide.
    const readyByHive=s.hubs.map(h=>s.drones.filter(d=>d.hubId===h.id && standby(d) &&
      !d.cohort && d.hops!=null && !s.net.reservations.has(d.id)));
    const freshByHive=readyByHive.map(crew=>crew.filter(d=>!d.sorties).length);
    const nominations=[];
    for (const [id,crew] of teams) {
      if (!crew.length || !operation.hiveFree(s,id)) continue;
      const hive=s.hubs[id-1];
      const length=s.zones.reduce((n,z,i)=>n+jobs[i]*distance(hive,z),0)/backlog;
      const battery=crew.slice(0,base).reduce((n,d)=>n+d.battery,0)/Math.min(base,crew.length);
      const fresh=freshByHive[id-1];
      const supply=Math.min(base*1.5,fresh+0.5*(crew.length-fresh));
      const weight=supply*(.75+.25*battery/100)/(1+length/300);
      const otherFresh=freshByHive.some((n,i)=>i!==id-1 && n>=base);
      // Reuse ordinarily stays within the nominal share while a different
      // hive has at least one fresh quota available.
      const ceiling=otherFresh ? Math.max(base,fresh) : base*2;
      nominations.push({id,weight,max:Math.min(crew.length,ceiling),nominal:Math.min(base,crew.length)});
    }
    // A returning group releases seats one-by-one. Do not take a near-ready
    // neighbor's newly freed nominal seats just before it can launch again.
    // Active stations without sufficient ready carriers really do lend them.
    const reserve=[...s.operation.parallel.cohorts.values()].reduce((n,c)=>n+(c.phase==='returning' ?
      Math.max(0,Math.min(base,readyByHive[c.hubId-1].length)-c.members.length) : 0),0);
    let capacity=Math.min(Math.max(0,remaining-reserve),backlog);
    const bid=nominations.find(n=>n.id===hubId);
    if (!bid) return 0;
    if (nominations.length===1) return Math.min(team.length,capacity,bid.max);
    // Fully-ready neighbors keep their nominal seats where possible.
    // Weight allocation of genuinely scarce or excess capacity, prioritizing
    // fresh batteries, proximity and available crew rather than raw fleet size.
    const shares=nominations.map(n=>({...n,max:Math.min(n.max,Math.ceil(base*1.5)),amount:0}));
    const budget=capacity;
    const totalWeight=shares.reduce((n,x)=>n+x.weight,0);
    for (const n of shares) if (capacity>0) { n.amount++; capacity--; }
    while (capacity>0) {
      const below=shares.some(n=>n.amount<n.nominal);
      let best;
      for (const n of shares) {
        if (n.amount>=n.max || below && n.amount>=n.nominal) continue;
        const deficit=budget*n.weight/totalWeight-n.amount;
        if (!best || deficit>best.deficit) best={n,deficit};
      }
      if (!best) break;
      best.n.amount++;
      capacity--;
    }
    return shares.find(n=>n.id===hubId).amount;
  }

  // Dry-run one common launch tick. The two proposals use the same
  // acknowledged ledger, open landing pads and ordinary peer auction.
  // Copy every mutable recruitment field: no seat, ticket or energy credit
  // can be committed by this forecast.
  function quotaForecast(s,teams,pads,shares,known) {
    const view={...s,zones:s.zones.map(z=>({...z})),tasks:s.tasks.map(t=>({...t})),
      discovery:{...s.discovery}};
    const free=pads.map(p=>p.slice()), arrivals=new Map(), rate=s.operation.rate;
    const chargeTime=x=>Math.max(0,Math.ceil(x*30/rate-1e-9))/30;
    let delivery=0,energy=0,fresh=0,sorties=0;
    const tickets=[];
    for (const [id,amount] of shares) {
      if (!amount) continue;
      const team=teams.get(id), h=s.hubs[id-1];
      const selected=recruitLimited(view,view.tasks,amount,s.emergency ? {protected:0} : null,free);
      if (selected.length!==amount || team.length<amount) return null;
      const byTask=new Map();
      for (const t of selected) {
        t.status='loading';
        t.slot=free[t.zoneIndex].shift();
        byTask.set(t.id,t);
        tickets.push(t.id+':'+t.slot.x+','+t.slot.y);
      }
      const offers=auction.allocate(team.slice(0,amount),selected.map(t=>({id:t.id,...t.slot})));
      const entries=[],prep=[];
      let start=2, lastDelivery=0;
      for (const o of offers) {
        const d=s.drones[o.robotId-1],t=byTask.get(o.taskId);
        const req=s.energy.required(d,t.slot),work=chargeTime(req-d.battery);
        if (!Number.isFinite(req)) return null;
        if (work>0) prep.push({id:d.id,arrival:0,work});
        entries.push({d,t,departure:Math.max(d.battery,req)});
        fresh+=Number(!d.sorties); sorties+=d.sorties;
      }
      const projected=s.energy.project(h,undefined,h.queue,prep);
      for (const item of prep) start=Math.max(start,projected.done.get(item.id)+2);
      const depart=Math.ceil((s.time+start)*30-1e-9);
      for (const e of entries) {
        const out=quote(s,e.d,e.t.slot,depart);
        if (!Number.isFinite(out.cost)) return null;
        const finish=out.arrival+Math.ceil((2+(e.d.id%5)*.25)*30);
        e.cost=out.cost+1;
        lastDelivery=Math.max(lastDelivery,finish);
      }
      delivery=Math.max(delivery,lastDelivery/30-s.time);
      const proposals=[];
      for (const e of entries) {
        const back=quote(s,e.t.slot,e.d.home,lastDelivery);
        if (!Number.isFinite(back.cost) || e.departure-e.cost-back.cost<s.net.reserve-1e-9) return null;
        const cost=e.cost+back.cost;
        energy+=cost;
        proposals.push({id:e.d.id,arrival:back.arrival/30-s.time,
          work:chargeTime(s.energy.goal(e.d.home)-e.departure+cost)});
      }
      arrivals.set(id,{prep,proposals});
    }
    let ready=0,readySum=0;
    const horizons=new Map();
    for (const h of s.hubs) {
      const {prep,proposals}=arrivals.get(h.id) || {prep:[],proposals:[]};
      const forecast=s.energy.project(h,undefined,h.queue,[...known.get(h.id),...prep,...proposals]);
      const latest=Math.max(0,...forecast.free,...forecast.done.values());
      ready=Math.max(ready,latest);
      for (const item of proposals) readySum+=forecast.done.get(item.id);
      horizons.set(h.id,latest);
    }
    return {ready,readySum,delivery,energy,fresh,sorties,horizons,tickets:tickets.sort().join('|')};
  }

  // Follow the original sequential admission rule on a shadow ledger:
  // earlier cohorts consume their actual seats and landing slots before
  // the next station's quota is recalculated. This prevents comparing
  // against simultaneous nominal shares that the original tick never uses.
  function baselineShares(s,teams,base,pads) {
    const shadow={...s,drones:s.drones.map(d=>({...d})),zones:s.zones.map(z=>({...z})),
      tasks:s.tasks.map(t=>({...t})), discovery:{...s.discovery},events:[],
      ...(s.priority ? {priority:{waves:s.priority.waves,protected:s.priority.protected}} : {}),
      operation:{...s.operation,parallel:{...s.operation.parallel,
        cohorts:new Map(s.operation.parallel.cohorts)}}};
    const free=pads.map(p=>p.slice()), shares=new Map();
    for (const [id,team] of teams) {
      const room=operation.capacity(shadow);
      if (!room || !team.length || !operation.hiveFree(shadow,id)) { shares.set(id,0); continue; }
      const limit=adjustableLimit(shadow,teams,id,base,room,free);
      if (!limit) { shares.set(id,0); continue; }
      const guard=s.emergency ? {protected:0} : null;
      const selected=recruitLimited(shadow,shadow.tasks,limit,guard,free);
      shares.set(id,selected.length);
      if (!selected.length) continue;
      const wave=shadow.discovery.wave+1;
      // Crew refinement does not change the site. The caller rejects
      // ambiguity where different fresh/reused members could move this
      // site's remaining idle pool across the nominal freshness threshold.
      const members=team.slice(0,selected.length).map((d,i)=>{
        const t=selected[i];t.status='loading';t.slot=free[t.zoneIndex].shift();
        Object.assign(shadow.drones[d.id-1],{cohort:wave,state:'loading',target:t.target,slot:t.slot,taskId:t.id});
        return d.id;
      });
      if (guard) priority.commit(shadow,selected,guard);
      shadow.discovery.wave=wave;
      shadow.discovery.turn=(id%s.hubs.length);
      shadow.operation.parallel.cohorts.set(wave,{id:wave,hubId:id,members,phase:'loading'});
    }
    return shares;
  }

  // Borrow only between stations that are BOTH free on this radio tick.
  // A neighbor already returning keeps its v2.0 reservation. Prioritised
  // medical work, network isolation and specialist recovery use the old
  // planner. Compare identical ticket/slot sets and total admitted seats.
  function adaptiveQuota(s,teams,base,remaining,records) {
    const metrics=s.discovery.fleet;
    if (!metrics || !s.adaptiveFleet || !s.energy?.outboundForecast || s.mesh.split || s.net.blackout ||
        s.discovery.wave<s.hubs.length || !s.hubs.every(h=>h.online) ||
        s.emergency && s.zones.some(z=>z.id==='A' && z.waiting>0) ||
        s.net.requests.size || s.drones.some(d=>d.queue.length) ||
        s.tasks.some(t=>t.status==='waiting' && t.displacedFrom)) return null;
    const eligible=[...teams].filter(([id,team])=>team.length && operation.hiveFree(s,id));
    if (eligible.length<2 || s.zones.reduce((n,z)=>n+z.waiting,0)<2) return null;
    const pads=openPads(s,records), baseline=baselineShares(s,teams,base,pads);
    const live=eligible.filter(([id])=>baseline.get(id)>0);
    // If mixed fresh/reused candidates straddle the nominal threshold
    // after a launch, alternate crew refinements could change the next
    // original quota. Do not presume the same sequential baseline.
    if (live.some(([id,crew])=>{
      const fresh=crew.filter(d=>!d.sorties).length;
      return fresh>=base && fresh<crew.length && fresh-baseline.get(id)<base;
    })) return null;
    const total=[...baseline.values()].reduce((n,x)=>n+x,0);
    if (live.length<2 || total>remaining || total>s.zones.reduce((n,z,i)=>n+Math.min(z.waiting,pads[i].length),0) ||
        !live.some(([id])=>baseline.get(id)>Math.max(1,Math.ceil(base*.75))) ||
        !live.some(([id,crew])=>baseline.get(id)<Math.min(crew.length,Math.ceil(base*1.5)))) return null;
    const known=new Map(s.hubs.map(h=>[h.id,s.energy.outboundForecast(h)]));
    const before=quotaForecast(s,teams,pads,baseline,known);
    if (!before) return null;
    const ranked=live.slice().sort(([a],[b])=>before.horizons.get(b)-before.horizons.get(a)||a-b);
    const [from]=ranked[0], [to,crew]=ranked[ranked.length-1];
    const oldFrom=baseline.get(from),oldTo=baseline.get(to);
    const transferable=Math.min(Math.ceil(base/8),oldFrom-Math.max(1,Math.ceil(base*.75)),
      Math.min(crew.length,Math.ceil(base*1.5),remaining)-oldTo);
    if (transferable<1 || before.horizons.get(from)-before.horizons.get(to)<1) return null;
    metrics.evaluated++;
    const alternative=new Map(baseline);
    alternative.set(from,oldFrom-transferable); alternative.set(to,oldTo+transferable);
    const after=quotaForecast(s,teams,pads,alternative,known);
    if (!after || after.tickets!==before.tickets || after.fresh<before.fresh || after.sorties>before.sorties ||
        after.energy>before.energy+1e-8 || after.delivery>before.delivery+1e-8 ||
        after.readySum>before.readySum+1e-8 || after.ready>=before.ready-1/30-1e-8) return null;
    return {shares:alternative,from,to,base:oldTo,limit:oldTo+transferable,
      forecastSaved:before.ready-after.ready,beforeReady:before.ready,afterReady:after.ready};
  }

  function capacityRecord(s,hubId,base,limit,amount,ready,remaining,backlog,wave) {
    const m=s.discovery.dynamicCapacity;
    if (!m) return;
    const borrowed=Math.max(0,amount-base);
    m.decisions++;
    m.borrowed+=borrowed;
    m.byHive[hubId-1]+=amount;
    m.peakByHive[hubId-1]=Math.max(m.peakByHive[hubId-1],amount);
    m.last={hubId,base,limit,amount,ready,backlog,remaining,borrowed};
    if (borrowed) event(s,'capacityShare',{...m.last,wave});
  }

  // Independent launch transactions are evaluated on the same radio tick
  // whether the caller advances one frame or a long headless batch. Refresh
  // reachability before assigning any new job while other aircraft fly.
  function launchParallel(s,records) {
    if (Math.round(s.time*30)%6 || s.net.blackout || !operation.capacity(s)) return false;
    const info = s.discovery;
    const freeHives=new Set(s.hubs.filter(h=>operation.hiveFree(s,h.id)).map(h=>h.id));
    const idle = d=>standby(d) && !d.cohort && freeHives.has(d.hubId);
    const candidates = s.drones.filter(idle);
    if (!candidates.length) return false;
    network.refresh(s);
    const available = candidates.filter(d=>d.hops!=null && !s.net.reservations.has(d.id))
      .sort((a,b)=>a.sorties-b.sorties || b.battery-a.battery || a.id-b.id);
    if (!available.length) return false;

    const start = info.turn || 0;
    const localCap = Math.ceil(info.waveSize/Math.max(1,s.hubs.filter(h=>h.online).length));
    const teams=new Map(Array.from({length:s.hubs.length},(_,i)=>{
      const id=(start+i)%s.hubs.length+1;
      return [id,available.filter(d=>d.hubId===id)];
    }));
    const predictive=s.adaptiveFleet && !s.mesh.split ?
      adaptiveQuota(s,teams,localCap,operation.capacity(s),records) : null;
    let launched = false;
    for (let i=0;i<s.hubs.length;i++) {
      const index=(start+i)%s.hubs.length, hubId=index+1;
      const remaining=operation.capacity(s);
      if (!remaining) break;
      if (!operation.hiveFree(s,hubId)) continue;
      const team = teams.get(hubId);
      if (!team.length) continue;
      const pads = openPads(s,records);
      const limit = predictive ? Math.min(predictive.shares.get(hubId) || 0,team.length,remaining) :
        s.dynamicCapacity ? adjustableLimit(s,teams,hubId,localCap,remaining,pads) : Math.min(team.length,localCap,remaining);
      if (!limit) continue;
      // Telemetry must not expose another replica's unacknowledged queue.
      const backlog=s.dynamicCapacity ? (s.mesh.split ? s.mesh.rows(hubId).filter(r=>
        r.status==='waiting'&&r.authority===hubId).length : s.zones.reduce((n,z)=>n+z.waiting,0)) : 0;
      const guard = s.emergency ? {protected:0} : null;
      let selected;
      if (s.mesh.split) {
        const batch = s.mesh.select(team,(view,tasks,count)=>
          recruitLimited({...view,hubs:s.hubs},tasks,count,guard,pads),limit);
        if (!batch) continue;
        selected=batch.selected;
      } else selected=recruitLimited(s,s.tasks,limit,guard,pads);
      if (!selected.length) continue;
      const counts=s.zones.map(()=>0);
      for (const t of selected) t.slot=pads[t.zoneIndex][counts[t.zoneIndex]++];
      const slots=selected.map(t=>({id:t.id,...t.slot}));
      let offers=auction.allocate(team.slice(0,selected.length),slots);
      if (s.operation.dispatch) {
        dispatch.record(s,selected.length,limit);
        offers=dispatch.choose(s,team,selected,slots,offers);
      }
      const wave = info.wave+1;
      for (const {robotId,taskId,bids} of offers) {
        const d=s.drones[robotId-1], task=s.tasks[taskId-1];
        operation.assignHub(s,d,task);
        Object.assign(task,{wave,owner:d.id,originalOwner:d.id,bids,status:'loading'});
        if (s.mesh.split) s.mesh.write(hubId,task);
        Object.assign(d,{cohort:wave,state:'loading',taskId,slot:task.slot,target:task.target,
          leg:null,progress:0,vx:0,vy:0});
      }
      if (guard) priority.commit(s,selected,guard);
      info.wave=wave;
      info.turn=(index+1)%s.hubs.length;
      operation.load(s,selected.length,{id:wave,hubId,members:offers.map(o=>o.robotId)});
      capacityRecord(s,hubId,localCap,limit,selected.length,team.length,remaining,backlog,wave);
      if (predictive && hubId===predictive.to) {
        const m=s.discovery.fleet;
        if (selected.length===predictive.limit) {
          const {from,base,limit,forecastSaved,beforeReady,afterReady}=predictive;
          m.accepted++; m.byHive[hubId-1]++; m.forecastSaved+=forecastSaved;
          m.last={hubId,wave,base,limit,amount:selected.length,borrowFrom:from,forecastSaved,beforeReady,afterReady};
          event(s,'fleetCapacity',m.last);
        }
      }
      launched=true;
    }
    return launched;
  }

  // A relief scout may take a permanent post only while another connected
  // carrier can serve the hive. A robot at a charger can still carry later.
  // Let a committed carrier clear the flight plane even if its radio cuts out.
  function hasCarrier(s,except) {
    return s.drones.some(d => d !== except && d.state !== 'failed' &&
      (d.temporaryScout || (d.role === 'carrier' && (d.hops != null || d.target))));
  }

  function reliefDue(s,record) {
    const zone=s.zones[record.index];
    if (s.drones[zone.scoutId-1].state!=='failed') return false;
    const last=record.lastSweep, wave=s.discovery.wave;
    return last===undefined || (wave!==last &&
      (wave>=last+REVISIT_WAVES || !s.zones.some(z=>z.waiting)));
  }

  function replaceScout(s,records) {
    const info = s.discovery;
    for (const record of records) {
      const zone = s.zones[record.index];
      if (s.drones[zone.scoutId-1].state !== 'failed') continue;
      // Schedule patrols from public dispatch history only. Check once more
      // when the known backlog drains, but never spin on an offline report.
      if (record.lastSweep !== undefined && (info.wave === record.lastSweep ||
          (info.wave < record.lastSweep + REVISIT_WAVES && s.zones.some(z => z.waiting)))) continue;
      if (s.energy && s.drones.some(d=>d.scoutTopup &&
          (d.state==='charging' || d.state==='waiting') &&
          (!s.mesh.split || d.hubId===record.index+1))) return true;
      const entry = scoutStart(zone);
      const candidates = s.drones.filter(d => {
        if (!standby(d) || d.hops == null || s.net.reservations.has(d.id)) return false;
        if (s.mesh?.split && d.hubId !== record.index+1) return false;
        // Budget the search strip and the trip home before leaving the pad.
        const cost = s.operation ? network.travelCost(d,entry) + network.travelCost(entry,zone) +
          network.travelCost(zone,d.home) : network.travelCost(d,zone);
        return (s.energy ? 100 : d.battery) - cost >= s.net.reserve;
      });
      if (!candidates.length) continue;
      const ready = d => s.energy && d.battery>=100-1e-9 ? 1 : 0;
      const d = candidates.sort((a,b) => ready(b)-ready(a) || distance(a,zone)-distance(b,zone) || a.id-b.id)[0];
      if (s.energy && !operation.prepareScout(s,d)) return true;
      const from = zone.scoutId;
      if (s.operation) {
        record.relief = { from };
        d.temporaryScout = !hasCarrier(s,d);
        if (d.temporaryScout) info.temporaryScans++;
      }
      startScout(d,zone,70);
      if (s.mesh?.split) network.refresh(s);
      event(s,'replacement',{ from, robotId:d.id, target:zone.id, temporary:!!d.temporaryScout });
      return true;
    }
    return false;
  }

  function recallScout(s,record) {
    const zone = s.zones[record.index];
    const d = s.drones[zone.scoutId-1];
    const relief = record.relief;
    if (d.state !== 'watch') return;
    if (!d.temporaryScout) {
      // The original spare can disappear while its teammate is on watch.
      if (s.net.blackout || hasCarrier(s) || d.hops == null) return;
      d.temporaryScout = true;
      s.discovery.temporaryScans++;
    }
    relief.until ??= s.time + GRACE;
    const reported = record.seen === zone.demand && !record.packet;
    if (!reported && s.time < relief.until) return true;
    // Restore the uncovered sector. Its next visit must make a fresh
    // observation. Preserve acknowledged quantities and the real position.
    record.packet = record.relief = null;
    record.seen = zone.demand;
    record.lastSweep = s.discovery.wave;
    zone.scoutId = relief.from;
    d.temporaryScout = false;
    d.role = 'carrier';
    // A done carrier with a target enters the normal return/charge pipeline.
    d.state = 'done';
    if (s.mesh?.split) network.refresh(s);
    s.discovery.resumed++;
    event(s,'resumed',{ robotId:d.id, target:zone.id, from:relief.from,
      reason:reported ? 'reported' : 'timeout' });
  }

  function attach(s, policy, autoSurge, lattice) {
    if (s.drones.length < 4) throw new RangeError('Discovery needs three scouts and at least one carrier');
    if (!['dance','roundRobin'].includes(policy) && !(s.operation && policy === 'fairDance')) {
      throw new RangeError('Unknown recruitment policy');
    }
    if (typeof autoSurge !== 'boolean') throw new TypeError('autoSurge must be a boolean');
    const carriers = s.drones.length-3;
    const hub = s.operation;
    const surge = hub ? Math.floor(hub.target/10) : Math.max(1,Math.floor(carriers/8));
    let planned = autoSurge ? surge : 0;
    let drillExtra = s.drill === 'scout' ? 2 : 0;
    const base = hub ? hub.target-planned : Math.max(3, Math.floor(2*carriers/3));
    let total = base;
    let idleSince = null;
    // The assignment auction and each sector's reusable landing area have
    // finite capacity even when hundreds of grounded robots are available.
    const info = s.discovery = { radius:80, scoutCount:3, wave:0, waveSize:Math.min(96,Math.ceil(carriers/2)),
      observed:0, repeated:0,
      pending:0, reported:0, autoSurge, policy, cursor:0, temporaryScans:0, resumed:0 };
    if (s.dynamicCapacity) info.dynamicCapacity={decisions:0,borrowed:0,last:null,peakByHive:[0,0,0],byHive:[0,0,0]};
    if (s.adaptiveFleet) info.fleet={evaluated:0,accepted:0,forecastSaved:0,byHive:[0,0,0],last:null};
    for (const d of s.drones) {
      Object.assign(d,{ role:'carrier', state:'done', taskId:null, leg:null,
        target:null, slot:null, queue:[] });
    }
    // Records stay local to the environment and cannot enter the task ledger
    // until the scout has been in range and a message has reached a station.
    const records = s.zones.map((z,index) => {
      const d = s.drones[index];
      Object.assign(d,scoutStart(z));
      startScout(d,z,[65,55,35][index]);
      Object.assign(z,{ delivered:0, demand:0, detected:0, waiting:0, assigned:0, priority:0,
        signal:0, credit:0, skips:0, discoveredAt:null, announcedAt:null, distance:null, bearing:null });
      return { index, total:Math.floor(base/3)+(index < base%3 ? 1 : 0), priority:3-index,
        seen:0, firstSeen:[], packet:null, slots:lattice(z,MAX_NEEDS,18,3) };
    });
    if (s.emergency) priority.attach(s);
    s.stats.minDistance = Math.min(s.zones[1].y-s.zones[0].y,s.zones[2].y-s.zones[1].y);

    function add(target,amount,reason) {
      const record = records[s.zones.findIndex(z => z.id === target)];
      if (s.mesh) s.mesh.awaiting = false;
      record.total += amount;
      if (reason === 'automatic') record.priority = 4;
      if (hub && reason !== 'automatic') hub.target += amount;
      total += amount;
      idleSince = null;
      event(s,'surge',{ target, amount, reason });
    }
    s.canAddNeed = (target,amount=2) => !s.finished && s.zones.some(z => z.id === target) &&
      Number.isInteger(amount) && amount > 0 && total+amount+planned+drillExtra <= (hub ? 1200 : MAX_NEEDS);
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
        const scout = s.drones[z.scoutId-1];
        if (scout.state === 'failed') {
          record.seen = z.demand;
          if (record.relief) {
            record.relief = null;
            scout.temporaryScout = false;
          }
        }
      }
    }

    function sync(topologyChanged=false) {
      if (s.mesh) s.mesh.awaiting = false;
      if (topologyChanged) {
        idleSince = null;
        for (const record of records) record.packet = null;
      }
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
      if (drillExtra && s.time >= 18) {
        add('A',drillExtra,'drill');
        drillExtra = 0;
      }
      if (planned && s.time >= SURGE_AT) {
        add('C',planned,'automatic');
        planned = 0;
      }
      checkPaths();
      let awaitingReport = false;
      for (const record of records) {
        observe(s,s.zones[record.index],record);
        if (record.relief && recallScout(s,record)) awaitingReport = true;
      }
      // A long mission can have 1,200 tasks. Only rescan the ledger on
      // transitions, including the per-drop records of continuous service.
      if (!hub || latestEvent !== s.events.length) {
        refreshTotals(s);
        latestEvent = s.events.length;
      }
      if (s.time >= (hub ? 120000 : 300)) return stop('timeout');
      const busy = hub ? (s.parallel ? operation.busy(s) || awaitingReport :
        awaitingReport || operation.busy(s)) :
        s.drones.some(d => d.state === 'flight' || d.state === 'drop' || d.state === 'scouting');
      if (busy) {
        idleSince = null;
        // Ordinary cohorts can overlap. Recovery and replacement scouts
        // retain an exclusive flight plane, so let already committed
        // batches finish before starting either specialist.
        if (s.parallel && !awaitingReport && s.time>=FIRST_WAVE &&
            !s.net.pending && !s.net.reservations.size &&
            !s.drones.some(d=>d.queue.length) &&
            !records.some(r=>reliefDue(s,r)) &&
            s.zones.some(z=>z.waiting) && launchParallel(s,records)) {
          refreshTotals(s);
        }
        return;
      }
      const servicing = hub && (hub.docks.length || hub.queue.length);
      if (!planned && total === s.stats.delivered) {
        if (servicing) return;
        if (s.mesh?.split) return s.mesh.wait();
        s.finished = true;
        return;
      }
      if (hub && operation.recover(s,diameter)) return;
      // This flight plane is exclusive. A new departure would delay even
      // a reserved responder until the whole group returned. Hold the plane
      // only while an actual, reachable, energy-feasible bid is in flight.
      if (hub && (s.net.reservations.size || (s.energy && s.net.pending && operation.prepareRescue(s)))) {
        idleSince = null;
        return;
      }
      if (replaceScout(s,records)) {
        refreshTotals(s);
        return;
      }
      if (s.time < FIRST_WAVE) return;
      if (s.zones.some(z => z.waiting) && (s.parallel ? launchParallel(s,records) :
        launchWave(s,frames,records))) {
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
      if (s.mesh?.split) return s.mesh.wait();
      if (s.tasks.length < total) return stop('unreported');
      if (!s.drones.some(network.available)) {
        return stop(s.hubs?.some(h => h.parked.length) ? 'hubOffline' : 'capacity');
      }
      if (s.net.pending) {
        let offline = false;
        for (const id of s.net.requests.keys()) {
          const task = s.tasks[id-1];
          const fit = s.drones.filter(d => network.available(d) && network.canLaunch(d,task,s));
          if (fit.some(d => d.hops != null)) return;
          if (fit.length) offline = true;
        }
        return stop(offline ? 'offline' : 'energy');
      }
      stop(s.drones.some(standby) ? 'offline' : 'capacity');
    }
    return { sync, update };
  }

  const api = { attach, scoutStart, adaptiveQuota };
  if (node) module.exports = api;
  else globalThis.HiveDiscovery = api;
})();
