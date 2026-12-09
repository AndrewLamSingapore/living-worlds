import {resolvePerception} from '../src/character-perception.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCharacterMemory} from '../src/character-memory.js';
import {recommendCharacterIntent} from '../src/character-adaptation.js';
const characters=[{id:'guard',campaign_id:'c',status:'ACTIVE'},{id:'merchant',campaign_id:'c',status:'ACTIVE'}];
const events=[{id:'event-a',turn_no:1,campaign_id:'c',committedAsserted:true,player_id:'p',outcome:'The player helped the guard.',outcomeReference:'fixture-a',witness_ids:['guard'],directed_effects:[{npc_id:'guard',kind:'aid'}]}];
const projection=projectCharacterMemory({mode:'synthetic_fixture',campaignId:'c',characters,events});
const npc={...characters[0],hp:10,agenda:'guard the gate',disposition:49,temperament:'balanced'};
const input={mode:'synthetic_fixture',campaignId:'c',npc,playerId:'p',atTurn:2,world:{threat_level:1},memories:projection.memories,relationships:projection.relationshipUpdates,allowedIntents:['observe','assist','patrol']};
test('witnessed history is recalled and directed trust changes a character recommendation',()=>{
 const original=structuredClone(input),r=recommendCharacterIntent(input);
 assert.equal(r.intent,'assist');assert.equal(r.recall[0].receiptId,'event-a');
 assert.equal(recommendCharacterIntent({...input,relationships:[]}).intent,'patrol');
 const other=recommendCharacterIntent({...input,npc:{...npc,id:'merchant'}});
 assert.equal(other.intent,'patrol');assert.equal(other.recall.length,0);assert.deepEqual(input,original);
});
test('foreign, future and duplicated memories cannot enter recall',()=>{
 const m=input.memories[0];
 const r=recommendCharacterIntent({...input,memories:[m,structuredClone(m),{...m,campaign_id:'foreign'},{...m,metadata:{...m.metadata,receipt_id:'future',turn_no:3}}]});
 assert.equal(r.recall.length,0);
});
test('world constraints and inactive characters override adaptation',()=>{
 assert.equal(recommendCharacterIntent({...input,allowedIntents:['observe']}).intent,'observe');
 assert.equal(recommendCharacterIntent({...input,npc:{...npc,status:'DEAD'}}).intent,'inactive');
 assert.equal(recommendCharacterIntent({...input,mode:'committed_outcome_asserted'}).kind,'unavailable');
});
test('temperament and high fear can yield cautious observation',()=>{
 const r=recommendCharacterIntent({...input,npc:{...npc,temperament:'cautious'},relationships:[{...projection.relationshipUpdates[0],fear:70}]});
 assert.equal(r.intent,'observe');assert.ok(r.reasons.includes('cautious_high_fear'));
});


test('matched histories diverge only for witnesses, survive serialization and respect replay boundaries',()=>{
 const outcomes=[
  {kind:'aid',trust:3,intent:'assist'},
  {kind:'harm',trust:-4,intent:'patrol'},
  {kind:'promise_kept',trust:3,intent:'assist'},
  {kind:'promise_broken',trust:-4,intent:'patrol'},
  {kind:'neutral',trust:0,intent:'patrol'}
 ];
 for(const [i,expected] of outcomes.entries()){
  const event={...events[0],id:'matched-'+i,outcomeReference:'matched-'+i,directed_effects:[{npc_id:'guard',kind:expected.kind}]};
  const fixture={mode:'synthetic_fixture',campaignId:'c',characters,events:[event]};
  const projected=projectCharacterMemory(fixture);
  assert.equal(projected.kind,'projection');
  assert.deepEqual(projected.memories.map(m=>m.npc_id),['guard']);
  assert.equal(projected.relationshipUpdates[0]?.trust??0,expected.trust);
  const snapshot=JSON.parse(JSON.stringify({memories:projected.memories,relationships:projected.relationshipUpdates}));
  const adapted={...input,...snapshot};
  const first=recommendCharacterIntent(adapted);
  assert.equal(first.intent,expected.intent,expected.kind);
  assert.equal(first.recall[0].receiptId,event.id);
  assert.deepEqual(recommendCharacterIntent(JSON.parse(JSON.stringify(adapted))),first);
  const outsider=recommendCharacterIntent({...adapted,npc:{...npc,id:'merchant'}});
  assert.equal(outsider.intent,'patrol');
  assert.deepEqual(outsider.recall,[]);
  assert.equal(recommendCharacterIntent({...adapted,allowedIntents:['observe']}).intent,'observe');
  assert.equal(recommendCharacterIntent({...adapted,atTurn:1}).recall.length,0);
  const replay=projectCharacterMemory({...fixture,relationships:snapshot.relationships,priorReceiptIds:[event.id]});
  assert.deepEqual(replay.memories,[]);
  assert.deepEqual(replay.relationshipUpdates,[]);
  assert.deepEqual(replay.receiptIds,[]);
 }
});


// Synthetic spatial perception: no claim that current live worlds have this geometry.
test('historical perception separates direct sight, sound, absence and sensory obstruction',()=>{
 const event={id:'scene',campaign_id:'c',turn_no:4,position:{zone:'gate',x:0,y:0},visualRange:5,audibleRange:8,light:40};
 const npc=(id,overrides={})=>({id,campaign_id:'c',snapshot_turn:4,status:'ACTIVE',position:{zone:'gate',x:2,y:1},visualRange:5,audibleRange:8,minimumLight:20,visualBlocked:false,soundBlocked:false,...overrides});
 const observers=[
  npc('direct'),
  npc('obstructed',{visualBlocked:true}),
  npc('dark',{minimumLight:60}),
  npc('quiet',{soundBlocked:true}),
  npc('distant',{position:{zone:'gate',x:8,y:1}}),
  npc('boundary',{position:{zone:'gate',x:5,y:0}}),
  npc('audible-boundary',{position:{zone:'gate',x:8,y:0}}),
  npc('other-zone',{position:{zone:'market',x:0,y:0}}),
  npc('inactive',{status:'INCAPACITATED'}),
  npc('blocked',{visualBlocked:true,soundBlocked:true})
 ];
 const request={mode:'synthetic_fixture',campaignId:'c',turn:4,event,observers};
 const original=structuredClone(request);
 const result=resolvePerception(request);
 assert.equal(result.kind,'perception');
 assert.deepEqual(result.visualWitnessIds,['boundary','direct','quiet']);
 assert.deepEqual(result.audibleOnlyIds,['audible-boundary','dark','obstructed']);
 assert.deepEqual(result.evidence.find(x=>x.npcId==='quiet').channels,['visual']);
 assert.ok(!result.evidence.some(x=>['distant','other-zone','inactive','blocked'].includes(x.npcId)));
 assert.deepEqual(resolvePerception({...request,observers:[...observers].reverse()}),result);
 assert.deepEqual(resolvePerception(JSON.parse(JSON.stringify(request))),result);
 assert.deepEqual(request,original);
 assert.equal(resolvePerception({...request,observers:[npc('foreign',{campaign_id:'other'})]}).kind,'unavailable');
 assert.equal(resolvePerception({...request,observers:[npc('future',{snapshot_turn:5})]}).kind,'unavailable');
 assert.equal(resolvePerception({...request,observers:[npc('duplicate'),npc('duplicate')]}).kind,'unavailable');
 assert.equal(resolvePerception({...request,mode:'committed_outcome_asserted'}).kind,'unavailable');
 assert.equal(resolvePerception({...request,event:{...event,turn_no:5}}).kind,'unavailable');
 const silent=resolvePerception({...request,event:{...event,visualRange:0,audibleRange:0}});
 assert.deepEqual(silent.evidence,[]);
});
