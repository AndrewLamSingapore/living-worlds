-- Rollback candidate only. Restores precisely the previously observed authenticated grant.
-- Do not run automatically or expose the retired API to anon/PUBLIC.
grant execute on function public.reserve_cinematic_job(uuid,integer,text,text) to authenticated;
grant execute on function public.retry_cinematic_job(uuid) to authenticated;
grant execute on function public.transition_cinematic_job(uuid,text,jsonb,text,text,text) to authenticated;

do $verify$
declare signature regprocedure;
begin
  foreach signature in array array[
    'public.reserve_cinematic_job(uuid,integer,text,text)'::regprocedure,
    'public.retry_cinematic_job(uuid)'::regprocedure,
    'public.transition_cinematic_job(uuid,text,jsonb,text,text,text)'::regprocedure
  ] loop
    if has_function_privilege('anon',signature::oid,'EXECUTE')
      or not has_function_privilege('authenticated',signature::oid,'EXECUTE')
      or not has_function_privilege('service_role',signature::oid,'EXECUTE') then
      raise exception 'Unexpected cinematic rollback privilege state: %', signature;
    end if;
  end loop;
end $verify$;
