import { readBoundedBody, RequestBodyError } from './request-body.js';
/**
 * Living Worlds Tabletop Mode P3: request validation and authoritative RPC
 * orchestration. Pure Node/Deno ESM for testable replay and error behaviour.
 * An injected RPC caller MUST be a server-only service-role client.
 */
import { applyTabletopAction, assertTabletopState, TabletopRuleError } from './tabletop-rules.js';

export class TabletopServiceError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.name = 'TabletopServiceError';
    this.code = code;
    this.status = status;
  }
}

const error = (code, status = 400) => { throw new TabletopServiceError(code, status); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (value) => typeof value === 'string' && UUID.test(value);
const safeInteger = (value) => Number.isSafeInteger(value) && value >= 0;
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const keysExactly = (value, keys) => isRecord(value) && Object.keys(value).every((key) => keys.includes(key)) && keys.every((key) => Object.hasOwn(value, key));

export function validateTabletopRequest(body) {
  if (!isRecord(body) || typeof body.operation !== 'string') error('invalid_request');
  if (body.operation === 'START') {
    if (!keysExactly(body, ['operation', 'campaign_id', 'client_request_id']) ||
        !uuid(body.campaign_id) || !uuid(body.client_request_id)) error('invalid_request');
  } else if (body.operation === 'SNAPSHOT') {
    if (!keysExactly(body, ['operation', 'session_id']) || !uuid(body.session_id)) error('invalid_request');
  } else if (body.operation === 'ACTION') {
    if (!keysExactly(body, ['operation', 'session_id', 'client_request_id', 'expected_revision', 'action']) ||
        !uuid(body.session_id) || !uuid(body.client_request_id) ||
        !safeInteger(body.expected_revision) || !isRecord(body.action)) error('invalid_request');
    const actions = {
      MOVE: ['type', 'destination'],
      PLAY_CARD: ['type', 'card_id'],
      END_TURN: ['type'],
      RESTART: ['type'],
    };
    const allowed = typeof body.action.type === 'string' && Object.hasOwn(actions, body.action.type) ? actions[body.action.type] : null;
    if (!allowed || !keysExactly(body.action, allowed)) error('invalid_action');
    if (body.action.type === 'MOVE' && typeof body.action.destination !== 'string' ||
        body.action.type === 'PLAY_CARD' && typeof body.action.card_id !== 'string') error('invalid_action');
  } else error('unsupported_operation');
  return body;
}

const RPC_ERRORS = new Map([
  ['tabletop_forbidden', 403],
  ['tabletop_not_found', 404],
  ['tabletop_active_session_exists', 409],
  ['tabletop_stale_revision', 409],
  ['tabletop_invalid_state', 422],
  ['tabletop_invalid_transition', 422],
  ['tabletop_invalid_event', 422],
  ['tabletop_receipt_missing', 503],
]);

function fromRpcError(failure) {
  const code = String(failure?.message || '').trim();
  if (RPC_ERRORS.has(code)) return new TabletopServiceError(code, RPC_ERRORS.get(code));
  if (['42P01', '42883', 'PGRST202', 'PGRST205'].includes(String(failure?.code))) {
    return new TabletopServiceError('tabletop_schema_unavailable', 503);
  }
  return new TabletopServiceError('tabletop_backend_unavailable', 503);
}

async function call(rpc, name, args) {
  const result = await rpc(name, args);
  if (!result || result.error) throw fromRpcError(result?.error);
  if (!isRecord(result.data)) error('tabletop_backend_unavailable', 503);
  return result.data;
}

function verifyResult(result, expectedSessionId = null) {
  if (!uuid(result.session_id) || !safeInteger(result.revision) || !isRecord(result.state)) {
    error('tabletop_backend_unavailable', 503);
  }
  if (expectedSessionId !== null && result.session_id !== expectedSessionId) {
    error('tabletop_corrupt_state', 503);
  }
  try { assertTabletopState(result.state); }
  catch { error('tabletop_corrupt_state', 503); }
  if (result.state.revision !== result.revision) error('tabletop_corrupt_state', 503);
  return result;
}

// The immutable receipt contains the post-action private state. PLAY_CARD
// appends the exact played instance to discard after all card effects, including
// scout draws/reshuffles. Never infer instance identity from public card type.
function verifyActionReceipt(result, body) {
  const receipt = verifyResult(result, body.session_id);
  const event = receipt.event;
  if (!event || event.revision !== receipt.revision ||
      receipt.revision !== body.expected_revision + 1 ||
      event.type !== body.action.type ||
      (body.action.type === 'MOVE' && event.detail !== body.action.destination) ||
      (body.action.type === 'PLAY_CARD' && receipt.state.discard.at(-1) !== body.action.card_id)) {
    error('tabletop_request_conflict', 409);
  }
  return receipt;
}

/** Authenticated actor ID is resolved by getUser() in the Edge wrapper. */
export async function executeTabletopRequest(body, actorId, rpc) {
  validateTabletopRequest(body);
  if (!uuid(actorId) || typeof rpc !== 'function') error('not_authenticated', 401);

  if (body.operation === 'START') {
    const start = applyTabletopAction(null, { type: 'START' });
    return verifyResult(await call(rpc, 'tabletop_start_session', {
      p_campaign_id: body.campaign_id, p_actor_id: actorId,
      p_request_id: body.client_request_id, p_initial_state: start.state,
    }));
  }

  const read = await call(rpc, 'tabletop_session_read', {
    p_session_id: body.session_id,
    p_actor_id: actorId,
    p_request_id: body.operation === 'ACTION' ? body.client_request_id : null,
  });
  if (read.receipt) return verifyActionReceipt(read.receipt, body); // Exact earlier reply, even after later turns.
  const prior = verifyResult(read, body.session_id);
  if (body.operation === 'SNAPSHOT') return prior;
  if (prior.state.revision !== body.expected_revision) error('stale_revision', 409);

  let proposal;
  try {
    proposal = applyTabletopAction(prior.state, { ...body.action, expected_revision: body.expected_revision });
  } catch (cause) {
    if (cause instanceof TabletopRuleError) error(cause.code, cause.code === 'stale_revision' ? 409 : 422);
    throw cause;
  }
  const committed = verifyActionReceipt(await call(rpc, 'tabletop_commit_action', {
    p_session_id: body.session_id, p_actor_id: actorId,
    p_request_id: body.client_request_id, p_expected_revision: body.expected_revision,
    p_action_type: body.action.type, p_next_state: proposal.state,
  }), body);
  return committed;
}

/** Injectable HTTP boundary; create the Supabase clients only in the Edge entry. */
export function createTabletopHttpHandler({ authenticate, rpc, allowedOrigin }) {
  if (typeof authenticate !== 'function' || typeof rpc !== 'function') throw new TypeError('server dependencies required');
  return async function tabletopHttp(request) {
    const origin = request.headers.get('Origin');
    const safeOrigin = allowedOrigin?.(origin) ?? null;
    const headers = {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': safeOrigin || 'null',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-region',
      'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin',
      'X-Content-Type-Options': 'nosniff',
    };
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
    if (origin && !safeOrigin) return reply({ error: 'origin_forbidden' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
    const bearer = /^Bearer ([A-Za-z0-9._-]+)$/.exec(request.headers.get('Authorization') || '');
    if (!bearer) return reply({ error: 'not_authenticated' }, 401);
    try {
      const userId = await authenticate(bearer[1]);
      if (!uuid(userId)) return reply({ error: 'not_authenticated' }, 401);
      const content = await readBoundedBody(request);
      let body;
      try { body = JSON.parse(content); } catch { return reply({ error: 'invalid_json' }, 400); }
      const data = await executeTabletopRequest(body, userId, rpc);
      return reply(data);
    } catch (cause) {
      if (cause instanceof TabletopServiceError || cause instanceof RequestBodyError) return reply({ error: cause.code }, cause.status);
      return reply({ error: 'tabletop_backend_unavailable' }, 503);
    }
  };
}
