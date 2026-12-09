-- Release candidate only; not a migration. Execute atomically in isolated staging first.
-- Preserve historical rows, RLS, SELECT grants, function bodies and server privileges.
revoke execute on function public.reserve_cinematic_job(uuid,integer,text,text) from public,anon,authenticated;
revoke execute on function public.retry_cinematic_job(uuid) from public,anon,authenticated;
revoke execute on function public.transition_cinematic_job(uuid,text,jsonb,text,text,text) from public,anon,authenticated;

do $verify$
declare signature regprocedure;
begin
  foreach signature in array array[
    'public.reserve_cinematic_job(uuid,integer,text,text)'::regprocedure,
    'public.retry_cinematic_job(uuid)'::regprocedure,
    'public.transition_cinematic_job(uuid,text,jsonb,text,text,text)'::regprocedure
  ] loop
    if has_function_privilege('anon',signature::oid,'EXECUTE')
      or has_function_privilege('authenticated',signature::oid,'EXECUTE')
      or not has_function_privilege('service_role',signature::oid,'EXECUTE') then
      raise exception 'Unexpected cinematic privilege state: %', signature;
    end if;
  end loop;
end $verify$;
