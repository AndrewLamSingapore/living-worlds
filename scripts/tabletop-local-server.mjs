/**
 * Living Worlds P4 LOCAL PLAYTEST ONLY. Binds to 127.0.0.1 and uses an in-memory
 * fixture campaign. No Supabase project, user credentials, migrations or cloud
 * services are accessed. Do not deploy or expose this development server.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTabletopHttpHandler } from '../supabase/functions/_shared/tabletop-service.js';
import { createLocalTabletopRpc, LOCAL_ACTOR_ID, LOCAL_CAMPAIGN_ID } from '../src/tabletop/local-rpc.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';
const config = JSON.parse(await readFile(path.join(ROOT, 'vercel.json'), 'utf8'));
const securityHeaders = Object.fromEntries(config.headers.find(rule => rule.source === '/(.*)').headers.map(({key,value}) => [key,value]));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };

function staticPath(pathname) {
  if (pathname === '/_dev/ashen-practice') return 'scripts/fixtures/ashen-practice.html';
  if (pathname === '/_dev/ashen-practice.js') return 'scripts/fixtures/ashen-practice.js';
  if (['ashen-intelligence-practice','world-simulation','character-perception','character-knowledge','character-decisions','faction-evolution'].some(name=>pathname==='/src/'+name+'.js')) return pathname.slice(1);
  if (pathname === '/' || pathname === '/tabletop' || pathname === '/tabletop/' ||
      pathname === '/tabletop/practice' || pathname === '/tabletop/practice/') return 'tabletop/index.html';
  if (pathname === '/tabletop/practice-zh.html') return 'tabletop/practice-zh.html';
  if (/^\/tabletop\/[a-z-]+\.(?:js|css)$/.test(pathname) ||
      /^\/src\/tabletop\/[a-z-]+\.js$/.test(pathname) ||
      ['/src/character-adaptation.js','/src/character-memory.js','/src/game-systems.js'].includes(pathname) ||
      ['/supabase/functions/_shared/tabletop-rules.js', '/supabase/functions/_shared/tabletop-content.js'].includes(pathname) ||
      /^\/assets\/fonts\/[a-z0-9-]+\.woff2$/.test(pathname) ||
      pathname === '/favicon.svg') return pathname.slice(1);
  return null;
}

export async function startLocalTabletopServer({ port = 8766 } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new TypeError('Invalid port');
  const memory = createLocalTabletopRpc();
  let actualPort;
  const handler = createTabletopHttpHandler({
    authenticate: async token => token === 'local-playtest-only' ? LOCAL_ACTOR_ID : null,
    rpc: memory.rpc,
    allowedOrigin: origin => origin === `http://${HOST}:${actualPort}` ? origin : null,
  });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${HOST}:${actualPort}`);
    const reply = (code, content, contentType = 'text/plain; charset=utf-8') => {
      res.writeHead(code, { 'Content-Type': contentType, 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff' }); res.end(content);
    };
    if (url.pathname === '/_dev/config' && req.method === 'GET') {
      return reply(200, JSON.stringify({ campaign_id: LOCAL_CAMPAIGN_ID, local_playtest: true }), 'application/json');
    }
    if (url.pathname === '/_dev/tabletop') {
      let body = '';
      for await (const chunk of req) {
        body += chunk.toString();
        if (body.length > 8192) return reply(413, JSON.stringify({ error: 'payload_too_large' }), 'application/json');
      }
      const request = new Request(`http://${HOST}:${actualPort}/_dev/tabletop`, {
        method: req.method, headers: req.headers,
        ...(req.method !== 'GET' && req.method !== 'HEAD' ? { body } : {}),
      });
      const response = await handler(request);
      res.writeHead(response.status, Object.fromEntries(response.headers));
      return res.end(Buffer.from(await response.arrayBuffer()));
    }
    const file = staticPath(url.pathname);
    if (!file || !['GET', 'HEAD'].includes(req.method)) return reply(404, 'Not found');
    try {
      const bytes = await readFile(path.join(ROOT, file));
      res.writeHead(200, { ...securityHeaders, 'Content-Type': MIME[path.extname(file)], 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff' });
      return res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch { return reply(404, 'Not found'); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, resolve);
  });
  actualPort = server.address().port;
  return { url: `http://${HOST}:${actualPort}/tabletop/?play=local`,
    port: actualPort, statistics: memory.statistics,
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const running = await startLocalTabletopServer({ port: Number(process.env.LIVING_WORLDS_TABLETOP_LOCAL_PORT || 8766) });
  process.stdout.write(`Living Worlds local-only tabletop playtest: ${running.url}\n`);
  process.stdout.write('Fixture session data lives only in this server process. Stop with Ctrl+C.\n');
}
