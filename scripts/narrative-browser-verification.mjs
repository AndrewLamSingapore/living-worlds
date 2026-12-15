/** Original narrative UI against the same disposable GoTrue/Edge/SQL stack. */
import assert from 'node:assert/strict';import{createServer}from'node:http';import{readFile}from'node:fs/promises';
import path from'node:path';import{fileURLToPath}from'node:url';import{build}from'esbuild';
const root=fileURLToPath(new URL('../',import.meta.url));
export async function verifyNarrativeBrowser({browser,url,publicKey,admin}){
 assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
 const built=await build({stdin:{contents:`import {createClient} from '@supabase/supabase-js';
 import {startNarrativePlay} from './narrative/play.js';
 const c=await(await fetch('/__ci/config')).json();
 if(!/^http:\\/\\/127\\.0\\.0\\.1:\\d+$/.test(c.url))throw Error('local test only');
 document.getElementById('controls').hidden=false;
 await startNarrativePlay(document,{db:createClient(c.url,c.key),url:c.url,key:c.key,storage:localStorage});`,resolveDir:root},bundle:true,platform:'browser',format:'esm',target:'es2022',write:false,logLevel:'silent'});
 const html=(await readFile(path.join(root,'narrative/index.html'),'utf8')).replace('/narrative/narrative.js','/__ci/narrative.js');
 const allowed=new Map([['/narrative/narrative.css','text/css'],['/assets/fonts/newsreader-latin-wght-normal.woff2','font/woff2'],['/assets/fonts/bricolage-grotesque-latin-wght-normal.woff2','font/woff2'],['/favicon.svg','image/svg+xml']]);
 const server=createServer(async(req,res)=>{
  const route=new URL(req.url,'http://127.0.0.1').pathname;let bytes,type;
  if(route==='/narrative/'){bytes=html;type='text/html';}
  else if(route==='/__ci/narrative.js'){bytes=built.outputFiles[0].contents;type='text/javascript';}
  else if(route==='/__ci/config'){bytes=JSON.stringify({url,key:publicKey});type='application/json';}
  else if(allowed.has(route)){bytes=await readFile(path.join(root,route.slice(1)));type=allowed.get(route);}
  else{res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(bytes);
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin=`http://127.0.0.1:${server.address().port}`;
 try{
  for(const width of [1360,390,320]){
   const context=await browser.newContext({viewport:{width,height:850}}),page=await context.newPage();page.setDefaultTimeout(45000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   try{
    await page.goto(origin+'/narrative/');await page.getByText('Choose Start adventure to begin.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Start adventure',exact:true}).click();await page.getByText('Adventure started.',{exact:true}).waitFor();
    await page.locator('[data-choice="aid_guard"]').click();await page.getByText('Choice saved.',{exact:true}).waitFor();
    assert.match(await page.locator('#memories').innerText(),/Trust \+3/);assert.match(await page.locator('#story').innerText(),/treated her injury/);
    const userId=await page.evaluate(()=>{
     for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k.startsWith('sb-')&&k.endsWith('-auth-token'))return JSON.parse(localStorage.getItem(k)).user.id;}
    });
    const stored=await admin.from('narrative_sessions').select('id,revision,campaign_id').eq('owner_id',userId).single();assert.equal(stored.error,null);assert.equal(stored.data.revision,1);
    const memory=await admin.from('npc_memory').select('id,metadata').eq('campaign_id',stored.data.campaign_id);assert.equal(memory.error,null);assert.equal(memory.data.length,2);
    assert.ok(memory.data.every(m=>m.metadata.origin==='committed_narrative_v1'));
    await page.reload();await page.getByText('Saved adventure loaded.',{exact:true}).waitFor();assert.match(await page.locator('#memories').innerText(),/Trust \+3/);
    assert.match(await page.locator('#story').innerText(),/treated her injury/);
    await page.locator('[data-choice="request_help"]').click();await page.locator('[data-choice="take_shortcut"]').waitFor();
    const execution=await admin.from('npc_action_log').select('outcome').eq('campaign_id',stored.data.campaign_id);assert.equal(execution.error,null);assert.equal(execution.data.length,1);assert.equal(execution.data[0].outcome.effect,'open_shortcut');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),`narrative overflow at ${width}px`);
    const saved=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('living-worlds-narrative-v1:')).map(k=>localStorage.getItem(k)));
    assert.ok(saved.every(v=>!v.includes('memories')&&!v.includes('characters')&&!v.includes('eyJ')));assert.deepEqual(errors,[]);
    console.log(`PASS narrative ${width}px: actual Auth/Edge/SQL memory, executed shortcut, reload and no horizontal overflow`);
   }finally{await context.close();}
  }
 }finally{await new Promise(resolve=>server.close(resolve));}
}
