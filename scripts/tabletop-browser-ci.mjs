/** P4F browser acceptance: real Chromium + original disposable local server. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLocalTabletopServer } from './tabletop-local-server.mjs';

if (process.argv.length !== 2) throw new Error('P4F takes no target URLs or credentials');

let browser;

/** Replay the actual public frontend under the exact candidate CSP.
 * Synthetic origin and runtime config; only GET/HEAD module reads to esm.sh
 * can leave the browser. Auth/API requests are intercepted, never transmitted.
 */
async function verifyPublicContentPolicy() {
  const origin = 'https://living-worlds-policy-fixture.invalid';
  const authOrigin = 'https://auth-policy-fixture.invalid';
  const root = fileURLToPath(new URL('../', import.meta.url));
  const config = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
  const headers = Object.fromEntries(config.headers.find(r => r.source === '/(.*)').headers.map(h => [h.key,h.value]));
  const contentTypes = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.webp':'image/webp', '.png':'image/png', '.woff2':'font/woff2', '.jpg':'image/jpeg', '.mp3':'audio/mpeg' };
  const context = await browser.newContext({serviceWorkers:'block', viewport:{width:1280,height:850}});
  const violations = [], errors = [], modules = [];
  await context.exposeFunction('__publicPolicyViolation', detail => violations.push(detail));
  await context.addInitScript(() => document.addEventListener('securitypolicyviolation', e => {
    if(e.disposition === 'enforce') window.__publicPolicyViolation({directive:e.effectiveDirective,blocked:e.blockedURI});
  }));
  await context.route('**/*', async route => {
    const req = route.request(), target = new URL(req.url());
    const read = ['GET','HEAD'].includes(req.method());
    if (target.origin === 'https://esm.sh' && read && req.resourceType() === 'script') return route.continue();
    if (target.origin === authOrigin) return route.fulfill({status:400,headers:{'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'},json:{code:'fixture_auth_denied',msg:'Synthetic auth denied'}});
    if (target.origin !== origin || !read) return route.abort();
    if (target.pathname === '/api/runtime-config') return route.fulfill({status:200,json:{supabaseUrl:authOrigin,supabaseKey:'synthetic-public-test-key'}});
    let relative = target.pathname === '/' ? 'index.html' : target.pathname === '/tabletop/practice' ? 'tabletop/index.html' : target.pathname.slice(1);
    if (!/^[a-zA-Z0-9_./-]+$/.test(relative) || relative.split('/').some(x => x === '..' || x.startsWith('.')) || !contentTypes[extname(relative)]) return route.fulfill({status:404,body:'Not found'});
    if (!(relative === 'lib/game-backend-public.js' || /^[a-zA-Z0-9_-]+\.(html|js|css|svg)$/.test(relative) || /^(src|tabletop|assets|supabase\/functions\/_shared)\//.test(relative))) return route.fulfill({status:404,body:'Not found'});
    try { return route.fulfill({status:200,headers:{...headers,'content-type':contentTypes[extname(relative)]},body:await readFile(join(root,relative))}); }
    catch { return route.fulfill({status:404,body:'Not found'}); }
  });
  const page = await context.newPage();
  page.on('pageerror', e=>errors.push(e.message));
  page.on('response', r=>{ if (new URL(r.url()).origin === 'https://esm.sh' && r.ok()) modules.push(r.url()); });
  try {
    const response = await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
    assert.ok((await response.headerValue('content-security-policy')).includes("script-src 'self' https://esm.sh"));
    await page.locator('#auth h1').waitFor({state:'visible'});
    await page.locator('#soundToggle').waitFor({state:'visible'});
    await page.locator('#guestRetry').waitFor({state:'visible',timeout:30000});
    assert.equal(await page.locator('#auth').getByRole('link', { name: /Play The Broken Seal/ }).isVisible(), true,
      'practice remains accessible when story authentication fails');
    assert.ok(modules.some(u=>u.includes('@supabase/supabase-js')), 'actual external Supabase module response missing');
    assert.deepEqual(errors,[], 'public homepage JS errors');
    assert.deepEqual(violations,[], 'public homepage enforced CSP violations');
    await page.goto(origin+'/tabletop/practice',{waitUntil:'domcontentloaded'});
    await page.locator('#characterDemo').getByRole('heading',{name:'What characters remember'}).waitFor();
    assert.deepEqual(errors,[], 'public practice JS errors');
    assert.deepEqual(violations,[], 'public practice enforced CSP violations');
    console.log('PASS candidate public homepage and practice with actual esm.sh module, synthetic denied auth and no live writes');
  } finally { await context.close(); }
}
async function withFixture(viewport, check) {
  const fixture = await startLocalTabletopServer({ port: 0 });
  const context = await browser.newContext({ viewport,
    isMobile: viewport.width < 500, hasTouch: viewport.width < 500 });
  const page = await context.newPage();
  const errors = [];
  const violations = [];
  await page.exposeFunction('__recordPolicyViolation', detail => violations.push(detail));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => { if (e.disposition === 'enforce') window.__recordPolicyViolation({directive:e.effectiveDirective}); }));
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const target = new URL(request.url());
    if (target.hostname !== '127.0.0.1') errors.push('external_network_request');
  });
  try {
    const response = await page.goto(fixture.url, { waitUntil: 'domcontentloaded' });
    const policy = await response.headerValue('content-security-policy');
    assert.ok(policy.includes("script-src 'self' https://esm.sh; script-src-attr 'none'"), 'candidate script policy missing');
    await page.getByRole('button', { name: 'Start adventure' }).waitFor();
    assert.match(await page.title(), /Local Tabletop Playtest/);
    assert.match(await page.locator('.preview-indicator').textContent(), /LOCAL PLAYTEST/i);
    await check({ page, fixture });
    assert.deepEqual(errors, [], 'no browser JS errors or external network requests');
    assert.deepEqual(violations, [], 'no enforced policy violations across fixture journey');
  } finally {
    await context.close();
    await fixture.close();
  }
}
const waitRevision = (page, revision) => page.waitForFunction(expected =>
  document.querySelector('#announcement')?.textContent?.includes(`Saved revision ${expected}.`), revision);

async function verifyPracticeOpening({ page, fixture }) {
  const before = fixture.statistics().events;
  await page.goto(new URL('/tabletop/practice', fixture.url).href);
  await page.getByRole('button', { name: 'Start practice', exact: true }).waitFor();
  const guide = page.locator('#practice-guide');
  const objective = guide.getByText('Goal:', { exact: false });
  assert.ok(await guide.isVisible());
  assert.ok(await guide.getByRole('heading', { name: 'Learn to play' }).isVisible());
  assert.ok(await objective.isVisible());
  assert.match(await objective.innerText(), /Watchtower clue.*Old Archive.*third night/);
  assert.ok(await page.locator('.chapter-nav').isVisible());
  assert.match(await page.locator('.intro-lead').innerText(), /recover the ward key.*third nightfall/);
  assert.equal(await page.locator('.game-grid').getAttribute('aria-label'), 'Adventure board');
  assert.equal(await page.locator('.campaign-panel').getAttribute('aria-label'), 'Your character and objectives');
  assert.match(await page.locator('.chapter-nav-title small').innerText(), /Start practice.*Lantern Market/);
  assert.equal(await page.getByRole('button', { name: 'End turn / Nightfall' }).isVisible(), false);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2));
  await page.getByRole('button', { name: 'Start practice', exact: true }).click();
  await page.locator('#announcement').filter({ hasText: 'Practice step 0.' }).waitFor();
  assert.match(await page.locator('.chapter-nav-title small').innerText(), /Select Lantern Market/);
  assert.ok(await objective.isVisible());
  assert.ok(await page.locator('.chapter-nav').isVisible());
  const destination = page.locator('.region-list [data-region="lantern-market"]');
  await destination.focus();
  await destination.press('Enter');
  assert.match(await page.locator('#practice-action-guidance').innerText(), /2 action points remaining/);
  const move = page.getByRole('button', { name: 'Move to selected region' });
  assert.equal(await page.locator('.board-panel').getByRole('button', { name: 'Move to selected region' }).count(), 1);
  await move.click();
  await page.locator('#announcement').filter({ hasText: 'Practice step 1.' }).waitFor();
  assert.match(await page.locator('#momentStory').innerText(), /moved to Lantern Market\. 2 action points remain/);
  assert.match(await page.locator('.chapter-nav-title small').innerText(), /Reach the Watchtower/);
  assert.ok(await objective.isVisible());
  assert.ok(await page.locator('.chapter-nav').isVisible());
  assert.equal(await page.locator('#apValue').innerText(), '2 / 3');
  assert.equal(fixture.statistics().events, before, 'browser practice creates no server events');
  await page.reload();
  await page.getByRole('button', { name: 'Start practice', exact: true }).waitFor();
  assert.match(await page.locator('.chapter-nav-title small').innerText(), /Start practice.*Lantern Market/);
}

try {
  // The GitHub Ubuntu runner already supplies Chrome; no downloaded browser,
  // browser-driver installation or hosted test target is necessary.
  browser = await chromium.launch({ headless: true, channel: 'chrome' });
  for (const width of [320, 390, 1360]) {
    await withFixture({ width, height: 850 }, verifyPracticeOpening);
    console.log(`PASS ${width}px practice opening: clear objective, first keyboard move, visible result and fresh reload`);
  }
  for (const width of [320, 1360]) {
    await withFixture({ width, height: 850 }, async ({ page, fixture }) => {
      await page.goto(new URL('/tabletop/practice?tutorial=1', fixture.url).href);
      const guide = page.locator('#practice-guide');
      const action = guide.getByRole('button');
      await guide.getByRole('button', { name: 'Begin at the Gatehouse' }).waitFor();
      await action.focus();
      await action.press('Enter');
      await page.waitForFunction(() => document.querySelector('#practice-guide button').textContent.includes('Lantern Market'));
      for (let step = 1; step <= 11; step++) {
        assert.ok(await action.isEnabled());
        await action.press('Enter');
        await page.locator('#announcement').filter({ hasText: `Practice step ${step}.` }).waitFor();
      }
      assert.match(await guide.innerText(), /restored the Gatehouse seal/);
      assert.ok(await guide.getByText('Goal:', { exact: false }).isVisible());
      assert.ok(await page.locator('.chapter-nav').isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2));
    });
  }
  await withFixture({ width: 1360, height: 850 }, async ({ page, fixture }) => {
    const start = page.getByRole('button', { name: 'Start adventure' });
    assert.equal(await start.isEnabled(), true);
    await start.click();
    await waitRevision(page, 0);
    assert.equal(await page.getByRole('button', { name: 'Session started' }).isEnabled(), false);

    // Original SVG map accepts keyboard movement selection; the real local
    // HTTP server validates and commits the resulting request.
    const region = page.locator('.map-place[data-region="lantern-market"]');
    await region.focus();
    await region.press('Enter');
    assert.equal(await page.getByRole('button', { name: 'Move to selected region' }).isEnabled(), true);
    await page.getByRole('button', { name: 'Move to selected region' }).click();
    await waitRevision(page, 1);
    assert.equal((await page.locator('#positionLabel').innerText()).trim(), 'Lantern Market');
    assert.equal(fixture.statistics().events, 2);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Session started' }).waitFor();
    assert.match(await page.locator('#momentHeading').innerText(), /Revision 1/);
    for (let day = 0; day < 3; day++) {
      await page.getByRole('button', { name: 'End turn / Nightfall' }).click();
      await waitRevision(page, day + 2);
    }
    assert.equal(await page.getByRole('button', { name: 'Restart after ending' }).isEnabled(), true);
    await page.getByRole('button', { name: 'Restart after ending' }).click();
    await waitRevision(page, 5);
    assert.match(await page.locator('#momentHeading').innerText(), /Attempt 2.*Revision 5/);
    assert.equal(fixture.statistics().events, 6);
    console.log('PASS P4F desktop: genuine browser keyboard move, save/reload, defeat and restart');

    // Production-style staging opt-in must never activate on a loopback host.
    await page.goto(fixture.url.replace('play=local', 'play=staging'));
    await page.locator('button.stage-tab[data-stage-index="0"]').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Start adventure' }).count(), 0);
    assert.match(await page.locator('.preview-indicator').innerText(), /INTERFACE PREVIEW/i);
    console.log('PASS P4F uncommissioned staging remains a read-only sample');
    assert.equal(await page.locator('#characterDemo').count(),0);
    const before=fixture.statistics().events;
    await page.goto(new URL('/tabletop/practice',fixture.url).href);
    const demo=page.locator('#characterDemo');
    await demo.getByRole('heading',{name:'What characters remember'}).waitFor();
    assert.match(await demo.getByRole('status').textContent(),/Intent: patrol · Trust: 0/);
    await demo.locator('select').selectOption('aid');
    assert.match(await demo.getByRole('status').textContent(),/Intent: assist · Trust: 3/);
    assert.match(await demo.getByRole('status').textContent(),/Absent merchantIntent: trade · Trust: 0No witnessed memory/);
    await demo.getByRole('button',{name:'Reset example'}).click();
    assert.match(await demo.getByRole('status').textContent(),/Intent: patrol · Trust: 0/);
    assert.equal(fixture.statistics().events,before);
    console.log('PASS fictional character example remains separate from saved gameplay');
  });

  for (const width of [390, 320]) {
    await withFixture({ width, height: 760 }, async ({ page }) => {
      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 2, `horizontal overflow at ${width}px: ${overflow}px`);
      await page.getByRole('button', { name: 'Start adventure' }).tap();
      await waitRevision(page, 0);
      const regionButton = page.locator('.region-list [data-region="lantern-market"]');
      await regionButton.tap();
      assert.equal(await page.getByRole('button', { name: 'Move to selected region' }).isEnabled(), true);
      await page.getByRole('button', { name: 'Move to selected region' }).tap();
      await waitRevision(page, 1);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Session started' }).waitFor();
      assert.match(await page.locator('#momentHeading').innerText(), /Revision 1/);
      console.log(`PASS P4F ${width}px touch: no horizontal overflow, tap move and saved reload`);
    });
  }
  for (const width of [390, 1360]) {
    await withFixture({width,height:850},async ({page,fixture})=>{
      const before=fixture.statistics().events;
      await page.goto(new URL('/tabletop/practice-zh.html?save=local',fixture.url).href);
      await page.getByRole('button',{name:'开始 / 恢复本机冒险',exact:true}).click();
      await page.locator('#notice').filter({hasText:'记录版本 0'}).waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth<=2));
      await page.getByRole('button',{name:'古老档案馆',exact:true}).click();
      assert.match(await page.locator('#preview').innerText(),/相邻/);
      assert.equal(await page.locator('#move').isDisabled(),true);
      await page.getByRole('button',{name:'灯笼集市 · 相邻',exact:true}).click();
      await page.locator('#move').click();
      await page.locator('#notice').filter({hasText:'记录版本 1'}).waitFor();
      await page.reload();
      await page.getByRole('button',{name:'开始 / 恢复本机冒险',exact:true}).click();
      await page.locator('#notice').filter({hasText:'记录版本 1'}).waitFor();
      assert.match(await page.locator('#stats').innerText(),/灯笼集市/);
      for(let day=0;day<3;day++){
        await page.locator('#end').click();
        await page.locator('#notice').filter({hasText:'记录版本 '+(day+2)}).waitFor();
      }
      assert.match(await page.locator('#outcome').innerText(),/失败/);
      await page.locator('#restart').click();
      await page.locator('#notice').filter({hasText:'记录版本 5'}).waitFor();
      assert.equal(fixture.statistics().events,before);
      console.log('PASS Chinese local board '+width+'px: movement validation, reload, defeat, restart; no server actions');
    });
  }

  for(const width of [320,390,1360]){
    await withFixture({width,height:850},async ({page,fixture})=>{
      const before=fixture.statistics().events;
      const url=new URL('/_dev/ashen-practice',fixture.url).href;
      await page.goto(url);
      await page.getByRole('button',{name:'Help the guard'}).waitFor();
      await page.locator('#status').filter({hasText:'Local journal ready. Turn 0.'}).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth<=2));
      await page.getByRole('button',{name:'Help the guard'}).click();
      await page.locator('#status').filter({hasText:'Saved locally. Turn 1.'}).waitFor();
      const guard=page.locator('#characters article').filter({has:page.getByRole('heading',{name:'guard',exact:true})});
      assert.match(await guard.innerText(),/Trust: 3.*Witnessed: 1/);
      assert.match(await guard.innerText(),/Recommendation: assist/);
      const absent=page.locator('#characters article').filter({has:page.getByRole('heading',{name:'absent',exact:true})});
      assert.match(await absent.innerText(),/No acquired knowledge/);
      await page.getByRole('button',{name:'Relay a report'}).click();
      await page.locator('#status').filter({hasText:'Saved locally. Turn 2.'}).waitFor();
      await page.reload();
      await page.locator('#status').filter({hasText:'Local journal ready. Turn 2.'}).waitFor();
      const merchant=page.locator('#characters article').filter({has:page.getByRole('heading',{name:'merchant',exact:true})});
      assert.match(await merchant.innerText(),/reported_claim \/ visual/);
      assert.match(await merchant.innerText(),/Recommendation: patrol/);
      await page.getByRole('button',{name:'Relay a report'}).click();
      await page.locator('#status').filter({hasText:'Rejected: no_new_report'}).waitFor();
      assert.match(await page.locator('#clock').innerText(),/Turn 2/);
      const key='living-worlds.ashen-intelligence.local.v1';
      const saved=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
      assert.deepEqual(Object.keys(saved).sort(),['journal','revision']);
      assert.deepEqual(saved.journal,['aid','report']);
      await page.evaluate(k=>localStorage.setItem(k,'{"revision":"wrong","journal":["aid"]}'),key);
      await page.reload();
      await page.locator('#status').filter({hasText:'Existing data preserved'}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Help the guard'}).isDisabled(),true);
      assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).revision,key),'wrong');
      page.once('dialog',dialog=>dialog.accept());
      await page.getByRole('button',{name:'Reset local practice'}).click();
      await page.locator('#status').filter({hasText:'Local practice reset. Turn 0.'}).waitFor();
      await page.getByRole('button',{name:'Harm the guard'}).click();
      await page.locator('#status').filter({hasText:'Saved locally. Turn 1.'}).waitFor();
      assert.match(await guard.innerText(),/Trust: -4/);
      assert.equal(fixture.statistics().events,before);
      console.log('PASS Ashen local browser '+width+'px: divergent choices, reports, reload, invalid-save preservation and reset; no server actions');
    });
  }
  await verifyPublicContentPolicy();
  console.log('PASS P4F all disposable Chromium tabletop browser checks');
} catch (error) {
  console.error('FAIL P4F browser acceptance: ' + error.message.slice(0, 2000));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
