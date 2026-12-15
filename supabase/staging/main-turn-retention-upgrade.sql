-- Approved staging wikcykvzeosaijizkakz only; keep the existing hourly job.
create or replace function private.purge_tabletop_staging() returns integer language plpgsql
 security invoker set search_path='' as $$
declare removed integer;
begin
 delete from public.campaigns c using private.tabletop_staging_access a
 where c.owner_id=a.user_id and a.expires_at<=now()
 and (c.world_state->>'tabletop_mode'='ashen-gate-broken-seal'
 or exists(select 1 from public.tabletop_sessions t where t.campaign_id=c.id)
 or c.world_state->>'narrative_mode'='ashen-gate-memory-v1'
 or exists(select 1 from public.narrative_sessions n where n.campaign_id=c.id)
 or c.world_state->>'main_turn_rehearsal'='true'
 or exists(select 1 from public.main_turn_campaigns m where m.campaign_id=c.id));
 get diagnostics removed=row_count;
 delete from auth.users u using private.tabletop_staging_access a
 where u.id=a.user_id and a.expires_at<=now() and u.is_anonymous=true
 and not exists(select 1 from public.campaigns c where c.owner_id=u.id);
 return removed;
end $$;
