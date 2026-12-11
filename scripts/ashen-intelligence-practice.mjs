import {createInterface} from 'node:readline/promises';
import {stdin,stdout} from 'node:process';
import {replayAshenPractice,playAshenPractice,describeAshenPractice} from '../src/ashen-intelligence-practice.js';
const rl=createInterface({input:stdin,output:stdout});
let result=replayAshenPractice();
const help='Commands: aid | harm | wait | report | status | journal | replay <JSON array> | reset | quit';
function show(){
 const view=describeAshenPractice(result);
 console.log('Turn '+view.turn+' · Day '+view.clock.day+' '+String(view.clock.hour).padStart(2,'0')+':'+String(view.clock.minute).padStart(2,'0'));
 for(const c of view.characters){
  console.log(c.id+': trust '+c.trust+', witnessed '+c.witnessedEvents+', recommended '+(c.recommendedIntent??'none'));
  for(const k of c.knowledge.slice(-3))console.log('  '+k.kind+' / '+k.channel+': '+k.content+' (origin '+k.origin+')');
 }
 console.log('Faction resources: '+JSON.stringify(view.factionResources));
}
console.log('THE ASHEN GATE — local intelligence practice');
console.log('Fictional isolated scenario. No hosted campaign, account, network, or automatic NPC action execution.');
console.log(help);
try{
 for(;;){
  let raw;
  try{raw=(await rl.question('ashen> ')).trim();}catch{break;}
  if(raw==='quit')break;
  if(raw==='help'){console.log(help);continue;}
  if(raw==='status'){show();continue;}
  if(raw==='journal'){console.log(JSON.stringify(result.journal));continue;}
  if(raw==='reset'){result=replayAshenPractice();show();continue;}
  let next;
  if(raw.startsWith('replay ')){
   if(raw.length>4096){console.log('Journal too large');continue;}
   try{next=replayAshenPractice(JSON.parse(raw.slice(7)));}catch{console.log('Invalid journal JSON');continue;}
  }else next=playAshenPractice(result.journal,raw);
  if(next.kind!=='practice'){console.log('Rejected: '+next.reason);continue;}
  result=next;show();
 }
}finally{rl.close();}
