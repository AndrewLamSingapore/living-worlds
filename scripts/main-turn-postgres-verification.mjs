import assert from 'node:assert/strict';import{randomUUID}from'node:crypto';import{mainTurnFixture}from'./main-turn-fixture.mjs';
const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
export async function verifyMainTurnPostgres({sql,parallelSql,rejects,owner,outsider,database='candidate',pass}){
 const exec=s=>sql(database,s),service=s=>'set local role service_role; '+s,f=mainTurnFixture(owner),c=f.campaign;
 exec(f.sql);
 const plan=()=>JSON.parse(exec(service(`select public.main_turn_migration_plan('${c}','${owner}');`)));
 const enroll=p=>service(`select public.main_turn_enroll('${c}','${owner}',${lit(p.fingerprint)});`);
 const historyQuery=`select jsonb_build_object('turns',(select jsonb_agg(to_jsonb(t) order by id) from public.game_turns t where campaign_id='${c}'), 'memories',(select jsonb_agg(to_jsonb(t)-'embedding' order by id) from public.npc_memory t where campaign_id='${c}'),'relationships',(select jsonb_agg(to_jsonb(t) order by id) from public.npc_relationships t where campaign_id='${c}'),'items',(select jsonb_agg(to_jsonb(t) order by id) from public.inventory_items t where campaign_id='${c}'));`;
 exec(`update public.game_sessions set turn_count=2 where id='${f.session}';`);rejects(database,enroll(plan()),/main_turn_migration_ineligible/);exec(`update public.game_sessions set turn_count=1 where id='${f.session}';`);
 const p=plan(),history=exec(historyQuery);assert.equal(p.turn_mismatch,false);assert.equal(p.missing_controlled_stats,false);assert.ok(p.unknown_npc_locations>0);
 rejects(database,service(`select public.main_turn_migration_plan('${c}','${outsider}');`),/main_turn_forbidden/);
 exec(`update public.inventory_items set quantity=quantity+1 where id='${f.item}';`);rejects(database,enroll(p),/main_turn_source_conflict/);
 exec(`update public.inventory_items set quantity=quantity-1 where id='${f.item}';`);exec(enroll(plan()));assert.equal(exec(historyQuery),history);
 const commit=(action,expected,id=randomUUID(),actor=owner)=>service(`select public.main_turn_commit('${c}','${actor}',${lit(id)},${expected},${lit(action)});`);
 const snapshotQuery=`select jsonb_build_object('world',(select world_state from public.campaigns where id='${c}'),'source',(select jsonb_agg(to_jsonb(o) order by turn_no) from private.main_turn_outcomes o where campaign_id='${c}'),'receipts',(select jsonb_agg(to_jsonb(o) order by request_id) from private.main_turn_receipts o where campaign_id='${c}'),'history',(${historyQuery.slice(0,-1)}));`;
 const snap=()=>exec(snapshotQuery);
 // A failure late in transcript persistence rolls back earlier item/HP changes.
 exec(`alter table public.game_turns add constraint main_turn_rollback_probe check(campaign_id<>'${c}' or turn_no<>2 or speaker<>'GM') not valid;`);
 const before=snap();rejects(database,commit(`aid:${f.target}:${f.item}`,1),/main_turn_rollback_probe/);assert.equal(snap(),before);
 exec('alter table public.game_turns drop constraint main_turn_rollback_probe;');
 const id=randomUUID(),command=commit(`aid:${f.target}:${f.item}`,1,id),aid=JSON.parse(exec(command));assert.equal(aid.turn,2);assert.equal(aid.effect,'aid');assert.equal(aid.witness_count,2);assert.deepEqual(JSON.parse(exec(command)),aid);
 const after=snap();rejects(database,commit('rest',1,id),/main_turn_replay_conflict/);rejects(database,commit('rest',1),/main_turn_stale/);rejects(database,commit('rest',2,randomUUID(),outsider),/main_turn_forbidden/);assert.equal(snap(),after);
 assert.equal(exec(`select hp from public.character_stats where entity_id='${f.target}';`),'6');
 assert.equal(exec(`select quantity from public.inventory_items where id='${f.item}';`),'7');
 assert.equal(exec(`select count(*) from public.npc_memory where campaign_id='${c}' and metadata->>'origin'='main-turn-v1' and npc_id='${f.absent}';`),'0');
 assert.equal(exec(`select trust from public.npc_relationships where campaign_id='${c}' and npc_id='${f.target}' and target_id='${owner}';`),'6'); // historic +3, committed aid +3
 assert.equal(exec(`select trust from public.npc_relationships where campaign_id='${c}' and npc_id='${f.witness}' and target_id='${owner}';`),'3');
 rejects(database,`set local role authenticated;select * from private.main_turn_outcomes;`,/permission denied/);
 rejects(database,`set local role authenticated;select public.main_turn_commit('${c}','${owner}','forged',2,'rest');`,/permission denied/);
 const auth=`set local role authenticated;set local request.jwt.claim.sub='${owner}';select set_config('request.jwt.claims','{"sub":"${owner}","role":"authenticated"}',true);`;
 assert.equal(exec(auth+`select count(*) from public.inventory_items where campaign_id='${c}';`).split('\n').at(-1),'2');
 assert.equal(exec(auth+`with changed as(update public.inventory_items set quantity=999 where id='${f.item}' returning id)select count(*) from changed;`).split('\n').at(-1),'0');
 assert.equal(exec(auth+`with changed as(update public.campaigns set world_state='{}' where id='${c}' returning id)select count(*) from changed;`).split('\n').at(-1),'0');
 rejects(database,service(`insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content,metadata) values('${f.session}','${c}',3,'PLAYER','fake help',jsonb_build_object('user_id','${owner}'));`),/uncommitted_main_turn/);
 let turn=2;const action=a=>JSON.parse(exec(commit(a,turn++)));
 action(`promise:${f.target}:${f.item}`);action(`break:${f.target}`);action(`promise:${f.target}:${f.item}`);action(`deliver:${f.target}`);action(`help:${f.target}`);
 assert.equal(exec(`select count(*) from public.npc_action_log a join public.inventory_items i on i.id=(a.outcome->>'item_id')::uuid where a.campaign_id='${c}' and a.tick_id=7 and i.owner_entity_id='${f.pc}';`),'1');
 assert.equal(exec(`select count(*) from private.main_turn_outcomes where campaign_id='${c}' and effect_before is not null and effect_after is not null;`),'6');
 const race=await Promise.allSettled([parallelSql(database,commit('rest',turn)),parallelSql(database,commit(`talk:${f.target}`,turn))]);assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.match(String(race.find(r=>r.status==='rejected').reason),/main_turn_stale/);
 const final=snap();exec(`update public.campaign_members set status='LEFT' where campaign_id='${c}' and user_id='${owner}';`);rejects(database,command,/main_turn_forbidden/);assert.equal(snap(),final);exec(`update public.campaign_members set status='ACTIVE' where campaign_id='${c}' and user_id='${owner}';`);
 pass('main narrator: historic migration, actual mechanics, witness scope, late rollback, write isolation, concurrency, bound replay and revocation');
 return{campaign:c,snapshotQuery,snapshot:final};
}
export function verifyMainTurnRestore({sql,fixture,database='recovered'}){assert.equal(sql(database,fixture.snapshotQuery),fixture.snapshot);}
