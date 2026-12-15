-- Dedicated approved staging only; deliberately excluded from production migrations.
-- Operator MUST target project wikcykvzeosaijizkakz through the management API.
create table private.tabletop_staging_access (
 user_id uuid primary key references auth.users(id) on delete cascade,
 expires_at timestamptz not null default now()+interval '7 days',
 purpose text not null check(purpose in ('owner-review','synthetic-acceptance'))
);
alter table private.tabletop_staging_access enable row level security;
alter table private.tabletop_staging_access force row level security;
revoke all on private.tabletop_staging_access from public,anon,authenticated;
grant select on private.tabletop_staging_access to service_role;
create function public.tabletop_staging_actor_allowed(p_actor uuid) returns boolean
 language sql stable security invoker set search_path='' as $$
 select exists(select 1 from private.tabletop_staging_access where user_id=p_actor and expires_at>now());
$$;
revoke all on function public.tabletop_staging_actor_allowed(uuid) from public,anon,authenticated;
grant execute on function public.tabletop_staging_actor_allowed(uuid) to service_role;
-- Delete ONLY expired staged game campaigns belonging to enrolled disposable
-- identities. Remove expired anonymous test identities only when no owned campaigns remain.
create function private.purge_tabletop_staging() returns integer language plpgsql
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
revoke all on function private.purge_tabletop_staging() from public,anon,authenticated;
-- The operator schedules this function with pg_cron in this staging project only.

create extension if not exists pg_cron;
select cron.schedule('living-worlds-staging-retention','7 * * * *',
  $$select private.purge_tabletop_staging();$$);
