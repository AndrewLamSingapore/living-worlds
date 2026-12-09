/** P4F browser acceptance: real Chromium + original disposable local server. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startLocalTabletopServer } from './tabletop-local-server.mjs';

if (process.argv.length !== 2) throw new Error('P4F takes no target URLs or credentials');

let browser;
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

try {
  // The GitHub Ubuntu runner already supplies Chrome; no downloaded browser,
  // browser-driver installation or hosted test target is necessary.
  browser = await chromium.launch({ headless: true, channel: 'chrome' });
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
  console.log('PASS P4F all disposable Chromium tabletop browser checks');
} catch (error) {
  console.error('FAIL P4F browser acceptance: ' + error.message.slice(0, 2000));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
