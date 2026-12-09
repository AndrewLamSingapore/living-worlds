-- Disposable qualification only; never a live migration or exposed API.
create table character_memory_candidate.ashen_streams (
 campaign_id uuid primary key references public.campaigns(id),
 revision integer not null default 0 check(revision between 0 and 64),
 journal jsonb not null default '[]'::jsonb,
 check(jsonb_typeof(journal)='array' and jsonb_array_length(journal)=revision)
);
create table character_memory_candidate.ashen_requests (
 campaign_id uuid not null references character_memory_candidate.ashen_streams(campaign_id),
 request_id uuid not null, actor_id uuid not null, expected_revision integer not null,
 command text not null check(command in ('aid','harm','wait','report')),
 receipt jsonb not null, primary key(campaign_id,request_id)
);
create function character_memory_candidate.load_ashen(p_actor uuid,p_campaign uuid)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,character_memory_candidate as $ashen$
declare s ashen_streams%rowtype;
begin
 if not exists(select 1 from public.campaign_members where campaign_id=p_campaign and user_id=p_actor and status='ACTIVE' and role::text in ('OWNER','GM')) then return null; end if;
 select * into s from ashen_streams where campaign_id=p_campaign;
 if not found then return null; end if;
 return jsonb_build_object('revision',s.revision,'journal',s.journal);
end $ashen$;
create function character_memory_candidate.commit_ashen(p_actor uuid,p_campaign uuid,p_request uuid,p_expected integer,p_command text,p_prior jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,character_memory_candidate as $ashen$
declare s ashen_streams%rowtype; r ashen_requests%rowtype; member_role text; reply jsonb;
begin
 select role::text into member_role from public.campaign_members where campaign_id=p_campaign and user_id=p_actor and status='ACTIVE' for update;
 if member_role is null or member_role not in ('OWNER','GM') then return '{"kind":"denied"}'; end if;
 if p_request is null or p_expected is null or p_command is null or p_command not in ('aid','harm','wait','report') then return '{"kind":"invalid"}'; end if;
 select * into s from ashen_streams where campaign_id=p_campaign for update;
 if not found then return '{"kind":"denied"}'; end if;
 select * into r from ashen_requests where campaign_id=p_campaign and request_id=p_request;
 if found then
  if r.actor_id is distinct from p_actor or r.expected_revision is distinct from p_expected or r.command is distinct from p_command then return '{"kind":"conflict"}'; end if;
  return r.receipt;
 end if;
 if s.revision is distinct from p_expected or s.journal is distinct from p_prior then return '{"kind":"conflict"}'; end if;
 if s.revision>=64 then return '{"kind":"invalid"}'; end if;
 -- Command feasibility is checked by the trusted fixture JS adapter before CAS.
 -- SQL independently enforces identity, revision, immutable prefix and vocabulary.
 update ashen_streams set revision=revision+1,journal=journal||jsonb_build_array(p_command)
 where campaign_id=p_campaign returning * into s;
 reply:=jsonb_build_object('kind','committed','revision',s.revision,'journal',s.journal,'requestId',p_request);
 insert into ashen_requests values(p_campaign,p_request,p_actor,p_expected,p_command,reply);
 return reply;
end $ashen$;
revoke all on character_memory_candidate.ashen_streams,character_memory_candidate.ashen_requests from public,anon,authenticated;
revoke all on function character_memory_candidate.load_ashen(uuid,uuid),character_memory_candidate.commit_ashen(uuid,uuid,uuid,integer,text,jsonb) from public,anon,authenticated;
