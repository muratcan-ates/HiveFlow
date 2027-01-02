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

  // The optional workload plan checks a nearer free pad for each carrier,
  // instead of using the same cohort-centre pad order at all three hives.
  // Prefer an earlier charging appointment and a site with few ready
  // carriers. The energy guard and physical pad ledger remain mandatory.
  function workloadOption(s,d,site,target) {
    const candidates=site.pads.map((p,i)=>({i,distance:distance(d,p)}))
      .sort((a,b)=>a.distance-b.distance || a.i-b.i);
    const chosen=candidates.find(({i})=>reachable(s,d,site.pads[i]));
    if (!chosen) return null;
    const {i:index}=chosen,pad=site.pads[index];
    const flight=quote(s,d,pad);
    if (!Number.isFinite(flight.cost)) return null;
    const next=Math.min(...site.free);
    const goal=s.energy.goal(pad);
    const ready=Math.max(flight.seconds,next)+Math.max(0,goal-d.battery+flight.cost)/s.operation.rate;
    const shortage=Math.max(0,1-site.readyCount/Math.max(1,target));
    const score=ready+0.30*flight.cost-2*shortage;
    return {site,index,ready,score,port:site.free.indexOf(next)};
  }

  // At the end of a mission, choose a physically reachable pad with a
  // short route and an early predicted charger. Check a small number of
  // nearby pads against the actual route/energy quote rather than assuming
  // Euclidean distance is travel time. The complete plan is compared later.
  const chargeDuration=(points,rate)=>Math.max(0,Math.ceil(points*30/rate-1e-9))/30;
  function predictiveOption(s,d,site) {
    const nearby=site.pads.map((pad,i)=>({i,distance:distance(d,pad)}))
      .sort((a,b)=>a.distance-b.distance || a.i-b.i);
    const port=site.free.indexOf(Math.min(...site.free));
    let best,count=0;
    for (const {i:index} of nearby) {
      const pad=site.pads[index];
      if (!reachable(s,d,pad)) continue;
      const flight=quote(s,d,pad);
      if (!Number.isFinite(flight.cost)) continue;
      const charge=chargeDuration(s.energy.goal(pad)-d.battery+flight.cost,s.operation.rate);
      const ready=charge ? Math.max(flight.seconds,site.free[port])+charge : flight.seconds;
      const score=ready+.20*flight.cost;
      const option={site,index,ready,score,port,nextFree:charge ? ready : site.free[port]};
      if (!best || score<best.score-1e-9) best=option;
      if (++count===3) break;
    }
    return best;
  }

  const readyPool=(s,hubId,moving)=>s.drones.filter(d=>d.hubId===hubId && d.role==='carrier' &&
    d.state==='done' && !d.target && !d.queue.length && d.cohort==null &&
    d.hops!=null && !s.net.reservations.has(d.id) && !moving.has(d.id)).length;

  function allocate(s,robots,workload=false) {
    if (!robots.length) return [];
    const moving = new Set(robots.map(d => d.id));
    if (moving.size !== robots.length) throw new RangeError('Duplicate returning robot');
    const byId = new Map(s.drones.map(d => [d.id,d]));
    const occupied = new Set();
    for (const d of s.drones) {
      if (d.state!=='failed' && d.relocating?.origin) occupied.add(key(d.relocating.origin));
      if (!moving.has(d.id) && d.state !== 'failed' && d.hubId != null && d.home) {
        occupied.add(key(d.home));
        if (s.parallel && d.diversionHome) occupied.add(key(d.diversionHome));
      }
    }
    const sites = s.hubs.filter(hub => hub.online).map(hub => ({
      hub, free:workload==='predictive' ? s.energy.forecast(hub,moving) :
        s.energy ? s.energy.calendar(hub,moving) : calendar(hub,byId,s.operation.rate),
      pads:hub.pads.filter(p => !occupied.has(key(p))),
    }));
    let target;
    if (workload===true) {
      target=Math.ceil(s.discovery.waveSize/Math.max(1,sites.length));
      for (const site of sites) {
        site.readyCount=readyPool(s,site.hub.id,moving);
      }
    }
    const routes = [];
    const priority = robots.slice().sort((a,b) => a.battery-b.battery || a.id-b.id);
    for (const robot of priority) {
      const best = sites.map(site => workload==='predictive' ? predictiveOption(s,robot,site) :
        workload ? workloadOption(s,robot,site,target) : option(s,robot,site)).filter(Boolean)
        .sort((a,b) => a.score-b.score || a.site.hub.id-b.site.hub.id)[0];
      if (!best) {
        if (!repair(s,priority,sites,routes)) return null;
        break;
      }
      const { site, index, port, ready } = best;
      site.free[port] = best.nextFree ?? ready;
      if (workload===true) site.readyCount++;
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

  // Forecast each actual return separately and simulate the same
  // appointment rule that will be used when the routes are committed.
  // Compare complete plans after collision-avoidance pad exchanges; a
  // speculative plan can never reserve a slot or mutate the live ledger.
  function workloadEstimate(s,routes) {
    const moving=new Set(routes.map(r=>r.robotId));
    const free=s.hubs.map(h=>s.energy.calendar(h,moving));
    const arrivals=routes.map(r=>{
      const d=s.drones[r.robotId-1],flight=quote(s,d,r.home);
      return {d,hubId:r.hubId,home:r.home,...flight};
    }).sort((a,b)=>a.arrival-b.arrival || a.d.id-b.d.id);
    let energy=0,ready=0,latest=0;
    for (const a of arrivals) {
      const clock=free[a.hubId-1],i=clock.indexOf(Math.min(...clock));
      const work=Math.max(0,s.energy.goal(a.home)-a.d.battery+a.cost)/s.operation.rate;
      const done=work ? (clock[i]=Math.max(a.seconds,clock[i])+work) : a.seconds;
      energy+=a.cost;
      ready+=done;
      latest=Math.max(latest,done);
    }
    return {energy,ready,latest};
  }

  function workloadPlan(s,robots) {
    const old=plan(s,robots);
    const fallback={routes:old,evaluated:false,accepted:false,energySaved:0,readySaved:0};
    if (!old) return fallback;
    const moving=new Set(robots.map(d=>d.id));
    const online=s.hubs.filter(h=>h.online);
    const target=Math.ceil(s.discovery.waveSize/Math.max(1,online.length));
    const ready=online.map(h=>({hubId:h.id,count:readyPool(s,h.id,moving)}));
    // There is no need to relocate extra carriers when every live hive can
    // already fill a normal cohort from its reachable idle pool.
    if (ready.every(h=>h.count>=target)) return fallback;
    const alternative=allocate({...s,energySafety:true},robots,true);
    fallback.evaluated=true;
    if (!alternative) return fallback;
    const a=workloadEstimate(s,old),b=workloadEstimate(s,alternative);
    const energySaved=a.energy-b.energy,readySaved=a.ready-b.ready;
    // A local energy improvement alone cannot justify changing the next
    // cohort's population. The tentative plan must reduce the shortage of
    // carriers once these aircraft arrive and charge, in addition to being
    // non-dominated on the immediate energy and readiness forecast.
    const shortage=routes=>ready.reduce((n,h)=>n+Math.max(0,target-h.count-
      routes.filter(r=>r.hubId===h.hubId).length),0);
    if (shortage(alternative)<shortage(old) && energySaved>=-1e-8 && readySaved>=-1e-8 &&
        b.latest<=a.latest+1e-8 && (energySaved>1e-8 || readySaved>1e-8)) {
      return {routes:alternative,evaluated:true,accepted:true,energySaved:Math.max(0,energySaved),readySaved:Math.max(0,readySaved)};
    }
    return fallback;
  }

  // Compare complete, collision-untangled proposals using the same real
  // calendars. The horizon includes already waiting/charging/returning
  // carriers at every live hive. This predicts readiness, never permission
  // to charge, and still needs the independent physical traffic check.
  function tailEstimate(s,routes) {
    const moving=new Set(routes.map(r=>r.robotId));
    const arrivals=routes.map(r=>{
      const d=s.drones[r.robotId-1];
      return {d,hubId:r.hubId,home:r.home,...quote(s,d,r.home)};
    });
    if (arrivals.some(a=>!Number.isFinite(a.cost) || !s.hubs[a.hubId-1].online ||
         a.d.battery-a.cost<s.net.reserve-1e-9)) return {energy:Infinity,ready:Infinity,latest:Infinity};
    let energy=arrivals.reduce((sum,a)=>sum+a.cost,0),ready=0,latest=0;
    for (const hub of s.hubs) {
      if (!hub.online) continue;
      const proposals=arrivals.filter(a=>a.hubId===hub.id).map(a=>({
        id:a.d.id,arrival:a.seconds,work:chargeDuration(s.energy.goal(a.home)-a.d.battery+a.cost,s.operation.rate),
      }));
      const projected=s.energy.project(hub,moving,hub.queue,proposals);
      for (const proposal of proposals) {
        const done=projected.done.get(proposal.id);
        ready+=done;
        latest=Math.max(latest,done);
      }
      latest=Math.max(latest,...projected.free);
    }
    return {energy,ready,latest};
  }

  function predictivePlan(s,robots,baseline) {
    const fallback={routes:baseline,evaluated:false,accepted:false,energySaved:0,readySaved:0,tailSaved:0};
    // Do not perturb work allocation in the main mission phase. Even if
    // some final carriers are still flying, consider known charging work
    // when all demand has been acknowledged and assigned. No speculative
    // arrivals are assumed for those remaining outbound carriers. New
    // demand, recovery or isolation restores ordinary planning immediately.
    if (!s.predictiveCharging || !s.energy?.project || !baseline || !robots.length ||
        s.mesh?.split || s.net.blackout || !s.hubs.every(h=>h.online)) return fallback;
    const terminal=s.stats.delivered===s.operation.target ||
      (s.tasks.length===s.operation.target && !s.net.pending && !s.net.reservations.size &&
       !s.net.requests.size && !s.zones.some(z=>z.waiting) &&
       s.tasks.every(t=>['loading','flight','drop','delivered'].includes(t.status)) &&
       !s.drones.some(d=>d.queue.length));
    if (!terminal) return fallback;
    const candidate=allocate({...s,energySafety:true},robots,'predictive');
    fallback.evaluated=true;
    if (!candidate) return fallback;
    const before=tailEstimate(s,baseline), after=tailEstimate(s,candidate);
    if (!Number.isFinite(before.ready) || !Number.isFinite(after.ready)) return fallback;
    const energySaved=before.energy-after.energy, readySaved=before.ready-after.ready,
      tailSaved=before.latest-after.latest;
    if (energySaved>=-1e-8 && readySaved>=-1e-8 && tailSaved>1/30+1e-9) {
      return {routes:candidate,evaluated:true,accepted:true,energySaved:Math.max(0,energySaved),
        readySaved:Math.max(0,readySaved),tailSaved};
    }
    return fallback;
  }

  // The multi-objective return policy optimizes a guarded v2.2 assignment,
  // never task ownership or the real charger. All live queue/seat forecasts
  // are compared twice, with and without already committed outbound work.
  // Poorly predicted outbound returns must not be the sole reason to accept
  // an improvement. Preserve the full v2.2 plan while
  // any unassigned demand remains.
  function multiObjectivePlan(s,robots,baseline) {
    const fallback={routes:baseline,evaluated:0,accepted:false,energySaved:0,readySaved:0,
      tailSaved:0,arrivalSaved:0};
    if (!s.multiObjective || !s.energy?.project || !s.energy?.outboundForecast ||
        !baseline || !robots.length || s.mesh?.split || s.net.blackout ||
        !s.hubs.every(h=>h.online) || s.discovery.wave<s.hubs.length ||
        s.net.pending || s.net.reservations.size || s.net.requests.size ||
        s.drones.some(d=>d.queue.length) ||
        s.emergency && s.zones.some(z=>z.id==='A' && z.waiting) ||
        !robots.every(d=>d.role==='carrier' && d.state==='done' && d.target &&
          d.cohort!=null && !d.diversionHome && !d.scoutTopup && !d.rescueTopup)) return fallback;
    const terminal=s.stats.delivered===s.operation.target ||
      (s.tasks.length===s.operation.target && !s.zones.some(z=>z.waiting) &&
        s.tasks.every(t=>['loading','flight','drop','delivered'].includes(t.status)));
    // Keep the full v2.2 mid-mission plan: a local forecast gain can
    // change the next cycle and postpone later deliveries.
    if (!terminal) return fallback;
    const moving=new Set(robots.map(d=>d.id)),byId=new Map(robots.map(d=>[d.id,d]));
    if (moving.size!==robots.length || baseline.length!==robots.length) return fallback;

    // Baseline destinations remain candidates; non-moving carriers' home
    // and diversion promises are unavailable even if a robot is airborne.
    const occupied=new Set();
    for (const d of s.drones) {
      if (d.state!=='failed' && d.relocating?.origin) occupied.add(key(d.relocating.origin));
      if (moving.has(d.id) || d.state==='failed') continue;
      if (d.home) occupied.add(key(d.home));
      if (d.diversionHome) occupied.add(key(d.diversionHome));
    }
    const sites=s.hubs.map(h=>({hub:h,pads:h.pads.filter(p=>!occupied.has(key(p))),
      known:s.energy.outboundForecast(h).filter(p=>!moving.has(p.id))}));
    const byHub=new Map(sites.map(site=>[site.hub.id,site]));
    for (const site of sites) {
      site.keys=new Set(site.pads.map(key));
      if (site.known.some(p=>!Number.isFinite(p.arrival)||!Number.isFinite(p.work))) return fallback;
    }
    const safe={...s,energySafety:true},cache=new Map(),goals=new Map();
    function routeInfo(d,pad,hubId) {
      const k=d.id+':'+key(pad);
      if (!cache.has(k)) {
        const flight=quote(s,d,pad);
        if (!goals.has(key(pad))) goals.set(key(pad),s.energy.goal(pad));
        cache.set(k,reachable(safe,d,pad) && Number.isFinite(flight.seconds) &&
          Number.isFinite(flight.cost) ? {...flight,
            work:chargeDuration(goals.get(key(pad))-d.battery+flight.cost,s.operation.rate)} : null);
      }
      const info=cache.get(k);
      return info && {...info,id:d.id,robot:d,pad,hubId};
    }
    function validate(routes) {
      const ids=new Set(),pads=new Set(),list=[];
      if (!routes || routes.length!==robots.length) return null;
      for (const r of routes) {
        const d=byId.get(r.robotId),site=byHub.get(r.hubId),k=key(r.home);
        if (!d || !site?.keys.has(k) || ids.has(d.id) || pads.has(k)) return null;
        const info=routeInfo(d,r.home,r.hubId);
        if (!info) return null;
        list.push(info); ids.add(d.id); pads.add(k);
      }
      return list;
    }
    // Include every queue completion and all occupied port clocks, plus
    // zero-work arrivals (which need not occupy a charger). These are
    // relative seconds; energy is in battery percentage points.
    function estimate(list) {
      const energy=list.reduce((sum,a)=>sum+a.cost,0),arrival=Math.max(...list.map(a=>a.seconds));
      const absolute=[{energy,arrival,ready:0,tail:arrival},{energy,arrival,ready:0,tail:arrival}];
      for (const site of sites) {
        const proposals=list.filter(a=>a.hubId===site.hub.id).map(a=>({id:a.id,arrival:a.seconds,work:a.work}));
        for (let f=0; f<2; f++) {
          const projected=s.energy.project(site.hub,moving,site.hub.queue,
            f ? [...proposals,...site.known] : proposals);
          absolute[f].ready+=[...projected.done.values()].reduce((sum,t)=>sum+t,0);
          absolute[f].tail=Math.max(absolute[f].tail,...projected.free,...projected.done.values());
        }
      }
      return absolute;
    }
    const base=validate(baseline);
    if (!base) return fallback;
    const before=estimate(base);
    if (before.some(x=>Object.values(x).some(v=>!Number.isFinite(v)))) return fallback;
    let best=null;
    const count=robots.length;
    const result=list=>list.map(a=>({robotId:a.robot.id,hubId:a.hubId,home:{x:a.pad.x,y:a.pad.y}}))
      .sort((a,b)=>a.robotId-b.robotId);
    const signature=lst=>lst.slice().sort((a,b)=>a.robotId-b.robotId)
      .map(a=>a.robotId+':'+a.hubId+':'+key(a.home)).join(';');
    const seen=new Set([signature(baseline)]);
    function compare(list) {
      if (!list) return;
      const routes=result(list),sig=signature(routes);
      if (seen.has(sig)) return;
      seen.add(sig);
      const checked=validate(routes);
      if (!checked) return;
      fallback.evaluated++;
      const after=estimate(checked),savings={};
      for (const metric of ['energy','ready','tail','arrival']) {
        // Report a conservative paired improvement, not a sum of
        // incomparable alternative scenarios.
        savings[metric+'Saved']=Math.min(...after.map((x,i)=>before[i][metric]-x[metric]));
      }
      if (Object.values(savings).some(v=>!Number.isFinite(v)||v< -1e-8) ||
          !(savings.tailSaved>1/30+1e-9 || savings.arrivalSaved>1/30+1e-9 ||
            savings.readySaved>1/30+1e-9 || savings.energySaved>.01)) return;
      for (const k of Object.keys(savings)) savings[k]=Math.max(0,savings[k]);
      // Prefer a shorter global horizon, then independent landing time;
      // average readiness and energy break ties without trading them off.
      const score=[savings.tailSaved,savings.arrivalSaved,savings.readySaved/count,savings.energySaved/count];
      const i=best ? score.findIndex((v,k)=>Math.abs(v-best.score[k])>1e-8) : -1;
      if (!best || i>=0 && score[i]>best.score[i]) best={routes,...savings,score};
    }

    // Keep only a few nearby *free* options. Distance is a shortlist filter,
    // not a claim about true travel time or energy in the flight corridors.
    const nearest=(d,site,used)=>{
      const near=[];
      for (const p of site.pads) {
        if (used.has(key(p))) continue;
        const dist=(d.x-p.x)**2+(d.y-p.y)**2;
        let i=near.findIndex(a=>a.dist>dist || a.dist===dist && key(a.pad)>key(p));
        if (i<0) i=near.length;
        if (i>=4) continue;
        near.splice(i,0,{pad:p,dist});
        if (near.length>4) near.pop();
      }
      return near.map(a=>routeInfo(d,a.pad,site.hub.id)).filter(Boolean);
    };
    const order=base.slice().sort((a,b)=>b.seconds-a.seconds || a.robot.battery-b.robot.battery || a.id-b.id);
    const ledger=new Set(base.map(a=>key(a.pad)));
    const local=[];
    for (const a of order) {
      ledger.delete(key(a.pad));
      const options=[a,...nearest(a.robot,byHub.get(a.hubId),ledger)];
      // Same robot, same hive, no increase in either landing delay or the
      // amount of physical charge required by this pad.
      const chosen=options.filter(b=>b.seconds<=a.seconds+1e-9 &&
        b.cost<=a.cost+1e-9 && b.work<=a.work+1e-9)
        .sort((a,b)=>a.seconds+a.work+.20*a.cost-(b.seconds+b.work+.20*b.cost) ||
          key(a.pad).localeCompare(key(b.pad)))[0];
      local.push({...chosen}); ledger.add(key(chosen.pad));
    }
    // First candidate keeps the same hive assignments. The independent
    // operation traffic preview additionally checks moving obstacles.
    for (const site of sites) untangle(safe,local.filter(a=>a.hubId===site.hub.id));
    compare(local);

    // With all tasks committed, try a bounded cross-hive assignment using
    // known outbound work. Preserve uniqueness here as well; an incomplete
    // plan is simply discarded. Final comparison replays the full ETA order
    // against both calendars so this greedy clock is never authoritative.
    if (terminal) {
      const booked=new Set(),chosen=[];
      const clocks=new Map(sites.map(site=>[site.hub.id,
        s.energy.project(site.hub,moving,site.hub.queue,site.known).free.slice()]));
      for (const a of order) {
        let next=null;
        for (const site of sites) {
          const free=clocks.get(site.hub.id),port=free.indexOf(Math.min(...free));
          for (const b of nearest(a.robot,site,booked)) {
            const done=b.work ? Math.max(b.seconds,free[port])+b.work : b.seconds,
              score=done+.20*b.cost;
            if (!next || score<next.score-1e-9) next={...b,port,done,score};
          }
        }
        if (!next) { chosen.length=0; break; }
        if (next.work) clocks.get(next.hubId)[next.port]=next.done;
        booked.add(key(next.pad)); chosen.push(next);
      }
      if (chosen.length===count) {
        chosen.sort((a,b)=>a.id-b.id);
        untangle(safe,chosen);
        compare(chosen);
      }
    }
    if (best) {
      const {score,...selected}=best;
      return {...selected,evaluated:fallback.evaluated,accepted:true};
    }
    return fallback;
  }


  // v2.4: targeted charger-load balancing among complete, guarded return
  // routes. Unlike the all-crew greedy replacement, preserve every
  // unchanged pad. A small deterministic search can combine an energy
  // saving local move with a cross-hive move that relieves a bottleneck.
  // Do not change a carrier's next-wave supply before all tasks are known
  // and committed. A forecast is never a real appointment.
  function balancePlan(s,robots,baseline) {
    const fallback={routes:baseline,evaluated:0,accepted:false,energySaved:0,readySaved:0,
      tailSaved:0,arrivalSaved:0,loadBefore:0,loadAfter:0};
    if (!s.chargeBalance || !s.energy?.project || !s.energy?.outboundForecast ||
        !baseline || !robots.length || baseline.length!==robots.length || s.mesh?.split ||
        s.net.blackout || !s.hubs.every(h=>h.online) || s.discovery.wave<s.hubs.length ||
        s.net.pending || s.net.reservations.size || s.net.requests.size ||
        s.drones.some(d=>d.queue.length) || s.emergency && s.zones.some(z=>z.id==='A' && z.waiting) ||
        !robots.every(d=>d.role==='carrier' && d.state==='done' && d.target &&
          d.cohort!=null && !d.diversionHome && !d.preflight && !d.scoutTopup && !d.rescueTopup)) return fallback;
    const terminal=s.stats.delivered===s.operation.target ||
      (s.tasks.length===s.operation.target && !s.zones.some(z=>z.waiting) &&
        s.tasks.every(t=>['loading','flight','drop','delivered'].includes(t.status)));
    if (!terminal) return fallback;

    const moving=new Set(robots.map(d=>d.id)),byId=new Map(robots.map(d=>[d.id,d]));
    if (moving.size!==robots.length) return fallback;
    const occupied=new Set();
    for (const d of s.drones) {
      if (d.state!=='failed' && d.relocating?.origin) occupied.add(key(d.relocating.origin));
      if (moving.has(d.id) || d.state==='failed') continue;
      if (d.home) occupied.add(key(d.home));
      if (d.diversionHome) occupied.add(key(d.diversionHome));
    }
    const sites=s.hubs.map(h=>({hub:h,pads:h.pads.filter(p=>!occupied.has(key(p))),
      known:s.energy.outboundForecast(h).filter(p=>!moving.has(p.id))}));
    const byHub=new Map(sites.map(site=>[site.hub.id,site]));
    for (const site of sites) {
      site.keys=new Set(site.pads.map(key));
      if (!site.hub.ports || site.known.some(p=>!Number.isFinite(p.arrival) ||
          !Number.isFinite(p.work) || p.arrival<0 || p.work<0)) return fallback;
    }
    const safe={...s,energySafety:true},cache=new Map(),goals=new Map(),shortlists=new Map();
    function routeInfo(d,pad,hubId) {
      const k=d.id+':'+key(pad);
      if (!cache.has(k)) {
        const flight=quote(s,d,pad);
        if (!goals.has(key(pad))) goals.set(key(pad),s.energy.goal(pad));
        const goal=goals.get(key(pad));
        cache.set(k,reachable(safe,d,pad) && Number.isFinite(flight.seconds) &&
          Number.isFinite(flight.cost) && Number.isFinite(goal) ?
          {id:d.id,robot:d,pad,hubId,arrival:flight.seconds,cost:flight.cost,
            work:chargeDuration(goal-d.battery+flight.cost,s.operation.rate)} : null);
      }
      return cache.get(k);
    }
    const toRoutes=items=>items.map(a=>({robotId:a.id,hubId:a.hubId,home:{x:a.pad.x,y:a.pad.y}}))
      .sort((a,b)=>a.robotId-b.robotId);
    const signature=items=>items.map(a=>a.id+':'+a.hubId+':'+key(a.pad)).join(';');
    const ids=new Set(),pads=new Set(),base=[];
    for (const r of baseline) {
      const d=byId.get(r.robotId),site=byHub.get(r.hubId),k=key(r.home);
      if (!d || !site?.keys.has(k) || ids.has(d.id) || pads.has(k)) return fallback;
      const a=routeInfo(d,r.home,r.hubId);
      if (!a) return fallback;
      base.push(a);ids.add(d.id);pads.add(k);
    }
    base.sort((a,b)=>a.id-b.id);
    const baseEnergy=base.reduce((sum,a)=>sum+a.cost,0);
    const baseArrival=Math.max(...base.map(a=>a.arrival));
    const finite=o=>Object.values(o).every(Number.isFinite);

    // For both nominal calendars compare also two deterministic perturbed
    // ETA / work calendars with known outbound deliveries. A dual forecast
    // without outbound prevents a speculative arrival alone from accepting
    // a new route. Charge has one physical owner; forecast IDs are unique.
    function estimate(items) {
      const energy=items.reduce((sum,a)=>sum+a.cost,0);
      const arrival=Math.max(...items.map(a=>a.arrival));
      const forecasts=[];
      for (const [includeKnown,stress] of [[false,0],[true,0],[true,1],[true,2]]) {
        const bySite=[],doneById=new Map();
        let ready=0;
        for (const site of sites) {
          const proposals=items.filter(a=>a.hubId===site.hub.id).map(({id,arrival,work})=>({id,arrival,work}));
          const q=s.energy.project(site.hub,moving,site.hub.queue,
            includeKnown ? [...proposals,...site.known] : proposals,stress);
          const latest=Math.max(0,...q.free,...q.done.values(),...proposals.map(p=>p.arrival));
          bySite.push(latest);
          for (const [id,t] of q.done) {ready+=t;doneById.set(id,t);}
        }
        const tail=Math.max(arrival,...bySite),spread=Math.max(...bySite)-Math.min(...bySite);
        if (!finite({tail,ready,spread,energy,arrival})) return null;
        forecasts.push({energy,arrival,ready,tail,spread,bySite,doneById});
      }
      return forecasts;
    }
    const before=estimate(base);
    if (!before) return fallback;
    const spreadBefore=Math.max(...before.map(q=>q.spread));
    // If the predicted hives are already evenly loaded, leave the older
    // multi-objective selection alone. Threshold is a simulation second,
    // independent of seed, fleet size or the specific hive identity.
    if (spreadBefore<1) return fallback;
    fallback.loadBefore=fallback.loadAfter=spreadBefore;
    const gains=(from,to)=>Object.fromEntries(['energy','ready','tail','arrival','spread'].map(k=>
      [k+'Saved',Math.min(...to.map((q,i)=>from[i][k]-q[k]))]));
    function eligible(g) {
      return Object.values(g).every(v=>Number.isFinite(v)&&v>=-1e-8) &&
        g.tailSaved>=1/30-1e-8 && g.spreadSaved>=1/30-1e-8;
    }

    function alternatives(d,site,used) {
      const k=d.id+':'+site.hub.id;
      // Cache geometric ranks, filtering each time against tentative
      // claims; only a few free pads receive an exact route quote.
      if (!shortlists.has(k)) {
        const near=site.pads.map(p=>({p,dist:(d.x-p.x)**2+(d.y-p.y)**2}));
        near.sort((a,b)=>a.dist-b.dist || a.p.x-b.p.x || a.p.y-b.p.y);
        shortlists.set(k,near.map(x=>x.p));
      }
      const choices=shortlists.get(k).filter(p=>!used.has(key(p))).slice(0,5)
        .map(p=>routeInfo(d,p,site.hub.id)).filter(Boolean);
      // A shorter charge demand and a low route energy are different
      // criteria, so keep both contenders if they differ.
      const out=[];
      for (const cmp of [(a,b)=>a.arrival+a.work-b.arrival-b.work || a.cost-b.cost,
        (a,b)=>a.cost-b.cost || a.work-b.work || a.arrival-b.arrival]) {
        const v=choices.slice().sort(cmp)[0];
        if (v&&!out.includes(v)) out.push(v);
      }
      return out;
    }
    function stateScore(q) {
      return [Math.max(...q.map(x=>x.tail)),Math.max(...q.map(x=>x.spread)),
        q[1].ready,q[1].energy,q[1].arrival];
    }
    const compareScore=(a,b)=>{
      for (let i=0;i<a.length;i++) if (Math.abs(a[i]-b[i])>1e-8) return a[i]-b[i];
      return 0;
    };
    const seen=new Set([signature(base)]);
    let frontier=[{items:base,q:before,score:stateScore(before),moved:false}];
    let best=null;
    // Two small beams, three moves each, cap total fully compared plans to
    // 48. This avoids combinatorial search on large terminal cohorts. An
    // intermediate move is not accepted/committed; allow it to combine
    // with a subsequent saving move while final metrics remain strict.
    const limit=48, beamWidth=2,depthLimit=3;
    for (let depth=0;depth<depthLimit&&frontier.length&&fallback.evaluated<limit;depth++) {
      const next=[];
      for (const node of frontier) {
        const used=new Set(node.items.map(a=>key(a.pad)));
        const q=node.q[1],critical=Math.max(...q.bySite);
        const order=node.items.map((a,i)=>({a,i,tail:q.bySite[sites.findIndex(site=>site.hub.id===a.hubId)],
          done:q.doneById.get(a.id)??a.arrival})).sort((a,b)=>
          b.tail-a.tail || b.done-a.done || b.a.work-a.a.work || a.a.id-b.a.id);
        // Reserve a few candidates from all hives for compensating local
        // energy improvements, but prioritize the near-critical hive(s).
        const criticalRows=order.filter(x=>x.tail>=critical-2).slice(0,8);
        const localRows=sites.flatMap(site=>order.filter(x=>x.a.hubId===site.hub.id).slice(0,2));
        const selected=[...new Map([...criticalRows,...localRows].map(x=>[x.a.id,x])).values()];
        const proposals=[];
        for (const {a,i,tail,done} of selected) {
          const others=new Set(used);
          others.delete(key(a.pad));
          for (const site of sites) {
            const hiveTail=q.bySite[sites.indexOf(site)];
            if (site.hub.id!==a.hubId && hiveTail>tail-1) continue;
            for (const b of alternatives(a.robot,site,others)) {
              if (key(b.pad)===key(a.pad) || b.arrival>baseArrival+1e-8) continue;
              const energy=q.energy+b.cost-a.cost;
              // Intermediates may borrow only a small local margin for a
              // compensating move. Final acceptance never spends it.
              if (energy>baseEnergy+2+1e-8) continue;
              const items=node.items.slice();items[i]=b;
              const sig=signature(items);
              if (seen.has(sig)) continue;
              seen.add(sig);
              // Prioritize relieving the longest queue, then affordable
              // near-ready work; do not schedule from this rough score.
              const isMove=b.hubId!==a.hubId;
              const rough=(isMove ? Math.min(tail-hiveTail,a.work) : 0) +
                .2*(a.arrival+a.work-b.arrival-b.work)+.1*(a.cost-b.cost)+.01*done;
              proposals.push({items,moved:items.some((r,i)=>r.hubId!==base[i].hubId),rough,sig});
            }
          }
        }
        proposals.sort((a,b)=>b.rough-a.rough || (a.sig<b.sig?-1:1));
        // Keep a few same-hive choices with energy gains to fund a
        // compensating cross-hive move in the next beam depth.
        const ranked=[...proposals.slice(0,6),...proposals.filter(p=>!p.moved).slice(0,2)];
        for (const p of new Set(ranked)) {
          if (fallback.evaluated>=limit) break;
          const forecast=estimate(p.items);
          fallback.evaluated++;
          if (!forecast) continue;
          const g=gains(before,forecast);
          // Require a real hive change, not only a pad improvement.
          if (p.moved && eligible(g)) {
            const score=stateScore(forecast);
            if (!best || compareScore(score,best.score)<0) best={items:p.items,g,score,forecast};
          }
          // Intermediate search states only, with bounded headroom and
          // no loss of landing or terminal tail versus the original plan.
          if (g.tailSaved>=-1/30-1e-8 && g.arrivalSaved>=-1e-8 &&
              g.energySaved>=-2-1e-8) next.push({items:p.items,q:forecast,moved:p.moved,score:stateScore(forecast)});
        }
      }
      next.sort((a,b)=>compareScore(a.score,b.score));
      frontier=next.slice(0,beamWidth);
    }
    if (!best) return fallback;
    const g=best.g;
    return {routes:toRoutes(best.items),evaluated:fallback.evaluated,accepted:true,
      energySaved:Math.max(0,g.energySaved),readySaved:Math.max(0,g.readySaved),
      tailSaved:Math.max(0,g.tailSaved),arrivalSaved:Math.max(0,g.arrivalSaved),
      loadBefore:spreadBefore,loadAfter:Math.max(...best.forecast.map(q=>q.spread))};
  }

  const api = { create, duration, plan, workloadPlan, predictivePlan, multiObjectivePlan, balancePlan, PAD_PITCH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveHubs = api;
})();
