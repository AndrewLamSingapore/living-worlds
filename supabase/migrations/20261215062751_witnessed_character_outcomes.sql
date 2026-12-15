-- Ashen Gate committed tabletop witnesses. Additive; no narrative trigger replacement.
-- Only authenticated Edge service calls can create source events or projections.
create table private.tabletop_characters (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  character_key text not null check(character_key in ('keeper','merchant','sentinel')),
  npc_id uuid not null unique references public.npcs(id) on delete cascade,
  region text not null,
  primary key(campaign_id,character_key)
);
create table private.tabletop_character_outcomes (
  id bigint generated always as identity primary key,
  session_id uuid not null,
  revision integer not null,
  actor_id uuid not null references auth.users(id) on delete cascade,
  witness_ids uuid[] not null,
  source_event jsonb not null,
  character_view jsonb not null,
  created_at timestamptz not null default now(),
  unique(session_id,revision),
  foreign key(session_id,revision) references public.tabletop_events(session_id,revision) on delete cascade
);
alter table private.tabletop_characters enable row level security;
alter table private.tabletop_characters force row level security;
alter table private.tabletop_character_outcomes enable row level security;
alter table private.tabletop_character_outcomes force row level security;
revoke all on private.tabletop_characters,private.tabletop_character_outcomes from public,anon,authenticated;
grant all on private.tabletop_characters,private.tabletop_character_outcomes to service_role;
grant usage,select on sequence private.tabletop_character_outcomes_id_seq to service_role;
grant select,insert,update on public.campaign_entities,public.npcs,public.npc_memory,public.npc_relationships,public.npc_action_log to service_role;
grant usage,select on all sequences in schema public to service_role;
-- Ownership of a campaign is not authority to forge its server-owned witnesses.
create policy tabletop_entities_insert_guard on public.campaign_entities as restrictive
for insert to authenticated with check (not exists(select 1 from public.tabletop_sessions s where s.campaign_id=campaign_entities.campaign_id));
create policy tabletop_entities_update_guard on public.campaign_entities as restrictive
for update to authenticated using (not exists(select 1 from public.tabletop_sessions s where s.campaign_id=campaign_entities.campaign_id))
with check (not exists(select 1 from public.tabletop_sessions s where s.campaign_id=campaign_entities.campaign_id));
create policy tabletop_entities_delete_guard on public.campaign_entities as restrictive
for delete to authenticated using (not exists(select 1 from public.tabletop_sessions s where s.campaign_id=campaign_entities.campaign_id));

create function private.tabletop_character_view(p_session uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'name',n.name,'region',c.region,
   'status',n.status,'trust',coalesce(r.trust,0),'respect',coalesce(r.respect,0),
   'memory',m.content,'intent',n.current_objective) order by c.character_key),'[]'::jsonb)
 from public.tabletop_sessions s
 join private.tabletop_characters c on c.campaign_id=s.campaign_id
 join public.npcs n on n.id=c.npc_id
 left join public.npc_relationships r on r.campaign_id=s.campaign_id and r.npc_id=n.id and r.target_type='PLAYER' and r.target_id=s.owner_id
 left join lateral(select content from public.npc_memory mm where mm.npc_id=n.id and mm.metadata->>'origin'='committed_tabletop_v1' order by mm.id desc limit 1) m on true
 where s.id=p_session;
$$;

create function private.tabletop_record_characters() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
 s public.tabletop_sessions%rowtype;
 e public.tabletop_events%rowtype;
 st jsonb;
 c record;
 nid uuid;
 tick bigint;
 witnesses uuid[] := '{}';
 delta integer;
 memory text;
 response_action text;
 view jsonb;
begin
 select * into s from public.tabletop_sessions where id=new.session_id;
 -- A membership revocation cannot pass this transaction between validation and commit.
 perform 1 from public.campaign_members where campaign_id=s.campaign_id and user_id=s.owner_id
   and status='ACTIVE' and role in ('OWNER','GM','PLAYER') for share;
 if not found then raise exception 'tabletop_forbidden'; end if;
 select * into strict e from public.tabletop_events where session_id=s.id and client_request_id=new.client_request_id;
 select state into strict st from private.tabletop_player_state where session_id=s.id;
 if e.revision<>s.revision or st->>'revision'<>s.revision::text then raise exception 'tabletop_invalid_event'; end if;
 if e.action_type='START' then
   for c in select * from (values
     ('keeper','Gatekeeper','gatehouse','Protect the Gatehouse seal.'),
     ('merchant','Lantern Merchant','lantern-market','Watch the market roads.'),
     ('sentinel','Ashfield Sentinel','ashfield-crossing','Guard the crossing.')
   ) as defs(key,name,region,objective) loop
     if not exists(select 1 from private.tabletop_characters where campaign_id=s.campaign_id and character_key=c.key) then
       insert into public.campaign_entities(campaign_id,kind,name,state)
       values(s.campaign_id,'NPC',c.name,jsonb_build_object('objective',c.objective)) returning id into nid;
       insert into private.tabletop_characters values(s.campaign_id,c.key,nid,c.region);
     end if;
   end loop;
 end if;
 insert into private.tabletop_character_outcomes(session_id,revision,actor_id,witness_ids,source_event,character_view)
 values(s.id,s.revision,s.owner_id,'{}',jsonb_build_object('action',e.action_type,'detail',e.public_payload->'detail',
   'location',st->'location','attempt',st->'attempt','ruleset',s.ruleset_version,'content',s.content_version),'[]') returning id into tick;
 -- Presence is a server-owned placement at the instant the event commits.
 -- START, time advance and restart are lifecycle events, not witnessed player acts.
 if e.action_type in ('MOVE','PLAY_CARD') then
   for c in select n.id,n.name,tc.character_key from private.tabletop_characters tc
     join public.npcs n on n.id=tc.npc_id
     where tc.campaign_id=s.campaign_id and tc.region=st->>'location' and n.status='ACTIVE'
     order by n.id for update of n loop
     witnesses:=array_append(witnesses,c.id);
     delta:=0;
     response_action:='observe';
     if e.action_type='PLAY_CARD' and e.public_payload->>'detail'='parley' and c.character_key='sentinel'
        and st#>>'{events,guardCleared}'='true' then
       delta:=3; response_action:='allow_passage';
       memory:='You persuaded me to allow passage at Ashfield Crossing.';
     elsif e.action_type='PLAY_CARD' and e.public_payload->>'detail'='guard' and c.character_key='sentinel'
        and st#>>'{events,guardCleared}'='true' then
       response_action:='allow_passage';
       memory:='You withstood the crossing challenge. I allowed passage.';
     elsif e.action_type='PLAY_CARD' and e.public_payload->>'detail'='mend' and c.character_key='keeper'
        and st->>'status'='won' then
       delta:=3; response_action:='guard_restored_seal';
       memory:='You restored the Gatehouse seal in my presence.';
     else
       memory:=case when e.action_type='MOVE' then 'I saw you arrive at '||replace(st->>'location','-',' ')||'.'
         else 'I witnessed your '||coalesce(e.public_payload->>'detail','card')||' action here.' end;
     end if;
     insert into public.npc_memory(campaign_id,npc_id,memory_type,content,metadata)
     values(s.campaign_id,c.id,'EVENT',memory,jsonb_build_object('origin','committed_tabletop_v1',
       'session_id',s.id,'revision',s.revision,'attempt',st->'attempt','outcome_id',tick,
       'actor_id',s.owner_id,'witness_region',st->>'location','projection_revision','tabletop-witness-v1'));
     insert into public.npc_relationships(campaign_id,npc_id,target_type,target_id,score,trust,respect)
       values(s.campaign_id,c.id,'PLAYER',s.owner_id,delta,delta,delta)
     on conflict(campaign_id,npc_id,target_type,target_id) do update set
       score=least(100,public.npc_relationships.score+excluded.score),
       trust=least(100,public.npc_relationships.trust+excluded.trust),
       respect=least(100,public.npc_relationships.respect+excluded.respect),last_updated=now();
     -- These effects are the bounded canonical crossing/seal outcomes, not free-form NPC commands.
     update public.npcs set current_objective=case response_action
       when 'allow_passage' then 'Recognize this traveller and allow the committed passage.'
       when 'guard_restored_seal' then 'Protect the restored seal.' else current_objective end,updated_at=now() where id=c.id;
     insert into public.npc_action_log(campaign_id,npc_id,tick_id,proposed_action,validation_status,validation_reason,outcome)
     values(s.campaign_id,c.id,-tick,jsonb_build_object('type',response_action),
       'APPROVED','Canonical committed tabletop outcome; present active witness.',
       jsonb_build_object('origin','committed_tabletop_v1','session_id',s.id,'revision',s.revision,'effect',response_action,'trust_delta',delta));
   end loop;
 end if;
 view:=private.tabletop_character_view(s.id);
 update private.tabletop_character_outcomes set witness_ids=witnesses,character_view=view where id=tick;
 new.response:=new.response||jsonb_build_object('characters',view);
 return new;
end;
$$;
create trigger tabletop_receipt_character_commit before insert on private.tabletop_receipts
 for each row execute function private.tabletop_record_characters();
revoke all on function private.tabletop_character_view(uuid),private.tabletop_record_characters() from public,anon,authenticated;
grant execute on function private.tabletop_character_view(uuid),private.tabletop_record_characters() to service_role;

-- Preserve the reviewed v1 transaction grammar. Return the augmented durable
-- receipt, and include current character state only on a fresh snapshot.
create or replace function public.tabletop_start_session(
  p_campaign_id uuid, p_actor_id uuid, p_request_id uuid, p_initial_state jsonb
) returns jsonb language plpgsql security invoker
set search_path = '' as $$
declare
  v_role text;
  v_id uuid;
  v_response jsonb;
begin
  -- Serialize competing START requests for one actor/campaign without taking
  -- UPDATE privileges on the existing campaign membership table.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_campaign_id::text || ':' || p_actor_id::text, 0));
  select role into v_role from public.campaign_members
    where campaign_id = p_campaign_id and user_id = p_actor_id and status = 'ACTIVE';
  if v_role is null or v_role not in ('OWNER','GM','PLAYER') then
    raise exception 'tabletop_forbidden';
  end if;
  if p_initial_state is null or jsonb_typeof(p_initial_state) <> 'object'
     or octet_length(p_initial_state::text) > 65536
     or coalesce(p_initial_state->>'scenarioId','') <> 'ashen-gate-broken-seal'
     or coalesce(p_initial_state->>'rulesetVersion','') <> 'tabletop-rules-v1'
     or coalesce(p_initial_state->>'contentVersion','') <> 'ashen-gate-content-v1'
     or coalesce(p_initial_state->>'status','') <> 'active'
     or coalesce(p_initial_state->>'revision','') <> '0'
     or coalesce(p_initial_state->>'attempt','') <> '1'
     or coalesce(p_initial_state->>'day','') <> '1'
     or coalesce(p_initial_state #>> '{history,0,type}','') <> 'START' then
    raise exception 'tabletop_invalid_state';
  end if;
  select s.id into v_id from public.tabletop_sessions s
    where s.campaign_id = p_campaign_id and s.owner_id = p_actor_id
      and s.initial_request_id = p_request_id;
  if v_id is not null then
    select r.response into v_response from private.tabletop_receipts r
      where r.session_id = v_id and r.client_request_id = p_request_id;
    if v_response is null then raise exception 'tabletop_receipt_missing'; end if;
    return v_response;
  end if;
  if exists(select 1 from public.tabletop_sessions s
    where s.campaign_id=p_campaign_id and s.owner_id=p_actor_id and s.status='active') then
    raise exception 'tabletop_active_session_exists';
  end if;

  insert into public.tabletop_sessions (
    campaign_id, owner_id, initial_request_id, scenario_id, ruleset_version,
    content_version, status, revision, attempt, day, public_state
  ) values (
    p_campaign_id, p_actor_id, p_request_id, 'ashen-gate-broken-seal',
    'tabletop-rules-v1', 'ashen-gate-content-v1', 'active', 0, 1, 1,
    pg_catalog.jsonb_build_object('day',1,'location','gatehouse',
      'status','active','objectives',p_initial_state->'objectives',
      'events',p_initial_state->'events','health',p_initial_state->'health',
      'action_points',p_initial_state->'actionPoints')
  ) returning id into v_id;
  insert into private.tabletop_player_state(session_id,user_id,state)
    values(v_id,p_actor_id,p_initial_state);
  insert into public.tabletop_events(session_id,revision,client_request_id,actor_id,action_type,public_payload)
    values(v_id,0,p_request_id,p_actor_id,'START',
      pg_catalog.jsonb_build_object('detail','ashen-gate-broken-seal'));
  v_response := pg_catalog.jsonb_build_object('session_id',v_id,'revision',0,
    'state',p_initial_state,'event',p_initial_state->'history'->0);
  insert into private.tabletop_receipts(session_id,client_request_id,response)
    values(v_id,p_request_id,v_response) returning response into v_response;
  return v_response;
end;
$$;

create or replace function public.tabletop_session_read(
  p_session_id uuid, p_actor_id uuid, p_request_id uuid default null
) returns jsonb language plpgsql security invoker
set search_path = '' as $$
declare
  v_owner uuid;
  v_campaign uuid;
  v_revision integer;
  v_state jsonb;
  v_receipt jsonb;
begin
  select s.owner_id,s.campaign_id,s.revision,p.state
    into v_owner,v_campaign,v_revision,v_state
    from public.tabletop_sessions s
    join private.tabletop_player_state p on p.session_id=s.id and p.user_id=s.owner_id
    where s.id=p_session_id;
  if v_owner is null or v_owner <> p_actor_id or not exists (
    select 1 from public.campaign_members m where m.campaign_id=v_campaign
      and m.user_id=p_actor_id and m.status='ACTIVE' and m.role in ('OWNER','GM','PLAYER')
  ) then raise exception 'tabletop_not_found'; end if;
  if p_request_id is not null then
    select r.response into v_receipt from private.tabletop_receipts r
      where r.session_id=p_session_id and r.client_request_id=p_request_id;
    if v_receipt is not null then
      return pg_catalog.jsonb_build_object('receipt',v_receipt);
    end if;
  end if;
  return pg_catalog.jsonb_build_object('session_id',p_session_id,
    'revision',v_revision,'state',v_state,'characters',private.tabletop_character_view(p_session_id));
end;
$$;

create or replace function public.tabletop_commit_action(
  p_session_id uuid, p_actor_id uuid, p_request_id uuid,
  p_expected_revision integer, p_action_type text, p_next_state jsonb
) returns jsonb language plpgsql security invoker
set search_path = '' as $$
declare
  v_session public.tabletop_sessions%rowtype;
  v_old_state jsonb;
  v_event jsonb;
  v_response jsonb;
begin
  select * into v_session from public.tabletop_sessions
    where id=p_session_id for update;
  if v_session.id is null or v_session.owner_id <> p_actor_id or not exists (
    select 1 from public.campaign_members m where m.campaign_id=v_session.campaign_id
      and m.user_id=p_actor_id and m.status='ACTIVE'
      and m.role in ('OWNER','GM','PLAYER')
  ) then raise exception 'tabletop_not_found'; end if;

  select r.response into v_response from private.tabletop_receipts r
    where r.session_id=p_session_id and r.client_request_id=p_request_id;
  if v_response is not null then return v_response; end if;
  if v_session.revision <> p_expected_revision then
    raise exception 'tabletop_stale_revision';
  end if;
  if p_action_type not in ('MOVE','PLAY_CARD','END_TURN','RESTART')
     or p_next_state is null or jsonb_typeof(p_next_state) <> 'object'
     or octet_length(p_next_state::text) > 65536
     or coalesce(p_next_state->>'scenarioId','') <> v_session.scenario_id
     or coalesce(p_next_state->>'rulesetVersion','') <> v_session.ruleset_version
     or coalesce(p_next_state->>'contentVersion','') <> v_session.content_version
     or coalesce(p_next_state->>'revision','') <> (v_session.revision+1)::text
     or coalesce((p_next_state->>'attempt')::integer,0) not between 1 and 10000
     or coalesce((p_next_state->>'day')::integer,0) not between 1 and 3
     or coalesce(p_next_state->>'status','') not in ('active','won','lost') then
    raise exception 'tabletop_invalid_state';
  end if;
  select state into v_old_state from private.tabletop_player_state
    where session_id=p_session_id and user_id=p_actor_id for update;
  if v_old_state is null or v_old_state->>'revision' <> v_session.revision::text then
    raise exception 'tabletop_invalid_state';
  end if;
  if (v_session.status = 'active' and p_action_type = 'RESTART')
     or (v_session.status <> 'active' and p_action_type <> 'RESTART')
     or (p_action_type='RESTART' and (p_next_state->>'attempt')::integer <> v_session.attempt+1)
     or (p_action_type<>'RESTART' and (p_next_state->>'attempt')::integer <> v_session.attempt) then
    raise exception 'tabletop_invalid_transition';
  end if;
  if p_action_type = 'RESTART' and exists (
    select 1 from public.tabletop_sessions s
    where s.campaign_id=v_session.campaign_id and s.owner_id=p_actor_id
      and s.id<>p_session_id and s.status='active'
  ) then raise exception 'tabletop_active_session_exists'; end if;
  v_event := p_next_state->'history'->-1;
  if v_event is null or coalesce(v_event->>'type','') <> p_action_type
     or coalesce(v_event->>'revision','') <> (v_session.revision+1)::text
     or coalesce(v_event->>'attempt','') <> p_next_state->>'attempt' then
    raise exception 'tabletop_invalid_event';
  end if;

  update public.tabletop_sessions set
    revision=v_session.revision+1, status=p_next_state->>'status',
    attempt=(p_next_state->>'attempt')::integer,
    day=(p_next_state->>'day')::integer,
    public_state=pg_catalog.jsonb_build_object(
      'day',p_next_state->'day','location',p_next_state->'location',
      'status',p_next_state->'status','objectives',p_next_state->'objectives',
      'events',p_next_state->'events','health',p_next_state->'health',
      'action_points',p_next_state->'actionPoints'),updated_at=now()
    where id=p_session_id;
  update private.tabletop_player_state set state=p_next_state,updated_at=now()
    where session_id=p_session_id and user_id=p_actor_id;
  insert into public.tabletop_events(session_id,revision,client_request_id,actor_id,action_type,public_payload)
    values(p_session_id,v_session.revision+1,p_request_id,p_actor_id,p_action_type,
      pg_catalog.jsonb_build_object('detail',v_event->'detail'));
  v_response := pg_catalog.jsonb_build_object('session_id',p_session_id,
    'revision',v_session.revision+1,'state',p_next_state,'event',v_event);
  insert into private.tabletop_receipts(session_id,client_request_id,response)
    values(p_session_id,p_request_id,v_response) returning response into v_response;
  return v_response;
end;
$$;

revoke all on function public.tabletop_start_session(uuid,uuid,uuid,jsonb) from public, anon, authenticated;
revoke all on function public.tabletop_session_read(uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.tabletop_commit_action(uuid,uuid,uuid,integer,text,jsonb) from public, anon, authenticated;
grant execute on function public.tabletop_start_session(uuid,uuid,uuid,jsonb) to service_role;
grant execute on function public.tabletop_session_read(uuid,uuid,uuid) to service_role;
grant execute on function public.tabletop_commit_action(uuid,uuid,uuid,integer,text,jsonb) to service_role;
