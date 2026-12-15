-- Healing comes from typed item data, never the name or narration.
create or replace function private.main_turn_catalog(p_campaign uuid,p_actor uuid) returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare pc uuid; v_scene text; n record; item record; promise record; choices jsonb:='[]';
begin
 select id into pc from public.campaign_entities where campaign_id=p_campaign and kind='PC' and state->>'controlled_by'=p_actor::text and upper(coalesce(state->>'status','ACTIVE'))<>'DEAD' and exists(select 1 from public.character_stats s where s.entity_id=campaign_entities.id and s.campaign_id=p_campaign and s.hp>0) order by id limit 1;
 if pc is null then return '[]'; end if;
 select world_state->>'location' into v_scene from public.campaigns where id=p_campaign;
 choices:=jsonb_build_array(jsonb_build_object('id','rest','label','Rest for an hour','type','REST','pc',pc));
 for n in select e.id,e.name from public.campaign_entities e join public.npcs npc on npc.id=e.id
 join private.main_turn_placements p on p.entity_id=e.id and p.campaign_id=e.campaign_id
 where e.campaign_id=p_campaign and p.scene=v_scene and npc.status='ACTIVE' order by e.id limit 8 loop
  choices:=choices||jsonb_build_array(jsonb_build_object('id','talk:'||n.id,'label','Talk to '||n.name,'type','TALK','pc',pc,'npc',n.id),
   jsonb_build_object('id','help:'||n.id,'label','Ask '||n.name||' for help','type','HELP','pc',pc,'npc',n.id));
  select * into promise from private.main_turn_promises where campaign_id=p_campaign and actor_id=p_actor and npc_id=n.id and status='OPEN';
  if found then
   select * into item from public.inventory_items where id=promise.item_id and campaign_id=p_campaign;
   if item.owner_entity_id=pc and item.quantity>0 and item.equipped_slot is null then choices:=choices||jsonb_build_array(jsonb_build_object('id','deliver:'||n.id,'label','Deliver the promised '||item.name||' to '||n.name,'type','DELIVER','pc',pc,'npc',n.id,'item',item.id));end if;
   choices:=choices||jsonb_build_array(jsonb_build_object('id','break:'||n.id,'label','Tell '||n.name||' you will not honour your promise','type','BREAK','pc',pc,'npc',n.id));
  else
   select * into item from public.inventory_items where campaign_id=p_campaign and owner_entity_id=pc and quantity>0 and equipped_slot is null order by id limit 1;
   if found then choices:=choices||jsonb_build_array(jsonb_build_object('id','promise:'||n.id||':'||item.id,'label','Promise one '||item.name||' to '||n.name,'type','PROMISE','pc',pc,'npc',n.id,'item',item.id));end if;
  end if;
  for item in select i.* from public.inventory_items i join public.character_stats s on s.entity_id=n.id and s.campaign_id=i.campaign_id
    where i.campaign_id=p_campaign and i.owner_entity_id=pc and i.quantity>0 and i.equipped_slot is null
    and i.item_type='CONSUMABLE' and i.state->>'heal_hp' ~ '^[1-9][0-9]?$' and s.hp<s.max_hp and s.hp>0 order by i.id limit 1 loop
    choices:=choices||jsonb_build_array(jsonb_build_object('id','aid:'||n.id||':'||item.id,'label','Treat '||n.name||' with one '||item.name,'type','AID','pc',pc,'npc',n.id,'item',item.id));
  end loop;
  select * into item from public.inventory_items where campaign_id=p_campaign and owner_entity_id=n.id and quantity>0 and equipped_slot is null order by id limit 1;
  if found then choices:=choices||jsonb_build_array(jsonb_build_object('id','damage:'||n.id||':'||item.id,'label','Destroy one '||item.name||' belonging to '||n.name,'type','DAMAGE','pc',pc,'npc',n.id,'item',item.id));end if;
 end loop;
 return choices;
end $$;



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
 'actions',private.main_turn_catalog(p_campaign,p_actor),'reasoner','main-turn-v1','diagnostics',jsonb_build_object('audit','ok'),'effect',effect,'witness_count',cardinality(witnesses));
 insert into private.main_turn_receipts values(p_campaign,p_request,p_actor,p_expected,p_action,result);
 return result;
end $$;

