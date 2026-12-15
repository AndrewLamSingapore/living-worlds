/** Ashen Gate narrative rules. Choice IDs have fixed effects; prose has no authority. */
export const NARRATIVE_RULES = 'ashen-narrative-v1';
export const MAX_NARRATIVE_REVISION = 128;
export const CHARACTER_DEFINITIONS = Object.freeze([
  { key: 'guard', name: 'Mara, Gate Warden', region: 'gatehouse' },
  { key: 'merchant', name: 'Ivo, Supply Keeper', region: 'gatehouse' },
  { key: 'archivist', name: 'Sera, Archivist', region: 'archive' },
]);
export const RELATIONSHIP_EFFECTS = Object.freeze({
  neutral: { score: 0, trust: 0, fear: 0, respect: 0 },
  aid: { score: 3, trust: 3, fear: 0, respect: 3 },
  harm: { score: -4, trust: -4, fear: 4, respect: 0 },
  promise_kept: { score: 3, trust: 3, fear: 0, respect: 3 },
  promise_broken: { score: -4, trust: -4, fear: 0, respect: 0 },
});
export class NarrativeRuleError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const fail = code => { throw new NarrativeRuleError(code); };
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
export function createNarrativeState({ campaignId, ownerId, characterIds }) {
  if (!uuid(campaignId) || !uuid(ownerId) || !Array.isArray(characterIds) || characterIds.length !== 3 ||
      !characterIds.every(uuid) || new Set(characterIds).size !== 3) fail('invalid_narrative_identity');
  return { rulesVersion: NARRATIVE_RULES, campaignId, ownerId, revision: 0, attempt: 1, turn: 0,
    status: 'active', location: 'gatehouse', supplies: 3, alarmWorking: true,
    guardInjured: true, guardSupplies: 0, shortcutOpen: false, wardKey: false, sealRestored: false,
    promise: null, characters: CHARACTER_DEFINITIONS.map((c, i) => ({ ...c, id: characterIds[i],
      status: 'ACTIVE', score: 0, trust: 0, fear: 0, respect: 0, memories: [] })), lastOutcome: null };
}
export function assertNarrativeState(state) {
  if (!state || state.rulesVersion !== NARRATIVE_RULES || !uuid(state.campaignId) || !uuid(state.ownerId) ||
      !Number.isSafeInteger(state.revision) || state.revision < 0 || state.revision > MAX_NARRATIVE_REVISION ||
      !Number.isSafeInteger(state.attempt) || state.attempt < 1 || !Number.isSafeInteger(state.turn) || state.turn < 0 || state.turn > 12 ||
      !['active','won','lost'].includes(state.status) || !['gatehouse','market','archive'].includes(state.location) ||
      !Number.isSafeInteger(state.supplies) || state.supplies < 0 || state.supplies > 3 ||
      !Number.isSafeInteger(state.guardSupplies) || state.guardSupplies < 0 ||
      ['alarmWorking','guardInjured','shortcutOpen','wardKey','sealRestored'].some(k => typeof state[k] !== 'boolean') ||
      !Array.isArray(state.characters) || state.characters.length !== 3 ||
      new Set(state.characters.map(c => c.id)).size !== 3) fail('invalid_narrative_state');
  for (let i = 0; i < 3; i++) {
    const c = state.characters[i], d = CHARACTER_DEFINITIONS[i];
    if (!uuid(c.id) || c.key !== d.key || c.region !== d.region || c.name !== d.name ||
        !['ACTIVE','INCAPACITATED','MISSING','DEAD','DEPARTED'].includes(c.status) ||
        ['score','trust','fear','respect'].some(k => !Number.isSafeInteger(c[k]) || c[k] < (k === 'fear' ? 0 : -100) || c[k] > 100) ||
        !Array.isArray(c.memories) || c.memories.length > 6 || c.memories.some(m =>
          m.campaignId !== state.campaignId || m.npcId !== c.id || !Number.isSafeInteger(m.revision) ||
          m.revision < 1 || m.revision > state.revision || typeof m.text !== 'string' || m.text.length > 600)) fail('invalid_character_state');
  }
  if (state.promise && (!['OPEN','FULFILLED','BROKEN'].includes(state.promise.status) ||
      state.promise.npcId !== state.characters[0].id || state.promise.actorId !== state.ownerId ||
      !Number.isSafeInteger(state.promise.createdRevision) || state.promise.createdRevision < 1 ||
      state.promise.createdRevision > state.revision || state.promise.obligation !== 'one_supply')) fail('invalid_promise_state');
  return state;
}
const guardPresent = s => s.location === 'gatehouse' && s.characters[0].status === 'ACTIVE';
export function narrativeChoices(state) {
  assertNarrativeState(state);
  if (state.revision === MAX_NARRATIVE_REVISION) return [];
  if (state.status !== 'active') return [{ id: 'restart', label: 'Begin another attempt; keep character memories' }];
  const choices = [];
  const add = (id, label) => choices.push({ id, label });
  if (guardPresent(state)) {
    if (state.guardInjured && state.supplies > 0) add('aid_guard', 'Give Mara a supply to treat her injury');
    if (state.alarmWorking) add('sabotage_alarm', 'Sabotage Mara’s warning lantern');
    else if (state.supplies > 0) add('repair_alarm', 'Use one supply to repair the warning lantern');
    if (state.promise?.status !== 'OPEN') add('promise_supplies', 'Promise Mara one supply for the defence');
    else {
      if (state.supplies > 0) add('deliver_supplies', 'Hand over one supply and fulfil your promise');
      add('break_promise', 'Tell Mara you will not honour your promise');
    }
    if (!state.shortcutOpen) add('request_help', 'Ask Mara to open the archive shortcut');
  }
  if (state.location === 'gatehouse') {
    add('travel_market', 'Take the market road toward the archive');
    if (state.shortcutOpen) add('take_shortcut', 'Use Mara’s shortcut to reach the archive');
    if (state.wardKey && state.supplies > 0) add('restore_seal', 'Use the ward key and one supply to restore the seal');
  }
  if (state.location === 'market') { add('travel_archive', 'Continue to the archive'); add('return_gate', 'Return to the Gatehouse'); }
  if (state.location === 'archive') {
    if (!state.wardKey) add('recover_key', 'Recover the ward key from its broken case');
    add('return_gate', 'Return to the Gatehouse with what you found');
  }
  add('wait', 'Wait and watch the current scene');
  return choices;
}
export function resolveGuardResponse(state) {
  assertNarrativeState(state);
  const guard = state.characters[0];
  const recall = guard.memories.filter(m => m.revision <= state.revision).slice(-2);
  if (guard.status !== 'ACTIVE' || !guardPresent(state)) return { intent: 'inactive', effect: 'none', recall: [] };
  if (guard.trust >= 3 && state.alarmWorking) return { intent: 'assist', effect: 'open_shortcut', recall };
  return { intent: guard.trust < 0 ? 'refuse' : 'patrol', effect: 'none', recall };
}
export function applyNarrativeChoice(prior, choiceId, expectedRevision) {
  assertNarrativeState(prior);
  if (prior.revision !== expectedRevision) fail('narrative_stale_revision');
  if (!narrativeChoices(prior).some(c => c.id === choiceId)) fail('narrative_choice_unavailable');
  const state = structuredClone(prior), revision = prior.revision + 1;
  let text, kind = 'neutral', target = null, npcActions = [];
  state.revision = revision;
  if (choiceId === 'restart') {
    state.attempt++; state.turn = 0; state.status = 'active'; state.location = 'gatehouse';
    state.supplies = 3; state.wardKey = false; state.sealRestored = false; state.shortcutOpen = false;
    text = 'A new breach opens at the Gatehouse. Your next attempt begins; people remember your previous actions.';
  } else {
    state.turn++;
    switch (choiceId) {
      case 'aid_guard': state.supplies--; state.guardInjured = false; kind = 'aid'; target = state.characters[0].id;
        text = 'You gave Mara a supply and treated her injury. She can hold her post again.'; break;
      case 'sabotage_alarm': state.alarmWorking = false; kind = 'harm'; target = state.characters[0].id;
        text = 'You broke Mara’s warning lantern. The Gatehouse can no longer signal approaching danger.'; break;
      case 'repair_alarm': state.supplies--; state.alarmWorking = true; kind = 'aid'; target = state.characters[0].id;
        text = 'You repaired Mara’s warning lantern with one supply. The Gatehouse can signal danger again.'; break;
      case 'promise_supplies': state.promise = { npcId: state.characters[0].id, actorId: state.ownerId,
          obligation: 'one_supply', status: 'OPEN', createdRevision: revision, resolvedRevision: null };
        text = 'You promised Mara one supply for the Gatehouse defence. No supply has changed hands yet.'; break;
      case 'deliver_supplies': state.supplies--; state.guardSupplies++; state.promise.status = 'FULFILLED';
        state.promise.resolvedRevision = revision; kind = 'promise_kept'; target = state.characters[0].id;
        text = 'You handed Mara the promised supply. She added it to the Gatehouse defence stores.'; break;
      case 'break_promise': state.promise.status = 'BROKEN'; state.promise.resolvedRevision = revision;
        kind = 'promise_broken'; target = state.characters[0].id;
        text = 'You told Mara you would not deliver the promised supply. She struck your promise from her defence plan.'; break;
      case 'request_help': {
        const response = resolveGuardResponse(prior);
        npcActions = [{ npc_id: state.characters[0].id, intent: response.intent, effect: response.effect,
          recalled_revisions: response.recall.map(m => m.revision) }];
        if (response.effect === 'open_shortcut') { state.shortcutOpen = true;
          text = 'Mara remembers your help and opens the archive shortcut. You can now bypass the market road.';
        } else text = response.intent === 'refuse' ? 'Mara refuses to open the shortcut after your actions. The market road remains open.'
          : 'Mara keeps the shortcut closed. She asks for a concrete reason to trust you; the market road remains open.';
        break;
      }
      case 'travel_market': state.location = 'market'; text = 'You took the market road. The archive lies ahead.'; break;
      case 'travel_archive': case 'take_shortcut': state.location = 'archive'; text = choiceId === 'take_shortcut'
        ? 'You reached the archive by the shortcut Mara opened.' : 'You reached the archive by the market road.'; break;
      case 'recover_key': state.wardKey = true; text = 'You recovered the ward key from its broken archive case.'; break;
      case 'return_gate': state.location = 'gatehouse'; text = 'You returned to the Gatehouse.'; break;
      case 'restore_seal': state.supplies--; state.sealRestored = true; state.status = 'won';
        text = 'You used the ward key and one supply to restore the Gatehouse seal.'; break;
      case 'wait': text = 'You waited while the ward continued to weaken.'; break;
      default: fail('narrative_choice_unavailable');
    }
    if (state.turn >= 12 && state.status !== 'won') state.status = 'lost';
  }
  // Travel is observed at arrival; other actions are observed in the scene where they occur.
  const eventRegion = ['travel_market','travel_archive','take_shortcut','return_gate'].includes(choiceId) ? state.location : prior.location;
  const roster = prior.characters.map(c => ({ id: c.id, region: c.region, status: c.status }));
  const witnessIds = choiceId === 'restart' ? [] : roster.filter(c => c.status === 'ACTIVE' && c.region === eventRegion).map(c => c.id);
  const effects = target ? [{ npc_id: target, kind }] : [];
  if (effects.some(e => !witnessIds.includes(e.npc_id))) fail('narrative_effect_without_witness');
  for (const character of state.characters) {
    if (!witnessIds.includes(character.id)) continue;
    character.memories.push({ campaignId: state.campaignId, npcId: character.id, revision, text });
    character.memories = character.memories.slice(-6);
    const delta = RELATIONSHIP_EFFECTS[effects.find(e => e.npc_id === character.id)?.kind || 'neutral'];
    for (const key of ['score','trust','fear','respect']) character[key] = clamp(character[key] + delta[key], key === 'fear' ? 0 : -100, 100);
  }
  state.lastOutcome = { revision, attempt: state.attempt, actionId: choiceId, text, region: eventRegion,
    roster, witnessIds, directedEffects: effects, npcActions, ruleRevision: NARRATIVE_RULES };
  assertNarrativeState(state);
  return state;
}
export function narrativeView(state) {
  assertNarrativeState(state);
  return { ...state, choices: narrativeChoices(state), goal: state.sealRestored ? 'The seal is restored.' : state.wardKey
    ? 'Return to the Gatehouse and use the ward key with one supply.' : 'Recover the archive ward key and restore the Gatehouse seal within twelve turns.',
    narrative: state.lastOutcome?.text || 'Mara holds the Gatehouse with an injured arm. Ivo watches the gate; Sera remains at the archive. The warning lantern is working.' };
}
