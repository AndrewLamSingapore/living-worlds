import test from 'node:test';
import assert from 'node:assert/strict';
import { createSavedPracticeController, SAVE_KEY, replayLocalJournal } from '../src/tabletop/saved-practice-controller.js';
import { DEMO_STAGES } from '../src/tabletop/demo-data.js';
const storage = () => {
  const map = new Map();
  return { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) };
};
test('device-local journal replays the full winning route and preserves restart', async () => {
  const store = storage(), game = createSavedPracticeController(store);
  await game.start();
  for (const action of DEMO_STAGES.find(stage => stage.id === 'victory').actions) await game.act(action);
  assert.equal(game.state.status, 'won');
  const reopened = createSavedPracticeController(store);
  await reopened.start();
  assert.deepEqual(reopened.state, game.state);
  await reopened.act({ type: 'RESTART' });
  assert.equal(reopened.state.attempt, 2);
  assert.deepEqual(replayLocalJournal(store.getItem(SAVE_KEY)).state, reopened.state);
  reopened.clear();
  assert.equal(store.getItem(SAVE_KEY), null);
  assert.equal((await reopened.start()).revision, 0);
});
test('invalid action, failed write and stale tab cannot silently advance game', async () => {
  const store = storage(), game = createSavedPracticeController(store);
  await game.start();
  const initial = store.getItem(SAVE_KEY);
  await assert.rejects(game.act({ type: 'MOVE', destination: 'old-archive' }), /nonadjacent_move/);
  assert.equal(store.getItem(SAVE_KEY), initial);
  const other = createSavedPracticeController(store); await other.start();
  await other.act({ type: 'END_TURN' });
  await assert.rejects(game.act({ type: 'END_TURN' }), /local_save_changed/);
  assert.equal(game.state.revision, 0);
  await game.refresh(); assert.equal(game.state.revision, 1);
  const saved = store.getItem(SAVE_KEY);
  store.setItem = () => { throw Error('quota'); };
  await assert.rejects(game.act({ type: 'END_TURN' }), /local_save_unavailable/);
  assert.equal(game.state.revision, 1);
  assert.equal(store.getItem(SAVE_KEY), saved);
});
test('malformed or illegal journals fail closed; no arbitrary snapshot restore', async () => {
  const store = storage(), game = createSavedPracticeController(store);
  for (const raw of ['bad', '{"version":2,"actions":[]}', '{"version":1,"actions":[{"type":"MOVE","destination":"old-archive"}]}', JSON.stringify({version:1, actions:Array(257).fill({type:'END_TURN'})}), '{"version":1,"actions":[],"state":{}}']) {
    store.setItem(SAVE_KEY, raw);
    await assert.rejects(game.start(), /local_save_invalid/);
    assert.equal(store.getItem(SAVE_KEY), raw);
    assert.equal(game.state, null);
  }
});


test('saved practice consequence previews match committed rules and never change journal', async () => {
  const store = storage(), game = createSavedPracticeController(store);
  await game.start();
  for (const action of DEMO_STAGES.find(stage => stage.id === 'victory').actions) {
    const before = game.state, raw = store.getItem(SAVE_KEY);
    const preview = game.inspect(action);
    assert.equal(preview.allowed, true);
    assert.deepEqual(game.state, before);
    assert.equal(store.getItem(SAVE_KEY), raw);
    await game.act(action);
    const after = game.state;
    assert.equal(preview.actionPointsAfter, after.actionPoints);
    assert.equal(preview.dayAfter, after.day);
    assert.deepEqual(preview.consequence, {
      healthDelta: after.health - before.health,
      newlyAchievedObjectives: Object.keys(after.objectives).filter(key => after.objectives[key] && !before.objectives[key]),
      guardPending: after.events.guardPending,
      statusAfter: after.status,
      outcomeAfter: after.outcome
    });
    assert.deepEqual(replayLocalJournal(store.getItem(SAVE_KEY)).state, after);
  }
  assert.equal(game.state.status, 'won');
});

test('Chinese practice terminology covers the canonical regions, cards, objectives and save errors',async()=> {
 const {regionsZh,cardsZh,objectivesZh,errorZh,statusZh}=await import('../src/tabletop/practice-zh-copy.js');
 const {REGIONS,CARDS,OBJECTIVES}=await import('../src/tabletop/demo-data.js');
 assert.deepEqual(Object.keys(regionsZh).sort(),Object.keys(REGIONS).sort());
 assert.deepEqual(Object.keys(cardsZh).sort(),Object.keys(CARDS).sort());
 assert.deepEqual(Object.keys(objectivesZh).sort(),OBJECTIVES.map(x=>x.id).sort());
 const game=createSavedPracticeController(storage());await game.start();
 assert.equal(statusZh(game.state),'任务进行中');
 for(const action of DEMO_STAGES.find(x=>x.id==='victory').actions)await game.act(action);
 assert.match(statusZh(game.state),/胜利/);
 assert.match(errorZh('local_save_changed'),/重新读取/);
 assert.match(errorZh('nonadjacent_move'),/相邻/);
});

test('stale tab cannot clear a newer local journal', async () => {
  const store = storage(), first = createSavedPracticeController(store), second = createSavedPracticeController(store);
  await first.start(); await second.start();
  await second.act({ type: 'END_TURN' });
  const newer = store.getItem(SAVE_KEY);
  assert.throws(() => first.clear(), /local_save_changed/);
  assert.equal(store.getItem(SAVE_KEY), newer);
  assert.equal(first.state.revision, 0);
  await first.refresh(); first.clear();
  assert.equal(store.getItem(SAVE_KEY), null);
});

test('explicit clear can recover a malformed journal after failed start', async () => {
  const store = storage(), game = createSavedPracticeController(store);
  store.setItem(SAVE_KEY, 'bad');
  await assert.rejects(game.start(), /local_save_invalid/);
  game.clear();
  assert.equal(store.getItem(SAVE_KEY), null);
});
