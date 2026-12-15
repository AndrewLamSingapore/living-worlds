-- Extend the enrolled main campaign transaction. No campaign is enrolled here.
create unique index main_quests_campaign_id on public.campaign_quests(campaign_id,id);
create unique index main_items_campaign_id on public.inventory_items(campaign_id,id);
create table private.main_turn_routes (
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 id uuid not null default gen_random_uuid(),from_scene text not null,to_scene text not null,
 minutes integer not null default 10 check(minutes between 1 and 1440),required_quest uuid,
 primary key(campaign_id,id),check(length(from_scene) between 1 and 160),check(length(to_scene) between 1 and 160),check(from_scene<>to_scene),
 foreign key(campaign_id,required_quest) references public.campaign_quests(campaign_id,id)
);
create table private.main_turn_quest_rules (
 campaign_id uuid not null references public.campaigns(id) on delete cascade,quest_id uuid not null,
 required_scene text,defeated_npc uuid,delivery_item uuid,delivery_recipient uuid,
 reward_xp integer not null default 0 check(reward_xp between 0 and 1000),primary key(campaign_id,quest_id),
 foreign key(campaign_id,quest_id) references public.campaign_quests(campaign_id,id) on delete cascade,
 foreign key(campaign_id,defeated_npc) references public.npcs(campaign_id,id),
 foreign key(campaign_id,delivery_item) references public.inventory_items(campaign_id,id),
 foreign key(campaign_id,delivery_recipient) references public.npcs(campaign_id,id),
 check(required_scene is null or length(required_scene) between 1 and 160),
 check((delivery_item is null)=(delivery_recipient is null)),
 check(required_scene is not null or defeated_npc is not null or delivery_item is not null)
);
alter table private.main_turn_routes enable row level security;alter table private.main_turn_routes force row level security;
alter table private.main_turn_quest_rules enable row level security;alter table private.main_turn_quest_rules force row level security;
revoke all on private.main_turn_routes,private.main_turn_quest_rules from public,anon,authenticated;
grant all on private.main_turn_routes,private.main_turn_quest_rules to service_role;
-- Participants have no campaign_id; protect this legacy surface through its encounter.
create policy main_turn_participant_insert_guard on public.combat_participants as restrictive for insert to authenticated
 with check(not exists(select 1 from public.combat_encounters e join public.main_turn_campaigns m on m.campaign_id=e.campaign_id where e.id=combat_participants.encounter_id));
create policy main_turn_participant_update_guard on public.combat_participants as restrictive for update to authenticated
 using(not exists(select 1 from public.combat_encounters e join public.main_turn_campaigns m on m.campaign_id=e.campaign_id where e.id=combat_participants.encounter_id))
 with check(not exists(select 1 from public.combat_encounters e join public.main_turn_campaigns m on m.campaign_id=e.campaign_id where e.id=combat_participants.encounter_id));
create policy main_turn_participant_delete_guard on public.combat_participants as restrictive for delete to authenticated
 using(not exists(select 1 from public.combat_encounters e join public.main_turn_campaigns m on m.campaign_id=e.campaign_id where e.id=combat_participants.encounter_id));

create function private.main_turn_quest_ready(p_campaign uuid,p_quest uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from private.main_turn_quest_rules r join public.campaign_quests q on q.id=r.quest_id and q.campaign_id=r.campaign_id
 where r.campaign_id=p_campaign and r.quest_id=p_quest and q.status='OPEN'
 and (r.required_scene is null or r.required_scene=(select world_state->>'location' from public.campaigns where id=p_campaign))
 and (r.defeated_npc is null or exists(select 1 from public.combat_encounters e where e.campaign_id=p_campaign and e.status='COMPLETED'
   and e.state->>'origin'='main-progression-v1' and e.state->>'defeated_npc'=r.defeated_npc::text))
 and (r.delivery_item is null or exists(select 1 from private.main_turn_outcomes o where o.campaign_id=p_campaign and o.effect_kind='promise_kept'
   and o.action_spec->>'item'=r.delivery_item::text and o.action_spec->>'npc'=r.delivery_recipient::text))
 and not exists(select 1 from public.quest_edges e join public.campaign_quests prior on prior.id=e.from_quest_id and prior.campaign_id=e.campaign_id
   where e.campaign_id=p_campaign and e.to_quest_id=p_quest and
   ((e.edge_type in ('UNLOCKS','REQUIRES','BRANCHES_TO') and prior.status<>'COMPLETED') or (e.edge_type='BLOCKS' and prior.status='COMPLETED'))));
$$;
create function private.main_turn_roll() returns integer language sql volatile security invoker set search_path='' as $$
 select 1+floor(pg_catalog.random()*20)::integer;
$$;

alter function private.main_turn_catalog(uuid,uuid) rename to main_turn_social_catalog;
create function private.main_turn_catalog(p_campaign uuid,p_actor uuid) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
declare pc uuid; scene_name text; encounter public.combat_encounters%rowtype; n record; r record; q record; choices jsonb;
begin
 select e.id into pc from public.campaign_entities e join public.character_stats s on s.entity_id=e.id and s.campaign_id=e.campaign_id
 where e.campaign_id=p_campaign and e.kind='PC' and e.state->>'controlled_by'=p_actor::text
 and upper(coalesce(e.state->>'status','ACTIVE'))<>'DEAD' and s.hp>0 order by e.id limit 1;
 if pc is null then return '[]';end if;
 select world_state->>'location' into scene_name from public.campaigns where id=p_campaign;
 select * into encounter from public.combat_encounters where campaign_id=p_campaign and status='ACTIVE' order by id limit 1;
 if found then
  if encounter.state->>'origin' is distinct from 'main-progression-v1' or encounter.state->>'pc' is distinct from pc::text or encounter.state->>'actor_id' is distinct from p_actor::text then return '[]';end if;
  select id,name into n from public.campaign_entities where campaign_id=p_campaign and id=(encounter.state->>'opponent')::uuid;
  return jsonb_build_array(jsonb_build_object('id','attack:'||n.id,'label','Attack '||n.name,'type','ATTACK','pc',pc,'npc',n.id,'resolver','main-progression-v1'),
    jsonb_build_object('id','retreat:'||encounter.id,'label','Withdraw from the fight','type','RETREAT','pc',pc,'encounter',encounter.id,'resolver','main-progression-v1'));
 end if;
 choices:=private.main_turn_social_catalog(p_campaign,p_actor);
 for r in select * from private.main_turn_routes route where route.campaign_id=p_campaign and route.from_scene=scene_name
 and (route.required_quest is null or exists(select 1 from public.campaign_quests quest where quest.campaign_id=p_campaign and quest.id=route.required_quest and quest.status='COMPLETED')) order by route.id limit 32 loop
  choices:=choices||jsonb_build_array(jsonb_build_object('id','travel:'||r.id,'label','Travel to '||r.to_scene||' ('||r.minutes||' min)','type','TRAVEL','pc',pc,'route',r.id,'resolver','main-progression-v1'));
 end loop;
 for n in select e.id,e.name from public.campaign_entities e join public.npcs npc on npc.id=e.id and npc.campaign_id=e.campaign_id
 join private.main_turn_placements p on p.entity_id=e.id and p.campaign_id=e.campaign_id
 join public.character_stats s on s.entity_id=e.id and s.campaign_id=e.campaign_id
 where e.campaign_id=p_campaign and p.scene=scene_name and npc.status='ACTIVE' and s.hp>0 order by e.id limit 8 loop
  choices:=choices||jsonb_build_array(jsonb_build_object('id','attack:'||n.id,'label','Attack '||n.name,'type','ATTACK','pc',pc,'npc',n.id,'resolver','main-progression-v1'));
 end loop;
 for q in select quest.id,quest.title from public.campaign_quests quest where quest.campaign_id=p_campaign and private.main_turn_quest_ready(p_campaign,quest.id) order by quest.id limit 32 loop
  choices:=choices||jsonb_build_array(jsonb_build_object('id','quest:'||q.id,'label','Complete: '||q.title,'type','QUEST','pc',pc,'quest',q.id,'resolver','main-progression-v1'));
 end loop;
 return choices;
end $$;

create function private.main_turn_resolve_progression(p_campaign uuid,p_actor uuid,p_spec jsonb,p_turn integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare pc uuid:=(p_spec->>'pc')::uuid; target uuid:=(p_spec->>'npc')::uuid; encounter public.combat_encounters%rowtype;
 route private.main_turn_routes%rowtype; rules private.main_turn_quest_rules%rowtype; hero public.character_stats%rowtype; enemy public.character_stats%rowtype;
 actor_roll integer; enemy_roll integer; actor_hit boolean; enemy_hit boolean:=false; damage integer:=0; retaliation integer:=0;
 text_result text; target_name text; resolution jsonb; minutes integer:=10; effect text:='neutral'; quest_title text;
begin
 case p_spec->>'type'
 when 'TRAVEL' then
  select * into route from private.main_turn_routes where campaign_id=p_campaign and id=(p_spec->>'route')::uuid;
  update public.campaigns set world_state=world_state||jsonb_build_object('location',route.to_scene,'scene_label',route.to_scene) where id=p_campaign;
  update public.campaign_entities set state=state||jsonb_build_object('location',route.to_scene),updated_at=now()
    where campaign_id=p_campaign and kind='PC' and upper(coalesce(state->>'status','ACTIVE'))<>'DEAD';
  minutes:=route.minutes;text_result:='Your party travelled from '||route.from_scene||' to '||route.to_scene||' in '||route.minutes||' minutes.';
  resolution:=jsonb_build_object('from',route.from_scene,'to',route.to_scene);
 when 'QUEST' then
  select * into rules from private.main_turn_quest_rules where campaign_id=p_campaign and quest_id=(p_spec->>'quest')::uuid;
  if not private.main_turn_quest_ready(p_campaign,rules.quest_id) then raise exception 'main_turn_choice_unavailable';end if;
  update public.campaign_quests set status='COMPLETED',resolved_turn=p_turn,updated_at=now() where campaign_id=p_campaign and id=rules.quest_id and status='OPEN' returning title into quest_title;
  if not found then raise exception 'main_turn_choice_unavailable';end if;
  update public.character_stats set experience=experience+rules.reward_xp,updated_at=now() where campaign_id=p_campaign and entity_id=pc;
  text_result:='Completed: '||quest_title||'. You earned '||rules.reward_xp||' XP.';effect:='quest_completed';
  resolution:=jsonb_build_object('quest',rules.quest_id,'reward_xp',rules.reward_xp);
 when 'RETREAT' then
  update public.combat_encounters set status='ABORTED',ended_at=now(),state=state||jsonb_build_object('exit','RETREAT','resolved_turn',p_turn)
   where campaign_id=p_campaign and id=(p_spec->>'encounter')::uuid and status='ACTIVE' and state->>'actor_id'=p_actor::text returning * into encounter;
  if not found then raise exception 'main_turn_choice_unavailable';end if;
  update public.combat_participants set active=false where encounter_id=encounter.id;
  minutes:=1;text_result:='You withdrew from the fight. No attack was made this turn.';
  resolution:=jsonb_build_object('encounter',encounter.id,'status','ABORTED');
 when 'ATTACK' then
  select * into hero from public.character_stats where campaign_id=p_campaign and entity_id=pc for update;
  select * into enemy from public.character_stats where campaign_id=p_campaign and entity_id=target for update;
  if hero.hp<=0 or enemy.hp<=0 then raise exception 'main_turn_choice_unavailable';end if;
  select name into target_name from public.campaign_entities where campaign_id=p_campaign and id=target;
  select * into encounter from public.combat_encounters where campaign_id=p_campaign and status='ACTIVE' order by id limit 1 for update;
  if not found then
   insert into public.combat_encounters(campaign_id,state) values(p_campaign,jsonb_build_object('origin','main-progression-v1','actor_id',p_actor,'pc',pc,'opponent',target,'scene',
    (select world_state->>'location' from public.campaigns where id=p_campaign))) returning * into encounter;
   insert into public.combat_participants(encounter_id,entity_id,side) values(encounter.id,pc,'PLAYER'),(encounter.id,target,'OPPOSITION');
  end if;
  actor_roll:=private.main_turn_roll();actor_hit:=actor_roll=20 or (actor_roll<>1 and actor_roll::bigint+hero.attack>=enemy.armor);
  if actor_hit then damage:=least(enemy.hp,greatest(1,least(100,hero.attack))+case when actor_roll=20 then 1 else 0 end);end if;
  update public.character_stats set hp=hp-damage,updated_at=now() where campaign_id=p_campaign and entity_id=target returning * into enemy;
  text_result:='You attacked '||target_name||': d20 '||actor_roll||' + '||hero.attack||' vs armor '||enemy.armor||'. '||case when actor_hit then 'Hit for '||damage||' damage.' else 'Missed.' end;
  if enemy.hp=0 then
   update public.campaign_entities set state=state||'{"status":"DEAD"}'::jsonb,updated_at=now() where campaign_id=p_campaign and id=target;
   update public.combat_encounters set status='COMPLETED',ended_at=now(),state=state||jsonb_build_object('defeated_npc',target,'resolved_turn',p_turn) where id=encounter.id;
   update public.combat_participants set active=false where encounter_id=encounter.id;
   text_result:=text_result||' '||target_name||' was defeated.';
  else
   enemy_roll:=private.main_turn_roll();enemy_hit:=enemy_roll=20 or (enemy_roll<>1 and enemy_roll::bigint+enemy.attack>=hero.armor);
   if enemy_hit then retaliation:=least(hero.hp,greatest(1,least(100,enemy.attack))+case when enemy_roll=20 then 1 else 0 end);end if;
   update public.character_stats set hp=hp-retaliation,updated_at=now() where campaign_id=p_campaign and entity_id=pc returning * into hero;
   text_result:=text_result||' '||target_name||' retaliated: d20 '||enemy_roll||' + '||enemy.attack||' vs armor '||hero.armor||'. '||case when enemy_hit then 'Hit for '||retaliation||' damage.' else 'Missed.' end;
   if hero.hp=0 then
    update public.campaign_entities set state=state||'{"status":"DEAD"}'::jsonb,updated_at=now() where campaign_id=p_campaign and id=pc;
    update public.combat_encounters set status='COMPLETED',ended_at=now(),state=state||jsonb_build_object('defeated_pc',pc,'resolved_turn',p_turn) where id=encounter.id;
    update public.combat_participants set active=false where encounter_id=encounter.id;
    text_result:=text_result||' Your character was defeated.';
   end if;
  end if;
  update public.combat_encounters set current_turn=current_turn+1,round_no=round_no+1 where id=encounter.id;
  minutes:=1;effect:='harm';
  resolution:=jsonb_build_object('encounter',encounter.id,'actor_roll',actor_roll,'actor_hit',actor_hit,'damage',damage,'enemy_roll',enemy_roll,'enemy_hit',enemy_hit,
   'retaliation',retaliation,'hero_hp',hero.hp,'enemy_hp',enemy.hp,'hero_attack',hero.attack,'enemy_armor',enemy.armor,'enemy_attack',enemy.attack,'hero_armor',hero.armor);
 else raise exception 'main_turn_choice_unavailable';end case;
 return jsonb_build_object('text',text_result,'effect',effect,'minutes',minutes,'resolution',resolution);
end $$;
revoke all on function private.main_turn_quest_ready(uuid,uuid),private.main_turn_roll(),private.main_turn_catalog(uuid,uuid),private.main_turn_social_catalog(uuid,uuid),private.main_turn_resolve_progression(uuid,uuid,jsonb,integer) from public,anon,authenticated;
grant execute on function private.main_turn_quest_ready(uuid,uuid),private.main_turn_roll(),private.main_turn_catalog(uuid,uuid),private.main_turn_social_catalog(uuid,uuid),private.main_turn_resolve_progression(uuid,uuid,jsonb,integer) to service_role;

create or replace function private.main_turn_fingerprint(p_campaign uuid) returns text language sql stable security invoker set search_path='' as $$
 select md5(jsonb_build_object('world',(select world_state from public.campaigns where id=p_campaign),
 'sessions',(select jsonb_agg(to_jsonb(t) order by id) from public.game_sessions t where campaign_id=p_campaign),
 'npcs',(select jsonb_agg(to_jsonb(t) order by id) from public.npcs t where campaign_id=p_campaign),
 'clocks',(select jsonb_agg(to_jsonb(t) order by campaign_id) from public.world_clocks t where campaign_id=p_campaign),
 'quests',(select jsonb_agg(to_jsonb(q) order by id) from public.campaign_quests q where campaign_id=p_campaign),
 'edges',(select jsonb_agg(to_jsonb(e) order by id) from public.quest_edges e where campaign_id=p_campaign),
 'routes',(select jsonb_agg(to_jsonb(r) order by id) from private.main_turn_routes r where campaign_id=p_campaign),
 'quest_rules',(select jsonb_agg(to_jsonb(r) order by quest_id) from private.main_turn_quest_rules r where campaign_id=p_campaign),
 'encounters',(select jsonb_agg(to_jsonb(e) order by id) from public.combat_encounters e where campaign_id=p_campaign),
 'entities',(select jsonb_agg(to_jsonb(t) order by id) from public.campaign_entities t where campaign_id=p_campaign),
 'stats',(select jsonb_agg(to_jsonb(t) order by entity_id) from public.character_stats t where campaign_id=p_campaign),
 'inventory',(select jsonb_agg(to_jsonb(t) order by id) from public.inventory_items t where campaign_id=p_campaign),
 'turns',(select jsonb_agg(to_jsonb(t) order by id) from public.game_turns t where campaign_id=p_campaign),
 'memories',(select jsonb_agg(to_jsonb(t)-'embedding' order by id) from public.npc_memory t where campaign_id=p_campaign),
 'relationships',(select jsonb_agg(to_jsonb(t) order by id) from public.npc_relationships t where campaign_id=p_campaign))::text);
$$;

create or replace function public.main_turn_commit(p_campaign uuid,p_actor uuid,p_request text,p_expected integer,p_action text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.campaigns%rowtype; r private.main_turn_receipts%rowtype; spec jsonb; npc uuid; pc uuid; item uuid;
 nname text; iname text; effect text:='neutral'; outcome text; sid uuid; turn integer; prior jsonb; witnesses uuid[];
 delta integer:=0; fear_delta integer:=0; witness uuid; result jsonb; next_clock jsonb; clock public.world_clocks%rowtype;
 progression jsonb; duration integer:=10; before_effect jsonb; after_effect jsonb; granted uuid; pid bigint; gid bigint; hp_before integer; hp_after integer;
begin
 select * into c from public.campaigns where id=p_campaign for update;
 perform 1 from public.campaign_members where campaign_id=p_campaign and user_id=p_actor and status='ACTIVE' and role in ('OWNER','GM','PLAYER') for share;
 if not found or not exists(select 1 from public.main_turn_campaigns where campaign_id=p_campaign) then raise exception 'main_turn_forbidden';end if;
 select * into r from private.main_turn_receipts where campaign_id=p_campaign and request_id=p_request;
 if found then if r.actor_id<>p_actor or r.expected_turn<>p_expected or r.action<>p_action then raise exception 'main_turn_replay_conflict';end if;return r.result;end if;
 if coalesce((c.world_state->>'last_turn')::integer,0)<>p_expected then raise exception 'main_turn_stale';end if;
 if (select count(*) from jsonb_array_elements(private.main_turn_catalog(p_campaign,p_actor)) where value->>'label'=p_action or value->>'id'=p_action)<>1 then raise exception 'main_turn_choice_unavailable';end if;
 select value into spec from jsonb_array_elements(private.main_turn_catalog(p_campaign,p_actor)) where value->>'label'=p_action or value->>'id'=p_action;
 if spec is null then raise exception 'main_turn_choice_unavailable';end if;
 pc:=(spec->>'pc')::uuid;npc:=(spec->>'npc')::uuid;item:=(spec->>'item')::uuid;turn:=p_expected+1;
 select jsonb_build_object('world',(select world_state from public.campaigns where id=p_campaign),'entities',(select jsonb_agg(to_jsonb(e) order by id) from public.campaign_entities e where campaign_id=p_campaign),'quests',(select jsonb_agg(to_jsonb(q) order by id) from public.campaign_quests q where campaign_id=p_campaign),'encounters',(select jsonb_agg(to_jsonb(e) order by id) from public.combat_encounters e where campaign_id=p_campaign),'participants',(select jsonb_agg(to_jsonb(cp) order by encounter_id,entity_id) from public.combat_participants cp join public.combat_encounters ce on ce.id=cp.encounter_id where ce.campaign_id=p_campaign),'items',(select jsonb_agg(to_jsonb(i) order by id) from public.inventory_items i where campaign_id=p_campaign),'stats',(select jsonb_agg(to_jsonb(s) order by entity_id) from public.character_stats s where campaign_id=p_campaign),'promises',(select jsonb_agg(to_jsonb(p) order by actor_id,npc_id) from private.main_turn_promises p where campaign_id=p_campaign)) into before_effect;
 select name into nname from public.campaign_entities where id=npc and campaign_id=p_campaign;
 select name into iname from public.inventory_items where id=item and campaign_id=p_campaign;
 select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'status',n.status,'scene',p.scene) order by n.id),'[]') into prior
 from public.npcs n left join private.main_turn_placements p on p.entity_id=n.id where n.campaign_id=p_campaign;
 select coalesce(array_agg((value->>'id')::uuid order by value->>'id'),'{}') into witnesses from jsonb_array_elements(prior)
 where value->>'status'='ACTIVE' and value->>'scene'=c.world_state->>'location';
 if spec->>'type'='REST' then duration:=60;end if;
 case spec->>'type'
 when 'TRAVEL','ATTACK','RETREAT','QUEST' then
  progression:=private.main_turn_resolve_progression(p_campaign,p_actor,spec,turn);
  outcome:=progression->>'text';effect:=progression->>'effect';duration:=(progression->>'minutes')::integer;
  spec:=spec||jsonb_build_object('resolution',progression->'resolution');
 when 'REST' then
  select hp into hp_before from public.character_stats where entity_id=pc and campaign_id=p_campaign for update;
  update public.character_stats set hp=least(max_hp,hp+1),updated_at=now() where entity_id=pc and campaign_id=p_campaign returning hp into hp_after;
  outcome:='You rested for an hour. Health changed from '||hp_before||' to '||hp_after||'.';
 when 'TALK' then outcome:='You approached '||nname||'. No item, promise or relationship changed.';
 when 'AID' then
  select hp into hp_before from public.character_stats where entity_id=npc and campaign_id=p_campaign for update;
  update public.inventory_items set quantity=quantity-1,updated_at=now() where id=item and owner_entity_id=pc and quantity>0 and campaign_id=p_campaign;
  if not found then raise exception 'main_turn_source_conflict';end if;
  update public.character_stats set hp=least(max_hp,hp+least(20,(select (state->>'heal_hp')::integer from public.inventory_items where id=item and campaign_id=p_campaign))),updated_at=now() where entity_id=npc and campaign_id=p_campaign returning hp into hp_after;
  effect:='aid';outcome:='You used one '||iname||' to treat '||nname||'. Their health changed from '||hp_before||' to '||hp_after||'.';
 when 'DAMAGE' then
  update public.inventory_items set quantity=quantity-1,updated_at=now() where id=item and owner_entity_id=npc and quantity>0 and campaign_id=p_campaign;
  if not found then raise exception 'main_turn_source_conflict';end if;
  effect:='harm';outcome:='You destroyed one '||iname||' belonging to '||nname||'. It is no longer available.';
 when 'PROMISE' then
  insert into private.main_turn_promises values(p_campaign,p_actor,npc,item,1,'OPEN',turn,null)
  on conflict(campaign_id,actor_id,npc_id) do update set item_id=excluded.item_id,status='OPEN',created_turn=turn,resolved_turn=null;
  outcome:='You promised one '||iname||' to '||nname||'. It has not been delivered.';
 when 'DELIVER' then
  update public.inventory_items set quantity=quantity-1,updated_at=now() where id=item and owner_entity_id=pc and quantity>0 and campaign_id=p_campaign;
  if not found then raise exception 'main_turn_source_conflict';end if;
  insert into public.inventory_items(campaign_id,owner_entity_id,name,item_type,quantity,state)
   select campaign_id,npc,name,item_type,1,state from public.inventory_items where id=item returning id into granted;
  update private.main_turn_promises set status='FULFILLED',resolved_turn=turn where campaign_id=p_campaign and actor_id=p_actor and npc_id=npc and status='OPEN';
  if not found then raise exception 'main_turn_source_conflict';end if;
  effect:='promise_kept';outcome:='You delivered one '||iname||' to '||nname||'. Your promise is fulfilled.';
 when 'BREAK' then
  update private.main_turn_promises set status='BROKEN',resolved_turn=turn where campaign_id=p_campaign and actor_id=p_actor and npc_id=npc and status='OPEN';
  if not found then raise exception 'main_turn_source_conflict';end if;
  effect:='promise_broken';outcome:='You told '||nname||' you would not honour your outstanding promise.';
 when 'HELP' then
  if coalesce((select trust from public.npc_relationships where campaign_id=p_campaign and npc_id=npc and target_type='PLAYER' and target_id=p_actor),0)>=3 then
   select id into granted from public.inventory_items where campaign_id=p_campaign and owner_entity_id=npc and quantity>0 and equipped_slot is null order by id limit 1 for update;
   if granted is not null then update public.inventory_items set owner_entity_id=pc,updated_at=now() where id=granted;
    outcome:=nname||' trusted you and gave you '||(select name from public.inventory_items where id=granted)||' (quantity '||(select quantity from public.inventory_items where id=granted)||').';
   else outcome:=nname||' trusts you, but has no unequipped supplies to offer.';end if;
  else outcome:=nname||' declined to give you supplies. Your previous actions have not earned their trust.';end if;
 else raise exception 'main_turn_choice_unavailable';end case;
 select jsonb_build_object('world',(select world_state from public.campaigns where id=p_campaign),'entities',(select jsonb_agg(to_jsonb(e) order by id) from public.campaign_entities e where campaign_id=p_campaign),'quests',(select jsonb_agg(to_jsonb(q) order by id) from public.campaign_quests q where campaign_id=p_campaign),'encounters',(select jsonb_agg(to_jsonb(e) order by id) from public.combat_encounters e where campaign_id=p_campaign),'participants',(select jsonb_agg(to_jsonb(cp) order by encounter_id,entity_id) from public.combat_participants cp join public.combat_encounters ce on ce.id=cp.encounter_id where ce.campaign_id=p_campaign),'items',(select jsonb_agg(to_jsonb(i) order by id) from public.inventory_items i where campaign_id=p_campaign),'stats',(select jsonb_agg(to_jsonb(s) order by entity_id) from public.character_stats s where campaign_id=p_campaign),'promises',(select jsonb_agg(to_jsonb(p) order by actor_id,npc_id) from private.main_turn_promises p where campaign_id=p_campaign)) into after_effect;
 if outcome is null then raise exception 'main_turn_invalid_outcome';end if;
 if effect in ('aid','harm','promise_kept','promise_broken') and not(npc=any(witnesses)) then raise exception 'main_turn_invalid_witness';end if;
 select id into sid from public.game_sessions where campaign_id=p_campaign and status='ACTIVE' order by last_active_at desc,id limit 1 for update;
 if sid is null then insert into public.game_sessions(campaign_id) values(p_campaign) returning id into sid;end if;
 insert into private.main_turn_outcomes(campaign_id,turn_no,session_id,actor_id,request_id,rule_version,action_spec,witness_ids,prior_roster,outcome,effect_kind,action_text,effect_before,effect_after)
 values(p_campaign,turn,sid,p_actor,p_request,'main-turn-v1',spec,witnesses,prior,outcome,effect,p_action,before_effect,after_effect);
 insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content,metadata) values(sid,p_campaign,turn,'PLAYER',spec->>'label',jsonb_build_object('user_id',p_actor,'source','main-turn-v1','action_id',spec->>'id')) returning id into pid;
 insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content,metadata) values(sid,p_campaign,turn,'GM',outcome,jsonb_build_object('source','main-turn-v1')) returning id into gid;
 update private.main_turn_outcomes set player_turn_id=pid,gm_turn_id=gid where campaign_id=p_campaign and turn_no=turn;
 delta:=case effect when 'aid' then 3 when 'promise_kept' then 3 when 'harm' then -4 when 'promise_broken' then -4 else 0 end;
 fear_delta:=case when effect='harm' then 4 else 0 end;
 foreach witness in array witnesses loop
  insert into public.npc_memory(campaign_id,npc_id,memory_type,content,metadata) values(p_campaign,witness,'EVENT',outcome,
   jsonb_build_object('origin','main-turn-v1','session_id',sid,'turn_no',turn,'actor_id',p_actor,'source_request',p_request));
 end loop;
 if delta<>0 then
  insert into public.npc_relationships(campaign_id,npc_id,target_type,target_id,score,trust,fear,respect)
  values(p_campaign,npc,'PLAYER',p_actor,delta,delta,fear_delta,case when delta>0 then 3 else 0 end)
  on conflict(campaign_id,npc_id,target_type,target_id) do update set score=greatest(-100,least(100,public.npc_relationships.score+delta)),
   trust=greatest(-100,least(100,public.npc_relationships.trust+delta)),fear=least(100,public.npc_relationships.fear+fear_delta),
   respect=least(100,public.npc_relationships.respect+case when delta>0 then 3 else 0 end),last_updated=now();
 end if;
 if spec->>'type'='HELP' then
  insert into public.npc_action_log(campaign_id,npc_id,tick_id,proposed_action,validation_status,validation_reason,outcome)
  values(p_campaign,npc,turn,jsonb_build_object('intent',case when granted is null then 'decline' else 'assist' end),'APPROVED',
   'Committed inventory transfer and current relationship checked.',jsonb_build_object('origin','main-turn-v1','item_id',granted,'text',outcome));
 end if;
 select * into clock from public.world_clocks where campaign_id=p_campaign for update;
 if not found then insert into public.world_clocks(campaign_id) values(p_campaign) returning * into clock;end if;
 next_clock:=jsonb_build_object('day',clock.day+((clock.hour*60+clock.minute+duration)/1440),
 'hour',((clock.hour*60+clock.minute+duration)%1440)/60,
 'minute',(clock.minute+duration)%60);
 update public.world_clocks set day=(next_clock->>'day')::integer,hour=(next_clock->>'hour')::integer,minute=(next_clock->>'minute')::integer,tick_version=tick_version+1,updated_at=now() where campaign_id=p_campaign;
 update public.game_sessions set turn_count=greatest(turn_count,turn),last_active_at=now() where id=sid;
 update public.campaigns set world_state=world_state||jsonb_build_object('last_turn',turn,'last_action',spec->>'label','main_turn_authority','main-turn-v1',
 'clock','Day '||(next_clock->>'day')||' '||lpad(next_clock->>'hour',2,'0')||':'||lpad(next_clock->>'minute',2,'0'),
 'choices',(select jsonb_agg(value->>'label' order by ord) from jsonb_array_elements(private.main_turn_catalog(p_campaign,p_actor)) with ordinality x(value,ord))),updated_at=now() where id=p_campaign returning * into c;
 result:=jsonb_build_object('session_id',sid,'turn',turn,'player_action',spec->>'label','gm',outcome,'choices',c.world_state->'choices','world_state',c.world_state,'world_clock',next_clock,
 'actions',private.main_turn_catalog(p_campaign,p_actor),'reasoner','main-turn-v1','diagnostics',jsonb_build_object('audit','ok'),'resolution',progression->'resolution','effect',effect,'witness_count',cardinality(witnesses));
 insert into private.main_turn_receipts values(p_campaign,p_request,p_actor,p_expected,p_action,result);
 return result;
end $$;



create or replace function public.main_turn_read(p_campaign uuid,p_actor uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare member_role text; actions jsonb;
begin
 select role into member_role from public.campaign_members where campaign_id=p_campaign and user_id=p_actor and status='ACTIVE' for share;
 if member_role is null or not exists(select 1 from public.main_turn_campaigns where campaign_id=p_campaign) then raise exception 'main_turn_forbidden';end if;
 actions:=case when member_role in ('OWNER','GM','PLAYER') then private.main_turn_catalog(p_campaign,p_actor) else '[]'::jsonb end;
 return jsonb_build_object('actions',actions,'turn',(select coalesce((world_state->>'last_turn')::integer,0) from public.campaigns where id=p_campaign));
end $$;
revoke all on function public.main_turn_read(uuid,uuid) from public,anon,authenticated;
grant execute on function public.main_turn_read(uuid,uuid) to service_role;

