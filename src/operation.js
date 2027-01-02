// Charging ports and parking pads are separate resources. Every hive owns
// its own service queue. Optional parallel cohorts share one traffic guard.
(function () {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const network = node ? require('./network.js') : globalThis.HiveNetwork;
  const relay = node ? require('./relay.js') : globalThis.HiveRelay;
  const hubs = node ? require('./hubs.js') : globalThis.HiveHubs;
  const traffic = node ? require('./traffic.js') : globalThis.HiveTraffic;
  const dispatch = node ? require('./dispatch.js') : globalThis.HiveDispatch;
  const relocation = node ? require('./relocation.js') : globalThis.HiveRelocation;
  const {allowance,remaining} = node ? require('./radio-energy.js') : globalThis.HiveRadioEnergy;
  const LOAD_TIME = 2;
  const RETURN_TIME = 22;
  const MIN_START = 85;
  const point = ({x,y}) => ({x,y});

  function log(s,type,d,fields={}) {
    s.events.push({ type, time:s.time, robotId:d?.id ?? null, taskId:d?.taskId ?? null,
      target:d?.target ?? null, battery:d?.battery, from:null, bids:0,
      ...(s.hubs ? {hubId:d?.hubId ?? null} : {}), ...fields });
  }

  function site(s,d) {
    return s.hubs ? s.hubs[d.hubId-1] : s.operation;
  }

  function enqueue(s,d) {
    d.state = 'waiting';
    d.queuedAt = s.time;
    const queue=site(s,d).queue;
    // Committed or specialist work gets the next idle port without
    // interrupting active service or other committed work.
    if (d.preflight || d.scoutTopup || d.rescueTopup) {
      const next=queue.findIndex(id=>{
        const waiting=s.drones[id-1];
        return !waiting.preflight && !waiting.scoutTopup && !waiting.rescueTopup;
      });
      if (next>=0) queue.splice(next,0,d.id);
      else queue.push(d.id);
    } else queue.push(d.id);
    log(s,'waiting',d);
  }

  function admit(s,h) {
    const op = s.operation;
    while (h.queue.length && h.docks.length < h.ports) {
      const id = s.energy ? s.energy.admit(h) : h.queue.shift();
      const d = s.drones[id-1];
      const wait = s.time-d.queuedAt;
      h.docks.push(id);
      op.started++;
      op.waitTotal += wait;
      op.maxWait = Math.max(op.maxWait,wait);
      d.state = 'charging';
      log(s,'charging',d,{wait,...(s.energy ? {port:d.chargePort,goal:d.chargeGoal} : {})});
    }
  }

  function fill(s) {
    const op = s.operation;
    if (s.hubs) {
      // Aggregates are read-only views for the controls and completion test.
      for (const h of s.hubs) if (h.online) admit(s,h);
      op.docks = s.hubs.flatMap(h => h.docks);
      op.queue = s.hubs.flatMap(h => h.queue);
    } else admit(s,op);
    op.peakQueue = Math.max(op.peakQueue,op.queue.length);
  }

  function attach(s,target,ports) {
    if (!Number.isInteger(target) || target < 12 || target > 1000) {
      throw new RangeError('target must be an integer from 12 to 1000');
    }
    if (!Number.isInteger(ports) || ports < 1 || ports > 24) {
      throw new RangeError('ports must be an integer from 1 to 24');
    }
    s.operation = { target, ports, activePorts:ports, reassigned:0, diversions:0, rate:6, queue:[], docks:[], returns:0,
      cycles:0, started:0, reloads:0, peakQueue:0, waitTotal:0, maxWait:0,
      sorties:0, lastDelivery:null, loadingUntil:null, returnAt:null };
    if (s.dispatchMode==='adaptive') dispatch.attach(s.operation,s.predictiveCharging,s.adaptiveFleet,s.multiObjective,s.chargeBalance);
    if (s.parallel) s.operation.parallel = { cohorts:new Map(),started:0,completed:0,
      peak:0,overlap:0,overlapSeconds:0,airbornePeak:0,reservedPeak:0 };
    if (s.dynamicCapacity) s.operation.parallel.workload={
      moves:0,adaptiveMoves:0,plans:0,accepted:0,forecastEnergySaved:0,forecastReadySaved:0,
      incoming:[0,0,0],outgoing:[0,0,0],lastMove:null };
    if (s.predictiveCharging) s.operation.earlyReturn={batches:0,robots:0,rejected:0};
    if (s.chargeBalance) s.operation.balanceReturn={evaluated:0,accepted:0,guardRejected:0,energySaved:0,readySaved:0,tailSaved:0,arrivalSaved:0,last:null};
    if (s.relocation) s.operation.relocation={evaluated:0,accepted:0,arrived:0,failed:0,rejected:0,
      energy:0,seconds:0,readySaved:0,active:0,peak:0,last:null};
    if (s.relocationEfficiency) Object.assign(s.operation.relocation,{plannedEnergy:0,forecastTailSaved:0,deferred:0});
    if (s.multiObjective) s.operation.multiReturn={evaluated:0,accepted:0,guardRejected:0,energySaved:0,readySaved:0,tailSaved:0,arrivalSaved:0,last:null};
  }

  const parallelActive = s => !!s.operation.parallel?.cohorts.size;
  function capacity(s) {
    if (!s.operation.parallel) return 0;
    let used=s.operation.relocation?.active ?? 0;
    for (const c of s.operation.parallel.cohorts.values()) used+=c.members.length;
    return Math.max(0,s.discovery.waveSize-used);
  }

  // Specialist work still uses the exclusive recovery/relief path. An
  // ordinary cohort can overlap only other ordinary cohorts.
  function hiveFree(s,id) {
    const p=s.operation.parallel;
    return !!p && s.hubs[id-1].online && capacity(s)>0 &&
      ![...p.cohorts.values()].some(c=>c.hubId===id) &&
      !s.drones.some(d=>d.cohort==null && !d.relocating && (
        ['flight','drop','returning','loading','scouting'].includes(d.state) ||
        d.role==='carrier' && d.state==='done' && d.target ||
        d.preflight || d.scoutTopup && d.state!=='parked' || d.rescueTopup && d.state!=='parked'));
  }

  function releaseSeat(s,d,returned=false) {
    if (d.cohort==null) return;
    const p=s.operation.parallel;
    const c=p.cohorts.get(d.cohort);
    delete d.cohort;
    if (!c) return;
    const i=c.members.indexOf(d.id);
    if (i<0) throw new Error('Carrier absent from its cohort');
    c.members.splice(i,1);
    if (returned) c.returned++;
    if (c.members.length) return;
    p.cohorts.delete(c.id);
    p.completed++;
    log(s,'cohortComplete',null,{wave:c.id,hubId:c.hubId,amount:c.amount,
      returned:c.returned,departed:c.departedAt!=null});
  }

  function parallelMetrics(s,dt) {
    const p=s.operation.parallel;
    if (!p) return;
    const active=[...p.cohorts.values()].filter(c=>c.departedAt!=null).length;
    if (active>1) p.overlapSeconds+=dt;
    const airborne=s.drones.filter(d=>d.role==='carrier' && !d.staged && !d.pendingDeparture &&
      ['flight','drop','returning'].includes(d.state)).length;
    p.airbornePeak=Math.max(p.airbornePeak,airborne);
  }

  function prepare(s) {
    // Count physical deliveries including recoveries, never just assignments.
    for (const z of s.zones) {
      z.service = { first:null, last:null, by300:0, longestGap:null };
    }
    for (const d of s.drones) {
      d.home = point(d);
      d.charges = d.sorties = 0;
      if (d.role!=='carrier') continue;
      if (s.energy) {
        d.chargePort=null;
        d.chargeGoal=s.energy.goal(d.home);
      }
      if (d.battery < (d.chargeGoal ?? MIN_START)) enqueue(s,d);
    }
    fill(s);
  }

  function remove(s,id) {
    const d=s.drones[id-1];
    if (d.relocating) finishRelocation(s,d,false);
    if (s.parallel) releaseSeat(s,s.drones[id-1]);
    if (s.energy) {
      s.energy.cancel(id);
      s.drones[id-1].chargePort=null;
      delete s.drones[id-1].preflight;
      delete s.drones[id-1].scoutTopup;
      delete s.drones[id-1].rescueTopup;
      delete s.drones[id-1].diversionHome;
      delete s.drones[id-1].diversionHubId;
    }
    const h = site(s,s.drones[id-1]);
    if (!h) return; // Original scouts do not occupy a pad.
    for (const ids of [h.queue,h.docks,h.parked || []]) {
      const i = ids.indexOf(id);
      if (i !== -1) ids.splice(i,1);
    }
    fill(s);
  }

  function finishRelocation(s,d,arrived) {
    const r=s.operation.relocation,m=d.relocating;
    const seconds=s.time-m.started;
    r.active--;
    r[arrived?'arrived':'failed']++;
    r.seconds+=seconds;
    log(s,arrived?'relocateArrive':'relocateFailed',d,{sourceHubId:m.sourceHubId,
      destHubId:d.hubId,seconds,energy:m.energy,readySaved:m.readySaved});
    r.last=s.events.at(-1);
    delete d.relocating;
  }

  // An ordinary waiting carrier may free its old queue slot by actually
  // flying to a different hive. No pod, mission, or delivery is assigned.
  // Validation is intentionally repeated against the live ledgers after
  // planning; no source queue or pad changes on a rejected proposal.
  function reposition(s) {
    const op=s.operation,r=op.relocation;
    if (!r || s.finished || Math.round(s.time*30)%30 || !s.discovery ||
        s.stats.delivered!==op.target || s.tasks.length!==op.target ||
        op.parallel.cohorts.size || s.tasks.some(t=>t.status!=='delivered') ||
        s.mesh?.split || s.net.blackout || !s.hubs.every(h=>h.online) ||
        !capacity(s) || r.active>=Math.max(1,Math.min(4,Math.floor(s.discovery.waveSize/12))) ||
        s.net.pending || s.net.reservations.size || s.net.requests.size ||
        s.drones.some(d=>d.queue.length || d.preflight || d.rescueTopup || d.scoutTopup ||
          d.role==='carrier' && !d.relocating && d.cohort==null &&
          (['flight','drop','returning','loading','scouting'].includes(d.state) ||
            d.state==='done' && d.target))) return;
    // Avoid borrowing a carrier seat while unserved medical work is known.
    if (s.priority?.waiting) return;
    const result=relocation.plan(s);
    r.evaluated+=result.evaluated;
    if (s.relocationEfficiency) r.deferred+=result.deferred??0;
    const equal=(a,b)=>!!a && !!b && a.x===b.x && a.y===b.y;
    function reject() { r.rejected++; }
    for (const route of result.routes.slice(0,1)) {
      const d=s.drones[route.robotId-1],from=s.hubs[route.fromHubId-1],to=s.hubs[route.hubId-1];
      if (!d || !from?.online || !to?.online || from===to || d.hubId!==from.id ||
          d.state!=='waiting' || d.role!=='carrier' || d.cohort!=null || d.taskId!=null ||
          d.target || d.queue.length || d.preflight || d.scoutTopup || d.rescueTopup ||
          d.diversionHome || d.relocating || d.relocationCount || !equal(d,d.home) || d.z>1e-9 ||
          !from.queue.includes(d.id) || from.docks.includes(d.id) ||
          !to.pads.some(p=>equal(p,route.home)) ||
          s.drones.some(k=>k.state!=='failed' && [k.home,k.diversionHome,k.relocating?.origin]
            .some(p=>equal(p,route.home)))) { reject(); continue; }
      const proposal=traffic.checkRelocation(s,route),flight=proposal.flight;
      if (!flight || d.battery-flight.cost<s.net.reserve+1-1e-8) { reject(); continue; }
      const seconds=flight.arrival/30-s.time;
      // The forecast already covers a two-second ground hold and the
      // conservative route allowance. A larger exact reservation would
      // change the destination workload that the proposal proved safe.
      if (seconds>route.seconds+2+1e-9 || flight.cost>route.allowance+1e-9) {
        reject(); continue;
      }
      const penalty=Math.max(0,seconds-route.seconds)+Math.max(0,flight.cost-route.cost)/op.rate;
      const saved=route.readySaved-penalty;
      if (!Number.isFinite(saved) || saved<=0) { reject(); continue; }
      // The source pad remains claimed until arrival, even if departure is
      // staged. Another diversion may not promise that still-occupied pad.
      from.queue.splice(from.queue.indexOf(d.id),1);
      d.relocating={sourceHubId:from.id,destHubId:to.id,origin:point(d),
        started:s.time,readySaved:saved,energy:0};
      d.relocationCount=(d.relocationCount ?? 0)+1;
      Object.assign(d,{home:route.home,hubId:to.id,state:'returning',leg:null,
        target:null,slot:null,vx:0,vy:0,returnFrom:point(d),chargePort:null});
      traffic.commitRelocation(s,proposal);
      s.energy.book([d]);
      op.returnAt=s.time;
      r.active++;
      r.peak=Math.max(r.peak,r.active);
      r.accepted++;
      r.readySaved+=saved;
      if (s.relocationEfficiency) {
        r.plannedEnergy+=flight.cost;
        r.forecastTailSaved+=route.tailSaved;
      }
      op.parallel.reservedPeak=Math.max(op.parallel.reservedPeak,s.discovery.waveSize-capacity(s));
      log(s,'relocateStart',d,{sourceHubId:from.id,destHubId:to.id,
        seconds,energy:flight.cost,readySaved:saved,...(s.relocationEfficiency?{tailSaved:route.tailSaved}:{})});
      r.last=s.events.at(-1);
      fill(s);
    }
  }

  function assignHub(s,d,task) {
    task.hubId = d.hubId;
    if (task.displacedFrom && task.displacedFrom !== d.hubId) {
      s.operation.reassigned++;
      log(s,'reassigned',d,{taskId:task.id,target:task.target,previousHubId:task.displacedFrom});
    }
    delete task.displacedFrom;
  }

  // A 500-pad site can be smaller than the fleet. Include every live home
  // at the remaining sites and every craft still away from a closed site.
  function canDivert(s,closing) {
    const open = h=>h.online && h!==closing;
    const capacity = s.hubs.reduce((n,h)=>n+(open(h) ? h.pads.length : 0),0);
    let needed = 0;
    for (const d of s.drones) {
      if (!d.hubId || d.state==='failed' || d.state==='parked') continue;
      if (open(s.hubs[d.hubId-1]) || d.state==='returning' || d.state==='drop' ||
          (d.state==='flight' && !d.pendingDeparture) || (d.state==='done' && d.target) ||
          d.role==='scout') needed++;
      if (d.relocating && open(s.hubs[d.relocating.sourceHubId-1])) needed++;
    }
    return needed<=capacity;
  }

  // Returning aircraft already have an actual route. For outgoing aircraft
  // a closure must also leave distinct reachable pads after their deliveries.
  // Forecast the unfinished flight, the drop and conservative headwind
  // return budgets before altering any facility or task ledger.
  function futureReturn(s,preview) {
    const group=[];
    for (const d of s.drones) {
      if (!d.hubId || d.state==='failed' || d.state==='parked') continue;
      let cost=0, end=d;
      if (d.role==='carrier' && ((d.state==='flight' && !d.pendingDeparture) ||
          d.state==='drop' || (d.state==='done' && d.target))) {
        if (d.state==='flight') {
          const pickup=d.leg==='pickup' ? s.tasks[d.taskId-1].pickup : null;
          const goal=pickup || d.slot;
          const plan=d.itinerary;
          cost=plan?.phase===d.state && plan.leg===d.leg ?
            remaining(plan,Math.round(s.time*30)) : allowance(s.airspace,d,goal);
          if (pickup) cost+=allowance(s.airspace,pickup,d.slot);
          cost+=1;
          end=d.slot;
        } else if (d.state==='drop') {
          cost=1-d.progress;
          end=d.slot;
        }
      } else if (d.role==='scout' && ['scouting','watch'].includes(d.state)) {
        // A relief scout may have to resume its carrier role later.
        const zone=s.zones.find(z=>z.id===d.target);
        end=d.state==='watch' ? d : {x:zone.x-30,y:zone.y,z:0};
        if (d.state==='scouting') cost=allowance(s.airspace,d,end,d.scanSpeed);
      } else continue;
      // With overlapping cohorts, only aircraft whose planned home closes
      // need a new pad. All other pad claims must stay intact.
      if (s.parallel && preview.hubs[d.hubId-1].online &&
          (!d.diversionHubId || preview.hubs[d.diversionHubId-1].online)) continue;
      group.push({...d,x:end.x,y:end.y,z:0,battery:d.battery-cost-1});
    }
    if (s.parallel ? !group.length : !group.some(d=>!preview.hubs[d.hubId-1].online)) return [];
    return hubs.plan({...preview,energySafety:true},group);
  }

  // Closing a facility does not fail its robots. Grounded work is released
  // exactly once; airborne work keeps its owner and its physical destination.
  function setHub(s,id,online) {
    if (s.finished || !Number.isInteger(id) || typeof online !== 'boolean') return false;
    const h = s.hubs[id-1];
    if (!h || h.online === online || (!online && !s.hubs.some(k => k !== h && k.online))) return false;
    // Try the diversion on a snapshot before changing queues, task ownership
    // or radio journals. Keep the reservations of all other flights intact.
    let routes, future;
    if (!online && s.drones.length>500 && !canDivert(s,h)) {
      s.airspace.lastError = 'capacity';
      log(s,'hubRejected',null,{hubId:id,reason:'capacity'});
      return false;
    }
    const affected = s.drones.filter(d => d.state === 'returning' && d.hubId === id);
    const preview = !online && {...s,hubs:s.hubs.map(k=>k===h ? {...k,online:false} : k)};
    if (s.energy && !online) {
      future=futureReturn(s,preview);
      if (!future) {
        s.airspace.lastError='energy';
        log(s,'hubRejected',null,{hubId:id,reason:'energy'});
        return false;
      }
    }
    if (s.parallel && future?.length) {
      const promised=new Map(future.map(r=>[r.robotId,r]));
      preview.drones=s.drones.map(d=>promised.has(d.id) ?
        {...d,diversionHome:promised.get(d.id).home,diversionHubId:promised.get(d.id).hubId} : d);
    }
    if (s.airspace && !online && affected.length) {
      routes = hubs.plan(preview,affected);
      const reason = routes ? traffic.checkReturn(preview,routes) : 'energy';
      if (reason) {
        s.airspace.lastError = reason;
        log(s,'hubRejected',null,{hubId:id,reason});
        return false;
      }
    }
    if (s.airspace) s.airspace.lastError = null;
    h.online = online;
    if (future) for (const {robotId,hubId,home} of future) {
      const d=s.drones[robotId-1];
      d.diversionHome=home;
      if (s.parallel) d.diversionHubId=hubId;
    }
    s.operation.activePorts += online ? h.ports : -h.ports;
    if (online) {
      log(s,'hubUp',null,{hubId:id,amount:h.parked.length});
      for (const robotId of h.parked) {
        const d = s.drones[robotId-1];
        // Paused sessions retain their port. Waiting robots keep their
        // original timestamp so an outage cannot erase time in line.
        d.state = d.resumeState;
        delete d.resumeState;
        if (d.state === 'charging') {
          h.docks.push(d.id);
          log(s,'chargeResumed',d);
        } else if (d.state === 'waiting') h.queue.push(d.id);
      }
      h.parked.length = 0;
      fill(s);
      return true;
    }
    const ground = s.drones.filter(d => d.hubId === id && d.role === 'carrier' &&
      (d.state === 'loading' || (d.pendingDeparture && d.state === 'flight') || (d.state === 'done' && !d.target)));
    log(s,'hubDown',null,{hubId:id,amount:ground.filter(d => d.taskId != null).length});
    // Retain progress, and place interrupted sessions before the waiting line
    // at restoration. The other sites never borrow the failed site's ports.
    h.parked.push(...h.docks,...h.queue,...ground.map(d => d.id));
    h.docks.length = h.queue.length = 0;
    for (const robotId of h.parked) {
      const d = s.drones[robotId-1];
      d.resumeState = d.state === 'charging' || d.state === 'waiting' ? d.state : 'done';
      s.energy?.cancel(d.id);
      const job = d.taskId ?? d.queue[0];
      if (job != null) {
        const task = s.tasks[job-1];
        task.displacedFrom = id;
        task.hubId = null;
        relay.withdraw(s,d,'parked');
        delete d.preflight;
        d.slot = d.target = null;
      }
      d.state = 'parked';
      if (s.parallel) releaseSeat(s,d);
    }
    fill(s);
    if (affected.length) {
      const returning = routes ? affected : s.drones.filter(d => d.state === 'returning');
      startReturn(s,returning,true,routes);
    }
    return true;
  }

  // Relief scouts and recovery routes can be longer than ordinary sorties.
  // Never let an ordinary mission budget stand in for that extra route.
  function prepareScout(s,d) {
    if (!s.energy || d.battery>=100-1e-9) return true;
    if (!s.drones.some(r=>r.scoutTopup && r.state!=='parked')) {
      d.scoutTopup=true;
      topUp(s,d);
    }
    return false;
  }

  function topUp(s,d) {
    d.chargeGoal=100;
    s.energy.topups++;
    enqueue(s,d);
    fill(s);
  }

  // The radio auction retains task ownership. This preparation merely
  // puts a physically eligible carrier in the next charging slot.
  function prepareRescue(s) {
    if (s.drones.some(d=>d.rescueTopup && d.state!=='parked')) return true;
    for (const id of s.net.requests.keys()) {
      const task=s.tasks[id-1];
      let best=null;
      for (const d of s.drones) {
        if (d.role!=='carrier' || d.state!=='done' || d.target || d.queue.length || d.hops==null ||
            (s.mesh.split && !s.mesh.owns(d.hubId,id))) continue;
        if (network.canLaunch(d,task,s)) return true;
        if (d.battery<100 && (!best || d.battery>best.battery) &&
            network.canLaunch({...d,battery:100},task,s)) best=d;
      }
      if (best) {
        best.rescueTopup=true;
        topUp(s,best);
        return true;
      }
    }
    return false;
  }

  function load(s,count,cohort) {
    if (s.parallel) {
      const p=s.operation.parallel;
      if (!cohort || !Number.isInteger(cohort.id) || p.cohorts.has(cohort.id) ||
          !Number.isInteger(count) || count<1 || count!==cohort.members.length ||
          count>capacity(s) || new Set(cohort.members).size!==count ||
          [...p.cohorts.values()].some(c=>c.hubId===cohort.hubId) ||
          cohort.members.some(id=>{
            const d=s.drones[id-1];
            return !d || d.cohort!==cohort.id || d.hubId!==cohort.hubId || d.state!=='loading';
          })) throw new Error('Invalid parallel cohort');
      Object.assign(cohort,{amount:count,returned:0,loadingUntil:s.time+LOAD_TIME,phase:'loading',departedAt:null});
      p.cohorts.set(cohort.id,cohort);
      p.started++;
      p.peak=Math.max(p.peak,p.cohorts.size);
      p.reservedPeak=Math.max(p.reservedPeak,s.discovery.waveSize-capacity(s));
      log(s,'loading',null,{wave:cohort.id,hubId:cohort.hubId,amount:count});
    } else {
      s.operation.loadingUntil = s.time + LOAD_TIME;
      log(s,'loading',null,{wave:s.discovery.wave+1,amount:count});
    }
    if (!s.energy) return;
    for (const d of cohort ? cohort.members.map(id=>s.drones[id-1]) : s.drones) {
      if (d.state!=='loading') continue;
      d.chargeGoal=s.energy.required(d,d.slot);
      if (d.battery+1e-9>=d.chargeGoal) continue;
      s.energy.topups++;
      d.preflight=true;
      enqueue(s,d);
    }
    fill(s);
  }

  function depart(s,d,task) {
    if (s.energy) d.departureCharge=d.battery;
    if (s.airspace) {
      // The task has a reservation but is still grounded until its first tick.
      d.pendingDeparture = true;
      if (s.mesh?.split) s.mesh.write(d.hubId,task);
    } else leave(s,d,task);
  }

  function leave(s,d,task) {
    if (s.airspace) d.pendingDeparture = false;
    if (s.parallel && d.cohort!=null) {
      const p=s.operation.parallel,c=p.cohorts.get(d.cohort);
      if (c.departedAt==null) {
        if ([...p.cohorts.values()].some(k=>k!==c && k.departedAt!=null)) p.overlap++;
        c.departedAt=s.time;
      }
    }
    const recovery = task.transfers > 0;
    const reload = !recovery && d.sorties > 0;
    if (s.hubs) {
      assignHub(s,d,task);
      if (s.mesh?.split && !s.airspace) s.mesh.write(d.hubId,task);
      site(s,d).departures++;
    }
    if (reload) s.operation.reloads++;
    if (s.operation.dispatch && d.sorties===0) s.operation.dispatch.unique++;
    s.operation.sorties++;
    d.sorties++;
    const partial=d.departureCharge<100-1e-9;
    if (s.energy && partial) s.energy.early++;
    log(s,'sortie',d,{wave:task.wave,recovery,reload,
      ...(s.energy ? {partial,goal:d.chargeGoal,departureCharge:d.departureCharge} : {})});
  }

  function takeOff(s,frames,cohort) {
    if (cohort) {
      cohort.loadingUntil=null;
      cohort.phase='flight';
    } else s.operation.loadingUntil = null;
    const allocations = {A:0,B:0,C:0};
    const origins = s.drones.map(point);
    const goals = origins.slice();
    let amount = 0;
    for (const d of cohort ? cohort.members.map(id=>s.drones[id-1]) : s.drones) {
      if (d.state !== 'loading') continue;
      const task = s.tasks[d.taskId-1];
      task.status = d.state = 'flight';
      d.leg = 'deliver';
      goals[d.id-1] = d.slot;
      allocations[d.target]++;
      amount++;
      depart(s,d,task);
    }
    // All members could have failed before taking off.
    if (!amount) return;
    frames[0] = { time:s.time, points:origins };
    const travel = s.hubs ? hubs.duration(Math.max(...origins.map((p,i) =>
      Math.hypot(goals[i].x-p.x,goals[i].y-p.y)))) : 22;
    frames[1] = { time:s.time+travel, points:goals };
    log(s,'wave',null,{wave:cohort ? cohort.id : ++s.discovery.wave,amount,allocations,
      ...(cohort ? {hubId:cohort.hubId} : {})});
  }

  function delivered(s,d,task) {
    if (s.hubs) site(s,d).delivered++;
    const service = s.zones[task.zoneIndex].service;
    service.first ??= s.time;
    if (s.time <= 300) service.by300++;
    if (service.last !== null) {
      service.longestGap = Math.max(service.longestGap ?? 0,s.time-service.last);
    }
    service.last = s.time;
    s.operation.lastDelivery = s.time;
    log(s,'delivered',d,{taskId:task.id,wave:task.wave});
  }

  // Plan the cohort atomically. A diversion starts from the true position,
  // including for members whose pad changes when crossing paths are untangled.
  function startReturn(s,group,reroute=false,preset,early=false) {
    const op = s.operation;
    if (s.hubs) {
      const view = op.dispatch && !reroute && !preset ? dispatch.returnView(s,group) : s;
      let routes = preset;
      let workloadChoice;
      const workload=op.parallel?.workload;
      // Rebalancing is a physical return decision, never a reassignment
      // of a committed task or an isolated journal. Keep emergency and
      // specialist routes on their original safety path.
      const share=!!workload && !reroute && !preset && !s.mesh.split && !s.net.blackout &&
        group.every(d=>d.cohort!=null && !d.diversionHome && s.hubs[d.hubId-1].online);
      if (!routes && share) {
        workloadChoice=hubs.workloadPlan({...view,energySafety:true},group);
        routes=workloadChoice.routes;
      }
      if (!routes && s.parallel) {
        // Honor future diversion promises established by the closure check.
        // A subsequent ordinary return may use neither those pads nor the
        // distinct home of a still-airborne carrier outside this cohort.
        const promised=group.filter(d=>d.diversionHubId && s.hubs[d.diversionHubId-1].online &&
          d.battery-allowance(s.airspace,d,d.diversionHome)>=s.net.reserve-1e-9);
        const rest=group.filter(d=>!promised.includes(d));
        const safety={...view,energySafety:true};
        const extra=hubs.plan(safety,rest);
        if (extra) routes=[...promised.map(d=>({robotId:d.id,hubId:d.diversionHubId,home:d.diversionHome})),...extra];
        else routes=hubs.plan(safety,group);
      }
      routes ??= hubs.plan(view,group);
      if (early) {
        // Early departures leave a still-active outbound cohort. Check the
        // complete proposed traffic transaction on copies before altering
        // a single parking claim or service reservation.
        if (!routes || previewReturn(s,group,routes)) return false;
      }
      if (!routes) {
        s.finished = s.stranded = true;
        s.endReason = 'noHub';
        log(s,'stranded',null,{reason:s.endReason});
        return;
      }
      let predictiveChoice=null,objectiveChoice=null;
      if (s.predictiveCharging && share && !early) {
        const proposal=hubs.predictivePlan({...view,energySafety:true},group,routes);
        const m=s.energy.predictive;
        if (proposal.evaluated) m.plans++;
        if (proposal.accepted) {
          if (previewReturn(s,group,proposal.routes)) m.guardRejected++;
          else {
            routes=proposal.routes;
            predictiveChoice=proposal;
          }
        }
      }
      if (s.multiObjective && share) {
        const proposal=hubs.multiObjectivePlan({...view,energySafety:true},group,routes);
        const m=op.multiReturn;
        if (proposal.evaluated) m.evaluated+=typeof proposal.evaluated==='number' ? proposal.evaluated : 1;
        if (proposal.accepted) {
          if (previewReturn(s,group,proposal.routes)) m.guardRejected++;
          else {
            routes=proposal.routes;
            objectiveChoice=proposal;
          }
        }
      }
      if (s.chargeBalance && share) {
        const proposal=hubs.balancePlan({...view,energySafety:true},group,routes);
        const m=op.balanceReturn;
        if (proposal.evaluated) m.evaluated+=proposal.evaluated;
        if (proposal.accepted) {
          if (previewReturn(s,group,proposal.routes)) m.guardRejected++;
          else {
            routes=proposal.routes;
            objectiveChoice=predictiveChoice=null;
            if (workloadChoice?.accepted) workloadChoice={...workloadChoice,accepted:false};
            m.accepted++;
            for (const key of ['energySaved','readySaved','tailSaved','arrivalSaved']) m[key]+=proposal[key];
            log(s,'balanceReturn',null,{amount:group.length,accepted:true,hubId:group[0].hubId,
              energySaved:proposal.energySaved,readySaved:proposal.readySaved,
              tailSaved:proposal.tailSaved,arrivalSaved:proposal.arrivalSaved,
              loadBefore:proposal.loadBefore,loadAfter:proposal.loadAfter});
            m.last=s.events[s.events.length-1];
          }
        }
      }
      if (objectiveChoice) {
        const proposal=objectiveChoice,m=op.multiReturn;
        predictiveChoice=null;
        if (workloadChoice?.accepted) workloadChoice={...workloadChoice,accepted:false};
        m.accepted++;
        for (const key of ['energySaved','readySaved','tailSaved','arrivalSaved']) m[key]+=proposal[key];
        log(s,'objectiveReturn',null,{amount:group.length,accepted:true,hubId:group[0].hubId,
          energySaved:proposal.energySaved,readySaved:proposal.readySaved,
          tailSaved:proposal.tailSaved,arrivalSaved:proposal.arrivalSaved});
        m.last=s.events[s.events.length-1];
      }
      if (predictiveChoice) {
        const m=s.energy.predictive;
        if (workloadChoice?.accepted) workloadChoice={...workloadChoice,accepted:false};
        m.accepted++;
        m.forecastEnergySaved+=predictiveChoice.energySaved;
        m.forecastReadySaved+=predictiveChoice.readySaved;
        m.forecastTailSaved+=predictiveChoice.tailSaved;
        log(s,'predictiveReturn',null,{amount:group.length,accepted:true,
          hubId:group[0].hubId,energySaved:predictiveChoice.energySaved,
          readySaved:predictiveChoice.readySaved,tailSaved:predictiveChoice.tailSaved});
      }
      if (workloadChoice?.evaluated) workload.plans++;
      if (workloadChoice?.accepted) {
        workload.accepted++;
        workload.forecastEnergySaved+=workloadChoice.energySaved;
        workload.forecastReadySaved+=workloadChoice.readySaved;
      }
      for (const {robotId,hubId,home} of routes) {
        const d = s.drones[robotId-1];
        const previousHubId = d.hubId;
        d.hubId = hubId;
        d.home = home;
        if (d.relocating) d.relocating.destHubId=hubId;
        if (hubId !== previousHubId) {
          if (s.energy) s.energy.moved++;
          const diverted = !s.hubs[previousHubId-1].online || reroute;
          if (diverted) op.diversions++;
          log(s,diverted ? 'diverted' : 'returnPlan',d,{previousHubId});
          if (share && !diverted) {
            const adaptive=!!workloadChoice?.accepted;
            workload.moves++;
            if (adaptive) workload.adaptiveMoves++;
            workload.incoming[hubId-1]++;
            workload.outgoing[previousHubId-1]++;
            log(s,'workloadMove',d,{previousHubId,adaptive});
            workload.lastMove=s.events[s.events.length-1];
          }
        }
      }
    }
    op.returnAt = s.time;
    op.returnDuration = s.hubs ? hubs.duration(Math.max(...group.map(d =>
      Math.hypot(d.x-d.home.x,d.y-d.home.y)))) : RETURN_TIME;
    for (const d of group) {
      if (s.energy) delete d.diversionHome;
      if (s.parallel) delete d.diversionHubId;
      d.returnFrom = point(d);
      d.state = 'returning';
      d.vx = d.vy = 0;
      if (!reroute) log(s,'returning',d);
    }
    s.energy?.book(group);
    // The ordinary radio snapshot was taken before dispatch. An emergency
    // landing at a different hive changes the robot's isolated network now.
    if (s.mesh?.split) network.refresh(s);
    return true;
  }

  // The existing diversion guard expects drones already in the return
  // state. A speculative new leg must use a read-only state snapshot.
  function previewReturn(s,group,routes) {
    const ids=new Set(group.map(d=>d.id));
    const drones=s.drones.map(d=>ids.has(d.id) ? {...d,state:'returning'} : d);
    return traffic.checkReturn({...s,drones},routes);
  }

  function returnMove(s,d,m) {
    const t = Math.min(1, (s.time-s.operation.returnAt)/s.operation.returnDuration);
    const k = 1-t*t*(3-2*t);
    m.x = d.home.x+(d.returnFrom.x-d.home.x)*k-d.x;
    m.y = d.home.y+(d.returnFrom.y-d.home.y)*k-d.y;
    const length = Math.hypot(m.x,m.y);
    if (length > 2.5) {
      m.x *= 2.5/length;
      m.y *= 2.5/length;
    }
  }

  function charge(s,h,dt) {
    let changed = false;
    for (let i = 0; i < h.docks.length;) {
      const d = s.drones[h.docks[i]-1];
      const goal=d.chargeGoal ?? 100;
      const before=d.battery;
      d.battery += s.operation.rate*dt;
      if (d.battery>=goal-1e-9) d.battery=Math.max(before,goal);
      if (s.energy) s.energy.added+=d.battery-before;
      if (d.battery < goal-1e-9) { i++; continue; }
      d.charges++;
      h.cycles++;
      if (s.hubs) s.operation.cycles++;
      h.docks.splice(i,1);
      if (d.scoutTopup) delete d.scoutTopup;
      if (d.rescueTopup) delete d.rescueTopup;
      d.state = d.preflight ? 'loading' : 'done';
      if (d.preflight) {
        delete d.preflight;
        const c=s.operation.parallel?.cohorts.get(d.cohort);
        if (c) c.loadingUntil=s.time+LOAD_TIME;
        else s.operation.loadingUntil=s.time+LOAD_TIME;
      }
      if (s.energy) {
        const partial=d.battery<100-1e-9;
        if (partial) s.energy.partial++;
        log(s,'charged',d,{goal,partial,port:d.chargePort});
        d.chargePort=null;
      } else log(s,'charged',d);
      changed = true;
    }
    return changed;
  }

  function advance(s,dt,frames) {
    const op = s.operation;
    parallelMetrics(s,dt);
    s.energy?.balance?.occupy(dt);
    let changed = false;
    // Complete the current sessions at every site before admitting arrivals.
    if (s.hubs) {
      for (const h of s.hubs) if (h.online && charge(s,h,dt)) changed = true;
    } else changed = charge(s,op,dt);
    if (op.returnAt !== null && (s.airspace || s.time+1e-9 >= op.returnAt+op.returnDuration)) {
      let flying = false;
      for (const d of s.drones) {
        if (d.state !== 'returning') continue;
        if (d.z>1e-9 || network.travelCost(d,d.home) > 1e-10) { flying = true; continue; }
        d.vx = d.vy = 0;
        d.target = d.slot = d.returnFrom = null;
        if (d.relocating) finishRelocation(s,d,true);
        else {
          op.returns++;
          log(s,'home',d);
        }
        if (s.energy && d.battery>=d.chargeGoal-1e-9) {
          s.energy.cancel(d.id);
          d.state='done';
        } else enqueue(s,d);
        if (s.parallel) releaseSeat(s,d,true);
        changed = true;
      }
      if (!flying) op.returnAt = null;
    }
    if (changed) fill(s);
    if (s.parallel) {
      for (const c of [...op.parallel.cohorts.values()]) {
        for (const id of c.members.slice()) {
          const d=s.drones[id-1];
          if (d.state==='failed' || d.state==='parked') releaseSeat(s,d);
        }
        if (c.members.length && c.phase==='loading' && s.time+1e-9>=c.loadingUntil &&
            !c.members.some(id=>s.drones[id-1].preflight)) takeOff(s,frames,c);
      }
      op.loadingUntil=[...op.parallel.cohorts.values()].filter(c=>c.phase==='loading')
        .reduce((t,c)=>t==null ? c.loadingUntil : Math.min(t,c.loadingUntil),null);
    } else if (op.loadingUntil !== null && s.time+1e-9 >= op.loadingUntil &&
        (!s.energy || !s.drones.some(d=>d.preflight))) takeOff(s,frames);
    reposition(s);
    s.energy?.balance?.sample();
  }

  function busy(s) {
    const op = s.operation;
    if (parallelActive(s)) {
      for (const c of [...op.parallel.cohorts.values()]) {
        if (c.phase!=='flight') continue;
        const group=c.members.map(id=>s.drones[id-1]);
        if (s.predictiveCharging) {
          // At most one early batch per cohort, only after all configured
          // demand has been acknowledged and assigned. New needs and
          // failures still use the normal exclusive recovery logic.
          const done=group.filter(d=>d.state==='done'&&d.target);
          const outbound=group.filter(d=>!done.includes(d)&&d.state!=='returning');
          if (!outbound.length) {
            c.phase='returning';
            if (done.length) startReturn(s,done);
            if (s.finished) break;
            continue;
          }
          const finalWork=!s.mesh.split&&!s.net.blackout&&s.hubs.every(h=>h.online)&&
            s.tasks.length===op.target&&!s.net.pending&&!s.net.reservations.size&&!s.net.requests.size&&
            !s.zones.some(z=>z.waiting)&&!s.tasks.some(t=>t.status==='open'||t.status==='waiting')&&
            !s.drones.some(d=>d.queue.length);
          if (!c.earlyAttempt && done.length>0 && done.length>=Math.ceil(group.length/2) &&
              finalWork && !group.some(d=>d.diversionHome)) {
            c.earlyAttempt=true;
            if (startReturn(s,done,false,undefined,true)) {
              op.earlyReturn.batches++;
              op.earlyReturn.robots+=done.length;
              log(s,'earlyReturn',null,{wave:c.id,hubId:c.hubId,amount:done.length});
            } else op.earlyReturn.rejected++;
          }
          if (s.finished) break;
          continue;
        }
        if (!group.every(d=>d.state==='done' && d.target)) continue;
        c.phase='returning';
        startReturn(s,group);
        if (s.finished) break;
      }
      return true;
    }
    if ((!s.parallel && op.loadingUntil !== null) || s.drones.some(d => d.state === 'flight' ||
        d.state === 'drop' || d.state === 'scouting' || d.state === 'returning')) return true;
    op.returnAt = null;
    const group = s.drones.filter(d => d.role === 'carrier' && d.state === 'done' && d.target);
    if (!group.length) return false;
    startReturn(s,group);
    return true;
  }

  function recover(s,diameter) {
    if (!s.drones.some(d => d.queue.length)) return false;
    // One recovered pod per flight. Its landing pad may be reused by a
    // different cohort, so keep that flight out of the regular traffic.
    relay.launch(s,diameter,depart,true);
    return s.drones.some(d => d.state === 'flight');
  }

  const api = { attach, prepare, prepareScout, prepareRescue, remove, setHub, assignHub, load, leave, delivered, returnMove, advance, busy, recover, capacity, hiveFree, parallelActive };
  if (node) module.exports = api;
  else globalThis.HiveOperation = api;
})();
