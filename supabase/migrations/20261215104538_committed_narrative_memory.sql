-- Scoped committed narrative authority. Existing unregistered campaigns retain
-- their original trigger behavior. No existing campaign is enrolled by migration.
create table public.narrative_sessions (
 id uuid primary key references public.game_sessions(id) on delete cascade,
 campaign_id uuid not null unique references public.campaigns(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 revision integer not null default 0 check(revision between 0 and 128),
 status text not null check(status in ('active','won','lost')),
 rules_version text not null check(rules_version='ashen-narrative-v1'),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table private.narrative_state (
 session_id uuid primary key references public.narrative_sessions(id) on delete cascade,
 state jsonb not null check(jsonb_typeof(state)='object' and octet_length(state::text)<=65536)
);
create table private.narrative_receipts (
 session_id uuid not null references public.narrative_sessions(id) on delete cascade,
 request_id uuid not null,actor_id uuid not null references auth.users(id) on delete cascade,
 operation text not null check(operation in ('START','ACTION')),
 expected_revision integer not null,choice_id text, response jsonb not null,
 primary key(session_id,request_id)
);
create table private.narrative_outcomes (
 session_id uuid not null references public.narrative_sessions(id) on delete cascade,
 revision integer not null check(revision>0),
 actor_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,source jsonb not null,
 player_turn_id bigint references public.game_turns(id) on delete cascade,
 gm_turn_id bigint references public.game_turns(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(session_id,revision),unique(session_id,request_id),
 foreign key(session_id,request_id) references private.narrative_receipts(session_id,request_id)
   deferrable initially deferred
);
alter table public.narrative_sessions enable row level security;
alter table public.narrative_sessions force row level security;
alter table private.narrative_state enable row level security;
alter table private.narrative_state force row level security;
alter table private.narrative_receipts enable row level security;
alter table private.narrative_receipts force row level security;
alter table private.narrative_outcomes enable row level security;
alter table private.narrative_outcomes force row level security;
revoke all on public.narrative_sessions,private.narrative_state,private.narrative_receipts,private.narrative_outcomes from public,anon,authenticated;
grant select on public.narrative_sessions to authenticated;
grant all on public.narrative_sessions,private.narrative_state,private.narrative_receipts,private.narrative_outcomes to service_role;
grant select,insert,update on public.game_sessions,public.game_turns,public.campaigns,public.campaign_entities,
 public.npcs,public.npc_memory,public.npc_relationships,public.npc_action_log to service_role;
grant select,update on public.campaign_members to service_role;
grant usage,select on all sequences in schema public to service_role;
create policy narrative_session_member_read on public.narrative_sessions for select to authenticated
 using(private.is_campaign_member(campaign_id));
-- A campaign owner may play the rules, but cannot edit authoritative witnesses.
create policy narrative_entities_insert_guard on public.campaign_entities as restrictive for insert to authenticated
 with check(not exists(select 1 from public.narrative_sessions s where s.campaign_id=campaign_entities.campaign_id));
create policy narrative_entities_update_guard on public.campaign_entities as restrictive for update to authenticated
 using(not exists(select 1 from public.narrative_sessions s where s.campaign_id=campaign_entities.campaign_id))
 with check(not exists(select 1 from public.narrative_sessions s where s.campaign_id=campaign_entities.campaign_id));
create policy narrative_entities_delete_guard on public.campaign_entities as restrictive for delete to authenticated
 using(not exists(select 1 from public.narrative_sessions s where s.campaign_id=campaign_entities.campaign_id));

create function public.narrative_read(p_campaign_id uuid,p_actor_id uuid,p_request_id uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.narrative_sessions%rowtype; r private.narrative_receipts%rowtype; st jsonb;
begin
 select * into s from public.narrative_sessions where campaign_id=p_campaign_id;
 if s.id is null or s.owner_id<>p_actor_id or not exists(select 1 from public.campaign_members m
   where m.campaign_id=p_campaign_id and m.user_id=p_actor_id and m.status='ACTIVE' and m.role in ('OWNER','GM'))
 then raise exception 'narrative_forbidden'; end if;
 select state into st from private.narrative_state where session_id=s.id;
 if p_request_id is not null then
   select * into r from private.narrative_receipts where session_id=s.id and request_id=p_request_id;
   if found then return jsonb_build_object('receipt',to_jsonb(r)); end if;
 end if;
 return jsonb_build_object('session_id',s.id,'revision',s.revision,'state',st);
end $$;

create function public.narrative_start(p_campaign_id uuid,p_actor_id uuid,p_request_id uuid,p_initial_state jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.narrative_sessions%rowtype; member_role text; c jsonb; sid uuid; result jsonb; r private.narrative_receipts%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_campaign_id::text||':narrative',0));
 select role into member_role from public.campaign_members where campaign_id=p_campaign_id and user_id=p_actor_id and status='ACTIVE' for share;
 if member_role is null or member_role not in ('OWNER','GM') then raise exception 'narrative_forbidden'; end if;
 select * into s from public.narrative_sessions where campaign_id=p_campaign_id;
 if found then
   if s.owner_id<>p_actor_id then raise exception 'narrative_forbidden'; end if;
   select * into r from private.narrative_receipts where session_id=s.id and request_id=p_request_id;
   if found then
     if r.actor_id<>p_actor_id or r.operation<>'START' then raise exception 'narrative_replay_conflict'; end if;
     return r.response;
   end if;
   return public.narrative_read(p_campaign_id,p_actor_id,null);
 end if;
 -- Enrollment cannot repurpose an existing narrative or tabletop campaign.
 if not exists(select 1 from public.campaigns where id=p_campaign_id and owner_id=p_actor_id
   and world_state->>'narrative_mode'='ashen-gate-memory-v1')
   or exists(select 1 from public.game_turns where campaign_id=p_campaign_id and turn_no>0)
   or exists(select 1 from public.tabletop_sessions where campaign_id=p_campaign_id)
 then raise exception 'narrative_fresh_campaign_required'; end if;
 if p_initial_state->>'rulesVersion'<>'ashen-narrative-v1' or p_initial_state->>'campaignId'<>p_campaign_id::text
   or p_initial_state->>'ownerId'<>p_actor_id::text or p_initial_state->>'revision'<>'0'
   or jsonb_array_length(p_initial_state->'characters')<>3 then raise exception 'narrative_invalid_state'; end if;
 insert into public.game_sessions(campaign_id,status,turn_count) values(p_campaign_id,'ACTIVE',0) returning id into sid;
 insert into public.narrative_sessions(id,campaign_id,owner_id,status,rules_version)
 values(sid,p_campaign_id,p_actor_id,'active','ashen-narrative-v1');
 insert into private.narrative_state values(sid,p_initial_state);
 for c in select value from jsonb_array_elements(p_initial_state->'characters') loop
   insert into public.campaign_entities(id,campaign_id,kind,name,state)
   values((c->>'id')::uuid,p_campaign_id,'NPC',c->>'name',jsonb_build_object('objective',case c->>'key'
     when 'guard' then 'Hold the Gatehouse and protect its supply route.'
     when 'merchant' then 'Keep the Gatehouse supplied.' else 'Protect the archive ward key.' end));
 end loop;
 result:=jsonb_build_object('session_id',sid,'revision',0,'state',p_initial_state);
 insert into private.narrative_receipts values(sid,p_request_id,p_actor_id,'START',0,null,result);
 return result;
end $$;

create function public.narrative_commit(p_campaign_id uuid,p_actor_id uuid,p_request_id uuid,
 p_expected_revision integer,p_choice_id text,p_next_state jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 s public.narrative_sessions%rowtype; member_role text; old_state jsonb; src jsonb;
 r private.narrative_receipts%rowtype; c jsonb; before_c jsonb; effect jsonb; action jsonb;
 witness_ids uuid[]; expected_witnesses uuid[]; target uuid; delta integer; fear_delta integer; respect_delta integer;
 player_id bigint; gm_id bigint; result jsonb; memory text;
begin
 select * into s from public.narrative_sessions where campaign_id=p_campaign_id for update;
 select role into member_role from public.campaign_members where campaign_id=p_campaign_id and user_id=p_actor_id and status='ACTIVE' for share;
 if s.id is null or s.owner_id<>p_actor_id or member_role is null or member_role not in ('OWNER','GM') then raise exception 'narrative_forbidden'; end if;
 select * into r from private.narrative_receipts where session_id=s.id and request_id=p_request_id;
 if found then
   if r.actor_id<>p_actor_id or r.operation<>'ACTION' or r.expected_revision<>p_expected_revision or r.choice_id<>p_choice_id
   then raise exception 'narrative_replay_conflict'; end if;
   return r.response;
 end if;
 if s.revision<>p_expected_revision then raise exception 'narrative_stale_revision'; end if;
 select state into strict old_state from private.narrative_state where session_id=s.id for update;
 src:=p_next_state->'lastOutcome';
 if p_next_state->>'rulesVersion'<>s.rules_version or p_next_state->>'campaignId'<>p_campaign_id::text
   or p_next_state->>'ownerId'<>p_actor_id::text or p_next_state->>'revision'<>(s.revision+1)::text
   or octet_length(p_next_state::text)>65536 or s.revision>=128
   or src->>'revision'<>(s.revision+1)::text or src->>'actionId'<>p_choice_id or src->>'ruleRevision'<>s.rules_version
   or src->>'text' is null or length(src->>'text')>600
   or p_next_state->>'status' not in ('active','won','lost')
 then raise exception 'narrative_invalid_state'; end if;
 -- Historical roster must exactly match the previous private authority, not current client-edited entities.
 if src->'roster' is distinct from (select jsonb_agg(jsonb_build_object('id',value->'id','region',value->'region','status',value->'status') order by ord)
     from jsonb_array_elements(old_state->'characters') with ordinality a(value,ord))
 then raise exception 'narrative_invalid_witnesses'; end if;
 select coalesce(array_agg((value->>'id')::uuid order by ord),'{}') into expected_witnesses
 from jsonb_array_elements(old_state->'characters') with ordinality a(value,ord)
 where p_choice_id<>'restart' and value->>'status'='ACTIVE' and value->>'region'=src->>'region';
 select coalesce(array_agg(value::uuid order by ord),'{}') into witness_ids
 from jsonb_array_elements_text(src->'witnessIds') with ordinality a(value,ord);
 if witness_ids is distinct from expected_witnesses then raise exception 'narrative_invalid_witnesses'; end if;
 if exists(select 1 from jsonb_array_elements(src->'directedEffects') e where not ((e->>'npc_id')::uuid=any(witness_ids))
   or e->>'kind' not in ('aid','harm','promise_kept','promise_broken','neutral'))
 then raise exception 'narrative_invalid_effect'; end if;
 -- Freeze provenance before transcript insertion; the scoped trigger admits only this exact committed source.
 insert into private.narrative_outcomes(session_id,revision,actor_id,request_id,source)
 values(s.id,s.revision+1,p_actor_id,p_request_id,src);
 insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content,metadata)
 values(s.id,p_campaign_id,s.revision+1,'PLAYER',p_choice_id,jsonb_build_object('user_id',p_actor_id,'rules_version',s.rules_version)) returning id into player_id;
 insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content,metadata)
 values(s.id,p_campaign_id,s.revision+1,'GM',src->>'text',jsonb_build_object('rules_version',s.rules_version,'source_request_id',p_request_id)) returning id into gm_id;
 update private.narrative_outcomes set player_turn_id=player_id,gm_turn_id=gm_id where session_id=s.id and revision=s.revision+1;
 for c in select value from jsonb_array_elements(p_next_state->'characters') loop
   select value into strict before_c from jsonb_array_elements(old_state->'characters') where value->>'id'=c->>'id';
   if c->>'key'<>before_c->>'key' or c->>'region'<>before_c->>'region' or c->>'status'<>before_c->>'status'
   then raise exception 'narrative_invalid_character'; end if;
   select e into effect from jsonb_array_elements(src->'directedEffects') e where e->>'npc_id'=c->>'id';
   delta:=case effect->>'kind' when 'aid' then 3 when 'promise_kept' then 3 when 'harm' then -4 when 'promise_broken' then -4 else 0 end;
   fear_delta:=case when effect->>'kind'='harm' then 4 else 0 end;
   respect_delta:=case when effect->>'kind' in ('aid','promise_kept') then 3 else 0 end;
   if (c->>'score')::integer<>greatest(-100,least(100,(before_c->>'score')::integer+delta))
    or (c->>'trust')::integer<>greatest(-100,least(100,(before_c->>'trust')::integer+delta))
    or (c->>'fear')::integer<>least(100,(before_c->>'fear')::integer+fear_delta)
    or (c->>'respect')::integer<>least(100,(before_c->>'respect')::integer+respect_delta)
   then raise exception 'narrative_relationship_mismatch'; end if;
   if (c->>'id')::uuid=any(witness_ids) then
     insert into public.npc_memory(campaign_id,npc_id,memory_type,content,metadata,importance)
     values(p_campaign_id,(c->>'id')::uuid,'EVENT',src->>'text',jsonb_build_object('origin','committed_narrative_v1',
       'session_id',s.id,'revision',s.revision+1,'actor_id',p_actor_id,'rule_revision',s.rules_version,
       'witness_region',src->'region','request_id',p_request_id),case when delta<>0 then .8 else .5 end);
     if delta<>0 then
       insert into public.npc_relationships(campaign_id,npc_id,target_type,target_id,score,trust,fear,respect)
       values(p_campaign_id,(c->>'id')::uuid,'PLAYER',p_actor_id,(c->>'score')::integer,(c->>'trust')::integer,(c->>'fear')::integer,(c->>'respect')::integer)
       on conflict(campaign_id,npc_id,target_type,target_id) do update set score=excluded.score,trust=excluded.trust,
         fear=excluded.fear,respect=excluded.respect,last_updated=now();
     end if;
   end if;
 end loop;
 for action in select value from jsonb_array_elements(src->'npcActions') loop
   target:=(action->>'npc_id')::uuid;
   if target<>(old_state#>>'{characters,0,id}')::uuid or not(target=any(witness_ids)) or p_choice_id<>'request_help'
     or action->>'intent' not in ('assist','patrol','refuse') or action->>'effect' not in ('open_shortcut','none')
   then raise exception 'narrative_invalid_npc_action'; end if;
   if (action->>'effect'='open_shortcut') is distinct from ((old_state#>>'{characters,0,trust}')::integer>=3 and (old_state->>'alarmWorking')::boolean)
     or (p_next_state->>'shortcutOpen')::boolean is distinct from (action->>'effect'='open_shortcut')
   then raise exception 'narrative_invalid_npc_action'; end if;
   insert into public.npc_action_log(campaign_id,npc_id,tick_id,proposed_action,validation_status,validation_reason,outcome)
   values(p_campaign_id,target,s.revision+1,action,'APPROVED','Committed narrative rule and historical witness verified.',
     jsonb_build_object('origin','committed_narrative_v1','session_id',s.id,'revision',s.revision+1,'effect',action->'effect'));
   update public.npcs set current_objective=case when action->>'effect'='open_shortcut'
     then 'Keep the archive shortcut open for the traveller.' else 'Hold the Gatehouse and protect its supply route.' end,
     emotional_state=jsonb_build_object('last_intent',action->'intent','trust',p_next_state#>'{characters,0,trust}'),updated_at=now() where id=target;
 end loop;
 update private.narrative_state set state=p_next_state where session_id=s.id;
 update public.narrative_sessions set revision=s.revision+1,status=p_next_state->>'status',updated_at=now() where id=s.id;
 update public.game_sessions set turn_count=s.revision+1,last_active_at=now() where id=s.id;
 update public.campaigns set world_state=world_state||jsonb_build_object('last_turn',s.revision+1,'location',p_next_state->'location',
   'narrative_mode','ashen-gate-memory-v1','last_actor_user_id',p_actor_id),updated_at=now() where id=p_campaign_id;
 result:=jsonb_build_object('session_id',s.id,'revision',s.revision+1,'state',p_next_state);
 insert into private.narrative_receipts values(s.id,p_request_id,p_actor_id,'ACTION',p_expected_revision,p_choice_id,result);
 return result;
end $$;
revoke all on function public.narrative_read(uuid,uuid,uuid),public.narrative_start(uuid,uuid,uuid,jsonb),
 public.narrative_commit(uuid,uuid,uuid,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.narrative_read(uuid,uuid,uuid),public.narrative_start(uuid,uuid,uuid,jsonb),
 public.narrative_commit(uuid,uuid,uuid,integer,text,jsonb) to service_role;

create or replace function public.record_living_character_turn()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $function$
declare
  player_turn record;
  n record;
  intent text;
  relationship_delta integer;
  target_user uuid;
begin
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
