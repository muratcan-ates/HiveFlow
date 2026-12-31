'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../src/journal.js');

const waiting = (taskId,authority=1,target='A') => ({taskId,authority,target,status:'waiting',owner:null});
const copies = j => [1,2,3].map(id=>j.rows(id));
const transfer = rows => JSON.parse(JSON.stringify(rows));

test('a partition isolates new reports and owner changes from the other two hives', () => {
  const input = waiting(1);
  const j = create(1,[input]);
  input.target = 'B';
  assert.equal(j.read(1,1).target,'A');
  assert.throws(()=>{ j.read(1,1).owner = 4; },TypeError);
  assert.ok(j.write(1,{...j.read(1,1),status:'loading',owner:4}));
  assert.ok(j.write(2,waiting(2,2,'B')));
  assert.ok(j.write(3,waiting(3,3,'C')));
  assert.equal(j.read(1,2),undefined);
  assert.equal(j.read(2,3),undefined);
  assert.equal(j.read(3,1).owner,null);
  assert.equal(j.read(1,1).owner,4);
  assert.equal(j.pending,3);
  j.rows(2).pop();
  assert.equal(j.rows(2).length,2);
  assert.equal(j.merge(),3);
  assert.deepEqual(j.changes(),[]);
  assert.equal(j.pending,0);
  assert.deepEqual(copies(j),[j.rows(1),j.rows(1),j.rows(1)]);
  assert.equal(j.merge(),0);
});

test('an authority cannot be claimed by a peer, even for an unseen task', () => {
  const j = create(4,[waiting(1)]);
  j.write(2,waiting(2,2));
  const before = copies(j);
  assert.throws(()=>j.write(1,waiting(2,1)),/authority/);
  assert.throws(()=>j.write(3,waiting(1,3)),/authority/);
  assert.throws(()=>j.write(2,waiting(1)),/authority/);
  assert.throws(()=>j.write(2,waiting(2,2,'C')),/target/);
  assert.deepEqual(copies(j),before);
  assert.equal(j.pending,1);
});

test('partial replay leaves later changes pending and older batches never undo a delivery', () => {
  const j = create(1,[waiting(1)]);
  const flight = {...waiting(1),status:'flight',owner:4};
  j.write(1,flight);
  const first = transfer(j.changes());
  assert.equal(j.write(1,flight),false);
  j.write(1,{...flight,status:'open',owner:null});
  const second = transfer(j.changes());
  j.write(1,{...flight,status:'queued',owner:7});
  j.write(1,{...flight,status:'delivered',owner:7});
  const last = transfer(j.changes());
  assert.equal(last[0].revision,4);
  assert.equal(j.merge([...second,...first,...second]),1);
  assert.equal(j.read(1,1).status,'delivered');
  assert.equal(j.read(2,1).status,'open');
  assert.deepEqual(j.changes(),last);
  assert.equal(j.merge([...first,...last,...second,...last]),1);
  assert.equal(j.pending,0);
  assert.equal(j.merge(first),0);
  assert.equal(j.merge(last),0);
  for (const rows of copies(j)) assert.deepEqual(rows,last);
});

test('a conflicting revision aborts the whole batch, including already validated tasks', () => {
  const j = create(3,[waiting(1),waiting(2,2)]);
  j.write(1,{...waiting(1),owner:4,status:'flight'});
  j.write(2,{...waiting(2,2),owner:5,status:'drop'});
  const [old,second] = transfer(j.changes());
  j.write(1,{...waiting(1),owner:4,status:'delivered'});
  const before = copies(j), pending = j.changes();
  for (const change of [{owner:11},{authority:2},{taskId:3},{target:'C'},
    {status:'delivered'},{revision:10},{revision:'1'},{epoch:2}]) {
    assert.throws(()=>j.merge([second,...pending,{...old,...change}]));
    assert.deepEqual(copies(j),before);
    assert.deepEqual(j.changes(),pending);
  }
  assert.equal(j.merge(),2);
  assert.equal(j.write(1,pending[0]),false);
  assert.throws(()=>j.write(1,{...pending[0],owner:5}),/final/);
  assert.throws(()=>j.write(1,waiting(1)),/final/);
  assert.throws(()=>j.write(1,old),/Stale/);
});

test('a later partition can change authority but rejects even matching data from a prior epoch', () => {
  const a = create(1,[waiting(1)]);
  a.write(1,{...waiting(1),owner:4,status:'flight'});
  a.merge();
  const b = create(2,[{...a.read(1,1),authority:2}]);
  assert.equal(b.read(3,1).revision,0);
  assert.throws(()=>b.merge(a.rows(1)),/epoch/);
  assert.throws(()=>b.write(2,{...a.read(1,1),authority:2}),/epoch/);
  assert.ok(b.write(2,{...b.read(2,1),status:'delivered'}));
  assert.equal(b.merge(),1);
  assert.equal(a.read(2,1).status,'flight');
  assert.equal(b.read(2,1).status,'delivered');
  assert.throws(()=>create(1,b.rows(2)),/epoch/);
  assert.throws(()=>create(2,b.rows(2)),/epoch/);
  const c = create(3,b.rows(2));
  assert.throws(()=>c.write(2,waiting(1,2)),/final/);
});

test('malformed snapshots and writes cannot create phantom ownership', () => {
  for (const epoch of [0,-1,1.5,NaN,'1']) assert.throws(()=>create(epoch),RangeError);
  assert.throws(()=>create(1,[waiting(1),waiting(1)]),/Duplicate/);
  const j = create(1);
  for (const change of [{taskId:0},{authority:4},{target:'D'},{owner:4},
    {status:'lost'},{status:'flight'},{status:'delivered',owner:0}]) {
    const row = {...waiting(1),...change};
    assert.throws(()=>create(1,[row]),RangeError);
    assert.throws(()=>j.write(row.authority,row),RangeError);
  }
  assert.equal(j.pending,0);
  assert.deepEqual(copies(j),[[],[],[]]);
});

test('all 1,200 reports converge identically under reverse delivery and duplicate batches', () => {
  const j = create(1);
  for (let i=1200; i>0; i--) {
    const id = 1+i%3;
    const row = waiting(i,id,['A','B','C'][i%3]);
    j.write(id,row);
    j.write(id,{...row,status:'delivered',owner:3+id});
  }
  const changes = transfer(j.changes());
  assert.equal(j.merge([...changes,...changes.slice().reverse()]),1200);
  assert.equal(j.merge(changes),0);
  assert.equal(j.pending,0);
  for (const rows of copies(j)) assert.deepEqual(rows,changes);
});
