-- Bind reconnect START requests to exact durable receipts, too.
create or replace function public.narrative_start(p_campaign_id uuid,p_actor_id uuid,p_request_id uuid,p_initial_state jsonb)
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
   result:=public.narrative_read(p_campaign_id,p_actor_id,null);
   insert into private.narrative_receipts values(s.id,p_request_id,p_actor_id,'START',s.revision,null,result);
   return result;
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
