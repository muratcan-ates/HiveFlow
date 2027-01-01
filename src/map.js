'use strict';

// All geometry is expressed in the engine's map units. Render the expensive
// street layer only once. The live layer uses real drone positions each tick.
function flightMap(canvas, controls) {
  const ctx = canvas.getContext('2d');
  const base = document.createElement('canvas');
  const scale = 2;
  base.width = canvas.width = 1000 * scale;
  base.height = canvas.height = 600 * scale;
  const terrain = base.getContext('2d');
  terrain.scale(scale, scale);
  window.drawAtlas(terrain);
  ctx.scale(scale, scale);

  const gold = '#ffc63b', warning = '#ffa265', dark = '#08172b';
  // A fixed scale allows direct comparisons between differently sized fleets.
  const spectrum = Array.from({ length: 21 }, (_, n) => {
    const low = [98,206,255], mid = [166,234,202], high = [255,198,59];
    const a = n <= 10 ? low : mid, b = n <= 10 ? mid : high;
    const t = n <= 10 ? n / 10 : (n - 10) / 10;
    return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',') + ')';
  });
  const colors = { A: '#54e6bb', B: '#6fc6ff', C: '#c4a3ff' };
  const craft = new Path2D('M12 0 L1 3 -5 9 -4 3 -10 0 -4 -3 -5 -9 1 -3Z');
  const hex = new Path2D('M0 -16 14 -8 14 8 0 16 -14 8 -14 -8Z');
  const beam = new Path2D('M-9 -5 0 0 -9 5');
  const bolt = new Path2D('M-1 -11 7 -11 1 -2 8 -2 -5 12 -1 2 -8 2Z');
  const trails = new Map();
  let currentRun;
  let sampled = -1;
  let focused = null;
  let mobile = false;
  let tilted = false;
  const flightColors = {16:'#57edc5',32:'#72bcff',48:'#e2acff'};
  const levelColor = d => controls.density.checked && flightColors[d.itinerary?.level];

  // Oblique projection: ground features keep their map coordinates. Only z
  // moves an object above its footprint. The canvas transform compresses
  // the ground vertically, leaving room for high flights in the north.
  const pitch = .84, horizon = 78;
  const project = p => tilted && p.z ? {x:p.x-.46*p.z,y:p.y-1.32*p.z} : p;

  function drawGround() {
    if (tilted) {
      ctx.translate(0,horizon);
      ctx.scale(1,pitch);
      // Extend the decorative atlas just beyond the simulation bounds.
      ctx.save();
      ctx.scale(1,-1);
      ctx.drawImage(base,0,0,1000*scale,100*scale,0,0,1000,100);
      ctx.drawImage(base,0,560*scale,1000*scale,40*scale,0,-640,1000,40);
      ctx.restore();
    }
    ctx.drawImage(base,0,0,1000,600);
    if (!tilted) return;
    const haze = ctx.createLinearGradient(0,-95,0,630);
    haze.addColorStop(0,'#061326');
    haze.addColorStop(.19,'#0a234230');
    haze.addColorStop(.50,'#0a234200');
    haze.addColorStop(.85,'#08192b0a');
    haze.addColorStop(1,'#071326da');
    ctx.fillStyle = haze;
    ctx.fillRect(0,-95,1000,725);
    ctx.beginPath();
    for (let x=0;x<=1000;x+=100) { ctx.moveTo(x,0); ctx.lineTo(x,600); }
    for (let y=0;y<=600;y+=100) { ctx.moveTo(0,y); ctx.lineTo(1000,y); }
    ctx.strokeStyle = '#a8d3ff13';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function disk(x, y, r, fill, stroke, width = 1) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
  }

  function label(value, x, y, color, size = 15) {
    ctx.font = 'bold ' + size + 'px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y + 1);
  }

  function chip(text, x, y, color) {
    ctx.save();
    ctx.translate(x, y);
    const unit = mobile ? 1.8 : 1;
    ctx.scale(unit, unit);
    const width = text.length * 9.5 + 24;
    ctx.beginPath();
    ctx.roundRect(-width/2, -15, width, 30, 8);
    ctx.fillStyle = dark;
    ctx.fill();
    ctx.strokeStyle = color + '99';
    ctx.lineWidth = 1;
    ctx.stroke();
    label(text, 0, 0, color, 15);
    ctx.restore();
  }

  function line(points, color, width) {
    ctx.beginPath();
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function drawRoutes(s, zone, strength = 0, hub = s.hive) {
    const c = colors[zone.id], gate = s.corridor;
    const origin = gate ? { x: gate.x, y: 300 } : hub;
    const route = [origin, zone];
    line(route, c + '16', 7);
    ctx.setLineDash([7, 8]);
    line(route, c + 'ae', 1.8);
    ctx.setLineDash([]);
    // A scout's signal travels back toward the hive. The number of bright
    // chevrons follows the current relative strength, not the fleet size.
    if (strength > 0) {
      const t = .27 + .47 * ((s.time / 2) % 1);
      ctx.save();
      ctx.translate(zone.x * (1-t) + origin.x * t, zone.y * (1-t) + origin.y * t);
      ctx.rotate(Math.atan2(origin.y-zone.y, origin.x-zone.x));
      if (mobile) ctx.scale(1.5,1.5);
      ctx.strokeStyle = c;
      ctx.lineWidth = 3.5;
      for (let i = 0; i < Math.ceil(3 * strength); i++) {
        ctx.stroke(beam);
        ctx.translate(-10,0);
      }
      ctx.restore();
      return;
    }
    // Chevrons indicate general destination, not measured trajectories.
    ctx.save();
    ctx.translate(origin.x * .43 + zone.x * .57, origin.y * .43 + zone.y * .57);
    ctx.rotate(Math.atan2(zone.y - origin.y, zone.x - origin.x));
    ctx.strokeStyle = c;
    ctx.lineWidth = 2.4;
    ctx.stroke(beam);
    ctx.translate(7, 0);
    ctx.stroke(beam);
    ctx.restore();
  }

  function drawZone(zone, discovery, continuous) {
    const { x, y, id, delivered, demand } = zone;
    const color = colors[id];
    // One field serves many waves. Scale it to the landing pads, not to
    // hundreds of historical pods. The badge tracks cumulative demand.
    const r = continuous ? 74 : Math.max(58, 21 + Math.sqrt(demand) * 10);
    const gradient = ctx.createRadialGradient(x,y,0,x,y,r);
    gradient.addColorStop(0, color + '3c');
    gradient.addColorStop(1, color + '08');
    ctx.setLineDash([4, 6]);
    disk(x, y, r, gradient, color + 'a6', 1.6);
    ctx.setLineDash([]);
    // Scout pads start 30 units from the center. Keep the delivery ring
    // clear of the landed sensor and the first row of capsule markers.
    const badge = discovery ? 22 : mobile ? 30 : 24;
    disk(x, y, badge, dark, color + '70', 2);
    disk(x, y, badge - (discovery && mobile ? 3 : 6), color);
    label(id, x, y, dark, mobile ? 30 : 20);
    if (delivered) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, badge, -Math.PI/2, 2 * Math.PI * delivered/demand - Math.PI/2);
      ctx.stroke();
    }
    if (discovery) {
      const pending = zone.detected > demand;
      if (pending) {
        ctx.setLineDash([6,4]);
        disk(x,y,badge+6,null,warning,3);
        ctx.setLineDash([]);
      }
      const caption = pending ? 'Rapor…' : delivered + '/' + demand;
      // The map controls occupy the top right on narrow screens. Keep A
      // below them and B beneath its station, clear of flight paths.
      const cx = id === 'B' ? x : Math.min(continuous && mobile ? 890 : 912, x+r+(mobile ? 93 : 56));
      const cy = id === 'B' ? (mobile ? Math.min(410,y+r+38) : y-r-24) :
        id === 'A' && mobile ? y+(continuous ? 80 : 45) : y;
      chip(caption,cx,cy,pending ? warning : color);
    } else if (!mobile) {
      const text = id === 'A' ? 'Sağlık' : id === 'B' ? 'Su' : 'Gıda';
      if (id === 'B') chip(text, x, y-r-24, color);
      else chip(text, x+r+56, y, color);
    }
  }

  // Before a detection, show only the search strip. Neither its length nor
  // the question marker depends on the hidden location or demand.
  function drawSurvey(s) {
    const { radius, policy } = s.discovery;
    const strongest = Math.max(0,...s.zones.map(z => z.demand ? z.signal : 0));
    ctx.save();
    for (const z of s.zones) {
      if (z.detected) {
        if (z.demand && controls.routes.checked && !s.airspace) {
          // The observer's composite signal is not sent to separate hives.
          const strength = policy !== 'roundRobin' && strongest && !s.net.blackout && !s.mesh?.split
            ? z.signal / strongest : 0;
          if (!s.hubs) drawRoutes(s,z,strength);
          else {
            // Show a dispatch line only for a hive actually serving this zone.
            for (const h of s.hubs) {
              if (h.online && s.drones.some(d => d.hubId === h.id && d.target === z.id &&
                (d.state === 'loading' || d.state === 'flight'))) drawRoutes(s,z,strength,h);
            }
          }
        }
        continue;
      }
      const y = z.y;
      ctx.beginPath();
      ctx.roundRect(278,y-radius,677,2*radius,22);
      ctx.fillStyle = '#98c9ff0a';
      ctx.fill();
      ctx.setLineDash([6,8]);
      ctx.strokeStyle = '#aad6ff50';
      ctx.lineWidth = 1.7;
      ctx.stroke();
      if (controls.routes.checked && !s.airspace) {
        ctx.setLineDash([12,10]);
        line([{x:297,y},{x:828,y}],'#b2ddff75',2);
      }
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function drawBuilding({x,y,w,h,height,id},altitude,overflight) {
    if (!altitude) {
      // In the original flat view all detail stays inside the footprint.
      ctx.fillStyle = '#030d1fac';
      ctx.fillRect(x+5,y+6,w,h);
      ctx.fillStyle = '#354a65';
      ctx.fillRect(x,y,w,h);
      ctx.fillStyle = '#687f98';
      ctx.fillRect(x+1,y+1,w-6,h-11);
      ctx.strokeStyle = '#b6cadc';
      ctx.lineWidth = 2;
      ctx.strokeRect(x+1,y+1,w-2,h-2);
      ctx.strokeRect(x+6,y+6,w-16,h-21);
      ctx.fillStyle = '#b6cadc';
      for (let i=6; i<w-6; i+=9) ctx.fillRect(x+i,y+h-7,5,3);
      return;
    }
    const roof = project({x,y,z:height});
    const dx = roof.x-x, dy = roof.y-y;
    if (tilted) {
      // Two visible walls, with windows on the same inclined axes.
      ctx.fillStyle = '#0209189c';
      ctx.fillRect(x-dx*.45,y-dy*.24,w,h);
      function facade(right) {
        ctx.save();
        if (right) ctx.transform(0,1,-dx/height,-dy/height,roof.x+w,roof.y);
        else ctx.transform(1,0,-dx/height,-dy/height,roof.x,roof.y+h);
        const length = right ? h : w;
        ctx.fillStyle = right ? '#1a334e' : '#365371';
        ctx.fillRect(0,0,length,height);
        ctx.strokeStyle = '#8faeca';
        ctx.lineWidth = 1;
        ctx.strokeRect(0,0,length,height);
        for (let i=4;i<length-4;i+=8) for (let j=5;j<height-3;j+=8) {
          ctx.fillStyle = (i+j)%24===1 ? '#ffda88' : right ? '#507ba0' : '#8ab0c8';
          ctx.fillRect(i,j,4,3);
        }
        ctx.restore();
      }
      facade(true);
      facade(false);
    }
    const accent = overflight ? levelColor(overflight) || gold : null;
    ctx.fillStyle = accent || '#537692';
    ctx.fillRect(roof.x,roof.y,w,h);
    ctx.strokeStyle = accent || '#b2cde2';
    ctx.lineWidth = accent ? 3 : 2;
    ctx.strokeRect(roof.x,roof.y,w,h);
    ctx.fillStyle = '#10263c';
    ctx.fillRect(roof.x+4,roof.y+4,w-8,h-8);
    const center = roof.x+w/2;
    label(id,center,roof.y+15,accent || '#a7cee9',mobile ? 18 : 15);
    label(String(height),center,roof.y+h-19,'#e0eeff',mobile ? 23 : 20);
  }

  function drawRestriction(air) {
    const {x,y,w,h,id} = air.restriction;
    const mid = x+w/2, cy = y+h/2;
    const color = air.closed ? '#ff8e8a' : '#75ecc7';
    if (air.closed && tilted) {
      // A vertically dashed fence across all selectable flight levels.
      const z = Math.max(...air.levels)+8;
      const top = project({x,y,z});
      ctx.setLineDash([6,5]);
      for (const px of [x,x+w]) for (const py of [y,y+h]) {
        const p = {x:px,y:py,z};
        line([p,project(p)],color,2);
      }
      ctx.strokeStyle = color+'ab';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(top.x,top.y,w,h);
      ctx.setLineDash([]);
    }
    ctx.fillStyle = air.closed ? '#752d45b8' : '#57e6bc0e';
    ctx.fillRect(x,y,w,h);
    if (air.closed) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x,y,w,h);
      ctx.clip();
      for (let i=0; i<w+h; i+=13) {
        line([{x,y:y+i},{x:x+w,y:y+i-w}],color+'9a',3);
      }
      ctx.restore();
      disk(mid,cy,15,dark,color,3);
      line([{x:mid-10,y:cy-10},{x:mid+10,y:cy+10}],color,3);
    } else ctx.setLineDash([8,7]);
    ctx.strokeStyle = air.closed ? color : color+'aa';
    ctx.lineWidth = air.closed ? 2.8 : 1.8;
    ctx.strokeRect(x,y,w,h);
    ctx.setLineDash([]);
    ctx.fillStyle = dark;
    ctx.fillRect(x+3,y+5,w-6,24);
    label(id,mid,y+16,color,mobile ? 22 : 17);
  }

  function drawShadow(d,highlight,buildings) {
    if (!d.z || d.staged || d.state==='failed') return;
    const tip = project(d);
    const color = levelColor(d) || gold;
    // The vertical reference ends at the first surface beneath the aircraft.
    const roof = buildings.find(b=>above(d,b));
    const foot = roof ? project({x:d.x,y:d.y,z:roof.height}) : d;
    ctx.beginPath();
    ctx.ellipse(foot.x,foot.y,highlight ? 11 : 7,highlight ? 6 : 4,0,0,Math.PI*2);
    ctx.fillStyle = '#040b18bb';
    ctx.fill();
    ctx.strokeStyle = color+(highlight ? 'ee' : '70');
    ctx.lineWidth = 1.3;
    ctx.stroke();
    line([foot,tip],color+(highlight ? 'ef' : '79'),highlight ? 2.5 : 1.5);
  }

  function above(d,b) {
    return d.z>b.height && d.x>b.x && d.x<b.x+b.w && d.y>b.y && d.y<b.y+b.h && d.state!=='failed';
  }

  function drawAirspace(s, selectedId) {
    const air = s.airspace;
    ctx.save();
    drawRestriction(air);
    const chosenId = focused || selectedId;
    const selected = s.drones.find(d=>d.id===chosenId);
    // Keep the ground trace behind the buildings. The raised route is
    // drawn on top so it remains readable even behind an opaque tower.
    if (tilted && controls.routes.checked && selected?.path?.length) {
      line([selected,...selected.path],'#c1e2ff48',2.8);
    }
    for (const b of air.buildings) drawBuilding(b,air.altitude,
      air.altitude && s.drones.find(d=>above(d,b)));
    if (tilted) for (const d of s.drones) drawShadow(d,d.id===chosenId,air.buildings);

    if (controls.routes.checked) {
      // Scheduled legs are still on the ground. De-emphasize other flights
      // only if the highlighted robot has a route of its own.
      const flights = s.drones.filter(d => d.path?.length &&
        (d.state === 'flight' || d.state === 'scouting' || d.state === 'returning'));
      const chosen = flights.find(d => d.id === chosenId);
      const drawPath = d => {
        const bright = d === chosen;
        const tint = (air.altitude && levelColor(d)) ||
          (d.state === 'returning' ? gold : d.leg === 'pickup' ? assigned : colors[d.target] || '#9bdfff');
        const points = [d,...d.path].map(project);
        ctx.globalAlpha = bright ? 1 : chosen ? .17 : flights.length > 6 ? .45 : .85;
        if (bright) line(points,dark,7);
        ctx.setLineDash([9,6]);
        line(points,tint,bright ? 4 : mobile ? 3 : 2);
        ctx.setLineDash([]);
        if (bright || !air.altitude || flights.length<=6) {
          for (let i=1;i<points.length-1;i++) {
            const p = points[i];
            if (bright && tilted) {
              const foot = d.path[i-1];
              line([foot,p],tint+'93',1.8);
              disk(foot.x,foot.y,3,dark,tint,1.8);
            }
            disk(p.x,p.y,bright ? 5 : 3,dark,tint,2);
          }
        }
      };
      for (const d of flights) if (d !== chosen && !d.staged) drawPath(d);
      if (chosen) drawPath(chosen);
    }
    ctx.restore();
  }

  function drawScan(s, d) {
    const r = s.discovery.radius;
    const angle = Math.PI * s.time;
    ctx.save();
    // Use sampled positions for the scanned strip so a replacement scout
    // starting elsewhere does not paint an area it never visited.
    if (controls.trails.checked) {
      ctx.lineJoin = ctx.lineCap = 'round';
      line(trails.get(d.id),gold + '0f',2*r);
    }
    ctx.translate(d.x,d.y);
    disk(0,0,r,gold + '0b',gold + 'a0',2);
    ctx.rotate(angle);
    const sweep = ctx.createLinearGradient(0,-r,0,0);
    sweep.addColorStop(0,gold + '00');
    sweep.addColorStop(1,gold + '52');
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.arc(0,0,r,-Math.PI/2,0);
    ctx.fillStyle = sweep;
    ctx.fill();
    line([{x:0,y:0},{x:r,y:0}],gold,2);
    ctx.restore();
  }

  function drawHub(h, radius, split, crowded = false) {
    const { x, y, online } = h;
    const color = online ? gold : '#ff9187';
    ctx.save();
    const local = online && split;
    if (local) ctx.setLineDash([10,6]);
    disk(x,y,radius,color + '0c',local ? color : color + '66',local ? 2.3 : 1.5);
    ctx.setLineDash([]);
    ctx.translate(x,y);
    ctx.scale(.78,.78);
    ctx.fillStyle = color;
    ctx.fill(hex);
    ctx.strokeStyle = dark;
    ctx.lineWidth = 3;
    ctx.stroke(hex);
    ctx.fillStyle = dark;
    if (!online) ctx.rotate(Math.PI/4);
    ctx.fillRect(-7,-2,14,4);
    ctx.fillRect(-2,-7,4,14);
    ctx.restore();
    if (!crowded) drawHubTag(h,radius,split);
  }

  function drawHubTag(h,radius,split,crowded=false) {
    const {x,y,online}=h;
    const color=online ? gold : '#ff9187';
    const text='K' + h.id + ' · ' + (online && split ? 'Yerel' : online ? h.docks.length + '/' + h.ports : 'Kapalı');
    // Dense parking areas have a fixed footprint and can cover the old tag.
    // Use the clear space across the map. Draw the tag over the live symbols.
    if (crowded) {
      const pos=h.id===1 ? {x,y:y+185} : {x:x+226,y};
      const from=h.id===1 ? {x,y:y+126} : {x:x+126,y};
      line([from,pos],color+'99',1.8);
      chip(text,pos.x,pos.y,color);
      return;
    }
    const gap = (radius + (mobile ? 34 : 25)) * (h.id === 3 ? -1 : 1);
    const pos = {x,y:y + gap};
    line([{x,y:y + Math.sign(gap)*radius},pos],color+'99',1.8);
    chip(text,pos.x,pos.y,color);
  }

  function drawHive(s) {
    if (s.hubs) {
      const radius = s.drones.length>500 ? 112 : Math.ceil(11 * Math.sqrt(s.drones.length / 3)) + 18;
      for (const h of s.hubs) drawHub(h,radius,s.mesh.split,s.drones.length>500);
      return;
    }
    const { x, y } = s.hive;
    const r = Math.min(128, Math.ceil(Math.sqrt(s.drones.length) * 19.6) + 6);
    disk(x,y,r,gold + '08',gold + '44');
    ctx.save();
    ctx.translate(x,y);
    if (s.operation && s.drones.length > 70) ctx.scale(.7,.7);
    ctx.shadowBlur = 25;
    ctx.shadowColor = gold;
    ctx.fillStyle = gold;
    ctx.fill(hex);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = dark;
    ctx.lineWidth = 3;
    ctx.stroke(hex);
    ctx.fillStyle = dark;
    ctx.fillRect(-7,-2,14,4);
    ctx.fillRect(-2,-7,4,14);
    ctx.restore();
    if (s.operation) {
      drawPorts(s.operation,x,y+r+32);
      return;
    }
    const dock = s.charging?.dock;
    const name = dock ? 'ŞARJ %' + Math.round(s.drones[dock-1].battery) : 'KOVAN';
    chip(name, x, y+r+26, gold);
  }

  // The bar shows occupied ports. Each carrier's own battery is drawn at its
  // landing pad, so a long queue never hides the robots already charging.
  function drawPorts({ ports, docks },x,y) {
    ctx.save();
    // Keep the right edge clear of the third scout's starting position.
    ctx.translate(mobile ? x-10 : x,y);
    const unit = mobile ? 1.52 : 1;
    ctx.scale(unit,unit);
    ctx.beginPath();
    ctx.roundRect(-67,-17,134,38,9);
    ctx.fillStyle = dark;
    ctx.fill();
    ctx.strokeStyle = gold+'99';
    ctx.lineWidth = 1;
    ctx.stroke();
    label('KOVAN',-33,-3,gold);
    label(docks.length+'/'+ports,35,-3,'#eff5ff');
    ctx.save();
    ctx.translate(6,-3);
    ctx.scale(.72,.72);
    ctx.fillStyle = gold;
    ctx.fill(bolt);
    ctx.restore();
    const step = 114/ports;
    for (let i = 0; i < ports; i++) {
      ctx.fillStyle = i < docks.length ? gold : '#445872';
      ctx.fillRect(-57+i*step,10,step-1.5,4);
    }
    ctx.restore();
  }

  // Show the return destination while the route layer is visible.
  function drawReturns(s, selectedId) {
    ctx.save();
    for (const d of s.drones) {
      if (d.state !== 'returning') continue;
      // A fan of dashed lines would obscure a fleet approaching the hive.
      if (s.operation && d.id !== (focused || selectedId)) continue;
      const home = d.home || s.hive;
      const dx = home.x-d.x, dy = home.y-d.y;
      const distance = Math.hypot(dx,dy);
      if (distance < 36) continue;
      const path = [d,{ x:home.x-18*dx/distance, y:home.y-18*dy/distance }];
      line(path, dark, 5);
      ctx.setLineDash([10,6]);
      line(path, gold, 3);
      ctx.setLineDash([]);
      if (distance < 90) continue;
      ctx.save();
      ctx.translate(d.x+dx/2,d.y+dy/2);
      ctx.rotate(Math.atan2(dy,dx));
      ctx.lineWidth = 3;
      ctx.strokeStyle = gold;
      ctx.stroke(beam);
      ctx.translate(7,0);
      ctx.stroke(beam);
      ctx.restore();
    }
    ctx.restore();
  }

  // Service and waiting take place at the same point. Show just the robot
  // on the charger, with a count for the other robots waiting there.
  function drawDock(s, ready) {
    const { dock, queue } = s.charging;
    const { x,y } = s.hive;
    const color = ready ? assigned : gold;
    const charge = ready ? 1 : s.drones[dock-1].battery / 100;
    const radius = mobile ? 27 : 22;
    ctx.save();
    ctx.translate(x,y);
    disk(0,0,radius,dark,'#536780',4);
    ctx.beginPath();
    ctx.arc(0,0,radius,-Math.PI/2,(2*charge-.5)*Math.PI);
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = color;
    if (ready) line([{x:-10,y:0},{x:-3,y:7},{x:11,y:-7}], color, 4);
    else ctx.fill(bolt);
    if (queue.length) {
      const left = radius + (mobile ? 27 : 22);
      disk(left,0,mobile ? 22 : 17,dark,gold,2);
      label('+' + queue.length,left,0,gold,mobile ? 22 : 15);
    }
    ctx.restore();
  }

  function drawGate(s) {
    const { x, top, bottom } = s.corridor;
    if (controls.routes.checked) {
      ctx.setLineDash([7, 8]);
      line([s.hive,{x,y:300}],gold,1.8);
      ctx.setLineDash([]);
    }
    for (const [y, edge] of [[top,0],[bottom,600]]) {
      const points = [{x,y},{x,y:edge}];
      line(points,warning + '21',14);
      ctx.setLineDash([5, 6]);
      line(points,warning,2.5);
      ctx.setLineDash([]);
      disk(x,y,4,warning);
    }
  }

  const assigned = '#57f1d4';
  const atDock = d => d.state === 'charging' || d.state === 'waiting' ||
    (d.state === 'done' && d.readyAfterCharge);

  // The channel exposes recent deliveries whose two links still work.
  // Trace the actual relay, even when the endpoints are now in range.
  function drawPeerRelays(s,selected) {
    const color = '#ff8cc7', id = selected?.id;
    const paths = [], drawn = [];
    const space = mobile ? 52 : 40;
    for (const {from,via,to,ageMs} of s.peers.channel.routes) {
      if (id && from!==id && via!==id && to!==id) continue;
      const a = project(s.drones[from-1]), b = project(s.drones[via-1]), c = project(s.drones[to-1]);
      // Prefer received plans in the detail view. In a group of messages
      // from the same instant, favor two clearly visible segments.
      const role = !id || to===id ? 0 : via===id ? 1 : 2;
      const span = Math.min(Math.hypot(b.x-a.x,b.y-a.y),Math.hypot(c.x-b.x,c.y-b.y),Math.hypot(c.x-a.x,c.y-a.y));
      const rank = role*2 + Number(span<space);
      paths.push({via,ageMs,rank,span,a,b,c});
    }
    paths.sort((a,b)=>a.rank-b.rank || a.ageMs-b.ageMs || b.span-a.span);
    const width = mobile ? 4.5 : 3;
    ctx.lineJoin = 'round';
    for (const {via,a,b,c} of paths) {
      // Keep the examples separated in screen space in a dense fleet.
      if ([a,b,c].some(p=>drawn.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<space))) continue;
      drawn.push(a,b,c);
      ctx.setLineDash(mobile ? [8,10] : [6,7]);
      line([a,b,c],dark,width+3);
      line([a,b,c],color,width);
      ctx.setLineDash([]);
      for (const [p,q] of [[a,b],[b,c]]) {
        const dx = q.x-p.x, dy = q.y-p.y;
        if (Math.hypot(dx,dy)<space) continue;
        ctx.save();
        ctx.translate(p.x+.56*dx,p.y+.56*dy);
        ctx.rotate(Math.atan2(dy,dx));
        if (mobile) ctx.scale(1.35,1.35);
        ctx.strokeStyle = dark;
        ctx.lineWidth = 6;
        ctx.stroke(beam);
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.stroke(beam);
        ctx.restore();
      }
      const radius = s.drones[via-1].state==='scouting' ? (mobile ? 29 : 24) : id || s.drones.length<=50 ? 16 : 12;
      disk(b.x,b.y,radius,null,dark,width+3);
      disk(b.x,b.y,radius,null,color,width);
      if (id || drawn.length>=(mobile ? 6 : 9)) break;
    }
  }

  // These are live, direct contacts. A saved flight plan can include a
  // different set of peers, and the station relay tree is a separate layer.
  function drawPeers(s,selectedId) {
    const {links,range} = s.peers;
    const selected = s.drones[(focused || selectedId)-1];
    const color = '#ffcf5a';
    let edges;
    ctx.save();
    if (selected) {
      // The circle is a horizontal slice of the 3D range sphere at the
      // selected robot's height. Project both ends of each real link.
      if (!selected.muted && !s.net.blackout && selected.itinerary) {
        const p = project(selected);
        ctx.setLineDash([6,7]);
        disk(p.x,p.y,range,color+'09',color+'b8',mobile ? 3 : 1.8);
        ctx.setLineDash([]);
      }
      edges = links.filter(l=>l.from===selected.id || l.to===selected.id);
    } else {
      // A dense clique has hundreds of links. Keep short connections and
      // limit every symbol to two spokes in the overview. Do not reorder
      // the engine's live list, even if the simulation is paused.
      const degree = new Uint8Array(s.drones.length+1);
      edges = [];
      for (const l of links.slice().sort((a,b)=>a.distance-b.distance || a.from-b.from || a.to-b.to)) {
        if (degree[l.from]>=2 || degree[l.to]>=2) continue;
        edges.push(l);
        degree[l.from]++;
        degree[l.to]++;
      }
    }
    ctx.lineCap = 'round';
    const width = (selected ? 2.7 : 1.8)*(mobile ? 1.45 : 1);
    for (const {from,to} of edges) {
      const a = project(s.drones[from-1]), b = project(s.drones[to-1]);
      const path = [a,b];
      line(path,dark+'bb',width+2.6);
      line(path,selected ? color : color+'c4',width);
      if (Math.hypot(a.x-b.x,a.y-b.y)>40) {
        disk((a.x+b.x)/2,(a.y+b.y)/2,mobile ? 4.7 : 3.3,color,dark,1.8);
      }
    }
    // The arcs keep neighbors distinguishable even when the projected
    // separation is too small for the line to clear both silhouettes.
    if (selected) {
      for (const {from,to} of edges) {
        const d = s.drones[(from===selected.id ? to : from)-1], p = project(d);
        const r = d.state==='scouting' ? (mobile ? 29 : 24) : s.drones.length>50 ? 11 : 14;
        ctx.beginPath();
        for (const angle of [0,Math.PI]) {
          ctx.moveTo(p.x+r*Math.cos(angle-.55),p.y+r*Math.sin(angle-.55));
          ctx.arc(p.x,p.y,r,angle-.55,angle+.55);
        }
        ctx.strokeStyle = dark;
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.8;
        ctx.stroke();
      }
    }
    const channel = s.peers.channel;
    if (channel && !s.net.blackout && (channel.mode==='relay' || channel.adaptive)) {
      drawPeerRelays(s,selected);
      // This marks the latest election, not receipt of the packet. Retain
      // the record in the report when either endpoint leaves this link.
      const last = channel.adaptive?.last;
      if (last && !s.finished && s.time-last.time<=1.5 &&
          (!selected || selected.id===last.from || selected.id===last.via) &&
          links.some(l=>l.from===last.from && l.to===last.via || l.to===last.from && l.from===last.via)) {
        const bridge=s.drones[last.via-1], point=project(bridge);
        const radius=bridge.state==='scouting' ? (mobile ? 36 : 31) : mobile ? 25 : 21;
        ctx.setLineDash([radius*.8,radius*.247]);
        disk(point.x,point.y,radius,null,dark,6);
        disk(point.x,point.y,radius,null,'#8edaff',3);
      }
    }
    ctx.restore();
  }

  // Mark all leaders, but draw membership links only for the selected team.
  // Staged members have a pause symbol at their pad, not an aircraft.
  const teamColor = '#5af4dc', candidateColor = '#ffb55b';
  function drawTeamLinks(s,team) {
    const leader = project(s.drones[team.leader-1]);
    ctx.save();
    ctx.setLineDash([8,5]);
    for (const id of team.members) {
      if (id === team.leader) continue;
      const points = [leader,project(s.drones[id-1])];
      line(points,dark,mobile ? 8 : 6);
      line(points,team.confirmed === false ? candidateColor : teamColor,mobile ? 5 : 3);
    }
    ctx.restore();
  }

  function drawLeaders(s,selectedTeam) {
    for (const team of s.groups.teams) {
      const d = s.drones[team.leader-1];
      const p = project(d);
      const size = (mobile ? 14 : 10) + (team === selectedTeam ? 4 : 0);
      ctx.save();
      ctx.translate(p.x,p.y < 30 ? p.y+22 : p.y-22);
      if (team.confirmed === false) {
        ctx.beginPath();
        ctx.arc(0,0,size*.57,0,2*Math.PI);
        ctx.fillStyle = dark;
        ctx.fill();
        ctx.strokeStyle = candidateColor;
        ctx.lineWidth = 3;
        if (team.electionState === 'timeout') ctx.setLineDash([3,3]);
        ctx.stroke();
        ctx.restore();
        continue;
      }
      ctx.rotate(Math.PI/4);
      ctx.strokeStyle = dark;
      ctx.lineWidth = 5;
      ctx.strokeRect(-size/2,-size/2,size,size);
      ctx.fillStyle = teamColor;
      ctx.fillRect(-size/2,-size/2,size,size);
      ctx.fillStyle = dark;
      ctx.fillRect(-size/5,-size/5,size*.4,size*.4);
      ctx.restore();
    }
  }

  // Only the shortest-hop tree is shown. Highlight one complete route
  // through the relays, not every possible pair within radio range.
  function drawNetwork(s, selectedId, dockVisible) {
    const net = s.net;
    const node = id => id > 0 ? project(s.drones[id-1]) : net.stations[-id];
    const visible = id => {
      const hubId = id <= 0 && node(id).hubId;
      if (hubId) return s.hubs[hubId-1].online;
      return !s.discovery || id >= 0 || s.zones[-id-1]?.detected;
    };
    const route = net.routes.get(focused || selectedId);
    ctx.save();
    const color = s.drones.length > 100 ? '#69bcff19' : s.drones.length > 50 || route ? '#69bcff35' : '#69bcff62';
    for (const link of net.links) {
      if (!visible(link.from) || !visible(link.to)) continue;
      line([node(link.from),node(link.to)], color, 1.25);
    }
    if (route && route.every(visible)) {
      const points = route.map(node);
      line(points, dark, 5);
      line(points, '#81ddff', 2.6);
      for (const p of points.slice(1,-1)) disk(p.x,p.y,13,null,'#81ddff',2);
    }
    // Position the radio arcs just outside the hive and zone badges.
    for (const station of net.stations) {
      if (!visible(station.id)) continue;
      const radius = station.id ? (mobile ? 30 : 24) : dockVisible ? (mobile ? 31 : 26) : 18;
      const color = net.blackout ? '#ff8a80' : '#8edaff';
      for (const size of [radius+4,radius+10]) {
        ctx.beginPath();
        ctx.arc(station.x,station.y,size,-2.14,-1.00);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      if (net.blackout) {
        const y = station.y-radius-5;
        line([{x:station.x-6,y:y-8},{x:station.x+8,y:y+6}],color,3);
      }
    }
    ctx.restore();
  }

  function drawRadioStatus(s, selectedId) {
    ctx.save();
    for (const d of s.drones) {
      if (d.state === 'failed') continue;
      const { x,y } = project(d);
      const selected = d.id === selectedId || d.id === focused;
      if (!s.operation && atDock(d) && d.state !== 'charging' && !selected) continue;
      if (d.muted) {
        disk(x+9,y-10,6,dark,'#ff9d88',1.7);
        line([{x:x+5,y:y-6},{x:x+13,y:y-14}],'#ff9d88',2);
      } else if (d.hops === null && !s.net.blackout) {
        disk(x+8,y-7,3.5,warning,dark,1.5);
      }
      if (selected) {
        const color = d.battery < 20 ? '#ff9d88' : assigned;
        const w = mobile ? 48 : 34;
        const top = y + (atDock(d) && !s.operation ? 43 : 23);
        ctx.fillStyle = dark;
        ctx.fillRect(x-w/2-2,top,w+4,9);
        ctx.fillStyle = '#536780';
        ctx.fillRect(x-w/2,top+2,w,5);
        ctx.fillStyle = color;
        ctx.fillRect(x-w/2,top+2,w*d.battery/100,5);
        if (s.energy && Number.isFinite(d.chargeGoal)) {
          // Thin marker on the selected aircraft's battery gauge: readiness target.
          const threshold=x-w/2+w*d.chargeGoal/100;
          ctx.fillStyle='#fff5bb';
          ctx.fillRect(threshold-0.6,top,1.2,9);
        }
      }
    }
    ctx.restore();
  }

  function relayRoutes(s) {
    ctx.save();
    // A pod belongs to a task. Its marker stays on its pad when the original
    // courier leaves to pick up a different pod.
    for (const t of s.tasks) {
      if (t.status === 'delivered') {
        if (s.operation) continue;
        const { x, y } = t.slot;
        ctx.fillStyle = dark;
        ctx.fillRect(x-5,y-5,10,10);
        ctx.strokeStyle = colors[t.target];
        ctx.lineWidth = 2;
        ctx.strokeRect(x-5,y-5,10,10);
        if (t.transfers) disk(x,y,8,null,assigned,1.5);
      }
      if (!t.transfers || t.status === 'delivered' || t.owner === null || !controls.routes.checked) continue;
      const d = s.drones[t.owner-1];
      // Show an active leg or the next pickup in a waiting robot's queue.
      // While it finishes its current delivery the return route starts there.
      if (t.status === 'queued' && (d.queue[0] !== t.id || d.leg === 'pickup')) continue;
      const start = t.status === 'queued' && d.taskId !== null ? d.slot : d;
      ctx.setLineDash([7,6]);
      line([start,t.pickup || t.slot], assigned + (t.status === 'queued' ? '99' : 'ef'), 2.5);
      ctx.setLineDash([]);
      if (t.pickup) {
        ctx.setLineDash([2,7]);
        line([t.pickup, t.slot], '#ffa265bb', 2);
        ctx.setLineDash([]);
      }
      disk(t.slot.x,t.slot.y,10,null,assigned,1.8);
    }
    ctx.restore();
  }

  function relayMarkers(s, selectedId) {
    ctx.save();
    for (const t of s.tasks) {
      if (!t.pickup) continue;
      ctx.save();
      const p = project(t.pickup);
      ctx.translate(p.x,p.y);
      ctx.rotate(Math.PI/4);
      ctx.fillStyle = '#ffa26533';
      ctx.strokeStyle = warning;
      ctx.lineWidth = 2.5;
      ctx.fillRect(-11,-11,22,22);
      ctx.strokeRect(-11,-11,22,22);
      ctx.restore();
    }
    for (const d of s.drones) {
      const { x, y } = project(d);
      if (d.state === 'failed') {
        disk(x,y,8,dark);
        line([{x:x-5,y:y-5},{x:x+5,y:y+5}],'#ff777d',3.4);
        line([{x:x-5,y:y+5},{x:x+5,y:y-5}],'#ff777d',3.4);
      } else if (d.state === 'staged' || d.staged) {
        disk(x,y,9,dark,gold,2);
        ctx.fillStyle = gold;
        ctx.fillRect(x-4.5,y-4.5,3,9);
        ctx.fillRect(x+1.5,y-4.5,3,9);
      } else if (d.state === 'returning' && !s.operation) {
        disk(x,y,16,null,dark,6);
        disk(x,y,16,null,gold,3);
      } else if (s.operation && s.net.reservations.has(d.id)) {
        ctx.setLineDash([5,4]);
        disk(x,y,14,null,assigned,3);
        ctx.setLineDash([]);
      } else if (d.queue.length || (d.taskId && s.tasks[d.taskId-1].transfers)) {
        disk(x,y,15,'#57f1d41a',dark,5);
        disk(x,y,15,null,assigned,2.8);
      }
      if (d.id === selectedId) {
        const ring = atDock(d) && !s.operation ? (mobile ? 34 : 29) : 20;
        disk(x,y,ring,null,dark,5);
        disk(x,y,ring,null,'white',2);
      }
    }
    ctx.restore();
  }

  function drawUnit(s, d, selectedId) {
    if (d.staged) return;
    if (s.operation) {
      const { x, y, state } = d;
      // Give queued and idle carriers less visual weight on crowded pads.
      if (s.drones.length > 100 && d.id !== selectedId && d.id !== focused &&
          (state === 'waiting' || (state === 'done' && !d.target))) {
        disk(x,y,3.2,state === 'waiting' ? '#ffa265b3' : '#98c9ff91',dark,1.3);
        return;
      }
      if (state === 'charging') {
        disk(x,y,8,dark,'#536780',2.5);
        ctx.beginPath();
        ctx.arc(x,y,8,-Math.PI/2,(d.battery/50-.5)*Math.PI);
        ctx.strokeStyle = gold;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.save();
        ctx.translate(x,y);
        ctx.scale(.45,.45);
        ctx.fillStyle = gold;
        ctx.fill(bolt);
        ctx.restore();
        return;
      }
      if (state === 'parked') {
        ctx.fillStyle = '#946164';
        ctx.fillRect(x-4,y-4,8,8);
        return;
      }
      if (state === 'waiting') {
        disk(x,y,5,warning,dark,2);
        return;
      }
      if (state === 'loading' || (state === 'done' && d.target)) {
        ctx.fillStyle = dark;
        ctx.fillRect(x-6,y-6,12,12);
        ctx.strokeStyle = state === 'loading' ? assigned : colors[d.target];
        ctx.lineWidth = 2.5;
        ctx.strokeRect(x-5,y-5,10,10);
        return;
      }
    }
    if (s.discovery && d.state === 'done' && !d.target) {
      disk(d.x,d.y,5,dark,'#98c9ffbc',2);
      return;
    }
    if (d.state === 'watch') {
      disk(d.x,d.y,mobile ? 9 : 7,dark,gold,2);
      disk(d.x,d.y,mobile ? 4.5 : 3.5,gold);
      return;
    }
    if (s.tasks && (d.state === 'failed' || d.state === 'done')) return;
    if (d.state === 'staged' || d.state === 'waiting' || d.state === 'charging') return;
    ctx.save();
    const {x,y} = project(d);
    const {state} = d;
    const scouting = state === 'scouting';
    const flying = state === 'flight' || state === 'returning' || scouting;
    const tint = s.airspace?.altitude ? levelColor(d) || gold :
      controls.density.checked && !scouting && state !== 'returning' ? spectrum[Math.round(20*d.density)] : gold;
    if (flying && controls.trails.checked) {
      ctx.globalAlpha = .4;
      const tail = trails.get(d.id);
      line(tilted ? tail.map(project) : tail, tint, tilted ? 2.6 : 1.6);
      ctx.globalAlpha = 1;
    }
    if (state !== 'done' && controls.separation.checked) {
      disk(x,y,HiveEngine.RADIUS,'#fff1','#fff9');
    }
    if (!flying) {
      const color = colors[d.target];
      const side = state === 'done' ? 9 : 15 - d.progress * 6;
      ctx.fillStyle = dark;
      ctx.fillRect(x-side/2,y-side/2,side,side);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.strokeRect(x-side/2,y-side/2,side,side);
      if (state === 'drop') {
        ctx.beginPath();
        ctx.arc(x,y,10,-Math.PI/2,(d.progress*2-.5)*Math.PI);
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.fillRect(x-1.5,y-1.5,3,3);
      }
    } else {
      if (d.held) disk(x,y,10,'#ff727e55','#ff727e',2.5);
      ctx.translate(x,y);
      const goal = d.path?.find(p=>p.x!==d.x || p.y!==d.y) || (state === 'returning' ? d.home || s.hive : d.slot);
      ctx.rotate(d.vx || d.vy ? Math.atan2(d.vy,d.vx) : Math.atan2(goal.y-d.y,goal.x-d.x));
      if (scouting) disk(0,0,mobile ? 24 : 19,dark,gold,2.5);
      const size = scouting ? (mobile ? 1.65 : 1.3) :
        controls.separation.checked ? .43 : (s.drones.length > 50 ? .74 : 1);
      ctx.scale(size,size);
      ctx.fillStyle = tint;
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = '#061427';
      ctx.stroke(craft);
      ctx.fill(craft);
      disk(0,0,1.9,dark);
    }
    ctx.restore();
  }

  function draw(s, selectedId) {
    mobile = canvas.getBoundingClientRect().width < 650;
    tilted = s.airspace?.altitude && controls.tilt?.checked !== false;
    if (s !== currentRun || s.time < sampled) {
      currentRun = s;
      trails.clear();
      for (const d of s.drones) trails.set(d.id,[{x:d.x,y:d.y,z:d.z,time:s.time}]);
      sampled = 0;
    }
    if (tilted) ctx.save();
    drawGround();
    if (s.corridor) drawGate(s);
    if (s.time - sampled >= .08) {
      const blocks = s.airspace?.closed ? s.airspace.restricted : s.airspace?.buildings;
      for (const d of s.drones) {
        const history = trails.get(d.id);
        // At high playback speeds a frame may skip a bend. Never draw
        // the shortcut between samples if it crosses a blocked footprint.
        if (blocks) {
          const clear = s.airspace.altitude ? HiveAirspace.clear3D : HiveAirspace.clear;
          if (!clear(history.at(-1),d,blocks)) history.length = 0;
        }
        history.push({x:d.x,y:d.y,z:d.z,time:s.time});
        // A single rendered frame at high speed may cover several seconds.
        // Never connect an old outbound path to a new return or a later trip.
        if (s.operation && d.state !== 'scouting') {
          while (s.time - history[0].time > 1.2) history.shift();
        }
        if (history.length > (d.state === 'scouting' ? 240 : 15)) history.shift();
      }
      sampled = s.time;
    }
    if (s.discovery) {
      drawSurvey(s);
      for (const d of s.drones) if (d.state === 'scouting' && !d.staged) drawScan(s,d);
    } else if (controls.routes.checked) s.zones.forEach(z => drawRoutes(s,z));
    // In a busy hive the charging-pad spokes can cover the central marker.
    const radio = s.net && controls.radio.checked;
    const peers = s.peers && controls.peers?.checked;
    if (s.operation && radio) drawNetwork(s,selectedId,false);
    if (s.airspace) drawAirspace(s,selectedId);
    if (peers && s.peers.enabled !== false) drawPeers(s,selectedId);
    const groups = s.groups && controls.groups?.checked;
    const team = groups && s.groups.teamOf(focused || selectedId);
    if (team) drawTeamLinks(s,team);
    drawHive(s);
    for (const z of s.zones) {
      if (!s.discovery || z.detected) drawZone(z,s.discovery,s.operation);
      else chip(z.id + ' · ?',881,mobile ? Math.max(165,z.y) : z.y,'#c2dbf3');
    }
    const ready = s.charging && !s.charging.dock && s.drones.some(d => d.state === 'done' && d.readyAfterCharge);
    const dockVisible = s.charging?.dock || ready;
    if (!s.operation && radio) drawNetwork(s, selectedId, dockVisible);
    if (s.tasks && !s.airspace) relayRoutes(s);
    if ((s.charging || s.operation) && !s.airspace && controls.routes.checked) drawReturns(s,selectedId);
    // Monitoring scouts stay visible between drops at reused landing pads.
    if (s.airspace?.altitude) {
      // Higher symbols and the selected aircraft stay legible over busy pads.
      const chosen = focused || selectedId;
      const depth = d => d.id===chosen ? Infinity : d.z || (d.state==='watch' ? 1 : 0);
      for (const d of s.drones.slice().sort((a,b)=>depth(a)-depth(b))) drawUnit(s,d,selectedId);
    } else {
      for (const d of s.drones) if (!s.operation || d.state !== 'watch') drawUnit(s,d);
      if (s.operation) for (const d of s.drones) if (d.state === 'watch') drawUnit(s,d);
    }
    if (s.tasks) relayMarkers(s, selectedId);
    if (dockVisible) drawDock(s, ready);
    if (radio) drawRadioStatus(s, selectedId);
    if (groups) drawLeaders(s,team);
    if (s.hubs && s.drones.length>500) for (const h of s.hubs) drawHubTag(h,112,s.mesh.split,true);
    const stop = s.disruption;
    if (stop && s.time >= stop.start && s.time < stop.end) {
      const d = s.drones.find(d => d.id === stop.id);
      disk(d.x,d.y,11,dark,warning,2);
      ctx.fillStyle = warning;
      ctx.fillRect(d.x-5,d.y-5,3,10);
      ctx.fillRect(d.x+2,d.y-5,3,10);
      line([d,{x:d.x+36,y:d.y-33}],warning,1.4);
      chip('FREN',d.x+70,d.y-36,warning);
    }
    if (focused) {
      const d = s.drones.find(d => d.id === focused);
      if (d) {
        const p = project(d);
        if (!peers && !d.staged && (d.state === 'flight' || d.state === 'drop' || d.state === 'returning')) {
          ctx.setLineDash([4,4]);
          disk(p.x,p.y,HiveEngine.SENSE,'#ffffff09','#e4f5ffcc',1.5);
          ctx.setLineDash([]);
        }
        disk(p.x,p.y,13,null,'white',2);
      }
    }
    if (tilted) ctx.restore();
  }

  function locate(s, e) {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(rect.width/1000, rect.height/600);
    const x = (e.clientX - rect.left - rect.width/2)/ratio + 500;
    const y = (e.clientY - rect.top - rect.height/2)/ratio + 300;
    let nearest = null, best = mobile ? 23 : 15;
    let selectable = false;
    for (const d of s.drones) {
      const p = project(d);
      const dist = Math.hypot(p.x-x, (tilted ? horizon+pitch*p.y : p.y)-y);
      const live = d.state === 'flight' || d.state === 'drop' || Boolean(d.queue?.length) ||
        (s.net && d.state !== 'failed');
      const onDock = d.state === 'charging' && nearest && dist === best;
      // A receiver may be right over a failed robot. Keep it selectable.
      if (dist < best || onDock || (dist < 8 && best < 8 && live && !selectable)) {
        if (s.tasks && !live && selectable && best < 8) continue;
        nearest = d;
        best = dist;
        selectable = live;
      }
    }
    focused = nearest?.id || null;
    return nearest;
  }
  return { draw, locate, clear: () => { focused = null; } };
}
