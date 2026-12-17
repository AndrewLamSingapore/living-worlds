/** Offline knowledge ledger candidate. All observations and contacts are
 * synthetic fixtures; no authentication, world authority or persistence.
 * Claims describe what was perceived or reported, not objective truth.
 */
export const KNOWLEDGE_REVISION='bounded-knowledge-v0.1.0';
const id=v=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v;
const turn=v=>Number.isSafeInteger(v)&&v>0;
const text=v=>typeof v==='string'&&v.trim().length>0&&v.length<=500;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const maxHops=4;
export function projectKnowledge({mode,campaignId,throughTurn,roster,observations,reports}={}){
 const reject=reason=>({kind:'unavailable',revision:KNOWLEDGE_REVISION,reason});
 if(mode!=='synthetic_fixture'||!id(campaignId)||!turn(throughTurn)||
   !Array.isArray(roster)||roster.length>200||!Array.isArray(observations)||observations.length>1000||
   !Array.isArray(reports)||reports.length>1000)return reject('invalid_knowledge_contract');
 if(roster.some(n=>!n||!id(n.id)||n.campaign_id!==campaignId)||new Set(roster.map(n=>n.id)).size!==roster.length)return reject('invalid_roster');
 const members=new Set(roster.map(n=>n.id));
 const scope=x=>x&&id(x.id)&&x.campaign_id===campaignId&&turn(x.turn)&&x.turn<=throughTurn;
 if(observations.some(o=>!scope(o)||!members.has(o.npcId)||!id(o.claimId)||!text(o.content)||
   !['visual','audible'].includes(o.channel)||typeof o.shareable!=='boolean')||
   reports.some(r=>!scope(r)||!members.has(r.senderId)||!members.has(r.recipientId)||
     r.senderId===r.recipientId||!id(r.sourceId)||typeof r.contactAllowed!=='boolean'))return reject('invalid_scoped_evidence');
 const ids=[...observations,...reports].map(x=>x.id);
 if(new Set(ids).size!==ids.length)return reject('duplicate_evidence_id');
 const ledger=new Map(), decisions=[];
 // Index learned origin by recipient, only for this projection. Keep the
 // original learned-turn boundary, including observations loaded out of order.
 const learned=new Map();
 function remember(record){
   ledger.set(record.id,record);
   let origins=learned.get(record.npcId);
   if(!origins){origins=new Map();learned.set(record.npcId,origins);}
   const previous=origins.get(record.originId);
   if(previous===undefined||record.learnedTurn<previous)origins.set(record.originId,record.learnedTurn);
 }
 for(const o of [...observations].sort((a,b)=>a.turn-b.turn||cmp(a.id,b.id))){
   remember({id:o.id,npcId:o.npcId,claimId:o.claimId,content:o.content,learnedTurn:o.turn,
     originId:o.id,originNpcId:o.npcId,originTurn:o.turn,originChannel:o.channel,sourceId:null,
     provenance:[o.npcId],hops:0,kind:'firsthand_observation',shareable:o.shareable});
 }
 for(const r of [...reports].sort((a,b)=>a.turn-b.turn||cmp(a.id,b.id))){
   const exclude=reason=>decisions.push({id:r.id,kind:'excluded',reason});
   const s=ledger.get(r.sourceId);
   if(!r.contactAllowed){exclude('contact_not_allowed');continue;}
   if(!s||s.npcId!==r.senderId){exclude('source_not_held_by_sender');continue;}
   if(s.learnedTurn>=r.turn){exclude('source_not_yet_available');continue;}
   if(!s.shareable){exclude('claim_not_shareable');continue;}
   if(s.hops>=maxHops||s.provenance.includes(r.recipientId)){exclude('bounded_relay');continue;}
   const knownTurn=learned.get(r.recipientId)?.get(s.originId);
   if(knownTurn!==undefined&&knownTurn<=r.turn){
     exclude('already_known_origin');continue;
   }
   remember({...s,id:r.id,npcId:r.recipientId,learnedTurn:r.turn,sourceId:s.id,
     provenance:[...s.provenance,r.recipientId],hops:s.hops+1,kind:'reported_claim'});
   decisions.push({id:r.id,kind:'reported'});
 }
 const records=[...ledger.values()].sort((a,b)=>a.learnedTurn-b.learnedTurn||cmp(a.id,b.id));
 return {kind:'knowledge_projection',revision:KNOWLEDGE_REVISION,mode,campaignId,throughTurn,records,decisions,
   limitation:'Synthetic claims and allowed contacts only. No inferred truth, automatic relationship changes, full transcript disclosure or production writes.'};
}
