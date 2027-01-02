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
    if (s.adaptiveFleet) e.outboundForecast=outboundForecast;
    if (s.chargeBalance) e.balance={samples:0,peak:0,
      byHive:s.hubs.map(h=>({id:h.id,peakWork:0,peakQueue:0,busySeconds:0,idleSeconds:0,work:0,ready:null})),
      last:null,occupy,sample};
    if (s.multiObjective) e.multiQueue={evaluated:0,accepted:0,tailSaved:0,readySaved:0,robustSaved:0,last:null};
    function log(type,id,fields) {
      const event={type,time:s.time,robotId:id,from:null,taskId:null,target:null,bids:0,...fields};
      s.events.push(event);
      return event;
    }

    // Physical online port occupancy is integrated on simulation ticks.
    // Snapshot forecasts are read-only and sampled on integer seconds;
    // no charging capacity, robot state, radio packet or forecast changes.
    function occupy(dt) {
      for (const h of s.hubs) {
        if (!h.online) continue;
        const m=e.balance.byHive[h.id-1];
        m.busySeconds+=h.docks.length*dt;
        m.idleSeconds+=(h.ports-h.docks.length)*dt;
      }
    }
    function sample(force=false) {
      const b=e.balance,tick=Math.round(s.time*30);
      if ((!force && tick%30) || b.last?.time===s.time) return;
      b.samples++;
      let peak=0,hiveId=null;
      for (const h of s.hubs) {
        const m=b.byHive[h.id-1];
        m.work=[...h.docks,...h.queue].reduce((n,id)=>n+duration(robot(id).chargeGoal-robot(id).battery,rate),0);
        m.peakWork=Math.max(m.peakWork,m.work);
        m.peakQueue=Math.max(m.peakQueue,h.queue.length);
        const load=m.work/h.ports;
        if (load>peak) {peak=load;hiveId=h.id;}
        m.ready=h.online&&!s.mesh?.split&&!s.net.blackout ? Math.max(0,...project(h,undefined,h.queue,outboundForecast(h)).free) : null;
      }
      b.peak=Math.max(b.peak,peak);
      b.last={time:s.time,hiveId,workPerPort:peak};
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
    function project(hub,ignore,order=hub.queue,proposals=[],stress=0) {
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
      if (stress) {
        // Deterministic sensitivity scenario, not synthetic physical
        // arrivals: varying relative ETA and work of future reservations.
        // The nominal ledger and actual docking rules stay unchanged.
        const scale=Math.min(3,Math.max(1,e.predictive.etaErrorTotal/
          Math.max(1,e.predictive.used)));
        for (let i=0;i<inbound.length;i++) {
          const item=inbound[i],offset=(item.id+stress)%3;
          inbound[i]={...item,arrival:item.arrival+scale*offset/2,
            work:item.work>0 ? item.work+offset/6 : 0};
        }
      }
      inbound.sort((a,b)=>a.arrival-b.arrival || a.id-b.id);
      for (const item of inbound) append(item.id,item.arrival,item.work);
      return {free,done};
    }

    function forecast(hub,ignore,order=hub.queue) { return project(hub,ignore,order).free; }

    // Known outbound work is not a reservation: estimate the return of
    // each already committed ordinary carrier to its currently claimed
    // home (or closure promise). Account for the cohort's shared release
    // time, remaining actual itinerary, loading and in-progress preflight.
    // The real return is free to choose a different safe hub and route.
    function outboundForecast(hub) {
      if (!s.adaptiveFleet || s.mesh?.split || s.net.blackout ||
          !hub.online || !s.operation.parallel) return [];
      const now=Math.round(s.time*30), tick=t=>Math.max(now,Math.ceil(t*30-1e-9));
      const forecasts=[];
      for (const c of s.operation.parallel.cohorts.values()) {
        const members=c.members.map(robot).filter(d=>d.role==='carrier' && d.target && d.slot &&
          d.state!=='returning' && d.leg!=='pickup' && !d.scoutTopup && !d.rescueTopup &&
          (['loading','flight','drop','done'].includes(d.state) || d.preflight));
        if (!members.length || !members.some(d=>(d.diversionHubId ?? d.hubId)===hub.id)) continue;
        let loading=tick(c.loadingUntil ?? s.time);
        for (const d of members) {
          if (!d.preflight) continue;
          const station=s.hubs[d.hubId-1];
          const ready=station?.online && project(station).done.get(d.id);
          // Active dock finishes are not in project.done (its initial
          // clocks already account for those sessions).
          const work=d.state==='charging' ? duration(d.chargeGoal-d.battery,rate) : ready;
          if (Number.isFinite(work)) loading=Math.max(loading,tick(s.time+work+2));
          else loading=Infinity;
        }
        const entries=[];
        let release=now;
        for (const d of members) {
          const task=s.tasks[d.taskId-1] ?? (d.state==='done' ? s.tasks.find(t=>t.owner===d.id &&
            t.wave===c.id && t.status==='delivered') : null);
          if (!task || task.owner!==d.id || task.transfers || !['loading','flight','drop','delivered'].includes(task.status)) continue;
          const load=d.state==='loading'||d.preflight;
          let arrival=now, cost=0;
          const drop=d.state==='done' ? 0 : d.state==='drop' ? Math.max(0,1-d.progress) : 1;
          if (d.state==='flight' || load) {
            const plan=d.itinerary;
            if (!load && plan?.phase==='flight' && plan.leg===d.leg && plan.goal===d.slot) {
              arrival=Math.max(now,plan.arrival);
              cost=remaining(plan,now);
            } else if (load && !Number.isFinite(loading)) continue;
            else {
              const out=quote(s,d,d.slot,load ? loading : now);
              arrival=out.arrival; cost=out.cost;
            }
          }
          if (!Number.isFinite(arrival) || !Number.isFinite(cost)) continue;
          const delivered=arrival+Math.ceil(30*(2+(d.id%5)*.25)*drop-1e-9);
          release=Math.max(release,delivered);
          entries.push({d,delivered,cost:cost+drop,departure:d.preflight ? Math.max(d.battery,d.chargeGoal) : d.battery});
        }
        for (const {d,cost,departure} of entries) {
          if ((d.diversionHubId ?? d.hubId)!==hub.id) continue;
          const home=d.diversionHome ?? d.home;
          const back=quote(s,d.slot,home,release);
          if (!Number.isFinite(back.cost)) continue;
          // If even the current home is no longer reachable, do not invent
          // a different route or an appointment to an uncertain destination.
          const battery=departure-cost-back.cost;
          if (battery<s.net.reserve-1e-9) continue;
          forecasts.push({id:d.id,arrival:Math.max(0,back.arrival/30-s.time),
            work:duration(goal(home)-battery,rate)});
        }
      }
      return forecasts.sort((a,b)=>a.arrival-b.arrival||a.id-b.id);
    }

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
      // v2.3 compares against the actual v2.1 next admission (not a
      // weaker FIFO reference). Only one physical admission is changed;
      // no prospective sequence is committed and no charger is held idle.
      if (e.multiQueue) {
        const candidate=objectiveAdmission(hub,id??fifo[0],work);
        if (candidate) {
          const prior=fifo[0],m=e.multiQueue;
          fifo.splice(fifo.indexOf(candidate.id),1);
          fifo.unshift(candidate.id);
          m.accepted++;
          m.tailSaved+=candidate.tailSaved;
          m.readySaved+=candidate.readySaved;
          m.robustSaved+=candidate.robustSaved;
          m.last=log('objectiveQueue',candidate.id,{hubId:hub.id,previousRobotId:prior,
            baselineRobotId:id??prior,forecastSaved:candidate.tailSaved,
            readySaved:candidate.readySaved,robustSaved:candidate.robustSaved});
          return;
        }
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

    // Compare nominal finish time and sum of ready clocks with two bounded
    // perturbed inbound calendars. The old longest-first decision remains
    // the actual fallback. Candidate rank sampling keeps the number of
    // projections independent of fleet size (at most twelve alternatives).
    function objectiveAdmission(hub,baseline,work) {
      const fifo=hub.queue, head=id=>[id,...fifo.filter(other=>other!==id)];
      const sorted=fifo.slice().sort((a,b)=>work(a)-work(b)||a-b);
      const choices=new Set(fifo.length<=12 ? fifo : [
        ...fifo.slice(0,3),...sorted.slice(0,3),...sorted.slice(-3),
        sorted[Math.floor(sorted.length/4)],sorted[Math.floor(sorted.length/2)],
        sorted[Math.floor(3*sorted.length/4)]]);
      const evaluate=id=>{
        const order=head(id);
        const p=project(hub,undefined,order);
        const ready=[...p.done.values()].reduce((n,x)=>n+x,0);
        const tail=Math.max(0,...p.free,...p.done.values());
        const robust=[1,2].map(k=>{
          const q=project(hub,undefined,order,[],k);
          return Math.max(0,...q.free,...q.done.values());
        });
        return {tail,ready,robust};
      };
      const before=evaluate(baseline),m=e.multiQueue;
      let best=null;
      for (const id of choices) {
        if (id===baseline) continue;
        m.evaluated++;
        const after=evaluate(id);
        if (after.tail>before.tail+1e-8||after.ready>before.ready+1e-8||
            after.robust.some((v,i)=>v>before.robust[i]+1e-8)) continue;
        const tailSaved=Math.max(0,before.tail-after.tail);
        const readySaved=Math.max(0,before.ready-after.ready);
        const robustSaved=Math.max(0,Math.max(...before.robust)-Math.max(...after.robust));
        if (tailSaved<1/30-1e-8&&readySaved<.5&&robustSaved<1/30-1e-8) continue;
        const score=tailSaved+robustSaved+.05*readySaved/fifo.length;
        if (!best||score>best.score+1e-8||Math.abs(score-best.score)<=1e-8&&id<best.id)
          best={id,score,tailSaved,readySaved,robustSaved};
      }
      return best;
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
      const arrivals=group.map(d=>{
        const p=d.relocating && d.itinerary;
        // A committed empty transfer already owns a timed itinerary. Its
        // appointment includes the real staging delay and chosen layer.
        return {d,flight:p?.goal===d.home && p.phase==='returning' ?
          {arrival:p.arrival,seconds:Math.max(0,p.arrival/30-s.time),
            cost:remaining(p,Math.round(s.time*30))} : quote(s,d,d.home)};
      })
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
      if (e.balance) sample(true);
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
