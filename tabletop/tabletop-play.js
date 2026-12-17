/** Shared tabletop gameplay UI: local fixture or isolated staging authority. */
import { CARDS, DEMO_STAGES, OBJECTIVES, REGIONS, cardType, regionDistance } from '../src/tabletop/demo-data.js';
import { announce, buildPreviewControls, renderSelection, renderStage } from '../src/tabletop/render.js';

const el = (doc, id) => doc.getElementById(id);
const makeButton = (doc, label, className) => {
  const button = doc.createElement('button');
  button.type = 'button'; button.textContent = label; button.className = className;
  return button;
};
const labelError = error => ({
  local_save_invalid: 'The local journal is invalid or incompatible. Clear it explicitly to start again.',
  local_save_unavailable: 'Device storage is unavailable. The action was not committed.',
  local_save_changed: 'Another tab changed the local save. Reload and resume before playing.',
  local_save_missing: 'The local save is missing. Reload to start again.',
  local_save_full: 'The 256-action local journal is full. Clear it explicitly to begin a new adventure.',
  network_uncertain: 'The connection is uncertain. Retry the same saved request ID before taking another action.',
  pending_request_needs_resolution: 'Resolve the pending request before making another move.',
  nonadjacent_move: 'Move only to a connected adjacent region.',
  insufficient_action_points: 'Not enough action points. End the turn to continue.',
  card_not_in_hand: 'That card is no longer in your hand.',
  unknown_card: 'Select a card in your current hand.',
  session_finished: 'This attempt has ended. Restart to try again.',
  ward_key_prerequisite: 'Visit the Watchtower before using Quiet Geometry at the Archive.',
  no_crossing_to_resolve: 'This card is only used at an unresolved sentinel encounter.',
  resolve_crossing_first: 'Resolve the sentinel encounter before moving again.',
  seal_prerequisite: 'Return with the ward key to restore the Gatehouse seal.',
  stale_revision: 'Another request advanced the session. The latest saved state has been loaded.',
  tabletop_stale_revision: 'Another request advanced the session. The latest saved state has been loaded.',
  not_authenticated: 'Your guest session expired. Reload and sign in before retrying the same action.',
  account_changed_reload_required: 'The player account changed. Reload this page.',
  tabletop_schema_unavailable: 'The staging database has not been commissioned; never use production as a substitute.',
})[error?.code] || `Action not committed: ${error?.code || 'service unavailable'}.`;

export function practiceNextStep(current) {
  if (!current) return 'Choose Start practice. Your first destination is Lantern Market, on the way to the Watchtower.';
  if (current.status === 'won') return 'The seal is restored. Choose Restart after ending to play again.';
  if (current.status === 'lost') return 'The third night has fallen. Choose Restart after ending to try a different route.';
  if (current.actionPoints === 0) return current.day === 3
    ? 'No action points remain. End turn to finish this attempt, then restart.'
    : 'No action points remain. End turn to begin the next day with three action points and a new hand.';
  if (current.events.guardPending) return 'The sentinel blocks passage. Inspect Iron Resolve or Keeper’s Promise to resolve the encounter.';
  if (current.moves === 0) return 'Find the Watchtower clue. Select Lantern Market on the map, then choose Move to selected region. This costs one action point.';
  if (!current.objectives.watchtower) return 'Reach the Watchtower to find the clue. Select a connected region, then choose Move to selected region.';
  if (!current.objectives.wardKey) return 'Recover the ward key at the Old Archive using Quiet Geometry. Select a connected region or inspect a card.';
  return 'Return to the Gatehouse and use Sealweaver Thread to restore the seal. Select a connected region or inspect a card.';
}

export function practiceResult(current) {
  if (current.status === 'won') return 'You restored the Gatehouse seal before the third nightfall.';
  if (current.status === 'lost') return 'The third night fell before you restored the seal.';
  const last = current.history.at(-1);
  if (last?.type === 'MOVE') return `You moved to ${REGIONS[current.location].name}. ${current.actionPoints} action points remain.`;
  if (last?.type === 'PLAY_CARD') return `You played ${CARDS[last.detail]?.name || 'a card'}. ${current.actionPoints} action points remain.`;
  if (last?.type === 'END_TURN') return `Day ${current.day} begins with three action points and a new hand.`;
  return 'You begin at the Gatehouse with three action points. Each move and card costs one point.';
}

export async function startTabletopPlay(doc, controller, { mode = 'local', saveOnDevice = false } = {}) {
  if (!['local', 'staging', 'practice'].includes(mode) || !controller) throw new TypeError('Playable controller required');
  const staging = mode === 'staging';
  const practice = mode === 'practice';
  doc.title = practice ? 'The Broken Seal — Free Practice Adventure | Living Worlds' : `Living Worlds — ${staging ? 'Staging' : 'Local'} Tabletop Playtest`;
  el(doc, 'page-title').textContent = practice ? 'The Broken Seal' : `The Broken Seal · ${staging ? 'Staging' : 'Local'} Playtest`;
  doc.querySelector('.preview-indicator').textContent = practice ? (saveOnDevice ? 'DEVICE-LOCAL PRACTICE · SAVE ON' : 'FREE PRACTICE · NO SAVE') : staging ? 'PRIVATE STAGING · NOT PUBLIC' : 'LOCAL PLAYTEST · NOT PRODUCTION';
  const practiceLink = doc.querySelector('.practice-link');
  if (practiceLink) practiceLink.hidden = true;
  doc.querySelector('.release-note p').textContent = practice
    ? saveOnDevice ? 'Progress saves in this browser. Use one tab. Clearing browser data removes your save. The journal holds up to 256 actions.' : 'Free browser practice. No sign-in needed. Reloading resets this adventure.'
    : staging
    ? 'Private playtest. Progress and witnessed character memories save after each committed action. Test campaigns expire after seven days.'
    : 'This is a localhost-only development game. Actions run through the original server-side rules and are stored in the local server process. No real account, Supabase project, production session or cloud database is involved. Restarting the server resets progress.';
  doc.querySelector('.chapter-nav-title .eyebrow').textContent = practice ? 'YOUR NEXT STEP' : 'ADVENTURE COMMANDS';
  doc.querySelector('.chapter-nav-title small').textContent = practice ? practiceNextStep(controller.state) : 'Every action waits for a committed server response.';
  if (practice) {
    doc.querySelector('.release-note').setAttribute('aria-label', 'Practice and saving');
    doc.querySelector('.chapter-nav').setAttribute('aria-label', 'Adventure controls');
    doc.querySelector('.game-grid').setAttribute('aria-label', 'Adventure board');
    doc.querySelector('.campaign-panel').setAttribute('aria-label', 'Your character and objectives');
    doc.querySelector('.notes-panel').setAttribute('aria-label', 'Selected region or card');
    el(doc, 'worldMap').setAttribute('aria-label', 'Select a region on the map or use the region buttons below.');
    const saveLink = doc.createElement('a');
    saveLink.href = saveOnDevice ? '/tabletop/practice' : '/tabletop/practice?save=local';
    saveLink.textContent = saveOnDevice ? 'Open a separate unsaved adventure' : 'Start or resume device-saved practice';
    doc.querySelector('.release-note p').append(' ', saveLink);
  }
  doc.querySelector('.hand-notice').textContent = practice ? 'Select a card to see its effect and cost, then choose Play selected card.' : 'Select a card, then choose Play selected card. The rules server validates the request.';
  if (practice) {
    // Keep the result and move control beside the board on narrow screens.
    doc.querySelector('.map-frame').before(doc.querySelector('.journey-status'));
    doc.querySelector('.region-index').after(doc.querySelector('.preview-actions'));
  }
  doc.querySelector('.tabletop-footer p:last-child').textContent = practice
    ? 'The Broken Seal · Browser practice. Saved story campaigns are separate.'
    : staging
    ? 'Staging only. Progress is saved remotely after the server commits it. Not a public release.'
    : 'Local-only gameplay fixture. Not a public release. Browser reload retains the session while this server process runs.';

  if (staging) {
    const narrativeLink = doc.createElement('a');
    narrativeLink.href = '/narrative?play=staging';
    narrativeLink.textContent = 'Play the narrative memory adventure';
    doc.querySelector('.tabletop-footer p:last-child').append(' ', narrativeLink);
  }
  const controls = el(doc, 'stageTabs');
  const practiceHint = practice ? doc.createElement('p') : null;
  if (practiceHint) {
    practiceHint.className = 'hand-notice';
    practiceHint.setAttribute('role', 'status');
    practiceHint.setAttribute('aria-live', 'polite');
    practiceHint.id = 'practice-action-guidance';
    doc.querySelector('.preview-actions').after(practiceHint);
  }
  const startButton = makeButton(doc, 'Start adventure', 'gold-button');
  const refreshButton = makeButton(doc, 'Refresh saved state', 'outline-button');
  const retryButton = makeButton(doc, 'Retry pending action', 'outline-button');
  const endButton = makeButton(doc, 'End turn / Nightfall', 'outline-button');
  const restartButton = makeButton(doc, 'Restart after ending', 'outline-button');
  const moveButton = makeButton(doc, 'Move to selected region', 'gold-button');
  const playButton = makeButton(doc, 'Play selected card', 'gold-button');
  controls.replaceChildren(...(practice ? [startButton, endButton, restartButton] : [startButton, refreshButton, retryButton, endButton, restartButton]));
  controls.classList.add('local-controls');
  doc.querySelector('.preview-actions').replaceChildren(moveButton);
  doc.querySelector('.hand-panel').append(playButton);
  playButton.classList.add('local-play-card');

  const guide = practice && !saveOnDevice ? doc.createElement('section') : null;
  const guideText = doc.createElement('p');
  const guideAction = makeButton(doc, '', 'gold-button');
  const route = DEMO_STAGES.find(stage => stage.id === 'victory').actions;
  let guideStep = 0;
  let followingRoute = true;
  const reasons = [
    'The Watchtower has a clue. The path from the Gatehouse goes through Lantern Market.',
    'From the market you can reach the Watchtower. Visiting it gives you the clue.',
    'You found the Watchtower clue. The key is at the Old Archive, beyond Whisper Grove.',
    'You have spent today’s three points. End the day to draw fresh cards and get three more points.',
    'The archive is one move from the grove. Take the clue there.',
    'You have the clue and you’re at the archive. Quiet Geometry lets you recover the key.',
    'You have the key. Head back through the grove toward the Gatehouse.',
    'Your points are spent. Begin the last day with a fresh hand.',
    'Go through the market. You’ll need two points after this move to finish.',
    'Return to the Gatehouse with the key. Keep your last point for the seal.',
    'Play Sealweaver Thread here to repair the seal before nightfall.',
  ];
  if (guide) {
    const heading = doc.createElement('h2');
    heading.id = 'practice-guide-heading';
    heading.textContent = 'Learn to play';
    const objective = doc.createElement('p');
    objective.textContent = 'Goal: find the Watchtower clue, recover the key at the Old Archive, and restore the Gatehouse seal before the third night falls.';
    guide.className = 'practice-guide';
    guide.id = 'practice-guide';
    guide.setAttribute('aria-labelledby', heading.id);
    guideText.setAttribute('aria-live', 'polite');
    guide.append(heading, objective, guideText, guideAction);
    doc.querySelector('.chapter-nav').before(guide);
    guideAction.addEventListener('click', async () => {
      if (!state()) return run(() => controller.start(), 'Practice started');
      const action = route[guideStep];
      if (followingRoute && action && controller.inspect(action).allowed) {
        await run(() => controller.act(action), 'Action played');
      }
    });
  }

  const characterPanel = staging ? doc.createElement('section') : null;
  if (characterPanel) {
    characterPanel.className = 'character-memory-panel';
    characterPanel.id = 'character-memory';
    characterPanel.setAttribute('aria-label', 'Characters and saved memories');
    characterPanel.setAttribute('aria-live', 'polite');
    doc.querySelector('.game-grid').after(characterPanel);
  }

  let selectedRegion = controller.state?.location || 'gatehouse';
  let selectedCard = null;
  let pendingUI = false;
  const state = () => controller?.state;
  const currentStage = () => {
    const current = state();
    if (!current) return DEMO_STAGES[0];
    return {
      sample: current,
      title: practice ? `At ${REGIONS[current.location].name}` : `Attempt ${current.attempt} · Revision ${current.revision}`,
      story: (practice || staging) ? practiceResult(current) : `Last committed action: ${current.history.at(-1)?.type || 'START'} · ${current.history.at(-1)?.detail || 'The Ashen Gate'}.`,
    };
  };

  function render() {
    const current = state();
    if (guide) {
      const action = route[guideStep];
      guideAction.hidden = !!current && (!followingRoute || !action || current.status !== 'active');
      guideAction.disabled = pendingUI;
      if (!current) {
        guideText.textContent = 'Follow the suggested moves or choose your own on the board. Reloading starts over.';
        guideAction.textContent = 'Begin at the Gatehouse';
      } else if (current.status !== 'active') {
        guideText.textContent = practiceResult(current);
      } else if (!followingRoute || !action) {
        guideText.textContent = practiceNextStep(current);
      } else {
        const preview = controller.inspect(action);
        guideAction.disabled = pendingUI || !preview.allowed;
        guideText.textContent = `Day ${current.day} · ${REGIONS[current.location].name} · ${current.actionPoints} points left. ${reasons[guideStep]}`;
        guideAction.textContent = action.type === 'MOVE'
          ? `Move to ${REGIONS[action.destination].name} (1 point)`
          : action.type === 'END_TURN' ? `Begin day ${current.day + 1}`
          : `Play ${cardType(action.card_id).name} (1 point)`;
      }
    }
    if (characterPanel) {
      const title = doc.createElement('h2');
      title.textContent = 'Who remembers you';
      const rows = (controller.characters || []).map(character => {
        const row = doc.createElement('p');
        row.textContent = `${character.name} · Trust ${character.trust} · ${character.memory || 'You have not met during this adventure.'}`;
        return row;
      });
      characterPanel.replaceChildren(title, ...rows);
    }
    if (practice || staging) doc.querySelector('.chapter-nav-title small').textContent = staging && !current
      ? 'Choose Start adventure. Your first destination is Lantern Market, on the way to the Watchtower.'
      : practiceNextStep(current);
    if (practice) {
      doc.querySelector('.chapter-nav-title small').textContent = current ? practiceNextStep(current)
        : saveOnDevice ? 'Choose Start / resume locally to open your adventure on this device.' : practiceNextStep(null);
      startButton.hidden = !!current;
      endButton.hidden = !current || current.status !== 'active';
      restartButton.hidden = !current || current.status === 'active';
    }
    if (current) {
      renderStage(doc, currentStage(), 0, selectCard);
      renderSelection(doc, currentStage(), selectedRegion, selectedCard, { live: true, practice });
    } else if (practice) {
      renderStage(doc, DEMO_STAGES[0], 0, selectCard);
      renderSelection(doc, DEMO_STAGES[0], selectedRegion, selectedCard, { practice: true });
      el(doc, 'momentHeading').textContent = 'Start at the Gatehouse';
      el(doc, 'momentStory').textContent = 'Choose Start practice to begin your adventure.';
      el(doc, 'statusBadge').textContent = 'Ready to start';
    }
    const actionable = !!current && current.status === 'active' && !pendingUI && !controller.pending();
    startButton.disabled = !!current || pendingUI;
    refreshButton.disabled = !controller?.sessionId || pendingUI;
    retryButton.disabled = !controller?.pending() || pendingUI;
    endButton.disabled = !actionable;
    restartButton.disabled = !current || current.status === 'active' || pendingUI || !!controller.pending();
    moveButton.disabled = !actionable || selectedRegion === current.location ||
      regionDistance(current.location, selectedRegion) !== 1 || current.actionPoints < 1 || current.events.guardPending;
    const selectedType = selectedCard ? cardType(selectedCard) : null;
    playButton.disabled = !actionable || !selectedType || !current.hand.includes(selectedCard) ||
      current.actionPoints < selectedType.cost;
    if (practiceHint && typeof controller.inspect === 'function') {
      const action = selectedCard ? { type: 'PLAY_CARD', card_id: selectedCard } : { type: 'MOVE', destination: selectedRegion };
      const chosen = selectedCard || (current && selectedRegion !== current.location);
      if (!current) practiceHint.textContent = 'Start practice to inspect available moves and cards.';
      else if (current.status !== 'active') practiceHint.textContent = 'This attempt has ended. Restart to try again.';
      else if (!chosen) practiceHint.textContent = 'Select a neighboring region or a card to preview its effect.';
      else {
        const result = controller.inspect(action);
        practiceHint.textContent = result.allowed ? `Action available · ${result.actionPointsAfter} action points remaining after this move or card.` : labelError(result);
        if (result.allowed && result.consequence) {
          const effect = result.consequence;
          const details = [];
          if (effect.healthDelta) details.push('Health change: ' + (effect.healthDelta > 0 ? '+' : '') + effect.healthDelta);
          if (effect.newlyAchievedObjectives.length) details.push('Completes: ' + effect.newlyAchievedObjectives.map(id => OBJECTIVES.find(objective => objective.id === id)?.name || id).join(', '));
          if (effect.guardPending) details.push('Sentinel encounter remains unresolved');
          if (effect.statusAfter !== 'active') details.push(effect.statusAfter === 'won' ? 'Restores the seal and wins the adventure' : 'Ends this attempt');
          if (details.length) practiceHint.textContent += ' · ' + details.join(' · ') + '. Preview only.';
        }
        if (!result.allowed) { if (selectedCard) playButton.disabled = true; else moveButton.disabled = true; }
      }
      moveButton.setAttribute('aria-describedby', practiceHint.id);
      playButton.setAttribute('aria-describedby', practiceHint.id);
    }
    startButton.textContent = current ? practice ? 'Practice underway' : 'Session started' : practice ? (saveOnDevice ? 'Start / resume locally' : 'Start practice') : 'Start adventure';
  }

  function selectRegion(regionId) {
    if (!Object.hasOwn(REGIONS, regionId)) return;
    selectedRegion = regionId; selectedCard = null;
    render();
    announce(doc, `Selected ${REGIONS[regionId].name}. ${practice ? 'Choose Move to apply the practice rules.' : 'Choose Move to request a server-validated transition.'}`);
  }

  function selectCard(cardId) {
    if (!state()?.hand.includes(cardId)) return;
    selectedCard = cardId;
    render();
    announce(doc, `Selected ${cardType(cardId).name}. ${practice ? 'Choose Play selected card to apply the practice rules.' : 'Choose Play selected card to submit it.'}`);
  }

  buildPreviewControls(doc, () => {}, selectRegion);
  controls.replaceChildren(...(practice ? [startButton, endButton, restartButton] : [startButton, refreshButton, retryButton, endButton, restartButton]));
  for (const place of doc.querySelectorAll('.map-place')) {
    place.addEventListener('click', () => selectRegion(place.dataset.region));
    place.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectRegion(place.dataset.region); }
    });
  }

  async function run(task, successMessage) {
    if (pendingUI) return;
    pendingUI = true;
    render(); announce(doc, practice ? 'Applying the original practice rules…' : 'Waiting for the rules server to confirm the action…');
    try {
      const response = await task();
      if (response?.state) {
        if (guide && response.event) {
          const event = response.event;
          const expected = route[guideStep];
          if (event.type === 'START' || event.type === 'RESTART') {
            guideStep = 0;
            followingRoute = true;
          } else if (expected && expected.type === event.type &&
              (expected.type === 'END_TURN' || expected.destination === event.detail ||
               expected.card_id?.split(':')[0] === event.detail)) {
            guideStep++;
          } else {
            followingRoute = false;
          }
        }
        selectedRegion = response.state.location;
        selectedCard = null;
      }
      announce(doc, `${successMessage} · ${practice ? 'Practice step' : 'Saved revision'} ${response.revision}.`);
    } catch (error) { announce(doc, labelError(error)); }
    finally { pendingUI = false; render(); }
  }

  startButton.addEventListener('click', () => run(() => controller.start(), practice ? 'Practice adventure started' : 'Adventure started'));
  refreshButton.addEventListener('click', () => run(() => controller.refresh(), 'Saved state loaded'));
  retryButton.addEventListener('click', () => run(() => controller.resolvePending(), 'Original request resolved'));
  endButton.addEventListener('click', () => run(() => controller.act({ type: 'END_TURN' }), 'Turn ended'));
  restartButton.addEventListener('click', () => run(() => controller.act({ type: 'RESTART' }), 'New attempt started'));
  moveButton.addEventListener('click', () => run(() => controller.act({ type: 'MOVE', destination: selectedRegion }), 'Move committed'));
  playButton.addEventListener('click', () => run(() => controller.act({ type: 'PLAY_CARD', card_id: selectedCard }), 'Card played'));

  if (controller.sessionId && !controller.state) await run(() => controller.refresh(), 'Recovered saved session');
  else {
    render(); announce(doc, controller.state ? 'Saved adventure ready.' : staging
      ? 'Staging ready. Start adventure to create or resume your private test campaign.'
      : practice ? (saveOnDevice ? 'Device-local table ready. Choose Start / resume locally.' : 'Practice table ready. Start your adventure. Reloading clears progress.')
      : 'Local playtest ready. Start adventure to create a fixture session.');
  }
}
