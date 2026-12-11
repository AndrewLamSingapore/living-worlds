import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {replayAshenPractice,playAshenPractice,describeAshenPractice} from '../src/ashen-intelligence-practice.js';
const lit=v=>"'"+String(v).replaceAll("'","''")+"'";
const uid=v=>lit(v)+'::uuid';
const json=v=>lit(JSON.stringify(v))+'::jsonb';
const read=(actor,campaign)=>'select character_memory_candidate.load_ashen('+[uid(actor),uid(campaign)].join(',')+');';
const write=(actor,campaign,request,rev,command,prior)=>'select character_memory_candidate.commit_ashen('+[uid(actor),uid(campaign),uid(request),rev,lit(command),json(prior)].join(',')+');';
export async function verifyAshenJournal({database,campaign,owner,outsider,sql,parallelSql,rejects,pass}){
 if(database!=='candidate')throw Error('disposable candidate required');
 sql(database,readFileSync(new URL('./fixtures/ashen-authoritative-journal.sql',import.meta.url),'utf8'));
 sql(database,'insert into character_memory_candidate.ashen_streams(campaign_id) values ('+uid(campaign)+');');
 const current=()=>JSON.parse(sql(database,read(owner,campaign)));
 const invoke=async(actor,request,command,snapshot=current())=>{
  const computed=playAshenPractice(snapshot.journal,command);
  if(computed.kind!=='practice')return {kind:'invalid'};
  return JSON.parse(await parallelSql(database,write(actor,campaign,request,snapshot.revision,command,snapshot.journal)));
 };
 assert.equal(sql(database,read(outsider,campaign)),'');
 rejects(database,'set local role authenticated; '+read(owner,campaign),/permission denied/);
 rejects(database,'set local role anon; select * from character_memory_candidate.ashen_streams;',/permission denied/);
 const zero=current();assert.deepEqual(zero,{revision:0,journal:[]});
 assert.equal((await invoke(owner,randomUUID(),'report',zero)).kind,'invalid');
 assert.equal((await invoke(outsider,randomUUID(),'aid',zero)).kind,'denied');
 const requests=[randomUUID(),randomUUID()];
 const race=await Promise.all([invoke(owner,requests[0],'aid',zero),invoke(owner,requests[1],'harm',zero)]);
 assert.equal(race.filter(r=>r.kind==='committed').length,1);
 assert.equal(race.filter(r=>r.kind==='conflict').length,1);
 const i=race.findIndex(r=>r.kind==='committed'),winner=race[i],command=i===0?'aid':'harm';
 assert.deepEqual(await invoke(owner,requests[i],command,zero),winner);
 assert.equal((await invoke(owner,requests[i],i===0?'harm':'aid',zero)).kind,'conflict');
 assert.equal(JSON.parse(sql(database,write(owner,campaign,randomUUID(),1,'wait',['wait']))).kind,'conflict');
 assert.deepEqual(current(),{revision:1,journal:[command]});
 const second=await invoke(owner,randomUUID(),'report');assert.equal(second.kind,'committed');
 const final=current();assert.deepEqual(final,{revision:2,journal:[command,'report']});
 const view=describeAshenPractice(replayAshenPractice(final.journal));
 assert.equal(view.characters.find(c=>c.id==='guard').trust,command==='aid'?3:-4);
 assert.equal(view.characters.find(c=>c.id==='absent').witnessedEvents,0);
 assert.ok(view.characters.find(c=>c.id==='merchant').knowledge.some(k=>k.kind==='reported_claim'));
 assert.equal(sql(database,'select count(*) from character_memory_candidate.ashen_requests;'),'2');
 pass('Ashen private journal: trusted command replay, campaign isolation, concurrent CAS and request idempotency');
 return {campaign,owner,outsider,final,view,winner,request:requests[i],command,zero};
}
export function verifyAshenJournalRestore({database,fixture,sql,rejects,pass}){
 if(database!=='recovered')throw Error('disposable restore required');
 const {campaign,owner,outsider,final,view,winner,request,command,zero}=fixture;
 const saved=JSON.parse(sql(database,read(owner,campaign)));
 assert.deepEqual(saved,final);assert.deepEqual(describeAshenPractice(replayAshenPractice(saved.journal)),view);
 assert.deepEqual(JSON.parse(sql(database,write(owner,campaign,request,zero.revision,command,zero.journal))),winner);
 assert.equal(sql(database,read(outsider,campaign)),'');
 rejects(database,'set local role authenticated; '+read(owner,campaign),/permission denied/);
 assert.equal(sql(database,'select count(*) from character_memory_candidate.ashen_requests;'),'2');
 pass('Ashen journal and exact request receipts survive restore and reconstruct character consequences');
}
