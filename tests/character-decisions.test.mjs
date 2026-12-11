import test from 'node:test';
import assert from 'node:assert/strict';
import {decideCharacterAction} from '../src/character-decisions.js';
const roster=['guard','merchant','scout','stranger'].map(id=>({id,campaign_id:'c'}));
const knowledge={mode:'synthetic_fixture',campaignId:'c',throughTurn:2,roster,
 observations:[{id:'sight',campaign_id:'c',turn:1,npcId:'guard',claimId:'gate',content:'Gate appears open',channel:'visual',shareable:true},
 {id:'sound',campaign_id:'c',turn:1,npcId:'scout',claimId:'gate',content:'Heard a metallic sound',channel:'audible',shareable:true}],
 reports:[{id:'report',campaign_id:'c',turn:2,senderId:'guard',recipientId:'merchant',sourceId:'sight',contactAllowed:true}]};
const adaptation={mode:'synthetic_fixture',campaignId:'c',npc:{id:'guard',campaign_id:'c',status:'ACTIVE',hp:10,agenda:'guard the gate',disposition:49,temperament:'balanced'},
 playerId:'p',atTurn:3,world:{threat_level:1},memories:[],relationships:[],allowedIntents:['observe','assist','patrol']};
const objectives=[{id:'protect',priority:8},{id:'inspect',priority:3}];
const options=[
 {id:'assist',intent:'assist',objectiveId:'protect',risk:1,requires:[{claimId:'gate',content:'Gate appears open',policy:'firsthand_visual'}]},
 {id:'patrol',intent:'patrol',objectiveId:'inspect',risk:0,requires:[]},
 {id:'attack',intent:'confront',objectiveId:'protect',risk:0,requires:[]}
];
const input={adaptation,knowledge,objectiveSnapshot:{campaignId:'c',npcId:'guard',atTurn:3,objectives},options};
const forNpc=(id,changes={})=>({...input,adaptation:{...adaptation,npc:{...adaptation.npc,id}},objectiveSnapshot:{...input.objectiveSnapshot,npcId:id},...changes});
test('decisions depend on own evidence, objective priorities and permitted intents',()=>{
 const original=structuredClone(input),r=decideCharacterAction(input);
 assert.equal(r.optionId,'assist');assert.deepEqual(r.evidenceIds,['sight']);
 assert.equal(r.considered.find(x=>x.id==='attack').reason,'intent_not_permitted');
 for(const npc of ['merchant','scout','stranger']){
  const result=decideCharacterAction(forNpc(npc));
  assert.equal(result.optionId,'patrol');assert.deepEqual(result.evidenceIds,[]);
  assert.equal(result.considered.find(x=>x.id==='assist').reason,'insufficient_scoped_evidence');
 }
 const allowReport=options.map(o=>o.id==='assist'?{...o,requires:[{...o.requires[0],policy:'reported_or_firsthand_visual'}]}:o);
 const report=decideCharacterAction(forNpc('merchant',{options:allowReport}));
 assert.equal(report.optionId,'assist');assert.deepEqual(report.evidenceIds,['report']);
 assert.deepEqual(decideCharacterAction({...input,options:[...options].reverse()}),r);
 assert.deepEqual(decideCharacterAction(JSON.parse(JSON.stringify(input))),r);
 assert.deepEqual(input,original);
});
test('contradiction, fear, inactive status and foreign or future snapshots fail safely',()=>{
 const contrary={id:'contrary',campaign_id:'c',turn:2,npcId:'guard',claimId:'gate',content:'Gate appears closed',channel:'visual',shareable:true};
 const result=decideCharacterAction({...input,knowledge:{...knowledge,observations:[...knowledge.observations,contrary]}});
 assert.equal(result.optionId,'patrol');assert.equal(result.considered.find(x=>x.id==='assist').reason,'conflicting_claim');
 const scared={...adaptation,npc:{...adaptation.npc,temperament:'cautious'},relationships:[{campaign_id:'c',npc_id:'guard',target_type:'PLAYER',target_id:'p',score:0,trust:0,respect:0,fear:70}]};
 assert.equal(decideCharacterAction({...input,adaptation:scared}).optionId,null);
 assert.equal(decideCharacterAction({...input,adaptation:{...adaptation,npc:{...adaptation.npc,status:'DEAD'}}}).intent,'inactive');
 assert.equal(decideCharacterAction({...input,knowledge:{...knowledge,throughTurn:3}}).kind,'unavailable');
 assert.equal(decideCharacterAction({...input,objectiveSnapshot:{...input.objectiveSnapshot,npcId:'merchant'}}).kind,'unavailable');
 assert.equal(decideCharacterAction({...input,adaptation:{...adaptation,allowedIntents:['observe']}}).optionId,null);
});
