// Battery points for one addressed plan packet. These are simulation
// coefficients, not measurements from a particular radio or airframe.
(function () {
  'use strict';
  const geo=typeof module!=='undefined' && module.exports ?
    require('./airspace.js') : globalThis.HiveAirspace;
  const TX=.00020, RX=.00010, RANGE_COST=.00010, REFERENCE=120;
  const txCost=r2=>TX+RANGE_COST*r2/(REFERENCE*REFERENCE);
  const relayBudget=(count,range)=>RX+count*txCost(range*range);
  const climb=dz=>dz>0 ? dz/12 : -dz/48;
  const height=p=>p.z ?? 0;

  // Before a reservation exists, keep enough charge for any of the legal
  // layers, including the strongest headwind in the flight forecast.
  function allowance(air,a,b,speed=36) {
    if (!a || !b) return Infinity;
    const blocks=air.closed ? air.restricted : air.buildings;
    const profiles=geo.profiles(a,b,blocks,air.levels);
    if (!profiles.length) return Infinity;
    const wind=air.mode==='wind' ? 5 : 0;
    const factor=speed/(speed-wind);
    let upper=0;
    for (const {path,length,level} of profiles) {
      let cost=length/24*factor*(1+level/800);
      for (let i=1;i<path.length;i++) cost+=climb(height(path[i])-height(path[i-1]));
      upper=Math.max(upper,cost);
    }
    return upper;
  }

  // Quoted flight cost includes completed motion. Protect only the unflown
  // portion so sending a packet does not reserve that energy twice.
  function remaining(plan,tick) {
    if (!plan) return 0;
    if (!plan.segments?.length) return plan.cost;
    let cost=0;
    for (let i=plan.index ?? 0;i<plan.segments.length;i++) {
      const {a,b,start,end,ratio}=plan.segments[i];
      if (end<=tick) continue;
      const part=(end-Math.max(start,tick))/(end-start);
      cost+=part*(Math.hypot(b.x-a.x,b.y-a.y)*ratio/24+climb(height(b)-height(a)));
    }
    return cost;
  }

  function counters() {
    return {txCount:0,rxCount:0,txCost:0,rxCost:0,total:0,blockedTx:0,blockedRx:0};
  }

  function attach(s) {
    const totals=counters();
    const budgets=new WeakMap();
    for (const d of s.drones) d.radioEnergy=counters();

    // Reuse geometry while the same job, pad and restriction remain in
    // effect. A phase change can precede traffic.prepare() on this tick.
    function budget(d) {
      const {state,leg,home,slot,taskId,itinerary,diversionHome}=d;
      const closed=s.airspace.closed;
      let b=budgets.get(d);
      if (b && b.plan===itinerary && b.state===state && b.leg===leg && b.home===home &&
          b.slot===slot && b.taskId===taskId && b.closed===closed && b.diversionHome===diversionHome) return b;
      const pickup=leg==='pickup' ? s.tasks[taskId-1].pickup : null;
      const goal=state==='returning' ? home : pickup || slot;
      const booked=itinerary?.phase===state && itinerary.leg===leg && itinerary.goal===goal;
      let next=0;
      if (!booked && state!=='drop') {
        next+=allowance(s.airspace,d,goal,state==='scouting' ? d.scanSpeed : 36);
      }
      if (pickup) next+=allowance(s.airspace,pickup,slot);
      if (state!=='returning') next+=allowance(s.airspace,slot,diversionHome || home);
      b={plan:itinerary,state,leg,home,slot,taskId,closed,booked,next,diversionHome};
      budgets.set(d,b);
      return b;
    }

    function available(d) {
      if (!['scouting','flight','drop','returning'].includes(d.state)) return 0;
      const b=budget(d);
      if (b.time!==s.time) {
        b.time=s.time;
        b.motion=b.booked ? remaining(b.plan,Math.round(s.time*30)) : 0;
      }
      const landing=d.state==='flight' ? 1 : d.state==='drop' ? 1-d.progress : 0;
      const free=d.battery-s.net.reserve-b.motion-b.next-landing;
      return Number.isFinite(free) ? Math.max(0,free) : 0;
    }

    function spend(d,cost,tx) {
      const local=d.radioEnergy;
      if (!(cost<=available(d))) {
        const blocked=tx ? 'blockedTx' : 'blockedRx';
        local[blocked]++;
        totals[blocked]++;
        return false;
      }
      d.battery-=cost;
      const count=tx ? 'txCount' : 'rxCount', field=tx ? 'txCost' : 'rxCost';
      local[count]++;
      totals[count]++;
      local[field]+=cost;
      totals[field]+=cost;
      local.total=local.txCost+local.rxCost;
      totals.total=totals.txCost+totals.rxCost;
      return true;
    }

    function tx(d,to) {
      const r2=(d.x-to.x)**2+(d.y-to.y)**2+(height(d)-height(to))**2;
      return spend(d,txCost(r2),true);
    }

    return Object.assign(totals,{available,relayBudget,tx,rx:d=>spend(d,RX,false)});
  }

  const api={attach,allowance,remaining};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else globalThis.HiveRadioEnergy=api;
})();
