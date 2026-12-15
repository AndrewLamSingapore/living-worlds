-- Preserve member reads while closing legacy client write surfaces for enrolled
-- campaigns. Service-only RPCs remain the authority; other campaigns are unchanged.
do $$
declare t text; guard text;
begin
 foreach t in array array['npc_agendas','game_sessions','world_clocks','character_stats',
   'campaign_rulesets','campaign_quests','npc_memory','npc_relationships','npcs','npc_action_log'] loop
   guard:=format('not exists(select 1 from public.narrative_sessions s where s.campaign_id=%I.campaign_id)',t);
   execute format('create policy narrative_insert_guard on public.%I as restrictive for insert to authenticated with check (%s)',t,guard);
   execute format('create policy narrative_update_guard on public.%I as restrictive for update to authenticated using (%s) with check (%s)',t,guard,guard);
   execute format('create policy narrative_delete_guard on public.%I as restrictive for delete to authenticated using (%s)',t,guard);
 end loop;
end $$;
