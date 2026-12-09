/** Local fictional Ashen Gate intelligence practice, not hosted gameplay.
 * Fixed command vocabulary and replayable journal; no network or real campaign.
 */
import {advanceWorldSimulation} from './world-simulation.js';
export const ASHEN_PRACTICE_REVISION='ashen-intelligence-practice-v1';
export const MAX_PRACTICE_TURNS=64;
export const PRACTICE_COMMANDS=Object.freeze(['aid','harm','wait','report']);
const campaignId='ashen-intelligence-practice';
const character=(id,x,zone='gate',visualBlocked=false)=>({id,campaign_id:campaignId,status:'ACTIVE',hp:10,agenda:'guard the gate',disposition:49,temperament:'balanced',position:{zone,x,y:0},visualRange:5,audibleRange:8,minimumLight:20,visualBlocked,soundBlocked:false});
const faction=id=>({id,campaign_id:campaignId,capacity:10,supplies:5,goods:2});
const initial=()=>({mode:'synthetic_fixture',campaignId,playerId:'practice-player',turn:0,revision:0,threatLevel:1,
 characters:[character('guard',0),character('observer',2),character('merchant',6,'gate',true),character('absent',0,'market')],
 memories:[],relationships:[],receiptIds:[],observations:[],reports:[],
 factionState:{campaignId,turn:0,revision:0,clock:{day:1,hour:8,minute:0},factions:[faction('guild'),faction('watch')],relations:[{a:'guild',b:'watch',score:25}]}});
const policies=[{factionId:'guild',objective:'survive',partnerId:null,allowedActions:['produce']},{factionId:'watch',objective:'survive',partnerId:null,allowedActions:['produce']}];
function advance(state,command){
 const turn=state.turn+1;
 const action=['aid','harm'].includes(command)?{kind:command,targetId:'guard'}:null;
 // Reports can relay only the most recent unreported prior visual observation.
 const previous=[...state.observations].reverse().find(o=>o.npcId==='guard'&&o.channel==='visual'&&!state.reports.some(r=>r.sourceId===o.id&&r.recipientId==='merchant'));
 if(command==='report'&&!previous)return {kind:'unavailable',reason:'no_new_report'};
 const reports=command==='report'?[{id:'report-'+turn,campaign_id:campaignId,turn,senderId:'guard',recipientId:'merchant',sourceId:previous.id,contactAllowed:true}]:[];
 const latest=action?'turn-'+turn:[...state.observations].reverse().find(o=>o.npcId==='guard'&&o.channel==='visual')?.claimId;
 const characterPolicies=state.characters.map(c=>({npcId:c.id,allowedIntents:['observe','assist','patrol'],
  objectives:[{id:'protect',priority:5},{id:'routine',priority:5}],
  options:[{id:'assist',intent:'assist',objectiveId:'protect',risk:0,requires:[{claimId:latest??'no-event',content:'Aid delivered to guard',policy:'firsthand_visual'}]},
   {id:'patrol',intent:'patrol',objectiveId:'routine',risk:0,requires:[]}]}));
 return advanceWorldSimulation({state,expectedRevision:state.revision,minutes:10,action,reports,characterPolicies,factionPolicies:policies});
}
export function replayAshenPractice(journal=[]){
 if(!Array.isArray(journal)||journal.length>MAX_PRACTICE_TURNS||journal.some(c=>!PRACTICE_COMMANDS.includes(c)))return {kind:'unavailable',reason:'invalid_journal'};
 let state=initial(),evidence=null;
 for(const command of journal){
  const next=advance(state,command);
  if(next.kind!=='world_tick')return {kind:'unavailable',reason:next.reason};
  state=next.state;evidence=next.evidence;
 }
 return {kind:'practice',revision:ASHEN_PRACTICE_REVISION,journal:[...journal],state,evidence};
}
export function playAshenPractice(journal,command){
 if(!Array.isArray(journal)||!PRACTICE_COMMANDS.includes(command)||journal.length>=MAX_PRACTICE_TURNS)return {kind:'unavailable',reason:'invalid_command_or_limit'};
 return replayAshenPractice([...journal,command]);
}
export function describeAshenPractice(result){
 if(result?.kind!=='practice')return null;
 const {state,evidence}=result;
 return {turn:state.turn,clock:state.factionState.clock,remainingTurns:MAX_PRACTICE_TURNS-state.turn,
  characters:state.characters.map(c=>({id:c.id,trust:state.relationships.find(r=>r.npc_id===c.id)?.trust??0,
   witnessedEvents:state.memories.filter(m=>m.npc_id===c.id).length,
   knowledge:(evidence?.knowledgeRecords??[]).filter(k=>k.npcId===c.id).map(k=>({content:k.content,kind:k.kind,channel:k.originChannel,origin:k.originNpcId})),
   recommendedIntent:evidence?.decisions.find(d=>d.npcId===c.id)?.intent??null})),
  factionResources:state.factionState.factions.map(f=>({id:f.id,supplies:f.supplies,goods:f.goods}))};
}
