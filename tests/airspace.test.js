'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { route, clear, distance, margin, buildings, restriction, restricted } = require('../src/airspace.js');
const { create, RADIUS } = require('../src/engine.js');

const p = (x,y) => ({x,y});
const wall = {x:108,y:108,w:84,h:84}; // Expanded bounds [100,200] on both axes.
const west = p(50,150), east = p(250,150);

test('clearance applies to the full segment, including stationary and tangent cases', () => {
  assert.equal(margin,RADIUS+2);
  for (const [a,b,expected] of [
    [west,east,false], [p(150,50),p(150,250),false], [p(150,150),p(150,150),false],
    [p(50,100),p(250,100),true], [p(200,50),p(200,250),true],
    [p(100,150),p(100,150),true], [p(50,150),p(150,50),true],
    [p(50,150),p(150,50.001),false], [p(50,150),p(150,49.999),true],
    [p(50,100+1e-12),p(250,100+1e-12),true], [p(50,100+1e-6),p(250,100+1e-6),false],
  ]) {
    assert.equal(clear(a,b,[wall]),expected);
    assert.equal(clear(b,a,[wall]),expected);
  }
});

test('shortest route follows the nearer edge and breaks symmetric ties consistently', () => {
  const path = route(west,east,[wall]);
  assert.deepEqual(path,[west,p(100,100),p(200,100),east]);
  assert.ok(Math.abs(distance(path)-(100+100*Math.SQRT2))<1e-9);
  const low = p(50,190);
  assert.deepEqual(route(low,east,[wall]),[low,p(100,200),p(200,200),east]);
  assert.deepEqual(route(east,low,[wall]),[east,p(200,200),p(100,200),low]);
  assert.deepEqual(route(west,east,[]),[west,east]);
  assert.equal(distance(route(west,west,[wall])),0);
});

test('aligned building edges do not introduce extra waypoints due to rounding', () => {
  const a = p(603.5381330214441,506.03710185177624);
  const b = p(575.5245678201318,226.13449901901186);
  const path = route(a,b,[...buildings,{x:562,y:246,w:45,h:108}]);
  assert.deepEqual(path,[a,p(615,465),p(615,238),b]);
});

test('invalid endpoints, blocked points and impassable map-spanning walls fail closed', () => {
  assert.ok(clear(p(margin,margin),p(1000-margin,600-margin),[]));
  for (const invalid of [p(7.99,150),p(500,592.01),p(992.01,500),p(200,7),
    p(101,150),p(150,150),p(NaN,150),p(150,Infinity)]) {
    assert.equal(route(invalid,east,[wall]),null);
    assert.equal(route(east,invalid,[wall]),null);
  }
  assert.throws(()=>route(west,east,[{...wall,w:0}]),RangeError);
  const pair = [{x:122,y:0,w:30,h:292},{x:122,y:308,w:30,h:292}];
  assert.ok(route(west,east,pair));
  pair[0].h += .001;
  assert.equal(route(west,east,pair),null);
  assert.equal(distance(null),Infinity);
});

test('immutable layouts share only private graph data and mutable inputs cannot leave stale corners', () => {
  assert.ok(Object.isFrozen(buildings) && Object.isFrozen(restricted));
  assert.ok(restricted.every(Object.isFrozen));
  const start = p(125,300), end = p(860,300);
  const original = route(start,end,restricted);
  assert.ok(original.length>2);
  assert.deepEqual(route(start,end,[...restricted].reverse()),original);
  const other = route(start,end,restricted);
  other[0].x = other[1].y = other.at(-1).x = 100;
  assert.deepEqual(route(start,end,restricted),original);
  const rect = {...wall}, layout = Object.freeze([rect]);
  const before = route(west,east,layout);
  rect.x += 10;
  const after = route(west,east,layout);
  assert.notDeepEqual(before,after);
  assert.deepEqual(after,route(west,east,[{...rect}]));
});

test('both layouts admit every hub pad, sector landing area and scout endpoint', () => {
  const s = create({scenario:'continuous',count:100,hiveMode:'smart'});
  for (const hub of s.hubs) {
    assert.equal(hub.pads.length,100);
    for (const pad of hub.pads) assert.ok(clear(pad,pad,restricted));
    for (const zone of s.zones) {
      const path = route(hub,zone,restricted);
      assert.ok(path);
      for (let i=1;i<path.length;i++) assert.ok(clear(path[i-1],path[i],restricted));
      // The entire delivery lattice fits inside this bounding square.
      for (const corner of [p(zone.x-100,zone.y-100),p(zone.x+100,zone.y+100)]) {
        assert.ok(clear(zone,corner,restricted));
      }
    }
  }
  for (const drone of s.drones.slice(0,3)) assert.ok(clear(drone,drone.slot,buildings));
  const b = s.drones[1];
  assert.equal(clear(b,b.slot,[restriction]),false);
  assert.ok(route(b,b.slot,restricted).length>2);
});
