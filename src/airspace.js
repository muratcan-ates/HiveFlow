// Static geometry for the illustrative 1000 x 600 flight plane. The moving
// center stays a radius (6) plus two map units from walls and map edges.
(function () {
  'use strict';
  const margin = 8;
  const epsilon = 1e-9;
  const buildings = Object.freeze([
    Object.freeze({id:'B1', x:294, y:206, w:45, h:57, height:18}),
    Object.freeze({id:'B2', x:562, y:141, w:45, h:56, height:34}),
    Object.freeze({id:'B3', x:562, y:401, w:45, h:56, height:58}),
  ]);
  const restriction = Object.freeze({id:'R1', x:562, y:218, w:45, h:162});
  const restricted = Object.freeze([...buildings,restriction]);
  const cached = new WeakMap();
  const point = p => ({x:p.x,y:p.y});
  const length = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const inside = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
    p.x >= margin-epsilon && p.x <= 1000-margin+epsilon &&
    p.y >= margin-epsilon && p.y <= 600-margin+epsilon;

  function distance(path) {
    if (!path) return Infinity;
    let total = 0;
    for (let i=1; i<path.length; i++) total += length(path[i-1],path[i]);
    return total;
  }

  // Clip the whole segment against the open interior of each expanded
  // rectangle. A tangent or a segment on the margin is a legal graph edge.
  function clear(a,b,blocks=buildings,pad=margin) {
    if (!inside(a) || !inside(b)) return false;
    const dx = b.x-a.x, dy = b.y-a.y;
    for (const r of blocks) {
      if (!Number.isFinite(r.x) || !Number.isFinite(r.y) ||
          !Number.isFinite(r.w) || !Number.isFinite(r.h) || r.w<=0 || r.h<=0) {
        throw new RangeError('Invalid airspace rectangle');
      }
      const left = r.x-pad+epsilon, right = r.x+r.w+pad-epsilon;
      const top = r.y-pad+epsilon, bottom = r.y+r.h+pad-epsilon;
      if (Math.max(a.x,b.x)<=left || Math.min(a.x,b.x)>=right ||
          Math.max(a.y,b.y)<=top || Math.min(a.y,b.y)>=bottom) continue;
      // A parallel line that survived the bounds check crosses the interior.
      if (!dx || !dy) return false;
      const enter = Math.max(0, ((dx>0 ? left : right)-a.x)/dx, ((dy>0 ? top : bottom)-a.y)/dy);
      const exit = Math.min(1, ((dx>0 ? right : left)-a.x)/dx, ((dy>0 ? bottom : top)-a.y)/dy);
      if (enter < exit) return false;
    }
    return true;
  }

  function enters(a,b,r) {
    if (a.x>r.x+epsilon && a.x<r.x+r.w-epsilon && a.y>r.y+epsilon && a.y<r.y+r.h-epsilon) return false;
    return !clear(a,b,[r],0);
  }

  // A shortest path bends only at exposed obstacle corners. Cache the
  // immutable part of the visibility graph across departures and returns.
  function graph(blocks) {
    const old = cached.get(blocks);
    if (old) return old;
    const nodes = [];
    for (const {x,y,w,h} of blocks) {
      for (const u of [x-margin,x+w+margin]) {
        for (const v of [y-margin,y+h+margin]) {
          const p = {x:u,y:v};
          if (clear(p,p,blocks) && !nodes.some(n=>n.x===u && n.y===v)) nodes.push(p);
        }
      }
    }
    nodes.sort((a,b)=>a.x-b.x || a.y-b.y);
    const edges = nodes.map(()=>[]);
    for (let i=0; i<nodes.length; i++) {
      for (let j=0; j<i; j++) {
        if (!clear(nodes[i],nodes[j],blocks)) continue;
        const cost = length(nodes[i],nodes[j]);
        edges[i].push({to:j,cost});
        edges[j].push({to:i,cost});
      }
    }
    const result = {nodes,edges};
    if (Object.isFrozen(blocks) && blocks.every(Object.isFrozen)) cached.set(blocks,result);
    return result;
  }

  function route(start,goal,blocks=buildings) {
    if (clear(start,goal,blocks)) return [point(start),point(goal)];
    if (!clear(start,start,blocks) || !clear(goal,goal,blocks)) return null;
    const {nodes,edges} = graph(blocks);
    const cost = nodes.map(p=>clear(start,p,blocks) ? length(start,p) : Infinity);
    const prev = Array(nodes.length).fill(-1);
    const done = Array(nodes.length).fill(false);
    let best = Infinity, last = -1;
    // Dijkstra with direct sight from the origin and to the goal. Equal
    // costs retain the first corner in the deterministic traversal order.
    // Ignore roundoff that would insert a redundant collinear waypoint.
    for (;;) {
      let k = -1;
      for (let i=0; i<nodes.length; i++) {
        if (!done[i] && cost[i]<best && (k<0 || cost[i]<cost[k])) k = i;
      }
      if (k<0) break;
      done[k] = true;
      const total = cost[k]+length(nodes[k],goal);
      if (total<best-epsilon && clear(nodes[k],goal,blocks)) {
        best = total;
        last = k;
      }
      for (const {to,cost:weight} of edges[k]) {
        if (!done[to] && cost[k]+weight<cost[to]-epsilon) {
          cost[to] = cost[k]+weight;
          prev[to] = k;
        }
      }
    }
    if (last<0) return null;
    const path = [point(goal)];
    for (let i=last; i>=0; i=prev[i]) path.push(point(nodes[i]));
    path.push(point(start));
    return path.reverse();
  }

  // A rectangle without a roof (R1) occupies all altitudes. Share the
  // visibility graph for a given level between robots, never their paths.
  const slices = new WeakMap();
  function atLevel(blocks,z) {
    const cacheable = Object.isFrozen(blocks) && blocks.every(Object.isFrozen);
    const levels = cacheable && slices.get(blocks);
    if (levels && levels.has(z)) return levels.get(z);
    const slice = Object.freeze(blocks.filter(r => r.height == null || z < r.height+margin-epsilon));
    if (cacheable) {
      const cache = levels || new Map();
      cache.set(z,slice);
      if (!levels) slices.set(blocks,cache);
    }
    return slice;
  }

  // Clip the segment to the part below the clearance plane of each roof.
  // This also works for oblique segments drawn between successive trail samples.
  function clear3D(a,b,blocks=buildings) {
    const z = a.z ?? 0, end = b.z ?? 0;
    if (!Number.isFinite(z) || !Number.isFinite(end) || Math.min(z,end)<-epsilon ||
        !inside(a) || !inside(b)) return false;
    if (z===end) return clear(a,b,atLevel(blocks,z));
    const [lo,hi] = z<end ? [a,b] : [b,a];
    const base = Math.min(z,end), rise = Math.abs(end-z);
    for (const r of blocks) {
      const ceiling = r.height == null ? Infinity : r.height+margin;
      if (base>=ceiling-epsilon) continue;
      const t = Math.min(1,(ceiling-base)/rise);
      const endPoint = t===1 ? hi : {x:lo.x+t*(hi.x-lo.x),y:lo.y+t*(hi.y-lo.y)};
      if (!clear(lo,endPoint,[r])) return false;
    }
    return true;
  }

  // Each candidate consists of a vertical departure, a visibility path
  // within one layer, and a vertical arrival. Both endpoints may be aloft
  // during diversions and pod recovery. Leave out zero-length segments.
  function profiles(start,goal,blocks,levels) {
    const from = {...point(start),z:start.z ?? 0}, to = {...point(goal),z:goal.z ?? 0};
    const choices = [];
    for (const level of levels) {
      const horizontal = route(start,goal,atLevel(blocks,level));
      if (!horizontal) continue;
      const path = horizontal.map(p=>({...p,z:level}));
      if (!clear3D(from,path[0],blocks) || !clear3D(path.at(-1),to,blocks)) continue;
      if (length(from,to)<epsilon) {
        if (clear3D(from,to,blocks)) choices.push({level,path:[from,to],detour:false,length:0});
        continue;
      }
      if (Math.abs(from.z-level)>epsilon) path.unshift(from);
      if (Math.abs(to.z-level)>epsilon) path.push(to);
      choices.push({level,path,detour:horizontal.length>2,length:distance(horizontal)});
    }
    // Prefer shorter ground tracks, then the lowest layer that admits one.
    return choices.sort((a,b)=>a.length-b.length || a.level-b.level);
  }

  const api = { margin, buildings, restriction, restricted, clear, route, distance, clear3D, profiles, enters };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveAirspace = api;
})();
