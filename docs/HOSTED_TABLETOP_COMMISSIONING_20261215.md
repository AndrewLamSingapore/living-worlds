# Private hosted tabletop and witnessed memory

Scope: The Broken Seal saved tabletop adventure, with server-owned characters at
Gatehouse, Lantern Market and Ashfield Crossing. This does not replace the
narrative game's legacy all-NPC turn trigger or commission general world AI.

Lam approved AndrewLamSingapore's Org, Singapore, owner-only staging and seven-day
synthetic data retention. Supabase quoted $0/month for the separate free project
`wikcykvzeosaijizkakz`. Production and ORQEVIA databases were excluded.

## Installed boundary

The reviewed fresh baseline, tabletop v1 and witnessed-character migration are
installed on the new project. Private state, receipts, historical witness lists
and character placements have forced RLS and no client grants. Authenticated
campaign owners also cannot edit tabletop NPC entities to forge witness status.

`tabletop-staging-action` is deployed as `tabletop-action` on that project only.
The gateway's legacy JWT check is disabled; every request still verifies its
real user token with GoTrue `getUser`, then checks a private expiring tester
allowlist. The body cannot supply an actor, outcome, witness list or next state.
CORS grants only the exact protected preview origin in `ALLOWED_ORIGIN`.

Vercel permits the configuration endpoint only on Preview, branch
`private-tabletop-staging`, with the explicit feature switch and isolated project
ref. A cookie-free request to the initial preview returned HTTP 302 to Vercel
SSO. No production setting or hosted narrative function was changed.

## Committed character behavior

Only MOVE and PLAY_CARD actions can create witnessed memories. Only an ACTIVE
character whose server-owned region equals the committed player location can
witness. Lifecycle operations produce source receipts without fabricated memories.
The receipt insert, original event, private state, witness source, character
memory, bounded canonical NPC action and relationship change share one SQL
transaction. Retries return the original character view, not a later projection.

Peaceful passage with Keeper's Promise and restoring the seal give the present
sentinel or keeper +3 trust/respect. Iron Resolve does not assert harm or a broken
promise: its existing rule establishes neither. Passing the challenge records
`allow_passage`; restoring the seal records `guard_restored_seal`. Other acts are
neutral observations. This bounded integration does not implement new combat,
contracts, remote hearing or autonomous multi-turn NPC planning.

## Evidence and reproduction

`npm test` passed locally after updating fresh-install expectations for the new
migration. The hosted verifier uses genuine independently issued guest tokens,
the deployed Edge endpoint, PostgREST and the staged PostgreSQL database.
Run `node scripts/hosted-tabletop-acceptance.mjs PRIVATE_FIXTURE_FILE` with a mode
0600 fixture outside Git. It accepts only the named staging URL and a publishable
key; never provide a service-role key. Fixture roles are owner, outsider,
spectator and secondOwner. Enroll authorized synthetic identities through the
staging-only private allowlist. The outsider must remain unenrolled.

Hosted checks passed: auth and allowlist rejection, cross-owner rejection,
spectator public-board access without private hand access, CORS rejection,
direct RPC/write denial, one-winner concurrent actions, canonical rule parity,
local historical witness only, exact receipt replay without duplicate memory,
defeat/restart, complete victory, saved trust effect and fresh snapshot reload.
The tested session ended at revision 16; a Gatekeeper witnessed the restored seal
and the absent sentinel gained no trust for it.

The existing disposable SQL and joined Auth/Edge CI checks now inspect committed
character sources. Independent dump/restore checks compare those rows and include
the private schema in their full fingerprint. Initial CI run 49482036194 passed policy, browser practice and schema recovery
(including independent restore), then exposed 390px overflow in the new character
panel. The panel now uses a responsive grid; the complete joined browser gate
passed all jobs in run 49483059364 at source `0c60388d02db670802b8d7ffa1e3d2b72900a0d6`.

The hosted browser also completed a real move to Lantern Market, displayed the
merchant's saved memory and recovered both revision 1 and that memory after a
full reload. The retention function was rehearsed inside a rolled-back staging
transaction: it removed an expired synthetic campaign and anonymous identity,
while preserving the active owner-review campaign.

The stable owner-only preview is
https://living-worlds-git-private-tabletop-staging-andrew-lam-singapore.vercel.app/tabletop?play=staging .
A cookie-free request to this address also returned HTTP 302 to Vercel SSO.
The matching CORS setting is that exact origin. The review browser's expiring
tester identity was enrolled through the staging management API; credentials
remain in browser Auth storage, outside Git. Hosted membership revocation also
blocked replay of a previously valid START receipt; the synthetic membership
was restored after the negative test.

## Retention, rollback and remaining acceptance

The staging-only `access-and-retention.sql` installs an hourly pg_cron job. Access
expires after seven days; expired staged tabletop campaigns are removed on the
next hourly sweep. Expired anonymous identities are removed only when they own no
remaining campaigns. It is deliberately outside production migrations.

Rollback is the branch-scoped feature flag set to false and a preview redeploy.
The initial preview was checked in this disabled state. This hides saved play
without deleting receipt history or touching production. To remove Edge access
immediately, expire the staging tester allowlist. Preserve evidence before any
schema rollback; never reset an existing database to rehearse recovery.

Still required for broader issue #92: matched help/harm and kept/broken promise
outcomes in the narrative runtime, its historical witness source, replacement of
the legacy broad-witness trigger without double counting, independent character
quality acceptance and an explicit public production cutover decision. This
private tabletop slice must not be described as completion of those gates.
