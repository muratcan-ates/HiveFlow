#!/usr/bin/env node
'use strict';

// Compare actual complete missions. The skip counter measures opportunities
// on just one trace, so it is never used as an estimate of the other run.
const assert=require('node:assert/strict');
const {run,fmt}=require('./channel-sweep.js');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
const cost=x=>x.toFixed(3).replace('.',',');
const name={relay:'Sabit',adaptive:'Uyarlı',direct:'Doğrudan'};
let runs=0, delivered=0;

function checkEnergy(s) {
  const c=s.peers.channel, e=c.energy;
  for (const k of ['txCount','rxCount','txCost','rxCost','total','blockedTx','blockedRx']) {
    near(e[k],s.drones.reduce((n,d)=>n+d.radioEnergy[k],0));
  }
  assert.equal(e.txCount,c.sent);
  assert.equal(e.rxCount,c.received);
  near(e.total,e.txCost+e.rxCost);
  near(e.rxCost,.0001*e.rxCount);
  const a=c.adaptive;
  if (!a) return;
  const switches=s.events.filter(event=>event.type==='peerSwitch');
  assert.equal(a.switches,switches.length);
  assert.ok(a.switches<=a.elections && a.forwardedGroups<=a.elections);
  assert.ok(a.forwardedGroups<=c.forwarded);
  const unbilled=a.opportunities-a.skipped-(c.sent-c.forwarded);
  assert.ok(unbilled>=0 && unbilled<=e.blockedTx);
  for (const ev of switches) {
    assert.equal(new Set([ev.robotId,ev.from,ev.via]).size,3);
    assert.ok(ev.degree>0 && ev.reach>=0 && ev.reach+ev.degree<s.drones.length);
  }
}

function sweep(count,target,settings,channels=['relay','adaptive']) {
  console.log('\n### '+count+' robot · '+target+' kapsül\n');
  console.log('| Menzil | ms | Kayıp | Dizi | Kanal | Paket | İkinci adım | Radyo | Uçuş | Toplam pil | Merkez | Bitiş (sn) |');
  console.log('|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const [peerRange,delayMs,loss,seed] of settings) for (const channel of channels) {
    const s=run(count,target,delayMs,loss,seed,channel,{radioPower:true,peerRange});
    checkEnergy(s);
    const c=s.peers.channel, radio=c.energy.total, flight=s.airspace.energy;
    const row=[peerRange,delayMs,'%'+loss,seed,name[channel],c.sent,c.forwarded,
      cost(radio),cost(flight),cost(flight+radio),s.peers.fallbacks,fmt(s.time)];
    console.log('| '+row.join(' | ')+' |');
    runs++;
    delivered+=s.stats.delivered;
  }
}
sweep(36,100,[4,42,7,91].map(seed=>[120,300,20,seed]));
sweep(100,100,[[60,300,20,42],[120,300,20,42],[240,300,20,42],[120,100,20,42],
  [120,600,20,42],[120,300,0,42],[120,300,50,42],[120,300,100,42]]);
sweep(100,1000,[[120,300,20,42]],['direct','relay','adaptive']);
console.log('\n'+runs+' koşu · '+delivered+' teslimat · 0 temas · 0 saha ihlali');
