-- Disposable qualification only. NOT a live migration or an exposed RPC.
-- A trusted fixture stores a historical witness roster before projection.
-- Real visibility/effect resolution, authorization and release remain separate gates.
create table character_memory_candidate.scoped_outcomes (
 campaign_id uuid not null, session_id uuid not null, turn_no integer not null check(turn_no>0),
 actor_id uuid not null, witness_ids uuid[] not null, directed_npc uuid not null,
 rule_revision text not null check(rule_revision='fixture-aid-v1'),
 projected boolean not null default false, primary key(campaign_id,session_id,turn_no)
);
create function character_memory_candidate.project_scoped_fixture(p_campaign uuid,p_session uuid,p_turn integer)
returns boolean language plpgsql security invoker set search_path=pg_catalog,character_memory_candidate as $scoped$
declare s scoped_outcomes%rowtype; n uuid; gm text; actor uuid;
begin
 select * into s from scoped_outcomes where campaign_id=p_campaign and session_id=p_session and turn_no=p_turn for update;
 if not found then raise exception 'scoped_source_missing'; end if;
 if s.projected then return false; end if;
 if cardinality(s.witness_ids) not between 1 and 200 or array_position(s.witness_ids,null::uuid) is not null
   or (select count(distinct x) from unnest(s.witness_ids) x)<>cardinality(s.witness_ids)
   or not (s.directed_npc=any(s.witness_ids))
   or exists(select 1 from unnest(s.witness_ids) w(id) where not exists
      (select 1 from public.npcs n where n.id=w.id and n.campaign_id=p_campaign))
 then raise exception 'scoped_invalid_roster'; end if;
 select t.content into gm from public.game_turns t join public.game_sessions gs on gs.id=t.session_id and gs.campaign_id=t.campaign_id
   where t.campaign_id=p_campaign and t.session_id=p_session and t.turn_no=p_turn and t.speaker='GM';
 select (metadata->>'user_id')::uuid into actor from public.game_turns
   where campaign_id=p_campaign and session_id=p_session and turn_no=p_turn and speaker='PLAYER';
 if gm is null or actor is distinct from s.actor_id then raise exception 'scoped_transcript_mismatch'; end if;
 -- The captured roster, not the current ACTIVE set, determines who remembers.
 foreach n in array s.witness_ids loop
   insert into public.npc_memory(campaign_id,npc_id,memory_type,content,metadata,importance,decay_weight)
   values(p_campaign,n,'EVENT',gm,jsonb_build_object('origin','scoped-witness-fixture','session_id',p_session,
      'turn_no',p_turn,'actor_id',s.actor_id,'rule_revision',s.rule_revision),
      case when n=s.directed_npc then 0.8 else 0.5 end,1);
 end loop;
 insert into public.npc_relationships(campaign_id,npc_id,target_type,target_id,score,trust,fear,respect)
 values(p_campaign,s.directed_npc,'PLAYER',s.actor_id,3,3,0,3)
 on conflict(campaign_id,npc_id,target_type,target_id) do update set
   score=least(100,public.npc_relationships.score+3),trust=least(100,public.npc_relationships.trust+3),
   respect=least(100,public.npc_relationships.respect+3),last_updated=now();
 update scoped_outcomes set projected=true where campaign_id=p_campaign and session_id=p_session and turn_no=p_turn;
 return true;
end $scoped$;
revoke all on character_memory_candidate.scoped_outcomes from public,anon,authenticated;
revoke all on function character_memory_candidate.project_scoped_fixture(uuid,uuid,integer) from public,anon,authenticated;
