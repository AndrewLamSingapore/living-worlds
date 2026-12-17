// Compare the actual before/after modules using the same bounded synthetic inputs.
// Usage: node scripts/benchmark-character-knowledge.mjs /path/to/before.js
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
const beforePath=resolve(process.argv[2]);
const afterPath=fileURLToPath(new URL('../src/character-knowledge.js',import.meta.url));
const files=[beforePath,afterPath];
const bytes=await Promise.all(files.map(path=>readFile(path)));
const modules=await Promise.all(bytes.map(content=>import('data:text/javascript;base64,'+content.toString('base64'))));
const roster=['guard','merchant','scout'].map(id=>({id,campaign_id:'c'}));
function fixture(n,repeat){
 const observations=Array.from({length:n},(_,i)=>({id:'o'+i,campaign_id:'c',turn:1,npcId:'guard',claimId:'gate',content:'Open',channel:'visual',shareable:true}));
 const reports=observations.flatMap((o,i)=>[
  {id:'r'+i,campaign_id:'c',turn:2,senderId:'guard',recipientId:'merchant',sourceId:o.id,contactAllowed:true},
  ...(repeat?[{id:'d'+i,campaign_id:'c',turn:3,senderId:'guard',recipientId:'merchant',sourceId:o.id,contactAllowed:true}]:[])
 ]);
 return {mode:'synthetic_fixture',campaignId:'c',throughTurn:3,roster,observations,reports};
}
const median=xs=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const results=[];
for(const [n,repeat] of [[8,true],[100,true],[500,true],[1000,false]]){
 const input=fixture(n,repeat),expected=modules[0].projectKnowledge(input);
 assert.equal(expected.kind,'knowledge_projection');
 for(let warm=0;warm<5;warm++)for(const mod of modules)assert.deepEqual(mod.projectKnowledge(input),expected);
 const times=[[],[]],cpu=[[],[]];
 for(let i=0;i<11;i++)for(const side of i%2?[1,0]:[0,1]){
  const c=process.cpuUsage(),start=performance.now();
  const output=modules[side].projectKnowledge(input);
  const duration=performance.now()-start,d=process.cpuUsage(c);
  times[side].push(duration);cpu[side].push((d.user+d.system)/1000);
  assert.deepEqual(output,expected);
 }
 results.push({observations:n,reports:input.reports.length,records:expected.records.length,wall_ms:times.map(median),cpu_ms:cpu.map(median),output_sha256:createHash('sha256').update(JSON.stringify(expected)).digest('hex')});
}
console.log(JSON.stringify({scope:'offline synthetic projection; no model or production claims',node:process.version,source_sha256:bytes.map(b=>createHash('sha256').update(b).digest('hex')),repetitions:11,results},null,2));
