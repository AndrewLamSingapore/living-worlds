import {mainProgressionFixture}from'./main-progression-fixture.mjs';
/** The actual main app, bundled only to replace its CDN SDK with the pinned package. */
import assert from'node:assert/strict';import{createServer}from'node:http';import{readFile}from'node:fs/promises';import path from'node:path';import{fileURLToPath}from'node:url';import{build}from'esbuild';import{mainTurnFixture}from'./main-turn-fixture.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
export async function verifyMainTurnBrowser({browser,url,publicKey,admin,sql}){
 assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
 const source=(await readFile(path.join(root,'app.js'),'utf8')).replace("'https://esm.sh/@supabase/supabase-js@2'","'@supabase/supabase-js'");
 const built=await build({stdin:{contents:source,resolveDir:root},bundle:true,platform:'browser',format:'esm',target:'es2022',write:false,logLevel:'silent'});
 const html=(await readFile(path.join(root,'index.html'),'utf8')).replace('/app.js','/__ci/main.js');
 const types={'.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2','.mp3':'audio/mpeg'};
 const server=createServer(async(req,res)=>{try{const route=new URL(req.url,'http://127.0.0.1').pathname;let bytes,type;
  if(route==='/'){bytes=html;type='text/html';}
  else if(route==='/__ci/main.js'){bytes=built.outputFiles[0].contents;type='text/javascript';}
  else if(route==='/api/runtime-config'){bytes=JSON.stringify({supabaseUrl:url,supabaseKey:publicKey});type='application/json';}
  else if(route.startsWith('/api/')){res.writeHead(404);res.end('{}');return;}
  else{const relative=route.slice(1);if(relative.includes('..')||(!relative.startsWith('assets/')&&!['experience.js','cinematics.js','ecosystem-link.js','favicon.svg'].includes(relative)&&!relative.endsWith('.css'))||!types[path.extname(relative)]){res.writeHead(404);res.end();return;}bytes=await readFile(path.join(root,relative));type=types[path.extname(relative)];}
  res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const origin=`http://127.0.0.1:${server.address().port}`;
 try{for(const width of [1360,390]){const context=await browser.newContext({viewport:{width,height:850},reducedMotion:'reduce'}),page=await context.newPage();page.setDefaultTimeout(45000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
   await page.goto(origin+'/');await page.locator('#campaigns').waitFor();await page.getByText('Guest access active — no account required.',{exact:true}).waitFor();
   const owner=await page.evaluate(()=>{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k.startsWith('sb-')&&k.endsWith('-auth-token'))return JSON.parse(localStorage.getItem(k)).user.id;}});assert.ok(owner);
   const f=mainTurnFixture(owner);sql(f.sql);const plan=await admin.rpc('main_turn_migration_plan',{p_campaign:f.campaign,p_actor:owner});assert.equal(plan.error,null);const enrollment=await admin.rpc('main_turn_enroll',{p_campaign:f.campaign,p_actor:owner,p_expected_fingerprint:plan.data.fingerprint});assert.equal(enrollment.error,null);
   await page.reload();await page.locator(`#campaigns [data-id="${f.campaign}"]`).click();await page.locator(`[data-choice="aid:${f.target}:${f.item}"]`).waitFor();
   const present=await page.locator('#peoplePresent').innerText();assert.match(present,/Iona/);assert.match(present,/Reed/);assert.ok(!present.includes('Vale'));assert.equal(await page.locator('.weapon-line,.presence-weapon').count(),0);
   assert.equal(await page.locator('#rulesForm').isVisible(),false);
   // The server commits, but the browser loses the response. Reload must retry the exact command.
   let lost=false;await page.route('**/functions/v1/gm-turn',async route=>{const body=route.request().postDataJSON();if(!lost&&body.action?.startsWith('aid:')){lost=true;await route.fetch();await route.abort('failed');}else await route.continue();});
   await page.locator(`[data-choice="aid:${f.target}:${f.item}"]`).click();await page.waitForFunction(()=>document.querySelector('#notice')?.classList.contains('bad'));
   await page.unroute('**/functions/v1/gm-turn');await page.reload();await page.locator(`#campaigns [data-id="${f.campaign}"]`).click();await page.locator(`[data-choice="aid:${f.target}:${f.item}"]`).click();
   await page.getByText(/Turn 2 advanced/).waitFor();const stored=await admin.from('inventory_items').select('quantity').eq('id',f.item).single();assert.equal(stored.data.quantity,7);
   const turns=await admin.from('game_turns').select('id').eq('campaign_id',f.campaign).eq('turn_no',2);assert.equal(turns.data.length,2);assert.ok(!(await page.locator('#transcript').innerText()).includes('aid:'));
   await page.waitForFunction(()=>document.querySelector('#quickChoices [data-choice="rest"]'));
   const journey=mainProgressionFixture(owner);sql(journey.sql);
   const jp=await admin.rpc('main_turn_migration_plan',{p_campaign:journey.campaign,p_actor:owner});assert.equal(jp.error,null);
   const je=await admin.rpc('main_turn_enroll',{p_campaign:journey.campaign,p_actor:owner,p_expected_fingerprint:jp.data.fingerprint});assert.equal(je.error,null);
   await page.reload();await page.locator(`#campaigns [data-id="${journey.campaign}"]`).click();
   await page.locator(`[data-choice="travel:${journey.outbound}"]`).waitFor();
   assert.match(await page.locator('#questFocus').innerText(),/Clear the archive passage/);
   let currentTurn=1;
   const choose=async action=>{await page.locator(`[data-choice="${action}"]`).click();currentTurn++;try{await page.getByText(new RegExp(`Turn ${currentTurn} advanced`)).waitFor();}catch(error){const notice=await page.locator('#notice').innerText();const state=await admin.from('campaigns').select('world_state').eq('id',journey.campaign).single();throw new Error(`Turn ${currentTurn} not confirmed for ${action.split(':')[0]}; notice=${notice}; committed turn=${state.data?.world_state?.last_turn}`,{cause:error});}};
   assert.equal(await page.locator(`[data-choice="quest:${journey.reportQuest}"]`).count(),0);
   // Delay the first background READ after it has obtained its old response.
   // The next committed action must remain authoritative when that READ returns.
   let releaseRead, readArrived, readFinished;const delayedRead=new Promise(resolve=>{readArrived=resolve;});const release=new Promise(resolve=>{releaseRead=resolve;});const finished=new Promise(resolve=>{readFinished=resolve;});let captured=false;
   await page.route('**/functions/v1/gm-turn',async route=>{const body=route.request().postDataJSON();if(!captured&&body.operation==='READ'&&body.campaign_id===journey.campaign){captured=true;const response=await route.fetch();readArrived();await release;try{await route.fulfill({response});}finally{readFinished();}}else await route.continue();});
   try{await choose(`travel:${journey.outbound}`);await Promise.race([delayedRead,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('Background READ was not observed')),15000);timer.unref();})]);await choose(`attack:${journey.absent}`);}finally{releaseRead();}
   await finished;await page.unroute('**/functions/v1/gm-turn');
   await page.waitForFunction(()=>document.querySelector('#notice')?.textContent.includes('Turn 3 advanced'));
   await page.waitForFunction(()=>!document.querySelector('#peoplePresent')?.innerText.includes('Iona'));
   const latest=await admin.from('campaigns').select('world_state').eq('id',journey.campaign).single();assert.equal(latest.error,null);assert.equal(latest.data.world_state.last_turn,3);
   const archivePresent=await page.locator('#peoplePresent').innerText();assert.ok(!archivePresent.includes('Iona'));
   let won=await page.locator(`[data-choice="quest:${journey.quest}"]`).count()>0;for(let round=0;!won&&round<15;round++){await choose(`attack:${journey.absent}`);if(await page.locator(`[data-choice="quest:${journey.quest}"]`).count()){won=true;break;}}
   assert.ok(won);await choose(`quest:${journey.quest}`);await choose(`travel:${journey.homebound}`);await choose(`quest:${journey.reportQuest}`);
   await page.waitForFunction(()=>document.querySelector('#questFocus')?.innerText.includes('All current quests are complete.'));
   const xp=await admin.from('character_stats').select('experience').eq('entity_id',journey.pc).single();assert.equal(xp.error,null);assert.equal(xp.data.experience,50);
   const completed=await admin.from('campaign_quests').select('status').eq('campaign_id',journey.campaign);assert.ok(completed.data.every(q=>q.status==='COMPLETED'));
   await page.reload();await page.locator(`#campaigns [data-id="${journey.campaign}"]`).click();await page.locator(`[data-choice="travel:${journey.lockedRoute}"]`).waitFor();
   assert.ok(!(await page.locator('#transcript').innerText()).includes('attack:'));
   console.log(`PASS main progression ${width}px: route → duel → quest reward → return → dependent reward → reload and unlocked route`);
   assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   console.log(`PASS main app ${width}px: migrated campaign, local witnesses, true equipment, lost response → reload → exact committed retry`);
  }finally{await context.close();}
 }}finally{await new Promise(resolve=>server.close(resolve));}
}
