import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createTabletopHttpHandler, executeTabletopRequest, TabletopServiceError, validateTabletopRequest } from '../supabase/functions/_shared/tabletop-service.js';
import { actTabletop, requestTabletop, snapshotTabletop, startTabletop, TabletopClientError } from '../src/tabletop/api-client.js';

const owner = '10000000-0000-4000-8000-000000000001';
const outsider = '10000000-0000-4000-8000-000000000002';
const spectator = '10000000-0000-4000-8000-000000000003';
const campaign = '20000000-0000-4000-8000-000000000001';
const requestId = () => randomUUID();
const startBody = (id = requestId()) => ({ operation: 'START', campaign_id: campaign, client_request_id: id });
const readBody = (id) => ({ operation: 'SNAPSHOT', session_id: id });
const actionBody = (id, revision, action, rid = requestId()) => ({ operation: 'ACTION', session_id: id, expected_revision: revision, client_request_id: rid, action });
const copy = (value) => structuredClone(value);

/** Deterministic transaction-shaped adapter; the SQL migration is the actual lock/commit authority. */
function memoryRpc() {
  const sessions = new Map();
  const receipts = new Map();
  const roles = new Map([[owner, 'OWNER'], [spectator, 'SPECTATOR']]);
  const calls = [];
  const allowed = (id) => ['OWNER', 'GM', 'PLAYER'].includes(roles.get(id));
  const key = (sessionId, rid) => `${sessionId}/${rid}`;
  const forbidden = (code) => ({ data: null, error: { message: code } });
  const rpc = async (name, args) => {
    calls.push({ name, args: copy(args) });
    if (name === 'tabletop_start_session') {
      if (!allowed(args.p_actor_id)) return forbidden('tabletop_forbidden');
      for (const [id, session] of sessions) {
        if (session.owner === args.p_actor_id && session.campaign === args.p_campaign_id && session.initial === args.p_request_id) {
          return { data: copy(receipts.get(key(id, args.p_request_id))), error: null };
        }
        if (session.owner === args.p_actor_id && session.campaign === args.p_campaign_id && session.state.status === 'active') return forbidden('tabletop_active_session_exists');
      }
      const id = randomUUID();
      const response = { session_id: id, revision: 0, state: copy(args.p_initial_state), event: copy(args.p_initial_state.history[0]) };
      sessions.set(id, { owner: args.p_actor_id, campaign: args.p_campaign_id, initial: args.p_request_id, state: copy(args.p_initial_state) });
      receipts.set(key(id, args.p_request_id), copy(response));
      return { data: copy(response), error: null };
    }
    const session = sessions.get(args.p_session_id);
    if (!session || session.owner !== args.p_actor_id || !allowed(args.p_actor_id)) return forbidden('tabletop_not_found');
    if (name === 'tabletop_session_read') {
      const receipt = args.p_request_id && receipts.get(key(args.p_session_id, args.p_request_id));
      return { data: receipt ? { receipt: copy(receipt) } : { session_id: args.p_session_id, revision: session.state.revision, state: copy(session.state) }, error: null };
    }
    if (name === 'tabletop_commit_action') {
      const receipt = receipts.get(key(args.p_session_id, args.p_request_id));
      if (receipt) return { data: copy(receipt), error: null };
      if (session.state.revision !== args.p_expected_revision) return forbidden('tabletop_stale_revision');
      if (args.p_next_state.revision !== args.p_expected_revision + 1) return forbidden('tabletop_invalid_state');
      session.state = copy(args.p_next_state);
      const response = { session_id: args.p_session_id, revision: session.state.revision, state: copy(session.state), event: copy(session.state.history.at(-1)) };
      receipts.set(key(args.p_session_id, args.p_request_id), copy(response));
      return { data: copy(response), error: null };
    }
    throw new Error(`Unexpected RPC ${name}`);
  };
  return { rpc, sessions, receipts, calls, roles };
}

const rejectCode = async (promise, code, status) => assert.rejects(promise, (e) =>
  e instanceof TabletopServiceError && e.code === code && e.status === status);

test('strict request grammar blocks forged card, unknown fields and missing idempotency UUID', () => {
  const valid = startBody();
  assert.deepEqual(validateTabletopRequest(valid), valid);
  for (const bad of [
    { operation: 'START', campaign_id: campaign },
    { ...startBody(), seed: 37 },
    { operation: 'ACTION', session_id: campaign, client_request_id: requestId(), expected_revision: -1, action: { type: 'MOVE', destination: 'gatehouse' } },
    actionBody(campaign, 0, { type: 'PLAY_CARD', card_id: 'focus:1', privilege: true }),
    actionBody(campaign, 0, { type: 'RESTART', seed: 17 }),
    { operation: 'SNAPSHOT', session_id: campaign, user_id: owner },
    { operation: 'ADMIN' },
  ]) assert.throws(() => validateTabletopRequest(bad), TabletopServiceError);
});

test('owner starts one session, resumes it, and receives exact duplicate START result', async () => {
  const db = memoryRpc();
  const body = startBody();
  const started = await executeTabletopRequest(body, owner, db.rpc);
  assert.equal(started.state.revision, 0);
  assert.equal(started.state.day, 1);
  assert.equal(started.state.hand.length, 3);
  assert.deepEqual(await executeTabletopRequest(body, owner, db.rpc), started);
  const restored = await executeTabletopRequest(readBody(started.session_id), owner, db.rpc);
  assert.deepEqual(restored.state, started.state);
  await rejectCode(executeTabletopRequest(startBody(), owner, db.rpc), 'tabletop_active_session_exists', 409);
  assert.equal(db.sessions.size, 1);
});

test('outsider and spectator can neither start nor view another hand or commit an action', async () => {
  const db = memoryRpc();
  await rejectCode(executeTabletopRequest(startBody(), outsider, db.rpc), 'tabletop_forbidden', 403);
  await rejectCode(executeTabletopRequest(startBody(), spectator, db.rpc), 'tabletop_forbidden', 403);
  const live = await executeTabletopRequest(startBody(), owner, db.rpc);
  await rejectCode(executeTabletopRequest(readBody(live.session_id), outsider, db.rpc), 'tabletop_not_found', 404);
  await rejectCode(executeTabletopRequest(readBody(live.session_id), spectator, db.rpc), 'tabletop_not_found', 404);
  await rejectCode(executeTabletopRequest(actionBody(live.session_id, 0, { type: 'MOVE', destination: 'lantern-market' }), spectator, db.rpc), 'tabletop_not_found', 404);
  db.roles.set(owner, 'SPECTATOR');
  await rejectCode(executeTabletopRequest(readBody(live.session_id), owner, db.rpc), 'tabletop_not_found', 404);
  assert.equal(db.sessions.get(live.session_id).state.revision, 0);
});

test('atomic revision conflict permits one winner, while a repeated request replays its original receipt', async () => {
  const db = memoryRpc();
  const started = await executeTabletopRequest(startBody(), owner, db.rpc);
  const rid = requestId();
  const move = actionBody(started.session_id, 0, { type: 'MOVE', destination: 'lantern-market' }, rid);
  const moved = await executeTabletopRequest(move, owner, db.rpc);
  assert.equal(moved.revision, 1);
  assert.equal(moved.state.location, 'lantern-market');
  await rejectCode(executeTabletopRequest(actionBody(started.session_id, 0, { type: 'MOVE', destination: 'ashfield-crossing' }), owner, db.rpc), 'stale_revision', 409);
  const advanced = await executeTabletopRequest(actionBody(started.session_id, 1, { type: 'MOVE', destination: 'watchtower' }), owner, db.rpc);
  assert.equal(advanced.revision, 2);
  assert.deepEqual(await executeTabletopRequest(move, owner, db.rpc), moved, 'request receipt remains exact after later turns');
  assert.equal(db.sessions.get(started.session_id).state.revision, 2);

  const [one, two] = await Promise.allSettled([
    executeTabletopRequest(actionBody(started.session_id, 2, { type: 'MOVE', destination: 'whisper-grove' }), owner, db.rpc),
    executeTabletopRequest(actionBody(started.session_id, 2, { type: 'MOVE', destination: 'lantern-market' }), owner, db.rpc),
  ]);
  assert.equal([one, two].filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal([one, two].filter((r) => r.status === 'rejected').length, 1);
  assert.equal(db.sessions.get(started.session_id).state.revision, 3);
});

test('illegal actions do not create a commit receipt or consume an action point', async () => {
  const db = memoryRpc();
  const started = await executeTabletopRequest(startBody(), owner, db.rpc);
  const bad = actionBody(started.session_id, 0, { type: 'MOVE', destination: 'old-archive' });
  await rejectCode(executeTabletopRequest(bad, owner, db.rpc), 'nonadjacent_move', 422);
  const badCard = actionBody(started.session_id, 0, { type: 'PLAY_CARD', card_id: 'mend:7' });
  await rejectCode(executeTabletopRequest(badCard, owner, db.rpc), 'card_not_in_hand', 422);
  assert.equal(db.calls.filter((c) => c.name === 'tabletop_commit_action').length, 0);
  assert.equal(db.sessions.get(started.session_id).state.actionPoints, 3);
});

test('third-nightfall failure, persisted reload and RESTART preserve a monotonic revision', async () => {
  const db = memoryRpc();
  let state = await executeTabletopRequest(startBody(), owner, db.rpc);
  for (let turn = 0; turn < 3; turn++) state = await executeTabletopRequest(actionBody(state.session_id, state.revision, { type: 'END_TURN' }), owner, db.rpc);
  assert.equal(state.state.status, 'lost');
  assert.equal((await executeTabletopRequest(readBody(state.session_id), owner, db.rpc)).state.status, 'lost');
  const resumed = await executeTabletopRequest(actionBody(state.session_id, state.revision, { type: 'RESTART' }), owner, db.rpc);
  assert.equal(resumed.state.attempt, 2);
  assert.equal(resumed.state.day, 1);
  assert.equal(resumed.revision, state.revision + 1);
  assert.equal(db.sessions.get(state.session_id).state.revision, resumed.revision);
});

test('HTTP boundary requires verified bearer, rejects alien origins and handles duplicate POST safely', async () => {
  const db = memoryRpc();
  const server = createTabletopHttpHandler({
    authenticate: async (token) => token === 'verified.jwt' ? owner : null,
    rpc: db.rpc,
    allowedOrigin: (origin) => origin === 'https://living-worlds-andrew-lam-singapore.vercel.app' ? origin : null,
  });
  const url = 'https://example.test/functions/v1/tabletop-action';
  const make = (body, token = 'verified.jwt', origin = 'https://living-worlds-andrew-lam-singapore.vercel.app') =>
    new Request(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, Origin: origin }, body: JSON.stringify(body) });
  assert.equal((await server(new Request(url, { method: 'GET' }))).status, 405);
  assert.equal((await server(make(startBody(), 'wrong'))).status, 401);
  assert.equal((await server(new Request(url, { method: 'POST' }))).status, 401);
  assert.equal((await server(make(startBody(), 'verified.jwt', 'https://evil.test'))).status, 403);
  assert.equal((await server(new Request(url, { method: 'OPTIONS', headers: { Origin: 'https://living-worlds-andrew-lam-singapore.vercel.app' } }))).status, 204);
  const preflight = await server(new Request(url, { method: 'OPTIONS', headers: {
    Origin: 'https://living-worlds-andrew-lam-singapore.vercel.app',
    'Access-Control-Request-Headers': 'authorization, apikey, content-type, x-region',
  } }));
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /x-region/);
  const request = startBody();
  const first = await server(make(request));
  assert.equal(first.status, 200);
  const firstData = await first.json();
  const again = await server(make(request));
  assert.deepEqual(await again.json(), firstData);
  assert.equal((await server(make(readBody(firstData.session_id)))).status, 200);
});

test('browser transport sends only publishable client credentials and retains idempotency UUID after timeout', async () => {
  const id = requestId();
  const sessionId = requestId();
  const base = { url: 'https://example.supabase.co', key: 'sb_publishable_test', token: 'a.user.jwt' };
  const captured = [];
  const fetchImpl = async (url, options) => {
    captured.push({ url, options });
    return { ok: true, status: 200, json: async () => ({ session_id: sessionId, revision: 0, state: { status: 'active' } }) };
  };
  await startTabletop({ ...base, campaignId: campaign, clientRequestId: id, fetchImpl });
  await snapshotTabletop({ ...base, sessionId, fetchImpl });
  await actTabletop({ ...base, sessionId, clientRequestId: id, expectedRevision: 0, action: { type: 'MOVE', destination: 'lantern-market' }, fetchImpl });
  assert.equal(captured.length, 3);
  assert.ok(captured.every((c) => c.url === 'https://example.supabase.co/functions/v1/tabletop-action'));
  assert.ok(captured.every((c) => c.options.headers.apikey === base.key && c.options.headers.Authorization === `Bearer ${base.token}`));
  assert.equal(JSON.parse(captured[0].options.body).client_request_id, id);
  assert.equal(JSON.parse(captured[2].options.body).client_request_id, id);
  await assert.rejects(requestTabletop({ ...base, body: startBody(id), fetchImpl: async () => { throw new Error('timeout'); } }),
    (e) => e instanceof TabletopClientError && e.code === 'network_uncertain');
  for (const url of ['http://example.supabase.co', 'https://person:secret@example.supabase.co',
    'https://example.supabase.co?redirect=elsewhere', 'https://example.supabase.co/other']) {
    await assert.rejects(requestTabletop({ ...base, url, body: startBody(id), fetchImpl }),
      (e) => e instanceof TabletopClientError && e.code === 'invalid_client_configuration');
  }
});

test('server rejects a malformed or cross-session RPC response instead of trusting it', async () => {
  const db = memoryRpc();
  const started = await executeTabletopRequest(startBody(), owner, db.rpc);
  await rejectCode(executeTabletopRequest(readBody(started.session_id), owner, async (name, args) => {
    const result = await db.rpc(name, args);
    if (name === 'tabletop_session_read') result.data.session_id = outsider;
    return result;
  }), 'tabletop_corrupt_state', 503);
});

test('SQL contract uses private hands, member-read-only public tables and service-only mutation RPCs', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261129111053_tabletop_sessions_v1.sql', import.meta.url), 'utf8');
  const edge = readFileSync(new URL('../supabase/functions/tabletop-action/index.ts', import.meta.url), 'utf8');
  assert.match(sql, /private\.tabletop_player_state/);
  assert.match(sql, /private\.tabletop_receipts/);
  assert.match(sql, /force row level security/);
  assert.match(sql, /private\.is_campaign_member/);
  assert.match(sql, /grant select on public\.tabletop_sessions, public\.tabletop_events to authenticated/);
  assert.match(sql, /revoke all on function public\.tabletop_commit_action.*from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.tabletop_commit_action.*to service_role/);
  assert.match(sql, /for update/);
  assert.match(sql, /v_session\.revision <> p_expected_revision/);
  assert.doesNotMatch(sql, /update public\.(campaigns|game_sessions|game_turns|campaign_memory)/);
  assert.match(edge, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(edge, /auth\.getUser\(token\)/);
  assert.doesNotMatch(readFileSync(new URL('../tabletop/tabletop.js', import.meta.url), 'utf8'), /api-client|tabletop-action/);
});


test('reused action identifiers reject conflicting revision, type and destination', async () => {
  const db = memoryRpc();
  const started = await executeTabletopRequest(startBody(), owner, db.rpc);
  const move = actionBody(started.session_id, 0, { type: 'MOVE', destination: 'lantern-market' });
  const committed = await executeTabletopRequest(move, owner, db.rpc);
  for (const conflict of [
    { ...move, expected_revision: 1 },
    { ...move, action: { type: 'END_TURN' } },
    { ...move, action: { type: 'MOVE', destination: 'ashfield-crossing' } },
  ]) await rejectCode(executeTabletopRequest(conflict, owner, db.rpc), 'tabletop_request_conflict', 409);
  assert.deepEqual(await executeTabletopRequest(move, owner, db.rpc), committed);
  assert.equal(db.sessions.get(started.session_id).state.revision, 1);
});

test('concurrent conflicting actions with one request ID return one success', async () => {
  const db = memoryRpc();
  const started = await executeTabletopRequest(startBody(), owner, db.rpc);
  const rid = requestId();
  const results = await Promise.allSettled([
    executeTabletopRequest(actionBody(started.session_id, 0, { type: 'MOVE', destination: 'lantern-market' }, rid), owner, db.rpc),
    executeTabletopRequest(actionBody(started.session_id, 0, { type: 'END_TURN' }, rid), owner, db.rpc),
  ]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const rejected = results.find(r => r.status === 'rejected');
  assert.equal(rejected.reason.code, 'tabletop_request_conflict');
  assert.equal(db.sessions.get(started.session_id).state.revision, 1);
});

test('card receipt rejects another instance of the same card type', async () => {
  const db = memoryRpc();
  const started = await executeTabletopRequest(startBody(), owner, db.rpc);
  const row = db.sessions.get(started.session_id);
  // Arrange two real scout instances in hand without changing the card inventory.
  const all = [...row.state.hand, ...row.state.deck, ...row.state.discard];
  const scouts = all.filter(id => id.startsWith('scout:'));
  assert.ok(scouts.length >= 2);
  const other = all.find(id => !scouts.includes(id));
  row.state.hand = [scouts[0], scouts[1], other];
  row.state.deck = all.filter(id => !row.state.hand.includes(id));
  row.state.discard = [];
  const body = actionBody(started.session_id, 0, { type: 'PLAY_CARD', card_id: scouts[0] });
  const conflicting = { ...body, action: { type: 'PLAY_CARD', card_id: scouts[1] } };
  const results = await Promise.allSettled([
    executeTabletopRequest(body, owner, db.rpc),
    executeTabletopRequest(conflicting, owner, db.rpc),
  ]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  assert.equal(results[1].reason.code, 'tabletop_request_conflict');
  const committed = results[0].value;
  assert.equal(committed.state.discard.at(-1), scouts[0]);
  assert.equal(committed.event.detail, 'scout');
  await rejectCode(executeTabletopRequest(conflicting, owner, db.rpc), 'tabletop_request_conflict', 409);
  await executeTabletopRequest(actionBody(started.session_id, 1, { type: 'END_TURN' }), owner, db.rpc);
  assert.deepEqual(await executeTabletopRequest(body, owner, db.rpc), committed);
  assert.equal(row.state.revision, 2);
});
