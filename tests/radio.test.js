'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { connect } = require('../src/radio.js');

const at = (id, x, y = 0) => ({ id, x, y });
const base = at(0, 0);

test('a range boundary is inclusive, and a disconnected group has no route', () => {
  const nodes = [at(1, 3, 4), at(2, 8, 4), at(3, 13, 4), at(4, 18.01, 4), at(5, 19, 4)];
  const graph = connect(nodes, [base], 5);
  assert.equal(graph.connected, 3);
  assert.equal(graph.maxHops, 3);
  assert.deepEqual(graph.links, [{ from:0, to:1 }, { from:1, to:2 }, { from:2, to:3 }]);
  assert.deepEqual(graph.routes.get(3), [0, 1, 2, 3]);
  assert.equal(graph.routes.has(4), false);
  assert.equal(graph.routes.has(5), false);
  assert.equal(connect([at(1, 0), at(2, 0.01)], [base], 0).connected, 1);
});

test('fewest hops wins before shorter final link or the lower parent ID', () => {
  const roots = Object.freeze([base, at(-1, 20)].map(Object.freeze));
  const nodes = Object.freeze([at(1, 5), at(2, 15), at(3, 10), at(4, 11), at(5, 4)]
    .map(Object.freeze));
  const graph = connect(nodes, roots, 5);
  assert.deepEqual(graph.routes.get(1), [0, 1]); // node 5 is closer, but costs a hop
  assert.deepEqual(graph.routes.get(3), [0, 1, 3]); // equal distances, smaller parent ID
  assert.deepEqual(graph.routes.get(4), [-1, 2, 4]);
  assert.deepEqual(graph, connect([...nodes].reverse(), [...roots].reverse(), 5));
  assert.equal(graph.links.length, graph.connected);
  assert.equal(graph.maxHops, 2);
  assert.deepEqual(connect([at(1, 10)], roots, 10).routes.get(1), [-1, 1]);
});

test('landed robots can relay, while muted and failed ones cannot', () => {
  const nodes = [{ ...at(1, 5), state:'done' }, at(2, 10), at(3, 15)];
  const first = connect(nodes, [base], 5);
  assert.equal(first.connected, 3);
  nodes[1].muted = true;
  assert.equal(connect(nodes, [base], 5).connected, 1);
  nodes[1].muted = false;
  assert.deepEqual(connect(nodes, [base], 5), first);
  nodes[0].state = 'failed';
  assert.equal(connect(nodes, [base], 5).connected, 0);
  assert.deepEqual(first.routes.get(3), [0, 1, 2, 3]);
});

test('blackout and missing stations yield empty snapshots, recovery rebuilds routes', () => {
  const nodes = [at(1, 3), at(2, 6)];
  const empty = { connected:0, maxHops:0, routes:new Map(), links:[] };
  assert.deepEqual(connect(nodes, [], 3), empty);
  assert.deepEqual(connect([], [base], 3), empty);
  assert.deepEqual(connect(nodes, [base], 3, true), empty);
  assert.deepEqual(connect(nodes, [base], 3).routes.get(2), [0, 1, 2]);
});

test('invalid network settings and ambiguous endpoint identities are rejected', () => {
  for (const range of [NaN, Infinity, -1, '10']) {
    assert.throws(() => connect([], [base], range), RangeError);
  }
  assert.throws(() => connect([], [base], 5, 'false'), TypeError);
  assert.throws(() => connect([at(1, NaN)], [base], 5), TypeError);
  assert.throws(() => connect([at(1, 2), at(1, 3)], [base], 5), RangeError);
  assert.throws(() => connect([base], [base], 5), RangeError);
  assert.throws(() => connect([], [at(1, 0)], 5), RangeError);
  assert.throws(() => connect([], [base, base], 5), RangeError);
});
