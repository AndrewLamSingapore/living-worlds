import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync('index.html','utf8');
const experience=fs.readFileSync('experience.js','utf8');
const atmosphere=fs.readFileSync('atmosphere.css','utf8');
assert.match(html,/experience\.js/);
assert.match(html,/atmosphere\.css/);
assert.match(html,/id="worldPreview"/);
assert.match(html,/id="peoplePresent"/);
assert.match(html,/data-world="ashen-gate"/);
assert.match(html,/data-world="neon-midnight"/);
assert.match(html,/data-world="last-expedition"/);
assert.match(experience,/AudioContext/);
assert.match(experience,/aria-pressed/);
assert.match(experience,/prefers-reduced-motion/);
assert.match(experience,/\(hover: hover\) and \(pointer: fine\)/);
assert.match(experience,/pointerType===['"]touch['"]/);
assert.match(experience,/ashen-gate/);
assert.match(experience,/neon-midnight/);
assert.match(experience,/last-expedition/);
assert.match(experience,/requestAnimationFrame/);
assert.match(experience,/updatePeoplePresent/);
assert.match(experience,/showModal/);
assert.match(experience,/visibilitychange/);
assert.match(atmosphere,/ashen-gate-cast\.webp/);
assert.match(atmosphere,/neon-midnight-cast\.webp/);
assert.match(atmosphere,/last-expedition-cast\.webp/);
assert.match(experience,/gameCharacterPortrait/);
assert.match(atmosphere,/has-portrait/);
assert.match(atmosphere,/prefers-reduced-motion/);
for(const asset of ['ashen-gate-cast.webp','neon-midnight-cast.webp','last-expedition-cast.webp']){
  const path=`assets/worlds/${asset}`;
  assert.equal(fs.existsSync(path),true,`missing atmosphere art: ${path}`);
  assert.ok(fs.statSync(path).size<350_000,`atmosphere art must stay mobile-friendly: ${path}`);
}
console.log('Atmosphere System V1: cinematic art, sound, motion, previews and Living Characters: PASS');

// Exercise the actual campaign and presence renderers without a hosted account.
const appSource=fs.readFileSync('app.js','utf8');
const start=appSource.indexOf('function render(c,x){');
const end=appSource.indexOf('function activeQuest(',start);
assert.ok(start>=0&&end>start);
const fields=new Map();
const field=id=>{if(!fields.has(id))fields.set(id,{});return fields.get(id);};
const fixture='<b>untrusted</b>';
const campaignContext=vm.createContext({
  $:field,document:{querySelectorAll:()=>[]},user:{id:'fixture'},role:'OWNER',
  cache:{entities:[{id:'fixture',kind:'PC',name:'Player',state:{needs:{hunger:fixture,fatigue:fixture}}}],stats:[],inventory:[],quests:[],edges:[],agendas:[],encounters:[],participants:[],members:[],rules:null,clock:null},
  characterVisual:()=>({hue:0,icon:''}),atomicCampaign:()=>false,manage:()=>true,play:()=>true,
  opts:()=>'',configureAttack:()=>{},esc:value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'),
});
vm.runInContext(appSource.slice(start,end)+';render({title:"Fixture",world_state:{}},{factions:[],memory:[],turns:[],checks:[]});',campaignContext);
assert.ok(fields.get('#entities').innerHTML.includes('Hunger &lt;b&gt;untrusted&lt;/b&gt;% · Fatigue &lt;b&gt;untrusted&lt;/b&gt;%'));
assert.ok(!fields.get('#entities').innerHTML.includes(fixture));
const node=()=>({children:[],style:{setProperty(){}},classList:{add(){}},setAttribute(){},append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},set innerHTML(value){throw Error('Unexpected markup assignment: '+value)}});
const present=node(),npc={querySelector:()=>({textContent:'< Test'}),querySelectorAll:()=>[]};
const presenceSourceStart=experience.indexOf('function characterIdentity(');
const presenceSourceEnd=experience.indexOf('const npcSource=',presenceSourceStart);
assert.ok(presenceSourceStart>=0&&presenceSourceEnd>presenceSourceStart);
const presenceContext=vm.createContext({document:{querySelector:selector=>selector==='#peoplePresent'?present:{querySelectorAll:()=>[npc]},createElement:node},window:{gameCharacterVisual:()=>({hue:0,initials:'<T'})}});
vm.runInContext(experience.slice(presenceSourceStart,presenceSourceEnd)+';updatePeoplePresent();',presenceContext);
assert.equal(present.children[0].children[0].children[0].textContent,'<T');
console.log('Campaign JSON values and presence initials remain text: PASS');
