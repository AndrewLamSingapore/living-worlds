import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createLocalTabletopController, LocalTabletopControllerError } from '../src/tabletop/local-controller.js';
import { createLocalTabletopRpc, LOCAL_ACTOR_ID, LOCAL_CAMPAIGN_ID } from '../src/tabletop/local-rpc.js';
import { executeTabletopRequest } from '../supabase/functions/_shared/tabletop-service.js';
import { startLocalTabletopServer } from '../scripts/tabletop-local-server.mjs';
import { DEMO_STAGES } from '../src/tabletop/demo-data.js';

const memoryStorage = () => {
  const values = new Map();
  return { values,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
};
const body = (sessionId, revision, action, requestId = randomUUID()) => ({
  operation: 'ACTION', session_id: sessionId, client_request_id: requestId,
  expected_revision: revision, action,
});

test('local P4 controller commits actions, resumes on reload and never caches a private snapshot in browser storage', async () => {
  const store = memoryStorage();
  const backend = createLocalTabletopRpc();
  const transport = payload => executeTabletopRequest(payload, LOCAL_ACTOR_ID, backend.rpc);
  const first = createLocalTabletopController({ transport, storage: store, idFactory: randomUUID, campaignId: LOCAL_CAMPAIGN_ID });
  const started = await first.start();
  assert.equal(started.state.revision, 0);
  assert.equal(started.state.hand.length, 3);
  const moved = await first.act({ type: 'MOVE', destination: 'lantern-market' });
  assert.equal(moved.state.location, 'lantern-market');
  assert.equal(moved.revision, 1);
  assert.equal(backend.statistics().events, 2);
  const afterReload = createLocalTabletopController({ transport, storage: store, idFactory: randomUUID, campaignId: LOCAL_CAMPAIGN_ID });
  assert.equal(afterReload.sessionId, started.session_id);
  assert.deepEqual((await afterReload.refresh()).state, moved.state);
  assert.deepEqual((await afterReload.start()).state, moved.state);
  assert.equal(backend.statistics().sessions, 1);
  assert.ok([...store.values.values()].every(value => !value.includes('deck') && !value.includes('hand')));
});

test('ambiguous committed request keeps the exact idempotency envelope across reload and retry', async () => {
  const store = memoryStorage();
  const backend = createLocalTabletopRpc();
  let loseReply = true;
  const transport = async payload => {
    const reply = await executeTabletopRequest(payload, LOCAL_ACTOR_ID, backend.rpc);
    if (payload.operation === 'ACTION' && loseReply) {
      loseReply = false;
      throw Object.assign(new Error('network_uncertain'), { code: 'network_uncertain' });
    }
    return reply;
  };
  const first = createLocalTabletopController({ transport, storage: store, idFactory: randomUUID, campaignId: LOCAL_CAMPAIGN_ID });
  await first.start();
  await assert.rejects(first.act({ type: 'MOVE', destination: 'lantern-market' }), error => error.code === 'network_uncertain');
  assert.equal(first.state.revision, 0);
  assert.equal(backend.statistics().events, 2, 'the server committed once despite lost response');
  assert.equal(first.pending().expected_revision, 0);
  await assert.rejects(first.act({ type: 'END_TURN' }), error => error instanceof LocalTabletopControllerError && error.code === 'pending_request_needs_resolution');
  const afterReload = createLocalTabletopController({ transport, storage: store, idFactory: randomUUID, campaignId: LOCAL_CAMPAIGN_ID });
  assert.equal((await afterReload.refresh()).revision, 1);
  assert.equal(afterReload.pending().action.type, 'MOVE');
  const replay = await afterReload.resolvePending();
  assert.equal(replay.revision, 1);
  assert.equal(backend.statistics().events, 2, 'retry returned receipt without double spend');
  assert.equal(afterReload.pending(), null);
});

test('local controller catches stale actor requests and reconciles to authoritative state', async () => {
  const backend = createLocalTabletopRpc();
  const transport = payload => executeTabletopRequest(payload, LOCAL_ACTOR_ID, backend.rpc);
  const a = createLocalTabletopController({ transport, storage: memoryStorage(), idFactory: randomUUID, campaignId: LOCAL_CAMPAIGN_ID });
  const started = await a.start();
  const storeB = memoryStorage();
  storeB.setItem(`living-worlds-tabletop-local-v1:${LOCAL_CAMPAIGN_ID}:session`, started.session_id);
  const b = createLocalTabletopController({ transport, storage: storeB, idFactory: randomUUID, campaignId: LOCAL_CAMPAIGN_ID });
  await b.refresh();
  await a.act({ type: 'MOVE', destination: 'lantern-market' });
  await assert.rejects(b.act({ type: 'END_TURN' }), error => error.code === 'stale_revision');
  assert.equal(b.pending(), null);
  assert.equal(b.state.revision, 1);
  assert.equal(backend.statistics().events, 2);
});

test('a restarted disposable server clears only its unrecoverable local session pointer', async () => {
  const storage = memoryStorage();
  const key = `living-worlds-tabletop-local-v1:${LOCAL_CAMPAIGN_ID}:session`;
  storage.setItem(key, randomUUID());
  const backend = createLocalTabletopRpc();
  const controller = createLocalTabletopController({
    transport: payload => executeTabletopRequest(payload, LOCAL_ACTOR_ID, backend.rpc),
    storage, idFactory: randomUUID, campaignId: LOCAL_CAMPAIGN_ID,
  });
  await assert.rejects(controller.refresh(), error => error.code === 'tabletop_not_found');
  assert.equal(controller.sessionId, null);
  assert.equal(storage.getItem(key), null);
  assert.equal((await controller.start()).revision, 0);
});

test('localhost-only server serves the P2 board and rejects external origins, bad auth and file paths', async t => {
  const server = await startLocalTabletopServer({ port: 0 });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.port}`;
  const page = await fetch(`${base}/tabletop/?play=local`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /The Broken/);
  assert.equal((await fetch(`${base}/tabletop/tabletop-local.js`)).status, 200);
  assert.equal((await fetch(`${base}/tabletop/tabletop-play.js`)).status, 200);
  assert.equal((await fetch(`${base}/.env`)).status, 404);
  assert.equal((await fetch(`${base}/supabase/migrations/20261129111053_tabletop_sessions_v1.sql`)).status, 404);
  const make = (payload, token = 'local-playtest-only', origin = base) => fetch(`${base}/_dev/tabletop`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const start = { operation: 'START', campaign_id: LOCAL_CAMPAIGN_ID, client_request_id: randomUUID() };
  assert.equal((await make(start, 'wrong-token')).status, 401);
  assert.equal((await make(start, 'local-playtest-only', 'https://evil.test')).status, 403);
  assert.equal((await make({ ...start, campaign_id: randomUUID() })).status, 403);
  const started = await (await make(start)).json();
  assert.equal(started.revision, 0);
  assert.equal((await make(body(started.session_id, 0, { type: 'MOVE', destination: 'old-archive' }))).status, 422);
  assert.equal(server.statistics().events, 1);
});

test('actual loopback HTTP flow wins, reloads, replays, restarts and loses with server-committed state', async t => {
  const server = await startLocalTabletopServer({ port: 0 });
  t.after(() => server.close());
  const endpoint = `http://127.0.0.1:${server.port}/_dev/tabletop`;
  const send = async payload => {
    const response = await fetch(endpoint, { method: 'POST', headers: {
      Authorization: 'Bearer local-playtest-only', 'Content-Type': 'application/json',
    }, body: JSON.stringify(payload) });
    const data = await response.json();
    if (!response.ok) throw new Error(`${response.status}: ${data.error}`);
    return data;
  };
  let result = await send({ operation: 'START', campaign_id: LOCAL_CAMPAIGN_ID, client_request_id: randomUUID() });
  const sessionId = result.session_id;
  for (const action of DEMO_STAGES[4].actions) {
    const request = body(sessionId, result.revision, action);
    result = await send(request);
    assert.deepEqual(await send({ operation: 'SNAPSHOT', session_id: sessionId }),
      { session_id: sessionId, revision: result.revision, state: result.state });
    const replay = await send(request);
    assert.deepEqual(replay, result);
  }
  assert.equal(result.state.status, 'won');
  assert.equal(result.state.objectives.sealRestored, true);
  result = await send(body(sessionId, result.revision, { type: 'RESTART' }));
  assert.equal(result.state.attempt, 2);
  assert.equal(result.state.status, 'active');
  for (let i = 0; i < 3; i++) result = await send(body(sessionId, result.revision, { type: 'END_TURN' }));
  assert.equal(result.state.status, 'lost');
  assert.equal(result.state.outcome, 'third_nightfall');
  assert.equal(server.statistics().sessions, 1);
  assert.equal(server.statistics().events, result.revision + 1);
});

test('public preview remains read-only and development gameplay is gated to loopback', () => {
  const entry = readFileSync(new URL('../tabletop/tabletop.js', import.meta.url), 'utf8');
  const local = readFileSync(new URL('../tabletop/tabletop-local.js', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../scripts/tabletop-local-server.mjs', import.meta.url), 'utf8');
  const publicHtml = readFileSync(new URL('../tabletop/index.html', import.meta.url), 'utf8');
  assert.match(entry, /\^\(localhost\|127\\\.0\\\.0\\\.1\)\$/);
  assert.match(entry, /get\('play'\) === 'local'/);
  assert.match(publicHtml, /noindex, nofollow/);
  assert.doesNotMatch(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /href="\/tabletop\/"/);
  assert.doesNotMatch(entry, /api-client|tabletop-action|applyTabletopAction/);
  assert.match(server, /const HOST = '127\.0\.0\.1'/);
  assert.doesNotMatch(local, /SUPABASE_SERVICE_ROLE_KEY|supabase\.co|auth\.signInAnonymously/);
});

test('recovered older receipt never rolls back a newer confirmed snapshot', async () => {
  const store = memoryStorage(), backend = createLocalTabletopRpc();
  let loseReply = true;
  const transport = async payload => {
    const reply = await executeTabletopRequest(payload, LOCAL_ACTOR_ID, backend.rpc);
    if (payload.operation === 'ACTION' && loseReply) {
      loseReply = false;
      throw Object.assign(new Error('network_uncertain'), { code:'network_uncertain' });
    }
    return { ...reply, characters: [{ name: `Memory at revision ${reply.revision}` }] };
  };
  const first = createLocalTabletopController({transport,storage:store,idFactory:randomUUID,campaignId:LOCAL_CAMPAIGN_ID});
  const started = await first.start();
  await assert.rejects(first.act({type:'MOVE',destination:'lantern-market'}), /network_uncertain/);
  const newer = await transport(body(started.session_id,1,{type:'END_TURN'}));
  assert.equal(newer.revision,2);
  await first.refresh();
  const recovered = await first.resolvePending();
  assert.equal(recovered.revision,2);
  assert.deepEqual(first.state,newer.state);
  assert.deepEqual(first.characters,newer.characters);
  assert.deepEqual(recovered.characters,newer.characters);
  assert.deepEqual(recovered.state,newer.state);
  assert.equal(first.pending(),null);
  assert.equal(backend.statistics().events,3);
});

test('busy refresh cannot leave an unsent pending action', async () => {
  const store = memoryStorage(), backend = createLocalTabletopRpc();
  let release;
  let delay = false;
  const transport = async payload => {
    if (delay && payload.operation==='SNAPSHOT') await new Promise(resolve => { release=resolve; });
    return executeTabletopRequest(payload,LOCAL_ACTOR_ID,backend.rpc);
  };
  const game = createLocalTabletopController({transport,storage:store,idFactory:randomUUID,campaignId:LOCAL_CAMPAIGN_ID});
  await game.start();
  delay=true;
  const refreshing=game.refresh();
  try {
    await assert.rejects(game.act({type:'END_TURN'}), /request_in_progress/);
    assert.equal(game.pending(),null);
  } finally { release(); await refreshing; }
  assert.equal(game.state.revision,0);
});
