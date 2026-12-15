-- Stable command IDs remain in the source; player-facing transcript uses the saved label.
create or replace function public.main_turn_commit(p_campaign uuid,p_actor uuid,p_request text,p_expected integer,p_action text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.campaigns%rowtype; r private.main_turn_receipts%rowtype; spec jsonb; npc uuid; pc uuid; item uuid;
 nname text; iname text; effect text:='neutral'; outcome text; sid uuid; turn integer; prior jsonb; witnesses uuid[];
 delta integer:=0; fear_delta integer:=0; witness uuid; result jsonb; next_clock jsonb; clock public.world_clocks%rowtype;
 before_effect jsonb; after_effect jsonb; granted uuid; pid bigint; gid bigint; hp_before integer; hp_after integer;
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
 select jsonb_build_object('items',(select jsonb_agg(to_jsonb(i) order by id) from public.inventory_items i where campaign_id=p_campaign),'stats',(select jsonb_agg(to_jsonb(s) order by entity_id) from public.character_stats s where campaign_id=p_campaign),'promises',(select jsonb_agg(to_jsonb(p) order by actor_id,npc_id) from private.main_turn_promises p where campaign_id=p_campaign)) into before_effect;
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
 select jsonb_build_object('items',(select jsonb_agg(to_jsonb(i) order by id) from public.inventory_items i where campaign_id=p_campaign),'stats',(select jsonb_agg(to_jsonb(s) order by entity_id) from public.character_stats s where campaign_id=p_campaign),'promises',(select jsonb_agg(to_jsonb(p) order by actor_id,npc_id) from private.main_turn_promises p where campaign_id=p_campaign)) into after_effect;
 if outcome is null then raise exception 'main_turn_invalid_outcome';end if;
 if effect<>'neutral' and not(npc=any(witnesses)) then raise exception 'main_turn_invalid_witness';end if;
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
 next_clock:=jsonb_build_object('day',clock.day+((clock.hour*60+clock.minute+case when spec->>'type'='REST' then 60 else 10 end)/1440),
 'hour',((clock.hour*60+clock.minute+case when spec->>'type'='REST' then 60 else 10 end)%1440)/60,
 'minute',(clock.minute+case when spec->>'type'='REST' then 60 else 10 end)%60);
 update public.world_clocks set day=(next_clock->>'day')::integer,hour=(next_clock->>'hour')::integer,minute=(next_clock->>'minute')::integer,tick_version=tick_version+1,updated_at=now() where campaign_id=p_campaign;
 update public.game_sessions set turn_count=greatest(turn_count,turn),last_active_at=now() where id=sid;
 update public.campaigns set world_state=world_state||jsonb_build_object('last_turn',turn,'last_action',spec->>'label','main_turn_authority','main-turn-v1',
 'clock','Day '||(next_clock->>'day')||' '||lpad(next_clock->>'hour',2,'0')||':'||lpad(next_clock->>'minute',2,'0'),
 'choices',(select jsonb_agg(value->>'label' order by ord) from jsonb_array_elements(private.main_turn_catalog(p_campaign,p_actor)) with ordinality x(value,ord))),updated_at=now() where id=p_campaign returning * into c;
 result:=jsonb_build_object('session_id',sid,'turn',turn,'player_action',spec->>'label','gm',outcome,'choices',c.world_state->'choices','world_state',c.world_state,'world_clock',next_clock,
 'actions',private.main_turn_catalog(p_campaign,p_actor),'reasoner','main-turn-v1','diagnostics',jsonb_build_object('audit','ok'),'effect',effect,'witness_count',cardinality(witnesses));
 insert into private.main_turn_receipts values(p_campaign,p_request,p_actor,p_expected,p_action,result);
 return result;
end $$;


-- Keep exact main action binding without changing the authored adventure guard.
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
      and ((new.speaker='GM' and new.content=o.outcome) or (new.speaker='PLAYER' and new.metadata->>'user_id'=o.actor_id::text and new.content=o.action_spec->>'label' and new.metadata->>'action_id'=o.action_spec->>'id')))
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
