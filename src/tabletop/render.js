/** Safe, dependency-free DOM renderer for the read-only P2 tabletop preview. */
import { CARDS, DEMO_STAGES, OBJECTIVES, REGIONS, cardType, regionDistance } from './demo-data.js';

const $ = (doc, id) => doc.getElementById(id);
const text = (doc, id, value) => { $(doc, id).textContent = String(value); };
const child = (doc, tag, className, content) => {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  if (content !== undefined) el.textContent = content;
  return el;
};

function pips(doc, id, total, filled) {
  const elements = Array.from({ length: total }, (_, index) =>
    child(doc, 'span', `pip${index < filled ? ' active' : ''}`));
  $(doc, id).replaceChildren(...elements);
}

export function buildPreviewControls(doc, onStage, onRegion) {
  const stages = DEMO_STAGES.map((stage, index) => {
    const button = child(doc, 'button', 'stage-tab', stage.label);
    button.type = 'button';
    button.dataset.stageIndex = String(index);
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', `Show sample moment: ${stage.title}`);
    button.addEventListener('click', () => onStage(index));
    return button;
  });
  $(doc, 'stageTabs').replaceChildren(...stages);

  const buttons = Object.entries(REGIONS).map(([id, region]) => {
    const button = child(doc, 'button', 'region-button');
    button.type = 'button';
    button.dataset.region = id;
    button.setAttribute('aria-pressed', 'false');
    button.append(child(doc, 'span', '', region.name), child(doc, 'small', '', region.kind));
    button.addEventListener('click', () => onRegion(id));
    return button;
  });
  $(doc, 'regionList').replaceChildren(...buttons);
}

export function renderStage(doc, stage, index, onCard) {
  const state = stage.sample;
  text(doc, 'dayValue', String(state.day).padStart(2, '0'));
  text(doc, 'healthValue', `${state.health} / 5`);
  text(doc, 'apValue', `${state.actionPoints} / 3`);
  pips(doc, 'healthPips', 5, state.health);
  pips(doc, 'apPips', 3, state.actionPoints);
  text(doc, 'positionLabel', REGIONS[state.location].name);
  text(doc, 'boardPhase', state.status === 'won' ? 'The ward is restored' : state.status === 'lost' ? 'Third nightfall · the ward is broken' : `Day ${state.day} of 3 · the ward is weakening`);
  text(doc, 'momentHeading', stage.title);
  text(doc, 'momentStory', stage.story);

  const badge = $(doc, 'statusBadge');
  badge.classList.toggle('is-won', state.status === 'won');
  badge.classList.toggle('is-lost', state.status === 'lost');
  badge.textContent = state.status === 'won' ? 'Victory · seal restored' : state.status === 'lost' ? 'Defeat · third nightfall' : state.events.guardPending ? 'Encounter · sentinel awaits' : 'The quest is underway';

  const objectives = OBJECTIVES.map(({ id, name }, objectiveIndex) => {
    const done = state.objectives[id];
    const li = child(doc, 'li', `objective${done ? ' done' : ''}`);
    li.append(child(doc, 'span', 'objective-marker', done ? '✓' : String(objectiveIndex + 1)));
    const details = child(doc, 'div');
    details.append(child(doc, 'span', '', name), child(doc, 'small', '', done ? 'Fulfilled' : 'Not yet fulfilled'));
    li.append(details);
    return li;
  });
  $(doc, 'objectivesList').replaceChildren(...objectives);

  const cardElements = state.hand.map((instanceId) => {
    const card = cardType(instanceId);
    if (!card) throw new Error('Unrecognized preview card');
    const button = child(doc, 'button', 'skill-card');
    button.type = 'button';
    button.dataset.cardId = instanceId;
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', `Inspect ${card.name}; ${card.cost} action point; ${card.description}`);
    const head = child(doc, 'div', 'card-top');
    head.append(child(doc, 'span', 'card-category', card.type), child(doc, 'span', 'card-cost', String(card.cost)));
    button.append(head, child(doc, 'span', 'card-illustration', card.id === 'scout' ? '⌁' : card.id === 'guard' ? '♜' : card.id === 'parley' ? '⚖' : card.id === 'focus' ? '✧' : '❈'), child(doc, 'strong', '', card.name), child(doc, 'small', '', card.description));
    button.addEventListener('click', () => onCard(instanceId));
    return button;
  });
  if (cardElements.length === 0) cardElements.push(child(doc, 'p', 'empty-hand', 'Your hand is empty.'));
  $(doc, 'cardList').replaceChildren(...cardElements);
  text(doc, 'handCount', String(state.hand.length).padStart(2, '0'));

  for (const button of $(doc, 'stageTabs').querySelectorAll('button.stage-tab')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.stageIndex) === index));
  }
  const previousStage = $(doc, 'previousStage');
  const nextStage = $(doc, 'nextStage');
  if (previousStage) previousStage.disabled = index === 0;
  if (nextStage) nextStage.disabled = index === DEMO_STAGES.length - 1;
  const position = REGIONS[state.location];
  $(doc, 'playerToken').setAttribute('transform', `translate(${position.x} ${position.y})`);
}

export function renderSelection(doc, stage, selectedRegion, selectedCard, { live = false, practice = false } = {}) {
  const state = stage.sample;
  for (const place of doc.querySelectorAll('.map-place')) {
    const region = place.dataset.region;
    place.classList.toggle('is-current', region === state.location);
    place.classList.toggle('is-adjacent', regionDistance(state.location, region) === 1);
    place.classList.toggle('is-selected', region === selectedRegion && !selectedCard);
    place.setAttribute('aria-pressed', String(region === selectedRegion && !selectedCard));
    place.setAttribute('aria-label', `Inspect ${REGIONS[region].name}${region === state.location ? ', wanderer here' : ''}${regionDistance(state.location, region) === 1 ? ', adjacent' : ''}`);
  }
  for (const button of $(doc, 'regionList').querySelectorAll('button')) {
    button.classList.toggle('is-current', button.dataset.region === state.location);
    button.setAttribute('aria-pressed', String(button.dataset.region === selectedRegion && !selectedCard));
    const kind = button.querySelector('small');
    kind.textContent = button.dataset.region === state.location ? 'Wanderer here' : regionDistance(state.location, button.dataset.region) === 1 ? 'Adjacent region' : REGIONS[button.dataset.region].kind;
  }
  for (const button of $(doc, 'cardList').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.cardId === selectedCard));
  }

  if (selectedCard) {
    const card = cardType(selectedCard);
    if (!card) throw new Error('Unrecognized selected card');
    text(doc, 'detailKicker', `${card.type} · ${card.cost} ACTION POINT`);
    text(doc, 'detailHeading', card.name);
    text(doc, 'detailText', card.description);
    text(doc, 'detailFoot', practice
      ? 'Choose Play selected card to use this card. Check the action preview before confirming.'
      : live
      ? 'Select Play selected card to ask the local rules server to validate and commit this action.'
      : 'This is a sample card. In a future live session, the server will validate its cost, ownership and prerequisites.');
  } else {
    const region = REGIONS[selectedRegion];
    const distance = regionDistance(state.location, selectedRegion);
    text(doc, 'detailKicker', region.kind);
    text(doc, 'detailHeading', region.name);
    text(doc, 'detailText', region.description);
    text(doc, 'detailFoot', practice
      ? distance === 0 ? 'Your wanderer is here.' : distance === 1 ? 'This adjacent move costs one action point. Choose Move to practice it.' : `${distance} connected paths away. Travel through adjacent regions.`
      : live
      ? distance === 0 ? 'Your wanderer is here.' : distance === 1 ? 'This adjacent move costs one action point. Select Move to submit it.' : `${distance} connected paths away. Move through adjacent regions in sequence.`
      : distance === 0 ? 'Your wanderer is here in this sample moment.' : distance === 1 ? 'Adjacent to your sample location. A live move will cost one action point.' : `${distance} connected paths from your sample location. A live game will require each move in sequence.`);
  }
}

export function announce(doc, message) {
  text(doc, 'announcement', message);
}
