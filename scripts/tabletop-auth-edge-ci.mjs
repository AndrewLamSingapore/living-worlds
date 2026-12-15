import {verifyAshenAuthenticatedService} from './ashen-authenticated-verification.mjs';
/** P4E: self-contained local Supabase stack, no hosted project or credential target. */
import { execFileSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageFreshDatabase } from './stage-fresh-database.mjs';
import { verifyP4EAuthEdge, verifyP4ELocalTarget } from './tabletop-auth-edge-verification.mjs';
import { verifyP4GBrowserAuthEdge } from './tabletop-browser-auth-verification.mjs';

if (process.argv.length !== 2) throw new Error('P4E takes no arguments, targets or credentials');
const root = fileURLToPath(new URL('../', import.meta.url));
const scratch = mkdtempSync(path.join(os.tmpdir(), 'living-worlds-auth-edge-'));
const stage = path.join(scratch, 'fresh');
const cli = 'supabase'; // pinned in GitHub CI, no remote project identifier or db URL
const cleanEnv = { ...process.env, SUPABASE_ACCESS_TOKEN: '', SUPABASE_DB_PASSWORD: '',
  NO_COLOR: '1', CI: 'true' };
const redact = raw => String(raw).replace(/eyJ[A-Za-z0-9._-]+/g, '[local-jwt-redacted]')
  .replace(/postgres(?:ql)?:\/\/[^\s"']+/g, '[local-db-url-redacted]')
  .replace(/sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g, '[local-api-key-redacted]');
const run = (args, timeout = 120000) => execFileSync(cli, args, {
  encoding: 'utf8', env: cleanEnv, timeout, maxBuffer: 32 * 1024 * 1024,
  stdio: ['ignore', 'pipe', 'pipe'],
});
const formatStatus = source => {
  const env = {};
  for (const line of source.split(/\r?\n/)) {
    const match = /^([A-Z_]+)=(?:"([^"]*)"|'([^']*)'|([^\s]+))$/.exec(line.trim());
    if (match) env[match[1]] = match[2] ?? match[3] ?? match[4];
  }
  return { url: env.API_URL, publicKey: env.ANON_KEY, secretKey: env.SERVICE_ROLE_KEY, dbUrl: env.DB_URL };
};
let functionRunner = null;
let started = false;
let servingOutput = '';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

try {
  stageFreshDatabase({ output: stage, repository: root });
  cpSync(path.join(root, 'supabase', 'functions'), path.join(stage, 'supabase', 'functions'),
    { recursive: true, errorOnExist: true });
  const config = path.join(stage, 'supabase', 'config.toml');
  const initial = readFileSync(config, 'utf8');
  assert.ok(initial.includes('project_id = "game-independent-fresh"'));
  // Anonymous authentication needs no SMTP service. Avoid the default mail port
  // and give each invocation its own Docker project identity for scoped cleanup.
  // A unique project name does not isolate host ports. Reserve a distinct
  // database port for this disposable test stack; never stop another stack.
  assert.ok(initial.includes('[db]\nmajor_version = 17'));
  const isolated = initial.replace('project_id = "game-independent-fresh"',
    `project_id = "game-auth-edge-${randomUUID().slice(0, 8)}"`)
    .replace('[db]\nmajor_version = 17', '[db]\nport = 55432\nmajor_version = 17');
  writeFileSync(config, isolated + '\n[local_smtp]\nenabled = false\n\n[auth]\nenable_anonymous_sign_ins = true\n'
    + '\n[functions.tabletop-action]\nverify_jwt = true\n[functions.narrative-action]\nverify_jwt = true\n');

  // Pin CLI and inspect support before operating on a task-owned directory.
  assert.match(run(['--version']), /^2\.121\.0/m);
  assert.match(run(['start', '--help']), /--workdir/);
  assert.match(run(['functions', 'serve', '--help']), /--workdir/);
  started = true; // even a partial start requires the same narrowly-scoped stop
  run(['start', '--workdir', stage], 15 * 60000);
  const { url, publicKey, secretKey, dbUrl } = formatStatus(run(['status', '-o', 'env', '--workdir', stage]));
  verifyP4ELocalTarget(url, publicKey, secretKey);

  // Edge imports are the repository's genuine Deno entrypoint and shared rules.
  // No deploy, linked project, management API, or production key is involved.
  const mainTurnEnv=path.join(scratch,'main-turn.env');writeFileSync(mainTurnEnv,'MAIN_TURN_ATOMIC=false\n',{mode:0o600});
  functionRunner = spawn(cli, ['functions', 'serve', '--workdir', stage,'--env-file',mainTurnEnv], {
    env: cleanEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: false,
  });
  for (const stream of [functionRunner.stdout, functionRunner.stderr]) {
    stream.on('data', bytes => { servingOutput = (servingOutput + bytes.toString()).slice(-4000); });
  }
  functionRunner.on('error', error => { servingOutput += `\n${error.message}`; });
  let healthy = false;
  for (let attempt = 0; attempt < 75; attempt++) {
    if (functionRunner.exitCode !== null) throw new Error('Local Edge process exited: ' + redact(servingOutput));
    try {
      const response = await fetch(`${url}/functions/v1/tabletop-action`, {
        method: 'POST', signal: AbortSignal.timeout(2500),
        headers: { apikey: publicKey, Authorization: `Bearer ${publicKey}`,
          'Content-Type': 'application/json' }, body: '{}',
      });
      if (response.status === 401 || response.status === 400) { healthy = true; break; }
    } catch { /* wait while this disposable local process comes online */ }
    await delay(800);
  }
  if (!healthy) throw new Error('Local Edge readiness timed out: ' + redact(servingOutput));
  // Only the DB_URL emitted by this newly started, task-owned CLI workspace.
  const db=new URL(dbUrl);
  assert.ok(['postgres:','postgresql:'].includes(db.protocol)&&db.hostname==='127.0.0.1'&&db.port&&db.pathname==='/postgres'&&db.username==='postgres'&&!db.search&&!db.hash,'local disposable DB target required');
  const pgEnv=Object.fromEntries(Object.entries(cleanEnv).filter(([k])=>!k.startsWith('PG')));
  const sql=statement=>execFileSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1',dbUrl],{input:statement,encoding:'utf8',env:pgEnv,timeout:15000,stdio:['pipe','pipe','pipe']}).trim();
  await verifyP4EAuthEdge({ url, publicKey, secretKey, sql });
  console.log('PASS P4E complete real local GoTrue/PostgREST/Edge integration');
  await verifyAshenAuthenticatedService({url,publicKey,secretKey,sql});
  await verifyP4GBrowserAuthEdge({ url, publicKey, secretKey, sql });
  console.log('PASS P4G complete joined Chromium/GoTrue/PostgREST/Edge/PostgreSQL gate');
} catch (error) {
  console.error('FAIL P4E/P4G joined local stack: ' + redact(error.stderr || error.message || error).slice(-2500));
  process.exitCode = 1;
} finally {
  if (functionRunner && functionRunner.exitCode === null) {
    functionRunner.kill('SIGTERM');
    await delay(500);
    if (functionRunner.exitCode === null) functionRunner.kill('SIGKILL');
  }
  if (started) {
    try { run(['stop', '--no-backup', '--workdir', stage], 180000); }
    catch (error) { console.error('P4E isolated stack cleanup warning: ' + redact(error.message)); process.exitCode = 1; }
  }
  rmSync(scratch, { recursive: true, force: true });
}
