import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPracticeController } from '../src/tabletop/practice-controller.js';
import { DEMO_STAGES } from '../src/tabletop/demo-data.js';
import { startLocalTabletopServer } from '../scripts/tabletop-local-server.mjs';
import { practiceNextStep, practiceResult } from '../tabletop/tabletop-play.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('practice directions follow the original game state from the first move to victory and restart', async () => {
  const game = createPracticeController();
  assert.match(practiceNextStep(game.state), /Start practice/);
  await game.start();
  assert.match(practiceNextStep(game.state), /Select Lantern Market/);
  const route = DEMO_STAGES.find(stage => stage.id === 'victory').actions;
  await game.act(route[0]);
  assert.match(practiceResult(game.state), /moved to Lantern Market\. 2 action points remain/);
  assert.match(practiceNextStep(game.state), /Reach the Watchtower/);
  await game.act(route[1]);
  assert.match(practiceNextStep(game.state), /Old Archive using Quiet Geometry/);
  await game.act(route[2]);
  assert.match(practiceNextStep(game.state), /End turn to begin the next day/);
  for (const action of route.slice(3)) await game.act(action);
  assert.match(practiceNextStep(game.state), /seal is restored.*Restart/);
  assert.match(practiceResult(game.state), /restored the Gatehouse seal/);
  await game.act({ type: 'RESTART' });
  assert.match(practiceNextStep(game.state), /Select Lantern Market/);
});

test('practice directions explain a blocked crossing and the final night without inventing a legal move', async () => {
  const game = createPracticeController();
  await game.start();
  await game.act({ type: 'MOVE', destination: 'ashfield-crossing' });
  assert.match(practiceNextStep(game.state), /sentinel blocks passage/);
  await game.act({ type: 'END_TURN' });
  await game.act({ type: 'END_TURN' });
  await assert.rejects(game.act({ type: 'PLAY_CARD', card_id: 'mend:1' }), /seal_prerequisite/);
  const snapshot = game.state;
  for (const action of [{ type: 'PLAY_CARD', card_id: 'parley:1' },
    { type: 'MOVE', destination: 'gatehouse' }, { type: 'MOVE', destination: 'lantern-market' }]) await game.act(action);
  assert.equal(game.state.day, snapshot.day);
  assert.equal(game.state.actionPoints, 0);
  assert.match(practiceNextStep(game.state), /End turn to finish this attempt/);
  await game.act({ type: 'END_TURN' });
  assert.match(practiceNextStep(game.state), /third night has fallen.*Restart/);
  assert.match(practiceResult(game.state), /before you restored the seal/);
});

test('browser practice plays the canonical full original winning route with no database', async () => {
  const game = createPracticeController();
  assert.equal(game.state, null);
  const start = await game.start();
  assert.equal(start.state.location, 'gatehouse');
  assert.equal(start.revision, 0);
  await assert.rejects(game.act({ type: 'MOVE', destination: 'old-archive' }), /nonadjacent_move/);
  assert.equal(game.state.revision, 0, 'illegal actions do not advance a practice turn');
  for (const action of DEMO_STAGES.find(stage => stage.id === 'victory').actions) await game.act(action);
  assert.equal(game.state.status, 'won');
  assert.equal(game.state.outcome, 'seal_restored');
  assert.equal(game.state.objectives.sealRestored, true);
  const count = game.state.revision;
  await assert.rejects(game.act({ type: 'END_TURN' }), /session_finished/);
  assert.equal(game.state.revision, count);
  await game.act({ type: 'RESTART' });
  assert.equal(game.state.status, 'active');
  assert.equal(game.state.attempt, 2);
  assert.equal(game.state.revision, count + 1);
});

test('practice defeat, restart and page reload boundaries stay deliberately ephemeral', async () => {
  const game = createPracticeController();
  await game.start();
  for (let day = 0; day < 3; day++) await game.act({ type: 'END_TURN' });
  assert.equal(game.state.status, 'lost');
  assert.equal(game.state.day, 3);
  await game.act({ type: 'RESTART' });
  assert.equal(game.state.status, 'active');
  const newPage = createPracticeController();
  assert.equal(newPage.state, null, 'new page has no saved state');
  assert.equal(newPage.sessionId, null);
  await newPage.start();
  assert.equal(newPage.state.revision, 0);
  assert.equal(newPage.state.day, 1);
});

test('practice is a separate public URL; authenticated and read-only gates remain unchanged', () => {
  const controller = read('src/tabletop/practice-controller.js');
  const entry = read('tabletop/tabletop.js');
  const script = read('tabletop/tabletop-practice.js');
  const route = JSON.parse(read('vercel.json')).rewrites;
  assert.ok(route.some(item => item.source === '/tabletop/practice' && item.destination === '/tabletop'));
  assert.match(entry, /const practicePlay = \/\^\\\/tabletop\\\/practice/);
  assert.match(entry, /else if \(stagingPlay\)/);
  assert.match(script, /createPracticeController/);
  assert.doesNotMatch(controller + script, /fetch\(|localStorage|sessionStorage|createClient|Authorization|service_role/i);
  assert.match(read('index.html'), /href="\/tabletop\/practice"/);
  assert.doesNotMatch(read('index.html'), /href="\/tabletop\/"/);
  assert.match(read('tabletop/index.html'), /No actions are submitted, no progress is saved/);
});

test('local static server can serve only the public practice modules without exposing private project files', async () => {
  const server = await startLocalTabletopServer({ port: 0 });
  try {
    const origin = new URL(server.url).origin;
    for (const path of ['/tabletop/practice', '/tabletop/tabletop-practice.js',
      '/src/tabletop/practice-controller.js', '/supabase/functions/_shared/tabletop-rules.js',
      '/supabase/functions/_shared/tabletop-content.js']) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 200, path);
    }
    for (const path of ['/supabase/functions/tabletop-action/index.ts', '/.env', '/supabase/migrations/20261129111053_tabletop_sessions_v1.sql']) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 404, path);
    }
  } finally { await server.close(); }
});


test('practice guidance previews legal and illegal actions without advancing or exposing mutable state', async () => {
  const game = createPracticeController();
  assert.deepEqual(game.inspect({ type: 'END_TURN' }), { allowed: false, code: 'practice_not_started' });
  const started = await game.start();
  const snapshot = game.state;
  const next = DEMO_STAGES.find(stage => stage.id === 'victory').actions[0];
  const preview = game.inspect(next);
  assert.equal(preview.allowed, true);
  assert.deepEqual(game.state, snapshot);
  assert.equal(game.inspect({ type: 'MOVE', destination: 'old-archive' }).allowed, false);
  started.state.health = 0;
  started.state.history[0].detail = 'changed outside controller';
  const exposed = game.state;
  exposed.hand.length = 0;
  assert.deepEqual(game.state, snapshot);
  await game.act(next);
  assert.equal(game.state.actionPoints, preview.actionPointsAfter);
  assert.equal(game.state.day, preview.dayAfter);
});
test('practice guidance is scoped to the disposable controller and announced accessibly', () => {
  const script = read('tabletop/tabletop-play.js');
  assert.match(script, /const practiceHint = practice \? doc.createElement/);
  assert.match(script, /practiceHint.setAttribute\('aria-live', 'polite'\)/);
  assert.match(script, /controller.inspect\(action\)/);
  assert.match(script, /playButton.disabled = true/);
});
