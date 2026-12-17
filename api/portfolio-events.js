import { createHash, timingSafeEqual } from 'node:crypto';
import { deliverPortfolioOutbox, enqueueViaRelay, readRelayReceipt } from '../server/services/portfolioEventClient.js';

// Operators can publish or observe settlement of one pre-approved synthetic run without a database service key.
// The environment binds the event, expiry and token hash. No event body is accepted.
async function dispatchApproved(req, res) {
  let approval;
  try {
    approval = JSON.parse(process.env.GATEHOUSE_RELAY_APPROVAL || 'null');
  } catch {
    return res.status(503).json({ error: 'invalid_approval' });
  }
  const event = approval?.event;
  const expires = Date.parse(approval?.expires_at);
  if (!Number.isFinite(expires) || Date.now() >= expires ||
      !/^[a-f0-9]{64}$/.test(approval?.token_sha256 || '') ||
      !event?.event_id || event.source !== 'game-platform' ||
      event.event_type !== 'game.journey.completed' || event.payload?.synthetic_guest !== true ||
      event.event_id !== event.correlation_id || event.event_id !== event.payload.run_id) {
    return res.status(503).json({ error: 'journey_publication_unavailable' });
  }
  const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers?.authorization || '')?.[1];
  if (!token || !timingSafeEqual(createHash('sha256').update(token).digest(), Buffer.from(approval.token_sha256, 'hex'))) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const action = req.query?.action;
  if (action !== undefined && action !== 'receipt') return res.status(422).json({ error: 'invalid_action' });
  // The approved event, never a request-supplied ID, selects the receipt.
  if (action === 'receipt' && (Object.keys(req.query).length !== 1 || (req.body != null && req.body !== '' && !(typeof req.body === 'object' && !Array.isArray(req.body) && Object.keys(req.body).length === 0)))) {
    return res.status(422).json({ error: 'invalid_receipt_selector' });
  }
  try {
    if (action === 'receipt') {
      const result = await readRelayReceipt(event, { signal: AbortSignal.timeout(15000) });
      if (result.available) return res.status(200).json(result);
      return res.status(result.reason === 'receipt_not_found' ? 404 : 502).json(result);
    }
    const result = await enqueueViaRelay(event, { signal: AbortSignal.timeout(15000) });
    if (result.queued) return res.status(200).json({ queued: true, event_id: result.event_id });
    return res.status(502).json({ error: 'portal_queue_unconfirmed', event_id: event.event_id });
  } catch (error) {
    // Return only the upstream status or a transport category to the authorized operator.
    const status = /^Portfolio relay request failed: (\d{3})$/.exec(error.message)?.[1];
    const timeout = ['TimeoutError', 'AbortError'].includes(error.name);
    const reason = status ? 'portal_http_' + status : timeout ? 'portal_timeout' : 'portal_transport_failed';
    return res.status(502).json({ error: reason, event_id: event.event_id });
  }
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'POST') return dispatchApproved(req, res);
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  const expected = process.env.CRON_SECRET || process.env.PORTFOLIO_OUTBOX_TOKEN;
  if (!expected) return res.status(503).json({ error: 'outbox_authorization_not_configured' });
  if (req.headers?.authorization !== `Bearer ${expected}`) return res.status(401).json({ error: 'unauthorized' });
  const result = await deliverPortfolioOutbox({ limit: 50 });
  return res.status(result.reason ? 503 : 200).json({ ok: !result.reason, ...result });
}
