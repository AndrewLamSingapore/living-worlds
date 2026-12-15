import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
export async function verifyMainTurnAuth({url,key,actors,fixture:f,pass=console.log}){
 assert.ok(url==='https://wikcykvzeosaijizkakz.supabase.co'||/^http:\/\/127\.0\.0\.1:\d+$/.test(url));
 const request=async(role,body,origin='http://127.0.0.1:8767')=>{const r=await fetch(url+'/functions/v1/gm-turn',{method:'POST',signal:AbortSignal.timeout(30000),headers:{apikey:key,Authorization:'Bearer '+actors[role].token,'Content-Type':'application/json',Origin:origin},body:JSON.stringify(body)});return{status:r.status,data:await r.json()};};
 const good=async body=>{const r=await request('owner',body);assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
 const scope={campaign_id:f.campaign};let view=await good({...scope,operation:'PLAN'});assert.equal(view.turn_mismatch,false);assert.equal(view.active_combats,0);
 assert.equal((await request('outsider',{...scope,operation:'PLAN'})).status,403);
 assert.equal((await request('spectator',{...scope,operation:'ENROLL',expected_fingerprint:view.fingerprint})).status,403);
 await good({...scope,operation:'ENROLL',expected_fingerprint:view.fingerprint});
 const first=await good({...scope,operation:'READ'});assert.ok(first.actions.some(a=>a.id===`aid:${f.target}:${f.item}`));
 const denied=await request('owner',{...scope,operation:'READ'},'https://untrusted.example');assert.equal(denied.status,403);
 assert.equal((await request('owner',{...scope,action:'rest',expected_turn:1,client_request_id:randomUUID(),witnesses:[f.absent]})).status,400);
 const command={...scope,action:`aid:${f.target}:${f.item}`,expected_turn:1,client_request_id:randomUUID()},aid=await good(command);assert.equal(aid.turn,2);assert.equal(aid.witness_count,2);assert.equal(aid.effect,'aid');assert.deepEqual(await good(command),aid);
 assert.equal((await request('owner',{...command,action:'rest'})).status,409);
 assert.equal((await request('spectator',{...scope,action:'rest',expected_turn:2,client_request_id:randomUUID()})).status,403);
 const commands=['rest',`talk:${f.target}`].map(action=>({...scope,action,expected_turn:2,client_request_id:randomUUID()}));const race=await Promise.all(commands.map(c=>request('owner',c)));assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
 assert.equal((await good({...scope,operation:'READ'})).turn,3);
 pass('PASS main narrator genuine Auth → Edge → SQL: reviewed migration, witness scope, strict inputs, CORS, exact replay and concurrent ordering');
 return{command,aid};
}
