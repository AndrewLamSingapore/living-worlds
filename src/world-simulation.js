/** Unified synthetic world cycle. This is a pure candidate, not a production
 * transaction or gameplay API. Inputs and saved states must be trusted fixtures.
 * No external I/O, automatic execution of NPC recommendations or wall-clock jobs.
 */
import {resolvePerception} from './character-perception.js';
import {projectCharacterMemory} from './character-memory.js';
import {projectKnowledge} from './character-knowledge.js';
import {decideCharacterAction} from './character-decisions.js';
import {advanceFactionTick} from './faction-evolution.js';
export const WORLD_SIMULATION_REVISION='unified-world-fixture-v0.1.0';
const id=v=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v;
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const mode='synthetic_fixture';
const relKey=r=>JSON.stringify([r.npc_id,r.target_type,r.target_id]);
export function advanceWorldSimulation({state,expectedRevision,minutes,action=null,reports=[],characterPolicies,factionPolicies}={}){
 const reject=reason=>({kind:'unavailable',revision:WORLD_SIMULATION_REVISION,reason});
 if(!state||state.mode!==mode||!id(state.campaignId)||!id(state.playerId)||
   !integer(state.revision,0,Number.MAX_SAFE_INTEGER-2)||state.revision!==expectedRevision||
   state.turn!==state.revision||state.factionState?.revision!==state.revision||
   state.factionState?.turn!==state.turn||!Array.isArray(state.characters)||state.characters.length>32||
   !Array.isArray(state.memories)||state.memories.length>1000||!Array.isArray(state.relationships)||
   !Array.isArray(state.receiptIds)||!Array.isArray(state.observations)||!Array.isArray(state.reports)||
   !Array.isArray(reports)||reports.length>32||!Array.isArray(characterPolicies)||
   characterPolicies.length!==state.characters.length)return reject('invalid_world_snapshot');
 const {campaignId,playerId}=state,turn=state.turn+1;
 const chars=state.characters;
 if(chars.some(c=>!c||!id(c.id)||c.campaign_id!==campaignId)||
   new Set(chars.map(c=>c.id)).size!==chars.length||
   characterPolicies.some(p=>!p||!chars.some(c=>c.id===p.npcId))||
   new Set(characterPolicies.map(p=>p.npcId)).size!==chars.length)return reject('invalid_character_policies');
 const roster=chars.map(c=>({id:c.id,campaign_id:campaignId}));
 const observations=[...state.observations],events=[];
 let perception=null;
 // Rules for this one explicit fixture action, not free-form player narration.
 if(action!==null){
   if(!action||!['aid','harm'].includes(action.kind)||Object.keys(action).some(k=>!['kind','targetId'].includes(k)))
     return reject('unsupported_fixture_action');
   const target=chars.find(c=>c.id===action.targetId);
   if(!target||target.status!=='ACTIVE')return reject('invalid_action_target');
   const eventId='turn-'+turn;
   if(state.receiptIds.includes(eventId))return reject('duplicate_outcome');
   perception=resolvePerception({mode,campaignId,turn,event:{id:eventId,campaign_id:campaignId,turn_no:turn,
     position:target.position,visualRange:5,audibleRange:8,light:40},
     observers:chars.map(c=>({...c,snapshot_turn:turn}))});
   if(perception.kind!=='perception'||!perception.visualWitnessIds.includes(target.id))return reject('unqualified_target_perception');
   const outcome=(action.kind==='aid'?'Aid delivered to ':'Harm inflicted on ')+target.id;
   events.push({id:eventId,campaign_id:campaignId,turn_no:turn,player_id:playerId,committedAsserted:true,
     outcome,outcomeReference:eventId,witness_ids:perception.visualWitnessIds,directed_effects:[{npc_id:target.id,kind:action.kind}]});
   for(const e of perception.evidence){
     const visual=e.channels.includes('visual');
     observations.push({id:eventId+':'+e.npcId,campaign_id:campaignId,turn,npcId:e.npcId,
       claimId:eventId,content:visual?outcome:'Heard activity nearby',channel:visual?'visual':'audible',shareable:true});
   }
 }
 const memory=projectCharacterMemory({mode,campaignId,characters:chars,events,
   relationships:state.relationships,priorReceiptIds:state.receiptIds});
 if(memory.kind!=='projection'||memory.receiptIds.length!==events.length)return reject('memory_projection_rejected');
 const memories=[...state.memories,...memory.memories];
 if(memories.length>1000)return reject('memory_capacity_exceeded');
 const relationMap=new Map(state.relationships.map(r=>[relKey(r),r]));
 for(const r of memory.relationshipUpdates)relationMap.set(relKey(r),r);
 const relationships=[...relationMap.values()].sort((a,b)=>cmp(relKey(a),relKey(b)));
 if(reports.some(r=>!r||r.turn!==turn||r.campaign_id!==campaignId))return reject('report_turn_mismatch');
 const allReports=[...state.reports,...reports];
 const knowledgeInput={mode,campaignId,throughTurn:turn,roster,observations,reports:allReports};
 const knowledge=projectKnowledge(knowledgeInput);
 if(knowledge.kind!=='knowledge_projection'||knowledge.decisions.some(d=>d.kind!=='reported'))return reject('knowledge_projection_rejected');
 const decisions=[];
 for(const p of [...characterPolicies].sort((a,b)=>cmp(a.npcId,b.npcId))){
   const npc=chars.find(c=>c.id===p.npcId);
   const d=decideCharacterAction({adaptation:{mode,campaignId,npc,playerId,atTurn:turn+1,world:{threat_level:state.threatLevel},
      memories,relationships,allowedIntents:p.allowedIntents},knowledge:knowledgeInput,
      objectiveSnapshot:{campaignId,npcId:npc.id,atTurn:turn+1,objectives:p.objectives},options:p.options});
   if(d.kind!=='decision')return reject('character_decision_rejected');
   decisions.push({npcId:npc.id,intent:d.intent,optionId:d.optionId,evidenceIds:d.evidenceIds});
 }
 const factions=advanceFactionTick({mode,campaignId,state:state.factionState,expectedRevision,minutes,policies:factionPolicies});
 if(factions.kind!=='faction_tick')return reject('faction_tick_rejected');
 // All stages succeed before constructing a new state; no mutation or partial write.
 return {kind:'world_tick',revision:WORLD_SIMULATION_REVISION,
   state:{...state,turn,revision:turn,memories,relationships,receiptIds:[...state.receiptIds,...memory.receiptIds],
     observations,reports:allReports,factionState:factions.state},
   evidence:{perception,projectedReceipts:memory.receiptIds,knowledgeRecords:knowledge.records,decisions,factionEvents:factions.events},
   limitation:'Synthetic orchestration only; decisions are recommendations. Durable transactions, authorized snapshots, real rule resolution and gameplay integration remain separate gates.'};
}
