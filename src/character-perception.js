/** Deterministic perception candidate. Inputs are hypothetical server snapshots,
 * never browser claims or narration. No runtime integration or state mutation.
 * A hearing-only observation must not disclose the full outcome transcript.
 */
export const PERCEPTION_REVISION='bounded-perception-v0.1.0';
const id=v=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v;
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const validPoint=p=>p&&id(p.zone)&&int(p.x,-1000,1000)&&int(p.y,-1000,1000);
const statuses=new Set(['ACTIVE','INCAPACITATED','MISSING','DEAD','DEPARTED']);
export function resolvePerception({mode,campaignId,turn,event,observers}={}){
 const reject=reason=>({kind:'unavailable',revision:PERCEPTION_REVISION,reason});
 if(mode!=='synthetic_fixture'||!id(campaignId)||!int(turn,1,Number.MAX_SAFE_INTEGER)||
   !event||!id(event.id)||event.campaign_id!==campaignId||event.turn_no!==turn||
   !validPoint(event.position)||!int(event.visualRange,0,100)||!int(event.audibleRange,0,100)||
   !int(event.light,0,100)||!Array.isArray(observers)||observers.length>200)return reject('invalid_perception_contract');
 if(observers.some(o=>!o||!id(o.id)||o.campaign_id!==campaignId||o.snapshot_turn!==turn||
   !statuses.has(o.status)||!validPoint(o.position)||!int(o.visualRange,0,100)||
   !int(o.audibleRange,0,100)||!int(o.minimumLight,0,100)||
   typeof o.visualBlocked!=='boolean'||typeof o.soundBlocked!=='boolean')||
   new Set(observers.map(o=>o.id)).size!==observers.length)return reject('invalid_historical_roster');
 const evidence=[];
 for(const o of observers){
   if(o.status!=='ACTIVE'||o.position.zone!==event.position.zone)continue;
   const distance=Math.abs(o.position.x-event.position.x)+Math.abs(o.position.y-event.position.y);
   const visual=!o.visualBlocked&&event.visualRange>0&&o.visualRange>0&&
      distance<=Math.min(o.visualRange,event.visualRange)&&event.light>=o.minimumLight;
   const audible=!o.soundBlocked&&event.audibleRange>0&&o.audibleRange>0&&distance<=Math.min(o.audibleRange,event.audibleRange);
   if(visual||audible)evidence.push({npcId:o.id,channels:[...(visual?['visual']:[]),...(audible?['audible']:[])],distance});
 }
 evidence.sort((a,b)=>a.npcId<b.npcId?-1:a.npcId>b.npcId?1:0);
 return {kind:'perception',revision:PERCEPTION_REVISION,mode,campaignId,turn,eventId:event.id,evidence,
   visualWitnessIds:evidence.filter(x=>x.channels.includes('visual')).map(x=>x.npcId),
   audibleOnlyIds:evidence.filter(x=>!x.channels.includes('visual')).map(x=>x.npcId),
   limitation:'Hypothetical bounded spatial model. Visual observation is not proof of complete outcome knowledge; auditory-only evidence cannot authorize full event memory. Trusted historical position, occlusion, sensory content and outcome validation remain required.'};
}
