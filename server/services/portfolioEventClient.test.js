import assert from 'node:assert/strict';
import { enqueueViaRelay, sendPortfolioEvent, readRelayReceipt } from './portfolioEventClient.js';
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

// The receipt reader is strictly source-, correlation- and event-bound.
const receipt = { event_id: event.event_id, correlation_id: event.correlation_id, source: event.source,
  evidence_level: event.evidence_level, relay_state: 'DELIVERED', settled_at: '2026-12-17T12:00:00Z',
  receipt_scope: 'portal_relay_settlement', independent_execution_verified: false };
const read = value => readRelayReceipt(event, {
  url: 'https://portal.example/api/portfolio-relay', token: 'receipt-fixture',
  fetchImpl: async (url, options) => {
    assert.equal(url, 'https://portal.example/api/portfolio-relay');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.authorization, 'Bearer receipt-fixture');
    assert.deepEqual(JSON.parse(options.body), { action: 'receipt', event_id: event.event_id });
    return { ok: true, json: async () => ({ ok: true, receipt: value }) };
  },
});
assert.deepEqual(await read({ ...receipt, private_payload: 'do-not-forward' }), { available: true, receipt });
assert.equal((await read({ ...receipt, relay_state: 'PENDING', settled_at: null })).available, true);
for (const altered of [{ event_id: 'foreign-id' }, { correlation_id: 'foreign-correlation' }, { source: 'velyqua' },
  { evidence_level: 'E5' }, { independent_execution_verified: true }, { receipt_scope: 'execution' },
  { relay_state: 'UNKNOWN' }, { settled_at: null }, { settled_at: 'invalid' }, { relay_state: 'PENDING' }]) {
  assert.deepEqual(await read({ ...receipt, ...altered }), { available: false, reason: 'invalid_relay_receipt' });
}
assert.deepEqual(await readRelayReceipt(event, { url: '', token: '' }), { available: false, reason: 'relay_not_configured' });
assert.deepEqual(await readRelayReceipt(event, { url: 'https://portal.example/relay', token: 'fixture',
  fetchImpl: async () => ({ ok: false, status: 404 }) }), { available: false, reason: 'receipt_not_found' });
await assert.rejects(readRelayReceipt(event, { url: 'http://portal.example/relay', token: 'fixture',
  fetchImpl: async () => assert.fail('Unsafe endpoint reached') }), /Invalid portfolio relay endpoint/);
await assert.rejects(readRelayReceipt({ ...event, source: 'velyqua' }, { url: 'https://portal.example/relay', token: 'fixture',
  fetchImpl: async () => assert.fail('Foreign source reached') }), /Invalid receipt source/);

// Exercise the existing approved synthetic-journey operator route; no live calls.
const { createHash } = await import('node:crypto');
const { default: handler } = await import('../../api/portfolio-events.js');
const approvalKeys = ['GATEHOUSE_RELAY_APPROVAL', 'PORTFOLIO_RELAY_URL', 'PORTFOLIO_RELAY_TOKEN'];
const savedApproval = Object.fromEntries(approvalKeys.map(key => [key, process.env[key]]));
const savedFetch = globalThis.fetch;
const operator = 'a'.repeat(64);
const approvedId = 'synthetic-approved-journey';
const approvedEvent = { ...event, event_id: approvedId, correlation_id: approvedId, event_type: 'game.journey.completed',
  payload: { synthetic_guest: true, run_id: approvedId } };
const approval = { expires_at: new Date(Date.now() + 60000).toISOString(),
  token_sha256: createHash('sha256').update(operator).digest('hex'), event: approvedEvent };
const approvedReceipt = { ...receipt, event_id: approvedId, correlation_id: approvedId };
let receiptCalls = 0;
const invoke = async (query = { action: 'receipt' }, token = operator, body = undefined) => {
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
  await handler({ method: 'POST', headers: { authorization: 'Bearer ' + token }, query, body }, res);
  return { code: res.code, body: res.body };
};
try {
  process.env.GATEHOUSE_RELAY_APPROVAL = JSON.stringify(approval);
  process.env.PORTFOLIO_RELAY_URL = 'https://portal.example/relay';
  process.env.PORTFOLIO_RELAY_TOKEN = 'fixture-producer';
  globalThis.fetch = async (url, options) => {
    receiptCalls++;
    assert.equal(url, 'https://portal.example/relay');
    assert.equal(options.headers.authorization, 'Bearer fixture-producer');
    assert.deepEqual(JSON.parse(options.body), { action: 'receipt', event_id: approvedId });
    return { ok: true, json: async () => ({ ok: true, receipt: approvedReceipt }) };
  };
  assert.equal((await invoke({ action: 'receipt' }, 'b'.repeat(64))).code, 401);
  assert.equal((await invoke({ action: 'receipt', event_id: 'foreign-id' })).code, 422);
  assert.equal((await invoke({ action: 'receipt' }, operator, { event_id: 'foreign-id' })).code, 422);
  assert.equal((await invoke({ action: ['receipt', 'receipt'] })).code, 422);
  assert.equal(receiptCalls, 0);
  assert.deepEqual(await invoke(), { code: 200, body: { available: true, receipt: approvedReceipt } });
  assert.equal(receiptCalls, 1);
  process.env.GATEHOUSE_RELAY_APPROVAL = JSON.stringify({ ...approval, expires_at: '2000-01-01T00:00:00Z' });
  assert.equal((await invoke()).code, 503);
  assert.equal(receiptCalls, 1);
} finally {
  globalThis.fetch = savedFetch;
  for (const [key, value] of Object.entries(savedApproval)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}
console.log('Source-bound settlement receipt and approved-journey operator tests passed');
