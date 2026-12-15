import {readBoundedBody,RequestBodyError} from '../supabase/functions/_shared/request-body.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

// Run the real Edge handler, not a copied decision function. Strip TypeScript
// annotations and substitute only Deno/Supabase transport boundaries. No live
// credentials, network requests, or production database are involved.
const source = readFileSync(new URL('../supabase/functions/gm-turn/index.ts', import.meta.url), 'utf8');
const helperSource = readFileSync(new URL('../supabase/functions/_shared/turn-integrity.js', import.meta.url), 'utf8');
const helperUrl = 'data:text/javascript,' + encodeURIComponent(helperSource);
const helpers = await import(helperUrl);

const matchingEnvelope = {tenant_id:'campaign-1', actor_id:'fixture-user', action:'gm.turn', idempotency_key:'gm:request-1', parameters:{action:'Investigate'}};
function edgeHarness(reservationError, priorResult = null, priorEnvelope = matchingEnvelope, replayError = null, narrativeLookup = {data:null,error:null}, choices = [], receiptAppearsAfterReservation = false) {
  const calls = [];
  let handler;
  const chain = (terminal, label) => ({
    select(...args) { calls.push(label + '.select'); return this; },
    eq(...args) { calls.push(label + '.eq'); return this; },
    single() { calls.push(label + '.single'); return terminal; },
    maybeSingle() { calls.push(label + '.maybeSingle'); return terminal; },
  });
  const userDb = {
    auth: { async getUser() { calls.push('auth.getUser'); return { data: { user: { id: 'fixture-user' } } }; } },
    async rpc(name) {
      calls.push('user.rpc:' + name);
      if (name !== 'campaign_role') throw new Error('unexpected user RPC');
      return { data: 'OWNER' };
    },
    from(table) {
      calls.push('user.from:' + table);
      if (table === 'narrative_sessions') return chain(Promise.resolve(narrativeLookup),'narrative');
      if (table !== 'campaigns') throw new Error('unexpected user table: ' + table);
      return chain(Promise.resolve({ data: { id: 'campaign-1', title: 'Fixture', world_state: {choices} } }), 'campaigns');
    },
  };
  const admin = {
    from(table) {
      calls.push('admin.from:' + table);
      if (table !== 'game_audit_log') throw new Error('mutation before durable reservation: ' + table);
      return {
        async insert() {
          calls.push('audit.insert');
          return { error: reservationError };
        },
        select() {
          calls.push('audit.select');
          return chain(Promise.resolve({ data: priorResult && (!receiptAppearsAfterReservation || calls.includes('audit.insert')) ? { decision_record: { result: priorResult }, envelope: priorEnvelope } : null, error: replayError }),
                       'audit.replay');
        },
      };
    },
    async rpc(name) {
      calls.push('admin.rpc:' + name);
      throw new Error('turn claim before durable reservation');
    },
  };
  const stripped = stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm, ''));
  const sandbox = {readBoundedBody,RequestBodyError,
    Deno: {
      env: { get(name) { return ({ SUPABASE_URL: 'https://fixture.invalid',
                                SUPABASE_ANON_KEY: 'fixture-anon',
                                SUPABASE_SERVICE_ROLE_KEY: 'fixture-service' })[name] || ''; } },
      serve(fn) { handler = fn; },
    },
    createClient(_url, key) { return key === 'fixture-service' ? admin : userDb; },
    reservationDisposition: helpers.reservationDisposition,
    resolveCorsOrigin: helpers.resolveCorsOrigin,
    sanitizeNarration: helpers.sanitizeNarration,
    turnDiagnostics: helpers.turnDiagnostics,
    Response, Request, crypto,
    fetch() { throw new Error('network call before durable reservation'); },
  };
  vm.runInNewContext(stripped, sandbox, { timeout: 1000, filename: 'gm-turn/index.ts' });
  assert.equal(typeof handler, 'function');
  return { handler, calls };
}

async function invoke(handler) {
  return handler(new Request('https://fixture.invalid/gm-turn', {
    method: 'POST',
    headers: { Authorization: 'Bearer fixture' },
    body: JSON.stringify({ campaign_id: 'campaign-1', action: 'Investigate', client_request_id: 'request-1' }),
  }));
}

for (const error of [
  { code: '42501', message: 'permission denied' },
  { code: '42P01', message: 'relation missing' },
  { code: 'PGRST205', message: 'schema cache unavailable' },
  { message: 'network unavailable' },
]) {
  test('real Edge handler fails closed before turn mutation on reservation error: ' + (error.code || 'transport'), async () => {
    const { handler, calls } = edgeHarness(error);
    const response = await invoke(handler);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'turn_reservation_unavailable' });
    assert.equal(calls.filter((call) => call === 'audit.insert').length, 1);
    assert.ok(!calls.some((call) => call.startsWith('admin.rpc:')));
    assert.ok(!calls.some((call) => call.includes('game_sessions') || call.includes('campaign_entities')));
    assert.ok(!calls.some((call) => call.includes('.update') || call.includes('game_events')));
  });
}

test('real Edge handler preserves completed duplicate replay without mutation', async () => {
  const priorResult = { turn: 3, gm: 'Previously committed result.' };
  const { handler, calls } = edgeHarness({ code: '23505' }, priorResult);
  const response = await invoke(handler);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ...priorResult, replayed: true });
  assert.ok(calls.includes('audit.replay.maybeSingle'));
  assert.ok(!calls.some((call) => call.startsWith('admin.rpc:')));
});

test('real Edge handler reports an in-flight duplicate without mutation', async () => {
  const { handler, calls } = edgeHarness({ code: '23505' });
  const response = await invoke(handler);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'turn_in_flight');
  assert.ok(!calls.some((call) => call.startsWith('admin.rpc:')));
});

for (const [label,envelope] of [
 ['foreign actor',{...matchingEnvelope,actor_id:'other-member'}],
 ['different action',{...matchingEnvelope,parameters:{action:'Attack'}}],
 ['foreign campaign',{...matchingEnvelope,tenant_id:'other-campaign'}],
 ['different key',{...matchingEnvelope,idempotency_key:'gm:other'}],
 ['wrong operation',{...matchingEnvelope,action:'game.action'}],
 ['unbound legacy record',null]
]) {
 test('real Edge handler refuses mismatched replay: '+label,async()=>{
  const {handler,calls}=edgeHarness({code:'23505'},{turn:3,gm:'Stored result'},envelope);
  const response=await invoke(handler);
  assert.equal(response.status,409);
  assert.deepEqual(await response.json(),{error:'turn_replay_conflict'});
  assert.ok(!calls.some(call=>call.startsWith('admin.rpc:')));
 });
}
test('replay lookup errors fail closed without mutation',async()=>{
 const {handler,calls}=edgeHarness({code:'23505'},null,matchingEnvelope,{code:'42501'});
 const response=await invoke(handler);
 assert.equal(response.status,503);
 assert.deepEqual(await response.json(),{error:'turn_reservation_unavailable'});
 assert.ok(!calls.some(call=>call.startsWith('admin.rpc:')));
});

test('registered narrative campaigns cannot enter the legacy multi-write route',async()=>{
 const {handler,calls}=edgeHarness(null,null,matchingEnvelope,null,{data:{id:'registered'},error:null});
 const response=await invoke(handler);assert.equal(response.status,409);assert.equal((await response.json()).error,'use_committed_narrative_action');
 assert.ok(!calls.some(call=>call.startsWith('admin.')));
});
test('narrative registry lookup failure cannot fall through to legacy writes',async()=>{
 const {handler,calls}=edgeHarness(null,null,matchingEnvelope,null,{data:null,error:{code:'PGRST205'}});
 const response=await invoke(handler);assert.equal(response.status,503);assert.equal((await response.json()).error,'turn_authority_unavailable');
 assert.ok(!calls.some(call=>call.startsWith('admin.')));
});

test('completed legacy replay remains available after scene choices change',async()=>{
 const prior={turn:3,gm:'Previously committed scene.'};
 const {handler,calls}=edgeHarness({code:'23505'},prior,matchingEnvelope,null,{data:null,error:null},['Follow the new trail']);
 const response=await invoke(handler);assert.equal(response.status,200);assert.deepEqual(await response.json(),{...prior,replayed:true});
 assert.ok(!calls.includes('audit.insert'));assert.ok(!calls.some(c=>c.startsWith('admin.rpc:')));
});
test('a new unavailable choice remains rejected without reserving or claiming a turn',async()=>{
 const {handler,calls}=edgeHarness(null,null,matchingEnvelope,null,{data:null,error:null},['Follow the new trail']);
 const response=await invoke(handler);assert.equal(response.status,400);assert.equal((await response.json()).error,'choice_required');
 assert.ok(!calls.includes('audit.insert'));assert.ok(!calls.some(c=>c.startsWith('admin.rpc:')));
});
test('changed-choice replay still rejects a receipt belonging to another actor',async()=>{
 const {handler,calls}=edgeHarness({code:'23505'},{turn:3}, {...matchingEnvelope,actor_id:'another-user'},null,{data:null,error:null},['Follow the new trail']);
 const response=await invoke(handler);assert.equal(response.status,409);assert.equal((await response.json()).error,'turn_replay_conflict');
 assert.ok(!calls.includes('audit.insert'));
});

test('completed replay precedes reservation even when the old choice is still offered',async()=>{
 const prior={turn:3,gm:'Committed result'};const {handler,calls}=edgeHarness({code:'40001'},prior,matchingEnvelope,null,{data:null,error:null},['Investigate']);
 const response=await invoke(handler);assert.equal(response.status,200);assert.equal((await response.json()).replayed,true);assert.ok(!calls.includes('audit.insert'));
});
test('a receipt committed during the reservation race is replayed after a stale guard',async()=>{
 const prior={turn:3,gm:'Concurrent committed result'};const {handler,calls}=edgeHarness({code:'40001'},prior,matchingEnvelope,null,{data:null,error:null},[],true);
 const response=await invoke(handler);assert.equal(response.status,200);assert.deepEqual(await response.json(),{...prior,replayed:true});assert.equal(calls.filter(c=>c==='audit.insert').length,1);assert.ok(!calls.some(c=>c.startsWith('admin.rpc:')));
});
test('a stale guard with no receipt remains a conflict without claiming a turn',async()=>{
 const {handler,calls}=edgeHarness({code:'40001'});const response=await invoke(handler);assert.equal(response.status,409);assert.equal((await response.json()).error,'stale_beat');assert.ok(!calls.some(c=>c.startsWith('admin.rpc:')));
});
