/**
 * Browser staging orchestration, not a game authority.
 * Staging has real Supabase Auth/RLS and P3 Edge RPCs; this module never
 * receives service-role keys or computes state transitions in the browser.
 * No request is sent to a production project by this module's own config.
 */
import { PRODUCTION_SUPABASE_URL } from '../../lib/game-backend-public.js';
import { requestTabletop } from './api-client.js';
import { createLocalTabletopController } from './local-controller.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCENARIO = 'ashen-gate-broken-seal';
const isUuid = value => typeof value === 'string' && UUID.test(value);
const fail = code => { throw Object.assign(new Error(code), { code }); };
const check = ({ data, error }) => {
  if (error) fail(error.code || 'staging_backend_unavailable');
  return data;
};

/** Inject db/fetch/storage for deterministic tests and future hosted staging. */
export function createStagingTabletopService({ db, config, storage, idFactory, fetchImpl = fetch }) {
  if (!config?.staging || typeof config.supabaseUrl !== 'string' ||
      config.supabaseUrl === PRODUCTION_SUPABASE_URL || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.supabaseUrl) ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.supabaseKey || '') ||
      !db?.auth?.getUser || !db?.auth?.getSession || !db?.from ||
      typeof idFactory !== 'function' || !storage) fail('invalid_staging_configuration');

  let actorId = null;
  let campaignId = null;
  let controller = null;
  let connected = false;

  const sessionKey = campaign => `living-worlds-tabletop-staging-v1:${actorId}:${campaign}:session`;
  const safeUser = user => isUuid(user?.id) ? user : null;

  async function verifyActor({ permitGuestSignIn = false } = {}) {
    let result = await db.auth.getUser();
    let user = !result.error && safeUser(result.data?.user);
    if (!user && permitGuestSignIn) {
      if (typeof db.auth.signInAnonymously !== 'function') fail('guest_login_unavailable');
      check(await db.auth.signInAnonymously());
      result = await db.auth.getUser();
      user = !result.error && safeUser(result.data?.user);
    }
    if (!user) fail('not_authenticated');
    if (actorId && actorId !== user.id) fail('account_changed_reload_required');
    actorId = user.id;
    return user;
  }

  async function accessToken() {
    await verifyActor(); // do not reuse an old actor after a cross-tab sign-out
    const session = check(await db.auth.getSession())?.session;
    if (!session?.access_token || session.user?.id !== actorId) fail('not_authenticated');
    return session.access_token;
  }

  const transport = async body => requestTabletop({
    url: config.supabaseUrl, key: config.supabaseKey, region: config.functionRegion || '',
    token: await accessToken(), body, fetchImpl,
  });

  async function ownedCampaign() {
    const rows = check(await db.from('campaigns').select('id,owner_id,title,world_state')
      .eq('owner_id', actorId).order('created_at', { ascending: false }));
    if (!Array.isArray(rows)) fail('invalid_campaign_reply');
    return rows.find(row => row?.owner_id === actorId && isUuid(row.id) &&
      row.world_state?.tabletop_mode === SCENARIO) || null;
  }

  async function existingSession(campaign) {
    const rows = check(await db.from('tabletop_sessions').select('id,status,owner_id,campaign_id,updated_at')
      .eq('campaign_id', campaign).eq('owner_id', actorId)
      .order('updated_at', { ascending: false }));
    if (!Array.isArray(rows)) fail('invalid_session_listing');
    const valid = rows.filter(row => row.owner_id === actorId && row.campaign_id === campaign &&
      isUuid(row.id) && ['active', 'won', 'lost'].includes(row.status));
    return valid.find(row => row.status === 'active') || valid[0] || null;
  }

  async function attach(campaign) {
    if (!isUuid(campaign)) fail('invalid_campaign');
    campaignId = campaign;
    const found = await existingSession(campaign);
    if (found) storage.setItem(sessionKey(campaign), found.id);
    controller = createLocalTabletopController({ transport, storage, idFactory,
      campaignId: campaign, storagePrefix: `living-worlds-tabletop-staging-v1:${actorId}` });
    if (controller.sessionId) {
      try { await controller.refresh(); }
      catch (error) {
        if (error?.code !== 'tabletop_not_found') throw error;
        // Stale pointer or revoked membership; never silently create a new game.
      }
    }
  }

  async function connect() {
    if (connected) return;
    await verifyActor({ permitGuestSignIn: true });
    const campaign = await ownedCampaign();
    if (campaign) await attach(campaign.id);
    connected = true;
  }

  async function createCampaign() {
    if (!connected) fail('not_initialized');
    await verifyActor();
    if (campaignId) return campaignId;
    const existing = await ownedCampaign();
    if (existing) { await attach(existing.id); return existing.id; }
    // Deliberately create a fresh tabletop-tagged campaign; never edit existing
    // narrative world_state or enrol a different user's campaign.
    const created = check(await db.from('campaigns').insert({ owner_id: actorId,
      title: 'The Ashen Gate', world_state: { tabletop_mode: SCENARIO,
        genre: 'original fantasy', location: 'gatehouse', clock: 'Day 1 08:00', threat_level: 1 },
    }).select('id,owner_id,world_state').single());
    if (!isUuid(created?.id) || created.owner_id !== actorId ||
        created.world_state?.tabletop_mode !== SCENARIO) fail('invalid_campaign_reply');
    await attach(created.id);
    return created.id;
  }

  async function recoverExistingOrStart() {
    if (!connected) fail('not_initialized');
    if (!campaignId) await createCampaign();
    if (controller.sessionId) return controller.refresh();
    try { return await controller.start(); }
    catch (error) {
      if (!['tabletop_active_session_exists', 'tabletop_not_found'].includes(error?.code)) throw error;
      // An active game might have been started in another tab between list and START.
      await attach(campaignId);
      if (controller.sessionId) return controller.refresh();
      throw error;
    }
  }

  const requireController = () => {
    if (!controller) fail('session_not_started');
    return controller;
  };
  return {
    connect,
    start: recoverExistingOrStart,
    refresh: () => requireController().refresh(),
    resolvePending: () => requireController().resolvePending(),
    act: action => requireController().act(action),
    pending: () => controller?.pending() || null,
    get state() { return controller?.state || null; },
    get characters() { return controller?.characters || []; },
    get sessionId() { return controller?.sessionId || null; },
    get actorId() { return actorId; },
    get campaignId() { return campaignId; },
  };
}
