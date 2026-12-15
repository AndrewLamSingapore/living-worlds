import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
export async function verifyMainProgressionAuth({url,key,actors,fixture:f,pass=console.log}){
 assert.ok(url==='https://wikcykvzeosaijizkakz.supabase.co'||/^http:\/\/127\.0\.0\.1:\d+$/.test(url));
 const request=async(role,body)=>{const r=await fetch(url+'/functions/v1/gm-turn',{method:'POST',signal:AbortSignal.timeout(30000),headers:{apikey:key,Authorization:'Bearer '+actors[role].token,'Content-Type':'application/json',Origin:'http://127.0.0.1:8767'},body:JSON.stringify(body)});return{status:r.status,data:await r.json()};};
 const scope={campaign_id:f.campaign},good=async body=>{const r=await request('owner',body);assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const plan=await good({...scope,operation:'PLAN'});await good({...scope,operation:'ENROLL',expected_fingerprint:plan.fingerprint});
 let view=await good({...scope,operation:'READ'}),turn=view.turn;
 const body=action=>({...scope,action,expected_turn:turn,client_request_id:randomUUID()});
 assert.ok(!view.actions.some(a=>a.id===`travel:${f.lockedRoute}`));
 assert.equal((await request('owner',body(`attack:${f.absent}`))).status,422);
 assert.equal((await request('spectator',body(`travel:${f.outbound}`))).status,403);
 assert.equal((await request('outsider',{...scope,operation:'READ'})).status,403);
 const travelBody=body(`travel:${f.outbound}`),travel=await good(travelBody);assert.equal(travel.world_state.location,'Archive');assert.equal(travel.witness_count,2);assert.deepEqual(await good(travelBody),travel);turn=travel.turn;
 assert.equal((await request('owner',{...body(`attack:${f.absent}`),roll:20})).status,400);
 let won=false;
 for(let i=0;i<16;i++){
  const attackBody=body(`attack:${f.absent}`),fight=await good(attackBody);assert.ok(fight.resolution.actor_roll>=1&&fight.resolution.actor_roll<=20);assert.deepEqual(await good(attackBody),fight);turn=fight.turn;
  assert.equal(fight.witness_count,1);assert.ok(fight.resolution.hero_hp>0);
  if(fight.resolution.enemy_hp===0){won=true;break;}
  assert.ok(!fight.actions.some(a=>a.type==='TRAVEL'||a.type==='REST'));
 }
 assert.ok(won,'configured short duel must resolve');
 const rewards=await Promise.all([request('owner',body(`quest:${f.quest}`)),request('owner',body(`quest:${f.quest}`))]);assert.deepEqual(rewards.map(r=>r.status).sort(),[200,409]);const reward=rewards.find(r=>r.status===200).data;assert.equal(reward.resolution.reward_xp,40);turn=reward.turn;
 const back=await good(body(`travel:${f.homebound}`));turn=back.turn;assert.ok(back.actions.some(a=>a.id===`travel:${f.lockedRoute}`));
 const report=await good(body(`quest:${f.reportQuest}`));assert.equal(report.resolution.reward_xp,10);
 pass('PASS main progression real Auth/Edge: travel, remote attack denial, committed dice, exact combat replay, victory, single concurrent reward and prerequisite route unlock');
 return{turn:report.turn};
}
