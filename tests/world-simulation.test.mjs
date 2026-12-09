import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceWorldSimulation} from '../src/world-simulation.js';
const campaignId='ashen-fixture';
const character=(id,x,zone='gate',visualBlocked=false)=>({id,campaign_id:campaignId,status:'ACTIVE',hp:10,agenda:'guard the gate',disposition:49,temperament:'balanced',position:{zone,x,y:0},visualRange:5,audibleRange:8,minimumLight:20,visualBlocked,soundBlocked:false});
const faction=id=>({id,campaign_id:campaignId,capacity:10,supplies:5,goods:2});
const initial={mode:'synthetic_fixture',campaignId,playerId:'player',turn:0,revision:0,threatLevel:1,
 characters:[character('guard',0),character('observer',2),character('merchant',6,'gate',true),character('absent',0,'market')],
 memories:[],relationships:[],receiptIds:[],observations:[],reports:[],
 factionState:{campaignId,turn:0,revision:0,clock:{day:1,hour:8,minute:0},factions:[faction('guild'),faction('watch')],relations:[{a:'guild',b:'watch',score:25}]}};
const characterPolicies=initial.characters.map(c=>({npcId:c.id,allowedIntents:['observe','assist','patrol'],
 objectives:[{id:'protect',priority:5},{id:'routine',priority:5}],
 options:[{id:'assist',intent:'assist',objectiveId:'protect',risk:0,requires:[{claimId:'turn-1',content:'Aid delivered to guard',policy:'firsthand_visual'}]},
 {id:'patrol',intent:'patrol',objectiveId:'routine',risk:0,requires:[]}]}));
const factionPolicies=[{factionId:'guild',objective:'survive',partnerId:null,allowedActions:['produce']},{factionId:'watch',objective:'survive',partnerId:null,allowedActions:['produce']}];
const tick=(state,extra={})=>advanceWorldSimulation({state,expectedRevision:state.revision,minutes:10,characterPolicies,factionPolicies,...extra});
const aid={kind:'aid',targetId:'guard'},harm={kind:'harm',targetId:'guard'};
const decision=(r,id)=>r.evidence.decisions.find(d=>d.npcId===id);
test('unified world cycle derives scoped memories, knowledge and different decisions from a typed fixture outcome',()=>{
 const original=structuredClone(initial),a=tick(initial,{action:aid}),h=tick(initial,{action:harm});
 assert.equal(a.kind,'world_tick');assert.equal(h.kind,'world_tick');
 assert.deepEqual(a.evidence.perception.visualWitnessIds,['guard','observer']);
 assert.deepEqual(a.evidence.perception.audibleOnlyIds,['merchant']);
 assert.deepEqual(a.state.memories.map(m=>m.npc_id),['guard','observer']);
 assert.equal(a.state.relationships[0].trust,3);assert.equal(h.state.relationships[0].trust,-4);
 assert.equal(decision(a,'guard').intent,'assist');assert.equal(decision(h,'guard').intent,'patrol');
 assert.equal(decision(a,'merchant').intent,'patrol');assert.equal(decision(a,'absent').intent,'patrol');
 assert.equal(a.state.observations.find(o=>o.npcId==='merchant').content,'Heard activity nearby');
 assert.ok(!a.state.observations.some(o=>o.npcId==='absent'));
 const report={id:'report-2',campaign_id:campaignId,turn:2,senderId:'guard',recipientId:'merchant',sourceId:'turn-1:guard',contactAllowed:true};
 const second=tick(a.state,{reports:[report]});
 assert.equal(second.kind,'world_tick');assert.equal(decision(second,'merchant').intent,'patrol');
 assert.equal(second.evidence.knowledgeRecords.find(k=>k.id==='report-2').kind,'reported_claim');
 assert.deepEqual(tick(JSON.parse(JSON.stringify(a.state)),{reports:[report]}),second);
 assert.equal(tick(a.state,{expectedRevision:0}).kind,'unavailable');
 assert.equal(tick(a.state,{reports:[{...report,sourceId:'not-held'}]}).kind,'unavailable');
 assert.equal(tick(initial,{action:{...aid,witness_ids:['absent']}}).kind,'unavailable');
 assert.equal(tick(initial,{factionPolicies:[]}).kind,'unavailable');
 assert.deepEqual(initial,original);
});
test('integrated quiet-world endurance at 100, 1000 and 10000 ticks preserves divergence and invariants',()=>{
 let a=tick(initial,{action:aid}),h=tick(initial,{action:harm});
 for(let i=2;i<=10000;i++){
  a=tick(a.state);h=tick(h.state);
  assert.equal(a.kind,'world_tick');assert.equal(h.kind,'world_tick');
  if([100,1000,10000].includes(i)){
   assert.equal(a.state.turn,i);assert.equal(a.state.factionState.revision,i);
   assert.equal(a.state.memories.length,2);assert.equal(a.state.receiptIds.length,1);
   assert.equal(a.state.relationships[0].trust,3);assert.equal(h.state.relationships[0].trust,-4);
   assert.equal(decision(a,'guard').intent,'assist');assert.equal(decision(h,'guard').intent,'patrol');
   assert.deepEqual(a.state.factionState,h.state.factionState);
   assert.ok(a.state.factionState.factions.every(f=>f.supplies===5&&f.goods===2));
   assert.deepEqual(tick(JSON.parse(JSON.stringify(a.state))),tick(a.state));
   console.log('PASS integrated quiet-world checkpoint '+i);
  }
 }
});
