import { createNarrativeState, assertNarrativeState, applyNarrativeChoice, narrativeView, NarrativeRuleError } from './narrative-rules.js';
import { readBoundedBody, RequestBodyError } from './request-body.js';
export class NarrativeServiceError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
const fail = (code, status = 400) => { throw new NarrativeServiceError(code, status); };
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
export function validateNarrativeRequest(body) {
  const fields = { START: ['operation','campaign_id','client_request_id'], SNAPSHOT: ['operation','campaign_id'],
    ACTION: ['operation','campaign_id','client_request_id','expected_revision','choice_id'] };
  if (!body || typeof body.operation !== 'string' || !Object.hasOwn(fields, body.operation) || !exact(body, fields[body.operation]) || !uuid(body.campaign_id) ||
      (body.operation !== 'SNAPSHOT' && !uuid(body.client_request_id)) ||
      (body.operation === 'ACTION' && (!Number.isSafeInteger(body.expected_revision) || body.expected_revision < 0 ||
        typeof body.choice_id !== 'string' || !/^[a-z_]{1,40}$/.test(body.choice_id)))) fail('invalid_request');
  return { ...body, campaign_id: body.campaign_id.toLowerCase(), ...(body.client_request_id ? { client_request_id: body.client_request_id.toLowerCase() } : {}) };
}
const rpcStatuses = { narrative_forbidden: 403, narrative_stale_revision: 409, narrative_replay_conflict: 409,
  narrative_fresh_campaign_required: 409, narrative_invalid_state: 422, narrative_invalid_witnesses: 422,
  narrative_invalid_effect: 422, narrative_invalid_character: 422, narrative_relationship_mismatch: 422,
  narrative_invalid_npc_action: 422, uncommitted_narrative_turn: 422 };
export async function executeNarrativeRequest(body, actorId, rpc, idFactory = () => crypto.randomUUID()) {
  body = validateNarrativeRequest(body);
  if (!uuid(actorId)) fail('not_authenticated', 401);
  const call = async (name, args) => {
    const result = await rpc(name, args);
    if (result?.error) {
      const code = result.error.message;
      fail(Object.hasOwn(rpcStatuses, code) ? code : 'narrative_backend_unavailable', rpcStatuses[code] || 503);
    }
    if (!result?.data || typeof result.data !== 'object') fail('narrative_backend_unavailable', 503);
    return result.data;
  };
  const scope = { p_campaign_id: body.campaign_id, p_actor_id: actorId };
  const verify = result => {
    try { assertNarrativeState(result.state); } catch { fail('narrative_corrupt_state', 503); }
    if (!uuid(result.session_id) || result.revision !== result.state.revision ||
        result.state.campaignId !== body.campaign_id || result.state.ownerId !== actorId) fail('narrative_corrupt_state', 503);
    return { ...result, view: narrativeView(result.state) };
  };
  if (body.operation === 'START') return verify(await call('narrative_start', { ...scope, p_request_id: body.client_request_id,
    p_initial_state: createNarrativeState({ campaignId: body.campaign_id, ownerId: actorId, characterIds: [idFactory(),idFactory(),idFactory()] }) }));
  const loaded = await call('narrative_read', { ...scope, p_request_id: body.operation === 'ACTION' ? body.client_request_id : null });
  if (loaded.receipt) {
    const r = loaded.receipt;
    if (r.actor_id !== actorId || r.operation !== 'ACTION' || r.expected_revision !== body.expected_revision ||
        r.choice_id !== body.choice_id || r.request_id !== body.client_request_id) fail('narrative_replay_conflict', 409);
    return verify(r.response);
  }
  const prior = verify(loaded);
  if (body.operation === 'SNAPSHOT') return prior;
  let next;
  try { next = applyNarrativeChoice(prior.state, body.choice_id, body.expected_revision); }
  catch (cause) {
    if (cause instanceof NarrativeRuleError) fail(cause.code, cause.code === 'narrative_stale_revision' ? 409 : 422);
    throw cause;
  }
  return verify(await call('narrative_commit', { ...scope, p_request_id: body.client_request_id,
    p_expected_revision: body.expected_revision, p_choice_id: body.choice_id, p_next_state: next }));
}
export function createNarrativeHttpHandler({ authenticate, rpc, allowedOrigin, idFactory }) {
  if (typeof authenticate !== 'function' || typeof rpc !== 'function') throw new TypeError('trusted server dependencies required');
  return async request => {
    const origin = request.headers.get('Origin'), safe = allowedOrigin?.(origin) ?? null;
    const headers = { 'Content-Type':'application/json', 'Cache-Control':'no-store', 'Vary':'Origin',
      'Access-Control-Allow-Origin':safe || 'null', 'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info', 'X-Content-Type-Options':'nosniff' };
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
    if (origin && !safe) return reply({ error:'origin_forbidden' },403);
    if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
    if (request.method !== 'POST') return reply({error:'method_not_allowed'},405);
    const match = /^Bearer ([A-Za-z0-9._-]+)$/.exec(request.headers.get('Authorization') || '');
    if (!match) return reply({error:'not_authenticated'},401);
    try {
      const actor = await authenticate(match[1]);
      if (!uuid(actor)) return reply({error:'not_authenticated'},401);
      const content = await readBoundedBody(request);
      let body;
      try { body = JSON.parse(content); } catch { return reply({error:'invalid_json'},400); }
      return reply(await executeNarrativeRequest(body,actor,rpc,idFactory));
    } catch (cause) {
      if (cause instanceof NarrativeServiceError || cause instanceof RequestBodyError) return reply({error:cause.code},cause.status);
      return reply({error:'narrative_backend_unavailable'},503);
    }
  };
}
