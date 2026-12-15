import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
import * as integrity from '../supabase/functions/_shared/turn-integrity.js';
import {readBoundedBody,RequestBodyError} from '../supabase/functions/_shared/request-body.js';
import {mainTurnRequest} from '../supabase/functions/_shared/main-turn-service.js';
const campaign='10000000-0000-4000-8000-000000000001',actor='20000000-0000-4000-8000-000000000001';
const source=stripTypeScriptTypes(readFileSync(new URL('../supabase/functions/gm-turn/index.ts',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,''));
function harness({registered=false,registryError=null,user=true,role='SPECTATOR'}={}){
 let handler;const calls=[];
 const userDb={auth:{getUser:async()=>({data:{user:user?{id:actor}:null}})},rpc:async name=>{calls.push(name);return {data:role};},from:table=>{assert.equal(table,'main_turn_campaigns');calls.push(table);const q={select(){return q},eq(){return q},maybeSingle:async()=>({data:registered?{campaign_id:campaign}:null,error:registryError})};return q;}};
 const admin={rpc:async(name,args)=>{calls.push(name);return {data:{committed:name,args},error:null}},from(){throw Error('unexpected legacy mutation')}};
 vm.runInNewContext(source,{...integrity,mainTurnRequest,readBoundedBody,RequestBodyError,Response,Request,crypto,console,Deno:{env:{get:n=>({SUPABASE_URL:'https://vtrfgckzpjgtmqsnumur.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'service',MAIN_TURN_ATOMIC:'false'})[n]||'fixture'},serve:fn=>handler=fn},createClient:(_url,key)=>key==='service'?admin:userDb,fetch(){throw Error('unexpected model call')}});
 return {calls,send:async(body,origin)=>{const r=await handler(new Request('https://fixture.invalid',{method:'POST',headers:{Authorization:'Bearer fixture',...(origin?{Origin:origin}:{})},body:typeof body==='string'?body:JSON.stringify(body)}));return {status:r.status,body:await r.json()}}};
}
const turn={campaign_id:campaign,action:'REST',client_request_id:'turn-1',expected_turn:0};
test('enrolled production campaign uses the atomic RPC without a global flag or model',async()=>{const h=harness({registered:true}),r=await h.send(turn);assert.equal(r.status,200);assert.equal(r.body.committed,'main_turn_commit');assert.deepEqual(h.calls,['main_turn_campaigns','main_turn_commit']);});
test('unenrolled production campaign retains its legacy membership check',async()=>{const h=harness(),r=await h.send(turn);assert.equal(r.status,403);assert.equal(r.body.error,'player_role_required');assert.deepEqual(h.calls,['main_turn_campaigns','campaign_role']);});
test('registry failure stops the turn before any legacy mutation',async()=>{const h=harness({registryError:{code:'PGRST205'}}),r=await h.send(turn);assert.equal(r.status,503);assert.equal(r.body.error,'turn_authority_unavailable');assert.deepEqual(h.calls,['main_turn_campaigns']);});
test('explicit migration operations reach strict authenticated dispatch before enrollment',async()=>{for(const operation of ['PLAN','READ','ENROLL']){const h=harness(),r=await h.send({campaign_id:campaign,operation,...(operation==='ENROLL'?{expected_fingerprint:'a'.repeat(32)}:{})});assert.equal(r.status,200);assert.equal(h.calls.length,1);assert.match(h.calls[0],/^main_turn_/);}});
test('enrolled campaigns reject injected authoritative fields',async()=>{const h=harness({registered:true}),r=await h.send({...turn,actor_id:actor,next_state:{hp:100}});assert.equal(r.status,400);assert.deepEqual(h.calls,['main_turn_campaigns']);});
test('production rejects unapproved origins, unauthenticated callers and oversized bodies before lookup',async()=>{for(const [options,body,origin,status] of [[{},turn,'https://evil.invalid',403],[{user:false},turn,null,401],[{},'x'.repeat(8193),null,413],[{},null,null,400]]){const h=harness(options),r=await h.send(body,origin);assert.equal(r.status,status);assert.deepEqual(h.calls,[]);}});
