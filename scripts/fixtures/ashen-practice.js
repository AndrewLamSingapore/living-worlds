import {ASHEN_PRACTICE_REVISION,replayAshenPractice,playAshenPractice,describeAshenPractice} from '/src/ashen-intelligence-practice.js';
const KEY='living-worlds.ashen-intelligence.local.v1';
const $=id=>document.getElementById(id);
const buttons=[...document.querySelectorAll('[data-command]')];
let result=replayAshenPractice(),raw=null,blocked=false;
const status=message=>{$('status').textContent=message;};
const el=(tag,value)=>{const node=document.createElement(tag);node.textContent=value;return node;};
function render(){
 const v=describeAshenPractice(result);
 $('clock').textContent='Turn '+v.turn+' · Day '+v.clock.day+' '+String(v.clock.hour).padStart(2,'0')+':'+String(v.clock.minute).padStart(2,'0')+' · '+v.remainingTurns+' remaining';
 $('characters').replaceChildren(...v.characters.map(c=>{
  const a=document.createElement('article');
  a.append(el('h3',c.id),el('p','Trust: '+c.trust+' · Witnessed: '+c.witnessedEvents),el('p','Recommendation: '+(c.recommendedIntent??'none')));
  const list=document.createElement('ul');
  for(const k of c.knowledge.slice(-4))list.append(el('li',k.kind+' / '+k.channel+': '+k.content+' (origin '+k.origin+')'));
  if(!list.childElementCount)list.append(el('li','No acquired knowledge'));
  a.append(list);return a;
 }));
 $('factions').replaceChildren(...v.factionResources.map(f=>el('p',f.id+': supplies '+f.supplies+' · goods '+f.goods)));
 for(const button of buttons)button.disabled=blocked||v.remainingTurns===0;
 $('reset').disabled=location.hostname!=='127.0.0.1';
}
function restore(){
 try{
  raw=localStorage.getItem(KEY);
  if(raw!==null){
   if(raw.length>4096)throw Error('journal too large');
   const stored=JSON.parse(raw);
   if(!stored||stored.revision!==ASHEN_PRACTICE_REVISION||Object.keys(stored).some(k=>!['revision','journal'].includes(k))||!Array.isArray(stored.journal))throw Error('invalid save');
   const replay=replayAshenPractice(stored.journal);
   if(replay.kind!=='practice')throw Error('invalid history');
   result=replay;
  }
  status('Local journal ready. Turn '+result.state.turn+'.');
 }catch{
  blocked=true;status('Local save unavailable or invalid. Existing data preserved; reset explicitly to start over.');
 }
 render();
}
function save(next){
 try{
  if(localStorage.getItem(KEY)!==raw){blocked=true;status('Local journal changed in another tab. Reload before continuing.');render();return;}
  const value=JSON.stringify({revision:ASHEN_PRACTICE_REVISION,journal:next.journal});
  localStorage.setItem(KEY,value);
  raw=value;result=next;status('Saved locally. Turn '+result.state.turn+'.');render();
 }catch{blocked=true;status('Local save failed. Action not applied; reload to recover.');render();}
}
if(location.hostname!=='127.0.0.1'){
 blocked=true;status('This practice is available only on the loopback development server.');render();
}else{
 restore();
 for(const button of buttons)button.addEventListener('click',()=>{
  if(blocked)return;
  const next=playAshenPractice(result.journal,button.dataset.command);
  if(next.kind!=='practice'){status('Rejected: '+next.reason+'. No turn applied.');return;}
  save(next);
 });
 $('reset').addEventListener('click',()=>{
  if(!confirm('Discard this browser’s local practice journal?'))return;
  try{
   if(localStorage.getItem(KEY)!==raw){blocked=true;status('Local journal changed. Reload before resetting.');render();return;}
   localStorage.removeItem(KEY);raw=null;result=replayAshenPractice();blocked=false;status('Local practice reset. Turn 0.');render();
  }catch{blocked=true;status('Local reset failed.');render();}
 });
 window.addEventListener('storage',e=>{
  if(e.key===KEY||e.key===null){blocked=true;status('Local journal changed in another tab. Reload before continuing.');render();}
 });
}
