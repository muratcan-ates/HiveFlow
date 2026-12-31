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
  const trails = new Map();
  let currentRun;
  let sampled = -1;
  let focused = null;
  let mobile = false;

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

  function drawRoutes(s, zone) {
    const c = colors[zone.id], gate = s.corridor;
    const origin = gate ? { x: gate.x, y: 300 } : s.hive;
    const route = [origin, zone];
    line(route, c + '16', 7);
    ctx.setLineDash([7, 8]);
    line(route, c + 'ae', 1.8);
    ctx.setLineDash([]);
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

  function drawZone(zone) {
    const { x, y, id, delivered, demand } = zone;
    const color = colors[id];
    const r = Math.max(58, 21 + Math.sqrt(demand) * 10);
    const gradient = ctx.createRadialGradient(x,y,0,x,y,r);
    gradient.addColorStop(0, color + '3c');
    gradient.addColorStop(1, color + '08');
    ctx.setLineDash([4, 6]);
    disk(x, y, r, gradient, color + 'a6', 1.6);
    ctx.setLineDash([]);
    const badge = mobile ? 30 : 24;
    disk(x, y, badge, dark, color + '70', 2);
    disk(x, y, badge - 6, color);
    label(id, x, y, dark, mobile ? 30 : 20);
    if (delivered) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, badge, -Math.PI/2, 2 * Math.PI * delivered/demand - Math.PI/2);
      ctx.stroke();
    }
    if (!mobile) {
      const text = id === 'A' ? 'Sağlık' : id === 'B' ? 'Su' : 'Gıda';
      if (id === 'B') chip(text, x, y-r-24, color);
      else chip(text, x+r+56, y, color);
    }
  }

  function drawHive(s) {
    const { x, y } = s.hive;
    const r = Math.min(128, Math.ceil(Math.sqrt(s.drones.length) * 19.6) + 6);
    disk(x,y,r,gold + '08',gold + '44');
    ctx.save();
    ctx.translate(x,y);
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
    chip('KOVAN', x, y+r+26, gold);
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

  function drawUnit(s, d) {
    ctx.save();
    const {x,y,state} = d;
    const tint = controls.density.checked ? spectrum[Math.round(20*d.density)] : gold;
    if (state === 'flight' && controls.trails.checked) {
      ctx.globalAlpha = .4;
      line(trails.get(d.id), tint, 1.6);
      ctx.globalAlpha = 1;
    }
    if (state !== 'done' && controls.separation.checked) {
      disk(x,y,HiveEngine.RADIUS,'#fff1','#fff9');
    }
    if (state !== 'flight') {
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
      ctx.rotate(d.vx || d.vy ? Math.atan2(d.vy,d.vx) : Math.atan2(d.slot.y-y,d.slot.x-x));
      const size = controls.separation.checked ? .43 : (s.drones.length > 50 ? .74 : 1);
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

  function draw(s) {
    mobile = canvas.getBoundingClientRect().width < 650;
    if (s !== currentRun || s.time < sampled) {
      currentRun = s;
      trails.clear();
      for (const d of s.drones) trails.set(d.id,[{x:d.x,y:d.y}]);
      sampled = 0;
    }
    ctx.drawImage(base,0,0,1000,600);
    if (s.corridor) drawGate(s);
    if (controls.routes.checked) s.zones.forEach(z => drawRoutes(s,z));
    drawHive(s);
    s.zones.forEach(drawZone);
    if (s.time - sampled >= .08) {
      for (const d of s.drones) {
        const history = trails.get(d.id);
        history.push({x:d.x,y:d.y});
        if (history.length > 15) history.shift();
      }
      sampled = s.time;
    }
    for (const d of s.drones) drawUnit(s,d);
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
        if (d.state !== 'done') {
          ctx.setLineDash([4,4]);
          disk(d.x,d.y,HiveEngine.SENSE,'#ffffff09','#e4f5ffcc',1.5);
          ctx.setLineDash([]);
        }
        disk(d.x,d.y,13,null,'white',2);
      }
    }
  }

  function locate(s, e) {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(rect.width/1000, rect.height/600);
    const x = (e.clientX - rect.left - rect.width/2)/ratio + 500;
    const y = (e.clientY - rect.top - rect.height/2)/ratio + 300;
    let nearest = null, best = 15;
    for (const d of s.drones) {
      const dist = Math.hypot(d.x-x, d.y-y);
      if (dist < best) { nearest = d; best = dist; }
    }
    focused = nearest?.id || null;
    return nearest;
  }
  return { draw, locate, clear: () => { focused = null; } };
}
