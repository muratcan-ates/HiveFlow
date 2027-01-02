// The simulator observes all physical jobs. During a network partition each
// dispatcher can act only on its own replica and its own radio component.
(function () {
  'use strict';
  const journal = typeof module !== 'undefined' && module.exports
    ? require('./journal.js') : globalThis.HiveJournal;
  const region = target => ['A','B','C'].indexOf(target)+1;

  // Each sector station has a dedicated link to one hive. A scout reports
  // through its sector, even if it is standing in for a failed scout.
  function domain(node) {
    if (node.id <= 0) return node.hubId ?? -node.id;
    return node.role === 'scout' ? region(node.target) : node.hubId;
  }

  function snapshot(t) {
    // Waiting IDs have predetermined writers, so no negotiation is needed
    // at the instant of the cut. Existing commitments take precedence.
    const authority = t.status === 'waiting' ? 1+(t.id-1)%3 :
      t.hubId ?? t.displacedFrom ?? 1+(t.id-1)%3;
    return { taskId:t.ticket, authority, target:t.target, status:t.status, owner:t.owner };
  }

  function attach(s) {
    // Keep the next departure slot across cuts. Resetting at each cut
    // favors K1 whenever only a single wave fits into an outage.
    let book, turn = 0, views, byTicket;
    // Only the physical simulator needs a map back to display IDs. All
    // replica writes and conflict checks use the sector-issued ticket.
    function inspect(row) {
      return { ...row, ticket:row.taskId, taskId:byTicket.get(row.taskId).id };
    }
    const replica = hubId => ({
      hubId, pending:0, localDelivered:0, localAssigned:0,
      get known() { return mesh.split ? views[hubId-1].known : s.tasks.length; },
      get delivered() { return mesh.split ? views[hubId-1].delivered : s.stats.delivered; },
    });
    const mesh = s.mesh = {
      split:false, awaiting:false, epoch:0, merges:0, merged:0,
      localAssigned:0, localDelivered:0, replicas:[1,2,3].map(replica),
      get pending() { return book?.pending ?? 0; },
      rows(id) {
        if (!Number.isInteger(id) || id < 1 || id > 3) throw new RangeError('Invalid hive ID');
        if (mesh.split) return book.rows(id).map(inspect).sort((a,b)=>a.taskId-b.taskId);
        return s.tasks.map(t=>({...snapshot(t),ticket:t.ticket,taskId:t.id}));
      },
      owns:(id,taskId) => !mesh.split || book.read(id,s.tasks[taskId-1].ticket)?.authority === id,
      write, report, select, toggle, wait,
    };

    function log(type,amount,fields={}) {
      s.events.push({ type, amount, epoch:mesh.epoch, time:s.time, robotId:null,
        taskId:null, target:null, from:null, bids:0, ...fields });
    }

    function toggle(split) {
      if (s.finished || typeof split !== 'boolean' || mesh.split === split) return false;
      if (split) {
        book = journal.create(++mesh.epoch,s.tasks.map(snapshot));
        byTicket = new Map(s.tasks.map(t=>[t.ticket,t]));
        views = mesh.replicas.map(() => ({
          known:s.tasks.length, delivered:s.stats.delivered,
          zones:s.zones.map(z=>({...z})),
          discovery:{ policy:s.discovery.policy, cursor:s.discovery.cursor },
        }));
        log('split',s.tasks.length);
      } else {
        const changed = book.merge();
        // Cross-check the reconciled dispatch state against actual custody
        // before shared dispatch is allowed to resume.
        const rows = book.rows(1);
        if (book.pending || rows.length !== s.tasks.length || rows.some(r => {
          const t = byTicket.get(r.taskId);
          return !t || t.target !== r.target || t.owner !== r.owner || t.status !== r.status ||
            book.read(2,r.taskId) !== r || book.read(3,r.taskId) !== r;
        })) throw new Error('Journal differs from physical custody');
        mesh.merges++;
        mesh.merged += changed;
        log('merged',changed);
        for (const r of mesh.replicas) r.pending = 0;
        views = book = byTicket = null;
      }
      mesh.split = split;
      mesh.awaiting = false;
      // An auction in flight predates the membership change. Its invitation
      // list must be rebuilt. Confirmed jobs keep their owners.
      for (const request of s.net.requests.values()) request.round = null;
      return true;
    }

    function write(id,t) {
      const prior = book.read(id,t.ticket);
      if (!prior && (t.status !== 'waiting' || region(t.target) !== id)) {
        throw new Error('Task missing from local dispatch');
      }
      if (byTicket.has(t.ticket) && byTicket.get(t.ticket) !== t) throw new Error('Duplicate sector ticket');
      if (t.owner !== null && s.drones[t.owner-1].hubId !== id) throw new Error('Remote task owner');
      if (!book.write(id,{taskId:t.ticket,authority:id,target:t.target,status:t.status,owner:t.owner})) return;
      const r = mesh.replicas[id-1], view = views[id-1];
      if (!prior) {
        byTicket.set(t.ticket,t);
        view.known++;
      }
      if (!prior?.revision) r.pending++;
      if (t.status === 'delivered') {
        r.localDelivered++;
        view.delivered++;
        mesh.localDelivered++;
      } else if (t.status === 'loading' || t.status === 'queued') {
        r.localAssigned++;
        mesh.localAssigned++;
      }
    }

    function report(z,delta) {
      const id = region(z.id);
      const local = views[id-1].zones[id-1];
      Object.assign(local,{ priority:z.priority, distance:z.distance });
      for (const t of s.tasks.slice(-delta)) write(id,t);
      log('localReport',delta,{hubId:id,target:z.id});
    }

    // Give each ready hive a turn in fixed order. The caller can provide a
    // smaller launch quota for the parallel flight scheduler. Assignment
    // still sees only this local replica's acknowledged backlog and credits.
    function select(available,recruit,limit=s.discovery.waveSize) {
      for (let i=0;i<3;i++) {
        const index = (turn+i)%3, id = index+1;
        const team = available.filter(d=>d.hubId===id);
        if (!team.length || !s.hubs[index].online) continue;
        const view = views[index];
        const tasks = [];
        for (const z of view.zones) z.waiting = z.delivered = z.assigned = 0;
        for (const row of book.rows(id)) {
          const z = view.zones[region(row.target)-1];
          if (row.status === 'delivered') z.delivered++;
          else if (row.status === 'waiting' && row.authority === id) {
            z.waiting++;
            tasks.push(byTicket.get(row.taskId));
          } else if (row.status !== 'waiting' && row.status !== 'open') z.assigned++;
        }
        if (!tasks.length) continue;
        tasks.sort((a,b)=>a.id-b.id);
        const selected = recruit(view,tasks,Math.min(team.length,limit));
        if (!selected.length) continue;
        turn = (index+1)%3;
        log('localWave',selected.length,{hubId:id});
        return {selected,crew:team.slice(0,selected.length)};
      }
      return null;
    }

    function wait() {
      if (mesh.awaiting || ((s.drill === 'regroup' || s.drill === 'economy' || s.drill === 'leadership' || s.drill === 'election') && s.time < 60) || (s.drill === 'partition' && s.time < 150) ||
          (s.drill === 'hub' && s.time < 105)) return;
      mesh.awaiting = true;
      log('syncWait',mesh.pending);
    }
  }

  const api = { attach, domain };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.HiveMesh = api;
})();
