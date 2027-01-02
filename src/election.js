// A direct request and a return vote are separate, lossy radio packets.
// Proximity proposes a candidate. Only receipt of a majority enables its
// leadership. Elections do not stop flights, reserve a path or move a pod.
(function () {
  'use strict';
  const HZ=30, MAX_ROUNDS=3, COOLDOWN=2*HZ;
  const clock=s=>Math.round(s.time*HZ);
  const majority=n=>Math.floor(n/2)+1;

  function attach(s,onChange) {
    const {sample}=typeof module!=='undefined' && module.exports ?
      require('./channel.js') : globalThis.HiveChannel;
    const {seed,delayMs,loss,energy}=s.peers.channel;
    const delay=delayMs*HZ/1000;
    const sessions=new Map();
    const robot=id=>s.drones[id-1];
    const stats=s.election={pending:0,confirmed:0,cooling:0,started:0,won:0,retries:0,timeouts:0,
      aborted:0,sent:0,received:0,dropped:0,rejected:0,inFlight:0,energy:0,last:null,
      requests:0,votes:0,blockedTx:0,blockedRx:0,reset};

    function emit(type,b) {
      const e={type,time:s.time,groupId:b.id,robotId:b.candidate,from:b.from,reason:b.reason,
        taskId:robot(b.candidate).taskId ?? null,target:b.target,amount:b.voters.size,
        needed:b.needed,wait:(clock(s)-b.start)/HZ,round:b.round,bids:0};
      s.events.push(e);
      return e;
    }

    // All energy passes through the same reserve guard as flight messages.
    // The separate ledger is a subset of the radio total, never added twice.
    function charge(from,to) {
      const before=from.radioEnergy.total;
      const paid=to ? energy.tx(from,to) : energy.rx(from);
      if (paid) stats.energy+=from.radioEnergy.total-before;
      else stats[to ? 'blockedTx' : 'blockedRx']++;
      return paid;
    }

    function send(b,voter,vote) {
      const from=vote ? voter : b.candidate, to=vote ? b.candidate : voter;
      if (!charge(robot(from),robot(to))) return;
      stats.sent++;
      stats[vote ? 'votes' : 'requests']++;
      // Separate the loss streams for ballots and flight advertisements.
      const now=clock(s);
      if (sample(seed,now,from,vote ? -2 : -1,to)*100<loss) {
        stats.dropped++;
        return;
      }
      b.packets.push({voter,vote,due:now+delay});
      stats.inFlight++;
    }

    function request(b,team) {
      b.round++;
      b.deadline=clock(s)+2*delay;
      if (b.round>1) stats.retries++;
      for (const id of team.members) if (!b.voters.has(id)) send(b,id,false);
    }

    function begin(team,from,reason) {
      const b={id:team.id,target:team.target,candidate:team.leader,from,reason,
        roster:new Set(team.members),needed:majority(team.members.length),
        start:clock(s),round:0,voters:new Set([team.leader]),packets:[],state:'pending'};
      sessions.set(team.id,b);
      stats.started++;
      request(b,team);
      emit('electionStarted',b);
      return b;
    }

    function close(b) {
      stats.rejected+=b.packets.length;
      stats.inFlight-=b.packets.length;
      if (b.state==='pending') {
        stats.aborted++;
        emit('electionAborted',b);
      }
      sessions.delete(b.id);
    }

    function reset() {
      for (const b of sessions.values()) close(b);
    }

    function receive(b) {
      const now=clock(s);
      if (!b.packets.length || b.packets[0].due>now) return;
      const due=b.packets;
      b.packets=[];
      for (const p of due) {
        stats.inFlight--;
        if (!charge(robot(p.vote ? b.candidate : p.voter))) {
          stats.rejected++;
          continue;
        }
        stats.received++;
        if (p.vote) b.voters.add(p.voter);
        else send(b,p.voter,true);
      }
    }

    function advance(team,b) {
      const now=clock(s);
      receive(b);
      if (b.voters.size>=b.needed) {
        b.state='confirmed';
        stats.won++;
        stats.last=emit('electionWon',b);
        if (b.from && b.from!==b.candidate) onChange(team,b.from,b.reason,stats.last.wait);
      } else if (now>=b.deadline) {
        if (b.round<MAX_ROUNDS) request(b,team);
        else {
          b.state='timeout';
          b.restart=now+COOLDOWN;
          stats.timeouts++;
          emit('electionTimeout',b);
        }
      }
    }

    // Membership is validated by groups.refresh before any packet is read.
    // An unfinished ballot is tied to its exact roster. A confirmed leader
    // may retain the job only while live voters still form a majority.
    function update(teams,previous) {
      const live=new Set(teams.map(t=>t.id));
      for (const b of sessions.values()) if (!live.has(b.id)) close(b);
      stats.pending=stats.confirmed=stats.cooling=0;
      for (const team of teams) {
        let b=sessions.get(team.id);
        let from=b?.from ?? null, reason=b?.reason ?? 'route';
        if (b?.state==='confirmed') {
          from=b.candidate;
          reason='quorum';
          for (const id of b.voters) if (!team.members.includes(id)) b.voters.delete(id);
          b.needed=majority(team.members.length);
        }
        if (previous?.has(team.id)) {
          const change=previous.get(team.id);
          if (change.confirmed) { from=change.from; reason=change.reason; }
        }
        if (b && (b.candidate!==team.leader ||
            (b.state==='confirmed' ? b.voters.size<b.needed :
              team.members.length!==b.roster.size || team.members.some(id=>!b.roster.has(id))) ||
            (b.state==='timeout' && clock(s)>=b.restart))) {
          close(b);
          b=null;
        }
        if (!b) b=begin(team,from,reason);
        if (b.state==='pending') advance(team,b);
        team.electionState=b.state;
        team.confirmed=b.state==='confirmed';
        stats[b.state==='timeout' ? 'cooling' : b.state]++;
      }
    }
    return {update};
  }

  const api={attach};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else globalThis.HiveElection=api;
})();
