create or replace function private.main_turn_catalog(p_campaign uuid,p_actor uuid) returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare pc uuid; v_scene text; n record; item record; promise record; choices jsonb:='[]';
begin
 select id into pc from public.campaign_entities where campaign_id=p_campaign and kind='PC' and state->>'controlled_by'=p_actor::text and upper(coalesce(state->>'status','ACTIVE'))<>'DEAD' and exists(select 1 from public.character_stats s where s.entity_id=campaign_entities.id and s.campaign_id=p_campaign and s.hp>0) order by id limit 1;
 if pc is null then return '[]'; end if;
 select world_state->>'location' into v_scene from public.campaigns where id=p_campaign;
 choices:=jsonb_build_array(jsonb_build_object('id','rest','label','Rest for an hour','type','REST','pc',pc));
 for n in select e.id,e.name from public.campaign_entities e join public.npcs npc on npc.id=e.id
 join private.main_turn_placements p on p.entity_id=e.id and p.campaign_id=e.campaign_id
 where e.campaign_id=p_campaign and p.scene=v_scene and npc.status='ACTIVE' order by e.id limit 8 loop
  choices:=choices||jsonb_build_array(jsonb_build_object('id','talk:'||n.id,'label','Talk to '||n.name,'type','TALK','pc',pc,'npc',n.id),
   jsonb_build_object('id','help:'||n.id,'label','Ask '||n.name||' for help','type','HELP','pc',pc,'npc',n.id));
  select * into promise from private.main_turn_promises where campaign_id=p_campaign and actor_id=p_actor and npc_id=n.id and status='OPEN';
  if found then
   select * into item from public.inventory_items where id=promise.item_id and campaign_id=p_campaign;
   if item.owner_entity_id=pc and item.quantity>0 and item.equipped_slot is null then choices:=choices||jsonb_build_array(jsonb_build_object('id','deliver:'||n.id,'label','Deliver the promised '||item.name||' to '||n.name,'type','DELIVER','pc',pc,'npc',n.id,'item',item.id));end if;
   choices:=choices||jsonb_build_array(jsonb_build_object('id','break:'||n.id,'label','Tell '||n.name||' you will not honour your promise','type','BREAK','pc',pc,'npc',n.id));
  else
   select * into item from public.inventory_items where campaign_id=p_campaign and owner_entity_id=pc and quantity>0 and equipped_slot is null order by id limit 1;
   if found then choices:=choices||jsonb_build_array(jsonb_build_object('id','promise:'||n.id||':'||item.id,'label','Promise one '||item.name||' to '||n.name,'type','PROMISE','pc',pc,'npc',n.id,'item',item.id));end if;
  end if;
  for item in select i.* from public.inventory_items i join public.character_stats s on s.entity_id=n.id and s.campaign_id=i.campaign_id
    where i.campaign_id=p_campaign and i.owner_entity_id=pc and i.quantity>0 and i.equipped_slot is null
    and i.item_type='CONSUMABLE' and s.hp<s.max_hp and s.hp>0 order by i.id limit 1 loop
    choices:=choices||jsonb_build_array(jsonb_build_object('id','aid:'||n.id||':'||item.id,'label','Treat '||n.name||' with one '||item.name,'type','AID','pc',pc,'npc',n.id,'item',item.id));
  end loop;
  select * into item from public.inventory_items where campaign_id=p_campaign and owner_entity_id=n.id and quantity>0 and equipped_slot is null order by id limit 1;
  if found then choices:=choices||jsonb_build_array(jsonb_build_object('id','damage:'||n.id||':'||item.id,'label','Destroy one '||item.name||' belonging to '||n.name,'type','DAMAGE','pc',pc,'npc',n.id,'item',item.id));end if;
 end loop;
 return choices;
end $$;


