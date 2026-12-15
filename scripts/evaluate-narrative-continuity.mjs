/** Deterministic matched histories; deliberately no human-quality score. */
import assert from 'node:assert/strict';
import { createNarrativeState, applyNarrativeChoice, resolveGuardResponse } from '../supabase/functions/_shared/narrative-rules.js';
import { deriveNpcIntent } from '../src/game-systems.js';
const identity={campaignId:'11111111-1111-4111-8111-111111111111',ownerId:'22222222-2222-4222-8222-222222222222',
 characterIds:['33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555']};
const cases=[['help',['aid_guard'],3,'assist'],['harm',['sabotage_alarm'],-4,'refuse'],
 ['promise kept',['promise_supplies','deliver_supplies'],3,'assist'],['promise broken',['promise_supplies','break_promise'],-4,'refuse']];
const results=cases.map(([name,choices,trust,intent])=>{
 let state=createNarrativeState(identity);for(const choice of choices)state=applyNarrativeChoice(state,choice,state.revision);
 const baseline=deriveNpcIntent({hp:10,agenda:'guard the Gatehouse',disposition:0},{threat_level:1});
 const candidate=resolveGuardResponse(state);assert.equal(candidate.intent,intent);assert.equal(state.characters[0].trust,trust);
 assert.equal(state.characters[1].trust,0);assert.equal(state.characters[1].memories.length,choices.length);assert.equal(state.characters[2].memories.length,0);
 const next=applyNarrativeChoice(state,'request_help',state.revision);assert.equal(next.shortcutOpen,intent==='assist');
 return{name,baselineIntent:baseline.intent,candidateIntent:candidate.intent,guardTrust:trust,observerTrust:0,absentMemories:0,shortcutOpened:next.shortcutOpen};
});
console.log(JSON.stringify({rulesVersion:'ashen-narrative-v1',softwareCases:results,modelCalls:0,
 humanEvaluation:{participants:0,status:'not_run'},scope:'Fixed narrative rules and authored outcomes; not evidence of general NPC intelligence or independent player experience.'},null,2));
