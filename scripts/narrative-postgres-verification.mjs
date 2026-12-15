import assert from 'node:assert/strict';import{randomUUID}from'node:crypto';
import{createNarrativeState,applyNarrativeChoice}from'../supabase/functions/_shared/narrative-rules.js';
const lit=v=>"'"+String(v).replaceAll("'","''")+"'";const json=v=>lit(JSON.stringify(v))+'::jsonb';
export async function verifyNarrativePostgres({sql,parallelSql,rejects,owner,outsider,database='candidate',pass}){
 const exec=s=>sql(database,s),service=s=>'set local role service_role; '+s;
 const campaign=randomUUID(),ids=[randomUUID(),randomUUID(),randomUUID()];
 exec(`insert into public.campaigns(id,owner_id,title,world_state) values('${campaign}','${owner}','Narrative acceptance','{"narrative_mode":"ashen-gate-memory-v1"}');`);
 const initial=createNarrativeState({campaignId:campaign,ownerId:owner,characterIds:ids});
 const startId=randomUUID(),start=service(`select public.narrative_start('${campaign}','${owner}','${startId}',${json(initial)});`);
 const first=JSON.parse(exec(start));assert.deepEqual(JSON.parse(exec(start)),first);
 const read=()=>JSON.parse(exec(service(`select public.narrative_read('${campaign}','${owner}',null);`)));
 const commit=(choice,prior,next,id=randomUUID())=>service(`select public.narrative_commit('${campaign}','${owner}','${id}',${prior.revision},${lit(choice)},${json(next)});`);
 rejects(database,service(`select public.narrative_read('${campaign}','${outsider}',null);`),/narrative_forbidden/);
 rejects(database,`set local role authenticated;select * from private.narrative_state;`,/permission denied/);
 let current=first;
 const projected=()=>exec(`select jsonb_build_object('state',(select state from private.narrative_state where session_id='${first.session_id}'),
 'sources',(select jsonb_agg(to_jsonb(o) order by revision) from private.narrative_outcomes o where session_id='${first.session_id}'),
 'memory',(select jsonb_agg(to_jsonb(m)-'embedding' order by id) from public.npc_memory m where campaign_id='${campaign}'),
 'relationships',(select jsonb_agg(to_jsonb(r) order by id) from public.npc_relationships r where campaign_id='${campaign}'));`);
 // Tampered supply transfer fails after projection work, proving transaction-wide rollback.
 const next=applyNarrativeChoice(initial,'aid_guard',0),bad=structuredClone(next);bad.supplies=3;
 const before=projected();rejects(database,commit('aid_guard',current,bad),/narrative_invalid_transition/);assert.equal(projected(),before);
 // Two real connections attempt the same revision. Only one source can commit.
 const requests=['aid_guard','sabotage_alarm'].map(choice=>({choice,next:applyNarrativeChoice(initial,choice,0),id:randomUUID()}));
 const race=await Promise.allSettled(requests.map(r=>parallelSql(database,commit(r.choice,current,r.next,r.id))));
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.match(String(race.find(r=>r.status==='rejected').reason),/narrative_stale_revision/);
 const index=race.findIndex(r=>r.status==='fulfilled'),winner=requests[index];current=JSON.parse(race[index].value);
 assert.deepEqual(JSON.parse(exec(commit(winner.choice,first,winner.next,winner.id))),current);
 const snap=projected();rejects(database,commit(winner.choice==='aid_guard'?'sabotage_alarm':'aid_guard',first,winner.next,winner.id),/narrative_replay_conflict/);assert.equal(projected(),snap);
 // No all-NPC transcript trigger and no prose-as-authority path for enrolled campaigns.
 assert.equal(exec(`select count(*) from public.npc_memory where campaign_id='${campaign}';`),'2');
 assert.equal(exec(`select count(*) from public.npc_memory where campaign_id='${campaign}' and npc_id='${ids[2]}';`),'0');
 rejects(database,service(`insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content) values('${first.session_id}','${campaign}',2,'GM','help everyone');`),/uncommitted_narrative_turn/);
 assert.equal(projected(),snap);
 const action=choice=>{const n=applyNarrativeChoice(current.state,choice,current.revision);current=JSON.parse(exec(commit(choice,current,n)));return current;};
 action('promise_supplies');action('break_promise');action('promise_supplies');action('deliver_supplies');
 assert.equal(current.state.promise.status,'FULFILLED');assert.equal(current.state.guardSupplies,1);
 const expectedTrust=(winner.choice==='aid_guard'?3:-4)-4+3;assert.equal(current.state.characters[0].trust,expectedTrust);
 action('request_help');
 const r=exec(`select trust from public.npc_relationships where campaign_id='${campaign}' and npc_id='${ids[0]}' and target_id='${owner}';`);assert.equal(r,String(expectedTrust));
 const revoked=projected();exec(`update public.campaign_members set status='LEFT' where campaign_id='${campaign}' and user_id='${owner}';`);
 rejects(database,readService(campaign,owner),/narrative_forbidden/);assert.equal(projected(),revoked);
 exec(`update public.campaign_members set status='ACTIVE' where campaign_id='${campaign}' and user_id='${owner}';`);
 assert.deepEqual(read().state,current.state);
 pass('committed narrative: real SQL mechanical rollback, concurrent ordering, promises, witness scope, exact replay and revocation');
 return{campaign,sessionId:first.session_id,state:current.state,snapshot:projected()};
}
function readService(campaign,owner){return`set local role service_role;select public.narrative_read('${campaign}','${owner}',null);`;}
export function verifyNarrativeRestore({sql,fixture,database='recovered'}){
 const result=JSON.parse(sql(database,readService(fixture.campaign,fixture.state.ownerId)));
 assert.deepEqual(result.state,fixture.state);
 const sources=JSON.parse(sql(database,`select jsonb_agg(source order by revision) from private.narrative_outcomes where session_id='${fixture.sessionId}';`));
 assert.equal(sources.length,fixture.state.revision);
 assert.equal(sql(database,`select count(*) from private.narrative_outcomes where session_id='${fixture.sessionId}' and (gm_turn_id is null or player_turn_id is null);`),'0');
}
