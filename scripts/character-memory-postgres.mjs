import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {projectCharacterMemory} from '../src/character-memory.js';
import {recommendCharacterIntent} from '../src/character-adaptation.js';
import {verifyCharacterAuthorization} from './character-memory-auth-postgres.mjs';
const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
const json=v=>lit(JSON.stringify(v))+'::jsonb';
const call=(campaign,rev,request,projection=projectCharacterMemory(request))=>'select character_memory_candidate.append_projection('+[lit(campaign)+'::uuid',rev,json(request),json(projection)].join(',')+');';
// Read only the isolated receipt ledger; evaluate each historical prefix with its
// own relationship snapshot, never a future relationship state.
function evaluatePersistedContinuity({sql,database,campaign,owner}){
 if(!['candidate','recovered'].includes(database))throw Error('disposable database required');
 const rows=JSON.parse(sql(database,'select coalesce(jsonb_agg(reply order by revision),\'[]\'::jsonb) from character_memory_candidate.receipts where campaign_id='+lit(campaign)+'::uuid;'));
 assert.equal(rows.length,3);
 const allMemories=[],evaluations=[];
 const npc={id:'guard',campaign_id:campaign,status:'ACTIVE',hp:10,agenda:'guard the gate',disposition:49,temperament:'balanced'};
 const base={mode:'synthetic_fixture',campaignId:campaign,npc,playerId:owner,world:{threat_level:1},allowedIntents:['observe','assist','patrol']};
 // Independent expected trust, derived from the fixture outcomes and the
 // winning concurrent turn. Exactly one of aid/harm may have won.
 const expectedTrust=[3,rows[1].projection.receiptIds[0]==='b'?6:-1];
 expectedTrust.push(expectedTrust[1]+3);
 for(const [i,row] of rows.entries()){
  allMemories.push(...row.projection.memories);
  assert.equal(row.relationships.length,1);
  assert.equal(row.relationships[0].trust,expectedTrust[i]);
  const input={...base,atTurn:i+2,memories:allMemories,relationships:row.relationships};
  const guard=recommendCharacterIntent(input);
  assert.equal(guard.intent,expectedTrust[i]>=2?'assist':'patrol');
  assert.equal(guard.recall.length,i+1);
  const merchant=recommendCharacterIntent({...input,npc:{...npc,id:'merchant'}});
  assert.equal(merchant.intent,'patrol');
  assert.equal(merchant.recall.length,i+1);
  const absent=recommendCharacterIntent({...input,npc:{...npc,id:'absent'}});
  assert.equal(absent.intent,'patrol');
  assert.deepEqual(absent.recall,[]);
  assert.equal(recommendCharacterIntent({...input,allowedIntents:['observe']}).intent,'observe');
  assert.deepEqual(recommendCharacterIntent(JSON.parse(JSON.stringify(input))),guard);
  assert.equal(recommendCharacterIntent({...input,npc:{...npc,campaign_id:'foreign'}}).kind,'unavailable');
  evaluations.push({revision:row.revision,guard,merchant,absent});
 }
 return evaluations;
}
export async function verifyCharacterMemoryPostgres({database,campaign,owner,sql,parallelSql,rejects,pass}){
 if(database!=='candidate'||[sql,parallelSql,rejects,pass].some(x=>typeof x!=='function'))throw Error('disposable candidate required');
 sql(database,readFileSync(new URL('./fixtures/character-memory-receipts.sql',import.meta.url),'utf8'));
 const characters=[{id:'guard',campaign_id:campaign,status:'ACTIVE'},{id:'merchant',campaign_id:campaign,status:'ACTIVE'},{id:'absent',campaign_id:campaign,status:'ACTIVE'}];
 const make=(id,turn,relationships=[],kind='aid',outcomeRef='fixture-'+id)=>({mode:'synthetic_fixture',campaignId:campaign,characters,relationships,events:[{id,turn_no:turn,campaign_id:campaign,committedAsserted:true,player_id:owner,outcome:'Fictional outcome '+id,outcomeReference:outcomeRef,witness_ids:['guard','merchant'],directed_effects:[{npc_id:'guard',kind}]}]});
 const firstRequest=make('a',1),firstCall=call(campaign,0,firstRequest),first=JSON.parse(sql(database,firstCall));
 assert.equal(first.revision,1);assert.equal(first.relationships[0].trust,3);assert.equal(first.projection.memories.length,2);
 assert.deepEqual(JSON.parse(sql(database,firstCall)),first);
 rejects(database,call(campaign,0,make('a',1,[],'harm')),/conflicting_character_replay/);
 const candidates=[make('b',2,first.relationships,'aid'),make('c',2,first.relationships,'harm')];
 const results=await Promise.allSettled(candidates.map(req=>parallelSql(database,call(campaign,1,req))));
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.match(String(results.find(x=>x.status==='rejected').reason),/stale_character_revision/);
 const winner=JSON.parse(results.find(x=>x.status==='fulfilled').value);
 assert.equal(winner.revision,2);
 assert.equal(winner.relationships[0].trust,results[0].status==='fulfilled'?6:-1);
 rejects(database,call(campaign,2,make('d',3,[])),/relationship_snapshot_conflict/);
 rejects(database,call(campaign,2,make('e',3,winner.relationships,'aid','fixture-a')),/duplicate_outcome_reference/);
 rejects(database,call(campaign,2,make('f',1,winner.relationships)),/nonascending_character_turn/);
 rejects(database,'set local role authenticated; '+firstCall,/permission denied/);
 rejects(database,'set local role anon; select * from character_memory_candidate.receipts;',/permission denied/);
 assert.equal(sql(database,'select count(*) from character_memory_candidate.receipts;'),'2');
 pass('character memory candidate: atomic projection, ordered turns, exact replay and private ledger');
 const authorized=await verifyCharacterAuthorization({database,campaign,owner,sql,parallelSql,rejects,pass,make,winner});
 const continuity=evaluatePersistedContinuity({sql,database,campaign,owner});
 pass('persisted character recommendations follow historical trust, witness scope and world constraints');
 return {firstCall,first,winner:authorized.receipt,campaign,owner,authorized,continuity};
}
export function verifyCharacterMemoryRestore({sql,database,fixture}){
 if(database!=='recovered')throw Error('disposable restore required');
 assert.deepEqual(JSON.parse(sql(database,fixture.firstCall)),fixture.first);
 assert.deepEqual(JSON.parse(sql(database,'select relationships from character_memory_candidate.streams where campaign_id='+lit(fixture.campaign)+'::uuid;')),fixture.winner.relationships);
 assert.equal(sql(database,'select count(*) from character_memory_candidate.receipts;'),'3');
 assert.equal(sql(database,'select count(*) from character_memory_candidate.authorized_receipts;'),'1');
 assert.deepEqual(evaluatePersistedContinuity({sql,database,campaign:fixture.campaign,owner:fixture.owner}),fixture.continuity);
}
