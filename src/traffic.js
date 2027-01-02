// Timed paths on the same 30 Hz simulation clock as the independent guard.
// Only the optional continuous-operation environment uses this controller.
(function () {
  'use strict';
  const geo = typeof module !== 'undefined' && module.exports
    ? require('./airspace.js') : globalThis.HiveAirspace;
  const peers = typeof module !== 'undefined' && module.exports
    ? require('./peers.js') : globalThis.HivePeers;
  const HZ = 30, PERIOD = 8*HZ, SPEED = 36, VERTICAL = 16;
  const verticalCost = dz => dz>=0 ? dz/12 : -dz/48;
  const height = p => p.z ?? 0;
  const calm = Object.freeze({x:0,y:0});
  const forecast = [[-4,1],[2,-3],[-3,-4],[4,2],[0,4],[-2,3]].map(([x,y])=>Object.freeze({x,y}));
  const wind = (air,t) => air.mode === 'wind' ? forecast[Math.floor(t/PERIOD)%forecast.length] : calm;
  const clock = s => Math.round(s.time*HZ);
  const blocksFor = (air,closed) => closed ? air.restricted : air.buildings;
  const point = ({x,y}) => ({x,y});
  const moving = d => d.state==='flight' || d.state==='returning' || d.state==='scouting';
  const target = (s,d) => d.state==='returning' ? d.home :
    d.leg==='pickup' ? s.tasks[d.taskId-1].pickup : d.slot;

  function log(s,type,fields={}) {
    s.events.push({time:s.time,type,robotId:null,taskId:null,target:null,from:null,bids:0,...fields});
  }

  // Segments are linear in tick time. Split exactly at direction changes,
  // waypoints and forecast boundaries. The final tick may be fractional in
  // distance, never in time, so a turn cannot cut through a wall.
  function segment(a,b,start,end,ratio=0,corner=false) {
    const part = {a,b,start,end,dx:(b.x-a.x)/(end-start),dy:(b.y-a.y)/(end-start),ratio,corner};
    if (a.z!=null) part.dz = (b.z-a.z)/(end-start);
    return part;
  }

  function timeline(air,path,start,speed) {
    const segments = [];
    let time=start, cost=0;
    for (let i=1;i<path.length;i++) {
      const a = path[i];
      const b = path[i-1];
      const dz = height(a)-height(b);
      if (Math.abs(dz)>1e-9) {
        const ticks = Math.ceil(Math.abs(dz)*HZ/VERTICAL-1e-10);
        segments.push(segment(b,a,time,time+ticks,0,true));
        time += ticks;
        cost += verticalCost(dz);
        continue;
      }
      const multiplier = 1+height(a)/800;
      let left = Math.hypot(a.x-b.x,a.y-b.y);
      if (left<1e-9) continue;
      const ux = (a.x-b.x)/left, uy = (a.y-b.y)/left;
      let origin = b;
      while (left>1e-9) {
        const w = wind(air,time);
        const along = w.x*ux+w.y*uy, cross = w.y*ux-w.x*uy;
        const ground = Math.sqrt(speed*speed-cross*cross)+along;
        const duration = Math.max(1,Math.ceil(left*HZ/ground-1e-10));
        const n = Math.min(PERIOD-time%PERIOD,duration);
        const last = n===duration;
        const length = last ? left : n*ground/HZ;
        const end = last ? a : {x:origin.x+ux*length,y:origin.y+uy*length};
        if (air.altitude && !last) end.z = a.z;
        segments.push(segment(origin,end,time,time+n,speed/ground*multiplier,last));
        cost += length*speed/ground/24*multiplier;
        origin = end;
        time += n;
        left -= length;
      }
    }
    return {segments,arrival:time,cost};
  }

  function choices(air,from,to,blocks,level) {
    if (air.altitude) return geo.profiles(from,to,blocks,level ? [level] : air.levels);
    const path = geo.route(from,to,blocks);
    return path ? [{path,detour:path.length>2}] : [];
  }

  // Forecast an immediate departure. Future traffic delays and changes to
  // the map are unknown, so actual reservations always check energy again.
  function quote(s,from,to,start=clock(s)) {
    const options = choices(s.airspace,from,to,blocksFor(s.airspace,s.airspace.closed));
    if (!options.length) return {cost:Infinity,seconds:Infinity,arrival:Infinity};
    let best = timeline(s.airspace,options[0].path,start,SPEED);
    if (s.airspace.altitude==='adaptive') {
      for (const {path} of options.slice(1)) {
        const candidate = timeline(s.airspace,path,start,SPEED);
        if (score(s,candidate)<score(s,best)) best = candidate;
      }
    }
    return {cost:best.cost,seconds:(best.arrival-start)/HZ,arrival:best.arrival};
  }

  function recoveryCost(s,d,task) {
    const first = quote(s,d,task.pickup);
    if (!Number.isFinite(first.cost)) return Infinity;
    const second = quote(s,task.pickup,task.slot,first.arrival);
    if (!Number.isFinite(second.cost)) return Infinity;
    const afterDrop = second.arrival+Math.ceil(HZ*(2+(d.id%5)*.25));
    return first.cost+second.cost+1+quote(s,task.slot,d.home,afterDrop).cost;
  }

  function overlap(a,b,from,gap2) {
    const t = Math.max(from,a.start,b.start);
    const end = Math.min(a.end,b.end);
    if (t>=end) return false;
    const x = a.a.x+a.dx*(t-a.start)-b.a.x-b.dx*(t-b.start);
    const y = a.a.y+a.dy*(t-a.start)-b.a.y-b.dy*(t-b.start);
    const z = height(a.a)+(a.dz ?? 0)*(t-a.start)-height(b.a)-(b.dz ?? 0)*(t-b.start);
    const dx = a.dx-b.dx, dy = a.dy-b.dy, dz = (a.dz ?? 0)-(b.dz ?? 0);
    const v2 = dx*dx+dy*dy+dz*dz;
    const u = v2 ? Math.max(0,Math.min(end-t,-(x*dx+y*dy+z*dz)/v2)) : 0;
    return (x+dx*u)**2+(y+dy*u)**2+(z+dz*u)**2 < gap2;
  }

  // Two pointers suffice because a reservation is a chain of non-overlapping
  // segments. Ignore past motion on a replan, including already completed legs.
  function conflict(a,b,from,gap2) {
    let i=0,j=0;
    while (i<a.length && j<b.length) {
      if (overlap(a[i],b[j],from,gap2)) return true;
      if (a[i].end<=b[j].end) i++;
      else j++;
    }
    return false;
  }

  // Time to arrive plus time to recharge the energy spent on this leg.
  // No tuned penalty weights. Existing port queues can still change later.
  const score = (s,plan) => plan.arrival/HZ+plan.cost/s.operation.rate;

  function reserve(s,item,book,now) {
    if (s.airspace.altitude!=='adaptive' || item.options.length===1) {
      return firstSlot(s,item,book,now);
    }
    let best = null, reason = 'energy';
    for (const option of item.options) {
      const candidate = firstSlot(s,{...item,options:[option]},book,now);
      if (typeof candidate==='string') {
        if (candidate==='traffic') reason = 'traffic';
        continue;
      }
      if (!best || score(s,candidate)<score(s,best)) {
        best = candidate;
        item.chosen = option;
      }
    }
    return best ?? reason;
  }

  function separation(s) {
    const extra = s.mode==='density' ? 1.5 : s.mode==='fixed' ? .75 : 0;
    return (12.1+extra)**2;
  }

  function firstSlot(s,item,book,now) {
    const {d,options,grounded} = item;
    const speed = d.state==='scouting' ? d.scanSpeed : SPEED;
    const landing = d.state==='flight' && d.leg!=='pickup';
    const gap2 = separation(s);
    const horizon = book.reduce((end,p)=>Math.max(end,p.segments.at(-1)?.end ?? now),now);
    // Grounded departures take a later slot if necessary. Airborne robots
    // must reserve their physical position for every tick spent waiting.
    for (let depart=now; depart<=horizon+6; depart+=6) {
      let affordable = false;
      for (const option of options) {
        const {path,level} = option;
        const plan = timeline(s.airspace,path,depart,speed);
        const {segments,arrival,cost} = plan;
        if (d.battery-cost-(landing?1:0)<s.net.reserve-1e-8) continue;
        affordable = true;
        if (depart>now && !grounded) segments.unshift(segment(path[0],path[0],now,depart));
        if (landing) segments.push(segment(path.at(-1),path.at(-1),arrival,
          arrival+Math.ceil(HZ*(2+(d.id%5)*.25))+1));
        if (book.some(p=>{
          if (item.meter) item.meter.checks++;
          return conflict(segments,p.segments,now,gap2);
        })) continue;
        item.chosen = option;
        return {...plan,...(level ? {level} : {}),depart,goal:item.goal,leg:d.leg,phase:d.state,
          index:depart>now && !grounded ? 1 : 0,staged:grounded && depart>now};
      }
      if (!affordable) return 'energy';
    }
    return 'traffic';
  }

  // The local selector receives only the receiver's options, the common
  // flight rules and received messages. The veto runs AFTER selection.
  function negotiate(s,item,entries,now) {
    const {inbox,hidden}=peers.exchange(s,item.d,entries);
    const rules={airspace:s.airspace,mode:s.mode,net:{reserve:s.net.reserve},
      operation:{rate:s.operation.rate}};
    const local={checks:0}, central={checks:0};
    const select = level => {
      const options=level==null ? item.options : item.options.filter(o=>o.level===level);
      if (!options.length) return 'occupied';
      const request={...item,options,meter:local};
      const plan=reserve(rules,request,inbox,now);
      return typeof plan==='string' ? plan : {plan,chosen:request.chosen};
    };
    const leader=s.groups?.leaderOf(item.d.id);
    const proposal=peers.propose(item.d,inbox,select,p=>score(rules,p),leader);
    if (typeof proposal==='string') return proposal;
    const {plan,peer,chosen}=proposal;
    if (s.peers.channel) peer.packets=inbox.map(m=>m.packet);
    const gap2=separation(s);
    const blocker=hidden.find(e=>{
      central.checks++;
      return conflict(plan.segments,e.plan.segments,now,gap2);
    });
    peer.localChecks=local.checks;
    peer.remoteChecks=central.checks;
    if (!blocker) {
      item.chosen=chosen;
      plan.peer=peer;
      return plan;
    }
    // Only the affected robot falls back. No hidden route is transmitted
    // to its neighbors, and a failed retry aborts the whole transaction.
    item.meter=central;
    const fallback=reserve(s,item,entries.map(e=>e.plan),now);
    if (typeof fallback==='string') return fallback;
    fallback.peer={...peer,mode:'fallback',blocker:blocker.d.id,remoteChecks:central.checks,
      aligned:false,switched:false};
    return fallback;
  }

  function forget(d) {
    if (d.listenUntil!=null) delete d.listenUntil;
    d.pendingDeparture = false;
    d.path = null;
    d.staged = false;
    d.itinerary = null;
  }

  function samePath(a,b) {
    return a?.length===b.length && a.every((p,i)=>Math.hypot(p.x-b[i].x,p.y-b[i].y,height(p)-height(b[i]))<1e-7);
  }

  // Build a transaction. A rejected closure leaves every earlier reservation
  // intact. Unaffected flights keep their exact old timings.
  function plan(s,blocks,change) {
    const items = [], fixed = [];
    const keep = (d,plan) => fixed.push(s.peers ? {d,plan} : plan);
    const now = clock(s);
    for (const d of s.drones) {
      const old = d.itinerary;
      if (d.state==='drop') {
        if (old) keep(d,old);
        continue;
      }
      if (!moving(d) || d.listenUntil>now) continue;
      const goal = target(s,d);
      const current = old && old.phase===d.state && old.goal===goal && old.leg===d.leg;
      if (current && !change) { keep(d,old); continue; }
      // A changed restriction keeps the existing cruise layer. For a new
      // leg all permitted layers compete for the earliest departure.
      const options = choices(s.airspace,d,goal,blocks,current ? old.level : null);
      if (!options.length) return 'occupied';
      if (current && samePath(d.path,options[0].path.slice(1))) { keep(d,old); continue; }
      const grounded = !height(d) && (!old || d.pendingDeparture || d.staged ||
        (d.state==='returning' && old.phase!=='returning'));
      items.push({d,goal,options,grounded});
    }
    const book = fixed.slice();
    items.sort((a,b)=>Number(a.grounded)-Number(b.grounded) || a.d.id-b.d.id);
    for (const item of items) {
      item.plan = s.peers ? negotiate(s,item,book,now) : reserve(s,item,book,now);
      if (typeof item.plan==='string') return item.plan;
      book.push(s.peers ? {d:item.d,plan:item.plan} : item.plan);
    }
    return items;
  }

  function checkReturn(s,routes) {
    const byId = new Map(routes.map(r=>[r.robotId,r]));
    const drones = s.drones.map(d=>{
      const r = byId.get(d.id);
      return r ? {...d,home:r.home,hubId:r.hubId} : d;
    });
    const result = plan({...s,drones},blocksFor(s.airspace,s.airspace.closed),false);
    return typeof result==='string' ? result : null;
  }

  // A speculative empty relocation must not consume any existing flight's
  // slot or publish any radio message. Reserve its precise timed route on
  // copies, then commit only after the charging ledger accepts the cost.
  function checkRelocation(s,route) {
    const d=s.drones[route.robotId-1];
    const drones=s.drones.map(k=>k===d ? {...d,state:'returning',
      hubId:route.hubId,home:route.home,leg:null,itinerary:null,listenUntil:null} : k);
    const items=plan({...s,drones},blocksFor(s.airspace,s.airspace.closed),false);
    if (typeof items==='string') return {reason:items};
    if (items.length!==1 || items[0].d.id!==d.id) return {reason:'pendingTraffic'};
    return {items,flight:items[0].plan};
  }

  function commitRelocation(s,proposal) {
    commit(s,proposal.items.map(item=>({...item,d:s.drones[item.d.id-1]})),false);
  }

  function commit(s,items,change) {
    if (s.peers) peers.commit(s,items,log);
    for (const {d,plan,chosen:{path,detour}} of items) {
      if (plan.level) s.airspace.levelCounts[plan.level/16-1]++;
      d.itinerary = plan;
      d.path = path.slice(1);
      d.staged = plan.staged;
      if (detour) s.airspace.detours++;
      if (change) {
        s.airspace.rerouted++;
        log(s,'rerouted',{robotId:d.id,taskId:d.taskId,target:d.target,amount:geo.distance(path)+path.reduce((sum,p,i)=>i ? sum+Math.abs(height(p)-height(path[i-1])) : 0,0)});
      }
    }
    // Power budgets and relay elections see the complete set of new
    // reservations. Never advertise while a cohort is only half updated.
    const radio=s.peers?.channel;
    if (radio) for (const {d} of items) radio.publish(d);
  }

  function setRestriction(s,closed) {
    const air = s.airspace;
    if (s.finished || typeof closed!=='boolean' || closed===air.closed) return false;
    const blocks = blocksFor(air,closed);
    const blocked = p => air.altitude ? !geo.clear3D(p,p,blocks) : !geo.clear(p,p,blocks);
    let result = closed && (s.drones.some(d=>d.state!=='failed' && blocked(d)) ||
      s.tasks.some(t=>t.pickup && blocked(t.pickup))) ? 'occupied' : plan(s,blocks,true);
    // Opening can never invalidate the old, more restrictive paths.
    if (!closed && typeof result==='string') result = [];
    if (typeof result==='string') {
      air.lastError = result;
      log(s,'zoneRejected',{amount:0,reason:result});
      return false;
    }
    air.lastError = null;
    air.closed = closed;
    log(s,closed?'zoneClosed':'zoneOpened',{amount:result.length});
    commit(s,result,true);
    return true;
  }

  function stop(s) {
    if (s.finished) return;
    s.finished = s.stranded = true;
    s.endReason = 'noRoute';
    log(s,'stranded',{reason:s.endReason});
  }

  // Same-tick cohort members cannot hear each other through a delayed
  // channel. Spread new ground decisions across 100 ms slots.
  // A staged robot remains on its pad with the pod until physical departure.
  function listen(s) {
    const group=[], now=clock(s);
    for (const d of s.drones) {
      if (d.listenUntil!=null) {
        if (!moving(d)) forget(d);
        else if (now>=d.listenUntil) delete d.listenUntil;
        continue;
      }
      if (height(d)) continue;
      if (d.state==='returning' && d.itinerary?.phase!=='returning') {
        if (d.itinerary) forget(d);
        group.push(d);
      } else if (d.state==='flight' && d.pendingDeparture && !d.itinerary) group.push(d);
    }
    if (s.groups) {
      // The first ground slots let leaders publish in time for followers.
      const lead=d=>Number(s.groups.leaderOf(d.id)===d.id);
      group.sort((a,b)=>lead(b)-lead(a) || a.id-b.id);
    }
    // Large adaptive waves need more listening slots. Grow the window
    // from 1.5 to 3 seconds, keeping the same 100 ms clock resolution.
    const slots=s.operation.dispatch && s.peers.channel.adaptive ?
      Math.min(30,Math.max(15,Math.ceil(group.length/2))) : 15;
    for (let i=1;i<group.length;i++) {
      const wait=3*Math.round(slots*i/(group.length-1));
      if (wait) {
        group[i].listenUntil=now+wait;
        group[i].staged=true;
      }
    }
  }

  function prepare(s) {
    if (s.finished) return;
    const air = s.airspace;
    const next = wind(air,clock(s));
    if (air.wind!==next) {
      air.wind = next;
      log(s,'wind',point(next));
    }
    if (s.peers?.channel) listen(s);
    let dirty = false;
    for (const d of s.drones) {
      if (!moving(d)) {
        if (d.itinerary && d.state!=='drop') forget(d);
        continue;
      }
      if (d.listenUntil!=null) continue;
      const p = d.itinerary;
      if (!p || p.goal!==target(s,d) || p.phase!==d.state || p.leg!==d.leg) dirty = true;
    }
    if (!dirty) return;
    const result = plan(s,blocksFor(air,air.closed),false);
    if (typeof result==='string') {
      air.lastError = result;
      stop(s);
    } else commit(s,result,false);
  }

  function move(s,d,m) {
    const p = d.itinerary, time = clock(s);
    m.ratio = 1;
    if (s.airspace.altitude) m.z = m.verticalCost = 0;
    if (!p || d.state==='drop') return;
    if (time<=p.depart) return;
    d.staged = false;
    const step = p.segments[p.index];
    if (!step || time>p.arrival) return;
    const n = time-step.start, done = time===step.end;
    m.x = (done ? step.b.x : step.a.x+n*step.dx)-d.x;
    m.y = (done ? step.b.y : step.a.y+n*step.dy)-d.y;
    if (s.airspace.altitude) {
      m.z = (done ? step.b.z : step.a.z+n*step.dz)-d.z;
      m.verticalCost = verticalCost(m.z);
    }
    m.ratio = step.ratio;
    if (done) {
      if (step.corner) d.path.shift();
      p.index++;
    }
  }

  function valid(s,d,m) {
    const air = s.airspace;
    const end = {x:d.x+m.x,y:d.y+m.y};
    const blocks = blocksFor(air,air.closed);
    const clear = air.altitude ? geo.clear3D(d,{...end,z:d.z+m.z},blocks) : geo.clear(d,end,blocks);
    if (!clear) air.violations++;
    if (!clear || m.heldBy!=null || Math.hypot(m.x,m.y,m.z ?? 0)>2.5+1e-8) {
      air.lastError = clear ? 'traffic' : 'occupied';
      stop(s);
      return false;
    }
    return true;
  }

  function recordAltitude(s,d,m) {
    const air = s.airspace;
    air.peakAltitude = Math.max(air.peakAltitude,d.z+m.z);
    air.climb += Math.max(0,m.z);
    air.descent += Math.max(0,-m.z);
    air.verticalEnergy += m.verticalCost;
    if (!m.x && !m.y) return;
    for (const r of air.buildings) {
      // Count an entry into the actual footprint, not the padded boundary.
      if (d.z<r.height+geo.margin || !geo.enters(d,{x:d.x+m.x,y:d.y+m.y},r)) continue;
      air.overflights++;
      log(s,'overflight',{robotId:d.id,taskId:d.taskId,target:d.target,
        buildingId:r.id,height:r.height,level:d.z});
    }
  }

  function attach(s,mode,altitude='off') {
    const buildings = mode==='clear' ? Object.freeze([]) : geo.buildings;
    s.airspace = {mode,buildings,restriction:geo.restriction,
      restricted:buildings.length ? geo.restricted : Object.freeze([geo.restriction]),
      closed:false,wind:wind({mode},0),energy:0,distance:0,rerouted:0,detours:0,violations:0,lastError:null};
    if (altitude!=='off') {
      Object.assign(s.airspace,{altitude,levels:Object.freeze(altitude==='low' ? [16] : [16,32,48]),
        climb:0,descent:0,verticalEnergy:0,peakAltitude:0,overflights:0,levelCounts:[0,0,0]});
      for (const d of s.drones) d.z = d.vz = 0;
    }
    s.setRestriction = closed=>setRestriction(s,closed);
    prepare(s);
  }

  const api = { attach, prepare, forget, move, valid, checkReturn, checkRelocation,
    commitRelocation, quote, recoveryCost, recordAltitude };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveTraffic = api;
})();
