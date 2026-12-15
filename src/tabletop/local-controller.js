/**
 * Living Worlds P4 development controller.
 * Only the server's confirmed replies change the visible state. Browser storage
 * contains routing/request IDs, never hidden hand/deck state or credentials.
 * The HTTP transport is injected so this logic can later target hosted staging.
 */
export class LocalTabletopControllerError extends Error {
  constructor(code) { super(code); this.code = code; this.name = 'LocalTabletopControllerError'; }
}

const fail = code => { throw new LocalTabletopControllerError(code); };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createLocalTabletopController({ transport, storage, idFactory, campaignId, storagePrefix = 'living-worlds-tabletop-local-v1' }) {
  if (typeof transport !== 'function' || typeof idFactory !== 'function' ||
      !uuid.test(campaignId || '') || !storage || typeof storage.getItem !== 'function' ||
      typeof storage.setItem !== 'function' || typeof storage.removeItem !== 'function') fail('invalid_controller_config');

  const key = suffix => `${storagePrefix}:${campaignId}:${suffix}`;
  const savedId = () => storage.getItem(key('session'));
  let snapshot = null;
  let characters = [];
  let sessionId = uuid.test(savedId() || '') ? savedId() : null;
  let busy = false;

  const request = async body => {
    if (busy) fail('request_in_progress');
    busy = true;
    try {
      const reply = await transport(body);
      if (!reply || !uuid.test(reply.session_id || '') || !Number.isSafeInteger(reply.revision) ||
          !reply.state || reply.state.revision !== reply.revision ||
          (sessionId && reply.session_id !== sessionId)) fail('invalid_server_reply');
      return reply;
    } finally { busy = false; }
  };
  const accept = reply => {
    sessionId = reply.session_id;
    storage.setItem(key('session'), sessionId);
    snapshot = reply.state;
    characters = Array.isArray(reply.characters) ? reply.characters : [];
    return reply;
  };
  const freshId = () => {
    const id = idFactory();
    if (!uuid.test(id || '')) fail('invalid_request_id');
    return id;
  };

  async function start() {
    if (sessionId) return refresh();
    const requestId = storage.getItem(key('start')) || freshId();
    storage.setItem(key('start'), requestId);
    const result = accept(await request({ operation: 'START', campaign_id: campaignId, client_request_id: requestId }));
    storage.removeItem(key('start'));
    return result;
  }

  async function refresh() {
    if (!sessionId) return start();
    try { return accept(await request({ operation: 'SNAPSHOT', session_id: sessionId })); }
    catch (error) {
      // The disposable server process was restarted. Do not trap the tester in
      // an unrecoverable browser-only session ID after that local reset.
      if (error?.code === 'tabletop_not_found') {
        sessionId = null; snapshot = null;
        storage.removeItem(key('session'));
        storage.removeItem(key('pending'));
      }
      throw error;
    }
  }

  const pending = () => {
    try {
      const value = JSON.parse(storage.getItem(key('pending')) || 'null');
      return value && value.operation === 'ACTION' && value.session_id === sessionId &&
        uuid.test(value.client_request_id || '') && Number.isSafeInteger(value.expected_revision) &&
        value.action && typeof value.action.type === 'string' ? value : null;
    } catch { return null; }
  };

  async function resolvePending() {
    const body = pending();
    if (!body) fail('no_pending_request');
    const reply = await request(body);
    // A recovered idempotency receipt can precede an already loaded snapshot.
    // Resolve the request without rolling the player back to older progress.
    const result = snapshot && reply.revision < snapshot.revision
      ? { session_id: sessionId, revision: snapshot.revision, state: snapshot, characters }
      : accept(reply);
    storage.removeItem(key('pending'));
    return result;
  }

  async function act(action) {
    if (busy) fail('request_in_progress');
    if (!sessionId || !snapshot) fail('session_not_started');
    if (pending()) fail('pending_request_needs_resolution');
    if (!action || !['MOVE', 'PLAY_CARD', 'END_TURN', 'RESTART'].includes(action.type)) fail('invalid_action');
    const body = { operation: 'ACTION', session_id: sessionId,
      client_request_id: freshId(), expected_revision: snapshot.revision, action };
    storage.setItem(key('pending'), JSON.stringify(body));
    try { return await resolvePending(); }
    catch (error) {
      if (error?.code === 'stale_revision' || error?.code === 'tabletop_stale_revision') {
        storage.removeItem(key('pending'));
        await refresh();
      }
      throw error;
    }
  }

  return {
    start, refresh, act, resolvePending, pending,
    get state() { return snapshot; },
    get characters() { return characters; },
    get sessionId() { return sessionId; },
    get busy() { return busy; },
  };
}
