/** Real GoTrue + PostgREST + Edge verification; accepts local CLI stack only. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { createStagingTabletopService } from '../src/tabletop/staging-service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const scenario = 'ashen-gate-broken-seal';
const local = value => /^http:\/\/127\.0\.0\.1:\d+$/.test(value);
const clientOptions = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };

export function verifyP4ELocalTarget(url, publicKey, secretKey) {
  if (!local(url) || !/^eyJ[A-Za-z0-9._-]+$/.test(publicKey || '') ||
      !/^eyJ[A-Za-z0-9._-]+$/.test(secretKey || '') || publicKey === secretKey) {
    throw new Error('P4E requires the distinct ephemeral CLI JWT keys and 127.0.0.1 API origin');
  }
}

const checked = (reply, label) => {
  if (reply.error) throw new Error(`${label}: ${reply.error.code || reply.error.message}`);
  return reply.data;
};
const createStorage = () => {
  const map = new Map();
  return { map, getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k) };
};

export async function verifyP4EAuthEdge({ url, publicKey, secretKey, sql, pass = console.log }) {
  verifyP4ELocalTarget(url, publicKey, secretKey);
  const owner = createClient(url, publicKey, clientOptions);
  const visitor = createClient(url, publicKey, clientOptions);
  const spectator = createClient(url, publicKey, clientOptions);
  const admin = createClient(url, secretKey, clientOptions); // process-only, never a browser bundle
  const signed = [];
  for (const [name, db] of [['owner', owner], ['visitor', visitor], ['spectator', spectator]]) {
    const data = checked(await db.auth.signInAnonymously(), `${name} real anonymous sign-in`);
    const identified = checked(await db.auth.getUser(), `${name} token verification`);
    assert.match(identified.user.id, UUID);
    assert.equal(data.user.id, identified.user.id);
    assert.ok(data.session?.access_token);
    assert.equal(JSON.parse(Buffer.from(data.session.access_token.split('.')[1], 'base64url')).role, 'authenticated');
    signed.push({ id: data.user.id, token: data.session.access_token });
  }
  assert.equal(new Set(signed.map(x => x.id)).size, 3);
  pass('PASS P4E three independent GoTrue-issued anonymous JWTs verified');

  const narrative = checked(await owner.from('campaigns').insert({ owner_id: signed[0].id,
    title: 'Existing narrative remains untouched', world_state: { genre: 'original narrative' },
  }).select('id,title,world_state').single(), 'narrative bootstrap');
  const storage = createStorage();
  // P4C browser service insists on a non-production, HTTPS staging hostname.
  // In this local-only verifier, its public config is inert; fetchImpl routes
  // exactly that endpoint to the disposable loopback API. No source bypass.
  const config = { staging: true, supabaseUrl: 'https://p4e-disposable-fixture.supabase.co',
    supabaseKey: 'sb_publishable_local_integration_fixture' };
  const fetchImpl = (incoming, init) => {
    assert.equal(incoming, `${config.supabaseUrl}/functions/v1/tabletop-action`);
    return fetch(`${url}/functions/v1/tabletop-action`, init);
  };
  const service = createStagingTabletopService({ db: owner, config, storage,
    idFactory: randomUUID, fetchImpl });
  await service.connect();
  assert.equal(service.campaignId, null, 'ordinary narrative campaign must not be reused');
  const first = await service.start();
  assert.equal(first.revision, 0);
  assert.equal(service.state.status, 'active');
  assert.notEqual(service.campaignId, narrative.id);
  const unchanged = checked(await owner.from('campaigns').select('title,world_state')
    .eq('id', narrative.id).single(), 'narrative remains untouched');
  assert.equal(unchanged.title, narrative.title);
  assert.deepEqual(unchanged.world_state, narrative.world_state);
  const receiptStartId = first.session_id;
  assert.match(receiptStartId, UUID);
  assert.ok(first.state.hand?.length && first.state.deck?.length);
  pass('PASS P4E real Auth + PostgREST campaign bootstrap + Edge START persistence');

  const reply = async (token, body, origin) => {
    const response = await fetch(`${url}/functions/v1/tabletop-action`, { method: 'POST',
      headers: { apikey: publicKey, Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
      body: JSON.stringify(body) });
    return { status: response.status, data: await response.json(),
      origin: response.headers.get('access-control-allow-origin') };
  };
  const snapshot = { operation: 'SNAPSHOT', session_id: receiptStartId };
  const ownerState = await reply(signed[0].token, snapshot);
  assert.equal(ownerState.status, 200);
  assert.deepEqual(ownerState.data.state, first.state);
  for (const token of [signed[1].token, signed[2].token]) {
    assert.equal((await reply(token, snapshot)).status, 404);
  }
  assert.equal((await reply(`${signed[0].token}invalid`, snapshot)).status, 401,
    'a tampered token must fail at the actual API gateway');
  const outsiderRows = checked(await visitor.from('tabletop_sessions').select('id'), 'outsider RLS');
  assert.equal(outsiderRows.length, 0);
  // Only the isolated process's service role can add a spectator test member.
  checked(await admin.from('campaign_members').insert({ campaign_id: service.campaignId,
    user_id: signed[2].id, role: 'SPECTATOR', status: 'ACTIVE' }), 'spectator fixture');
  const spectatorRows = checked(await spectator.from('tabletop_sessions')
    .select('id,public_state').eq('id', receiptStartId), 'spectator RLS');
  assert.equal(spectatorRows.length, 1);
  assert.ok(!('hand' in spectatorRows[0].public_state) && !('deck' in spectatorRows[0].public_state));
  assert.equal((await reply(signed[2].token, snapshot)).status, 404);
  assert.equal((await reply(signed[1].token, { operation: 'START',
    campaign_id: service.campaignId, client_request_id: randomUUID() })).status, 403);
  const forbiddenWrite = await owner.from('tabletop_sessions').update({ status: 'lost' })
    .eq('id', receiptStartId).select('id');
  assert.ok(forbiddenWrite.error, 'browser cannot write service-owned session');
  const forbiddenRpc = await owner.rpc('tabletop_session_read', {
    p_session_id: receiptStartId, p_actor_id: signed[0].id, p_request_id: null });
  assert.ok(forbiddenRpc.error, 'browser cannot invoke private service RPC');
  pass('PASS P4E actual RLS/privacy, spectator public board, private RPC/write denial');

  const initial = structuredClone(first.state);
  const attempts = ['lantern-market', 'ashfield-crossing'].map(destination => ({
    operation: 'ACTION', session_id: receiptStartId, client_request_id: randomUUID(),
    expected_revision: 0, action: { type: 'MOVE', destination } }));
  const racing = await Promise.all(attempts.map(body => reply(signed[0].token, body)));
  assert.equal(racing.filter(x => x.status === 200).length, 1);
  assert.equal(racing.filter(x => x.status === 409).length, 1);
  const winnerIndex = racing.findIndex(x => x.status === 200);
  const winner = racing[winnerIndex].data;
  assert.equal(winner.revision, 1);
  assert.deepEqual((await reply(signed[0].token, attempts[winnerIndex])).data, winner);
  assert.equal((await reply(signed[0].token, snapshot)).data.revision, 1);
  const characterMemories = checked(await owner.from('npc_memory').select('id,npc_id,metadata')
    .eq('campaign_id', service.campaignId), 'committed character memory')
    .filter(row => row.metadata.origin === 'committed_tabletop_v1');
  assert.equal(characterMemories.length, 1, 'only the local character witnesses the winning move');
  assert.equal(characterMemories[0].npc_id, winner.characters.find(c => c.region === winner.state.location).id);
  assert.equal(sql(`select count(*) from private.tabletop_character_outcomes where session_id='${receiptStartId}'`), '2');
  assert.equal(sql(`select count(*) from public.npc_memory where campaign_id='${service.campaignId}' and metadata->>'origin'='committed_tabletop_v1'`), '1');
  const tamperedNpc = await owner.from('campaign_entities').update({ state: { status: 'DEAD' } })
    .eq('id', characterMemories[0].npc_id).select('id');
  assert.ok(tamperedNpc.error || tamperedNpc.data.length === 0, 'campaign owner cannot forge authoritative NPC status');
  pass('PASS P4E committed local witness, atomic outcome receipt and direct witness-forgery denial');
  pass('PASS P4E real simultaneous Edge writes: one winner, one stale, exact replay');

  // P4C reconnect from storage must use the real PostgREST discovery and
  // verify the already saved server state, never a fabricated local authority.
  const another = createStagingTabletopService({ db: owner, config, storage,
    idFactory: randomUUID, fetchImpl });
  await another.connect();
  assert.equal(another.sessionId, receiptStartId);
  assert.equal(another.state.revision, 1);
  let current = winner;
  for (let day = 0; day < 3; day++) {
    const action = { operation: 'ACTION', session_id: receiptStartId,
      client_request_id: randomUUID(), expected_revision: current.revision,
      action: { type: 'END_TURN' } };
    const r = await reply(signed[0].token, action);
    assert.equal(r.status, 200);
    current = r.data;
  }
  assert.equal(current.state.status, 'lost');
  const restarted = await reply(signed[0].token, { operation: 'ACTION',
    session_id: receiptStartId, client_request_id: randomUUID(),
    expected_revision: current.revision, action: { type: 'RESTART' } });
  assert.equal(restarted.status, 200);
  assert.equal(restarted.data.revision, 5);
  assert.equal(restarted.data.state.attempt, 2);
  assert.equal(restarted.data.state.status, 'active');
  assert.equal((await another.refresh()).revision, 5);
  assert.deepEqual(checked(await owner.from('campaigns').select('id').eq('id', narrative.id),
    'ordinary narrative still exists').map(x => x.id), [narrative.id]);
  assert.ok([...storage.map.values()].every(value => !/"hand"|"deck"|eyJ/.test(value)));
  pass('PASS P4E real saved loss/restart, refresh and private-storage safety');

  const allowed = await reply(signed[0].token, snapshot, 'http://127.0.0.1:8767');
  assert.equal(allowed.status, 200);
  // The CLI's local API gateway may replace the handler's allow-origin header
  // with '*'. Verify server authorization at the actual HTTP boundary below;
  // an echoed CORS origin is not reliable evidence through this gateway.
  assert.ok(['http://127.0.0.1:8767', '*'].includes(allowed.origin));
  const blocked = await reply(signed[0].token, snapshot, 'https://untrusted.example');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.error, 'origin_forbidden');
  assert.ok(!Object.hasOwn(blocked.data, 'state'));
  pass('PASS P4E Edge rejects untrusted-origin requests without private data');
  assert.equal(initial.revision, 0);
  const {verifyCharacterGoTrue}=await import('./character-gotrue-verification.mjs');
  await verifyCharacterGoTrue({url,publicKey,sql,campaignId:service.campaignId,signed});
  const {mainTurnFixture}=await import('./main-turn-fixture.mjs');
  const mainFixture=mainTurnFixture(signed[0].id);sql(mainFixture.sql);
  checked(await admin.from('campaign_members').insert({campaign_id:mainFixture.campaign,user_id:signed[2].id,role:'SPECTATOR',status:'ACTIVE'}),'main spectator');
  const {verifyMainTurnAuth}=await import('./main-turn-auth-verification.mjs');
  await verifyMainTurnAuth({url,key:publicKey,fixture:mainFixture,actors:{owner:signed[0],outsider:signed[1],spectator:signed[2]},pass});
  const {mainProgressionFixture}=await import('./main-progression-fixture.mjs');
  const progressionFixture=mainProgressionFixture(signed[0].id);sql(progressionFixture.sql);
  checked(await admin.from('campaign_members').insert({campaign_id:progressionFixture.campaign,user_id:signed[2].id,role:'SPECTATOR',status:'ACTIVE'}),'progression spectator');
  const {verifyMainProgressionAuth}=await import('./main-progression-auth-verification.mjs');
  await verifyMainProgressionAuth({url,key:publicKey,fixture:progressionFixture,actors:{owner:signed[0],outsider:signed[1],spectator:signed[2]},pass});
  const ownerCampaign = checked(await owner.from('campaigns').insert({owner_id:signed[0].id,title:'Narrative acceptance',world_state:{narrative_mode:'ashen-gate-memory-v1'}}).select('id').single(),'narrative campaign');
  const secondCampaign = checked(await visitor.from('campaigns').insert({owner_id:signed[1].id,title:'Matched narrative acceptance',world_state:{narrative_mode:'ashen-gate-memory-v1'}}).select('id').single(),'matched narrative campaign');
  checked(await admin.from('campaign_members').insert({campaign_id:ownerCampaign.id,user_id:signed[2].id,role:'SPECTATOR',status:'ACTIVE'}),'narrative spectator');
  const fourth=createClient(url,publicKey,clientOptions),fourthAuth=checked(await fourth.auth.signInAnonymously(),'narrative outsider');
  const {verifyNarrativeAuth}=await import('./narrative-auth-verification.mjs');
  await verifyNarrativeAuth({url,key:publicKey,actors:{owner:{id:signed[0].id,token:signed[0].token,campaignId:ownerCampaign.id},
    secondOwner:{id:signed[1].id,token:signed[1].token,campaignId:secondCampaign.id},spectator:{id:signed[2].id,token:signed[2].token},
    outsider:{id:fourthAuth.user.id,token:fourthAuth.session.access_token}},pass});

}
