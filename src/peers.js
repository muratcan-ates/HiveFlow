// The selector sees only the received messages and the robot’s own options.
// Instant mode keeps the original one-hop exchange at reservation time.
(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const channel = node ? require('./channel.js') : null;
  const mesh = node ? require('./mesh.js') : null;
  const inTraffic = d => d.state==='scouting' || d.state==='flight' ||
    d.state==='drop' || d.state==='returning';
  const counters = ['messages','coordinated','solo','fallbacks','aligned','switches','localChecks','remoteChecks'];

  // A neighbor can be heard without a path back to a hive. A network split
  // still isolates the same radio domains as the ordinary handover protocol.
  function distance(s,a,b) {
    if (s.peers.enabled===false || s.net.blackout || a.muted || b.muted || a.id===b.id || !inTraffic(a) || !inTraffic(b)) {
      return Infinity;
    }
    if (s.mesh?.split) {
      const {domain} = mesh || globalThis.HiveMesh;
      if (domain(a)!==domain(b)) return Infinity;
    }
    const dx=a.x-b.x, dy=a.y-b.y;
    if (Math.abs(dx)>s.peers.range || Math.abs(dy)>s.peers.range) return Infinity;
    return Math.hypot(dx,dy,a.z-b.z);
  }

  function links(s) {
    const result = [];
    if (!s.peers.enabled || s.net.blackout) return result;
    const live = s.drones.filter(inTraffic);
    for (let i=0;i<live.length;i++) for (let j=i+1;j<live.length;j++) {
      const a=live[i], b=live[j], length=distance(s,a,b);
      if (length<=s.peers.range) result.push({from:a.id,to:b.id,distance:length});
    }
    return result;
  }

  function destination(d) {
    if (d.state==='returning') return 'home-'+(d.hubId ?? 1);
    if (d.state==='flight' && d.leg==='deliver') return 'zone-'+d.target;
    return null;
  }

  // Only accepted predecessors transmit their timed intent. Unheard entries
  // stay outside the recipient's inbox and go to the independent verifier.
  function exchange(s,receiver,entries) {
    const inbox=[], hidden=[];
    for (const entry of entries) {
      const {d,plan}=entry;
      if (s.peers.channel) {
        const message=s.peers.channel.lookup(d,receiver,plan);
        if (message) inbox.push(message);
        else hidden.push(entry);
        continue;
      }
      if (distance(s,d,receiver)>s.peers.range) { hidden.push(entry); continue; }
      inbox.push({id:d.id,level:plan.level,destination:destination(d),segments:plan.segments});
    }
    return {inbox,hidden};
  }

  function preference(d,inbox) {
    const goal = destination(d);
    if (!goal) return null;
    const votes = new Map();
    for (const message of inbox) {
      if (message.destination!==goal) continue;
      const z = message.level;
      votes.set(z,(votes.get(z) || 0)+1);
    }
    let preferred=null, count=0;
    for (const [level,n] of votes) {
      if (n>count || (n===count && level<preferred)) {
        preferred=level;
        count=n;
      }
    }
    return preferred;
  }

  // Evaluate the best solo proposal against the same local reservations
  // as the formation proposal. Permit at most one second of extra time
  // including the time to recharge. The receiver need not follow a vote.
  function propose(d,inbox,select,score,leader) {
    const initial=select(null);
    if (typeof initial==='string') return initial;
    const goal=destination(d);
    const advice=leader && goal && inbox.find(m=>m.id===leader && m.destination===goal);
    const preferred=advice ? advice.level : preference(d,inbox);
    let result=initial;
    if (preferred!=null && initial.plan.level!==preferred) {
      const group=select(preferred);
      if (typeof group!=='string' && score(group.plan)<=score(initial.plan)+1) result=group;
    }
    return {...result,peer:{
      ...(advice ? {guide:leader} : {}),
      ids:inbox.map(m=>m.id),mode:inbox.length ? 'local' : 'solo',preferred,
      initial:initial.plan.level,aligned:result.plan.level===preferred,switched:result!==initial,
    }};
  }

  function attach(s,range,options) {
    const peers={range,enabled:true,rounds:0,plans:0,get links() { return links(s); }};
    for (const key of counters) peers[key]=0;
    s.peers=peers;
    if (options && options.channel!=='instant') {
      (channel || globalThis.HiveChannel).attach(s,options,distance,destination,inTraffic);
    }
    // An operator can isolate the one-hop channel without muting dispatch
    // radios or undoing a previously agreed path.
    s.setPeerRadio = enabled => {
      if (s.finished || typeof enabled!=='boolean' || enabled===peers.enabled) return false;
      peers.enabled=enabled;
      if (!enabled) peers.channel?.reset();
      s.groups?.refresh(true);
      s.events.push({time:s.time,type:enabled?'peerResumed':'peerPaused',
        robotId:null,taskId:null,target:null,from:null,bids:0});
      return true;
    };
  }

  // Publish only after the complete transaction succeeds. Failed attempts,
  // including hub closure previews, cannot inflate the message counters.
  function commit(s,items,log) {
    if (!items.length) return;
    const round={amount:items.length};
    for (const key of counters) round[key]=0;
    for (const {d,plan} of items) {
      const {peer,level}=plan;
      round.messages+=peer.ids.length;
      round.localChecks+=peer.localChecks;
      round.remoteChecks+=peer.remoteChecks;
      if (peer.mode==='fallback') round.fallbacks++;
      else if (peer.mode==='local') round.coordinated++;
      else round.solo++;
      if (peer.aligned) round.aligned++;
      if (peer.switched) round.switches++;
      const fields={robotId:d.id,taskId:d.taskId,target:d.target,level};
      s.peers.channel?.record(peer,fields,log);
      s.groups?.record(d,plan,log);
      if (peer.mode==='fallback') log(s,'peerFallback',{...fields,from:peer.blocker});
      if (peer.switched) log(s,'peerChoice',{...fields,oldLevel:peer.initial,amount:peer.ids.length});
    }
    s.peers.rounds++;
    s.peers.plans+=round.amount;
    for (const key of counters) s.peers[key]+=round[key];
    log(s,'peerRound',round);
  }

  const api={attach,exchange,propose,commit};
  if (node) module.exports=api;
  else globalThis.HivePeers=api;
})();
