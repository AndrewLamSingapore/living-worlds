/** Separate opt-in device-local practice mode; not a hosted campaign. */
import { createSavedPracticeController } from '../src/tabletop/saved-practice-controller.js';
import { startTabletopPlay } from './tabletop-play.js';

export async function startSavedPracticeAdventure(doc) {
  const storage = {
    getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: key => window.localStorage.removeItem(key),
  };
  const controller = createSavedPracticeController(storage);
  await startTabletopPlay(doc, controller, { mode: 'practice', saveOnDevice: true });
  const clear = doc.createElement('button');
  clear.type = 'button'; clear.className = 'outline-button'; clear.textContent = 'Clear local save';
  const message = doc.createElement('p');
  message.setAttribute('role', 'status');
  clear.addEventListener('click', () => {
    if (!window.confirm('Delete this device-local practice save?')) return;
    try { controller.clear(); window.location.reload(); }
    catch (error) { message.textContent = error?.code === 'local_save_changed' ? 'Save changed in another tab. Reload before clearing.' : 'Device storage unavailable. Save was not cleared.'; }
  });
  doc.getElementById('stageTabs').append(clear);
  doc.querySelector('.release-note').append(message);
}
