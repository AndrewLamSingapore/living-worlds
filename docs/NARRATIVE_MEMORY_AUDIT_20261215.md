# Committed narrative memory: audit and private staging

Base source: `7ac9564c47fa50098bcab24ba6675908044529d8`.
Scope: a protected, saved Ashen Gate narrative adventure in the already approved
Singapore staging project `wikcykvzeosaijizkakz`. No new project, paid model or
production database change. Existing campaigns are not enrolled automatically.

| Finding in the existing narrator | Resolution for enrolled narrative campaigns |
|---|---|
| Independent effect writes can partially persist | One SQL transaction commits state, paired transcript, source roster, memories, relationships, executed NPC effect and exact receipt |
| Every active NPC receives the full GM narration | The private prior-state roster fixes presence at the event; only active local witnesses remember the authored outcome |
| Keyword matches imply help/harm for everyone | Fixed choice IDs resolve actual supplies, lantern state and explicit promise contracts; only the affected present NPC gets the typed delta |
| Recommendations do not change gameplay | Mara opens an actual archive shortcut after sufficient trust; refusal leaves the longer market route |
| Legacy and new projection can double count | The existing trigger admits only bound source rows for registered campaigns and skips its old projection there; it retains historical behavior elsewhere |
| Old route can mutate enrolled campaigns | The GM handler checks the registry before reserving or writing. Lookup failures deny execution; a missing registry is a migration prerequisite, not permission to fall through |
| Reconnect/retry can change an old response | START and ACTION receipts bind actor, campaign, request, operation, revision and choice; current snapshots are separate |

## Authority and effects

The browser submits only a campaign, request UUID, expected revision and choice
ID. GoTrue resolves identity. The existing private tester list and current
OWNER/GM membership admit the solo campaign owner. The Edge service runs the
versioned rules; SQL independently checks the mechanical transition, witness
roster, typed relationship changes, promise lifecycle, bounded recall and NPC
execution. Authenticated clients cannot call these RPCs or write private state. Restrictive
write policies also close the enrolled campaigns’ legacy agenda, session, clock,
stat, quest, ruleset and NPC write surfaces while retaining member reads.

Mara and Ivo begin at the Gatehouse; Sera begins at the archive. Ivo can observe a
promise without gaining its target's trust. Sera cannot remember a remote act.
Only handing over a real supply fulfils the supply promise. Explicit refusal
breaks it. Sabotaging the warning lantern damages a real defence capability.
Helping Mara or repairing the lantern consumes a supply. NPC recall contains at
most six prior local outcomes; the immutable SQL source retains the full record.
A new attempt preserves character memories and relationships and any open promise.

NPC execution is bounded to the authored rules. Trust of at least three and a
working warning lantern allow Mara to open the archive shortcut. Negative trust
produces refusal. The player's route changes only after the corresponding source
and NPC action log commit. No recalled text, model output or browser-proposed
intent can execute a command. There are no model calls in this adventure.

## Evidence

Hosted GoTrue/Edge/PostgREST/PostgreSQL acceptance passed: authenticated owner and
role isolation; spectator/outsider/CORS and direct-write denial; help/harm;
fulfilled and broken promises; observer/absent distinction; executed shortcut;
concurrent ordering; exact current and historical retries; full victory, defeat,
restart and saved recovery. The first two turns produced exactly four memory
rows for two local witnesses, with zero rows from the legacy projection.

CI extends the existing disposable Auth stack rather than inventing identity.
`narrative-auth-verification.mjs` runs the same hosted acceptance there.
`narrative-postgres-verification.mjs` deliberately submits an invalid supply
transfer after projection has begun and requires a complete transaction rollback;
it also tests revocation, forged uncommitted transcript, concurrent writes and
exact restoration of source-linked transcript and state.
`narrative-browser-verification.mjs` uses the original interface at 320, 390 and
1360 pixels with real Auth, Edge, SQL, reload, memory and executed-route checks.
Final CI and deployment identities are recorded in the PR after execution.

## Cleanup and recovery

Removed two unused narrator variables. Replaced duplicated request-body readers
with a shared bounded UTF-8 reader, retaining the established streaming limits.
The old fixture documentation now points here and clearly identifies its scope.
Historical migrations, legacy campaign records and useful baseline fixtures are
retained. Deleting them would lose recovery and regression evidence.

The existing hourly retention job now also covers enrolled narrative campaigns.
Its anonymous-identity cleanup still requires no remaining owned campaigns.
Disable the branch-scoped staging feature switch and redeploy to hide both saved
experiences; expire the tester list for immediate API denial. Do not restore the
broad trigger for enrolled campaigns while the new writer runs. Preserve the
registry and source rows; use the independent dump/restore rehearsal for recovery.
The public database and its deployed GM function remain unchanged.

## Independent player acceptance: not completed

The deterministic comparison uses the actual existing `deriveNpcIntent` agenda
baseline with identical initial state and four predeclared histories: help,
harm, promise kept and promise broken. It reports typed trust, observer trust,
absent memory, NPC intent and the actual shortcut result. These software checks
cannot establish player-rated continuity or general intelligence.

Before public cutover, recruit eight independent testers and randomize
which matched history they see first. Ask them to identify who witnessed each
act and why Mara opened or refused the shortcut, then rate consistency and
agency from 1–5 without seeing baseline/candidate labels. Require at least seven
of eight to identify both witness scope and the route consequence correctly,
and a median of at least four on each rating. Record every failure, timing and
uncertainty; publish only anonymous aggregates. Participants so far: zero.
Issue #92 remains open for this acceptance and any expansion beyond the fixed
adventure. Public saved play and production trigger cutover remain separate.
