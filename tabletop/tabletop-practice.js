/** A separate public practice route. Never connects to production game data. */
import { createPracticeController } from '../src/tabletop/practice-controller.js';
import { startTabletopPlay } from './tabletop-play.js';

export async function startPracticeAdventure(doc) {
  await startTabletopPlay(doc, createPracticeController(), { mode: 'practice' });
}
