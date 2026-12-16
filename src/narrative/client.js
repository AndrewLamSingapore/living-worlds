/** Authenticated transport and retry journal. All game state comes from Edge. */
const fail = code => { throw Object.assign(new Error(code),{code}); };
export function createNarrativeClient({ db, url, key, storage, requestedCampaign, idFactory = () => crypto.randomUUID(), fetchImpl = fetch }) {
  let actorId, campaignId, reply = null, busy = false;
  const prefix = () => `living-worlds-narrative-v1:${actorId}:${campaignId}`;
  const pending = () => { try { return JSON.parse(storage.getItem(prefix()+':pending') || 'null'); } catch { fail('invalid_pending_request'); } };
  const checked = r => { if (r.error) fail('narrative_backend_unavailable'); return r.data; };
  async function identify(create = false) {
    let auth = await db.auth.getUser();
    if ((auth.error || !auth.data.user) && create && !checked(await db.auth.getSession()).session) { checked(await db.auth.signInAnonymously()); auth = await db.auth.getUser(); }
    if (auth.error || !auth.data.user) fail('not_authenticated');
    if (actorId && actorId !== auth.data.user.id) fail('account_changed_reload_required');
    actorId = auth.data.user.id;
  }
  async function request(body) {
    await identify();
    const session = checked(await db.auth.getSession()).session;
    if (!session?.access_token || session.user.id !== actorId) fail('not_authenticated');
    let response;
    try { response = await fetchImpl(`${url}/functions/v1/narrative-action`,{method:'POST',cache:'no-store',credentials:'omit',
      headers:{apikey:key,Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},body:JSON.stringify(body)}); }
    catch { fail('network_uncertain'); }
    const result = await response.json().catch(()=>null);
    if (!response.ok) fail(result?.error || 'narrative_backend_unavailable');
    if (!result?.view || result.state?.ownerId !== actorId || result.state?.campaignId !== campaignId || result.revision !== result.state?.revision) fail('invalid_server_reply');
    return result;
  }
  const accept = value => { if (!reply || value.revision >= reply.revision) reply = value; return reply; };
  async function refresh() { return accept(await request({operation:'SNAPSHOT',campaign_id:campaignId})); }
  async function connect() {
    await identify(true);
    const campaigns = checked(await db.from('campaigns').select('id,world_state').eq('owner_id',actorId).order('created_at',{ascending:false}));
    campaignId = campaigns.find(c=>c.world_state?.narrative_mode==='ashen-gate-memory-v1' && (!requestedCampaign || c.id === requestedCampaign))?.id;
    if (requestedCampaign && !campaignId) fail('narrative_forbidden');
    if (campaignId) {
      const sessions = checked(await db.from('narrative_sessions').select('id').eq('campaign_id',campaignId));
      if (sessions.length) await refresh();
    }
  }
  async function start() {
    if (busy) fail('request_in_progress');
    busy = true;
    try {
      await identify();
      if (!campaignId) campaignId = checked(await db.from('campaigns').insert({owner_id:actorId,title:'The Gatehouse',
        world_state:{narrative_mode:'ashen-gate-memory-v1'}}).select('id').single()).id;
      let id = storage.getItem(prefix()+':start');
      if (!id) { id = idFactory(); storage.setItem(prefix()+':start',id); }
      const result = accept(await request({operation:'START',campaign_id:campaignId,client_request_id:id}));
      storage.removeItem(prefix()+':start');return result;
    } finally { busy=false; }
  }
  async function retry() {
    if (busy) fail('request_in_progress');
    const body = pending(); if (!body) fail('no_pending_request');
    busy=true;
    try {
      const result = accept(await request(body));storage.removeItem(prefix()+':pending');return result;
    } catch(error) {
      if (['narrative_stale_revision','narrative_choice_unavailable','narrative_replay_conflict'].includes(error.code)) {
        storage.removeItem(prefix()+':pending');await refresh();
      }
      throw error;
    } finally { busy=false; }
  }
  async function act(choiceId) {
    if (busy) fail('request_in_progress');
    if (!reply) fail('session_not_started');
    if (pending()) fail('pending_request_needs_resolution');
    const body={operation:'ACTION',campaign_id:campaignId,client_request_id:idFactory(),expected_revision:reply.revision,choice_id:choiceId};
    storage.setItem(prefix()+':pending',JSON.stringify(body));return retry();
  }
  return {connect,start,refresh,act,retry,pending,get view(){return reply?.view;},get campaignId(){return campaignId;},get busy(){return busy;}};
}
