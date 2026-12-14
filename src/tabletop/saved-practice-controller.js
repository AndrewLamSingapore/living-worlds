/** Opt-in, device-only practice. Replay a bounded action journal, never trust a saved snapshot. */
import { applyTabletopAction, createTabletopState } from '../../supabase/functions/_shared/tabletop-rules.js';

export const SAVE_KEY = 'living-worlds:broken-seal:local-practice:v1';
const LIMIT = 256;
const fail = code => Object.assign(new Error(code), { code });
const session = 'device-only-practice';

function cleanAction(action) {
  if (!action || typeof action !== 'object' || Array.isArray(action)) throw fail('local_save_invalid');
  const fields = { MOVE: 'destination', PLAY_CARD: 'card_id', END_TURN: null, RESTART: null };
  if (!Object.hasOwn(fields, action.type)) throw fail('local_save_invalid');
  const field = fields[action.type];
  if (Object.keys(action).length !== (field ? 2 : 1) ||
      (field && (typeof action[field] !== 'string' || action[field].length > 80))) throw fail('local_save_invalid');
  return field ? { type: action.type, [field]: action[field] } : { type: action.type };
}

export function replayLocalJournal(raw) {
  if (typeof raw !== 'string' || raw.length > 65536) throw fail('local_save_invalid');
  try {
    const journal = JSON.parse(raw);
    if (!journal || journal.version !== 1 || Object.keys(journal).length !== 2 ||
        !Array.isArray(journal.actions) || journal.actions.length > LIMIT) throw fail('local_save_invalid');
    let state = createTabletopState();
    const actions = journal.actions.map(cleanAction);
    for (const action of actions) state = applyTabletopAction(state, { ...action, expected_revision: state.revision }).state;
    return { state, actions };
  } catch { throw fail('local_save_invalid'); }
}

export function createSavedPracticeController(storage) {
  let snapshot = null, actions = [], expected = null;
  const reply = () => ({ session_id: session, revision: snapshot.revision, state: structuredClone(snapshot), event: structuredClone(snapshot.history.at(-1)) });
  const read = () => {
    try { return storage.getItem(SAVE_KEY); } catch { throw fail('local_save_unavailable'); }
  };
  function persist(next) {
    if (read() !== expected) throw fail('local_save_changed');
    const raw = JSON.stringify({ version: 1, actions: next });
    try { storage.setItem(SAVE_KEY, raw); } catch { throw fail('local_save_unavailable'); }
    expected = raw;
  }
  return {
    async start() {
      if (snapshot) return reply();
      expected = read();
      const loaded = expected === null ? { state: createTabletopState(), actions: [] } : replayLocalJournal(expected);
      if (expected === null) persist([]);
      snapshot = loaded.state;
      actions = loaded.actions;
      return reply();
    },
    async refresh() {
      const raw = read();
      if (raw === null) throw fail('local_save_missing');
      const loaded = replayLocalJournal(raw);
      snapshot = loaded.state; actions = loaded.actions; expected = raw;
      return reply();
    },
    async act(action) {
      if (!snapshot) throw fail('practice_not_started');
      if (actions.length >= LIMIT) throw fail('local_save_full');
      const clean = cleanAction(action);
      const result = applyTabletopAction(snapshot, { ...clean, expected_revision: snapshot.revision });
      const next = [...actions, clean];
      persist(next);
      snapshot = result.state; actions = next;
      return reply();
    },
    inspect(action) {
      if (!snapshot) return { allowed: false, code: 'practice_not_started' };
      if (actions.length >= LIMIT) return { allowed: false, code: 'local_save_full' };
      try {
        const result = applyTabletopAction(snapshot, { ...cleanAction(action), expected_revision: snapshot.revision });
        return {
          allowed: true, actionPointsAfter: result.state.actionPoints, dayAfter: result.state.day,
          consequence: {
            healthDelta: result.state.health - snapshot.health,
            newlyAchievedObjectives: Object.keys(result.state.objectives).filter(key => result.state.objectives[key] && !snapshot.objectives[key]),
            guardPending: result.state.events.guardPending,
            statusAfter: result.state.status,
            outcomeAfter: result.state.outcome
          }
        };
      } catch (error) { return { allowed: false, code: error?.code || 'invalid_action' }; }
    },
    clear() {
      // Explicit user action only; a stale tab must not delete newer progress.
      if (read() !== expected) throw fail('local_save_changed');
      try { storage.removeItem(SAVE_KEY); } catch { throw fail('local_save_unavailable'); }
      snapshot = null; actions = []; expected = null;
    },
    pending: () => null,
    resolvePending: () => Promise.reject(fail('no_pending_request')),
    get state() { return snapshot ? structuredClone(snapshot) : null; },
    get sessionId() { return snapshot ? session : null; }
  };
}
