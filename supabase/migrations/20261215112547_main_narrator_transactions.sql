-- Opt-in main-campaign authority. Historical rows are retained; no campaign is
-- enrolled and no historical witness is inferred by this migration.
create table public.main_turn_campaigns (
 campaign_id uuid primary key references public.campaigns(id) on delete cascade,
 rules_version text not null default 'main-turn-v1' check(rules_version='main-turn-v1'),
 enrolled_by uuid not null references auth.users(id),enrolled_at timestamptz not null default now()
);
create table private.main_turn_placements (
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 entity_id uuid primary key references public.campaign_entities(id) on delete cascade,
 scene text not null check(length(scene) between 1 and 160)
);
create table private.main_turn_promises (
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 actor_id uuid not null references auth.users(id),npc_id uuid not null references public.npcs(id),
 item_id uuid not null references public.inventory_items(id),quantity integer not null default 1,
 status text not null check(status in ('OPEN','FULFILLED','BROKEN')),created_turn integer not null,resolved_turn integer,
 primary key(campaign_id,actor_id,npc_id)
);
create table private.main_turn_receipts (
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 request_id text not null check(length(request_id) between 1 and 120),actor_id uuid not null references auth.users(id),
 expected_turn integer not null,action text not null,result jsonb not null,
 primary key(campaign_id,request_id)
);
create table private.main_turn_outcomes (
 campaign_id uuid not null references public.campaigns(id) on delete cascade,
 turn_no integer not null,session_id uuid not null references public.game_sessions(id),actor_id uuid not null references auth.users(id),
 request_id text not null,rule_version text not null check(rule_version='main-turn-v1'),
 action_spec jsonb not null,witness_ids uuid[] not null,prior_roster jsonb not null,
 outcome text not null,effect_kind text not null,player_turn_id bigint references public.game_turns(id),gm_turn_id bigint references public.game_turns(id),
 primary key(campaign_id,turn_no),foreign key(campaign_id,request_id) references private.main_turn_receipts(campaign_id,request_id) deferrable initially deferred
);
create table private.main_turn_migrations (
 campaign_id uuid primary key references public.campaigns(id) on delete cascade,
 actor_id uuid not null,source_fingerprint text not null,historical_counts jsonb not null,
 initial_world_state jsonb not null,created_at timestamptz not null default now()
);
alter table public.main_turn_campaigns enable row level security;alter table public.main_turn_campaigns force row level security;
alter table private.main_turn_placements enable row level security;alter table private.main_turn_placements force row level security;
alter table private.main_turn_promises enable row level security;alter table private.main_turn_promises force row level security;
alter table private.main_turn_receipts enable row level security;alter table private.main_turn_receipts force row level security;
alter table private.main_turn_outcomes enable row level security;alter table private.main_turn_outcomes force row level security;
alter table private.main_turn_migrations enable row level security;alter table private.main_turn_migrations force row level security;
revoke all on public.main_turn_campaigns,private.main_turn_placements,private.main_turn_promises,private.main_turn_receipts,private.main_turn_outcomes,private.main_turn_migrations from public,anon,authenticated;
grant select on public.main_turn_campaigns to authenticated;
grant all on public.main_turn_campaigns,private.main_turn_placements,private.main_turn_promises,private.main_turn_receipts,private.main_turn_outcomes,private.main_turn_migrations to service_role;
create policy main_turn_member_read on public.main_turn_campaigns for select to authenticated using(private.is_campaign_member(campaign_id));

create function private.main_turn_fingerprint(p_campaign uuid) returns text language sql stable security invoker set search_path='' as $$
 select md5(jsonb_build_object('world',(select world_state from public.campaigns where id=p_campaign),
 'entities',(select jsonb_agg(to_jsonb(t) order by id) from public.campaign_entities t where campaign_id=p_campaign),
 'stats',(select jsonb_agg(to_jsonb(t) order by entity_id) from public.character_stats t where campaign_id=p_campaign),
 'inventory',(select jsonb_agg(to_jsonb(t) order by id) from public.inventory_items t where campaign_id=p_campaign),
 'turns',(select jsonb_agg(to_jsonb(t) order by id) from public.game_turns t where campaign_id=p_campaign),
 'memories',(select jsonb_agg(to_jsonb(t)-'embedding' order by id) from public.npc_memory t where campaign_id=p_campaign),
 'relationships',(select jsonb_agg(to_jsonb(t) order by id) from public.npc_relationships t where campaign_id=p_campaign))::text);
$$;
create function public.main_turn_migration_plan(p_campaign uuid,p_actor uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.campaign_members where campaign_id=p_campaign and user_id=p_actor and status='ACTIVE' and role in ('OWNER','GM')) then raise exception 'main_turn_forbidden'; end if;
 return jsonb_build_object('fingerprint',private.main_turn_fingerprint(p_campaign),'counts',jsonb_build_object(
 'turns',(select count(*) from public.game_turns where campaign_id=p_campaign),'npc_memories',(select count(*) from public.npc_memory where campaign_id=p_campaign),
 'relationships',(select count(*) from public.npc_relationships where campaign_id=p_campaign),'items',(select count(*) from public.inventory_items where campaign_id=p_campaign)),
 'unknown_npc_locations',(select count(*) from public.campaign_entities where campaign_id=p_campaign and kind='NPC' and nullif(state->>'location','') is null),
 'active_combats',(select count(*) from public.combat_encounters where campaign_id=p_campaign and status='ACTIVE'));
end $$;

create function private.main_turn_catalog(p_campaign uuid,p_actor uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare pc uuid; scene text; n record; item record; promise record; choices jsonb:='[]';
begin
 select id into pc from public.campaign_entities where campaign_id=p_campaign and kind='PC' and state->>'controlled_by'=p_actor::text and coalesce(state->>'status','ACTIVE')<>'DEAD' order by id limit 1;
 if pc is null then return '[]'; end if;
 select world_state->>'location' into scene from public.campaigns where id=p_campaign;
 choices:=jsonb_build_array(jsonb_build_object('id','rest','label','Rest for an hour','type','REST','pc',pc));
 for n in select e.id,e.name from public.campaign_entities e join public.npcs npc on npc.id=e.id
 join private.main_turn_placements p on p.entity_id=e.id and p.campaign_id=e.campaign_id
 where e.campaign_id=p_campaign and p.scene=scene and npc.status='ACTIVE' order by e.id limit 8 loop
  choices:=choices||jsonb_build_array(jsonb_build_object('id','talk:'||n.id,'label','Talk to '||n.name,'type','TALK','pc',pc,'npc',n.id),
   jsonb_build_object('id','help:'||n.id,'label','Ask '||n.name||' for help','type','HELP','pc',pc,'npc',n.id));
  select * into promise from private.main_turn_promises where campaign_id=p_campaign and actor_id=p_actor and npc_id=n.id and status='OPEN';
  if found then
   select * into item from public.inventory_items where id=promise.item_id and campaign_id=p_campaign;
   if item.owner_entity_id=pc and item.quantity>0 then choices:=choices||jsonb_build_array(jsonb_build_object('id','deliver:'||n.id,'label','Deliver the promised '||item.name||' to '||n.name,'type','DELIVER','pc',pc,'npc',n.id,'item',item.id));end if;
   choices:=choices||jsonb_build_array(jsonb_build_object('id','break:'||n.id,'label','Tell '||n.name||' you will not honour your promise','type','BREAK','pc',pc,'npc',n.id));
  else
   select * into item from public.inventory_items where campaign_id=p_campaign and owner_entity_id=pc and quantity>0 and equipped_slot is null order by id limit 1;
   if found then choices:=choices||jsonb_build_array(jsonb_build_object('id','promise:'||n.id||':'||item.id,'label','Promise one '||item.name||' to '||n.name,'type','PROMISE','pc',pc,'npc',n.id,'item',item.id));end if;
  end if;
  for item in select i.* from public.inventory_items i join public.character_stats s on s.entity_id=n.id and s.campaign_id=i.campaign_id
    where i.campaign_id=p_campaign and i.owner_entity_id=pc and i.quantity>0 and i.equipped_slot is null
    and i.item_type='CONSUMABLE' and s.hp<s.max_hp and s.hp>0 order by i.id limit 1 loop
    choices:=choices||jsonb_build_array(jsonb_build_object('id','aid:'||n.id||':'||item.id,'label','Treat '||n.name||' with one '||item.name,'type','AID','pc',pc,'npc',n.id,'item',item.id));
  end loop;
  select * into item from public.inventory_items where campaign_id=p_campaign and owner_entity_id=n.id and quantity>0 and equipped_slot is null order by id limit 1;
  if found then choices:=choices||jsonb_build_array(jsonb_build_object('id','damage:'||n.id||':'||item.id,'label','Destroy one '||item.name||' belonging to '||n.name,'type','DAMAGE','pc',pc,'npc',n.id,'item',item.id));end if;
 end loop;
 return choices;
end $$;

create function public.main_turn_enroll(p_campaign uuid,p_actor uuid,p_expected_fingerprint text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare plan jsonb; c public.campaigns%rowtype;
begin
 select * into c from public.campaigns where id=p_campaign for update;
 perform 1 from public.campaign_members where campaign_id=p_campaign and user_id=p_actor and status='ACTIVE' and role in ('OWNER','GM') for share;
 if not found then raise exception 'main_turn_forbidden'; end if;
 if exists(select 1 from public.main_turn_campaigns where campaign_id=p_campaign) then return jsonb_build_object('enrolled',true,'replayed',true);end if;
 plan:=public.main_turn_migration_plan(p_campaign,p_actor);
 if plan->>'fingerprint' is distinct from p_expected_fingerprint then raise exception 'main_turn_source_conflict'; end if;
 if (plan->>'active_combats')::integer>0 or exists(select 1 from public.narrative_sessions where campaign_id=p_campaign)
 or exists(select 1 from public.tabletop_sessions where campaign_id=p_campaign) then raise exception 'main_turn_migration_ineligible';end if;
 insert into private.main_turn_migrations values(p_campaign,p_actor,p_expected_fingerprint,plan->'counts',c.world_state,now());
 insert into public.main_turn_campaigns(campaign_id,enrolled_by) values(p_campaign,p_actor);
 insert into private.main_turn_placements(campaign_id,entity_id,scene)
 select campaign_id,id,left(state->>'location',160) from public.campaign_entities where campaign_id=p_campaign and kind='NPC' and nullif(state->>'location','') is not null;
 -- Only current options change; transcript, inventory, relationships and memories remain byte-identical.
 update public.campaigns set world_state=world_state||jsonb_build_object('main_turn_authority','main-turn-v1','choices',
   (select jsonb_agg(value->>'label' order by ord) from jsonb_array_elements(private.main_turn_catalog(p_campaign,p_actor)) with ordinality x(value,ord))) where id=p_campaign;
 return plan||jsonb_build_object('enrolled',true);
end $$;

create function public.main_turn_commit(p_campaign uuid,p_actor uuid,p_request text,p_expected integer,p_action text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.campaigns%rowtype; r private.main_turn_receipts%rowtype; spec jsonb; npc uuid; pc uuid; item uuid;
 nname text; iname text; effect text:='neutral'; outcome text; sid uuid; turn integer; prior jsonb; witnesses uuid[];
 delta integer:=0; fear_delta integer:=0; witness uuid; result jsonb; next_clock jsonb; clock public.world_clocks%rowtype;
 granted uuid; pid bigint; gid bigint; hp_before integer; hp_after integer;
begin
 select * into c from public.campaigns where id=p_campaign for update;
 perform 1 from public.campaign_members where campaign_id=p_campaign and user_id=p_actor and status='ACTIVE' and role in ('OWNER','GM','PLAYER') for share;
 if not found or not exists(select 1 from public.main_turn_campaigns where campaign_id=p_campaign) then raise exception 'main_turn_forbidden';end if;
 select * into r from private.main_turn_receipts where campaign_id=p_campaign and request_id=p_request;
 if found then if r.actor_id<>p_actor or r.expected_turn<>p_expected or r.action<>p_action then raise exception 'main_turn_replay_conflict';end if;return r.result;end if;
 if coalesce((c.world_state->>'last_turn')::integer,0)<>p_expected then raise exception 'main_turn_stale';end if;
 select value into spec from jsonb_array_elements(private.main_turn_catalog(p_campaign,p_actor)) where value->>'label'=p_action or value->>'id'=p_action;
 if spec is null then raise exception 'main_turn_choice_unavailable';end if;
 pc:=(spec->>'pc')::uuid;npc:=(spec->>'npc')::uuid;item:=(spec->>'item')::uuid;turn:=p_expected+1;
 select name into nname from public.campaign_entities where id=npc and campaign_id=p_campaign;
 select name into iname from public.inventory_items where id=item and campaign_id=p_campaign;
 select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'status',n.status,'scene',p.scene) order by n.id),'[]') into prior
 from public.npcs n left join private.main_turn_placements p on p.entity_id=n.id where n.campaign_id=p_campaign;
 select coalesce(array_agg((value->>'id')::uuid order by value->>'id'),'{}') into witnesses from jsonb_array_elements(prior)
 where value->>'status'='ACTIVE' and value->>'scene'=c.world_state->>'location';
 case spec->>'type'
 when 'REST' then
  select hp into hp_before from public.character_stats where entity_id=pc and campaign_id=p_campaign for update;
  update public.character_stats set hp=least(max_hp,hp+1),updated_at=now() where entity_id=pc and campaign_id=p_campaign returning hp into hp_after;
  outcome:='You rested for an hour. Health changed from '||hp_before||' to '||hp_after||'.';
 when 'TALK' then outcome:=nname||' spoke with you here. No item, promise or relationship changed.';
 when 'AID' then
  select hp into hp_before from public.character_stats where entity_id=npc and campaign_id=p_campaign for update;
  update public.inventory_items set quantity=quantity-1,updated_at=now() where id=item and owner_entity_id=pc and quantity>0 and campaign_id=p_campaign;
  if not found then raise exception 'main_turn_source_conflict';end if;
  update public.character_stats set hp=least(max_hp,hp+2),updated_at=now() where entity_id=npc and campaign_id=p_campaign returning hp into hp_after;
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
    outcome:=nname||' trusted you and gave you '||(select name from public.inventory_items where id=granted)||'.';
   else outcome:=nname||' trusts you, but has no unequipped supplies to offer.';end if;
  else outcome:=nname||' declined to give you supplies. Your previous actions have not earned their trust.';end if;
 else raise exception 'main_turn_choice_unavailable';end case;
 if outcome is null then raise exception 'main_turn_invalid_outcome';end if;
 if effect<>'neutral' and not(npc=any(witnesses)) then raise exception 'main_turn_invalid_witness';end if;
 select id into sid from public.game_sessions where campaign_id=p_campaign and status='ACTIVE' order by last_active_at desc,id limit 1 for update;
 if sid is null then insert into public.game_sessions(campaign_id) values(p_campaign) returning id into sid;end if;
 insert into private.main_turn_outcomes(campaign_id,turn_no,session_id,actor_id,request_id,rule_version,action_spec,witness_ids,prior_roster,outcome,effect_kind)
 values(p_campaign,turn,sid,p_actor,p_request,'main-turn-v1',spec,witnesses,prior,outcome,effect);
 insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content,metadata) values(sid,p_campaign,turn,'PLAYER',p_action,jsonb_build_object('user_id',p_actor,'source','main-turn-v1')) returning id into pid;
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
 next_clock:=jsonb_build_object('day',clock.day+((clock.hour*60+clock.minute+case when spec->>'type'='REST' then 60 else 10 end)/1440),
 'hour',((clock.hour*60+clock.minute+case when spec->>'type'='REST' then 60 else 10 end)%1440)/60,
 'minute',(clock.minute+case when spec->>'type'='REST' then 60 else 10 end)%60);
 update public.world_clocks set day=(next_clock->>'day')::integer,hour=(next_clock->>'hour')::integer,minute=(next_clock->>'minute')::integer,tick_version=tick_version+1,updated_at=now() where campaign_id=p_campaign;
 update public.game_sessions set turn_count=greatest(turn_count,turn),last_active_at=now() where id=sid;
 update public.campaigns set world_state=world_state||jsonb_build_object('last_turn',turn,'last_action',p_action,'main_turn_authority','main-turn-v1',
 'clock','Day '||(next_clock->>'day')||' '||lpad(next_clock->>'hour',2,'0')||':'||lpad(next_clock->>'minute',2,'0'),
 'choices',(select jsonb_agg(value->>'label' order by ord) from jsonb_array_elements(private.main_turn_catalog(p_campaign,p_actor)) with ordinality x(value,ord))),updated_at=now() where id=p_campaign returning * into c;
 result:=jsonb_build_object('session_id',sid,'turn',turn,'gm',outcome,'choices',c.world_state->'choices','world_state',c.world_state,'world_clock',next_clock,
 'reasoner','main-turn-v1','diagnostics',jsonb_build_object('audit','ok'),'effect',effect,'witness_count',cardinality(witnesses));
 insert into private.main_turn_receipts values(p_campaign,p_request,p_actor,p_expected,p_action,result);
 return result;
end $$;
revoke all on function private.main_turn_fingerprint(uuid),private.main_turn_catalog(uuid,uuid),public.main_turn_migration_plan(uuid,uuid),public.main_turn_enroll(uuid,uuid,text),public.main_turn_commit(uuid,uuid,text,integer,text) from public,anon,authenticated;
grant execute on function private.main_turn_fingerprint(uuid),private.main_turn_catalog(uuid,uuid),public.main_turn_migration_plan(uuid,uuid),public.main_turn_enroll(uuid,uuid,text),public.main_turn_commit(uuid,uuid,text,integer,text) to service_role;

create or replace function public.record_living_character_turn()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $function$
declare
  player_turn record;
  n record;
  intent text;
  relationship_delta integer;
  target_user uuid;
begin
  if exists(select 1 from public.main_turn_campaigns where campaign_id=new.campaign_id) then
    if not exists(select 1 from private.main_turn_outcomes o where o.campaign_id=new.campaign_id and o.session_id=new.session_id and o.turn_no=new.turn_no
      and ((new.speaker='GM' and new.content=o.outcome) or (new.speaker='PLAYER' and new.metadata->>'user_id'=o.actor_id::text)))
    then raise exception 'uncommitted_main_turn';end if;
    return new;
  end if;
  -- Registered narrative sessions use only the private committed source. This
  -- replaces broad/keyword projection for those sessions, without global cutover.
  if exists(select 1 from public.narrative_sessions where campaign_id=new.campaign_id) then
    if not exists(select 1 from private.narrative_outcomes o join public.narrative_sessions s on s.id=o.session_id
      where o.session_id=new.session_id and s.campaign_id=new.campaign_id and o.revision=new.turn_no
      and ((new.speaker='GM' and new.content=o.source->>'text')
       or (new.speaker='PLAYER' and new.content=o.source->>'actionId' and new.metadata->>'user_id'=o.actor_id::text)))
    then raise exception 'uncommitted_narrative_turn'; end if;
    return new;
  end if;
  if new.speaker <> 'GM' or new.turn_no <= 0 then return new; end if;
  select * into player_turn from public.game_turns
    where campaign_id=new.campaign_id and turn_no=new.turn_no and speaker='PLAYER'
    order by created_at desc limit 1;
  if not found then return new; end if;
  target_user := nullif(player_turn.metadata->>'user_id','')::uuid;
  relationship_delta := case
    when player_turn.content ~* '(help|protect|save|heal|warn|free|rescue|comfort|support)' then 3
    when player_turn.content ~* '(attack|betray|threaten|steal|kill|destroy|deceive|abandon)' then -4
    else 0 end;

  for n in select p.*,a.state as agenda_state,a.disposition from public.npcs p
    left join public.npc_agendas a on a.entity_id=p.id
    where p.campaign_id=new.campaign_id and p.status='ACTIVE'
  loop
    intent := coalesce(n.agenda_state->>'last_intent','observe');
    insert into public.npc_memory(campaign_id,npc_id,memory_type,content,metadata,importance,decay_weight,occurred_at)
    values(new.campaign_id,n.id,'EVENT',
      'Player action: '||left(player_turn.content,500)||' Outcome: '||left(new.content,700),
      jsonb_build_object('turn_no',new.turn_no,'player_action',player_turn.content,'gm_outcome',new.content),
      case when relationship_delta<>0 then 0.8 else 0.5 end,
      case when relationship_delta<>0 then 1 else 0.75 end,new.created_at);

    insert into public.npc_action_log(campaign_id,npc_id,tick_id,proposed_action,validation_status,validation_reason,outcome)
    values(new.campaign_id,n.id,new.turn_no,
      jsonb_build_object('intent',intent,'objective',coalesce(n.current_objective,n.base_objective),'target_type','WORLD'),
      'APPROVED','Intent was bounded by the server-authoritative world state.',
      jsonb_build_object('observed_player_action',player_turn.content,'world_outcome',new.content))
    on conflict(campaign_id,npc_id,tick_id) do nothing;

    if target_user is not null then
      insert into public.npc_relationships(campaign_id,npc_id,target_type,target_id,score,trust,fear,respect,last_updated)
      values(new.campaign_id,n.id,'PLAYER',target_user,relationship_delta,
        greatest(-100,least(100,relationship_delta)),case when relationship_delta<0 then abs(relationship_delta) else 0 end,
        case when relationship_delta>0 then relationship_delta else 0 end,now())
      on conflict(campaign_id,npc_id,target_type,target_id) do update set
        score=greatest(-100,least(100,public.npc_relationships.score+relationship_delta)),
        trust=greatest(-100,least(100,public.npc_relationships.trust+relationship_delta)),
        fear=greatest(0,least(100,public.npc_relationships.fear+case when relationship_delta<0 then abs(relationship_delta) else -1 end)),
        respect=greatest(-100,least(100,public.npc_relationships.respect+case when relationship_delta>0 then relationship_delta else 0 end)),
        last_updated=now();
    end if;
  end loop;
  return new;
end $function$;
revoke execute on function public.record_living_character_turn() from public,anon,authenticated;
