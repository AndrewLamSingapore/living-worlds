/** P4G joined actual-Chrome → local GoTrue → REST → Edge → PostgreSQL gate. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { verifyP4ELocalTarget } from './tabletop-auth-edge-verification.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const entry = path.join(ROOT, 'scripts/tabletop-browser-auth-harness.js');
const contentTypes = new Map([
  ['tabletop/tabletop.css', 'text/css; charset=utf-8'],
  ['assets/fonts/newsreader-latin-wght-normal.woff2', 'font/woff2'],
  ['assets/fonts/bricolage-grotesque-latin-wght-normal.woff2', 'font/woff2'],
  ['favicon.svg', 'image/svg+xml'],
]);
const waitRevision = (page, revision) => page.waitForFunction(expected =>
  document.querySelector('#announcement')?.textContent?.includes(`Saved revision ${expected}.`), revision);

async function serveOriginalUI(url, anonKey) {
  const bundled = await build({ entryPoints: [entry], bundle: true, platform: 'browser',
    format: 'esm', target: 'es2022', write: false, logLevel: 'silent' });
  assert.equal(bundled.outputFiles.length, 1);
  const code = bundled.outputFiles[0].contents;
  const original = await readFile(path.join(ROOT, 'tabletop/index.html'), 'utf8');
  const marker = '<script type="module" src="/tabletop/tabletop.js"></script>';
  assert.equal(original.split(marker).length, 2, 'expected exact original UI bootstrap');
  const html = original.replace(marker, '<script type="module" src="/__ci/harness.js"></script>');
  let port;
  const server = createServer(async (req, res) => {
    const uri = new URL(req.url || '/', `http://${HOST}:${port}`);
    const reply = (status, data, mime = 'text/plain; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': mime, 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' });
      res.end(req.method === 'HEAD' ? undefined : data);
    };
    if (!['GET', 'HEAD'].includes(req.method)) return reply(405, 'Method not allowed');
    if (uri.pathname === '/tabletop/') return reply(200, html, 'text/html; charset=utf-8');
    if (uri.pathname === '/__ci/harness.js') return reply(200, code, 'text/javascript; charset=utf-8');
    if (uri.pathname === '/__ci/config') {
      return reply(200, JSON.stringify({ url, anonKey }), 'application/json; charset=utf-8');
    }
    const file = uri.pathname.slice(1);
    if (!contentTypes.has(file)) return reply(404, 'Not found');
    try { return reply(200, await readFile(path.join(ROOT, file)), contentTypes.get(file)); }
    catch { return reply(404, 'Not found'); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, resolve);
  });
  port = server.address().port;
  return { origin: `http://${HOST}:${port}`, close: () => new Promise((resolve, reject) =>
    server.close(error => error ? reject(error) : resolve())) };
}

async function inspectSession(page) {
  return page.evaluate(() => {
    const store = { authUserId: null, tabletopValues: [] };
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      const value = localStorage.getItem(key);
      if (key.startsWith('living-worlds-tabletop-staging-v1:')) store.tabletopValues.push(value);
      if (key.startsWith('sb-') && key.endsWith('-auth-token')) {
        const session = JSON.parse(value);
        store.authUserId = session.user?.id || null;
      }
    }
    return store;
  });
}

export async function verifyP4GBrowserAuthEdge({ url, publicKey, secretKey,sql }) {
  verifyP4ELocalTarget(url, publicKey, secretKey);
  let browser;
  let fixture;
  const accountIds = new Set();
  const admin = createClient(url, secretKey, { auth: { autoRefreshToken: false,
    persistSession: false, detectSessionInUrl: false } });
  try {
    fixture = await serveOriginalUI(url, publicKey);
    browser = await chromium.launch({ headless: true, channel: 'chrome' });

    for (const width of [1360, 390, 320]) {
      const context = await browser.newContext({ viewport: { width, height: width === 1360 ? 850 : 760 },
        isMobile: width < 500, hasTouch: width < 500 });
      const page = await context.newPage();
      page.setDefaultTimeout(45000);
      const errors = [];
      let authenticatedEdgeActions = 0;
      page.on('pageerror', error => errors.push(`script: ${error.message}`));
      page.on('request', request => {
        const requestUrl = new URL(request.url());
        if (requestUrl.hostname !== HOST) errors.push('external browser network request');
        if (requestUrl.pathname !== '/functions/v1/tabletop-action' || request.method() !== 'POST') return;
        const headers = request.headers();
        if (headers.apikey !== publicKey || !/^Bearer eyJ[A-Za-z0-9._-]+$/.test(headers.authorization || '') ||
          headers.authorization === `Bearer ${publicKey}`) {
          errors.push('Edge request did not use the anonymous publishable key and user JWT');
        }
        authenticatedEdgeActions++;
      });
      try {
        await page.goto(`${fixture.origin}/tabletop/`, { waitUntil: 'domcontentloaded' });
        await page.getByRole('button', { name: 'Start adventure' }).waitFor();
        assert.match(await page.title(), /Staging Tabletop Playtest/);
        assert.match(await page.locator('.preview-indicator').innerText(), /PRIVATE STAGING/);
        assert.equal(await page.getByRole('button', { name: 'Start adventure' }).isEnabled(), true);
        await page.getByRole('button', { name: 'Start adventure' })[width === 1360 ? 'click' : 'tap']();
        await waitRevision(page, 0);

        const selection = width === 1360
          ? page.locator('.map-place[data-region="lantern-market"]')
          : page.locator('.region-list [data-region="lantern-market"]');
        if (width === 1360) { await selection.focus(); await selection.press('Enter'); }
        else await selection.tap();
        const move = page.getByRole('button', { name: 'Move to selected region' });
        assert.equal(await move.isEnabled(), true);
        await move[width === 1360 ? 'click' : 'tap']();
        await waitRevision(page, 1);
        assert.equal((await page.locator('#positionLabel').innerText()).trim(), 'Lantern Market');

        const before = await inspectSession(page);
        assert.match(before.authUserId, UUID);
        assert.equal(accountIds.has(before.authUserId), false, 'separate browser contexts need separate users');
        accountIds.add(before.authUserId);
        assert.ok(before.tabletopValues.length > 0, 'saved session pointer present');
        assert.ok(before.tabletopValues.every(value => !/"hand"|"deck"|eyJ/.test(value)),
          'game storage may not retain private cards or JWTs');

        // A service-role DB read happens only inside this Node test process.
        // The genuine database record must match the public board revision.
        const { data: rows, error } = await admin.from('tabletop_sessions')
          .select('id,owner_id,revision,status').eq('owner_id', before.authUserId);
        assert.ifError(error);
        assert.equal(rows.length, 1);
        assert.equal(rows[0].revision, 1);
        assert.equal(rows[0].status, 'active');

        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.getByRole('button', { name: 'Session started' }).waitFor();
        assert.match(await page.locator('#momentHeading').innerText(), /Revision 1/);
        assert.equal((await inspectSession(page)).authUserId, before.authUserId);

        if (width === 1360) {
          for (let day = 0; day < 3; day++) {
            await page.getByRole('button', { name: 'End turn / Nightfall' }).click();
            await waitRevision(page, day + 2);
          }
          await page.getByRole('button', { name: 'Restart after ending' }).click();
          await waitRevision(page, 5);
          assert.match(await page.locator('#momentHeading').innerText(), /Attempt 2.*Revision 5/);
          const { data: saved, error: savedError } = await admin.from('tabletop_sessions')
            .select('revision,status,attempt').eq('owner_id', before.authUserId).single();
          assert.ifError(savedError);
          assert.deepEqual({ revision: saved.revision, status: saved.status, attempt: saved.attempt },
            { revision: 5, status: 'active', attempt: 2 });
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.getByRole('button', { name: 'Session started' }).waitFor();
          assert.match(await page.locator('#momentHeading').innerText(), /Attempt 2.*Revision 5/);
        } else {
          const overflow = await page.evaluate(() =>
            document.documentElement.scrollWidth - document.documentElement.clientWidth);
          assert.ok(overflow <= 2, `horizontal overflow at ${width}px: ${overflow}`);
        }

        assert.ok(authenticatedEdgeActions >= (width === 1360 ? 8 : 3),
          'browser must send authenticated Edge requests and reload the saved state');
        assert.deepEqual(errors, [], 'no external requests, page JS errors, or invalid Edge credentials');
        console.log(`PASS P4G ${width}px: real Chrome Auth JWT → Edge → saved SQL → reload`);
      } catch(error) {
        const announcement=await page.locator('#announcement').textContent().catch(()=>null);
        throw new Error(`P4G ${width}px: ${error.message}; browser errors: ${errors.join(' | ')}; status: ${announcement || 'unavailable'}`);
      } finally { await context.close(); }
    }
    const {verifyNarrativeBrowser}=await import('./narrative-browser-verification.mjs');
    await verifyNarrativeBrowser({browser,url,publicKey,admin});
    const {verifyMainTurnBrowser}=await import('./main-turn-browser-verification.mjs');
    await verifyMainTurnBrowser({browser,url,publicKey,admin,sql});
    assert.equal(accountIds.size, 3);
    console.log('PASS P4G three independent real-browser anonymous accounts and private storage');
  } finally {
    if (browser) await browser.close();
    if (fixture) await fixture.close();
  }
}
