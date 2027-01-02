// Mission readiness and charging appointments. All times use the simulation
// clock and every change of battery is made by a physical dock or flight.
(function () {
  'use strict';
  const node=typeof module!=='undefined' && module.exports;
  const {allowance,remaining}=node ? require('./radio-energy.js') : globalThis.HiveRadioEnergy;
  const {quote}=node ? require('./traffic.js') : globalThis.HiveTraffic;
  const duration=(points,rate)=>Math.max(0,Math.ceil(points*30/rate-1e-9))/30;
  const earliest=free=>free.indexOf(Math.min(...free));

  function attach(s,environment) {
    const robot=id=>s.drones[id-1];
    const rate=s.operation.rate;
    const seats=new Map();
    const e=s.energy={partial:0,early:0,booked:0,used:0,cancelled:0,moved:0,switched:0,
      added:0,topups:0,fullAt:null,last:null,reservations:seats,
      goal,required,calendar,book,cancel,admit,finish};
    if (s.predictiveCharging) {
      e.predictive={plans:0,accepted:0,guardRejected:0,forecastEnergySaved:0,forecastReadySaved:0,
        forecastTailSaved:0,queueReorders:0,forecastQueueTailSaved:0,booked:0,used:0,
        etaErrorTotal:0,etaErrorMax:0};
      e.forecast=forecast;
      e.project=project;
    }
    function log(type,id,fields) {
      const event={type,time:s.time,robotId:id,from:null,taskId:null,target:null,bids:0,...fields};
      s.events.push(event);
      return event;
    }

    // A standby carrier knows the map, not the unrevealed demand. Set a
    // local readiness level from its pad to the furthest sector center,
    // two 48-unit climbs and descents, one drop and a radio margin.
    function goal(pad) {
      const length=Math.max(...s.zones.map(z=>Math.hypot(pad.x-z.x,pad.y-z.y)));
      const wind=environment==='wind' ? 36/31 : 1;
      return Math.min(100,Math.ceil(s.net.reserve+10+1+3+2*length/24*1.06*wind));
    }

    // Recheck the actual pad pair before loading. Cover permitted flight
    // layers and headwinds for both legs, subject to the physical capacity.
    // The independent flight and return guards still check the chosen route.
    function required(d,slot) {
      const air=s.airspace;
      const cost=allowance(air,d,slot)+allowance(air,slot,d.home);
      return Math.min(100,Math.ceil(s.net.reserve+cost+1+3));
    }

    // Relative seconds until each port is free. Keep the identity of ports
    // already in use, then schedule waiting and inbound work on that ledger.
    function calendar(hub,ignore) {
      const free=Array(hub.ports).fill(0);
      const left=id=>duration(robot(id).chargeGoal-robot(id).battery,rate);
      for (const id of hub.docks) free[robot(id).chargePort-1]=left(id);
      for (const id of hub.queue) {
        const r=seats.get(id);
        const i=r && free[r.port-1]<=Math.min(...free)+1e-9 ? r.port-1 : earliest(free);
        free[i]+=left(id);
      }
      for (const [id,r] of seats) {
        if (r.hubId!==hub.id || ignore?.has(id) || !['returning','waiting'].includes(robot(id).state)) continue;
        free[r.port-1]=Math.max(free[r.port-1],r.end-s.time);
      }
      return free;
    }

    // Read-only estimate of the physical charger queue. An actual arrival
    // supersedes a stale appointment; flights with a live reservation use
    // the remaining itinerary. Forecast clocks cannot create a real charge.
    function project(hub,ignore,order=hub.queue,proposals=[]) {
      const free=Array(hub.ports).fill(0),done=new Map();
      const left=id=>duration(robot(id).chargeGoal-robot(id).battery,rate);
      for (const id of hub.docks) free[robot(id).chargePort-1]=left(id);
      function append(id,arrival,work) {
        if (work<=1e-9) { done.set(id,arrival); return; }
        const r=seats.get(id), start=Math.max(arrival,Math.min(...free));
        const i=r && free[r.port-1]<=start+1e-9 ? r.port-1 : free.findIndex(t=>t<=start+1e-9);
        free[i]=start+work;
        done.set(id,free[i]);
      }
      for (const id of order) append(id,0,left(id));
      const inbound=proposals.slice();
      for (const [id,r] of seats) {
        const d=robot(id);
        if (r.hubId!==hub.id || ignore?.has(id) || d.state!=='returning') continue;
        const plan=d.itinerary;
        let arrival=Math.max(0,r.eta-s.time),work=r.end-r.start;
        if (plan?.phase==='returning' && plan.goal===d.home) {
          arrival=Math.max(0,plan.arrival/30-s.time);
          work=duration(d.chargeGoal-d.battery+remaining(plan,Math.round(s.time*30)),rate);
        }
        inbound.push({id,arrival,work});
      }
      inbound.sort((a,b)=>a.arrival-b.arrival || a.id-b.id);
      for (const item of inbound) append(item.id,item.arrival,item.work);
      return {free,done};
    }

    function forecast(hub,ignore,order=hub.queue) { return project(hub,ignore,order).free; }

    // Only after the delivery backlog is empty may an ordinary waiting
    // carrier be served out of order. Compare a longest-work-first queue
    // against the current queue with the same existing sessions and arrivals.
    // Never delay or interrupt a committed or specialist charging session.
    function optimizeQueue(hub) {
      if (!e.predictive || s.stats.delivered!==s.operation.target ||
          s.mesh?.split || s.net.blackout || hub.queue.length<2) return;
      if (hub.queue.some(id=>{
        const d=robot(id);
        return d.preflight || d.scoutTopup || d.rescueTopup;
      })) return;
      const fifo=hub.queue;
      const work=id=>duration(robot(id).chargeGoal-robot(id).battery,rate);
      const candidates=fifo.slice().sort((a,b)=>work(b)-work(a) || fifo.indexOf(a)-fifo.indexOf(b)).slice(0,3);
      const latest=order=>Math.max(...forecast(hub,undefined,order));
      const before=latest(fifo);
      let id=null,saved=0;
      // Forecast the exact next choice, with the rest of the queue untouched.
      // Subsequent admissions will be independently evaluated.
      for (const candidate of candidates) {
        if (candidate===fifo[0]) continue;
        const gain=before-latest([candidate,...fifo.filter(item=>item!==candidate)]);
        if (gain>saved+1/30+1e-9) { id=candidate; saved=gain; }
      }
      if (id===null) return;
      const prior=fifo[0];
      // Only make the next decision, re-evaluate after the physical dock
      // starts and preserve the relative order of all other waiting robots.
      fifo.splice(fifo.indexOf(id),1);
      fifo.unshift(id);
      e.predictive.queueReorders++;
      e.predictive.forecastQueueTailSaved+=saved;
      log('chargeQueueOptimized',id,{hubId:hub.id,previousRobotId:prior,forecastSaved:saved});
    }

    function cancel(id) {
      const seat=seats.get(id);
      if (!seat) return;
      seats.delete(id);
      e.cancelled++;
      log('chargeCancelled',id,{hubId:seat.hubId,port:seat.port});
    }

    // Commit appointments only after the route transaction succeeds.
    // An ETA is a forecast, never permission to charge before landing.
    function book(group) {
      for (const d of group) cancel(d.id);
      const ledgers=s.hubs.map(h=>calendar(h));
      const arrivals=group.map(d=>({d,flight:quote(s,d,d.home)}))
        .sort((a,b)=>a.flight.arrival-b.flight.arrival || a.d.id-b.d.id);
      for (const {d,flight} of arrivals) {
        const free=ledgers[d.hubId-1], i=earliest(free);
        const eta=s.time+flight.seconds;
        const start=Math.max(eta,s.time+free[i]);
        d.chargeGoal=goal(d.home);
        const work=d.chargeGoal-d.battery+flight.cost;
        if (work<=1e-9) continue;
        const end=start+duration(work,rate);
        free[i]=end-s.time;
        const seat={hubId:d.hubId,port:i+1,eta,start,end,goal:d.chargeGoal};
        seats.set(d.id,seat);
        e.booked++;
        if (e.predictive) e.predictive.booked++;
        e.last=log('chargeBooked',d.id,seat);
      }
    }

    // Do not strand a usable charger if a flight or an earlier charge ran
    // late. Prefer its reserved port and count any actual substitution.
    function admit(hub) {
      optimizeQueue(hub);
      const busy=new Set(hub.docks.map(id=>robot(id).chargePort));
      const id=hub.queue.shift(), seat=seats.get(id);
      let port=seat?.port;
      if (!port || busy.has(port)) {
        port=1;
        while (busy.has(port)) port++;
      }
      if (seat) {
        e.used++;
        if (e.predictive) {
          const error=Math.abs(robot(id).queuedAt-seat.eta);
          e.predictive.used++;
          e.predictive.etaErrorTotal+=error;
          e.predictive.etaErrorMax=Math.max(e.predictive.etaErrorMax,error);
        }
        if (seat.port!==port) e.switched++;
        seats.delete(id);
      }
      robot(id).chargePort=port;
      return id;
    }

    // Hypothetical continuation under the same fixed capacity. No energy
    // is credited to a robot and the mission clock stops at actual readiness.
    function finish() {
      if (s.stranded) {
        for (const id of seats.keys()) cancel(id);
        return;
      }
      const clocks=s.hubs.map(h=>Array(h.ports).fill(0));
      for (const d of s.drones) {
        if (d.role!=='carrier' || d.state==='failed' || d.battery>=100) continue;
        if (!s.hubs[d.hubId-1].online) return;
        const free=clocks[d.hubId-1];
        free[earliest(free)]+=duration(100-d.battery,rate);
      }
      e.fullAt=s.time+Math.max(...clocks.flat());
    }
  }

  const api={attach};
  if (node) module.exports=api;
  else globalThis.HiveEnergy=api;
})();
