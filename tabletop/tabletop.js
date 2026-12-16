/** Living Worlds — interface-only tabletop preview, never a gameplay authority. */
import { DEMO_STAGES, REGIONS } from '../src/tabletop/demo-data.js';
import { announce, buildPreviewControls, renderSelection, renderStage } from '../src/tabletop/render.js';

// P2 remains the production default. The P4 harness can be entered only from
// loopback with an explicit query parameter and a separately started local server.
const localPlay = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) &&
  new URLSearchParams(location.search).get('play') === 'local';
const stagingPlay = (/^living-worlds-[a-z0-9]+-andrew-lam-singapore\.vercel\.app$/i.test(location.hostname) ||
  location.hostname === 'living-worlds-git-private-tabletop-staging-andrew-lam-singapore.vercel.app') &&
  new URLSearchParams(location.search).get('play') === 'staging';
const practicePlay = /^\/tabletop\/practice\/?$/.test(location.pathname);
if (practicePlay) {
  // A separate, no-save browser exercise. Never imports Auth or server transport.
  if (new URLSearchParams(location.search).get('save') === 'local') {
    const { startSavedPracticeAdventure } = await import('./tabletop-saved-practice.js');
    await startSavedPracticeAdventure(document);
  } else {
    const { startPracticeAdventure } = await import('./tabletop-practice.js');
    await startPracticeAdventure(document);
  }
  if (new URLSearchParams(location.search).get('tutorial') !== '1') {
    const { mountCharacterDemo } = await import('./character-demo.js');
    mountCharacterDemo(document);
  }
} else if (localPlay) {
  const { startLocalPlay } = await import('./tabletop-local.js');
  await startLocalPlay(document);
} else if (stagingPlay) {
  // Requires an independent preview-only server flag and staging credentials.
  document.querySelector('.preview-indicator').textContent = 'CONNECTING PRIVATE PLAYTEST';
  document.querySelector('.release-note p').textContent = 'Checking your guest account and saved adventure…';
  const { startStagingPlay } = await import('./tabletop-staging.js');
  if (!await startStagingPlay(document)) {
    initializeReadOnlyPreview();
    document.querySelector('.preview-indicator').textContent = 'STAGING UNAVAILABLE · READ-ONLY';
    document.querySelector('.release-note p').textContent = 'Private staging is not commissioned or authenticated. Explore the read-only sample moments; no gameplay action or save is available.';
    announce(document, 'Private staging is unavailable. Read-only sample moments are shown.');
  }
} else {
  initializeReadOnlyPreview();
}

function initializeReadOnlyPreview() {
const doc = document;
let stageIndex = 0;
let selectedRegion = DEMO_STAGES[0].sample.location;
let selectedCard = null;

function selectStage(index) {
  if (!Number.isInteger(index) || index < 0 || index >= DEMO_STAGES.length) return;
  stageIndex = index;
  selectedRegion = DEMO_STAGES[index].sample.location;
  selectedCard = null;
  renderStage(doc, DEMO_STAGES[index], index, selectCard);
  renderSelection(doc, DEMO_STAGES[index], selectedRegion, selectedCard);
  announce(doc, `${DEMO_STAGES[index].label}: ${DEMO_STAGES[index].title}. Sample location: ${REGIONS[selectedRegion].name}. No gameplay action was taken.`);
}

function selectRegion(regionId) {
  if (!Object.hasOwn(REGIONS, regionId)) return;
  selectedRegion = regionId;
  selectedCard = null;
  renderSelection(doc, DEMO_STAGES[stageIndex], selectedRegion, selectedCard);
  announce(doc, `Inspecting ${REGIONS[regionId].name}. Preview only; location is unchanged.`);
}

function selectCard(instanceId) {
  if (!DEMO_STAGES[stageIndex].sample.hand.includes(instanceId)) return;
  selectedCard = instanceId;
  renderSelection(doc, DEMO_STAGES[stageIndex], selectedRegion, selectedCard);
  const cardHeading = doc.getElementById('detailHeading').textContent;
  announce(doc, `Inspecting ${cardHeading}. Preview only; card was not played.`);
}

buildPreviewControls(doc, selectStage, selectRegion);
for (const place of doc.querySelectorAll('.map-place')) {
  place.addEventListener('click', () => selectRegion(place.dataset.region));
  place.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectRegion(place.dataset.region);
    }
  });
}
doc.getElementById('previousStage').addEventListener('click', () => selectStage(stageIndex - 1));
doc.getElementById('nextStage').addEventListener('click', () => selectStage(stageIndex + 1));
selectStage(0);
}
