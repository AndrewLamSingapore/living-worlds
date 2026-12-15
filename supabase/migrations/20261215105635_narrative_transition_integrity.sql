-- Check the canonical mechanical transition again at the final SQL write. A
-- failure rolls back transcripts, witnesses, NPC execution and relationships.
create function private.validate_narrative_transition() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
 a jsonb:=old.state; b jsonb:=new.state; src jsonb:=new.state->'lastOutcome';
 choice text:=new.state#>>'{lastOutcome,actionId}'; target uuid; present boolean;
 expected_location text; expected_status text; expected_effect text; shortcut boolean; transition jsonb; event_region text; effects jsonb;
 before_c jsonb; after_c jsonb; memories jsonb; expected_actions jsonb; recalls jsonb;
begin
 if b is null or jsonb_typeof(b)<>'object' or b->>'rulesVersion' is distinct from a->>'rulesVersion'
   or b->>'campaignId' is distinct from a->>'campaignId' or b->>'ownerId' is distinct from a->>'ownerId'
   or (b->>'revision')::integer is distinct from (a->>'revision')::integer+1
   or jsonb_array_length(b->'characters') is distinct from 3
 then raise exception 'narrative_invalid_state'; end if;
 target:=(a#>>'{characters,0,id}')::uuid;
 present:=a->>'location'='gatehouse' and a#>>'{characters,0,status}'='ACTIVE';
 if choice='restart' then
   if a->>'status'='active' then raise exception 'narrative_invalid_transition'; end if;
 elsif a->>'status'<>'active' then raise exception 'narrative_invalid_transition'; end if;
 if choice in ('aid_guard','sabotage_alarm','repair_alarm','promise_supplies','deliver_supplies','break_promise','request_help') and not present
 then raise exception 'narrative_invalid_transition'; end if;
 case choice
 when 'aid_guard' then if not(a->>'guardInjured')::boolean or (a->>'supplies')::integer<1 then raise exception 'narrative_invalid_transition'; end if;
 when 'sabotage_alarm' then if not(a->>'alarmWorking')::boolean then raise exception 'narrative_invalid_transition'; end if;
 when 'repair_alarm' then if (a->>'alarmWorking')::boolean or (a->>'supplies')::integer<1 then raise exception 'narrative_invalid_transition'; end if;
 when 'promise_supplies' then if a#>>'{promise,status}'='OPEN' then raise exception 'narrative_invalid_transition'; end if;
 when 'deliver_supplies' then if coalesce(a#>>'{promise,status}','')<>'OPEN' or (a->>'supplies')::integer<1 then raise exception 'narrative_invalid_transition'; end if;
 when 'break_promise' then if coalesce(a#>>'{promise,status}','')<>'OPEN' then raise exception 'narrative_invalid_transition'; end if;
 when 'request_help' then if (a->>'shortcutOpen')::boolean then raise exception 'narrative_invalid_transition'; end if;
 when 'travel_market' then if a->>'location'<>'gatehouse' then raise exception 'narrative_invalid_transition'; end if;
 when 'travel_archive' then if a->>'location'<>'market' then raise exception 'narrative_invalid_transition'; end if;
 when 'take_shortcut' then if a->>'location'<>'gatehouse' or not(a->>'shortcutOpen')::boolean then raise exception 'narrative_invalid_transition'; end if;
 when 'recover_key' then if a->>'location'<>'archive' or (a->>'wardKey')::boolean then raise exception 'narrative_invalid_transition'; end if;
 when 'return_gate' then if a->>'location' not in ('archive','market') then raise exception 'narrative_invalid_transition'; end if;
 when 'restore_seal' then if a->>'location'<>'gatehouse' or not(a->>'wardKey')::boolean or (a->>'supplies')::integer<1 then raise exception 'narrative_invalid_transition'; end if;
 when 'wait' then null; when 'restart' then null;
 else raise exception 'narrative_invalid_transition'; end case;
 expected_location:=case choice when 'travel_market' then 'market' when 'travel_archive' then 'archive' when 'take_shortcut' then 'archive'
 when 'return_gate' then 'gatehouse' when 'restart' then 'gatehouse' else a->>'location' end;
 expected_status:=case when choice='restore_seal' then 'won' when choice='restart' then 'active'
 when (a->>'turn')::integer+1>=12 then 'lost' else 'active' end;
 shortcut:=case when choice='request_help' then (a#>>'{characters,0,trust}')::integer>=3 and (a->>'alarmWorking')::boolean
 when choice='restart' then false else (a->>'shortcutOpen')::boolean end;
 transition:=jsonb_build_object('location',expected_location,'status',expected_status,
   'turn',case when choice='restart' then 0 else (a->>'turn')::integer+1 end,
   'attempt',(a->>'attempt')::integer+case when choice='restart' then 1 else 0 end,
   'supplies',case when choice='restart' then 3 else (a->>'supplies')::integer-case when choice in ('aid_guard','repair_alarm','deliver_supplies','restore_seal') then 1 else 0 end end,
   'guardSupplies',(a->>'guardSupplies')::integer+case when choice='deliver_supplies' then 1 else 0 end,
   'guardInjured',case when choice='aid_guard' then false else (a->>'guardInjured')::boolean end,
   'alarmWorking',case when choice='sabotage_alarm' then false when choice='repair_alarm' then true else (a->>'alarmWorking')::boolean end,
   'wardKey',case when choice='recover_key' then true when choice='restart' then false else (a->>'wardKey')::boolean end,
   'sealRestored',choice='restore_seal','shortcutOpen',shortcut);
 if (select jsonb_object_agg(k,b->k) from jsonb_object_keys(transition) k) is distinct from transition
 then raise exception 'narrative_invalid_transition'; end if;
 event_region:=case when choice in ('travel_market','travel_archive','take_shortcut','return_gate') then expected_location else a->>'location' end;
 if src->>'region' is distinct from event_region then raise exception 'narrative_invalid_witnesses'; end if;
 expected_effect:=case choice when 'aid_guard' then 'aid' when 'repair_alarm' then 'aid' when 'sabotage_alarm' then 'harm'
 when 'deliver_supplies' then 'promise_kept' when 'break_promise' then 'promise_broken' else null end;
 effects:=case when expected_effect is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('npc_id',target,'kind',expected_effect)) end;
 if src->'directedEffects' is distinct from effects then raise exception 'narrative_invalid_effect'; end if;
 if choice='promise_supplies' then
   if b->'promise' is distinct from jsonb_build_object('npcId',target,'actorId',a->'ownerId','obligation','one_supply',
      'status','OPEN','createdRevision',b->'revision','resolvedRevision',null) then raise exception 'narrative_invalid_promise'; end if;
 elsif choice in ('deliver_supplies','break_promise') then
   if b->'promise' is distinct from a->'promise'||jsonb_build_object('status',case when choice='deliver_supplies' then 'FULFILLED' else 'BROKEN' end,'resolvedRevision',b->'revision')
   then raise exception 'narrative_invalid_promise'; end if;
 elsif b->'promise' is distinct from a->'promise' then raise exception 'narrative_invalid_promise'; end if;
 for before_c,after_c in select x.value,y.value from jsonb_array_elements(a->'characters') with ordinality x(value,ord)
 join jsonb_array_elements(b->'characters') with ordinality y(value,ord) using(ord) loop
   if (before_c-'memories'-'score'-'trust'-'fear'-'respect') is distinct from (after_c-'memories'-'score'-'trust'-'fear'-'respect')
   then raise exception 'narrative_invalid_character'; end if;
   memories:=before_c->'memories';
   if src->'witnessIds' ? (before_c->>'id') then
     memories:=memories||jsonb_build_array(jsonb_build_object('campaignId',a->'campaignId','npcId',before_c->'id','revision',b->'revision','text',src->'text'));
     select jsonb_agg(value order by ord) into memories from jsonb_array_elements(memories) with ordinality m(value,ord)
       where ord>greatest(0,jsonb_array_length(memories)-6);
   end if;
   if after_c->'memories' is distinct from memories then raise exception 'narrative_invalid_recall'; end if;
 end loop;
 if choice='request_help' then
   select coalesce(jsonb_agg(value->'revision' order by ord),'[]') into recalls
   from jsonb_array_elements(a#>'{characters,0,memories}') with ordinality m(value,ord)
   where ord>greatest(0,jsonb_array_length(a#>'{characters,0,memories}')-2);
   expected_actions:=jsonb_build_array(jsonb_build_object('npc_id',target,'intent',case when shortcut then 'assist'
     when (a#>>'{characters,0,trust}')::integer<0 then 'refuse' else 'patrol' end,
     'effect',case when shortcut then 'open_shortcut' else 'none' end,'recalled_revisions',recalls));
 else expected_actions:='[]'; end if;
 if src->'npcActions' is distinct from expected_actions then raise exception 'narrative_invalid_npc_action'; end if;
 return new;
end $$;
revoke all on function private.validate_narrative_transition() from public,anon,authenticated;
grant execute on function private.validate_narrative_transition() to service_role;
create trigger narrative_transition_integrity before update of state on private.narrative_state
 for each row execute function private.validate_narrative_transition();
