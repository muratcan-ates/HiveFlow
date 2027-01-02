// Mission subgroups. Membership is a star around a carrier with a direct
// radio link to every member. An election never moves a pod or assigns a job.
(function () {
  'use strict';
  const tick=s=>Math.round(s.time*30);
  function goal(d) {
    if (d.muted || d.role!=='carrier') return null;
    if (d.state==='returning') return 'K'+(d.hubId ?? 1);
    if (d.state==='drop' || (d.state==='flight' && d.leg==='deliver')) return d.target;
    return null;
  }
  const capacity=load=>Math.min(8,3+Math.floor(load/4));

  function attach(s,elections=false) {
    const robot=id=>s.drones[id-1];
    const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
    const within=(a,b)=>distance(a,b)<=s.peers.range &&
      (!s.mesh?.split || a.hubId===b.hubId);
    const membership=new Map();
    const g=s.groups={teams:[],active:0,peak:0,formed:0,changes:0,failovers:0,guided:0,relays:0,last:null,
      teamOf:id=>membership.get(id),
      leaderOf(id) {
        const team=membership.get(id);
        if (team && (!elections || team.confirmed)) return team.leader;
      },
      refresh,record,
      get candidate() {
        let best=null, rank=-1;
        for (const team of g.teams) {
          if (team.confirmed===false) continue;
          const d=robot(team.leader);
          if (d.state!=='flight' || d.staged || d.pendingDeparture || d.taskId==null) continue;
          // Prefer a team whose remaining members can elect a successor.
          const pair=team.members.slice(1).some((a,i)=>
            team.members.slice(i+2).some(b=>within(robot(a),robot(b))));
          const score=(pair ? 10 : 0)+team.members.length;
          if (score>rank) { best=d.id; rank=score; }
        }
        return best;
      },
    };
    s.failLeader=(id=g.candidate)=>{
      if (!id || g.leaderOf(id)!==id || s.finished) return false;
      return s.fail(id);
    };

    function change(team,from,reason,wait) {
      g.changes++;
      if (reason==='failed') g.failovers++;
      g.last=emit('groupLeader',team,from,reason);
      if (wait!==undefined) g.last.wait=wait;
    }
    const ballots=elections ? (typeof module!=='undefined' && module.exports ?
      require('./election.js') : globalThis.HiveElection).attach(s,change) : null;

    function emit(type,team,from,reason) {
      const e={time:s.time,type,groupId:team.id,robotId:team.leader,taskId:robot(team.leader).taskId ?? null,
        target:team.target,amount:team.members.length,bids:0,from,reason};
      s.events.push(e);
      return e;
    }

    // Do not use a leader's simulator state as an altitude recommendation.
    // Only an actual, valid delayed message may guide a committed flight.
    function record(d,plan,log) {
      const team=membership.get(d.id), peer=plan.peer;
      if (!team || !peer.guide || g.leaderOf(d.id)!==peer.guide || !peer.aligned || peer.mode==='fallback') return;
      g.guided++;
      log(s,'groupGuide',{robotId:d.id,from:team.leader,groupId:team.id,taskId:d.taskId,
        amount:team.members.length,target:team.target,level:plan.level});
    }

    // Retain incumbents while their star is connected. Look for any broken
    // edge every tick, but only recruit new neighbors every half second.
    let next=0;
    const priorGoal=Array(s.drones.length+1).fill(null);
    function refresh(force=false) {
      const now=tick(s), open=s.peers.enabled && !s.net.blackout && !s.finished;
      if (!open && !g.teams.length) { next=now; return; }
      if (!force && open && now<next) {
        let stable=true;
        for (const team of g.teams) {
          const leader=robot(team.leader);
          for (const id of team.members) {
            const d=robot(id);
            if (goal(d)!==team.target || !within(leader,d)) { stable=false;break; }
          }
          if (!stable) break;
        }
        // A cohort must elect before listening. Even a solo carrier
        // joining or finishing can change its destination's group limit.
        if (stable && !s.drones.some(d=>goal(d)!==priorGoal[d.id])) {
          ballots?.update(g.teams);
          return;
        }
      }
      next=now+15;
      const ready=new Map(), loads=new Map();
      const key=d=>goal(d)+(s.mesh?.split ? '-'+d.hubId : '');
      for (const d of s.drones) {
        priorGoal[d.id]=open ? goal(d) : null;
        if (!priorGoal[d.id]) continue;
        ready.set(d.id,d);
        const k=key(d);
        loads.set(k,(loads.get(k) || 0)+1);
      }
      const teams=[], changes=ballots ? new Map() : null;
      const linked=(a,b)=>a.id!==b.id && goal(a)===goal(b) && within(a,b);
      const rank=(a,b)=>b.battery-a.battery || a.id-b.id;

      function elect(pool,previous) {
        let leader, neighbors;
        for (const d of pool) {
          const contacts=pool.filter(x=>linked(d,x));
          if (!contacts.length) continue;
          if (d.id===previous ||
              !leader || contacts.length>neighbors.length ||
              (contacts.length===neighbors.length && rank(d,leader)<0)) {
            leader=d;
            neighbors=contacts;
          }
          if (d.id===previous) break;
        }
        if (!leader) return;
        const load=loads.get(key(leader)), cap=capacity(load);
        const near=(a,b)=>distance(a,leader)-distance(b,leader) || a.id-b.id;
        const members=[leader,...neighbors.sort(near).slice(0,cap-1)].map(d=>d.id);
        for (const id of members) ready.delete(id);
        return {leader:leader.id,members,load,capacity:cap,target:goal(leader)};
      }

      // Reserve surviving stars first. Free robots cannot be claimed twice
      // or steal a leader from an otherwise intact team.
      for (const old of g.teams) {
        const prior=robot(old.leader);
        const pool=old.members.map(id=>ready.get(id)).filter(d=>d && goal(d)===old.target);
        const team=pool.length>1 && elect(pool,old.leader);
        const reason=prior.state==='failed' ? 'failed' : !open || prior.muted ? 'muted' :
          goal(prior)!==old.target ? 'route' : s.mesh?.split && pool.some(d=>d.hubId!==prior.hubId) ?
            'split' : 'range';
        if (!team) {
          const closed=emit('groupClosed',old,old.leader,reason);
          if (ballots) closed.confirmed=old.confirmed;
          continue;
        }
        team.id=old.id;
        teams.push(team);
        if (old.leader===team.leader) continue;
        if (ballots) changes.set(team.id,{from:old.leader,confirmed:old.confirmed,reason});
        else change(team,old.leader,reason);
      }

      for (const t of teams) {
        if (t.members.length>=t.capacity) continue;
        const leader=robot(t.leader);
        const candidates=[...ready.values()].filter(d=>linked(leader,d));
        candidates.sort((a,b)=>distance(leader,a)-distance(leader,b) || a.id-b.id);
        for (const d of candidates.slice(0,t.capacity-t.members.length)) {
          t.members.push(d.id);
          ready.delete(d.id);
        }
      }

      // Different tasks, destinations and isolated hive domains never
      // compete in one election. A lone robot retains ordinary local flight.
      const pools=new Map();
      for (const d of ready.values()) {
        const k=key(d);
        if (!pools.has(k)) pools.set(k,[]);
        pools.get(k).push(d);
      }
      for (const pool of pools.values()) {
        let remaining=pool;
        while (remaining.length>1) {
          const team=elect(remaining);
          if (!team) break;
          team.id=++g.formed;
          teams.push(team);
          emit('groupFormed',team,null,'route');
          remaining=remaining.filter(d=>ready.has(d.id));
        }
      }
      membership.clear();
      for (const t of teams) for (const id of t.members) membership.set(id,t);
      g.teams=teams;
      g.active=membership.size;
      g.peak=Math.max(g.peak,teams.length);
      ballots?.update(teams,changes);
    }
  }

  const api={attach};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else globalThis.HiveGroups=api;
})();
