import test from 'node:test';
import assert from 'node:assert/strict';
import {projectKnowledge} from '../src/character-knowledge.js';
const roster=['guard','merchant','scout','captain','priest','smith','stranger'].map(id=>({id,campaign_id:'c'}));
const obs=(id,npcId,claimId,content,channel='visual',shareable=true)=>({id,campaign_id:'c',turn:1,npcId,claimId,content,channel,shareable});
const report=(id,turn,senderId,recipientId,sourceId,contactAllowed=true)=>({id,campaign_id:'c',turn,senderId,recipientId,sourceId,contactAllowed});
const observations=[
 obs('sight','guard','gate','Gate appears open'),
 obs('sound','scout','noise','Heard a metallic sound','audible'),
 obs('secret','guard','key','Private location','visual',false),
 obs('contrary','merchant','gate','Gate appears closed')
];
const reports=[
 report('relay1',2,'guard','merchant','sight'),
 report('relay2',3,'merchant','scout','relay1'),
 report('relay3',4,'scout','captain','relay2'),
 report('relay4',5,'captain','priest','relay3'),
 report('too-far',6,'priest','smith','relay4'),
 report('loop',4,'scout','guard','relay2'),
 report('duplicate-origin',4,'guard','scout','sight'),
 report('same-turn',2,'merchant','captain','relay1'),
 report('not-held',2,'merchant','smith','sight'),
 report('secret-leak',2,'guard','smith','secret'),
 report('no-contact',2,'guard','smith','sight',false),
 report('heard-report',3,'scout','smith','sound'),
 report('unknown',3,'guard','smith','missing')
];
const request={mode:'synthetic_fixture',campaignId:'c',throughTurn:6,roster,observations,reports};
test('knowledge provenance preserves sensory scope, contradictory claims, privacy and bounded relays',()=>{
 const original=structuredClone(request),r=projectKnowledge(request);
 assert.equal(r.kind,'knowledge_projection');
 const get=id=>r.records.find(k=>k.id===id);
 const why=id=>r.decisions.find(k=>k.id===id)?.reason;
 assert.equal(get('sight').kind,'firsthand_observation');
 assert.equal(get('relay4').kind,'reported_claim');
 assert.deepEqual(get('relay4').provenance,['guard','merchant','scout','captain','priest']);
 assert.equal(get('relay4').originId,'sight');
 assert.equal(get('relay4').hops,4);
 assert.equal(get('heard-report').originChannel,'audible');
 assert.equal(get('heard-report').content,'Heard a metallic sound');
 assert.equal(get('heard-report').kind,'reported_claim');
 assert.deepEqual(r.records.filter(x=>x.npcId==='merchant'&&x.claimId==='gate').map(x=>x.content),['Gate appears closed','Gate appears open']);
 assert.equal(why('too-far'),'bounded_relay');
 assert.equal(why('loop'),'bounded_relay');
 assert.equal(why('duplicate-origin'),'already_known_origin');
 assert.equal(why('same-turn'),'source_not_yet_available');
 assert.equal(why('not-held'),'source_not_held_by_sender');
 assert.equal(why('secret-leak'),'claim_not_shareable');
 assert.equal(why('no-contact'),'contact_not_allowed');
 assert.equal(why('unknown'),'source_not_held_by_sender');
 assert.ok(!r.records.some(x=>x.npcId==='stranger'));
 assert.ok(!r.records.some(x=>x.claimId==='key'&&x.npcId!=='guard'));
 assert.deepEqual(projectKnowledge({...request,observations:[...observations].reverse(),reports:[...reports].reverse()}),r);
 assert.deepEqual(projectKnowledge(JSON.parse(JSON.stringify(request))),r);
 assert.deepEqual(request,original);
});
test('knowledge rejects foreign, future, duplicate and non-synthetic sources',()=>{
 for(const bad of [
 {...request,mode:'committed_outcome_asserted'},
 {...request,throughTurn:4},
 {...request,roster:[...roster,{id:'foreign',campaign_id:'other'}]},
 {...request,reports:[...reports,reports[0]]},
 {...request,reports:[{...reports[0],campaign_id:'other'}]},
 {...request,observations:[{...observations[0],npcId:'unknown'}]}
 ])assert.equal(projectKnowledge(bad).kind,'unavailable');
});

test('indexed origin lookup preserves same-turn rejection, origin identity and separate recipients',()=>{
 const observations=[obs('one','guard','gate','Open'),obs('two','guard','gate','Open'),{...obs('future','scout','gate','Closed'),turn:5}];
 const reports=[
   report('a',2,'guard','merchant','one'),
   report('b',2,'guard','merchant','one'),
   report('c',2,'guard','merchant','two'),
   report('d',2,'merchant','scout','a'),
   report('e',3,'merchant','scout','a'),
   report('f',3,'guard','scout','one'),
   report('g',3,'guard','captain','one'),
   report('h',4,'scout','captain','future'),
   report('i',6,'scout','captain','future')
 ];
 const r=projectKnowledge({...request,observations,reports});
 assert.deepEqual(r.decisions,[
   {id:'a',kind:'reported'},{id:'b',kind:'excluded',reason:'already_known_origin'},
   {id:'c',kind:'reported'},{id:'d',kind:'excluded',reason:'source_not_yet_available'},
   {id:'e',kind:'reported'},{id:'f',kind:'excluded',reason:'already_known_origin'},
   {id:'g',kind:'reported'},{id:'h',kind:'excluded',reason:'source_not_yet_available'},
   {id:'i',kind:'reported'}
 ]);
 assert.deepEqual(r.records.filter(x=>x.npcId==='merchant').map(x=>x.originId),['one','two']);
 assert.deepEqual(projectKnowledge({...request,observations:[...observations].reverse(),reports:[...reports].reverse()}),r);
});
test('large scoped ledger accepts each unique origin once per recipient',()=>{
 const observations=Array.from({length:500},(_,i)=>obs('origin-'+i,'guard','gate','Open'));
 const reports=observations.flatMap((o,i)=>[
   report('first-'+i,2,'guard','merchant',o.id),report('repeat-'+i,3,'guard','merchant',o.id)
 ]);
 const r=projectKnowledge({...request,observations,reports});
 assert.equal(r.kind,'knowledge_projection');
 assert.equal(r.records.length,1000);
 assert.equal(r.decisions.filter(x=>x.kind==='reported').length,500);
 assert.equal(r.decisions.filter(x=>x.reason==='already_known_origin').length,500);
 assert.equal(r.records.filter(x=>x.npcId==='merchant').length,500);
});
