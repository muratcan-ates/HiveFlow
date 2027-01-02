// Optional suppression and relay selection for the delayed plan channel.
// The simulated neighbor directory exposes one-hop contacts and listening
// slots, not payloads, acknowledgements or future loss samples.
(function () {
  'use strict';

  function attach(s,c,distance,delay,cohort=()=>s.drones) {
    const stats=c.adaptive={opportunities:0,skipped:0,elections:0,switches:0,forwardedGroups:0,last:null};
    const history=new Map(), loads=new Map();
    const contact=s.drones.map(()=>({tick:-1,ids:[]}));

    // A relay can describe its own immediate neighborhood. Reuse that
    // snapshot for simultaneous requests, never across control changes.
    function neighbors(id,now) {
      const row=contact[id-1];
      if (row.tick!==now) {
        const d=s.drones[id-1];
        row.ids=[];
        for (const other of cohort(now)) if (distance(s,d,other)<=s.peers.range) row.ids.push(other.id);
        row.tick=now;
      }
      return row.ids;
    }

    function reset(id) {
      for (const row of contact) row.tick=-1;
      if (!id) {
        history.clear();
        loads.clear();
        return;
      }
      loads.delete(id);
      history.delete(id);
      for (const h of history.values()) {
        h.sent.delete(id);
        h.seen.delete(id);
        // A failed or muted bridge no longer covers its planned recipients.
        for (const [to,via] of h.bridges) {
          if (via===id) h.sent.delete(to);
          if (to===id || via===id) h.bridges.delete(to);
        }
      }
    }

    // Work is the number of intended second-hop recipients over the last
    // second. Include a new commitment before the next sender chooses.
    function load(id,now) {
      let r=loads.get(id);
      if (!r) {
        r={sum:0,jobs:[]};
        loads.set(id,r);
      }
      while (r.jobs.length && r.jobs[0].until<=now) r.sum-=r.jobs.shift().count;
      return r;
    }

    function select(d,ids,now) {
      stats.opportunities+=ids.length;
      const degree=ids.length, direct=new Set(ids);
      let h=history.get(d.id);
      if (!h || h.plan!==d.itinerary) {
        h={plan:d.itinerary,seen:new Set(),sent:new Map(),bridges:new Map(),via:null};
        history.set(d.id,h);
      }
      // Either end of the second hop can move out of range. An obsolete
      // route must not suppress a replacement, even if its relay is nearby.
      for (const [to,via] of h.bridges) {
        if (direct.has(via) && distance(s,s.drones[via-1],s.drones[to-1])<=s.peers.range) continue;
        h.sent.delete(to);
        h.bridges.delete(to);
      }
      // In crowded adaptive waves, wait longer between unchanged
      // updates to idle recipients. A new link, plan or listening slot
      // still triggers a timely copy. The 1.5 s validity limit is unchanged.
      const quiet=s.operation?.dispatch && degree>=12;
      const refresh=degree<4 ? 30 : quiet ? 90 : 45;
      const packetDue=id=>!h.sent.has(id) || now-h.sent.get(id)>=refresh;
      const listening=(id,hops)=>s.drones[id-1].listenUntil>=now+delay*hops;
      const send=new Set();
      for (const id of ids) if (!h.seen.has(id) || packetDue(id) || listening(id,1)) send.add(id);

      // Maximize coverage and timely delivery. At higher local densities
      // distribute the forwarding work instead of always using the hub
      // with the largest overlap. A direct copy is never counted as extra
      // reach. Redundancy is reserved for decisions that can use both paths.
      const pressure=degree/(degree+6);
      const leader=s.groups?.leaderOf(d.id);
      let winner=null, best=0;
      for (const id of ids) {
        const relay=s.drones[id-1];
        const targets=[];
        let reach=0, waiting=0, backup=0;
        for (const other of neighbors(id,now)) {
          if (other===d.id) continue;
          const ready=listening(other,2);
          if (direct.has(other)) {
            if (!ready || !c.loss) continue;
            backup++;
          } else {
            if (!ready && !packetDue(other)) continue;
            if (ready) waiting++;
            reach++;
          }
          targets.push(other);
        }
        if (!targets.length) continue;
        const free=c.energy ? c.energy.available(relay) : Infinity;
        if (c.energy && free<c.energy.relayBudget(targets.length,s.peers.range)) continue;
        const benefit=(reach+2*waiting+backup*c.loss/100)*(leader===id ? 1.5 : 1);
        const score=benefit*Math.min(1,free/10)/(1+pressure*load(id,now).sum);
        if (score>best || (score===best && id===h.via)) {
          best=score;
          winner={id,targets,reach,degree};
        }
      }
      if (winner) send.add(winner.id);
      stats.skipped+=degree-send.size;
      h.seen=direct;
      return {send,winner};
    }

    function sent(d,to,winner,now) {
      const h=history.get(d.id);
      h.sent.set(to,now);
      h.bridges.delete(to);
      if (!winner || winner.id!==to) return;
      for (const id of winner.targets) if (!h.seen.has(id)) {
        h.sent.set(id,now);
        h.bridges.set(id,to);
      }
      const work=load(to,now);
      work.sum+=winner.targets.length;
      work.jobs.push({until:now+30,count:winner.targets.length});
      const {degree,reach}=winner;
      if (s.groups?.leaderOf(d.id)===to) s.groups.relays++;
      stats.elections++;
      stats.last={from:d.id,via:to,degree,reach,time:s.time};
      if (h.via && h.via!==to) {
        stats.switches++;
        s.events.push({time:s.time,type:'peerSwitch',robotId:d.id,taskId:d.taskId ?? null,
          target:d.target ?? null,from:h.via,via:to,degree,reach,bids:0});
      }
      h.via=to;
    }

    return {select,sent,reset};
  }

  const api={attach};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else globalThis.HiveAdaptive=api;
})();
