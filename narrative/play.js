import { createNarrativeClient } from '../src/narrative/client.js';
export async function startNarrativePlay(doc, dependencies) {
  const game=createNarrativeClient(dependencies), status=doc.getElementById('status');
  const buttons=['start','refresh','retry'].map(id=>doc.getElementById(id));
  let working=false;
  const messages={not_authenticated:'Your guest session is unavailable. Reopen this page in the browser where you started.',
    narrative_forbidden:'This account cannot play this campaign.',network_uncertain:'The connection is uncertain. Retry the pending action before choosing another.',
    narrative_stale_revision:'Another request advanced the adventure. The latest saved state has been loaded.',
    pending_request_needs_resolution:'Retry the pending action before making another choice.'};
  function render() {
    const view=game.view;
    buttons[0].hidden=!!view;buttons[0].disabled=working;
    buttons[1].disabled=working||!view;buttons[2].hidden=!game.pending();buttons[2].disabled=working;
    if(!view)return;
    doc.getElementById('resumeHint').hidden=view.turn!==1;
    const won=view.status==='won', lost=view.status==='lost';
    doc.getElementById('goal').textContent=won?'You restored the Gatehouse seal.':lost?'Time ran out before the seal was restored.':'Restore the Gatehouse seal within 12 turns.';
    const keyStep=doc.getElementById('keyStep'), sealStep=doc.getElementById('sealStep');
    keyStep.textContent=view.wardKey?'Archive key recovered':'Recover the archive key';
    sealStep.textContent=won?'Seal restored':'Restore the seal with 1 supply';
    for(const [step,done,current] of [[keyStep,view.wardKey,!view.wardKey],[sealStep,won,view.wardKey]]){
      step.dataset.done=String(done);
      if(current && !won && !lost) step.setAttribute('aria-current','step');
      else step.removeAttribute('aria-current');
    }
    const next=doc.getElementById('nextGoal');
    next.hidden=won || lost;
    if(!next.hidden){
      if(!view.supplies) next.textContent='You have no supplies left to restore the seal this attempt.';
      else if(view.wardKey) next.textContent=view.location==='gatehouse'?'Use the key and 1 supply here at the gate.':'Bring the key back to the Gatehouse.';
      else if(view.location==='archive') next.textContent='Take the ward key from its broken case.';
      else if(view.location==='market') next.textContent='Follow the market road to the archive.';
      else next.textContent=view.shortcutOpen?'Mara’s shortcut now leads straight to the archive.':'Reach the archive. Keep 1 supply for the seal.';
    }
    doc.getElementById('story').textContent=view.turn===0 && !view.lastOutcome
      ? 'Mara holds her injured arm against her chest. Ivo stands watch beside her. You have supplies to spare, but the archive key is still out there.'
      : view.narrative;
    doc.getElementById('progress').textContent=`${view.attempt>1?`Attempt ${view.attempt} · `:''}Turn ${view.turn} of 12 · ${view.supplies} supplies · ${view.status==='won'?'Seal restored':view.status==='lost'?'Time ran out':view.location.replaceAll('_',' ')}`;
    const choices=view.choices.map(choice=>{const button=doc.createElement('button');button.textContent=choice.id==='aid_guard'?'Treat Mara’s arm (1 supply)':choice.label;button.dataset.choice=choice.id;
      button.disabled=working||!!game.pending();button.addEventListener('click',()=>run(()=>game.act(choice.id)));return button;});
    doc.getElementById('choices').replaceChildren(...choices);
    const cards=view.characters.map(character=>{
      const card=doc.createElement('article'),heading=doc.createElement('h3'),relation=doc.createElement('p'),memory=doc.createElement('p');
      heading.textContent=character.name;relation.textContent=`Trust ${character.trust>0?'+':''}${character.trust} · ${character.region===view.location?'Here':'Elsewhere'}`;
      memory.textContent=character.memories.at(-1)?.text||'No memories yet.';
      card.append(heading,relation,memory);return card;
    });
    doc.getElementById('memories').replaceChildren(...cards);
    doc.getElementById('promise').hidden=!view.promise;
    doc.getElementById('promise').textContent=view.promise?`Promise: one defence supply · ${view.promise.status.toLowerCase()}`:'No outstanding promise.';
  }
  async function run(task,message) {
    if(working)return;working=true;render();status.textContent='Saving your choice…';
    let saved=false;
    try{await task();saved=true;status.textContent=message ?? `Turn ${game.view.turn} saved.`;}catch(error){status.textContent=messages[error.code]||'The action was not saved. Refresh or retry the pending action.';}
    finally{working=false;render();}
    if(saved && !message) doc.getElementById('story').focus();
  }
  buttons[0].addEventListener('click',()=>run(()=>game.start(),'Adventure started.'));
  buttons[1].addEventListener('click',()=>run(()=>game.refresh(),'Saved adventure loaded.'));
  buttons[2].addEventListener('click',()=>run(()=>game.retry(),'Pending action recovered.'));
  try{buttons[0].disabled=true;await game.connect();if(dependencies.autoStart && !game.view) { await run(()=>game.start(),'Adventure started.');return game; }status.textContent=game.view?'Saved adventure loaded.':'Choose Start adventure to begin.';render();}
  catch(error){status.textContent=messages[error.code]||'The adventure could not connect. Reload to try again.';buttons[0].disabled=true;}
  return game;
}
