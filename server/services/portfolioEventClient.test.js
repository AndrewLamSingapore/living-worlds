import assert from 'node:assert/strict';
import { enqueueViaRelay, sendPortfolioEvent } from './portfolioEventClient.js';
import { asPortfolioEvent, simulateScenario } from './portfolioSimulation.js';
import { validatePortfolioEvent } from './generated/portfolio-contracts.js';

const event = asPortfolioEvent(simulateScenario({ seed: 'client-test', iterations: 10 }));
assert.equal(validatePortfolioEvent(event).valid, true);
assert.equal(validatePortfolioEvent({ ...event, source: 'orqevia' }).valid, true);
assert.equal(validatePortfolioEvent({ ...event, source: 'prime' }).valid, false);
let request;
const missing = await sendPortfolioEvent(event, { relayUrl: '', relayToken: '' });
assert.equal(missing.sent, false);

const sent = await sendPortfolioEvent(event, {
  relayUrl: 'https://portal.example/api/portfolio-relay', relayToken: 'test',
  fetchImpl: async (url, options) => { request = { url, options }; return { ok: true, json: async () => ({ ok: true, queued: true, event_id: event.event_id }) }; },
});
assert.equal(sent.sent, true);
assert.equal(sent.relay, true);
assert.equal(request.url, 'https://portal.example/api/portfolio-relay');
assert.equal(request.options.headers.authorization, 'Bearer test');
assert.equal(JSON.parse(request.options.body).action, 'publish');
assert.equal(JSON.parse(request.options.body).event.schema_version, '1.0.0');

const legacyKeys = ['PRIME_EVENT_URL', 'PRIME_BASE_URL', 'PRIME_SPINE_TOKEN'];
const previousLegacy = Object.fromEntries(legacyKeys.map(key => [key, process.env[key]]));
try {
  process.env.PRIME_EVENT_URL = 'https://retired.invalid/compat-events';
  process.env.PRIME_BASE_URL = 'https://retired.invalid';
  process.env.PRIME_SPINE_TOKEN = 'compat-fixture';
  const retired = await sendPortfolioEvent(event, {
    relayUrl: '', relayToken: '',
    fetchImpl: async () => { throw new Error('retired transport must never be called'); },
  });
  assert.equal(retired.sent, false);
} finally {
  for (const key of legacyKeys) {
    if (previousLegacy[key] === undefined) delete process.env[key];
    else process.env[key] = previousLegacy[key];
  }
}

const relayed = await enqueueViaRelay(event, {
  url: 'https://portal.example/api/portfolio-relay', token: 'relay-secret',
  fetchImpl: async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ ok: true, queued: true, event_id: event.event_id }) };
  },
});
assert.equal(relayed.queued, true);
assert.equal(request.options.headers.authorization, 'Bearer relay-secret');
assert.equal(JSON.parse(request.options.body).action, 'publish');
console.log('portfolio event client tests passed');

for (const receipt of [{ queued: true }, { ok: true, queued: true, event_id: 'different-event' }, { ok: false, queued: true, event_id: event.event_id }]) {
  const rejected = await enqueueViaRelay(event, {
    url: 'https://portal.example/api/portfolio-relay', token: 'fixture-token',
    fetchImpl: async (_url, options) => {
      assert.equal(options.redirect, 'error');
      return { ok: true, json: async () => receipt };
    },
  });
  assert.equal(rejected.queued, false);
}
await assert.rejects(enqueueViaRelay(event, { url: 'http://portal.example/relay', token: 'fixture-token', fetchImpl: async () => assert.fail('Unsafe endpoint reached transport') }), /Invalid portfolio relay endpoint/);
