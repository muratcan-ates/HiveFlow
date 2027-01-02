// Offer only physical transfers from a congested ground queue to a real,
// unclaimed pad at a quieter hive. The operation, not this planner, owns
// home/queue/reservation updates and independently checks air traffic.
(function () {
  'use strict';
  const node=typeof module!=='undefined' && module.exports;
  const {allowance}=node ? require('./radio-energy.js') : globalThis.HiveRadioEnergy;
  const {quote}=node ? require('./traffic.js') : globalThis.HiveTraffic;
  const HZ=30, EPS=1e-9, MARGIN=1, DEPARTURE_BUFFER=2;
  const MIN_GAP=6, MIN_READY=5, MIN_TAIL=25, MAX_SECONDS=12, MAX_COST=14;
  const MAX_OPTIONS=24, MAX_NOMINAL_WORK=2.5, MAX_EXTRA_WORK=4;
  const duration=(points,rate)=>Math.max(0,Math.ceil(points*HZ/rate-EPS))/HZ;
  const key=p=>p.x+','+p.y;
  const tail=ledger=>Math.max(0,...ledger.free);
  // Relocation is a terminal congestion valve, not the routine queue
  // policy. Start only if a substantial queue and tail remain after
  // deliveries: the operation gates this planner on that mission phase.
  const congested=h=>h.queue.length>=4*h.ports;
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);

  function eligible(d,h) {
    return d?.state==='waiting' && d.role==='carrier' && d.hubId===h.id &&
      d.taskId==null && d.target==null && d.cohort==null && !d.leg &&
      !d.queue?.length && d.chargePort==null && !d.scoutTopup && !d.rescueTopup &&
      !d.preflight && !d.pendingDeparture && !d.diversionHome && !d.relocating &&
      !d.relocationCount && !d.relocated && !d.muted && d.hops!=null &&
      d.home && dist(d,d.home)<EPS && Math.abs(d.z??0)<EPS;
  }

  function plan(s) {
    const efficient=s.relocationEfficiency===true;
    const result={evaluated:0,routes:[],readySaved:0,tailSaved:0};
    if (efficient) result.deferred=0;
    if (!s.relocation || !s.energy?.project || !s.energy.outboundForecast || !s.airspace ||
        !s.operation?.parallel || s.finished || s.stranded ||
        s.mesh?.split || s.mesh?.awaiting || s.net.blackout || s.net.pending ||
        s.net.reservations?.size || s.zones.some(z=>z.id==='A' && z.waiting>0) ||
        s.hubs.some(h=>!h.online)) return result;
    let used=0, active=0;
    for (const c of s.operation.parallel.cohorts.values()) used+=c.members.length;
    for (const d of s.drones) {
      if (d.relocating) active++;
      // Do not contend with specialist charging or physical recovery.
      if (d.rescueTopup || d.scoutTopup || d.leg==='pickup') return result;
    }
    const limit=Math.min(4,Math.floor(s.discovery.waveSize/12));
    if (active>=limit || used+active>=s.discovery.waveSize-limit) return result;
    if (!s.hubs.some(congested)) return result;
    const rate=s.operation.rate;
    const byId=new Map(s.drones.map(d=>[d.id,d]));
    const occupied=new Set();
    for (const d of s.drones) {
      // A failed ground robot still has a footprint; keep its pad blocked.
      if (d.home) occupied.add(key(d.home));
      if (d.diversionHome) occupied.add(key(d.diversionHome));
      if (d.relocating?.origin) occupied.add(key(d.relocating.origin));
      if (d.role!=='carrier' && d.state!=='failed' && !(d.z>0)) occupied.add(key(d));
    }
    const sites=s.hubs.map(h=>{
      const excluded=new Set([...h.queue,...h.docks,...(s.energy.reservations?.keys()??[])]);
      const known=s.energy.outboundForecast(h).filter(p=>!excluded.has(p.id));
      const project=(order=h.queue,proposals=known,stress=0,ignore)=>s.energy.project(h,ignore,order,proposals,stress);
      const base=project();
      return {h,known,base,project,tail:tail(base),pads:h.pads.filter(p=>!occupied.has(key(p)))};
    });
    const before=Math.max(0,...sites.map(p=>p.tail));
    if (before<MIN_TAIL) return result;
    // Cheap geometric shortlist, then exact flight+power+port forecasts for
    // a bounded number of offers. No unbounded route-search per tick in a
    // thousand-carrier fleet. Work and known outbound demand are per site.
    const offers=[];
    for (const source of sites) {
      const {h,base}=source;
      if (source.tail<before-EPS || !congested(h)) continue;
      for (const id of h.queue.slice(h.ports*2)) {
        const d=byId.get(id), oldReady=base.done.get(id);
        if (!eligible(d,h) || !Number.isFinite(oldReady)) continue;
        const oldWork=duration(d.chargeGoal-d.battery,rate);
        if (oldWork<.5) continue;
        for (const dest of sites) {
          if (dest===source || source.tail-dest.tail<MIN_GAP ||
              oldReady-dest.tail<MIN_READY || !dest.pads.length) continue;
          // A real pad nearest to the current ground location minimizes
          // travel; also consider the second nearest to avoid a bad route.
          const nearest=[];
          for (const p of dest.pads) {
            const length=dist(d,p);
            if (length/36>MAX_SECONDS || length/24>MAX_COST) continue;
            if (nearest.length===2 && length>=nearest[1].length) continue;
            nearest.push({p,length});
            nearest.sort((a,b)=>a.length-b.length || a.p.x-b.p.x || a.p.y-b.p.y);
            if (nearest.length>2) nearest.pop();
          }
          for (const {p,length} of nearest) {
            const estimate=duration(s.energy.goal(p)-d.battery+length/24,rate);
            if (estimate>oldWork+MAX_NOMINAL_WORK+EPS) continue;
            // The energy-aware mode's shortlist approximates saved source
            // port time per flight point. Exact robust forecasts below,
            // not this inexpensive estimate, decide admissibility.
            const merit=efficient
              ? (oldWork/source.h.ports)/Math.max(1,length/24)+(oldReady-dest.tail)*.0005
              : (oldReady-dest.tail)*.055 + oldWork*.7 - length/24*.6;
            offers.push({d,source,dest,p,oldWork,merit});
          }
        }
      }
    }
    offers.sort((a,b)=>b.merit-a.merit || a.d.id-b.d.id || a.dest.h.id-b.dest.h.id ||
      a.p.x-b.p.x || a.p.y-b.p.y);
    let best=null;
    for (const {d,source,dest,p,oldWork} of offers.slice(0,MAX_OPTIONS)) {
      result.evaluated++;
      const flight=quote(s,d,p), upper=allowance(s.airspace,d,p);
      if (!Number.isFinite(flight.cost+flight.seconds+upper) || flight.seconds>MAX_SECONDS ||
          flight.cost>MAX_COST || d.battery-Math.max(upper,flight.cost)<s.net.reserve+MARGIN) continue;
      const work=duration(s.energy.goal(p)-d.battery+Math.max(upper,flight.cost),rate);
      const quotedWork=duration(s.energy.goal(p)-d.battery+flight.cost,rate);
      // A physically charged reserve and a projected work budget are
      // separate. Accept a bounded work premium only if the overall ready
      // tail decreases in every scenario without delaying other robots.
      if (quotedWork>oldWork+MAX_NOMINAL_WORK+EPS || work>oldWork+MAX_EXTRA_WORK+EPS) continue;
      const item={id:d.id,arrival:flight.seconds+DEPARTURE_BUFFER,work};
      let readySaved=Infinity,tailSaved=Infinity,ok=true;
      for (let stress=0;stress<=2;stress++) {
        const a=stress ? source.project(undefined,undefined,stress) : source.base;
        const b=stress ? dest.project(undefined,undefined,stress) : dest.base;
        const afterA=source.project(source.h.queue.filter(id=>id!==d.id),
          source.known.filter(p=>p.id!==d.id),stress,new Set([d.id]));
        const afterB=dest.project(undefined,[...dest.known.filter(p=>p.id!==d.id),item],stress,new Set([d.id]));
        const other=Math.max(0,...sites.filter(x=>x!==source && x!==dest)
          .map(x=>tail(stress ? x.project(undefined,undefined,stress) : x.base)));
        const gain=a.done.get(d.id)-afterB.done.get(d.id);
        const saved=Math.max(tail(a),tail(b),other)-Math.max(tail(afterA),tail(afterB),other);
        // Existing queued and known inbound work is not sacrificed to
        // improve the moved carrier's own ready time. Stress perturbs
        // known arrival and charge times deterministically.
        const delay=Math.max(0,...[...b.done].map(([id,ready])=>(afterB.done.get(id)??Infinity)-ready));
        if (!Number.isFinite(gain+saved+delay) || gain<MIN_READY || saved<1/HZ-EPS ||
            delay>1/HZ+EPS) {ok=false;break;}
        readySaved=Math.min(readySaved,gain);
        tailSaved=Math.min(tailSaved,saved);
      }
      if (!ok) continue;
      let score=tailSaved*4+readySaved*.04-flight.seconds*.4-flight.cost*.4;
      if (efficient) {
        // Charge to replace the flight's conservative energy would take
        // this long on one charger, or this much average time across all
        // target ports. Do not pay that opportunity cost for a smaller
        // projected global-tail gain, even when other guards permit it.
        const budget=Math.max(1,upper,flight.cost);
        const ratio=tailSaved/budget;
        if (ratio<1/(rate*dest.h.ports)) {result.deferred++;continue;}
        // Dominant objective: conservative ready-tail seconds per battery
        // point. A bounded individual-readiness bonus breaks near ties.
        score=ratio+Math.min(1,readySaved/200)*.005;
      }
      const route={robotId:d.id,hubId:dest.h.id,home:p,fromHubId:source.h.id,
        seconds:flight.seconds,cost:flight.cost,allowance:upper,work,quotedWork,oldWork,readySaved,tailSaved};
      if (!best || score>best.score+EPS) best={route,score};
    }
    if (best) {
      result.routes.push(best.route);
      result.readySaved=best.route.readySaved;
      result.tailSaved=best.route.tailSaved;
    }
    return result;
  }

  const api={plan};
  if (node) module.exports=api;
  else globalThis.HiveRelocation=api;
})();
