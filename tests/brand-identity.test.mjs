import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const publicHost = 'https://living-worlds-andrew-lam-singapore.vercel.app';

test('Living Worlds is the only customer-facing product name', () => {
  for (const path of ['index.html', 'product-previews.html', 'docs/repository-banner.svg']) {
    const content = read(path);
    assert.match(content, /Living Worlds|LIVING WORLDS/, `${path} uses the Living Worlds identity`);
    assert.doesNotMatch(content, /Game Platform|GAME PLATFORM/, `${path} does not expose the retired brand`);
  }
  assert.equal(JSON.parse(read('package.json')).name, 'living-worlds');
});

test('public metadata uses the verified Living Worlds domain', () => {
  assert.ok(read('index.html').includes(`<link rel="canonical" href="${publicHost}/">`));
  assert.ok(read('product-previews.html').includes(`<link rel="canonical" href="${publicHost}/product-previews">`));
  assert.ok(read('robots.txt').includes(`${publicHost}/sitemap.xml`));
  assert.ok(read('sitemap.xml').includes(`${publicHost}/`));
  assert.ok(read('ecosystem-link.js').includes(`${publicHost}/`));
});

test('the public showcase promotes only current Living Worlds imagery and honest previews', () => {
  const showcase = read('product-previews.html');
  assert.doesNotMatch(showcase, /<video\b|live-capture-v2-|game-trailer-60s|game-teaser-15s/,
    'historical pre-rename recordings must not be presented as current product videos');
  assert.match(showcase, /Interface preview only/);
  assert.match(showcase, /saved, server-backed tabletop mode is not yet publicly playable/);
  assert.match(showcase, /browser-only practice adventure/);
  assert.match(showcase, /Read the deployment status and release gates/);
  const status = read('docs/PRODUCTION_DEPLOYMENT_STATUS_20261129.md');
  assert.match(status, /Tabletop Mode is not a live playable or saved game/);
  assert.match(status, /NO-GO/);
  for (const asset of ['ashen-gate-cast.webp', 'neon-midnight-cast.webp',
    'last-expedition-cast.webp', 'ashen-gate.webp']) {
    assert.ok(showcase.includes(`/assets/worlds/${asset}`));
    assert.ok(existsSync(new URL(`../assets/worlds/${asset}`, import.meta.url)));
  }
  assert.match(read('index.html'), /Play The Broken Seal/);
});

test('the adventure gateway offers clearly labelled disposable practice without implying saved play is live', () => {
  const home = read('index.html');
  const showcase = read('product-previews.html');
  const css = read('adventure-gateway.css');

  assert.match(home, /class="dashboard-hero gateway-hero"/);
  assert.match(home, /class="gateway-hero-art"/);
  assert.doesNotMatch(home, /class="mode-gateway"/, 'discovery is not duplicated below the hero');
  assert.match(home, /class="tabletop-spotlight" aria-labelledby="tabletop-spotlight-title"/);
  assert.match(home, /THE BROKEN SEAL · REGIONAL MAP/);
  assert.match(home, /FREE BROWSER PRACTICE/);
  assert.match(home, /Reloading resets progress/);
  assert.ok(home.indexOf('class="tabletop-spotlight"') < home.indexOf('id="story-openings"'),
    'the tabletop spotlight appears before the narrative story grid');
  assert.ok(home.indexOf('gateway-cta gateway-cta-primary" href="/tabletop/practice"') > 0,
    'tabletop discovery is the primary action in the hero');
  assert.match(home, /href="#story-openings"/);
  assert.match(home, /Read the opening scene, choose one of three actions, then see the result/);
  assert.match(home, /visit the Watchtower for a clue/);
  assert.match(home, /Guest progress stays with this browser/);
  const connecting = home.slice(home.indexOf('id="auth"'), home.indexOf('id="dashboard"'));
  assert.match(connecting, /href="\/tabletop\/practice"/, 'practice remains reachable before guest access connects');
  assert.match(home, /id="story-openings"/);
  assert.match(home, /href="\/tabletop\/practice"/);
  assert.doesNotMatch(home, /href="\/tabletop\/"/, 'the live dashboard must not link directly to unreleased tabletop mode');
  assert.match(showcase, /<section id="tabletop" class="tabletop"/);
  assert.match(home, /\/adventure-gateway\.css\?v=2/);
  assert.match(css, /\.tabletop-spotlight \{/);
  for (const asset of ['ashen-gate-cast.webp', 'neon-midnight-cast.webp', 'last-expedition-cast.webp', 'ashen-gate.webp']) {
    assert.match(css + home, new RegExp(asset.replace('.', '\\.')));
  }
  assert.match(css, /@media \(max-width: 430px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  for (const selector of ['id="campaigns"', 'id="newCampaign"', 'id="joinCampaign"', 'id="guestRetry"']) {
    assert.ok(home.includes(selector), `${selector} still exists`);
  }
});

test('outdated public capture URLs are retired through a narrow Vercel redirect', () => {
  const redirects = JSON.parse(read('vercel.json')).redirects;
  assert.deepEqual(redirects, [{
    source: '/assets/previews/live-capture-v2-20261024-45a79efc/:path*',
    destination: '/product-previews',
    permanent: true,
  }]);
  assert.doesNotMatch(read('product-previews.html'), /live-capture-v2-20261024-45a79efc/);
});
