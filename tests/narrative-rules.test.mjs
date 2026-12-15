import test from 'node:test';import assert from 'node:assert/strict';import{randomUUID}from'node:crypto';
import{createNarrativeState,applyNarrativeChoice,narrativeChoices,resolveGuardResponse,assertNarrativeState}from'../supabase/functions/_shared/narrative-rules.js';
import{deriveNpcIntent}from'../src/game-systems.js';
import{projectCharacterMemory}from'../src/character-memory.js';
const initial=()=>createNarrativeState({campaignId:randomUUID(),ownerId:randomUUID(),characterIds:[randomUUID(),randomUUID(),randomUUID()]});
const act=(s,c)=>applyNarrativeChoice(s,c,s.revision);
for(const [name,path,trust,fear]of[['aid',['aid_guard'],3,0],['harm',['sabotage_alarm'],-4,4],['kept promise',['promise_supplies','deliver_supplies'],3,0],['broken promise',['promise_supplies','break_promise'],-4,0]]){
 test(name+' commits the typed outcome only for its present target',()=>{
  let state=initial();const start=structuredClone(state);
  for(const c of path)state=act(state,c);
  assert.equal(state.characters[0].trust,trust);assert.equal(state.characters[0].fear,fear);
  assert.equal(state.characters[1].trust,0);assert.equal(state.characters[1].memories.length,path.length);
  assert.deepEqual(state.characters[2],start.characters[2]);
  const e=state.lastOutcome;
  const projected=projectCharacterMemory({mode:'committed_outcome_asserted',campaignId:state.campaignId,
    characters:start.characters.map(c=>({...c,campaign_id:state.campaignId})),
    events:[{id:'actual-rule-check',campaign_id:state.campaignId,turn_no:state.revision,player_id:state.ownerId,committedAsserted:true,
      outcome:e.text,outcomeReference:'resolved-choice',witness_ids:e.witnessIds,directed_effects:e.directedEffects}]});
  assert.equal(projected.kind,'projection');assert.equal(projected.relationshipUpdates[0].trust,trust);
 });
}
test('commitment alone is neutral and its fulfilment transfers a real resource exactly once',()=>{
 const s=act(initial(),'promise_supplies');assert.equal(s.characters[0].trust,0);assert.equal(s.supplies,3);
 const kept=act(s,'deliver_supplies');assert.equal(kept.supplies,2);assert.equal(kept.guardSupplies,1);
 assert.throws(()=>act(kept,'deliver_supplies'),/narrative_choice_unavailable/);
});
test('matched baseline and memory candidate produce a consequential route change',()=>{
 const help=act(initial(),'aid_guard'),harm=act(initial(),'sabotage_alarm');
 assert.equal(deriveNpcIntent({hp:10,agenda:'guard the Gatehouse',disposition:0},{threat_level:1}).intent,'patrol');
 assert.equal(resolveGuardResponse(help).effect,'open_shortcut');assert.equal(resolveGuardResponse(harm).intent,'refuse');
 const after=act(help,'request_help');assert.equal(after.shortcutOpen,true);assert.ok(narrativeChoices(after).some(x=>x.id==='take_shortcut'));
 const refused=act(harm,'request_help');assert.equal(refused.shortcutOpen,false);assert.ok(!narrativeChoices(refused).some(x=>x.id==='take_shortcut'));
});
test('no future or foreign recall, and inactive target cannot authorize an effect',()=>{
 const s=initial();s.characters[0].memories=[{campaignId:s.campaignId,npcId:s.characters[0].id,revision:1,text:'future'}];
 assert.throws(()=>assertNarrativeState(s),/invalid_character_state/);
 const other=initial();other.characters[0].status='MISSING';assert.throws(()=>act(other,'aid_guard'),/narrative_choice_unavailable/);
});
test('real victory, defeat and restart retain bounded historical memory',()=>{
 let s=initial();for(const c of ['aid_guard','request_help','take_shortcut','recover_key','return_gate','restore_seal'])s=act(s,c);
 assert.equal(s.status,'won');assert.equal(s.sealRestored,true);const trust=s.characters[0].trust;
 s=act(s,'restart');assert.equal(s.attempt,2);assert.equal(s.characters[0].trust,trust);assert.equal(s.sealRestored,false);
 for(let i=0;i<12;i++)s=act(s,'wait');assert.equal(s.status,'lost');assert.equal(s.characters[0].memories.length,6);
 assert.throws(()=>applyNarrativeChoice(s,'restart',0),/narrative_stale_revision/);
});
