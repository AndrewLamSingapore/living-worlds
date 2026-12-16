/** Original narrative UI against the same disposable GoTrue/Edge/SQL stack. */
import assert from 'node:assert/strict';import{createServer}from'node:http';import{readFile}from'node:fs/promises';
import path from'node:path';import{fileURLToPath}from'node:url';import{build}from'esbuild';
const root=fileURLToPath(new URL('../',import.meta.url));
export async function verifyNarrativeBrowser({browser,url,publicKey,admin}){
 assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
 // Exercise the shipped homepage and narrative entry. Only the SDK source and
 // backend identity are mapped to the disposable local stack.
 const assets = new Map();
 for (const entry of ['app.js', 'narrative/narrative.js']) {
   const built = await build({entryPoints:[path.join(root,entry)],bundle:true,platform:'browser',
     format:'esm',target:'es2022',write:false,logLevel:'silent',plugins:[{
       name:'disposable-backend',
       setup(builder) {
         builder.onResolve({filter:/^https:\/\/esm\.sh\/@supabase\/supabase-js@2$/}, () =>
           builder.resolve('@supabase/supabase-js',{kind:'import-statement',resolveDir:root}));
         builder.onLoad({filter:/game-backend-public\.js$/}, () =>
           ({contents:'export const PRODUCTION_SUPABASE_URL = '+JSON.stringify(url)}));
       }
     }]});
   assets.set('/'+entry,built.outputFiles[0].contents);
 }
 const home = (await readFile(path.join(root,'index.html'),'utf8')).replace(/<script type="module" src="(?!\/app\.js)[^"]+"><\/script>/g,'');
 const html = await readFile(path.join(root,'narrative/index.html'),'utf8');
 const server=createServer(async(req,res)=>{
   const route=new URL(req.url,'http://127.0.0.1').pathname;let bytes,type;
   if(route==='/'){bytes=home;type='text/html';}
   else if(route==='/narrative'){bytes=html;type='text/html';}
   else if(assets.has(route)){bytes=assets.get(route);type='text/javascript';}
   else if(route==='/api/runtime-config'){bytes=JSON.stringify({supabaseUrl:url,supabaseKey:publicKey});type='application/json';}
   else if(/^\/[a-zA-Z0-9_/-]+\.(css|woff2|webp|svg)$/.test(route)){
     try{bytes=await readFile(path.join(root,route));type=route.endsWith('.css')?'text/css':'application/octet-stream';}
     catch{res.writeHead(404);res.end();return;}
   } else{res.writeHead(404);res.end();return;}
   res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(bytes);
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin=`http://127.0.0.1:${server.address().port}`;
 try{
  for(const width of [1360,390,320]){
   const context=await browser.newContext({viewport:{width,height:850},isMobile:width<500,hasTouch:width<500});let page=await context.newPage();page.setDefaultTimeout(45000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   try{
    await page.goto(origin);await page.getByRole('link',{name:/Start adventure.*The Gatehouse/}).click();
    await page.getByText('Adventure started.',{exact:true}).waitFor();
    assert.equal(await page.locator('[aria-current=step]').innerText(),'Recover the archive key');
    await page.getByRole('button',{name:'Treat Mara’s arm (1 supply)'}).click();await page.getByText('Turn 1 saved.',{exact:true}).waitFor();
    assert.match(await page.locator('#memories').innerText(),/Trust \+3/);assert.match(await page.locator('#story').innerText(),/treated her injury/);
    const userId=await page.evaluate(()=>{
     for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k.startsWith('sb-')&&k.endsWith('-auth-token'))return JSON.parse(localStorage.getItem(k)).user.id;}
    });
    const stored=await admin.from('narrative_sessions').select('id,revision,campaign_id').eq('owner_id',userId).single();assert.equal(stored.error,null);assert.equal(stored.data.revision,1);
    const memory=await admin.from('npc_memory').select('id,metadata').eq('campaign_id',stored.data.campaign_id);assert.equal(memory.error,null);assert.equal(memory.data.length,2);
    assert.ok(memory.data.every(m=>m.metadata.origin==='committed_narrative_v1'));
    const before={progress:await page.locator('#progress').innerText(),memories:await page.locator('#memories').innerText()};
    await page.close();
    page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin);
    await page.getByRole('link',{name:/Continue adventure.*The Gatehouse/}).click();
    await page.getByText('Saved adventure loaded.',{exact:true}).waitFor();assert.match(await page.locator('#memories').innerText(),/Trust \+3/);
    assert.match(await page.locator('#story').innerText(),/treated her injury/);
    assert.equal(await page.locator('#progress').innerText(),before.progress);
    assert.equal(await page.locator('#memories').innerText(),before.memories);
    await page.locator('[data-choice="request_help"]').click();await page.locator('[data-choice="take_shortcut"]').waitFor();
    for(const [turn,choice] of ['take_shortcut','recover_key','return_gate','restore_seal'].entries()){
      await page.locator('[data-choice="'+choice+'"]').click();
      await page.getByText('Turn '+(turn+3)+' saved.',{exact:true}).waitFor();
      if(choice==='recover_key') assert.equal(await page.locator('[aria-current=step]').innerText(),'Restore the seal with 1 supply');
    }
    assert.equal(await page.locator('#goal').innerText(),'You restored the Gatehouse seal.');
    const execution=await admin.from('npc_action_log').select('outcome').eq('campaign_id',stored.data.campaign_id);assert.equal(execution.error,null);assert.equal(execution.data.length,1);assert.equal(execution.data[0].outcome.effect,'open_shortcut');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),`narrative overflow at ${width}px`);
    const saved=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('living-worlds-narrative-v1:')).map(k=>localStorage.getItem(k)));
    assert.ok(saved.every(v=>!v.includes('memories')&&!v.includes('characters')&&!v.includes('eyJ')));assert.deepEqual(errors,[]);
    console.log(`PASS narrative ${width}px: actual Auth/Edge/SQL memory, executed shortcut, reload and no horizontal overflow`);
   }finally{await context.close();}
  }
 }finally{await new Promise(resolve=>server.close(resolve));}
}
