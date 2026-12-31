// Optional wave sizing, cross-hive proposals and return pad priorities.
// Only acknowledged work and connected, idle carriers enter a proposal.
(function () {
  'use strict';
  const auction = typeof module!=='undefined' && module.exports
    ? require('./auction.js') : globalThis.HiveAuction;
  const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);

  function attach(op) {
    op.dispatch = {waves:0,adjusted:0,lastSize:0,peak:0,unique:0,
      reason:null,shared:0,lastShare:null};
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

  // Compare offers for the exact same tickets and landing slots. No task
  // changes owner until the winning proposal is committed by discovery.
  function choose(s,available,jobs,slots,initial) {
    if (s.mesh.split || !s.discovery.wave || available.length===jobs.length) return initial;
    const team = volunteers(s,available,jobs);
    const prior = new Map(initial.map(o=>[o.taskId,s.drones[o.robotId-1]]));
    const ids = new Set(initial.map(o=>o.robotId));
    if (team.every(d=>ids.has(d.id))) return initial;
    const alternative = auction.allocate(team,slots);
    const length = offers=>offers.reduce((n,o)=>
      n+distance(s.drones[o.robotId-1],s.tasks[o.taskId-1].slot),0);
    if (length(alternative)>=length(initial)-1e-8) return initial;
    for (const {robotId,taskId,bids} of alternative) {
      const from = prior.get(taskId), d = s.drones[robotId-1];
      if (from.hubId===d.hubId) continue;
      const m = s.operation.dispatch;
      m.shared++;
      m.lastShare = {type:'dispatchShare',time:s.time,robotId,taskId,bids,
        target:s.tasks[taskId-1].target,from:from.id,hubId:d.hubId,
        previousHubId:from.hubId,wave:s.discovery.wave+1};
      s.events.push(m.lastShare);
    }
    return alternative;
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
