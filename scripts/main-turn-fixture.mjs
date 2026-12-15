import {randomUUID} from 'node:crypto';
export function mainTurnFixture(owner){
 const f={owner,campaign:randomUUID(),pc:randomUUID(),target:randomUUID(),witness:randomUUID(),absent:randomUUID(),unknown:randomUUID(),item:randomUUID(),npcItem:randomUUID(),session:randomUUID()};
 f.sql=`insert into public.campaigns(id,owner_id,title,world_state) values('${f.campaign}','${owner}','Existing campaign migration rehearsal','{"location":"Harbour","last_turn":1,"main_turn_rehearsal":true}');
 insert into public.campaign_entities(id,campaign_id,kind,name,state) values
 ('${f.pc}','${f.campaign}','PC','Traveller',jsonb_build_object('controlled_by','${owner}','status','ACTIVE')),
 ('${f.target}','${f.campaign}','NPC','Iona','{"location":"Harbour","status":"ACTIVE"}'),
 ('${f.witness}','${f.campaign}','NPC','Reed','{"location":"Harbour","status":"ACTIVE"}'),
 ('${f.absent}','${f.campaign}','NPC','Vale','{"location":"Archive","status":"ACTIVE"}'),
 ('${f.unknown}','${f.campaign}','NPC','Unknown location','{}');
 insert into public.character_stats(entity_id,campaign_id,hp,max_hp) values('${f.pc}','${f.campaign}',8,10),('${f.target}','${f.campaign}',4,10);
 insert into public.inventory_items(id,campaign_id,owner_entity_id,name,item_type,quantity) values
 ('${f.item}','${f.campaign}','${f.pc}','Medical supplies','CONSUMABLE',8),('${f.npcItem}','${f.campaign}','${f.target}','Chart','MISC',3);
 update public.inventory_items set state='{"heal_hp":2}' where id='${f.item}';
 insert into public.game_sessions(id,campaign_id,turn_count) values('${f.session}','${f.campaign}',1);
 insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content,metadata) values
 ('${f.session}','${f.campaign}',1,'PLAYER','Previously promised to help',jsonb_build_object('user_id','${owner}')),
 ('${f.session}','${f.campaign}',1,'GM','An earlier account without a witness roster.','{}');`;
 return f;
}
