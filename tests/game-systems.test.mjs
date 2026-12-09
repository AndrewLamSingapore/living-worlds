import {advanceFactionTick} from '../src/faction-evolution.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DEFAULT_RULESET,normalizeStats,resolveAttack,equipItem,advanceWorldClock,deriveNpcIntent,canManageCampaign,canPlayCampaign,canViewCampaign,validateQuestEdge} from '../src/game-systems.js';
assert.equal(DEFAULT_RULESET.dice,'d20');
assert.deepEqual(normalizeStats({hp:12,max_hp:10}).hp,12);
let hit=resolveAttack({attacker:{attack:5},defender:{hp:10,armor:12},roll:10,damageRoll:4});assert.equal(hit.hit,true);assert.equal(hit.defender_hp,6);
let miss=resolveAttack({attacker:{attack:50},defender:{hp:10,armor:1},roll:1,damageRoll:9});assert.equal(miss.hit,false);
let crit=resolveAttack({attacker:{attack:0},defender:{hp:20,armor:50},roll:20,damageRoll:4});assert.equal(crit.damage,8);
let eq=equipItem({inventory:[{id:'a',equipped_slot:'MAIN_HAND'},{id:'b'}],itemId:'b',slot:'MAIN_HAND'});assert.equal(eq.ok,true);assert.equal(eq.inventory.find(x=>x.id==='a').equipped_slot,null);assert.equal(eq.inventory.find(x=>x.id==='b').equipped_slot,'MAIN_HAND');
assert.deepEqual(advanceWorldClock({day:1,hour:23,minute:55},10),{day:2,hour:0,minute:5});
assert.equal(deriveNpcIntent({hp:5,disposition:-60},{threat_level:1}).intent,'confront');
assert.equal(canManageCampaign('GM'),true);assert.equal(canManageCampaign('PLAYER'),false);assert.equal(canPlayCampaign('PLAYER'),true);assert.equal(canViewCampaign('SPECTATOR'),true);
assert.equal(validateQuestEdge('a','b'),true);assert.equal(validateQuestEdge('a','a'),false);
const gmTurnSource=readFileSync(new URL('../supabase/functions/gm-turn/index.ts',import.meta.url),'utf8');
assert.doesNotMatch(gmTurnSource,/â€œ|â€|â€”|â€¢|Â·/u,'GM responses must not contain UTF-8 mojibake');
assert.ok(gmTurnSource.includes('· Scene ${progress.scene} · Beat'),'scene label must use normal separators');
console.log('Game Systems v2 contract: PASS');


// Bounded autonomous faction tick: fixture economics, no live state.
const faction=(id,supplies,goods)=>({id,campaign_id:'c',capacity:10,supplies,goods});
const factionState={campaignId:'c',revision:0,turn:0,clock:{day:1,hour:23,minute:55},
 factions:[faction('a',5,3),faction('b',5,1),faction('c',1,0)],
 relations:[{a:'a',b:'b',score:25}]};
const factionPolicy=(factionId,objective,partnerId,allowedActions)=>({factionId,objective,partnerId,allowedActions});
const factionPolicies=[factionPolicy('a','prosper','b',['trade','observe']),factionPolicy('b','prosper','a',['trade','observe']),factionPolicy('c','survive',null,['produce'])];
const tickInput={mode:'synthetic_fixture',campaignId:'c',state:factionState,expectedRevision:0,minutes:10,policies:factionPolicies};
const tickOriginal=structuredClone(tickInput);
const tick=advanceFactionTick(tickInput);
assert.equal(tick.kind,'faction_tick');
assert.deepEqual(tick.state.clock,{day:2,hour:0,minute:5});
assert.equal(tick.state.revision,1);assert.equal(tick.state.turn,1);
assert.deepEqual(tick.state.factions.map(f=>[f.id,f.supplies,f.goods]),[['a',5,2],['b',3,2],['c',1,0]]);
assert.equal(tick.events.filter(e=>e.kind==='trade').length,1);
assert.equal(tick.state.factions.reduce((sum,f)=>sum+f.goods,0),4);
assert.equal(tick.state.factions.reduce((sum,f)=>sum+f.supplies,0),9);
assert.deepEqual(tickInput,tickOriginal);
assert.deepEqual(advanceFactionTick({...tickInput,state:{...factionState,factions:[...factionState.factions].reverse()},policies:[...factionPolicies].reverse()}),tick);
assert.deepEqual(advanceFactionTick(JSON.parse(JSON.stringify(tickInput))),tick);
assert.equal(advanceFactionTick({...tickInput,state:tick.state}).kind,'unavailable');
assert.equal(advanceFactionTick({...tickInput,mode:'committed_outcome_asserted'}).kind,'unavailable');
assert.equal(advanceFactionTick({...tickInput,minutes:61}).kind,'unavailable');
assert.equal(advanceFactionTick({...tickInput,state:{...factionState,factions:[{...factionState.factions[0],campaign_id:'foreign'},...factionState.factions.slice(1)]}}).kind,'unavailable');
const unilateral=advanceFactionTick({...tickInput,policies:[factionPolicies[0],factionPolicy('b','prosper','a',['observe']),factionPolicies[2]]});
assert.equal(unilateral.events.filter(e=>e.kind==='trade').length,0);
assert.equal(unilateral.events.find(e=>e.kind==='proposal_unmatched').factionId,'a');
const cooperation=advanceFactionTick({...tickInput,policies:[factionPolicy('a','cooperate','b',['ally']),factionPolicy('b','cooperate','a',['ally']),factionPolicies[2]]});
assert.equal(cooperation.state.relations[0].score,27);
assert.equal(cooperation.events.filter(e=>e.kind==='cooperate').length,1);
const emptyStock=advanceFactionTick({...tickInput,state:{...factionState,factions:[faction('a',5,0),...factionState.factions.slice(1)]}});
assert.equal(emptyStock.events.filter(e=>e.kind==='trade').length,0);
assert.equal(emptyStock.events.filter(e=>e.kind==='trade_blocked').length,1);
const noAuthority=advanceFactionTick({...tickInput,policies:factionPolicies.map(p=>({...p,allowedActions:[]}))});
assert.equal(noAuthority.events.filter(e=>e.kind==='no_permitted_action').length,3);
const next=advanceFactionTick({...tickInput,state:tick.state,expectedRevision:1});
assert.equal(next.state.turn,2);
assert.ok(next.state.factions.every(f=>f.supplies>=0&&f.goods>=0&&f.supplies<=f.capacity&&f.goods<=f.capacity));
console.log('Bounded faction evolution: PASS');
