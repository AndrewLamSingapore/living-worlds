import{randomUUID}from'node:crypto';import{mainTurnFixture}from'./main-turn-fixture.mjs';
/** Synthetic existing campaign; configuration is written only by the trusted test server. */
export function mainProgressionFixture(owner){
 const f={...mainTurnFixture(owner),outbound:randomUUID(),homebound:randomUUID(),lockedRoute:randomUUID(),quest:randomUUID(),reportQuest:randomUUID()};
 f.sql+=`
 update public.campaigns set title='The Archive Road — private playtest' where id='${f.campaign}';
 update public.character_stats set hp=20,max_hp=20,attack=10,armor=100 where entity_id='${f.pc}';
 insert into public.character_stats(entity_id,campaign_id,hp,max_hp,attack,armor) values('${f.absent}','${f.campaign}',5,5,2,10);
 insert into public.campaign_quests(id,campaign_id,title,objective) values
 ('${f.quest}','${f.campaign}','Clear the archive passage','{"text":"Travel to the Archive, defeat Vale, then complete this quest for 40 XP."}'),
 ('${f.reportQuest}','${f.campaign}','Report back at the harbour','{"text":"Return to the Harbour after clearing the archive passage. Reward: 10 XP."}');
 insert into public.quest_edges(campaign_id,from_quest_id,to_quest_id,edge_type) values('${f.campaign}','${f.quest}','${f.reportQuest}','REQUIRES');
 insert into private.main_turn_quest_rules(campaign_id,quest_id,required_scene,defeated_npc,reward_xp) values('${f.campaign}','${f.quest}','Archive','${f.absent}',40);
 insert into private.main_turn_quest_rules(campaign_id,quest_id,required_scene,reward_xp) values('${f.campaign}','${f.reportQuest}','Harbour',10);
 insert into private.main_turn_routes(campaign_id,id,from_scene,to_scene,minutes,required_quest) values
 ('${f.campaign}','${f.outbound}','Harbour','Archive',15,null),('${f.campaign}','${f.homebound}','Archive','Harbour',7,null),
 ('${f.campaign}','${f.lockedRoute}','Harbour','Citadel',12,'${f.quest}');`;
 return f;
}
