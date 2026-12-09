/** Synthetic bounded world-clock/faction tick. No live writes or scheduled work.
 * Each faction may choose one action. Mutual trade conserves resources;
 * production and upkeep are explicit and finite. Policy inputs are fixtures.
 */
import {advanceWorldClock} from './game-systems.js';
export const FACTION_REVISION='bounded-faction-tick-v0.1.0';
const id=v=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v;
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const actions=new Set(['observe','produce','trade','ally']);
const pair=(a,b)=>JSON.stringify([a,b].sort(cmp));
export function advanceFactionTick({mode,campaignId,state,expectedRevision,minutes,policies}={}){
 const reject=reason=>({kind:'unavailable',revision:FACTION_REVISION,reason});
 if(mode!=='synthetic_fixture'||!id(campaignId)||!state||state.campaignId!==campaignId||
   !int(state.revision,0,Number.MAX_SAFE_INTEGER-1)||expectedRevision!==state.revision||
   !int(state.turn,0,Number.MAX_SAFE_INTEGER-1)||!int(minutes,1,60)||
   !state.clock||!int(state.clock.day,1,999998)||!int(state.clock.hour,0,23)||!int(state.clock.minute,0,59)||
   !Array.isArray(state.factions)||state.factions.length<1||state.factions.length>32||
   !Array.isArray(state.relations)||state.relations.length>496||
   !Array.isArray(policies)||policies.length!==state.factions.length)return reject('invalid_tick_contract');
 const fs=state.factions;
 if(fs.some(f=>!f||!id(f.id)||f.campaign_id!==campaignId||!int(f.capacity,1,100)||
    !int(f.supplies,0,f.capacity)||!int(f.goods,0,f.capacity))||
    new Set(fs.map(f=>f.id)).size!==fs.length)return reject('invalid_factions');
 const members=new Set(fs.map(f=>f.id));
 const rs=state.relations;
 if(rs.some(r=>!r||!members.has(r.a)||!members.has(r.b)||r.a===r.b||!int(r.score,-100,100))||
   new Set(rs.map(r=>pair(r.a,r.b))).size!==rs.length)return reject('invalid_relations');
 if(policies.some(p=>!p||!members.has(p.factionId)||!Array.isArray(p.allowedActions)||
   p.allowedActions.length>4||!p.allowedActions.every(a=>actions.has(a))||
   new Set(p.allowedActions).size!==p.allowedActions.length||
   !['survive','prosper','cooperate'].includes(p.objective)||
   (p.partnerId!==null&&(!members.has(p.partnerId)||p.partnerId===p.factionId)))||
   new Set(policies.map(p=>p.factionId)).size!==policies.length)return reject('invalid_policies');
 const factions=fs.map(f=>({id:f.id,campaign_id:campaignId,capacity:f.capacity,supplies:f.supplies,goods:f.goods})).sort((a,b)=>cmp(a.id,b.id));
 const byId=new Map(factions.map(f=>[f.id,f]));
 const relations=rs.map(r=>({a:[r.a,r.b].sort(cmp)[0],b:[r.a,r.b].sort(cmp)[1],score:r.score})).sort((a,b)=>cmp(pair(a.a,a.b),pair(b.a,b.b)));
 const rels=new Map(relations.map(r=>[pair(r.a,r.b),r]));
 const pol=new Map(policies.map(p=>[p.factionId,p]));
 const proposals=new Map(),events=[];
 // Exactly one upkeep unit per tick, never per arbitrary wall-clock interval.
 for(const f of factions){
   const used=Math.min(1,f.supplies);f.supplies-=used;
   events.push({kind:'upkeep',factionId:f.id,used,shortfall:1-used});
   const p=pol.get(f.id),other=byId.get(p.partnerId),relation=other&&rels.get(pair(f.id,other.id));
   const allow=a=>p.allowedActions.includes(a);
   let action=null;
   if((p.objective==='survive'||f.supplies<2)&&allow('produce')&&f.supplies<f.capacity)action='produce';
   else if(p.objective==='cooperate'&&allow('ally')&&relation&&relation.score>=20&&relation.score<100)action='ally';
   else if(p.objective==='prosper'&&allow('trade')&&other&&relation&&relation.score>=0)action='trade';
   else if(allow('observe'))action='observe';
   proposals.set(f.id,{action,partnerId:p.partnerId});
 }
 const processed=new Set();
 for(const f of factions){
   if(processed.has(f.id))continue;
   const p=proposals.get(f.id);
   if(p.action==='produce'){
     f.supplies++;events.push({kind:'produce',factionId:f.id,units:1});
   }else if(p.action==='ally'||p.action==='trade'){
     const other=byId.get(p.partnerId),q=proposals.get(p.partnerId);
     if(other&&q?.action===p.action&&q.partnerId===f.id&&!processed.has(other.id)){
       const r=rels.get(pair(f.id,other.id));
       if(p.action==='ally'){
         r.score=Math.min(100,r.score+2);events.push({kind:'cooperate',factions:[f.id,other.id],score:r.score});
       }else{
         // Symmetric partner exchange: canonical first faction gives goods,
         // second gives supplies, with both balances and capacities checked.
         if(f.goods>0&&other.supplies>0&&f.supplies<f.capacity&&other.goods<other.capacity){
           f.goods--;other.goods++;other.supplies--;f.supplies++;
           events.push({kind:'trade',fromGoods:f.id,fromSupplies:other.id,units:1});
         }else events.push({kind:'trade_blocked',factions:[f.id,other.id]});
       }
       processed.add(other.id);
     }else events.push({kind:'proposal_unmatched',factionId:f.id,action:p.action});
   }else events.push({kind:p.action==='observe'?'observe':'no_permitted_action',factionId:f.id});
   processed.add(f.id);
 }
 return {kind:'faction_tick',revision:FACTION_REVISION,mode,campaignId,previousRevision:state.revision,
   state:{campaignId,revision:state.revision+1,turn:state.turn+1,clock:advanceWorldClock(state.clock,minutes),factions,relations},events,
   limitation:'Synthetic tick only; no actual faction state, authorization, persistence, background execution or runtime integration.'};
}
