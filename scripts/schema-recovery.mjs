import {verifyMainProgressionPostgres,verifyMainProgressionRestore} from './main-progression-postgres-verification.mjs';
import {verifyMainTurnPostgres,verifyMainTurnRestore} from './main-turn-postgres-verification.mjs';
import {verifyNarrativePostgres,verifyNarrativeRestore} from './narrative-postgres-verification.mjs';
import {verifyAshenJournal,verifyAshenJournalRestore} from './ashen-journal-postgres.mjs';
/** Disposable PostgreSQL/pgvector replay. Never accepts a database URL or credentials. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stageFreshDatabase } from './stage-fresh-database.mjs';
import { verifyTabletopPostgres, verifyTabletopPostgresRestore } from './tabletop-postgres-verification.mjs';
import { verifyCharacterMemoryPostgres, verifyCharacterMemoryRestore } from './character-memory-postgres.mjs';
import { fileURLToPath } from 'node:url';

const commissioning = process.argv.includes('--commissioning');
if (process.argv.slice(2).some(arg => arg !== '--commissioning')) throw new Error('Only --commissioning is accepted; no database target arguments.');
const cli = process.env.GAME_SUPABASE_CLI || 'supabase';
const password = randomUUID();
const scratch = commissioning ? mkdtempSync(path.join(os.tmpdir(), 'game-commissioning-')) : null;
let networkCreated = false;
let port;
const image = 'pgvector/pgvector@sha256:ac08538c6f8b9904c33c8224c5e5706dbe760aca29db1d096972b4052c22a75d';
const runId = randomUUID();
const container = `abex-game-recovery-${runId}`;
const network = `abex-game-recovery-${runId}`;
const directory = new URL('../supabase/migrations/', import.meta.url);
const repair = '20261021012412_restore_reproducible_game_schema.sql';
const files = readdirSync(directory).filter(name => /^\d+_[\w]+\.sql$/.test(name)).sort();
const historical = files.filter(name => name !== repair);
const owner = '10000000-0000-0000-0000-000000000001';
const outsider = '10000000-0000-0000-0000-000000000002';
const legacyCampaign = '20000000-0000-0000-0000-000000000001';
const campaign = '20000000-0000-0000-0000-000000000002';
const checks = [];
let created = false;
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', timeout: 45000, maxBuffer: 32 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, POSTGRES_PASSWORD: password } });
function runSupabase(args, options) {
  try {
    return execFileSync(cli, args, options);
  } catch (error) {
    // npm installs Supabase as a .cmd shim on Windows. Node cannot spawn that
    // shim without a shell, so invoke the same JavaScript entry directly.
    const npmScript = process.env.APPDATA
      ? path.join(process.env.APPDATA, 'npm', 'node_modules', 'supabase', 'dist', 'supabase.js')
      : '';
    if (process.platform !== 'win32' || process.env.GAME_SUPABASE_CLI || error.code !== 'ENOENT' || !existsSync(npmScript)) {
      throw error;
    }
    return execFileSync(process.execPath, [npmScript, ...args], options);
  }
}
function cliUp(database, workdir) {
  try {
    return runSupabase(['migration', 'up', '--db-url', `postgresql://postgres:${password}@127.0.0.1:${port}/${database}?sslmode=disable`, '--workdir', workdir, '--yes'], { encoding: 'utf8', timeout: 90000, maxBuffer: 32 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, SUPABASE_ACCESS_TOKEN: '', SUPABASE_DB_PASSWORD: '', NO_COLOR: '1' } });
  } catch (error) {
    // Never serialize child command arguments or inherited credentials.
    throw new Error([error.message, error.stderr, error.stdout].filter(Boolean).join('\n').replaceAll(password, '[redacted]').replace(/postgres(?:ql)?:\/\/[^\s]+/g, '[database-url-redacted]'));
  }
}
function fullFingerprint(database) {
  const tables = JSON.parse(sql(database, "select json_agg(format('%I.%I',schemaname,tablename) order by schemaname,tablename) from pg_tables where schemaname in ('public','auth','private','supabase_migrations');"));
  const rows = tables.map(table => [table, sql(database, `select count(*)||':'||coalesce(md5(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text),'empty') from ${table} t;`)]);
  const schema = docker(['exec', container, 'pg_dump', '-U', 'postgres', '-d', database, '--schema-only', '--no-owner']).replace(/^\\(?:un)?restrict .*$/gm, '');
  return JSON.stringify({ rows, schema: createHash('sha256').update(schema).digest('hex') });
}
function sql(database, text, atomic = true) {
  return docker(['exec', '-i', container, 'psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', ...(atomic ? ['-1'] : []), '-U', 'postgres', '-d', database], text).trim();
}
function parallelSql(database, text) {
  // Independent psql process/transaction for real PostgreSQL row-lock races.
  // It is bound to the test container by its random, validated name.
  return new Promise((resolve, reject) => {
    const child = spawn('docker', ['exec', '-i', container, 'psql', '-X', '-q', '-A', '-t',
      '-v', 'ON_ERROR_STOP=1', '-1', '-U', 'postgres', '-d', database],
      { env: { ...process.env, POSTGRES_PASSWORD: password }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 30000);
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(stderr.replaceAll(password, '[redacted]').slice(0,2000)));
      else resolve(stdout.trim());
    });
    child.stdin.end(text);
  });
}
const identity = id => `set local role authenticated; set local request.jwt.claim.sub='${id}';`;
const server = 'set local role service_role;';
const migrationText = file => readFileSync(new URL(file, directory), 'utf8');
const apply = (database, file) => sql(database, migrationText(file));
function pass(name, detail = '') { checks.push({ name, status: 'PASS', detail }); console.log(`PASS ${name}${detail ? `: ${detail}` : ''}`); }
function rejects(database, text, pattern) {
  let failed = false;
  try { sql(database, text); }
  catch (error) { failed = true; assert.match(String(error.stderr), pattern); }
  assert.ok(failed, 'operation must reject');
}
function prepare(database) {
  docker(['exec', container, 'createdb', '-U', 'postgres', database]);
  sql('postgres', `alter database ${database} set search_path to public,extensions;`, false);
  sql(database, `
    create schema auth; create schema extensions;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant usage,select on sequences to anon,authenticated,service_role;
  `);
}
function fingerprint(database) {
  return sql(database, `select jsonb_build_object(
    'campaigns',(select md5(jsonb_agg(to_jsonb(t) order by id)::text) from public.campaigns t),
    'entities',(select md5(jsonb_agg(to_jsonb(t) order by id)::text) from public.campaign_entities t),
    'turns',(select md5(jsonb_agg(to_jsonb(t) order by id)::text) from public.game_turns t),
    'memory',(select md5(jsonb_agg(to_jsonb(t) order by id)::text) from public.campaign_memory t),
    'audit',(select md5(jsonb_agg(to_jsonb(t) order by id)::text) from public.game_audit_log t));`);
}

try {
  // --pull=never prevents implicit downloads. CLI mode uses one password-protected loopback port on its own bridge.
  docker(['image', 'inspect', image]);
  if (commissioning) {
    docker(['network', 'create', '--opt', 'com.docker.network.bridge.enable_icc=false', '--label', `abex.game-recovery=${runId}`, network]);
    networkCreated = true;
  }
  docker(['run', '--detach', '--pull=never', '--name', container, '--label', `abex.game-recovery=${runId}`, '--network', commissioning ? network : 'none', ...(commissioning ? ['--publish', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD'] : ['-e', 'POSTGRES_HOST_AUTH_METHOD=trust']), '--memory', '384m', '--cpus', '0.5', '--mount', 'type=tmpfs,destination=/var/lib/postgresql/data,tmpfs-size=134217728', image]);
  created = true;
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const logs = docker(['logs', container]);
      if (!logs.includes('PostgreSQL init process complete; ready for start up.')) {
        throw new Error('PostgreSQL initialization is not complete');
      }
      docker(['exec', container, 'psql', '-X', '-q', '-A', '-t', '-U', 'postgres', '-d', 'postgres', '-c', 'select 1;']);
      ready = true;
      break;
    }
    catch { await new Promise(resolve => setTimeout(resolve, 200)); }
  }
  assert.ok(ready, 'disposable PostgreSQL must start');
  sql('postgres', 'create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;');
  const settings = JSON.parse(docker(['inspect', '--format', '{{json .HostConfig}}', container]));
  if (commissioning) {
    assert.equal(settings.NetworkMode, network);
    assert.equal(docker(['network', 'inspect', '--format', '{{index .Options "com.docker.network.bridge.enable_icc"}}', network]).trim(), 'false');
    assert.equal(settings.PortBindings['5432/tcp'][0].HostIp, '127.0.0.1');
    port = docker(['port', container, '5432/tcp']).trim().match(/^127\.0\.0\.1:(\d+)$/)?.[1];
    assert.ok(port, 'only a loopback test port is accepted');
    pass('database isolation', 'task-only bridge with inter-container traffic disabled, random password, one loopback port, tmpfs 384MiB/0.5 CPU');
  } else {
    assert.equal(settings.NetworkMode, 'none'); assert.deepEqual(settings.PortBindings || {}, {});
    pass('database isolation', 'network none, no published ports, tmpfs data, 384MiB/0.5 CPU');
  }
  console.log(JSON.stringify({ image, postgres: sql('postgres', 'select version();'), sourceRoot: fileURLToPath(new URL('../', import.meta.url)), migrations: files.map(file => ({ file, sha256: createHash('sha256').update(migrationText(file)).digest('hex') })) }));
  const duplicateVersions = [...new Set(files.map(file => file.split('_')[0]).filter((version, index, all) => all.indexOf(version) !== index))];
  assert.deepEqual(duplicateVersions, ['0004']);
  pass('historical migration collision retained explicitly', '0004 files replay by full filename; no deployed history is rewritten');

  prepare('baseline');
  let originalFailure;
  for (const file of historical) {
    try { apply('baseline', file); }
    catch (error) { originalFailure = { file, error: String(error.stderr) }; break; }
  }
  assert.equal(originalFailure?.file, '0005_game_systems_v2_hardening.sql');
  assert.match(originalFailure.error, /column e.kind does not exist/);
  pass('original fresh-recovery failure reproduced', originalFailure.file);

  let staged;
  if (commissioning) {
    const raw = path.join(scratch, 'raw');
    mkdirSync(path.join(raw, 'supabase', 'migrations'), { recursive: true });
    writeFileSync(path.join(raw, 'supabase', 'config.toml'), 'project_id="game-raw-collision"\n[db]\nmajor_version=17\n');
    for (const file of files) writeFileSync(path.join(raw, 'supabase', 'migrations', file), readFileSync(new URL(file, directory)));
    prepare('cli_baseline');
    assert.throws(() => cliUp('cli_baseline', raw), error => {
      assert.match(error.message, /schema_migrations_pkey|duplicate key.*version|version.*0004/s);
      console.log('EXPECTED original CLI failure: ' + error.message.slice(-1000));
      return true;
    });
    pass('actual original CLI migration-version collision reproduced');
    const output = path.join(scratch, 'staged');
    staged = { output, record: stageFreshDatabase({ output }) };
    console.log(JSON.stringify({ freshInstall: staged.record }));
    prepare('occupied');
    sql('occupied', "create table public.existing_marker(value text); insert into public.existing_marker values ('unchanged');");
    assert.throws(() => cliUp('occupied', output), /empty public application schema/);
    assert.equal(sql('occupied', 'select value from public.existing_marker;'), 'unchanged');
    assert.equal(sql('occupied', "select to_regclass('public.campaigns') is null;"), 't');
    assert.equal(sql('occupied', 'select count(*) from supabase_migrations.schema_migrations;'), '0');
    pass('nonempty target fails before application writes');
    prepare('occupied_private');
    sql('occupied_private', "create schema private; create function private.is_campaign_member(uuid) returns boolean language sql as $$select false$$;");
    assert.throws(() => cliUp('occupied_private', output), /empty public application schema/);
    assert.equal(sql('occupied_private', "select private.is_campaign_member('10000000-0000-0000-0000-000000000001');"), 'f');
    assert.equal(sql('occupied_private', "select to_regclass('public.campaigns') is null;"), 't');
    assert.equal(sql('occupied_private', 'select count(*) from supabase_migrations.schema_migrations;'), '0');
    pass('existing private ownership helper is preserved before baseline writes');
    prepare('occupied_ledger');
    sql('occupied_ledger', "create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key); insert into supabase_migrations.schema_migrations values ('existing');");
    rejects('occupied_ledger', readFileSync(path.join(output, 'supabase', 'migrations', staged.record.baseline), 'utf8'), /empty migration ledger/);
    assert.equal(sql('occupied_ledger', 'select version from supabase_migrations.schema_migrations;'), 'existing');
    assert.equal(sql('occupied_ledger', "select to_regclass('public.campaigns') is null;"), 't');
    pass('nonempty migration ledger fails atomically without inventing history');
  }
  prepare('candidate');
  if (commissioning) {
    cliUp('candidate', staged.output);
    assert.equal(sql('candidate', 'select count(*) from supabase_migrations.schema_migrations;'), String(staged.record.staged.length));
    assert.equal(sql('candidate', 'select version from supabase_migrations.schema_migrations order by version limit 1;'), staged.record.baseline.split('_')[0]);
    const before = fullFingerprint('candidate');
    cliUp('candidate', staged.output);
    assert.equal(fullFingerprint('candidate'), before);
    pass('actual supported CLI commissions baseline; second run is a complete no-op');
    sql('candidate', `insert into auth.users(id) values ('${owner}'),('${outsider}');
      insert into public.campaigns(id,owner_id,title) values ('${legacyCampaign}','${owner}','Preserved legacy campaign');
      insert into public.campaign_entities(id,campaign_id,kind,name,state) values ('30000000-0000-0000-0000-000000000001','${legacyCampaign}','PC','Preserved hero','{"controlled_by":"${owner}"}');`);
  } else for (const file of historical) {
    apply('candidate', file);
    if (file === '0001_game_platform_v1.sql') {
      sql('candidate', `insert into auth.users(id) values ('${owner}'),('${outsider}');
        insert into public.campaigns(id,owner_id,name) values ('${legacyCampaign}','${owner}','Preserved legacy campaign');
        insert into public.campaign_entities(id,campaign_id,entity_type,name,state) values ('30000000-0000-0000-0000-000000000001','${legacyCampaign}','PC','Preserved hero','{"controlled_by":"${owner}"}');`);
      apply('candidate', repair);
    }
  }
  pass('all historical SQL replays', `${historical.length} files, early compatibility prelude, real pgvector${commissioning ? ', actual CLI baseline transaction' : ''}`);
  assert.equal(sql('candidate', `select title from public.campaigns where id='${legacyCampaign}';`), 'Preserved legacy campaign');
  assert.equal(sql('candidate', "select kind||':'||name from public.campaign_entities where id='30000000-0000-0000-0000-000000000001';"), 'PC:Preserved hero');
  pass(commissioning ? 'canonical fixture identities and values persist after commissioning' : 'legacy identities and values retained');

  sql('candidate', `${identity(owner)} insert into public.campaigns(id,owner_id,title,world_state) values ('${campaign}','${owner}','The Ashen Gate','{"starter_id":"ashen-gate"}');`);
  const world = JSON.parse(sql('candidate', `${identity(owner)} select json_build_object(
    'entities',(select count(*) from campaign_entities where campaign_id='${campaign}'),
    'stats',(select count(*) from character_stats where campaign_id='${campaign}'),
    'inventory',(select count(*) from inventory_items where campaign_id='${campaign}'),
    'quests',(select count(*) from campaign_quests where campaign_id='${campaign}'),
    'sessions',(select count(*) from game_sessions where campaign_id='${campaign}'),
    'npcs',(select count(*) from npcs where campaign_id='${campaign}'),
    'clock',(select count(*) from world_clocks where campaign_id='${campaign}'));`));
  assert.equal(world.entities, 11); assert.equal(world.stats, 11); assert.equal(world.inventory, 6);
  assert.equal(world.quests, 10); assert.equal(world.sessions, 1); assert.equal(world.npcs, 10); assert.equal(world.clock, 1);
  pass('authenticated starter-world bootstrap and persistence', JSON.stringify(world));
  assert.equal(sql('candidate', `${identity(outsider)} select count(*) from public.campaigns;`), '0');
  assert.equal(sql('candidate', `${identity(outsider)} select count(*) from public.campaign_entities;`), '0');
  assert.equal(sql('candidate', `${identity(outsider)} with changed as (update public.campaigns set title='forbidden' where id='${campaign}' returning id) select count(*) from changed;`), '0');
  rejects('candidate', `${identity(outsider)} insert into public.campaigns(owner_id,title) values ('${owner}','forbidden');`, /row-level security/);
  rejects('candidate', `${identity(owner)} insert into public.game_audit_log(campaign_id,correlation_id,idempotency_key,envelope) values ('${campaign}','forged','forged','{}');`, /row-level security|permission denied/);
  pass('cross-user read/write and audit-forgery denial');

  sql('candidate', `${server} insert into public.game_audit_log(campaign_id,correlation_id,idempotency_key,envelope) values ('${campaign}','audit-fixture','audit-fixture','{"actor_id":"${owner}"}');`);
  assert.equal(sql('candidate', `${identity(owner)} select count(*) from public.game_audit_log where idempotency_key='audit-fixture';`), commissioning ? '1' : '0');
  pass(commissioning ? 'commissioned baseline already restores canonical audit visibility' : 'original canonical audit visibility defect reproduced');
  apply('candidate', repair);
  const beforeRepeat = fingerprint('candidate');
  const beforeConstraint = sql('candidate', "select pg_get_constraintdef(oid) from pg_constraint where conrelid='public.campaign_memory'::regclass and conname='campaign_memory_memory_type_check';");
  apply('candidate', repair);
  assert.equal(fingerprint('candidate'), beforeRepeat);
  assert.equal(sql('candidate', "select pg_get_constraintdef(oid) from pg_constraint where conrelid='public.campaign_memory'::regclass and conname='campaign_memory_memory_type_check';"), beforeConstraint);
  assert.equal(sql('candidate', `${identity(owner)} select count(*) from public.game_audit_log where idempotency_key='audit-fixture';`), '1');
  sql('candidate', `${server} insert into public.game_audit_log(campaign_id,correlation_id,idempotency_key,envelope) values
    ('${campaign}','audit-legacy','audit-legacy','{"actor":{"id":"${owner}"}}'),
    ('${campaign}','audit-conflict','audit-conflict','{"actor_id":"${outsider}","actor":{"id":"${owner}"}}');`);
  assert.equal(sql('candidate', `${identity(owner)} select count(*) from public.game_audit_log;`), '2');
  assert.equal(sql('candidate', `${identity(outsider)} select count(*) from public.game_audit_log;`), '0');
  pass('forward repair is idempotent and preserves actor-scoped audit privacy');

  sql('candidate', `${server} insert into public.campaign_memory(campaign_id,memory_type,content) values ('${campaign}','SOCIAL','{"summary":"fixture conversation"}');
    insert into public.game_events(campaign_id,correlation_id,event_type) values ('${campaign}','fixture-event','RECOVERY_FIXTURE');`);
  rejects('candidate', `${server} insert into public.campaign_memory(campaign_id,memory_type,content) values ('${campaign}','INVALID_TYPE','{}');`, /check constraint/);
  pass('SOCIAL memory and correlated events persist with type validation intact');

  const session = sql('candidate', `select id from public.game_sessions where campaign_id='${campaign}' limit 1;`);
  sql('candidate', `${server} insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content,created_at) values
    ('${session}','${campaign}',1,'PLAYER','Fixture decision','2026-10-21T00:00:00Z'),
    ('${session}','${campaign}',1,'GM','Fixture resolved consequence','2026-10-21T00:00:00Z');`);
  const snapshot = JSON.parse(sql('candidate', `${identity(owner)} select public.game_campaign_snapshot('${campaign}');`));
  assert.equal(snapshot.panels.length, 18);
  assert.deepEqual(snapshot.panels[4].data.filter(turn => turn.turn_no === 1).map(turn => turn.speaker), ['GM', 'PLAYER']);
  pass('persisted transcript snapshot is stable at equal timestamps', 'descending server window reverses to PLAYER then GM in client');

  sql('candidate', `${server} insert into public.game_audit_log(campaign_id,correlation_id,idempotency_key,envelope,turn_guard) values ('${campaign}','guard-one','guard-one','{"context":{"expected_turn":0}}',true);`);
  rejects('candidate', `${server} insert into public.game_audit_log(campaign_id,correlation_id,idempotency_key,envelope,turn_guard) values ('${campaign}','guard-two','guard-two','{"context":{"expected_turn":0}}',true);`, /game_one_active_gm_turn/);
  sql('candidate', `${server} update public.game_audit_log set turn_guard=false where idempotency_key='guard-one';`);
  rejects('candidate', `${server} insert into public.game_audit_log(campaign_id,correlation_id,idempotency_key,envelope,turn_guard) values ('${campaign}','stale','stale','{"context":{"expected_turn":-1}}',true);`, /stale_beat/);
  assert.equal(sql('candidate', `${server} select public.claim_next_game_turn('${session}');`), '1');
  const quota = JSON.parse(sql('candidate', `${identity(owner)} with admissions as materialized (select public.admit_game_narration('${campaign}') as allowed from generate_series(1,11)) select json_build_object('allowed',count(*) filter(where allowed),'denied',count(*) filter(where not allowed)) from admissions;`));
  assert.deepEqual(quota, { allowed: 10, denied: 1 });
  assert.equal(sql('candidate', `${identity(outsider)} select public.admit_game_narration('${campaign}');`), 'f');
  pass('turn concurrency, stale-scene rejection and paid-call quota admission');

  // Qualification-only retirement rehearsal on this disposable database.
  // Do not alter production or historical migration files here.
  const retiredCinematicFunctions = [
    'public.reserve_cinematic_job(uuid,integer,text,text)',
    'public.retry_cinematic_job(uuid)',
    'public.transition_cinematic_job(uuid,text,jsonb,text,text,text)'
  ];
  const historicalJob = '40000000-0000-0000-0000-000000000091';
  sql('candidate', `${server} insert into public.cinematic_jobs(id,campaign_id,requested_by,source_turn,scene_key,prompt_fingerprint,status)
    values ('${historicalJob}','${campaign}','${owner}',0,'retirement-fixture',repeat('a',64),'FAILED');`);
  const historyBefore = sql('candidate', `select to_jsonb(j)::text from public.cinematic_jobs j where id='${historicalJob}';`);
  const retireSql = readFileSync(new URL('../supabase/release-candidates/retire-cinematic-client-writes.sql', import.meta.url), 'utf8');
  const rollbackSql = readFileSync(new URL('../supabase/release-candidates/restore-cinematic-client-execute.sql', import.meta.url), 'utf8');
  for (const signature of retiredCinematicFunctions) {
    assert.equal(sql('candidate', `select has_function_privilege('authenticated','${signature}','EXECUTE');`), 't');
  }
  sql('candidate', retireSql);
  sql('candidate', retireSql); // Exact candidate must be idempotent.
  for (const signature of retiredCinematicFunctions) {
    for (const role of ['anon','authenticated']) {
      assert.equal(sql('candidate', `select has_function_privilege('${role}','${signature}','EXECUTE');`), 'f');
    }
    assert.equal(sql('candidate', `select has_function_privilege('service_role','${signature}','EXECUTE');`), 't');
  }
  rejects('candidate', `${identity(owner)} select public.reserve_cinematic_job('${campaign}',99,'retirement-fixture',repeat('a',64));`, /permission denied/);
  rejects('candidate', `${identity(owner)} select public.retry_cinematic_job('${historicalJob}');`, /permission denied/);
  rejects('candidate', `${identity(owner)} select public.transition_cinematic_job('${historicalJob}','FAILED');`, /permission denied/);
  assert.equal(sql('candidate', `${identity(owner)} select count(*) from public.cinematic_jobs where id='${historicalJob}';`), '1');
  assert.equal(sql('candidate', `${identity(outsider)} select count(*) from public.cinematic_jobs where id='${historicalJob}';`), '0');
  assert.equal(sql('candidate', `select to_jsonb(j)::text from public.cinematic_jobs j where id='${historicalJob}';`), historyBefore);
  sql('candidate', rollbackSql);
  sql('candidate', rollbackSql); // Exact rollback must also be idempotent.
  for (const signature of retiredCinematicFunctions) {
    assert.equal(sql('candidate', `select has_function_privilege('authenticated','${signature}','EXECUTE');`), 't');
    assert.equal(sql('candidate', `select has_function_privilege('anon','${signature}','EXECUTE');`), 'f');
  }
  assert.equal(sql('candidate', `select to_jsonb(j)::text from public.cinematic_jobs j where id='${historicalJob}';`), historyBefore);
  sql('candidate', retireSql);
  pass('exact retirement and rollback SQL are idempotent and preserve historical rows and campaign isolation');

  const tabletopFixture = await verifyTabletopPostgres({ database: 'candidate', owner, outsider, campaign,
    sql, parallelSql, rejects, pass });

  const characterFixture = await verifyCharacterMemoryPostgres({ database: 'candidate', campaign, owner, sql, parallelSql, rejects, pass });

  // Narrow proof over real game-schema rows in the disposable recovery database.
  // The existing NPC trigger remains active; its broad memory scope is measured,
  // not silently replaced by the test's single-witness fixture.
  sql('candidate', `create function character_memory_candidate.commit_canonical_fixture(
    p_campaign uuid,p_session uuid,p_actor uuid,p_expected integer,p_outcome text)
    returns jsonb language plpgsql security invoker
    set search_path=pg_catalog,character_memory_candidate as $canonical$
    declare member_role text; s public.game_sessions%rowtype; w public.world_clocks%rowtype;
    witness uuid; next_turn integer; evidence jsonb;
    begin
      select role::text into member_role from public.campaign_members
        where campaign_id=p_campaign and user_id=p_actor and status='ACTIVE' for update;
      if member_role is null or member_role not in ('OWNER','GM') then raise exception 'canonical_denied'; end if;
      select * into s from public.game_sessions where id=p_session and campaign_id=p_campaign and status='ACTIVE' for update;
      if not found or s.turn_count is distinct from p_expected then raise exception 'canonical_stale'; end if;
      select * into w from public.world_clocks where campaign_id=p_campaign for update;
      if not found then raise exception 'canonical_clock_missing'; end if;
      select id into witness from public.npcs where campaign_id=p_campaign and status='ACTIVE' order by id limit 1;
      if witness is null then raise exception 'canonical_witness_missing'; end if;
      next_turn:=p_expected+1;
      evidence:=jsonb_build_object('mode','canonical_schema_fixture','campaign_id',p_campaign,'session_id',p_session,
        'turn_no',next_turn,'actor_id',p_actor,'rule_revision','fixture-clock-v1','witness_ids',jsonb_build_array(witness));
      update public.game_sessions set turn_count=next_turn where id=p_session;
      update public.world_clocks set tick_version=w.tick_version+1,
        day=w.day+case when w.hour=23 and w.minute=59 then 1 else 0 end,
        hour=(w.hour+case when w.minute=59 then 1 else 0 end)%24,minute=(w.minute+1)%60 where campaign_id=p_campaign;
      insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content,metadata)
        values(p_session,p_campaign,next_turn,'PLAYER','Fixture observes the scene',jsonb_build_object('user_id',p_actor)),
              (p_session,p_campaign,next_turn,'GM','Fixture clock advances by one minute','{}');
      insert into public.game_events(campaign_id,correlation_id,event_type,payload)
        values(p_campaign,p_outcome,'WITNESS_FIXTURE_COMMITTED',evidence);
      -- This last write intentionally fails on duplicate source: all preceding
      -- clock, session, transcript, event and legacy trigger writes must roll back.
      insert into outcome_sources values(p_campaign,p_outcome,'fixture-clock-v1',evidence);
      return evidence;
    end $canonical$;
    revoke all on function character_memory_candidate.commit_canonical_fixture(uuid,uuid,uuid,integer,text) from public,anon,authenticated;`);
  const canonicalCall = (actor, expected) => `select character_memory_candidate.commit_canonical_fixture('${campaign}','${session}','${actor}',${expected},'canonical-schema-fixture');`;
  const canonicalSnapshotQuery = `select jsonb_build_object(
    'session',(select to_jsonb(s) from public.game_sessions s where id='${session}'),
    'clock',(select to_jsonb(w) from public.world_clocks w where campaign_id='${campaign}'),
    'turns',(select jsonb_agg(to_jsonb(t) order by t.id) from public.game_turns t where session_id='${session}'),
    'events',(select jsonb_agg(to_jsonb(e) order by e.id) from public.game_events e where campaign_id='${campaign}'),
    'memories',(select jsonb_agg(to_jsonb(m)-'embedding' order by m.id) from public.npc_memory m where campaign_id='${campaign}'),
    'relationships',(select jsonb_agg(to_jsonb(r) order by r.id) from public.npc_relationships r where campaign_id='${campaign}'),
    'actions',(select jsonb_agg(to_jsonb(a) order by a.id) from public.npc_action_log a where campaign_id='${campaign}'),
    'source',(select input from character_memory_candidate.outcome_sources where campaign_id='${campaign}' and outcome_id='canonical-schema-fixture'));`;
  const canonicalBefore = JSON.parse(sql('candidate',canonicalSnapshotQuery));
  const canonicalRevision = canonicalBefore.session.turn_count;
  rejects('candidate',canonicalCall(outsider,canonicalRevision),/canonical_denied/);
  rejects('candidate',`${identity(owner)} ${canonicalCall(owner,canonicalRevision)}`,/permission denied/);
  assert.deepEqual(JSON.parse(sql('candidate',canonicalSnapshotQuery)),canonicalBefore);
  const committedWitness=JSON.parse(sql('candidate',canonicalCall(owner,canonicalRevision)));
  const canonicalAfter=JSON.parse(sql('candidate',canonicalSnapshotQuery));
  assert.equal(canonicalAfter.session.turn_count,canonicalRevision+1);
  assert.equal(canonicalAfter.clock.tick_version,canonicalBefore.clock.tick_version+1);
  assert.equal(canonicalAfter.turns.length,canonicalBefore.turns.length+2);
  assert.deepEqual(canonicalAfter.source,committedWitness);
  assert.equal(committedWitness.witness_ids.length,1);
  const legacyMemories=(canonicalAfter.memories||[]).filter(m=>m.metadata?.turn_no===canonicalRevision+1);
  assert.ok(legacyMemories.some(m=>m.npc_id!==committedWitness.witness_ids[0]),'legacy trigger still records non-witnesses');
  rejects('candidate',canonicalCall(owner,canonicalRevision),/canonical_stale/);
  rejects('candidate',canonicalCall(owner,canonicalRevision+1),/duplicate key/);
  assert.deepEqual(JSON.parse(sql('candidate',canonicalSnapshotQuery)),canonicalAfter);
  pass('canonical clock, session, transcript, legacy NPC effects and witness source roll back atomically');
  pass('legacy broad witness trigger reproduced; scoped replacement remains a separate gate');

  // Independent fixture campaign; never switch off the legacy trigger outside this disposable test.
  sql('candidate',readFileSync(new URL('./fixtures/scoped-witness-projection.sql',import.meta.url),'utf8'));
  const scopedCampaign='20000000-0000-0000-0000-000000000099';
  sql('candidate',`${identity(owner)} insert into public.campaigns(id,owner_id,title,world_state) values ('${scopedCampaign}','${owner}','Witness qualification','{"starter_id":"ashen-gate"}');`);
  const scopedSession=sql('candidate',`select id from public.game_sessions where campaign_id='${scopedCampaign}' limit 1;`);
  const scopedNpcs=JSON.parse(sql('candidate',`select json_agg(id order by id) from public.npcs where campaign_id='${scopedCampaign}' and status='ACTIVE';`));
  assert.ok(scopedNpcs.length>=3);
  const [directWitness,neutralWitness,absentWitness]=scopedNpcs;
  const scopedCall=(turn)=>`select character_memory_candidate.project_scoped_fixture('${scopedCampaign}','${scopedSession}',${turn});`;
  const scopedSnapshotQuery=`select jsonb_build_object(
   'memory',(select jsonb_agg(to_jsonb(m)-'embedding' order by m.id) from public.npc_memory m where campaign_id='${scopedCampaign}'),
   'relationships',(select jsonb_agg(to_jsonb(r) order by r.id) from public.npc_relationships r where campaign_id='${scopedCampaign}'),
   'sources',(select jsonb_agg(to_jsonb(s) order by turn_no) from character_memory_candidate.scoped_outcomes s where campaign_id='${scopedCampaign}'));`;
  const preScoped=JSON.parse(sql('candidate',scopedSnapshotQuery));
  // With the legacy trigger active, establish unrelated historical data first.
  sql('candidate',`insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content,metadata) values
   ('${scopedSession}','${scopedCampaign}',1,'PLAYER','Fixture observe','{"user_id":"${owner}"}'),
   ('${scopedSession}','${scopedCampaign}',1,'GM','Historical legacy fixture','{}');`);
  const historyScoped=JSON.parse(sql('candidate',scopedSnapshotQuery));
  // Rehearse a selected turn with legacy processing suppressed in one transaction.
  // Re-enable before commit; no global trigger change persists.
  sql('candidate',`alter table public.game_turns disable trigger game_turns_record_living_characters;
   insert into character_memory_candidate.scoped_outcomes(campaign_id,session_id,turn_no,actor_id,witness_ids,directed_npc,rule_revision) values
    ('${scopedCampaign}','${scopedSession}',2,'${owner}',array['${directWitness}'::uuid,'${neutralWitness}'::uuid],'${directWitness}','fixture-aid-v1');
   insert into public.game_turns(session_id,campaign_id,turn_no,speaker,content,metadata) values
    ('${scopedSession}','${scopedCampaign}',2,'PLAYER','Fixture aid','{"user_id":"${owner}"}'),
    ('${scopedSession}','${scopedCampaign}',2,'GM','Scoped aid resolved','{}');
   update public.npcs set status='MISSING' where id='${neutralWitness}';
   alter table public.game_turns enable trigger game_turns_record_living_characters;`);
  const pendingScoped=JSON.parse(sql('candidate',scopedSnapshotQuery));
  assert.deepEqual(pendingScoped.memory,historyScoped.memory);
  assert.deepEqual(pendingScoped.relationships,historyScoped.relationships);
  rejects('candidate',`${identity(owner)} ${scopedCall(2)}`,/permission denied/);
  rejects('candidate',scopedCall(99),/scoped_source_missing/);
  const projectionRace=await Promise.all([parallelSql('candidate',scopedCall(2)),parallelSql('candidate',scopedCall(2))]);
  assert.deepEqual(projectionRace.sort(),['f','t']);
  const scopedAfter=JSON.parse(sql('candidate',scopedSnapshotQuery));
  const scopedMemory=(scopedAfter.memory||[]).filter(m=>m.metadata?.origin==='scoped-witness-fixture');
  assert.deepEqual(scopedMemory.map(m=>m.npc_id).sort(),[directWitness,neutralWitness].sort());
  assert.ok(!scopedMemory.some(m=>m.npc_id===absentWitness));
  assert.deepEqual((scopedAfter.memory||[]).filter(m=>m.metadata?.origin!=='scoped-witness-fixture'),historyScoped.memory||[]);
  const baselineTrust=(historyScoped.relationships||[]).find(x=>x.npc_id===directWitness&&x.target_id===owner)?.trust??0;
  assert.equal(scopedAfter.relationships.find(x=>x.npc_id===directWitness&&x.target_id===owner).trust,baselineTrust+3);
  assert.deepEqual(scopedAfter.relationships.filter(x=>x.npc_id!==directWitness),(historyScoped.relationships||[]).filter(x=>x.npc_id!==directWitness));
  assert.equal(scopedAfter.sources[0].projected,true);
  assert.equal(sql('candidate',scopedCall(2)),'f');
  assert.deepEqual(JSON.parse(sql('candidate',scopedSnapshotQuery)),scopedAfter);
  assert.equal(sql('candidate',"select tgenabled from pg_trigger where tgrelid='public.game_turns'::regclass and tgname='game_turns_record_living_characters';"),'O');
  pass('scoped canonical NPC projection preserves historical memory and isolates witnesses, directed trust and concurrent replay');

  const ashenJournal=await verifyAshenJournal({database:'candidate',campaign,owner,outsider,sql,parallelSql,rejects,pass});

  prepare('ambiguous'); apply('ambiguous', '0001_game_platform_v1.sql');
  sql('ambiguous', 'alter table public.campaigns add column title text;');
  rejects('ambiguous', migrationText(repair), /Ambiguous game schema/);
  assert.equal(sql('ambiguous', "select count(*) from information_schema.columns where table_schema='public' and table_name='campaign_entities' and column_name='entity_type';"), '1');
  pass('ambiguous legacy/canonical schema fails atomically without guessing');

  const narrativeFixture = await verifyNarrativePostgres({sql,parallelSql,rejects,owner,outsider,pass});
  const mainTurnFixture = await verifyMainTurnPostgres({sql,parallelSql,rejects,owner,outsider,pass});
  const progressionFixture = await verifyMainProgressionPostgres({sql,parallelSql,rejects,owner,outsider,pass});
  const saved = fingerprint('candidate');
  const fullSaved = commissioning ? fullFingerprint('candidate') : null;
  const dump = execFileSync('docker', ['exec', container, 'pg_dump', '-U', 'postgres', '-d', 'candidate', '-Fc'], { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: 45000, stdio: ['pipe', 'pipe', 'pipe'] });
  docker(['exec', container, 'createdb', '-U', 'postgres', 'recovered']);
  docker(['exec', '-i', container, 'pg_restore', '--exit-on-error', '-U', 'postgres', '-d', 'recovered'], dump);
  assert.equal(fingerprint('recovered'), saved);
  assert.equal(sql('recovered', `${identity(outsider)} select count(*) from public.campaigns;`), '0');
  for (const signature of retiredCinematicFunctions) {
    assert.equal(sql('recovered', `select has_function_privilege('authenticated','${signature}','EXECUTE');`), 'f');
    assert.equal(sql('recovered', `select has_function_privilege('service_role','${signature}','EXECUTE');`), 't');
  }
  assert.equal(sql('recovered', `select to_jsonb(j)::text from public.cinematic_jobs j where id='${historicalJob}';`), historyBefore);
  pass('retired cinematic client permissions and untouched historical record survive restore');
  verifyTabletopPostgresRestore({ sql, database: 'recovered', fixture: tabletopFixture });
  verifyNarrativeRestore({sql,fixture:narrativeFixture});
  verifyMainTurnRestore({sql,fixture:mainTurnFixture});
  verifyMainProgressionRestore({sql,fixture:progressionFixture});
  pass('committed narrative source, transcript, memories, promises and replay survive independent restore');
  verifyCharacterMemoryRestore({ sql, database: 'recovered', fixture: characterFixture });
  assert.deepEqual(JSON.parse(sql('recovered',canonicalSnapshotQuery)),canonicalAfter);
  pass('canonical turn and witness source survive independent restore exactly');
  assert.deepEqual(JSON.parse(sql('recovered',scopedSnapshotQuery)),scopedAfter);
  assert.equal(sql('recovered',scopedCall(2)),'f');
  pass('scoped witness evidence, memory and replay boundary survive restore');
  verifyAshenJournalRestore({database:'recovered',fixture:ashenJournal,sql,rejects,pass});
  pass('character memory receipts and relationship projection survive backup restore');
  pass('tabletop receipts, private state and member RLS survive backup restore');
  pass('backup restores to independent empty database with state and RLS retained', `${dump.length} bytes of synthetic fixture backup`);
  if (commissioning) {
    assert.equal(fullFingerprint('recovered'), fullSaved, 'all public/auth/ledger rows plus schema must restore exactly');
    cliUp('recovered', staged.output);
    assert.equal(fullFingerprint('recovered'), fullSaved);
    assert.equal(sql('recovered', `${identity(owner)} select count(*) from public.campaigns where id='${campaign}';`), '1');
    assert.equal(sql('recovered', "set local role authenticated; set local request.jwt.claim.sub=''; select count(*) from public.campaigns;"), '0');
    assert.equal(sql('recovered', `${identity(outsider)} with changed as (update public.campaigns set title='forbidden' where id='${campaign}' returning id) select count(*) from changed;`), '0');
    rejects('recovered', `${identity(outsider)} insert into public.campaigns(owner_id,title) values ('${owner}','forbidden');`, /row-level security/);
    rejects('recovered', `update public.world_clocks set hour=25 where campaign_id='${campaign}';`, /check constraint/);
    rejects('recovered', "insert into public.game_sessions(campaign_id) values ('ffffffff-ffff-ffff-ffff-ffffffffffff');", /foreign key constraint/);
    pass('complete schema, all rows and CLI ledger restore; no-op replay, identity, RLS, FK and CHECK remain enforced');
    const futureRepo = path.join(scratch, 'future-repository');
    mkdirSync(path.join(futureRepo, 'supabase'), { recursive: true });
    cpSync(fileURLToPath(directory), path.join(futureRepo, 'supabase', 'migrations'), { recursive: true });
    cpSync(fileURLToPath(new URL('../supabase/fresh-install/', import.meta.url)), path.join(futureRepo, 'supabase', 'fresh-install'), { recursive: true });
    writeFileSync(path.join(futureRepo, 'supabase', 'migrations', '20990101000000_future_fixture.sql'), 'alter table public.campaigns add column commissioning_fixture text;');
    const next = path.join(scratch, 'future-staged');
    stageFreshDatabase({ output: next, repository: futureRepo });
    const baselineLedger = sql('recovered', "select md5(to_jsonb(t)::text) from supabase_migrations.schema_migrations t where version='" + staged.record.baseline.split('_')[0] + "';");
    cliUp('recovered', next);
    assert.equal(sql('recovered', 'select count(*) from supabase_migrations.schema_migrations;'), String(staged.record.staged.length + 1));
    assert.equal(sql('recovered', "select md5(to_jsonb(t)::text) from supabase_migrations.schema_migrations t where version='" + staged.record.baseline.split('_')[0] + "';"), baselineLedger);
    assert.equal(sql('recovered', `select title from public.campaigns where id='${campaign}';`), 'The Ashen Gate');
    const afterFuture = fullFingerprint('recovered');
    cliUp('recovered', next);
    assert.equal(fullFingerprint('recovered'), afterFuture);
    pass('normal future migration applies once; baseline ledger and existing state retained');
  }
  console.log(JSON.stringify({ status: 'PASS', checks, limitations: ['Real PostgreSQL RLS, service-role RPC, concurrent transactions and restore are exercised with synthetic auth.uid fixtures; actual GoTrue-issued JWTs, PostgREST, Deno deployment and browser gameplay are not executed.', commissioning ? 'Fresh CLI staging is tested on isolated PostgreSQL with Supabase identity fixtures; managed Auth/PostgREST/Edge and cloud recovery remain separate gates.' : 'Historical Supabase version collision remains; production migration history is never changed by this suite.'] }));
} catch (error) {
  console.error(`FAIL recovery suite: ${error.message.replaceAll(password, '[redacted]')}`);
  if (error.stderr) console.error(String(error.stderr).replaceAll(password, '[redacted]'));
  process.exitCode = 1;
} finally {
  if (created) {
    const label = docker(['inspect', '--format', '{{index .Config.Labels "abex.game-recovery"}}', container]).trim();
    assert.equal(label, runId, 'only remove this invocation\'s own test container');
    docker(['rm', '--force', container]);
    console.log('PASS disposable recovery container removed');
  }
  if (networkCreated) {
    assert.equal(docker(['network', 'inspect', '--format', '{{index .Labels "abex.game-recovery"}}', network]).trim(), runId);
    docker(['network', 'rm', network]);
    console.log('PASS owned test network removed');
  }
  if (scratch) {
    assert.ok(path.resolve(scratch).startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(scratch).startsWith('game-commissioning-'));
    rmSync(scratch, { recursive: true, force: true });
  }
}
