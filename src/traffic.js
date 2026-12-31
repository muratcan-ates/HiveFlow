// Timed paths on the same 30 Hz simulation clock as the independent guard.
// Only the optional continuous-operation environment uses this controller.
(function () {
  'use strict';
  const geo = typeof module !== 'undefined' && module.exports
    ? require('./airspace.js') : globalThis.HiveAirspace;
  const HZ = 30, PERIOD = 8*HZ, SPEED = 36;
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
    return {a,b,start,end,dx:(b.x-a.x)/(end-start),dy:(b.y-a.y)/(end-start),ratio,corner};
  }

  function timeline(air,path,start,speed) {
    const segments = [];
    let time=start, cost=0;
    for (let i=1;i<path.length;i++) {
      const a = path[i];
      const b = path[i-1];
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
        segments.push(segment(origin,end,time,time+n,speed/ground,last));
        cost += length*speed/ground/24;
        origin = end;
        time += n;
        left -= length;
      }
    }
    return {segments,arrival:time,cost};
  }

  // Forecast an immediate departure. Future traffic delays and changes to
  // the map are unknown, so actual reservations always check energy again.
  function quote(s,from,to,start=clock(s)) {
    const path = geo.route(from,to,blocksFor(s.airspace,s.airspace.closed));
    if (!path) return {cost:Infinity,seconds:Infinity,arrival:Infinity};
    const {cost,arrival} = timeline(s.airspace,path,start,SPEED);
    return {cost,seconds:(arrival-start)/HZ,arrival};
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
    const dx = a.dx-b.dx, dy = a.dy-b.dy;
    const v2 = dx*dx+dy*dy;
    const u = v2 ? Math.max(0,Math.min(end-t,-(x*dx+y*dy)/v2)) : 0;
    return (x+dx*u)**2+(y+dy*u)**2 < gap2;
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

  function reserve(s,item,book,now) {
    const {d,path,grounded} = item;
    const speed = d.state==='scouting' ? d.scanSpeed : SPEED;
    const landing = d.state==='flight' && d.leg!=='pickup';
    const extra = s.mode==='density' ? 1.5 : s.mode==='fixed' ? .75 : 0;
    const gap2 = (12.1+extra)**2;
    const horizon = book.reduce((end,p)=>Math.max(end,p.segments.at(-1)?.end ?? now),now);
    // Grounded departures take a later slot if necessary. Airborne robots
    // must reserve their physical position for every tick spent waiting.
    for (let depart=now; depart<=horizon+6; depart+=6) {
      const plan = timeline(s.airspace,path,depart,speed);
      const {segments,arrival,cost} = plan;
      if (depart>now && !grounded) segments.unshift(segment(path[0],path[0],now,depart));
      if (landing) segments.push(segment(path.at(-1),path.at(-1),arrival,
        arrival+Math.ceil(HZ*(2+(d.id%5)*.25))+1));
      if (book.some(p=>conflict(segments,p.segments,now,gap2))) continue;
      if (d.battery-cost-(landing?1:0)<s.net.reserve-1e-8) return 'energy';
      return {...plan,depart,goal:target(s,d),leg:d.leg,phase:d.state,index:depart>now && !grounded ? 1 : 0,
        staged:grounded && depart>now};
    }
    return 'traffic';
  }

  function forget(d) {
    d.pendingDeparture = false;
    d.path = null;
    d.staged = false;
    d.itinerary = null;
  }

  function samePath(a,b) {
    return a?.length===b.length && a.every((p,i)=>Math.hypot(p.x-b[i].x,p.y-b[i].y)<1e-7);
  }

  // Build a transaction. A rejected closure leaves every earlier reservation
  // intact. Unaffected flights keep their exact old timings.
  function plan(s,blocks,change) {
    const items = [], fixed = [];
    const now = clock(s);
    for (const d of s.drones) {
      const old = d.itinerary;
      if (d.state==='drop') {
        if (old) fixed.push(old);
        continue;
      }
      if (!moving(d)) continue;
      const goal = target(s,d);
      const current = old && old.phase===d.state && old.goal===goal && old.leg===d.leg;
      if (current && !change) { fixed.push(old); continue; }
      const path = geo.route(d,goal,blocks);
      if (!path) return 'occupied';
      if (current && samePath(d.path,path.slice(1))) { fixed.push(old); continue; }
      const grounded = !old || d.pendingDeparture || d.staged || (d.state==='returning' && old.phase!=='returning');
      items.push({d,path,grounded});
    }
    const book = fixed.slice();
    items.sort((a,b)=>Number(a.grounded)-Number(b.grounded) || a.d.id-b.d.id);
    for (const item of items) {
      item.plan = reserve(s,item,book,now);
      if (typeof item.plan==='string') return item.plan;
      book.push(item.plan);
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

  function commit(s,items,change) {
    for (const {d,plan,path} of items) {
      d.itinerary = plan;
      d.path = path.slice(1);
      d.staged = plan.staged;
      if (path.length>2) s.airspace.detours++;
      if (change) {
        s.airspace.rerouted++;
        log(s,'rerouted',{robotId:d.id,taskId:d.taskId,target:d.target,amount:geo.distance(path)});
      }
    }
  }

  function setRestriction(s,closed) {
    const air = s.airspace;
    if (s.finished || typeof closed!=='boolean' || closed===air.closed) return false;
    const blocks = blocksFor(air,closed);
    const blocked = p => !geo.clear(p,p,blocks);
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

  function prepare(s) {
    if (s.finished) return;
    const air = s.airspace;
    const next = wind(air,clock(s));
    if (air.wind!==next) {
      air.wind = next;
      log(s,'wind',point(next));
    }
    let dirty = false;
    for (const d of s.drones) {
      if (!moving(d)) {
        if (d.itinerary && d.state!=='drop') forget(d);
        continue;
      }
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
    if (!p || d.state==='drop') return;
    if (time<=p.depart) return;
    d.staged = false;
    const step = p.segments[p.index];
    if (!step || time>p.arrival) return;
    const n = time-step.start, done = time===step.end;
    m.x = (done ? step.b.x : step.a.x+n*step.dx)-d.x;
    m.y = (done ? step.b.y : step.a.y+n*step.dy)-d.y;
    m.ratio = step.ratio;
    if (done) {
      if (step.corner) d.path.shift();
      p.index++;
    }
  }

  function valid(s,d,m) {
    const air = s.airspace;
    const clear = geo.clear(d,{x:d.x+m.x,y:d.y+m.y},blocksFor(air,air.closed));
    if (!clear) air.violations++;
    if (!clear || m.heldBy!=null || Math.hypot(m.x,m.y)>2.5+1e-8) {
      air.lastError = clear ? 'traffic' : 'occupied';
      stop(s);
      return false;
    }
    return true;
  }

  function attach(s,mode) {
    const buildings = mode==='clear' ? Object.freeze([]) : geo.buildings;
    s.airspace = {mode,buildings,restriction:geo.restriction,
      restricted:buildings.length ? geo.restricted : Object.freeze([geo.restriction]),
      closed:false,wind:wind({mode},0),energy:0,distance:0,rerouted:0,detours:0,violations:0,lastError:null};
    s.setRestriction = closed=>setRestriction(s,closed);
    prepare(s);
  }

  const api = { attach, prepare, forget, move, valid, checkReturn, quote, recoveryCost };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveTraffic = api;
})();
