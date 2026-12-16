import { PRODUCTION_SUPABASE_URL } from '../lib/game-backend-public.js';

const params = new URLSearchParams(location.search);
const publicPlay = params.get('play') === 'saved';
const previewHost = /^living-worlds-(?:git-private-tabletop-staging|[a-z0-9]+)-andrew-lam-singapore\.vercel\.app$/.test(location.hostname);
const staging = previewHost && params.get('play') === 'staging';
const status = document.getElementById('status');

if (publicPlay || staging) {
  try {
    const response = await fetch(staging ? '/api/tabletop-staging-config' : '/api/runtime-config', {cache:'no-store'});
    if (!response.ok) throw Error('missing_config');
    const config = await response.json();
    const target = staging ? 'https://wikcykvzeosaijizkakz.supabase.co' : PRODUCTION_SUPABASE_URL;
    if (config.supabaseUrl !== target || (staging && !config.staging)) throw Error('wrong_target');
    if (staging) document.querySelector('header span').textContent = 'Private playtest · saves for seven days';
    const [{createClient}, {startNarrativePlay}] = await Promise.all([import('https://esm.sh/@supabase/supabase-js@2'), import('./play.js')]);
    document.getElementById('controls').hidden = false;
    await startNarrativePlay(document, {
      db:createClient(target, config.supabaseKey), url:target, key:config.supabaseKey, storage:localStorage,
      requestedCampaign:params.get('campaign'), autoStart:publicPlay && params.get('start') === '1'
    });
  } catch {
    status.textContent = 'Saved play could not open. Return to Living Worlds and try again.';
  }
} else {
  status.textContent = 'Open your saved adventure from the Living Worlds homepage.';
}
