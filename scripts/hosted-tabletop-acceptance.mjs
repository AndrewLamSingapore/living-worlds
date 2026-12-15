/** Explicit isolated hosted target. Never accepts a production URL or service key.
 * Fixture file is private operator state, outside Git; sessions come from GoTrue.
 */
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { applyTabletopAction } from '../supabase/functions/_shared/tabletop-rules.js';
import { DEMO_STAGES } from '../src/tabletop/demo-data.js';
export const STAGING_REF='wikcykvzeosaijizkakz';
export async function verifyHostedTabletop(fixture, pass=console.log) {
 const {config,actors}=fixture;
 assert.equal(config.url,`https://${STAGING_REF}.supabase.co`);
 assert.match(config.key,/^sb_publishable_[\w-]+$/);
 const client=role=>createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${actors[role].session.access_token}`}}});
 const clients=Object.fromEntries(Object.keys(actors).map(role=>[role,client(role)]));
 const request=async(role,body,origin,token)=>{
  const response=await fetch(`${config.url}/functions/v1/tabletop-action`,{method:'POST',signal:AbortSignal.timeout(30000),headers:{apikey:config.key,Authorization:`Bearer ${token||actors[role].session.access_token}`,'Content-Type':'application/json',...(origin?{Origin:origin}:{})},body:JSON.stringify(body)});
  return{status:response.status,data:await response.json()};
 };
 const good=async(role,body)=>{const r=await request(role,body);assert.equal(r.status,200,`hosted ${body.operation}: ${r.data.error||r.status}`);return r.data;};
 const initial=role=>({operation:'START',campaign_id:actors[role].campaignId,client_request_id:randomUUID()});
 let first;
 const listing=await clients.owner.from('tabletop_sessions').select('id').eq('campaign_id',actors.owner.campaignId).order('updated_at',{ascending:false});
 assert.equal(listing.error,null);
 first=listing.data[0]?await good('owner',{operation:'SNAPSHOT',session_id:listing.data[0].id}):await good('owner',initial('owner'));
 const sid=first.session_id;
 assert.equal(first.revision,0,'requires a fresh synthetic owner campaign');
 assert.equal(first.characters.length,3);
 const snapshot={operation:'SNAPSHOT',session_id:sid};
 for(const [role,status] of [['outsider',401],['spectator',404],['secondOwner',404]])assert.equal((await request(role,snapshot)).status,status);
 assert.equal((await request('owner',snapshot,undefined,actors.owner.session.access_token+'bad')).status,401);
 assert.equal((await request('owner',snapshot,'https://unapproved.example')).status,403);
 const visible=await clients.spectator.from('tabletop_sessions').select('public_state').eq('id',sid);
 assert.equal(visible.error,null);assert.equal(visible.data.length,1);assert.ok(!('hand' in visible.data[0].public_state));
 assert.equal((await clients.outsider.from('tabletop_sessions').select('id')).data.length,0);
 assert.ok((await clients.owner.from('tabletop_sessions').update({status:'lost'}).eq('id',sid)).error);
 assert.ok((await clients.owner.rpc('tabletop_session_read',{p_session_id:sid,p_actor_id:actors.owner.id,p_request_id:null})).error);
 pass('PASS hosted authentication, tester allowlist, ownership, spectator privacy, CORS and direct-write denial');
 const moves=['lantern-market','ashfield-crossing'].map(destination=>({operation:'ACTION',session_id:sid,client_request_id:randomUUID(),expected_revision:0,action:{type:'MOVE',destination}}));
 const racing=await Promise.all(moves.map(body=>request('owner',body)));
 assert.equal(racing.filter(r=>r.status===200).length,1);assert.equal(racing.filter(r=>r.status===409).length,1);
 const won=racing.findIndex(r=>r.status===200);let current=racing[won].data;
 assert.deepEqual(current.state,applyTabletopAction(first.state,{...moves[won].action,expected_revision:0}).state);
 const memories=async()=>{const r=await clients.owner.from('npc_memory').select('id,npc_id,metadata,content').eq('campaign_id',actors.owner.campaignId);assert.equal(r.error,null);return r.data.filter(x=>x.metadata.origin==='committed_tabletop_v1');};
 const once=await memories();assert.equal(once.length,1);assert.equal(once[0].npc_id,current.characters.find(c=>c.region===current.state.location).id);
 assert.deepEqual((await good('owner',moves[won])),current);assert.deepEqual(await memories(),once);
 const local=await clients.owner.from('campaign_entities').update({state:{status:'DEAD'}}).eq('id',once[0].npc_id).select('id');
 assert.ok(local.error||local.data.length===0,'client cannot forge witness status indirectly');
 pass('PASS hosted concurrent writes, canonical server rules, historical local witness, exact replay and no duplicate memory');
 const act=async action=>{
  const body={operation:'ACTION',session_id:sid,client_request_id:randomUUID(),expected_revision:current.revision,action};
  const before=current;current=await good('owner',body);
  assert.deepEqual(current.state,applyTabletopAction(before.state,{...action,expected_revision:before.revision}).state);
  return current;
 };
 for(let i=0;i<3;i++)await act({type:'END_TURN'});
 assert.equal(current.state.status,'lost');await act({type:'RESTART'});assert.equal(current.state.attempt,2);
 // Fresh snapshot and an old retry preserve different, correct revisions.
 assert.deepEqual((await good('owner',snapshot)).characters,current.characters);
 assert.deepEqual(await good('owner',moves[won]),racing[won].data);
 for(const action of DEMO_STAGES.find(x=>x.id==='victory').actions)await act(action);
 assert.equal(current.state.status,'won');
 const keeper=current.characters.find(c=>c.region==='gatehouse');assert.equal(keeper.trust,3);assert.match(keeper.memory,/restored/);
 const sentinel=current.characters.find(c=>c.region==='ashfield-crossing');assert.equal(sentinel.trust,0,'absent sentinel cannot gain trust for seal restoration');
 const actions=await clients.owner.from('npc_action_log').select('outcome').eq('campaign_id',actors.owner.campaignId);
 assert.equal(actions.error,null);assert.ok(actions.data.some(x=>x.outcome.effect==='guard_restored_seal'));
 assert.deepEqual((await good('owner',snapshot)).characters,current.characters);
 pass('PASS hosted defeat, restart, complete victory, atomic relationship effect and durable reload');
 return {sessionId:sid,revision:current.revision,campaignId:actors.owner.campaignId,checks:4};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const file=process.argv[2];assert.ok(file,'private fixture file required');assert.equal(statSync(file).mode&0o077,0,'fixture file must be owner-only');
 const result=await verifyHostedTabletop(JSON.parse(readFileSync(file,'utf8')));console.log(JSON.stringify({status:'PASS',...result}));
}
