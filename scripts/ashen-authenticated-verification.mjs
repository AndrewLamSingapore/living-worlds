/** Real local GoTrue identity + private SQL adapter qualification, no hosted target. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createClient} from '@supabase/supabase-js';
import {verifyP4ELocalTarget} from './tabletop-auth-edge-verification.mjs';
import {createAshenPracticeService} from '../server/services/ashenPracticeService.js';
const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
const uid=v=>lit(v)+'::uuid';
const json=v=>lit(JSON.stringify(v))+'::jsonb';
const opts={auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}};
const checked=r=>{if(r.error)throw Error(r.error.message);return r.data;};
export async function verifyAshenAuthenticatedService({url,publicKey,secretKey,sql}){
 verifyP4ELocalTarget(url,publicKey,secretKey);
 const clients=Array.from({length:3},()=>createClient(url,publicKey,opts));
 const [owner,outsider,spectator]=await Promise.all(clients.map(async c=>{
  const d=checked(await c.auth.signInAnonymously());
  return {id:d.user.id,token:d.session.access_token};
 }));
 const campaign=checked(await clients[0].from('campaigns').insert({owner_id:owner.id,title:'Isolated Ashen journal service fixture',world_state:{genre:'test'}}).select('id').single()).id;
 const admin=createClient(url,secretKey,opts);
 checked(await admin.from('campaign_members').insert({campaign_id:campaign,user_id:spectator.id,role:'SPECTATOR',status:'ACTIVE'}));
 sql('create schema if not exists character_memory_candidate; revoke all on schema character_memory_candidate from public,anon,authenticated;');
 sql(readFileSync(new URL('./fixtures/ashen-authoritative-journal.sql',import.meta.url),'utf8'));
 sql('insert into character_memory_candidate.ashen_streams(campaign_id) values ('+uid(campaign)+');');
 const verifier=createClient(url,publicKey,opts);
 const authenticate=async token=>{const r=await verifier.auth.getUser(token);return r.error?null:r.data.user;};
 const load=async({actorId,campaignId,requestId})=>{
  const record=sql('select character_memory_candidate.load_ashen('+[uid(actorId),uid(campaignId)].join(',')+');');
  if(!record)return null;
  const replay=requestId?sql('select jsonb_build_object(\'actorId\',actor_id,\'expectedRevision\',expected_revision,\'command\',command,\'receipt\',receipt) from character_memory_candidate.ashen_requests where campaign_id='+uid(campaignId)+' and request_id='+uid(requestId)+';'):'';
  return {...JSON.parse(record),actorId,campaignId,replay:replay?JSON.parse(replay):null};
 };
 const commit=async({actorId,campaignId,requestId,expectedRevision,command,prior})=>JSON.parse(sql('select character_memory_candidate.commit_ashen('+[uid(actorId),uid(campaignId),uid(requestId),expectedRevision,lit(command),json(prior)].join(',')+');'));
 const service=createAshenPracticeService({authenticate,load,commit});
 const call=(token,body)=>service({authorization:'Bearer '+token,body});
 const snapshot={operation:'SNAPSHOT',campaignId:campaign};
 const action={operation:'ACTION',campaignId:campaign,requestId:randomUUID(),expectedRevision:0,command:'aid'};
 assert.equal((await call(owner.token+'invalid',snapshot)).status,401);
 assert.equal((await call(outsider.token,snapshot)).status,403);
 assert.equal((await call(spectator.token,snapshot)).status,403);
 assert.equal((await call(owner.token,{...action,actorId:owner.id})).status,400);
 assert.equal((await call(owner.token,{...action,journal:['aid']})).status,400);
 assert.equal((await call(owner.token,{...action,command:'report'})).status,422);
 assert.equal((await call(owner.token,snapshot)).body.revision,0);
 const first=await call(owner.token,action);
 assert.equal(first.status,200);assert.equal(first.body.revision,1);
 assert.equal(first.body.view.characters.find(c=>c.id==='guard').trust,3);
 assert.deepEqual(await call(owner.token,action),first);
 assert.equal((await call(owner.token,{...action,command:'harm'})).status,409);
 assert.equal((await call(owner.token,{...action,requestId:randomUUID()})).status,409);
 const next={...action,requestId:randomUUID(),expectedRevision:1,command:'report'};
 assert.equal((await call(owner.token,next)).status,200);
 assert.deepEqual(await call(owner.token,action),first);
 assert.equal((await call(owner.token,snapshot)).body.revision,2);
 // Revocation between load and commit must reject even a valid, authenticated request.
 checked(await admin.from('campaign_members').update({role:'GM'}).eq('campaign_id',campaign).eq('user_id',spectator.id));
 const revokeService=createAshenPracticeService({authenticate,load,commit:async args=>{
  checked(await admin.from('campaign_members').update({role:'SPECTATOR'}).eq('campaign_id',campaign).eq('user_id',spectator.id));
  return commit(args);
 }});
 const revoked=await revokeService({authorization:'Bearer '+spectator.token,body:{...action,requestId:randomUUID(),expectedRevision:2,command:'wait'}});
 assert.equal(revoked.status,403);
 assert.equal((await call(owner.token,snapshot)).body.revision,2);
 assert.equal(sql('select count(*) from character_memory_candidate.ashen_requests;'),'2');
 console.log('PASS Ashen genuine local GoTrue identity, private journal, forged payload denial, exact replay and commit-time role revocation');
}
