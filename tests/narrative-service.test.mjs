import test from 'node:test';import assert from 'node:assert/strict';import{randomUUID}from'node:crypto';
import{validateNarrativeRequest,executeNarrativeRequest,createNarrativeHttpHandler}from'../supabase/functions/_shared/narrative-service.js';
import{createNarrativeState}from'../supabase/functions/_shared/narrative-rules.js';
const actor=randomUUID(),campaign=randomUUID(),session=randomUUID();
const initial=createNarrativeState({campaignId:campaign,ownerId:actor,characterIds:[randomUUID(),randomUUID(),randomUUID()]});
const action={operation:'ACTION',campaign_id:campaign,client_request_id:randomUUID(),expected_revision:0,choice_id:'aid_guard'};
test('strict boundary rejects actor/outcome/witness/intent injection and prototype operations',()=>{
 for(const extra of [{actor_id:actor},{outcome:'success'},{witness_ids:[]},{npc_intent:'assist'}])assert.throws(()=>validateNarrativeRequest({...action,...extra}),/invalid_request/);
 for(const operation of ['constructor','__proto__','toString',null,['ACTION'],{},true])assert.throws(()=>validateNarrativeRequest({...action,operation}),/invalid_request/);
});
test('reference replay must match the authenticated actor, choice and revision',async()=>{
 const receipt={actor_id:actor,operation:'ACTION',expected_revision:0,choice_id:'aid_guard',request_id:action.client_request_id,response:{session_id:session,revision:0,state:initial}};
 let calls=0;const rpc=async()=>{calls++;return{data:{receipt},error:null};};
 await assert.rejects(executeNarrativeRequest({...action,choice_id:'sabotage_alarm'},actor,rpc),/narrative_replay_conflict/);
 assert.equal(calls,1);
 receipt.actor_id=randomUUID();await assert.rejects(executeNarrativeRequest(action,actor,rpc),/narrative_replay_conflict/);
});
test('server rejects foreign state and future recall before asking SQL to commit',async()=>{
 const rpc=async()=>({data:{session_id:session,revision:0,state:{...initial,ownerId:randomUUID()}},error:null});
 await assert.rejects(executeNarrativeRequest(action,actor,rpc),/narrative_corrupt_state/);
 const future=structuredClone(initial);future.characters[0].memories=[{campaignId:campaign,npcId:future.characters[0].id,revision:1,text:'future'}];
 await assert.rejects(executeNarrativeRequest(action,actor,async()=>({data:{session_id:session,revision:0,state:future},error:null})),/narrative_corrupt_state/);
});
test('oversized chunked input is cancelled before reading the full stream or invoking SQL',async()=>{
 let chunks=0,cancelled=false,calls=0;
 const stream=new ReadableStream({pull(c){chunks++;c.enqueue(new Uint8Array(4096));if(chunks===20)c.close();},cancel(){cancelled=true;}});
 const handler=createNarrativeHttpHandler({authenticate:async()=>actor,rpc:async()=>{calls++;}});
 const response=await handler(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer test'},body:stream,duplex:'half'}));
 assert.equal(response.status,413);assert.equal(cancelled,true);assert.ok(chunks<20);assert.equal(calls,0);
});
test('missing authentication and unapproved origins never reach storage',async()=>{
 let calls=0;const handler=createNarrativeHttpHandler({authenticate:async()=>actor,rpc:async()=>{calls++;},allowedOrigin:()=>null});
 assert.equal((await handler(new Request('https://example.invalid',{method:'POST'}))).status,401);
 assert.equal((await handler(new Request('https://example.invalid',{method:'POST',headers:{Origin:'https://evil.invalid',Authorization:'Bearer test'}}))).status,403);assert.equal(calls,0);
});
