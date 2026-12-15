import assert from'node:assert/strict';import{randomUUID}from'node:crypto';import{mainProgressionFixture}from'./main-progression-fixture.mjs';
const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
export async function verifyMainProgressionPostgres({sql,parallelSql,rejects,owner,outsider,database='candidate',pass}){
 const exec=s=>sql(database,s),service=s=>'set local role service_role;'+s,f=mainProgressionFixture(owner),c=f.campaign;
 exec(f.sql);const plan=JSON.parse(exec(service(`select public.main_turn_migration_plan('${c}','${owner}');`)));
 exec(`update private.main_turn_routes set minutes=16 where campaign_id='${c}' and id='${f.outbound}';`);
 rejects(database,service(`select public.main_turn_enroll('${c}','${owner}','${plan.fingerprint}');`),/main_turn_source_conflict/);
 exec(`update private.main_turn_routes set minutes=15 where campaign_id='${c}' and id='${f.outbound}';`);
 const reviewed=JSON.parse(exec(service(`select public.main_turn_migration_plan('${c}','${owner}');`)));
 exec(service(`select public.main_turn_enroll('${c}','${owner}','${reviewed.fingerprint}');`));
 const read=()=>JSON.parse(exec(service(`select public.main_turn_read('${c}','${owner}');`))),ids=()=>read().actions.map(a=>a.id);
 assert.ok(ids().includes(`travel:${f.outbound}`));assert.ok(!ids().includes(`travel:${f.lockedRoute}`));assert.ok(!ids().includes(`quest:${f.reportQuest}`));
 const command=(action,turn,id=randomUUID())=>service(`select public.main_turn_commit('${c}','${owner}',${lit(id)},${turn},${lit(action)});`);
 const snapshotQuery=`select jsonb_build_object('world',(select to_jsonb(c) from public.campaigns c where id='${c}'),'entities',(select jsonb_agg(to_jsonb(e) order by id) from public.campaign_entities e where campaign_id='${c}'),'stats',(select jsonb_agg(to_jsonb(s) order by entity_id) from public.character_stats s where campaign_id='${c}'),'npcs',(select jsonb_agg(to_jsonb(n) order by id) from public.npcs n where campaign_id='${c}'),'clock',(select to_jsonb(w) from public.world_clocks w where campaign_id='${c}'),'encounters',(select jsonb_agg(to_jsonb(e) order by id) from public.combat_encounters e where campaign_id='${c}'),'participants',(select jsonb_agg(to_jsonb(p) order by encounter_id,entity_id) from public.combat_participants p join public.combat_encounters e on e.id=p.encounter_id where e.campaign_id='${c}'),'quests',(select jsonb_agg(to_jsonb(q) order by id) from public.campaign_quests q where campaign_id='${c}'),'sources',(select jsonb_agg(to_jsonb(o) order by turn_no) from private.main_turn_outcomes o where campaign_id='${c}'),'memory',(select jsonb_agg(to_jsonb(m)-'embedding' order by id) from public.npc_memory m where campaign_id='${c}'));`;
 const snapshot=()=>exec(snapshotQuery),before=snapshot();
 rejects(database,command(`travel:${f.lockedRoute}`,1),/main_turn_choice_unavailable/);assert.equal(snapshot(),before);
 exec(`alter table public.game_turns add constraint progression_rollback_probe check(campaign_id<>'${c}' or turn_no<>2 or speaker<>'GM') not valid;`);
 rejects(database,command(`travel:${f.outbound}`,1),/progression_rollback_probe/);assert.equal(snapshot(),before);exec('alter table public.game_turns drop constraint progression_rollback_probe;');
 const travel=JSON.parse(exec(command(`travel:${f.outbound}`,1)));assert.equal(travel.world_state.location,'Archive');assert.equal(travel.world_clock.minute,15);assert.equal(travel.witness_count,2);
 assert.equal(exec(`select count(*) from public.npc_memory where campaign_id='${c}' and npc_id='${f.absent}' and metadata->>'origin'='main-turn-v1';`),'0');
 const originalRoll=exec("select pg_get_functiondef('private.main_turn_roll()'::regprocedure);");
 const rolled=(statement,roll)=>`create or replace function private.main_turn_roll() returns integer language sql volatile security invoker set search_path='' as 'select ${roll}';${statement}reset role;${originalRoll};`;
 const miss=JSON.parse(exec(rolled(command(`attack:${f.absent}`,2),1)));assert.equal(miss.resolution.actor_roll,1);assert.equal(miss.resolution.damage,0);assert.equal(miss.resolution.retaliation,0);
 assert.deepEqual(ids().sort(),[`attack:${f.absent}`,`retreat:${miss.resolution.encounter}`].sort());
 rejects(database,command('rest',3),/main_turn_choice_unavailable/);rejects(database,command(`travel:${f.homebound}`,3),/main_turn_choice_unavailable/);
 const retreat=JSON.parse(exec(command(`retreat:${miss.resolution.encounter}`,3)));assert.equal(retreat.resolution.status,'ABORTED');assert.ok(ids().includes(`travel:${f.homebound}`));
 const priorFight=snapshot();exec(`alter table public.game_turns add constraint progression_rollback_probe check(campaign_id<>'${c}' or turn_no<>5 or speaker<>'GM') not valid;`);
 rejects(database,rolled(command(`attack:${f.absent}`,4),20),/progression_rollback_probe/);assert.equal(snapshot(),priorFight);exec('alter table public.game_turns drop constraint progression_rollback_probe;');
 const victory=JSON.parse(exec(rolled(command(`attack:${f.absent}`,4),20)));assert.equal(victory.resolution.enemy_hp,0);assert.equal(victory.witness_count,1);assert.ok(ids().includes(`quest:${f.quest}`));
 assert.equal(exec(`select status from public.npcs where id='${f.absent}';`),'DEAD');
 assert.equal(exec(`select count(*) from public.npc_memory where campaign_id='${c}' and npc_id='${f.target}' and metadata->>'origin'='main-turn-v1';`),'1');
 const rewardId=randomUUID(),rewardCommand=command(`quest:${f.quest}`,5,rewardId),reward=JSON.parse(exec(rewardCommand));assert.equal(reward.resolution.reward_xp,40);assert.deepEqual(JSON.parse(exec(rewardCommand)),reward);
 rejects(database,command(`quest:${f.quest}`,6),/main_turn_choice_unavailable/);assert.equal(exec(`select experience from public.character_stats where entity_id='${f.pc}';`),'40');
 exec(command(`travel:${f.homebound}`,6));assert.ok(ids().includes(`quest:${f.reportQuest}`));assert.ok(ids().includes(`travel:${f.lockedRoute}`));
 const race=await Promise.allSettled([parallelSql(database,command(`quest:${f.reportQuest}`,7)),parallelSql(database,command('rest',7))]);assert.equal(race.filter(x=>x.status==='fulfilled').length,1);assert.match(String(race.find(x=>x.status==='rejected').reason),/main_turn_stale/);
 if(ids().includes(`quest:${f.reportQuest}`))exec(command(`quest:${f.reportQuest}`,8));
 assert.equal(exec(`select experience from public.character_stats where entity_id='${f.pc}';`),'50');
 // Defeat uses a separate synthetic campaign, so the successful journey remains inspectable.
 const lost=mainProgressionFixture(owner);exec(lost.sql);exec(`update public.character_stats set hp=1,max_hp=1,attack=0,armor=0 where entity_id='${lost.pc}';update public.character_stats set hp=100,max_hp=100,armor=100 where entity_id='${lost.absent}';`);
 const lp=JSON.parse(exec(service(`select public.main_turn_migration_plan('${lost.campaign}','${owner}');`)));exec(service(`select public.main_turn_enroll('${lost.campaign}','${owner}','${lp.fingerprint}');select public.main_turn_commit('${lost.campaign}','${owner}','move',1,'travel:${lost.outbound}');`));
 const lose=service(`select public.main_turn_commit('${lost.campaign}','${owner}','fight',2,'attack:${lost.absent}');`);const defeat=JSON.parse(exec(rolled(lose,20)));assert.equal(defeat.resolution.hero_hp,0);
 assert.deepEqual(JSON.parse(exec(service(`select public.main_turn_read('${lost.campaign}','${owner}');`))).actions,[]);assert.equal(exec(`select status from public.campaign_quests where id='${lost.quest}';`),'OPEN');
 rejects(database,'set local role authenticated;select * from private.main_turn_routes;',/permission denied/);
 rejects(database,'set local role authenticated;select private.main_turn_roll();',/permission denied/);
 pass('main progression: travel and combat rollback, fixed-roll miss/victory/defeat, retreat, pre-action witnesses, quest prerequisites, exact rewards, concurrent ordering and private rule denial');
 return{snapshotQuery,snapshot:snapshot()};
}
export function verifyMainProgressionRestore({sql,fixture,database='recovered'}){assert.equal(sql(database,fixture.snapshotQuery),fixture.snapshot);}
