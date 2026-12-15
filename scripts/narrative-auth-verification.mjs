/** Shared genuine local/hosted Auth -> Edge -> SQL narrative acceptance. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { deriveNpcIntent } from '../src/game-systems.js';
import { applyNarrativeChoice } from '../supabase/functions/_shared/narrative-rules.js';
export async function verifyNarrativeAuth({url,key,actors,pass=console.log}) {
 const staged=url==='https://wikcykvzeosaijizkakz.supabase.co';
 assert.ok(staged||/^http:\/\/127\.0\.0\.1:\d+$/.test(url),'dedicated staging or disposable loopback required');
 const clients=Object.fromEntries(Object.entries(actors).map(([role,a])=>[role,createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${a.token}`}}})]));
 const request=async(role,body,extra={})=>{
  const r=await fetch(url+'/functions/v1/narrative-action',{method:'POST',signal:AbortSignal.timeout(30000),headers:{apikey:key,
   Authorization:'Bearer '+actors[role].token,'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
  return{status:r.status,data:await r.json()};
 };
 const good=async(role,body)=>{const r=await request(role,body);assert.equal(r.status,200,JSON.stringify({operation:body.operation,error:r.data.error}));return r.data;};
 const starts=Object.fromEntries(['owner','secondOwner'].map(role=>[role,{operation:'START',campaign_id:actors[role].campaignId,client_request_id:randomUUID()}]));
 let current=await good('owner',starts.owner);
 const originalStart=structuredClone(current);
 assert.ok(current.revision===0||current.revision===1,'requires new synthetic campaign or single aid probe');
 assert.deepEqual(await good('owner',starts.owner),current);
 const snapshot={operation:'SNAPSHOT',campaign_id:actors.owner.campaignId};
 assert.equal((await request('spectator',snapshot)).status,403);
 assert.equal((await request('secondOwner',snapshot)).status,403);
 assert.equal((await request('outsider',snapshot)).status,staged?401:403);
 assert.equal((await request('owner',snapshot,{Authorization:'Bearer '+actors.owner.token+'bad'})).status,401);
 assert.equal((await request('owner',snapshot,{Origin:'https://unapproved.example'})).status,403);
 assert.equal((await request('owner',{...snapshot,witness_ids:[]})).status,400);
 assert.ok((await clients.owner.rpc('narrative_read',{p_campaign_id:actors.owner.campaignId,p_actor_id:actors.owner.id,p_request_id:null})).error);
 assert.ok((await clients.owner.from('narrative_sessions').update({revision:99}).eq('campaign_id',actors.owner.campaignId)).error);
 const forbiddenAgenda=await clients.owner.from('npc_agendas').upsert({entity_id:current.state.characters[0].id,campaign_id:actors.owner.campaignId,agenda:'forge a trusted ally',disposition:100,state:{}});
 assert.equal(forbiddenAgenda.error?.code,'42501','legacy agenda writes cannot alter registered NPC authority');
 const act=async(role,choice,prior)=>{
  const body={operation:'ACTION',campaign_id:actors[role].campaignId,client_request_id:randomUUID(),expected_revision:prior.revision,choice_id:choice};
  const next=await good(role,body);assert.deepEqual(next.state,applyNarrativeChoice(prior.state,choice,prior.revision));return{next,body};
 };
 if(current.revision===0)current=(await act('owner','aid_guard',current)).next;
 assert.equal(current.state.characters[0].trust,3);assert.equal(current.state.characters[1].trust,0);assert.equal(current.state.characters[2].memories.length,0);
 assert.equal(deriveNpcIntent({hp:10,agenda:'guard the Gatehouse',disposition:0},{threat_level:1}).intent,'patrol');
 const assist=await act('owner','request_help',current);current=assist.next;
 assert.equal(current.state.shortcutOpen,true);
 const memories=await clients.owner.from('npc_memory').select('id,npc_id,metadata').eq('campaign_id',actors.owner.campaignId);
 assert.equal(memories.error,null);assert.equal(memories.data.length,4,'two witnesses, two turns, no legacy double count');
 assert.ok(memories.data.every(m=>m.metadata.origin==='committed_narrative_v1'));
 assert.ok(memories.data.every(m=>m.npc_id!==current.state.characters[2].id));
 assert.deepEqual(await good('owner',assist.body),assist.next);
 assert.equal((await request('owner',{...assist.body,choice_id:'wait'})).status,409);
 pass('PASS narrative real identity/role/CORS/write denial, historical witnesses, aid and executed shortcut; zero legacy double count');
 const racing=['wait','travel_market'].map(choice_id=>({...assist.body,client_request_id:randomUUID(),expected_revision:current.revision,choice_id}));
 const results=await Promise.all(racing.map(body=>request('owner',body)));
 assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(results.filter(r=>r.status===409).length,1);
 current=results.find(r=>r.status===200).data;
 const route=current.state.location==='gatehouse'?['take_shortcut','recover_key','return_gate','restore_seal']:['travel_archive','recover_key','return_gate','restore_seal'];
 for(const choice of route)current=(await act('owner',choice,current)).next;
 assert.equal(current.state.status,'won');
 assert.deepEqual(await good('owner',assist.body),assist.next,'older replay never uses later recall');
 assert.deepEqual(await good('owner',starts.owner),originalStart);
 assert.deepEqual((await good('owner',snapshot)).state,current.state);
 current=(await act('owner','restart',current)).next;assert.equal(current.state.characters[0].trust,3);assert.equal(current.state.attempt,2);
 pass('PASS narrative concurrent ordering, exact historical replay, complete victory, restart and durable recovery');
 let harm=await good('secondOwner',starts.secondOwner);
 for(const [choice,trust]of [['sabotage_alarm',-4],['request_help',-4],['promise_supplies',-4],['break_promise',-8],['promise_supplies',-8],['deliver_supplies',-5]]){
  harm=(await act('secondOwner',choice,harm)).next;assert.equal(harm.state.characters[0].trust,trust);
 }
 assert.equal(harm.state.guardSupplies,1);assert.equal(harm.state.supplies,2);assert.equal(harm.state.promise.status,'FULFILLED');
 assert.equal(harm.state.shortcutOpen,false);assert.equal(harm.state.characters[0].fear,4);assert.equal(harm.state.characters[1].trust,0);assert.equal(harm.state.characters[2].memories.length,0);
 const duplicate=await request('secondOwner',{operation:'ACTION',campaign_id:actors.secondOwner.campaignId,client_request_id:randomUUID(),expected_revision:harm.revision,choice_id:'deliver_supplies'});assert.equal(duplicate.status,422);
 for(let i=harm.state.turn;i<12;i++)harm=(await act('secondOwner','wait',harm)).next;
 assert.equal(harm.state.status,'lost');
 const rows=await clients.secondOwner.from('npc_memory').select('metadata,npc_id').eq('campaign_id',actors.secondOwner.campaignId);
 assert.equal(rows.error,null);assert.equal(rows.data.length,24,'exactly two witnesses per turn, including capped client recall');
 assert.ok(rows.data.every(r=>r.metadata.origin==='committed_narrative_v1'));
 pass('PASS narrative harm/fear, explicit broken promise, real fulfilled resource transfer, absent/observing NPCs and defeat');
 return{ownerSession:current.session_id,otherSession:harm.session_id,ownerRevision:current.revision,otherRevision:harm.revision};
}
