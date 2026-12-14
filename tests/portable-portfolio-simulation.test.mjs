import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {simulateScenario} from '../server/services/portfolioSimulation.js';

const script=fileURLToPath(new URL('../scripts/portable-portfolio-simulation.py',import.meta.url));
function run(spec){
  return spawnSync(process.env.PYTHON||'python3',['-I','-S',script],{
    input:JSON.stringify(spec),encoding:'utf8',timeout:15000,maxBuffer:1024*1024
  });
}
test('Python matches complete JS synthetic simulation outputs, including stable identifiers',()=>{
  const cases=[
    {},{seed:'same',iterations:100,baseline:10,volatility:2},
    {seed:'水🌊',iterations:1000,baseline:-10,volatility:5,drift:3},
    {id:'comparison',seed:'42',iterations:100,strategies:[
      {id:'a',parameters:{baseline:1}},{id:'b',parameters:{baseline:2}}
    ],assumptions:['synthetic only']},
    {scenario_id:'explicit',iterations:10,volatility:0},
    {iterations:10000,strategies:[{id:'zero',parameters:{}},
      {id:'fallback',parameters:{drift:3,volatility:2}}]},
    ...Array.from({length:12},(_,i)=>({seed:'seed-'+i,iterations:10+i*37,
      baseline:i-6,volatility:i,drift:3-i})),
  ];
  for(const spec of cases){
    const result=run(spec);
    assert.equal(result.status,0,result.stderr||String(result.error));
    const actual=JSON.parse(result.stdout);
    assert.deepEqual(actual,simulateScenario(spec));
    assert.equal(actual.authoritative,false);
    assert.equal(actual.real_world_proof,false);
    assert.equal(actual.evidence_level,'E1');
  }
});
test('Python rejects unsupported or unbounded inputs without output',()=>{
  for(const spec of [{iterations:10001},{iterations:9},{baseline:1.5},
    {seed:42},{strategies:[{id:'a',parameters:{custom:2}}]},
    {strategies:[{id:'a',parameters:{}},{id:'a',parameters:{}}]},
    {unknown:true}]){
    const result=run(spec);
    assert.equal(result.status,2);
    assert.equal(result.stdout,'');
  }
});
