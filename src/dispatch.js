// Optional wave sizing, cross-hive proposals and return pad priorities.
// Only acknowledged work and connected, idle carriers enter a proposal.
(function () {
  'use strict';
  const auction = typeof module!=='undefined' && module.exports
    ? require('./auction.js') : globalThis.HiveAuction;
  const {quote}=typeof module!=='undefined' && module.exports
    ? require('./traffic.js') : globalThis.HiveTraffic;
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const HZ=30,LOAD_TIME=2,EPS=1e-8;
  const chargeTime=(points,rate)=>Math.max(0,Math.ceil(points*HZ/rate-1e-9))/HZ;

  function attach(op,predictive=false,adaptiveFleet=false,multiObjective=false,chargeBalance=false) {
    op.dispatch = {waves:0,adjusted:0,lastSize:0,peak:0,unique:0,
      reason:null,shared:0,lastShare:null};
    if (predictive) op.dispatch.predictive={evaluated:0,accepted:0,readySaved:0,energySaved:0,last:null};
    if (adaptiveFleet) op.dispatch.fleet={evaluated:0,accepted:0,readySaved:0,energySaved:0,last:null};
    if (multiObjective) op.dispatch.multi={evaluated:0,accepted:0,readySaved:0,energySaved:0,robustSaved:0,last:null};
    if (chargeBalance) op.dispatch.balance={evaluated:0,accepted:0,readySaved:0,energySaved:0,loadSaved:0,last:null};
  }

  // Use the original first departure while the initial reports settle.
  // Then spread the known backlog over the minimum number of waves at
  // this capacity. Never delay a small ready crew to wait for a charger.
  function size(s,available) {
    const cap = s.discovery.waveSize;
    if (!s.discovery.wave) return Math.min(available,cap);
    const jobs = s.zones.reduce((n,z)=>n+z.waiting,0);
    return Math.min(available,Math.ceil(jobs/Math.max(1,Math.ceil(jobs/cap))));
  }

  function record(s,amount,limit) {
    const m = s.operation.dispatch;
    m.waves++;
    m.lastSize = amount;
    m.peak = Math.max(m.peak,amount);
    m.reason = s.mesh.split ? 'local' : amount<limit ? 'balanced' : 'capacity';
    if (m.reason==='balanced') m.adjusted++;
  }

  // Give unused carriers their first sortie before reusing a volunteer.
  // With multiple unused pools, interleave their nearest members by
  // fractional rank so a distant hive is not left alone for a whole wave.
  function volunteers(s,available,jobs) {
    const count = jobs.length;
    const sectors = s.zones.filter(z=>jobs.some(t=>t.target===z.id));
    const nearest = new Map(available.map(d=>[d,Math.min(...sectors.map(z=>distance(d,z)))]));
    const fresh = available.filter(d=>!d.sorties);
    const near = (a,b)=>nearest.get(a)-nearest.get(b) || b.battery-a.battery || a.id-b.id;
    if (fresh.length<=count) {
      // Limit the advantage of a short route to one extra sortie.
      const rank = d=>Math.ceil(d.sorties/2);
      return available.slice().sort((a,b)=>rank(a)-rank(b) || near(a,b)).slice(0,count);
    }
    const rank = new Map();
    for (const h of s.hubs) {
      const pool = fresh.filter(d=>d.hubId===h.id).sort(near);
      pool.forEach((d,i)=>rank.set(d,(i+.5)/pool.length));
    }
    return fresh.sort((a,b)=>rank.get(a)-rank.get(b) || near(a,b)).slice(0,count);
  }

  function minPort(free) {
    return free.indexOf(Math.min(...free));
  }

  // Compare the exact reported ticket/landing-slot set. The return forecast
  // deliberately uses each carrier's currently reserved home. A real
  // return may be redirected once the delivery finishes, and the traffic
  // controller must still reserve both flights at execution time.
  function forecast(s,offers) {
    const rate=s.operation.rate;
    const ledgers=new Map(s.hubs.filter(h=>h.online).map(h=>[h.id,s.energy.calendar(h).slice()]));
    const entries=offers.map(o=>{
      const d=s.drones[o.robotId-1], task=s.tasks[o.taskId-1];
      return {d,task,required:s.energy.required(d,task.slot)};
    }).sort((a,b)=>a.d.id-b.d.id);
    let preflight=LOAD_TIME;
    for (const e of entries) {
      const {d,required}=e, free=ledgers.get(d.hubId);
      if (!free?.length || !Number.isFinite(required)) return null;
      const work=chargeTime(required-d.battery,rate);
      if (work>0) {
        const i=minPort(free);
        free[i]+=work;
        preflight=Math.max(preflight,free[i]+LOAD_TIME);
      }
      e.departure=Math.max(d.battery,required);
    }
    const start=Math.round(s.time*HZ)+Math.ceil(preflight*HZ-1e-9);
    let delivery=0, energy=0;
    const sectors=new Map();
    for (const e of entries) {
      const out=quote(s,e.d,e.task.slot,start);
      if (!Number.isFinite(out.cost)) return null;
      const finish=out.arrival+Math.ceil(HZ*(2+(e.d.id%5)*.25));
      e.out=out.cost+1;
      delivery=Math.max(delivery,finish);
      sectors.set(e.task.target,Math.max(sectors.get(e.task.target)||0,finish));
    }
    // A cohort cannot begin its return before all its current capsules
    // are delivered. This includes the time that the last capsule spends
    // descending and unloading. Queue projections are only snapshots.
    for (const e of entries) {
      const back=quote(s,e.task.slot,e.d.home,delivery);
      if (!Number.isFinite(back.cost)) return null;
      const used=e.out+back.cost, after=e.departure-used;
      if (after<s.net.reserve-EPS) return null;
      e.eta=back.arrival/HZ-s.time;
      e.work=chargeTime(s.energy.goal(e.d.home)-after,rate);
      energy+=used;
    }
    const queues=[...ledgers.values()].flat();
    let ready=Math.max(0,...queues);
    for (const e of entries.sort((a,b)=>a.eta-b.eta || a.d.id-b.d.id)) {
      const free=ledgers.get(e.d.hubId),i=minPort(free);
      if (e.work>0) {
        free[i]=Math.max(free[i],e.eta)+e.work;
        ready=Math.max(ready,free[i]);
      } else ready=Math.max(ready,e.eta);
    }
    return {ready,energy,preflight,delivery:delivery/HZ-s.time,
      medical:sectors.has('A') ? sectors.get('A')/HZ-s.time : 0};
  }

  // Cheap ranking of ready candidates first: weighted over the actual slots,
  // estimate the return battery deficit as well as out/home distance.
  // Exact bounded forecasts are performed only for the chosen crew, not for
  // every standby robot-task pair on a large fleet.
  function forecastCrew(s,available,slots,count) {
    const rate=s.operation.rate;
    const ranked=available.map(d=>{
      let score=0;
      const goal=s.energy.goal(d.home);
      for (const slot of slots) {
        const path=distance(d,slot)+distance(slot,d.home);
        // The estimate is deliberately simple; final comparison includes
        // real routes, timing, reserve, drop and charging appointments.
        const work=Math.max(0,goal-d.battery+path/24+11);
        const preflight=Math.max(0,s.net.reserve+path/24+14-d.battery);
        score+=path/36+(work+preflight)/rate;
      }
      return {d,score:score/slots.length};
    });
    ranked.sort((a,b)=>a.d.sorties-b.d.sorties || a.score-b.score || b.d.battery-a.d.battery || a.d.id-b.d.id);
    return ranked.slice(0,count).map(x=>x.d);
  }

  // Only the acknowledged tail may be reconsidered, while the initial
  // wave and isolated queues use the original publication and authority
  // rules. A changed crew must preserve participation fairness. Selection
  // never changes existing assignments, capacity or landing slots.
  function predictiveChoose(s,available,slots,baseline) {
    const m=s.operation.dispatch?.predictive;
    if (!m || !s.predictiveCharging || !s.energy || s.mesh.split || s.net.blackout ||
        s.discovery.wave<s.hubs.filter(h=>h.online).length ||
        slots.length+s.zones.reduce((n,z)=>n+z.waiting,0)>s.discovery.waveSize ||
        available.length<=slots.length) return baseline;
    const crew=forecastCrew(s,available,slots,slots.length);
    const ids=new Set(baseline.map(o=>o.robotId));
    if (crew.every(d=>ids.has(d.id))) return baseline;
    const beforeFresh=baseline.filter(o=>!s.drones[o.robotId-1].sorties).length;
    const beforeSorties=baseline.reduce((n,o)=>n+s.drones[o.robotId-1].sorties,0);
    if (crew.filter(d=>!d.sorties).length<beforeFresh ||
        crew.reduce((n,d)=>n+d.sorties,0)>beforeSorties) return baseline;
    m.evaluated++;
    const candidate=auction.allocate(crew,slots),before=forecast(s,baseline),after=forecast(s,candidate);
    if (!before || !after || after.ready>=before.ready-0.25 ||
        after.energy>before.energy+EPS || after.preflight>before.preflight+EPS ||
        after.delivery>before.delivery+EPS || after.medical>before.medical+EPS) return baseline;
    m.accepted++;
    m.readySaved+=before.ready-after.ready;
    m.energySaved+=Math.max(0,before.energy-after.energy);
    const hub=crew.every(d=>d.hubId===crew[0].hubId) ? crew[0].hubId : null;
    m.last={type:'predictiveDispatch',time:s.time,wave:s.discovery.wave+1,hubId:hub,robotId:null,
      taskId:null,target:null,from:null,bids:0,beforeReady:before.ready,afterReady:after.ready,
      beforeEnergy:before.energy,afterEnergy:after.energy,amount:crew.length};
    s.events.push(m.last);
    return candidate;
  }

  // Exact cohort projection including existing docks/queue, inbound
  // appointments, and the expected returns of already assigned outbound
  // carriers. Preflight is a separate charging job at time zero, not
  // incorrectly appended after every future arrival. No live seats change.
  function fleetForecast(s,offers,known,stress=false) {
    const rate=s.operation.rate;
    const entries=offers.map(o=>{
      const d=s.drones[o.robotId-1],task=s.tasks[o.taskId-1];
      return {d,task,required:s.energy.required(d,task.slot)};
    }).sort((a,b)=>a.d.id-b.d.id);
    // A fixed delayed/slow-charge scenario, not another live simulation or
    // access to hidden future work. The scenario shifts the wind phase and
    // re-quotes both legs. Committed arrivals are copied, never modified.
    const slow=work=>stress ? Math.ceil(work*1.05*HZ-1e-9)/HZ : work;
    const wait=stress ? 2 : 0;
    const ledgers=[...known.values()].map(({hub,outbound})=>({hub,
      outbound:stress ? outbound.map(j=>({...j,arrival:j.arrival+wait,work:slow(j.work)})) : outbound,
      pre:[],returns:[]}));
    let charge=0;
    const find=id=>ledgers.find(x=>x.hub.id===id);
    for (const e of entries) {
      const {d,required}=e, l=find(d.hubId);
      if (!l || !Number.isFinite(required)) return null;
      const work=slow(chargeTime(required-d.battery,rate));
      charge+=work;
      if (work>0) l.pre.push({id:d.id,arrival:0,work});
      e.departure=Math.max(d.battery,required);
    }
    let preflight=LOAD_TIME;
    for (const l of ledgers) {
      if (!l.pre.length) continue;
      const p=s.energy.project(l.hub,undefined,l.hub.queue,[...l.outbound,...l.pre],stress ? 1 : 0);
      for (const job of l.pre) {
        const done=p.done.get(job.id);
        if (!Number.isFinite(done)) return null;
        preflight=Math.max(preflight,done+LOAD_TIME);
      }
    }
    const start=Math.round(s.time*HZ)+Math.ceil((preflight+wait)*HZ-1e-9);
    let delivery=0,medical=0,energy=0;
    const medicalTimes=new Map();
    for (const e of entries) {
      const out=quote(s,e.d,e.task.slot,start);
      if (!Number.isFinite(out.cost)) return null;
      const finish=out.arrival+Math.ceil(HZ*(2+(e.d.id%5)*.25));
      e.out=out.cost+1;
      delivery=Math.max(delivery,finish);
      if (e.task.target==='A') {
        medical=Math.max(medical,finish);
        medicalTimes.set(e.task.id,finish);
      }
    }
    for (const e of entries) {
      const back=quote(s,e.task.slot,e.d.home,delivery+wait*HZ);
      if (!Number.isFinite(back.cost)) return null;
      const used=e.out+back.cost,after=e.departure-used;
      if (after<s.net.reserve+3-EPS) return null;
      energy+=used;
      const work=slow(chargeTime(s.energy.goal(e.d.home)-after,rate));
      charge+=work;
      find(e.d.hubId).returns.push({id:e.d.id,arrival:back.arrival/HZ-s.time,work});
    }
    let ready=0,totalReady=0,load=0;
    for (const l of ledgers) {
      const p=s.energy.project(l.hub,undefined,l.hub.queue,[...l.outbound,...l.pre,...l.returns],stress ? 1 : 0);
      // The cohort contributes physical charging work, not elapsed idle
      // time. Normalize by actual ports to compare incremental workload.
      load=Math.max(load,[...l.pre,...l.returns].reduce((sum,j)=>sum+j.work,0)/l.hub.ports);
      const knownReady=Math.max(0,...p.free,...p.done.values());
      ready=Math.max(ready,knownReady);
      for (const job of l.returns) {
        const done=p.done.get(job.id);
        if (!Number.isFinite(done)) return null;
        totalReady+=done;
      }
    }
    return {ready,totalReady,energy,charge,load,preflight,medicalTimes,delivery:delivery/HZ-s.time,
      medical:medical ? medical/HZ-s.time : 0};
  }

  // A second bounded proposal considers the actual landing slots one at a
  // time instead of averaging every carrier over every slot. Long routes
  // are considered first. The existing auction still chooses final matching
  // and counts bids; the proposal cannot invent workers or landing space.
  function slotCrew(s,available,slots,count) {
    const remaining=available.map(d=>({d,goal:s.energy.goal(d.home)}));
    const center=available.reduce((p,d)=>({x:p.x+d.x/available.length,y:p.y+d.y/available.length}),{x:0,y:0});
    const ordered=slots.slice().sort((a,b)=>distance(b,center)-distance(a,center) || a.id-b.id);
    const crew=[];
    for (const slot of ordered) {
      let best=-1,score=Infinity;
      for (let i=0;i<remaining.length;i++) {
        const {d,goal}=remaining[i];
        if (best>=0 && d.sorties>remaining[best].d.sorties) continue;
        const path=distance(d,slot)+distance(slot,d.home);
        const charge=Math.max(0,goal-d.battery+path/24+11);
        const pre=Math.max(0,s.net.reserve+path/24+14-d.battery);
        const cost=path/36+(charge+2*pre)/s.operation.rate;
        if (best<0 || d.sorties<remaining[best].d.sorties || cost<score-EPS ||
            Math.abs(cost-score)<=EPS && d.id<remaining[best].d.id) {
          best=i; score=cost;
        }
      }
      if (best<0) return [];
      crew.push(remaining.splice(best,1)[0].d);
    }
    return crew.length===count ? crew : [];
  }

  // New proposals must not replace a fresh carrier with a used carrier,
  // increase the maximum number of prior sorties, or change local cohort
  // membership across hives. Compare actual ids rather than a global rank.
  function fairCrew(baseline,crew) {
    if (crew.length!==baseline.length) return false;
    const profile=robots=>robots.reduce((m,d)=>{
      const ranks=m.get(d.hubId)||[];
      ranks.push(d.sorties);
      m.set(d.hubId,ranks);
      return m;
    },new Map());
    const before=profile(baseline),after=profile(crew);
    return before.size===after.size && [...before].every(([hub,ranks])=>{
      const next=after.get(hub);
      if (!next || next.length!==ranks.length) return false;
      ranks.sort((a,b)=>b-a); next.sort((a,b)=>b-a);
      return next.every((n,i)=>n<=ranks[i]);
    });
  }

  function fleetChoose(s,available,slots,baseline) {
    const m=s.operation.dispatch?.fleet;
    if (!m || !s.adaptiveFleet || !s.energy?.project || !s.energy?.outboundForecast ||
        s.mesh.split || s.net.blackout || !s.hubs.every(h=>h.online) ||
        s.discovery.wave<s.hubs.length || available.length<=slots.length) return baseline;
    // Actual launch transactions concern one hive at a time. Do not read
    // unrevealed tasks or change corresponding tasks/slots/capacity.
    const beforeCrew=baseline.map(o=>s.drones[o.robotId-1]);
    const ids=robots=>robots.map(d=>d.id).sort((a,b)=>a-b).join(',');
    const seen=new Set([ids(beforeCrew)]);
    const crews=[];
    for (const crew of [forecastCrew(s,available,slots,slots.length),slotCrew(s,available,slots,slots.length)]) {
      const key=ids(crew);
      if (!seen.has(key) && fairCrew(beforeCrew,crew)) {
        seen.add(key); crews.push(crew);
      }
    }
    if (!crews.length) return baseline;
    const known=new Map([...new Set(beforeCrew.map(d=>d.hubId))].map(id=>{
      const hub=s.hubs.find(h=>h.id===id);
      return [id,{hub,outbound:s.energy.outboundForecast(hub)}];
    }));
    const before=fleetForecast(s,baseline,known);
    if (!before) return baseline;
    let selected=null;
    for (const crew of crews) {
      m.evaluated++;
      const offers=auction.allocate(crew,slots),after=fleetForecast(s,offers,known);
      if (!after || after.ready>=before.ready-0.25 || after.totalReady>before.totalReady+EPS ||
          after.energy>before.energy+EPS || after.preflight>before.preflight+EPS ||
          after.delivery>before.delivery+EPS || after.medical>before.medical+EPS) continue;
      if (!selected || after.ready<selected.after.ready-EPS ||
          Math.abs(after.ready-selected.after.ready)<=EPS && after.energy<selected.after.energy-EPS) {
        selected={crew,offers,after};
      }
    }
    if (!selected) return baseline;
    const {crew,offers,after}=selected;
    m.accepted++;
    m.readySaved+=before.ready-after.ready;
    m.energySaved+=Math.max(0,before.energy-after.energy);
    const hub=crew.every(d=>d.hubId===crew[0].hubId) ? crew[0].hubId : null;
    m.last={type:'fleetDispatch',time:s.time,wave:s.discovery.wave+1,hubId:hub,robotId:null,
      taskId:null,target:null,from:null,bids:0,beforeReady:before.ready,afterReady:after.ready,
      beforeEnergy:before.energy,afterEnergy:after.energy,amount:crew.length};
    s.events.push(m.last);
    return offers;
  }

  // Rank at most two candidate families cheaply. Route quotes (including
  // weather, altitude and reserve) and charger queue projections are
  // deliberately reserved for the finalists. Same-hive standby replacement
  // cannot increase a carrier's prior sorties or displace a fresher member.
  function objectiveCandidates(s,available,slots,baseline) {
    const rate=s.operation.rate;
    const goals=new Map(available.map(d=>[d.id,s.energy.goal(d.home)]));
    const estimate=(d,slot)=>{
      const out=distance(d,slot),back=distance(slot,d.home),path=out+back;
      const use=path/24+1;
      const pre=Math.max(0,s.net.reserve+use+3-d.battery)/rate;
      const charge=Math.max(0,goals.get(d.id)-Math.max(d.battery,s.net.reserve+use+3)+use)/rate;
      const delivery=out/36+2+(d.id%5)*.25;
      return {delivery,turn:delivery+back/36+pre+charge,work:pre+charge};
    };
    const entries=baseline.map(o=>{
      const d=s.drones[o.robotId-1],task=s.tasks[o.taskId-1];
      return {o,d,task,estimate:estimate(d,task.slot)};
    });
    const pairScore=(a,b)=>Math.max(a.delivery,b.delivery)+Math.max(a.turn,b.turn)+a.work+b.work;
    let exchange=null,swapGain=EPS;
    for (let i=0;i<entries.length;i++) for (let j=0;j<i;j++) {
      const a=entries[i],b=entries[j];
      if (a.d.hubId!==b.d.hubId) continue;
      const gain=pairScore(a.estimate,b.estimate)-
        pairScore(estimate(a.d,b.task.slot),estimate(b.d,a.task.slot));
      if (gain>swapGain) { exchange=[i,j];swapGain=gain; }
    }
    const candidates=[];
    if (exchange) {
      const [i,j]=exchange,a=baseline[i],b=baseline[j],offers=baseline.slice();
      // Bid counts belong to the ticket, not its carrier, as in the auction.
      offers[i]={...a,taskId:b.taskId,bids:b.bids};
      offers[j]={...b,taskId:a.taskId,bids:a.bids};
      candidates.push({offers,strategy:'exchange'});
    }
    const crewIds=new Set(entries.map(e=>e.d.id));
    const standbys=available.filter(d=>!crewIds.has(d.id));
    let replacement=null,replaceGain=EPS;
    for (let i=0;i<entries.length;i++) {
      const e=entries[i];
      for (const d of standbys) {
        if (d.hubId!==e.d.hubId || d.sorties>e.d.sorties) continue;
        const q=estimate(d,e.task.slot);
        const gain=(e.estimate.delivery+e.estimate.turn+e.estimate.work)-(q.delivery+q.turn+q.work);
        if (gain>replaceGain) { replacement={i,d};replaceGain=gain; }
      }
    }
    if (replacement) {
      const crew=entries.map((e,i)=>i===replacement.i ? replacement.d : e.d);
      if (fairCrew(entries.map(e=>e.d),crew)) {
        candidates.push({offers:auction.allocate(crew,slots),strategy:'standby'});
      }
    }
    return candidates;
  }

  // Strict non-regression on nominal and stressed objectives, including
  // per-sector medical delivery time. Equal worst-hub ready horizon is no
  // longer a reason to reject an energy/charge improvement. This happens
  // when today's cohort does not control the furthest committed arrival.
  const objectives=['ready','totalReady','energy','charge','preflight','delivery','medical'];
  const noWorse=(before,after)=>after && objectives.every(k=>after[k]<=before[k]+EPS) &&
    [...before.medicalTimes].every(([id,finish])=>after.medicalTimes.get(id)<=finish);
  const meaningful=(before,after)=>before.ready-after.ready>=.25 ||
    before.totalReady-after.totalReady>=.25 || before.energy-after.energy>=.1 ||
    before.charge-after.charge>=.25 || before.delivery-after.delivery>=.25;

  function objectiveChoose(s,available,slots,baseline) {
    const m=s.operation.dispatch?.multi;
    if (!m || !s.multiObjective || !s.energy?.project || !s.energy?.outboundForecast ||
        s.mesh.split || s.net.blackout || !s.hubs.every(h=>h.online) ||
        s.discovery.wave<s.hubs.length || s.tasks.length!==s.operation.target ||
        s.net.pending || s.net.reservations?.size || s.net.requests?.size) return baseline;
    // Whole mission guard: do not alter earlier waves whose future demand
    // could invalidate local improvements. Only the last unassigned jobs
    // may use the experimental richer dispatch (new demand reopens the gate).
    const selectedIds=new Set(baseline.map(o=>o.taskId));
    if (!s.tasks.every(t=>['loading','flight','drop','delivered'].includes(t.status) ||
        t.status==='waiting' && selectedIds.has(t.id))) return baseline;
    const candidates=objectiveCandidates(s,available,slots,baseline);
    if (!candidates.length) return baseline;
    const known=new Map([...new Set(baseline.map(o=>s.drones[o.robotId-1].hubId))].map(id=>{
      const hub=s.hubs.find(h=>h.id===id);
      return [id,{hub,outbound:s.energy.outboundForecast(hub)}];
    }));
    const before=fleetForecast(s,baseline,known);
    if (!before) return baseline;
    let robust=null,selected=null;
    // Rank improvements in seconds-equivalent units without sacrificing any
    // existing objective. Both nominal and stress save metrics enter rank.
    const score=(after,stress)=>after.ready+after.totalReady/baseline.length+
      after.energy/s.operation.rate+after.charge/baseline.length+after.delivery+stress.ready+
      stress.totalReady/baseline.length;
    for (const {offers,strategy} of candidates) {
      m.evaluated++;
      const after=fleetForecast(s,offers,known);
      if (!noWorse(before,after)) continue;
      robust=robust || fleetForecast(s,baseline,known,true);
      if (!robust) return baseline;
      const stress=fleetForecast(s,offers,known,true);
      if (!noWorse(robust,stress) || (!meaningful(before,after) && !meaningful(robust,stress))) continue;
      const cost=score(after,stress);
      if (!selected || cost<selected.cost-EPS) selected={offers,strategy,after,stress,cost};
    }
    if (!selected) return baseline;
    const {offers,strategy,after,stress}=selected;
    m.accepted++;
    m.readySaved+=Math.max(0,before.ready-after.ready);
    m.energySaved+=Math.max(0,before.energy-after.energy);
    m.robustSaved+=Math.max(0,robust.ready-stress.ready);
    const crew=offers.map(o=>s.drones[o.robotId-1]);
    const hub=crew.every(d=>d.hubId===crew[0].hubId) ? crew[0].hubId : null;
    m.last={type:'objectiveDispatch',time:s.time,wave:s.discovery.wave+1,hubId:hub,robotId:null,
      taskId:null,target:null,from:null,bids:0,beforeReady:before.ready,afterReady:after.ready,
      beforeEnergy:before.energy,afterEnergy:after.energy,beforeRobust:robust.ready,
      afterRobust:stress.ready,beforeCharge:before.charge,afterCharge:after.charge,strategy,
      amount:crew.length};
    s.events.push(m.last);
    return offers;
  }

  // A rectangular deterministic assignment: one row per ticket and one
  // column per available carrier. Uses only inexpensive geometric costs;
  // the final offers still pass exact two-scenario route/queue forecasts.
  // Time O(tickets² * available); storage O(tickets * available).
  function minAssignment(cost) {
    const n=cost.length,m=cost[0]?.length || 0;
    if (!n || n>m) return [];
    const u=Array(n+1).fill(0),v=Array(m+1).fill(0),p=Array(m+1).fill(0),way=Array(m+1).fill(0);
    for (let i=1;i<=n;i++) {
      p[0]=i;
      const used=Array(m+1).fill(false),min=Array(m+1).fill(Infinity);
      let j0=0;
      do {
        used[j0]=true;
        const i0=p[j0];
        let delta=Infinity,j1=0;
        for (let j=1;j<=m;j++) {
          if (used[j]) continue;
          const cur=cost[i0-1][j-1]-u[i0]-v[j];
          if (cur<min[j]-EPS) { min[j]=cur;way[j]=j0; }
          if (min[j]<delta-EPS) { delta=min[j];j1=j; }
        }
        if (!Number.isFinite(delta)) return [];
        for (let j=0;j<=m;j++) {
          if (used[j]) { u[p[j]]+=delta;v[j]-=delta; }
          else min[j]-=delta;
        }
        j0=j1;
      } while(p[j0]);
      do { const j1=way[j0];p[j0]=p[j1];j0=j1; } while(j0);
    }
    const columns=Array(n);
    for (let j=1;j<=m;j++) if(p[j]) columns[p[j]-1]=j-1;
    return columns;
  }

  // Joint crew and ticket matching increases the search radius compared
  // to one standby substitution or pair exchange. Preserve every ticket's
  // baseline hive and the sortie histogram, and do not add extra launches.
  function balanceCandidates(s,available,slots,baseline,known) {
    const prior=baseline.map(o=>s.drones[o.robotId-1]);
    const groups=new Map();
    for(const offer of baseline) {
      const hubId=s.drones[offer.robotId-1].hubId;
      const group=groups.get(hubId)||[];
      group.push({offer,task:s.tasks[offer.taskId-1]});
      groups.set(hubId,group);
    }
    const seen=new Set([baseline.map(o=>o.robotId+':'+o.taskId).sort().join(',')]);
    const proposals=[];
    for (const strategy of ['joint-load','joint-cycle']) {
      const offers=[];
      for (const [hubId,entries] of groups) {
        const pool=available.filter(d=>d.hubId===hubId).sort((a,b)=>a.id-b.id);
        if (pool.length<entries.length) return proposals;
        const {hub,outbound}=known.get(hubId);
        if (!hub.ports) return proposals;
        const goals=pool.map(d=>s.energy.goal(d.home));
        const projected=s.energy.project(hub,undefined,hub.queue,outbound);
        const pressure=1+Math.min(3,Math.max(0,...projected.free)/45);
        // Rank by participation first. The finite geometric costs are
        // seconds-equivalent; the large rank coefficient makes sorties
        // lexically dominate the proxy at the supported map scale.
        const rows=entries.slice().sort((a,b)=>a.offer.taskId-b.offer.taskId);
        const cost=rows.map(({task})=>pool.map((d,i)=>{
          const out=distance(d,task.slot),back=distance(d.home,task.slot),path=out+back;
          const use=path/24+11;
          const pre=Math.max(0,s.net.reserve+use+3-d.battery)/s.operation.rate;
          const work=Math.max(0,goals[i]-Math.max(d.battery,s.net.reserve+use+3)+use)/s.operation.rate;
          const delivery=out/36+pre+2+(d.id%5)*.25;
          const service=pressure*(pre+work)/hub.ports;
          return d.sorties*1e6+service+(strategy==='joint-load' ?
            .12*(delivery+back/36) : delivery+back/36+pre+.2*work);
        }));
        const assignment=minAssignment(cost);
        if (assignment.length!==rows.length) return proposals;
        for(let i=0;i<rows.length;i++) offers.push({robotId:pool[assignment[i]].id,taskId:rows[i].offer.taskId});
      }
      const crew=offers.map(o=>s.drones[o.robotId-1]);
      if (!fairCrew(prior,crew)) continue;
      const key=offers.map(o=>o.robotId+':'+o.taskId).sort().join(',');
      if(seen.has(key)) continue;
      seen.add(key);
      // Preserve genuine proposal counts from the auction for this exact
      // chosen crew. Joint matching is a post-auction local assignment.
      const bids=new Map(auction.allocate(crew,slots).map(o=>[o.taskId,o.bids]));
      proposals.push({strategy,offers:offers.map(o=>({...o,bids:bids.get(o.taskId)}))
        .sort((a,b)=>a.robotId-b.robotId)});
    }
    return proposals;
  }

  function balanceChoose(s,available,slots,baseline) {
    const m=s.operation.dispatch?.balance;
    if (!m || !s.chargeBalance || !s.energy?.project || !s.energy?.outboundForecast ||
        s.mesh.split || s.net.blackout || !s.hubs.every(h=>h.online) ||
        s.discovery.wave<s.hubs.length || s.tasks.length!==s.operation.target ||
        s.net.pending || s.net.reservations?.size || s.net.requests?.size ||
        s.drones.some(d=>d.queue?.length)) return baseline;
    // A local queue forecast is not a proof about future waves. Restrict
    // this richer search to the final assignment with all remaining tickets
    // already acknowledged; newly revealed or recovered work disables it.
    const selectedIds=new Set(baseline.map(o=>o.taskId));
    if (!s.tasks.every(t=>['loading','flight','drop','delivered'].includes(t.status) ||
        t.status==='waiting' && selectedIds.has(t.id))) return baseline;
    const known=new Map([...new Set(baseline.map(o=>s.drones[o.robotId-1].hubId))].map(id=>{
      const hub=s.hubs.find(h=>h.id===id);
      return [id,{hub,outbound:s.energy.outboundForecast(hub)}];
    }));
    const candidates=balanceCandidates(s,available,slots,baseline,known);
    if (!candidates.length) return baseline;
    const before=fleetForecast(s,baseline,known);
    if (!before) return baseline;
    let robust=null,best=null;
    for(const {strategy,offers} of candidates) {
      m.evaluated++;
      const after=fleetForecast(s,offers,known);
      // Lower the required peak additional work per physical charging port
      // without sacrificing any of the original exact forecast objectives.
      if (!noWorse(before,after) || before.load-after.load<1/HZ-EPS) continue;
      robust=robust || fleetForecast(s,baseline,known,true);
      if (!robust) return baseline;
      const stress=fleetForecast(s,offers,known,true);
      if (!noWorse(robust,stress) || stress.load>robust.load+EPS) continue;
      const score=(before.load-after.load)+(before.ready-after.ready)+(robust.ready-stress.ready);
      if(!best || score>best.score+EPS) best={strategy,offers,after,stress,score};
    }
    if (!best) return baseline;
    const {strategy,offers,after,stress}=best;
    m.accepted++;
    m.readySaved+=Math.max(0,before.ready-after.ready);
    m.energySaved+=Math.max(0,before.energy-after.energy);
    m.loadSaved+=Math.max(0,before.load-after.load);
    m.last={type:'balanceDispatch',time:s.time,wave:s.discovery.wave+1,
      hubId:known.size===1 ? [...known.keys()][0] : null,robotId:null,
      taskId:null,target:null,from:null,bids:0,strategy,amount:offers.length,
      beforeReady:before.ready,afterReady:after.ready,beforeEnergy:before.energy,afterEnergy:after.energy,
      beforeLoad:before.load,afterLoad:after.load,beforeRobust:robust.ready,afterRobust:stress.ready};
    s.events.push(m.last);
    return offers;
  }

  // Every earlier accepted proposal remains intact, avoiding double-counting
  // or attributing an older decision to a new experimental algorithm.
  function finalChoose(s,available,slots,baseline) {
    const objective=objectiveChoose(s,available,slots,baseline);
    return objective===baseline ? balanceChoose(s,available,slots,baseline) : objective;
  }

  // Compare offers for the exact same tickets and landing slots. No task
  // changes owner until the winning proposal is committed by discovery.
  function choose(s,available,jobs,slots,initial) {
    if (s.mesh.split || !s.discovery.wave) return initial;
    if (available.length===jobs.length) return s.multiObjective || s.chargeBalance ? finalChoose(s,available,slots,initial) : initial;
    const team = volunteers(s,available,jobs);
    const prior = new Map(initial.map(o=>[o.taskId,s.drones[o.robotId-1]]));
    const ids = new Set(initial.map(o=>o.robotId));
    let winning=initial;
    if (!team.every(d=>ids.has(d.id))) {
      const alternative=auction.allocate(team,slots);
      const length=offers=>offers.reduce((n,o)=>
        n+distance(s.drones[o.robotId-1],s.tasks[o.taskId-1].slot),0);
      if (length(alternative)<length(initial)-1e-8) winning=alternative;
    }
    // A committed v2.1 tail proposal is retained; v2.2 considers otherwise
    // unchanged cohorts, avoiding two accepted decision events for one wave.
    const tail=predictiveChoose(s,available,slots,winning);
    if (tail!==winning) winning=tail;
    else {
      const fleet=fleetChoose(s,available,slots,winning);
      winning=fleet===winning ? finalChoose(s,available,slots,winning) : fleet;
    }
    if (winning===initial) return initial;
    for (const {robotId,taskId,bids} of winning) {
      const from = prior.get(taskId), d = s.drones[robotId-1];
      if (from.hubId===d.hubId) continue;
      const m = s.operation.dispatch;
      m.shared++;
      m.lastShare = {type:'dispatchShare',time:s.time,robotId,taskId,bids,
        target:s.tasks[taskId-1].target,from:from.id,hubId:d.hubId,
        previousHubId:from.hubId,wave:s.discovery.wave+1};
      s.events.push(m.lastShare);
    }
    return winning;
  }

  // Rank the existing pads by proximity to the returning cohort. Keep
  // original pad identity and all occupancy, energy and route checks.
  function returnView(s,group) {
    if (s.mesh.split) return s;
    const center = {x:0,y:0};
    for (const d of group) { center.x+=d.x; center.y+=d.y; }
    center.x/=group.length;
    center.y/=group.length;
    const near = (a,b)=>distance(a,center)-distance(b,center);
    return {...s,hubs:s.hubs.map(h=>({...h,pads:h.pads.slice().sort(near)}))};
  }

  const api = {attach,size,record,choose,returnView};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else globalThis.HiveDispatch=api;
})();
