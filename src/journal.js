// Three in-memory replicas for one link outage. Each task has exactly one
// writer until reconnection. Only that hive can see new revisions locally.
(function () {
  'use strict';
  const states = new Set(['waiting','loading','flight','drop','delivered','queued','open']);
  const positive = n => Number.isSafeInteger(n) && n > 0;
  const hive = n => positive(n) && n <= 3;
  const same = (a,b) => a.authority === b.authority && a.target === b.target &&
    a.status === b.status && a.owner === b.owner;

  function create(epoch,initial=[]) {
    if (!positive(epoch)) throw new RangeError('Invalid journal epoch');
    const replicas = [new Map(),new Map(),new Map()];
    // Keep the writer's immutable history so even a late duplicate can be
    // checked against the original revision before any replica is changed.
    const logs = new Map();
    const pending = new Map();

    function replica(id) {
      if (!hive(id)) throw new RangeError('Invalid hive ID');
      return replicas[id-1];
    }

    function entry({taskId,authority,target,status,owner},revision) {
      if (!positive(taskId) || !hive(authority) || !['A','B','C'].includes(target) ||
          !states.has(status) || (status === 'waiting' || status === 'open'
            ? owner !== null : !positive(owner))) {
        throw new RangeError('Invalid journal entry');
      }
      return Object.freeze({taskId,authority,target,status,owner,epoch,revision});
    }

    for (const input of initial) {
      if (input.epoch !== undefined && (!positive(input.epoch) || input.epoch >= epoch)) {
        throw new Error('Snapshot must precede the new journal epoch');
      }
      const row = entry(input,0);
      if (logs.has(row.taskId)) throw new Error('Duplicate task in snapshot');
      logs.set(row.taskId,[row]);
      for (const copy of replicas) copy.set(row.taskId,row);
    }

    function write(id,input) {
      const local = replica(id);
      const { taskId,authority,target } = input;
      const log = logs.get(taskId);
      const prior = log?.at(-1);
      if (authority !== id || (prior && prior.authority !== id)) throw new Error('Wrong task authority');
      if (input.epoch !== undefined && input.epoch !== epoch) throw new Error('Wrong journal epoch');
      if (input.revision !== undefined && input.revision !== prior?.revision) throw new Error('Stale revision');
      if (prior && prior.target !== target) throw new Error('Cannot change task target');
      if (prior && same(prior,input)) return false;
      if (prior?.status === 'delivered') throw new Error('Delivery is final');
      // Revision zero denotes the shared snapshot. A newly reported task
      // starts at one and has no entry at either of its peer hives.
      const row = entry(input,(prior?.revision ?? 0)+1);
      if (log) log.push(row);
      else logs.set(taskId,[null,row]);
      local.set(taskId,row);
      pending.set(taskId,row);
      return true;
    }

    const sorted = map => Array.from(map.values()).sort((a,b) => a.taskId-b.taskId);
    const changes = () => sorted(pending);

    function merge(batch=changes()) {
      // Validate the full batch before publishing even its first change.
      const latest = new Map();
      for (const input of batch) {
        const { taskId,revision } = input;
        if (input.epoch !== epoch) throw new Error('Wrong journal epoch');
        const row = logs.get(taskId)?.[revision];
        if (!Number.isSafeInteger(revision) || !row || !same(row,input)) {
          throw new Error('Conflicting journal revision');
        }
        if (!latest.has(taskId) || latest.get(taskId).revision < revision) latest.set(taskId,row);
      }
      let count = 0;
      for (const [taskId,row] of latest) {
        let changed = false;
        for (const copy of replicas) {
          const prior = copy.get(taskId);
          if (prior && prior.revision >= row.revision) continue;
          copy.set(taskId,row);
          changed = true;
        }
        if (pending.get(taskId) === row) pending.delete(taskId);
        if (changed) count++;
      }
      return count;
    }

    return Object.freeze({ epoch, write, merge, changes,
      read:(id,taskId) => replica(id).get(taskId),
      rows:id => sorted(replica(id)),
      get pending() { return pending.size; },
    });
  }

  const api = { create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveJournal = api;
})();
