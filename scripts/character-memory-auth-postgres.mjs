import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createCharacterMemoryService} from '../server/services/characterMemoryService.js';
const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
const json=v=>lit(JSON.stringify(v))+'::jsonb';
const uuid=v=>lit(v)+'::uuid';
export async function verifyCharacterAuthorization({database,campaign,owner,sql,parallelSql,rejects,pass,make,winner}){
 if(database!=='candidate')throw Error('disposable candidate required');
 const exec=s=>sql(database,s);
 exec(readFileSync(new URL('./fixtures/character-memory-authorization.sql',import.meta.url),'utf8'));
 const spectator='10000000-0000-0000-0000-000000000003';
 const input=make('authorized-a',3,winner.relationships);
 // Qualification-only transaction boundary: private synthetic world state and
 // the outcome source are committed together, before projection is allowed.
 // No live game tables, production endpoints or triggers are changed.
 exec(`create table character_memory_candidate.turn_state (
  campaign_id uuid primary key, last_turn bigint not null check(last_turn>=0),
  revision integer not null check(revision>=0));
  revoke all on character_memory_candidate.turn_state from public,anon,authenticated;
  create function character_memory_candidate.commit_fixture_turn(p_campaign uuid,p_actor uuid,p_expected integer,p_source text,p_input jsonb)
  returns void language plpgsql security invoker set search_path=pg_catalog,character_memory_candidate as $fixture$
  declare current_state turn_state%rowtype; ev jsonb; next_turn bigint; member_role text;
  begin
   select role::text into member_role from public.campaign_members where campaign_id=p_campaign and user_id=p_actor and status='ACTIVE' for update;
   if member_role is null or member_role not in ('OWNER','GM') then raise exception 'fixture_turn_denied'; end if;
   select * into current_state from turn_state where campaign_id=p_campaign for update;
   if not found or current_state.revision is distinct from p_expected then raise exception 'fixture_turn_stale'; end if;
   if p_input->>'mode' is distinct from 'synthetic_fixture' or p_input->>'campaignId' is distinct from p_campaign::text
    or jsonb_typeof(p_input->'events') is distinct from 'array' or jsonb_array_length(p_input->'events')<>1
    or p_source is null or length(p_source) not between 1 and 128 then raise exception 'fixture_turn_invalid'; end if;
   ev:=p_input->'events'->0;
   next_turn:=(ev->>'turn_no')::bigint;
   if next_turn is distinct from current_state.last_turn+1 or ev->>'campaign_id' is distinct from p_campaign::text
    or ev->>'player_id' is distinct from p_actor::text or ev->'committedAsserted' is distinct from 'true'::jsonb
    or ev->>'id' is null or jsonb_typeof(ev->'witness_ids') is distinct from 'array'
    or jsonb_typeof(ev->'directed_effects') is distinct from 'array' then raise exception 'fixture_turn_invalid'; end if;
   update turn_state set last_turn=next_turn,revision=revision+1 where campaign_id=p_campaign;
   insert into outcome_sources values(p_campaign,ev->>'id',p_source,p_input);
  end $fixture$;
  revoke all on function character_memory_candidate.commit_fixture_turn(uuid,uuid,integer,text,jsonb) from public,anon,authenticated;`);
 exec('insert into character_memory_candidate.turn_state values ('+uuid(campaign)+',2,0);');
 const turnCall=(actor,revision,source,fixture)=>'select character_memory_candidate.commit_fixture_turn('+[uuid(campaign),uuid(actor),revision,lit(source),json(fixture)].join(',')+');';
 const before=()=>exec('select last_turn||\':\'||revision from character_memory_candidate.turn_state where campaign_id='+uuid(campaign)+';');
 const sourceCount=()=>exec('select count(*) from character_memory_candidate.outcome_sources where campaign_id='+uuid(campaign)+';');
 rejects(database,turnCall(spectator,0,'source-1',input),/fixture_turn_denied/);
 rejects(database,'set local role authenticated; '+turnCall(owner,0,'source-1',input),/permission denied/);
 rejects(database,turnCall(owner,0,'source-1',{...input,events:[{...input.events[0],committedAsserted:false}]}),/fixture_turn_invalid/);
 assert.equal(before(),'2:0');assert.equal(sourceCount(),'0');
 exec(turnCall(owner,0,'source-1',input));
 assert.equal(before(),'3:1');assert.equal(sourceCount(),'1');
 rejects(database,turnCall(owner,0,'source-1',input),/fixture_turn_stale/);
 // Force a failure AFTER updating world state: the source primary key is
 // already occupied. PostgreSQL must roll back both effects together.
 const duplicate={...input,events:[{...input.events[0],turn_no:4}]};
 rejects(database,turnCall(owner,1,'source-2',duplicate),/duplicate key/);
 assert.equal(before(),'3:1');assert.equal(sourceCount(),'1');
 assert.deepEqual(JSON.parse(exec('select input from character_memory_candidate.outcome_sources where campaign_id='+uuid(campaign)+';')),input);
 pass('atomic synthetic turn and witness source: deny unauthorized and uncommitted input, roll back state on source failure');
 const invoke=async(name,args)=>{const value=await parallelSql(database,'select character_memory_candidate.'+name+'('+args.join(',')+');');return value?JSON.parse(value):null;};
 const load=a=>invoke('load_authorized',[uuid(a.actorId),uuid(a.campaignId),lit(a.outcomeId),uuid(a.requestId)]);
 const commit=a=>invoke('commit_authorized',[uuid(a.actorId),uuid(a.campaignId),lit(a.outcomeId),uuid(a.requestId),a.expectedRevision,lit(a.sourceRevision),json(a.input),json(a.result)]);
 const service=(append=commit)=>createCharacterMemoryService({authenticate:async token=>token==='owner-fixture'?{id:owner}:token==='spectator-fixture'?{id:spectator}:null,loadAuthorizedOutcome:load,appendAuthorizedProjection:append});
 const body={campaignId:campaign,outcomeId:'authorized-a',requestId:randomUUID(),expectedRevision:2};
 const request=(svc,b=body,token='owner-fixture')=>svc({authorization:'Bearer '+token,body:b});
 assert.equal((await request(service(),body,'bad')).status,401);
 assert.equal((await request(service(),body,'spectator-fixture')).status,403);
 assert.equal((await request(service(),{...body,witness_ids:['merchant']})).status,400);
 const memberWhere=' where campaign_id='+uuid(campaign)+' and user_id='+uuid(spectator);
 exec("update public.campaign_members set role='GM'"+memberWhere+';');
 const revoked=await request(service(async args=>{exec("update public.campaign_members set role='SPECTATOR'"+memberWhere+';');return commit(args);}),body,'spectator-fixture');
 assert.equal(revoked.status,403);
 const changed=await request(service(async args=>{exec("update character_memory_candidate.outcome_sources set source_revision='source-2' where campaign_id="+uuid(campaign)+" and outcome_id='authorized-a';");return commit(args);}));
 assert.equal(changed.status,409);
 const first=await request(service());assert.equal(first.status,200);assert.equal(first.body.revision,3);
 assert.deepEqual(await request(service()),first);
 exec("update public.campaign_members set role='GM'"+memberWhere+';');
 assert.equal((await request(service(),body,'spectator-fixture')).status,409);
 exec("update public.campaign_members set role='SPECTATOR'"+memberWhere+';');
 rejects(database,'set local role authenticated; select * from character_memory_candidate.authorized_receipts;',/permission denied/);
 assert.equal(exec('select count(*) from character_memory_candidate.authorized_receipts;'),'1');
 pass('character projection service to PostgreSQL with active membership, revoked role, source conflict and replay');
 return {body,receipt:first.body,turnState:before()};
}
