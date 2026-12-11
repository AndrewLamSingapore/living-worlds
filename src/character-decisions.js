/** Synthetic decision candidate. Reuses memory adaptation and knowledge provenance.
 * The caller must eventually supply authoritative snapshots and rule-approved options.
 * This function never executes actions or interprets prose as instructions.
 */
import {recommendCharacterIntent} from './character-adaptation.js';
import {projectKnowledge} from './character-knowledge.js';
export const DECISION_REVISION='bounded-character-decisions-v0.1.0';
const id=v=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v;
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const intents=new Set(['observe','assist','trade','patrol','confront']);
const evidencePolicies=new Set(['firsthand_visual','firsthand_audible','reported_or_firsthand_visual','reported_or_firsthand_audible']);
export function decideCharacterAction({adaptation,knowledge,objectiveSnapshot,options}={}){
 const reject=reason=>({kind:'unavailable',revision:DECISION_REVISION,reason});
 if(!adaptation||adaptation.mode!=='synthetic_fixture'||!adaptation.npc||
   !integer(adaptation.atTurn,2,Number.MAX_SAFE_INTEGER)||!knowledge||
   knowledge.mode!=='synthetic_fixture'||knowledge.campaignId!==adaptation.campaignId||
   knowledge.throughTurn!==adaptation.atTurn-1||!objectiveSnapshot||
   objectiveSnapshot.campaignId!==adaptation.campaignId||objectiveSnapshot.npcId!==adaptation.npc.id||
   objectiveSnapshot.atTurn!==adaptation.atTurn||!Array.isArray(objectiveSnapshot.objectives)||
   objectiveSnapshot.objectives.length>32||!Array.isArray(options)||options.length>64)return reject('invalid_decision_contract');
 const objectives=objectiveSnapshot.objectives;
 if(objectives.some(o=>!o||!id(o.id)||!integer(o.priority,0,10))||
   new Set(objectives.map(o=>o.id)).size!==objectives.length)return reject('invalid_objectives');
 const priorities=new Map(objectives.map(o=>[o.id,o.priority]));
 if(options.some(o=>!o||!id(o.id)||!intents.has(o.intent)||!priorities.has(o.objectiveId)||
   !integer(o.risk,0,10)||!Array.isArray(o.requires)||o.requires.length>8||
   o.requires.some(q=>!q||!id(q.claimId)||typeof q.content!=='string'||q.content.trim().length===0||
     q.content.length>500||!evidencePolicies.has(q.policy)))||
   new Set(options.map(o=>o.id)).size!==options.length)return reject('invalid_options');
 const baseline=recommendCharacterIntent(adaptation);
 if(baseline.kind!=='recommendation')return reject('adaptation_unavailable');
 if(baseline.intent==='inactive')return {kind:'decision',revision:DECISION_REVISION,intent:'inactive',optionId:null,evidenceIds:[]};
 const ledger=projectKnowledge(knowledge);
 if(ledger.kind!=='knowledge_projection'||!knowledge.roster.some(n=>n.id===adaptation.npc.id))return reject('knowledge_unavailable');
 const own=ledger.records.filter(k=>k.npcId===adaptation.npc.id);
 const considered=[],eligible=[];
 for(const o of [...options].sort((a,b)=>cmp(a.id,b.id))){
   const exclude=reason=>considered.push({id:o.id,kind:'excluded',reason});
   if(!adaptation.allowedIntents.includes(o.intent)){exclude('intent_not_permitted');continue;}
   // Preserve existing cautious high-fear adaptation, not merely its score.
   if(baseline.reasons.includes('cautious_high_fear')&&o.intent!=='observe'){exclude('fear_constraint');continue;}
   const evidenceIds=new Set();
   let reason=null;
   for(const q of o.requires){
     const channel=q.policy.endsWith('visual')?'visual':'audible';
     const claims=own.filter(k=>k.claimId===q.claimId&&k.originChannel===channel&&
       (q.policy.startsWith('reported_or_')||k.kind==='firsthand_observation'));
     // Different sensory modalities do not contradict each other merely because
     // their descriptions differ. Only evidence admitted by this requirement
     // can support or contradict its exact typed claim.
     if(claims.some(k=>k.content!==q.content)){reason='conflicting_claim';break;}
     const match=claims.find(k=>k.content===q.content);
     if(!match){reason='insufficient_scoped_evidence';break;}
     evidenceIds.add(match.id);
   }
   if(reason){exclude(reason);continue;}
   const score=priorities.get(o.objectiveId)*10-o.risk*2+(baseline.intent===o.intent?5:0);
   considered.push({id:o.id,kind:'eligible',score});
   eligible.push({id:o.id,intent:o.intent,score,evidenceIds:[...evidenceIds].sort(cmp)});
 }
 eligible.sort((a,b)=>b.score-a.score||cmp(a.id,b.id));
 const chosen=eligible[0];
 return {kind:'decision',revision:DECISION_REVISION,campaignId:adaptation.campaignId,npcId:adaptation.npc.id,
   atTurn:adaptation.atTurn,intent:chosen?.intent??null,optionId:chosen?.id??null,evidenceIds:chosen?.evidenceIds??[],
   considered,limitation:'Synthetic option ranking only. No action execution, truth adjudication, or production authorization.'};
}
