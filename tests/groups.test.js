'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {create,RADIUS}=require('../src/engine.js');
const {attach}=require('../src/groups.js');
const {propose}=require('../src/peers.js');

const config={scenario:'continuous',count:36,target:100,hiveMode:'smart',environment:'wind',
  altitude:'layers',coordination:'local',policy:'fairDance',autoFail:false,seed:4,
  channel:'adaptive',subswarm:true};

function world(rows) {
  const s={time:0,net:{blackout:false},mesh:{split:false},peers:{enabled:true,range:60},events:[],
    drones:rows.map((fields,i)=>({id:i+1,taskId:i+1,x:0,y:0,z:0,battery:80,hubId:1,
      role:'carrier',state:'flight',leg:'deliver',target:'A',...fields}))};
  attach(s);
  s.groups.refresh();
  return s;
}

test('subgroups are optional and require a local, adaptive plan channel',()=>{
  assert.throws(()=>create({...config,subswarm:1}),RangeError);
  for (const channel of ['instant','direct','relay']) {
    assert.throws(()=>create({...config,channel}),RangeError);
  }
  const s=create({drill:'economy'});
  assert.equal(s.groups,undefined);
  assert.equal(s.failLeader,undefined);
  assert.equal(create(config).failLeader(),false);
});

test('direct 3D contact count wins over battery, with a stable incumbent and deterministic succession',()=>{
  const s=world([{x:-60,battery:95},{battery:60},{z:60,battery:90},{z:60.1,battery:90}]);
  const g=s.groups;
  // 1 and 3 are both exactly on the range boundary of 2. Robot 4
  // is outside that boundary, though it can hear 3.
  assert.equal(g.teams[0].leader,3);
  assert.equal(g.teamOf(1),undefined);
  s.drones[3].state='failed';
  s.drones[2].z=59;
  g.refresh(true);
  assert.equal(g.teamOf(2).leader,3);
  s.drones[2].muted=true;
  g.refresh(true);
  assert.equal(g.teamOf(1).leader,1);
  assert.equal(g.failovers,0);
  const line=world([{x:-60,battery:99},{battery:10},{z:60,battery:99}]);
  assert.equal(line.groups.teamOf(1).leader,2);
  const tie=world([{battery:10},{battery:99},{battery:99}]);
  assert.equal(tie.groups.candidate,2);
  tie.drones[0].battery=100;
  tie.groups.refresh(true);
  assert.equal(tie.groups.candidate,2);
  const id=tie.groups.teamOf(2).id;
  tie.drones[1].state='failed';
  tie.groups.refresh();
  assert.equal(tie.groups.teamOf(1).id,id);
  assert.equal(tie.groups.last.from,2);
  assert.equal(tie.groups.last.robotId,1);
  assert.equal(tie.groups.failovers,1);
  tie.drones[0].state='failed';
  tie.groups.refresh();
  assert.equal(tie.groups.active,0);
  assert.equal(tie.groups.failovers,1);
  assert.equal(tie.events.at(-1).type,'groupClosed');
});

test('load counts eligible solo carriers, and destination changes resize teams before the next scan',()=>{
  const s=world([{}, {}, {}, {x:200}, {role:'scout'}, {leg:'pickup'}, {muted:true}, {target:'B'}]);
  const g=s.groups;
  assert.equal(g.teamOf(1).load,4);
  assert.equal(g.teamOf(1).capacity,4);
  assert.equal(g.active,3);
  s.drones[3].state='returning';
  s.time=1/30;
  g.refresh();
  assert.equal(g.teamOf(1).capacity,3);
  assert.equal(g.teamOf(1).load,3);
  const dense=world(Array.from({length:24},(_,i)=>({x:i*2}))).groups;
  assert.deepEqual(dense.teams.map(t=>t.members.length),[8,8,8]);
  assert.equal(new Set(dense.teams.flatMap(t=>t.members)).size,24);
  assert.equal(dense.active,24);
});

test('partition, return destination, changing range and blackout all constrain membership',()=>{
  const s=world([{}, {hubId:2}, {hubId:2}, {state:'drop'}]);
  const g=s.groups;
  assert.equal(g.teams.length,1);
  s.mesh.split=true;
  g.refresh(true);
  assert.deepEqual(g.teams.map(t=>t.members),[[1,4],[2,3]]);
  s.mesh.split=false;
  for (const d of s.drones) d.state='returning';
  g.refresh();
  assert.deepEqual(g.teams.map(t=>t.target),['K1','K2']);
  s.drones[0].z=61;
  g.refresh();
  assert.equal(g.teamOf(1),undefined);
  s.drones[0].z=60;
  s.time=.5;
  g.refresh();
  assert.equal(g.teamOf(1).leader,1);
  s.net.blackout=true;
  g.refresh();
  assert.equal(g.active,0);
  assert.equal(g.candidate,null);
  s.net.blackout=false;
  g.refresh();
  assert.equal(g.active,4);
});

test('only received, relevant leader advice can override votes within the one-second tolerance',()=>{
  const d={state:'flight',leg:'deliver',target:'A'};
  const votes=[1,2].map(id=>({id,destination:'zone-A',level:32}));
  const advice={id:3,destination:'zone-A',level:48};
  const pick=(messages,cost=1)=>propose(d,messages,
    z=>({plan:{level:z ?? 16,cost:z===48 ? cost : 0}}),p=>p.cost,3);
  assert.equal(pick(votes).plan.level,32);
  assert.equal(pick([...votes,{...advice,destination:'zone-B'}]).peer.guide,undefined);
  assert.equal(pick([...votes,advice]).plan.level,48);
  assert.equal(pick([...votes,advice],1.001).plan.level,16);
  const s=world([{}, {}, {battery:90}]);
  const plan=pick([...votes,advice]).plan;
  const peer=pick([...votes,advice]).peer;
  s.groups.record(s.drones[0],{...plan,peer:{...peer,mode:'fallback'}});
  assert.equal(s.groups.guided,0);
});

test('radio controls invalidate membership immediately and prevent a stale failure command',()=>{
  const s=create(config);
  s.step(23);
  const g=s.groups, leader=g.candidate;
  assert(leader);
  const member=g.teamOf(leader).members[1];
  assert.equal(s.failLeader(member),false);
  assert(s.mute(leader,true));
  assert.equal(g.teamOf(leader),undefined);
  assert.equal(s.failLeader(leader),false);
  assert(s.setPeerRadio(false));
  assert.equal(s.peers.channel.pending+g.active,0);
  assert.equal(s.failLeader(),false);
  assert(s.setPeerRadio(true));
  assert(s.mute(leader,false));
  assert(g.active>0);
  assert.equal(g.failovers+s.stats.failed,0);
});

test('100% packet loss provides no guidance even when teams can observe each other',()=>{
  const s=create({...config,loss:100,delayMs:600});
  s.step(65);
  assert(s.groups.formed>0 && s.peers.channel.sent>0);
  assert.equal(s.groups.guided+s.peers.channel.received+s.peers.messages,0);
});

test('leader drill matches manual controls, recovers the pod separately and delivers each ticket once',()=>{
  const s=create({drill:'leadership'}), manual=create(config);
  const at=t=>manual.step(t-manual.time);
  at(18);
  assert(manual.setRestriction(true));
  at(20);
  assert(manual.setPartition(true));
  at(24);
  assert.equal(manual.groups.candidate,4);
  assert(manual.failLeader());
  assert.equal(manual.groups.last.from,4);
  assert.equal(manual.groups.last.robotId,7);
  assert.equal(manual.groups.last.reason,'failed');
  assert.equal(manual.groups.last.time,24);
  assert.equal(manual.groups.teamOf(4),undefined);
  at(45);
  assert(manual.setRestriction(false));
  at(60);
  assert(manual.setPartition(false));
  at(1000);
  for (let i=0;i<12000 && !s.finished;i++) s.step();
  assert(s.finished && !s.stranded);
  assert.deepEqual(s.events,manual.events);
  assert.deepEqual(s.stats,manual.stats);
  assert.equal(s.time,manual.time);
  const events=type=>s.events.filter(e=>e.type===type);
  const pickup=events('handover')[0], recovered=events('recovered')[0];
  assert.equal(pickup.from,4);
  assert.equal(pickup.robotId,34);
  assert.equal(pickup.taskId,events('failed')[0].taskId);
  assert.equal(recovered.robotId,pickup.robotId);
  assert.equal(recovered.taskId,pickup.taskId);
  assert(pickup.time>24 && recovered.time>pickup.time);
  assert.equal(s.groups.failovers,1);
  assert.equal(s.groups.guided,events('groupGuide').length);
  assert(s.groups.guided>0 && s.groups.relays>0);
  assert.equal(s.groups.changes,events('groupLeader').length);
  assert.equal(s.groups.active+s.airspace.violations+s.stats.collisions,0);
  assert.equal(new Set(events('delivered').map(e=>e.taskId)).size,100);
  assert.equal(s.stats.delivered,100);
  assert.equal(s.operation.returns,100);
  assert(s.stats.minDistance>2*RADIUS);
});
