// An opt-in loading preference. It never inspects a scout's local reading,
// a future request or the task list of another isolated hive.
(function () {
  'use strict';
  const LIMIT = 4;

  function attach(s) {
    const medical = s.zones.find(z=>z.id==='A');
    s.priority = {
      waves:0, protected:0,
      get reported() { return medical.demand; },
      get waiting() { return medical.waiting; },
      get assigned() { return medical.assigned; },
      get delivered() { return medical.delivered; },
      get first() { return medical.service?.first ?? null; },
      get last() { return medical.service?.last ?? null; },
      get by300() { return medical.service?.by300 ?? 0; },
    };
  }

  // Defer to the normal dance when no reported medical tickets are ready.
  // Water and food each earn a protected slot after four missed choices.
  // If both qualify together, serve the oldest first and the other next.
  function choose(zones,guard) {
    const medical = zones.find(z=>z.id==='A');
    if (!medical.waiting) return -1;
    let next = medical;
    for (const z of zones) {
      if (z===medical || !z.waiting || z.skips<LIMIT) continue;
      if (next===medical || z.skips>next.skips) next=z;
    }
    if (next!==medical) guard.protected++;
    for (const z of zones) {
      if (!z.waiting) continue;
      if (z!==next) z.skips++;
      else {
        z.skips=0;
        if (z.waiting===1) z.credit=0;
      }
    }
    return zones.indexOf(next);
  }

  // These are loading decisions. Failures, recoveries and actual deliveries
  // are accounted for separately in the physical task and service ledgers.
  function commit(s,jobs,guard) {
    const amount=jobs.filter(t=>t.target==='A').length;
    if (!amount && !guard.protected) return;
    if (amount) s.priority.waves++;
    s.priority.protected+=guard.protected;
    s.events.push({type:'priorityWave',time:s.time,wave:s.discovery.wave+1,
      robotId:null,taskId:null,from:null,bids:0,target:'A',amount,
      total:jobs.length,protected:guard.protected});
  }

  const api={attach,choose,commit};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else globalThis.HivePriority=api;
})();
