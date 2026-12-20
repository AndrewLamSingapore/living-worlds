/**
 * P4D live-Postgres verification inside the existing disposable recovery DB.
 * No connection strings, credentials, SQL network targets or host access here:
 * the isolated recovery owner injects all SQL execution functions.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { applyTabletopAction, createTabletopState } from '../supabase/functions/_shared/tabletop-rules.js';

const LITERAL = value => `'${String(value).replaceAll("'", "''")}'`;
const JSONB = value => `${LITERAL(JSON.stringify(value))}::jsonb`;
const spectatorId = '10000000-0000-0000-0000-000000000003';

/** SQL runner is permitted to access *only* the recovery-script-owned database. */
export async function verifyTabletopPostgres({ database, owner, outsider, campaign, sql, parallelSql, rejects, pass }) {
  if (database !== 'candidate' || [sql, parallelSql, rejects, pass].some(f => typeof f !== 'function')) {
    throw new Error('P4D Postgres check requires the disposable candidate only');
  }
  const exec = statement => sql(database, statement);
  const service = statement => `set local role service_role; ${statement}`;
  const actor = (id, statement) => `set local role authenticated; set local request.jwt.claim.sub=${LITERAL(id)}; ${statement}`;
  const startCall = (id, actorId) => service(`select public.tabletop_start_session(
    ${LITERAL(campaign)}::uuid, ${LITERAL(actorId)}::uuid, ${LITERAL(id)}::uuid, ${JSONB(initial)});`);
  const readCall = (id, actorId) => service(`select public.tabletop_session_read(
    ${LITERAL(id)}::uuid, ${LITERAL(actorId)}::uuid, null);`);
  const commitCall = (id, requestId, expected, type, next) => service(`select public.tabletop_commit_action(
    ${LITERAL(id)}::uuid, ${LITERAL(owner)}::uuid, ${LITERAL(requestId)}::uuid,
    ${expected}, ${LITERAL(type)}, ${JSONB(next)});`);

  // This third *synthetic* player belongs only to the candidate database.
  exec(`insert into auth.users(id) values (${LITERAL(spectatorId)}) on conflict do nothing;`);
  exec(service(`insert into public.campaign_members(campaign_id,user_id,role,status)
    values (${LITERAL(campaign)},${LITERAL(spectatorId)},'SPECTATOR','ACTIVE') on conflict do nothing;`));

  const initial = createTabletopState();
  const startId = randomUUID();
  const first = JSON.parse(exec(startCall(startId, owner)));
  assert.deepEqual(first.state, initial, 'SQL records the canonical server-only initial hand/deck');
  assert.equal(first.revision, 0);
  assert.deepEqual(JSON.parse(exec(startCall(startId, owner))), first, 'duplicate START is exact');
  assert.deepEqual(JSON.parse(exec(readCall(first.session_id, owner))).state, initial);
  rejects(database, startCall(randomUUID(), owner), /tabletop_active_session_exists/);
  rejects(database, startCall(randomUUID(), outsider), /tabletop_forbidden/);
  rejects(database, startCall(randomUUID(), spectatorId), /tabletop_forbidden/);
  rejects(database, readCall(first.session_id, outsider), /tabletop_not_found/);
  rejects(database, readCall(first.session_id, spectatorId), /tabletop_not_found/);

  assert.equal(exec(actor(owner, `select count(*) from public.tabletop_sessions where id=${LITERAL(first.session_id)};`)), '1');
  assert.equal(exec(actor(spectatorId, `select count(*) from public.tabletop_sessions where id=${LITERAL(first.session_id)};`)), '1', 'member may inspect sanitized public board');
  assert.equal(exec(actor(outsider, `select count(*) from public.tabletop_sessions where id=${LITERAL(first.session_id)};`)), '0');
  rejects(database, actor(owner, `select state from private.tabletop_player_state where session_id=${LITERAL(first.session_id)};`), /permission denied/);
  rejects(database, actor(owner, `update public.tabletop_sessions set status='lost' where id=${LITERAL(first.session_id)};`), /permission denied/);
  rejects(database, actor(owner, `select public.tabletop_session_read(${LITERAL(first.session_id)}::uuid,${LITERAL(owner)}::uuid,null);`), /permission denied/);
  rejects(database, `set local role anon; select * from public.tabletop_sessions;`, /permission denied/);

  const publicBoard = JSON.parse(exec(service(`select public_state from public.tabletop_sessions where id=${LITERAL(first.session_id)};`)));
  assert.deepEqual(Object.keys(publicBoard).sort(), ['action_points', 'day', 'events', 'health', 'location', 'objectives', 'status'].sort());
  assert.equal(exec(service(`select count(*) from private.tabletop_player_state where session_id=${LITERAL(first.session_id)};`)), '1');
  pass('tabletop real PostgreSQL ownership and private hand isolation', 'owner-only full state, member-only sanitized board, direct writes/RPC denied');

  // Two independent SQL connections commit conflicting proposals concurrently.
  const proposals = [
    { type: 'MOVE', destination: 'lantern-market' },
    { type: 'MOVE', destination: 'ashfield-crossing' },
  ];
  const requests = proposals.map(action => ({ id: randomUUID(), action,
    next: applyTabletopAction(initial, { ...action, expected_revision: 0 }).state }));
  const outcomes = await Promise.allSettled(requests.map(row => parallelSql(database,
    commitCall(first.session_id, row.id, 0, 'MOVE', row.next))));
  assert.equal(outcomes.filter(row => row.status === 'fulfilled').length, 1, 'one revision winner under row lock');
  const loser = outcomes.find(row => row.status === 'rejected');
  assert.match(String(loser?.reason?.message || loser?.reason), /tabletop_stale_revision/);
  const winningIndex = outcomes.findIndex(row => row.status === 'fulfilled');
  const winner = JSON.parse(outcomes[winningIndex].value);
  assert.equal(winner.revision, 1);
  assert.deepEqual(winner.state, requests[winningIndex].next);
  assert.deepEqual(JSON.parse(exec(commitCall(first.session_id, requests[winningIndex].id, 0,
    'MOVE', requests[winningIndex].next))), winner, 'same request UUID yields earlier receipt after lock');
  assert.equal(exec(service(`select count(*) from public.tabletop_events where session_id=${LITERAL(first.session_id)};`)), '2');
  const characterSnapshot = exec(service(`select jsonb_build_object(
    'outcomes',(select jsonb_agg(to_jsonb(o) order by revision) from private.tabletop_character_outcomes o where session_id=${LITERAL(first.session_id)}),
    'memory',(select jsonb_agg(to_jsonb(m)-'embedding' order by id) from public.npc_memory m where campaign_id=${LITERAL(campaign)} and metadata->>'origin'='committed_tabletop_v1'))`));
  assert.equal(JSON.parse(characterSnapshot).outcomes.length, 2);
  assert.equal(JSON.parse(characterSnapshot).memory.length, 1);
  // Presence is historical: changing current status cannot rewrite an old receipt.
  const witness = winner.characters.find(c => c.region === winner.state.location);
  exec(service(`update public.npcs set status='MISSING' where id=${LITERAL(witness.id)};`));
  assert.deepEqual(JSON.parse(exec(commitCall(first.session_id, requests[winningIndex].id, 0, 'MOVE', requests[winningIndex].next))), winner);
  exec(service(`update public.npcs set status='ACTIVE' where id=${LITERAL(witness.id)};`));
  // Membership revocation blocks even receipt replays. Restore only this synthetic role.
  exec(service(`update public.campaign_members set status='LEFT' where campaign_id=${LITERAL(campaign)} and user_id=${LITERAL(owner)};`));
  rejects(database, commitCall(first.session_id, requests[winningIndex].id, 0, 'MOVE', requests[winningIndex].next), /tabletop_not_found/);
  exec(service(`update public.campaign_members set status='ACTIVE' where campaign_id=${LITERAL(campaign)} and user_id=${LITERAL(owner)};`));
  pass('tabletop atomic concurrent writes and duplicate receipt', 'exactly one concurrent success at revision 1');

  // Competing retries of the exact same UUID must commit only once.
  const retryId = randomUUID();
  const retryNext = applyTabletopAction(winner.state, { type: 'END_TURN', expected_revision: 1 }).state;
  const retries = await Promise.all([0, 1].map(() => parallelSql(database,
    commitCall(first.session_id, retryId, 1, 'END_TURN', retryNext))));
  const retryWinner = JSON.parse(retries[0]);
  assert.deepEqual(JSON.parse(retries[1]), retryWinner);
  assert.equal(retryWinner.revision, 2);
  assert.equal(exec(service(`select count(*) from public.tabletop_events where session_id=${LITERAL(first.session_id)};`)), '3');
  assert.equal(exec(service(`select count(*) from private.tabletop_receipts where session_id=${LITERAL(first.session_id)};`)), '3');
  pass('tabletop concurrent identical request', 'two SQL connections, one event and one receipt');

  // Original server rules calculate every subsequent state; PostgreSQL persists
  // each monotonic revision and private receipt, including terminal/restart.
  let current = retryWinner;
  for (let i = 0; i < 2; i++) {
    const action = { type: 'END_TURN' };
    const next = applyTabletopAction(current.state, { ...action, expected_revision: current.revision }).state;
    current = JSON.parse(exec(commitCall(first.session_id, randomUUID(), current.revision, action.type, next)));
    assert.deepEqual(current.state, next);
  }
  assert.equal(current.state.status, 'lost');
  const restart = applyTabletopAction(current.state, { type: 'RESTART', expected_revision: current.revision }).state;
  current = JSON.parse(exec(commitCall(first.session_id, randomUUID(), current.revision, 'RESTART', restart)));
  assert.equal(current.state.status, 'active');
  assert.equal(current.state.attempt, 2);
  assert.equal(current.revision, 5);
  assert.deepEqual(JSON.parse(exec(readCall(first.session_id, owner))).state, restart);
  assert.equal(exec(service(`select count(*) from private.tabletop_receipts where session_id=${LITERAL(first.session_id)};`)), '6');
  assert.equal(exec(service(`select count(*) from public.tabletop_events where session_id=${LITERAL(first.session_id)};`)), '6');
  const publicPayloads = exec(service(`select jsonb_agg(public_payload order by revision) from public.tabletop_events where session_id=${LITERAL(first.session_id)};`));
  assert.doesNotMatch(publicPayloads, /"deck"|"hand"|"discard"|"card_id"/);
  pass('tabletop real PostgreSQL save, loss/restart and event privacy', '6 receipts/events and monotonic revision 5');
  const characters = JSON.parse(exec(service(`select jsonb_agg(to_jsonb(o) order by revision) from private.tabletop_character_outcomes o where session_id=${LITERAL(first.session_id)};`)));
  return { sessionId: first.session_id, revision: current.revision, owner, spectator: spectatorId, characters };
}

export function verifyTabletopPostgresRestore({ sql, database, fixture }) {
  if (database !== 'recovered' || !fixture) throw new Error('Restore target must be disposable recovered database');
  const service = statement => sql(database, `set local role service_role; ${statement}`);
  const id = LITERAL(fixture.sessionId);
  assert.equal(service(`select revision from public.tabletop_sessions where id=${id};`), String(fixture.revision));
  assert.equal(service(`select count(*) from private.tabletop_receipts where session_id=${id};`), '6');
  assert.equal(service(`select count(*) from public.tabletop_events where session_id=${id};`), '6');
  assert.deepEqual(JSON.parse(service(`select jsonb_agg(to_jsonb(o) order by revision) from private.tabletop_character_outcomes o where session_id=${id};`)), fixture.characters, 'committed sources, witnesses and exact character views restore');
  const state = JSON.parse(service(`select state from private.tabletop_player_state where session_id=${id};`));
  assert.equal(state.revision, fixture.revision);
  assert.equal(state.status, 'active');
  assert.equal(state.attempt, 2);
  assert.equal(sql(database, `set local role authenticated; set local request.jwt.claim.sub=${LITERAL(fixture.spectator)};
    select count(*) from public.tabletop_sessions where id=${id};`), '1');
}
