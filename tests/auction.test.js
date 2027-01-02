'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { allocate, bid } = require('../src/auction.js');

const at = (id, x, y = 0) => ({ id, x, y });

test('a peer displaced in a later round bids again and every request finds an owner', () => {
  // Robot 1 loses A to robot 2, then beats robot 3 for B.
  const agents = [at(1, 4), at(2, 0), at(3, 17)];
  const tasks = [at('A', 0), at('B', 10), at('C', 30)];
  assert.deepEqual(allocate(agents, tasks), [
    { robotId: 1, taskId: 'B', bids: 2 },
    { robotId: 2, taskId: 'A', bids: 2 },
    { robotId: 3, taskId: 'C', bids: 1 },
  ]);
});

test('exchanging inverted routes preserves the original bid counts per task', () => {
  // Robot 2 initially takes the nearer task. Swapping prevents robot 1
  // from having to overtake robot 2 to reach the far end.
  assert.deepEqual(allocate([at(1, 0), at(2, 9)], [at(4, 10), at(5, 100)]), [
    { robotId: 1, taskId: 4, bids: 2 },
    { robotId: 2, taskId: 5, bids: 1 },
  ]);
});

test('distance ties use IDs, including the worst case of identical preferences', () => {
  const agents = Array.from({ length: 100 }, (_, i) => at(100 - i, 0));
  const tasks = Array.from({ length: 100 }, (_, i) => at(100 - i, 1));
  const result = allocate(agents, tasks);
  for (let i = 0; i < 100; i++) {
    assert.deepEqual(result[i], { robotId: i + 1, taskId: i + 1, bids: 100 - i });
  }
});

test('plans are permutation invariant, one-to-one and free of inverted pairs', () => {
  for (const n of [1, 2, 12, 36, 64, 100]) {
    const agents = Object.freeze(Array.from({ length: n }, (_, i) =>
      Object.freeze(at(i, (i * 11) % 47, (i * 19) % 51))));
    const tasks = Object.freeze(Array.from({ length: n }, (_, i) =>
      Object.freeze(at(i, 110 + (i * 7) % 53, (i * 23) % 103))));
    const plan = allocate(agents, tasks);
    assert.deepEqual(plan, allocate([...agents].reverse(), [...tasks].reverse()));
    assert.equal(plan.length, n);
    assert.equal(new Set(plan.map(p => p.taskId)).size, n);
    for (let i = 0; i < n; i++) {
      assert.equal(plan[i].robotId, i);
      assert.ok(plan[i].bids >= 1 && plan[i].bids <= n);
      const a = agents[i], p = tasks[plan[i].taskId];
      for (let j = 0; j < i; j++) {
        const b = agents[j], q = tasks[plan[j].taskId];
        assert.ok((a.x-b.x)*(p.x-q.x) + (a.y-b.y)*(p.y-q.y) >= -1e-8);
      }
    }
  }
});

test('takeover bids include queued work, resolve ties and handle an empty fleet', () => {
  const pickup = { x: 0, y: 0 };
  const available = [
    { ...at(8, 1), load: 12 },
    { ...at(5, 3, 4), load: 0 },
    { ...at(2, 3), load: 2 },
  ];
  const expected = [{ robotId: 2, cost: 5 }, { robotId: 5, cost: 5 }, { robotId: 8, cost: 13 }];
  assert.deepEqual(bid([], pickup), []);
  assert.deepEqual(bid(available, pickup), expected);
  assert.deepEqual(bid([...available].reverse(), pickup), expected);
  assert.deepEqual(available.map(a => a.id), [8, 5, 2]);
});

test('invalid identifiers, positions and workloads cannot enter the auction', () => {
  const a = at(1, 0), b = at(2, 10);
  assert.throws(() => allocate([a, b], [a]), RangeError);
  assert.throws(() => allocate([a, b], [a, a]), RangeError);
  assert.throws(() => allocate([a, a], [a, b]), RangeError);
  assert.throws(() => allocate([a], [at(1, NaN)]), TypeError);
  assert.throws(() => bid([{ ...a, load: -1 }], b), RangeError);
  assert.throws(() => bid([{ ...a, load: Infinity }], b), RangeError);
});
