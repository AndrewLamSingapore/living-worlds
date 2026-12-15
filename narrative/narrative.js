/** The public route never initializes Auth or a saved narrative session. */
const allowed=location.hostname==='living-worlds-git-private-tabletop-staging-andrew-lam-singapore.vercel.app'||/^living-worlds-[a-z0-9]+-andrew-lam-singapore\.vercel\.app$/.test(location.hostname);
if(allowed&&new URLSearchParams(location.search).get('play')==='staging'){
  try{
    const response=await fetch('/api/tabletop-staging-config',{cache:'no-store',credentials:'same-origin'});
    if(!response.ok)throw Error('disabled');
    const config=await response.json();
    if(!config.staging||config.supabaseUrl!=='https://wikcykvzeosaijizkakz.supabase.co')throw Error('wrong_target');
    const [{createClient},{startNarrativePlay}]=await Promise.all([import('https://esm.sh/@supabase/supabase-js@2.95.0'),import('./play.js')]);
    document.getElementById('controls').hidden=false;
    await startNarrativePlay(document,{db:createClient(config.supabaseUrl,config.supabaseKey),url:config.supabaseUrl,key:config.supabaseKey,storage:localStorage});
  }catch{document.getElementById('status').textContent='Private saved play is unavailable here.';}
}else document.getElementById('status').textContent='This adventure is available in the private playtest.';
