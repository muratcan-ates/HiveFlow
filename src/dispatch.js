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

  function attach(op,predictive=false) {
    op.dispatch = {waves:0,adjusted:0,lastSize:0,peak:0,unique:0,
      reason:null,shared:0,lastShare:null};
    if (predictive) op.dispatch.predictive={evaluated:0,accepted:0,readySaved:0,energySaved:0,last:null};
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

  // Compare offers for the exact same tickets and landing slots. No task
  // changes owner until the winning proposal is committed by discovery.
  function choose(s,available,jobs,slots,initial) {
    if (s.mesh.split || !s.discovery.wave || available.length===jobs.length) return initial;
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
    winning=predictiveChoose(s,available,slots,winning);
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
