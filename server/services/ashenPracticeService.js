/** Private Ashen fixture service. Authentication and database adapters must be
 * server-only. No public route, deployment configuration or live game authority.
 */
import {replayAshenPractice,playAshenPractice,describeAshenPractice,MAX_PRACTICE_TURNS,PRACTICE_COMMANDS,ASHEN_PRACTICE_REVISION} from '../../src/ashen-intelligence-practice.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const revision=v=>Number.isSafeInteger(v)&&v>=0&&v<=MAX_PRACTICE_TURNS;
const reply=(status,body)=>({status,body});
function reconstructed(campaignId,record){
 if(!record||!revision(record.revision)||!Array.isArray(record.journal)||record.journal.length!==record.revision)return null;
 const r=replayAshenPractice(record.journal);
 if(r.kind!=='practice')return null;
 return {campaignId,ruleRevision:ASHEN_PRACTICE_REVISION,revision:record.revision,journal:r.journal,view:describeAshenPractice(r)};
}
export function createAshenPracticeService({authenticate,load,commit}={}){
 if([authenticate,load,commit].some(f=>typeof f!=='function'))throw TypeError('trusted adapters required');
 return async ({authorization,body}={})=>{
  const token=typeof authorization==='string'&&authorization.length<=8192&&/^Bearer ([A-Za-z0-9._-]+)$/.exec(authorization);
  if(!token)return reply(401,{error:'authentication_required'});
  try{
   const actor=await authenticate(token[1]);
   if(!uuid(actor?.id))return reply(401,{error:'invalid_session'});
   const snapshot=body?.operation==='SNAPSHOT',action=body?.operation==='ACTION';
   if(!(snapshot||action)||!exact(body,snapshot?['operation','campaignId']:['operation','campaignId','requestId','expectedRevision','command'])||!uuid(body.campaignId)||
    (action&&(!uuid(body.requestId)||!revision(body.expectedRevision)||!PRACTICE_COMMANDS.includes(body.command))))return reply(400,{error:'invalid_request'});
   const request={...body,campaignId:body.campaignId.toLowerCase(),...(action?{requestId:body.requestId.toLowerCase()}:{})};
   const scope={actorId:actor.id.toLowerCase(),campaignId:request.campaignId};
   const loaded=await load({...scope,requestId:action?request.requestId:null});
   if(!loaded)return reply(403,{error:'campaign_not_authorized'});
   if(loaded.actorId!==scope.actorId||loaded.campaignId!==scope.campaignId)return reply(503,{error:'storage_scope_mismatch'});
   if(action&&loaded.replay){
    const r=loaded.replay;
    if(r.actorId!==scope.actorId||r.expectedRevision!==request.expectedRevision||r.command!==request.command)return reply(409,{error:'request_replay_conflict'});
    const restored=reconstructed(scope.campaignId,r.receipt);
    if(!restored||r.receipt.kind!=='committed'||r.receipt.requestId!==request.requestId||restored.revision!==request.expectedRevision+1||restored.journal.at(-1)!==request.command)return reply(503,{error:'invalid_receipt'});
    return reply(200,{...restored,requestId:request.requestId});
   }
   const current=reconstructed(scope.campaignId,loaded);
   if(!current)return reply(503,{error:'invalid_stored_journal'});
   if(snapshot)return reply(200,current);
   if(current.revision!==request.expectedRevision)return reply(409,{error:'stale_revision'});
   const next=playAshenPractice(current.journal,request.command);
   if(next.kind!=='practice')return reply(422,{error:'command_not_available'});
   const stored=await commit({...scope,requestId:request.requestId,expectedRevision:request.expectedRevision,command:request.command,prior:current.journal});
   if(stored?.kind==='denied')return reply(403,{error:'campaign_not_authorized'});
   if(stored?.kind==='conflict')return reply(409,{error:'commit_conflict'});
   if(stored?.kind==='invalid')return reply(422,{error:'command_not_available'});
   const view=reconstructed(scope.campaignId,stored);
   if(stored?.kind!=='committed'||!view||stored.requestId!==request.requestId||view.revision!==request.expectedRevision+1||JSON.stringify(view.journal)!==JSON.stringify(next.journal))return reply(503,{error:'invalid_receipt'});
   return reply(200,{...view,requestId:request.requestId});
  }catch{return reply(503,{error:'practice_service_unavailable'});}
 };
}
