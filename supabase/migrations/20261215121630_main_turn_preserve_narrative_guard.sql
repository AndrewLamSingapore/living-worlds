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
      and ((new.speaker='GM' and new.content=o.outcome) or (new.speaker='PLAYER' and new.metadata->>'user_id'=o.actor_id::text and new.content=o.action_text)))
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
