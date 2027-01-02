// The delayed channel runs on simulation ticks, independently of rendering.
// Each advertisement authorizes at most one neighbor to rebroadcast it once.
(function () {
  'use strict';
  const node=typeof module!=='undefined' && module.exports;
  const HZ=30, INTERVAL=15, TTL=45;
  const clock=s=>Math.round(s.time*HZ);

  // Index the loss sample by transmission rather than consuming a global
  // sequence. Adding a relay cannot change an otherwise identical direct link.
  function sample(seed,tick,from,via,to) {
    let x=seed^Math.imul(tick,0x9e3779b1)^Math.imul(from,0x85ebca6b)^
      Math.imul(via,0xc2b2ae35)^Math.imul(to,0x27d4eb2d);
    x=Math.imul(x^(x>>>16),0x7feb352d);
    x=Math.imul(x^(x>>>15),0x846ca68b);
    return ((x^(x>>>16))>>>0)/4294967296;
  }

  function attach(s,{channel:mode,delayMs,loss,seed,radioPower},distance,destination,inTraffic) {
    const delay=delayMs*HZ/1000;
    const queue=new Map(), last=new WeakMap();
    // One direct and one alternate copy per ordered pair. Route segments
    // are immutable. Their identity changes on every accepted replacement.
    const cache=s.drones.map(()=>new Map());
    // A large fleet can have hundreds of parked craft. Scan the current
    // flight cohort once per transmission tick, preserving robot ID order.
    let liveAt=-1, live;
    function cohort(now) {
      if (s.drones.length<=100) return s.drones;
      if (now!==liveAt) {
        liveAt=now;
        live=s.drones.filter(inTraffic);
      }
      return live;
    }
    const c=s.peers.channel={mode,delayMs,loss,seed,
      sent:0,dropped:0,rejected:0,received:0,pending:0,forwarded:0,
      usedDirect:0,usedRelay:0,recovered:0,isolated:0,maxAgeMs:0,
      get routes() {
        const routes=[];
        if (mode!=='direct' && open()) {
          for (const to of s.drones) for (const [id,copies] of cache[to.id-1]) {
            if (!copies.relay) continue;
            const from=s.drones[id-1];
            const msg=lookup(from,to,from.itinerary);
            if (msg?.packet.via) routes.push(msg.packet);
          }
        }
        return routes;
      },
      advance,publish,reset,lookup,record,
    };
    if (radioPower) c.energy=(node ? require('./radio-energy.js') : globalThis.HiveRadioEnergy).attach(s);
    const adaptive=mode==='adaptive' ?
      (node ? require('./adaptive.js') : globalThis.HiveAdaptive).attach(s,c,distance,delay,cohort) : null;
    const open=()=>!s.finished && s.peers.enabled && !s.net.blackout;
    const linked=(a,b)=>distance(s,a,b)<=s.peers.range;

    function reset(id) {
      liveAt=-1;
      adaptive?.reset(id);
      for (const [time,packets] of queue) {
        const keep=id ? packets.filter(p=>p.from!==id && p.via!==id && p.to!==id) : [];
        const removed=packets.length-keep.length;
        c.pending-=removed;
        c.rejected+=removed;
        if (keep.length) queue.set(time,keep);
        else queue.delete(time);
      }
      for (let i=0;i<cache.length;i++) {
        const row=cache[i];
        if (!id || i+1===id) { row.clear(); continue; }
        row.delete(id);
        for (const copies of row.values()) if (copies.relay?.via===id) copies.relay=null;
      }
      for (const d of s.drones) if (!id || d.id===id) last.delete(d);
    }

    function enqueue(packet,now) {
      // A failed transmission still consumes TX energy. A denied attempt
      // never enters the loss sampler, the queue or the sent count.
      if (c.energy && !c.energy.tx(s.drones[(packet.via || packet.from)-1],s.drones[packet.to-1])) {
        return false;
      }
      c.sent++;
      if (packet.via) c.forwarded++;
      if (sample(seed,now,packet.from,packet.via,packet.to)*100<loss) {
        c.dropped++;
        return true;
      }
      const due=now+delay;
      if (!queue.has(due)) queue.set(due,[]);
      queue.get(due).push(packet);
      c.pending++;
      return true;
    }

    function publish(d) {
      const plan=d.itinerary;
      if (!open() || !plan || !inTraffic(d) || d.muted) return;
      const now=clock(s), prior=last.get(d);
      if (prior?.plan===plan && now-prior.time<INTERVAL) return;
      last.set(d,{plan,time:now});
      const neighbors=[];
      let delegate=null, best=Infinity;
      for (const to of cohort(now)) {
        const length=distance(s,d,to);
        if (length>s.peers.range) continue;
        neighbors.push(to.id);
        // Prefer a bridge near the edge, with some margin for movement.
        // Drones are in ID order, so a tie goes to the lowest ID.
        const score=Math.abs(length-.7*s.peers.range);
        if (mode==='relay' && score<best) { delegate=to.id; best=score; }
      }
      const choice=adaptive?.select(d,neighbors,now);
      if (choice) delegate=choice.winner?.id;
      const data={segments:plan.segments,level:plan.level,destination:destination(d)};
      for (const to of choice?.send ?? neighbors) {
        const packet={from:d.id,via:null,to,at:now,data,forward:to===delegate};
        if (packet.forward && choice) packet.targets=choice.winner.targets;
        if (enqueue(packet,now) && choice) adaptive.sent(d,to,choice.winner,now);
      }
    }

    function valid(p,from,to,plan,now) {
      if (!p || !plan || p.data.segments!==plan.segments || now-p.at>TTL ||
          p.data.destination!==destination(from)) return false;
      if (!p.via) return linked(from,to);
      const relay=s.drones[p.via-1];
      return linked(from,relay) && linked(relay,to);
    }

    function receive(p,now) {
      const from=s.drones[p.from-1], to=s.drones[p.to-1];
      c.pending--;
      if (!valid(p,from,to,from.itinerary,now)) { c.rejected++; return; }
      if (c.energy && !c.energy.rx(to)) { c.rejected++; return; }
      c.received++;
      const row=cache[to.id-1];
      if (!row.has(p.from)) row.set(p.from,{});
      row.get(p.from)[p.via ? 'relay' : 'direct']=p;
      if (!p.forward) return;
      let sent=false;
      const forward=other=>{
        if (other.id!==p.from && linked(to,other) &&
            enqueue({from:p.from,via:p.to,to:other.id,at:p.at,data:p.data,forward:false},now)) sent=true;
      };
      if (p.targets) {
        for (const id of p.targets) forward(s.drones[id-1]);
        if (sent) c.adaptive.forwardedGroups++;
      } else {
        for (const other of cohort(now)) forward(other);
      }
    }

    function advance() {
      if (!open()) {
        if (!paused) reset();
        paused=true;
        return;
      }
      paused=false;
      const now=clock(s);
      const due=queue.get(now);
      if (due) {
        queue.delete(now);
        for (const p of due) receive(p,now);
      }
      // Expiry is always checked at read time, even between cleanups.
      if (now%INTERVAL===0) for (const row of cache) for (const [id,copies] of row) {
        if (copies.direct && now-copies.direct.at>TTL) copies.direct=null;
        if (copies.relay && now-copies.relay.at>TTL) copies.relay=null;
        if (!copies.direct && !copies.relay) row.delete(id);
      }
    }
    let paused=false;

    function lookup(from,to,plan) {
      if (!open()) return;
      const copies=cache[to.id-1].get(from.id);
      if (!copies) return;
      const now=clock(s);
      let p=copies.direct;
      if (!valid(p,from,to,plan,now)) {
        p=copies.relay;
        if (!valid(p,from,to,plan,now)) return;
      }
      const packet={from:from.id,via:p.via,to:to.id,ageMs:Math.round((now-p.at)*1000/HZ)};
      return {id:from.id,level:p.data.level,destination:p.data.destination,segments:p.data.segments,packet};
    }

    // Count reads only when the reservation transaction has committed.
    function record(peer,fields,log) {
      const isolated=Boolean(s.mesh?.split);
      let direct=0, first;
      for (const m of peer.packets) {
        if (m.via) first ??= m;
        else direct++;
        c.maxAgeMs=Math.max(c.maxAgeMs,m.ageMs);
      }
      const amount=peer.packets.length-direct;
      c.usedDirect+=direct;
      c.usedRelay+=amount;
      if (isolated && peer.packets.length) c.isolated++;
      if (!first) return;
      if (!direct) c.recovered++;
      log(s,'peerRelay',{...fields,amount,direct,from:first.from,via:first.via,isolated});
    }
  }

  const api={attach,sample};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else globalThis.HiveChannel=api;
})();
