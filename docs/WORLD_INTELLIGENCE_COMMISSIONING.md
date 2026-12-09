# Persistent World Intelligence — commissioning register

**Evidence cutoff: 9 December 2026; merged source baseline `23cc5f2a84f9facf86cab5368b78bdb978556e4a`.** This is a dated engineering register, not a live service health statement. The current [commissioning issue #92](https://github.com/AndrewLamSingapore/living-worlds/issues/92) remains open.

## Product direction

Living Worlds is an independent persistent-world simulation prototype, with narrative RPG and tabletop as its first applications. The target is a sovereign computational world simulator whose characters maintain distinct histories, perceive only eligible events, exchange sourced claims, and make rule-constrained decisions. The existing repository, game rules, database and deployment remain the owning authority; optional ORQEVIA discovery and evidence exchange are not required runtime dependencies. No extra gateway or repository split is planned.

## Merged source and qualification evidence

| Slice | Evidence | Boundary |
| --- | --- | --- |
| Witnessed memory and continuity | [#105](https://github.com/AndrewLamSingapore/living-worlds/pull/105), [#108](https://github.com/AndrewLamSingapore/living-worlds/pull/108) | Synthetic matched histories and restored receipts |
| Atomic committed-outcome source | [#109](https://github.com/AndrewLamSingapore/living-worlds/pull/109), [#111](https://github.com/AndrewLamSingapore/living-worlds/pull/111) | Disposable canonical-schema transaction and rollback fixtures |
| Witness-scoped projection | [#112](https://github.com/AndrewLamSingapore/living-worlds/pull/112) | Disposable NPC memory and relationship projection, replay and restore; live legacy trigger unchanged |
| Perception, knowledge, decisions | [#113](https://github.com/AndrewLamSingapore/living-worlds/pull/113), [#114](https://github.com/AndrewLamSingapore/living-worlds/pull/114), [#115](https://github.com/AndrewLamSingapore/living-worlds/pull/115) | Synthetic sensory boundaries, bounded provenance, permitted recommendations; not actual NPC execution |
| Faction evolution | [#116](https://github.com/AndrewLamSingapore/living-worlds/pull/116) | Synthetic clock, upkeep, production, mutually permitted trade and cooperation |
| Unified simulation | [#117](https://github.com/AndrewLamSingapore/living-worlds/pull/117), [quality run 48289841304](https://github.com/AndrewLamSingapore/living-worlds/actions/runs/48289841304) | Matched histories at 100, 1,000 and 10,000 quiet-world ticks after one interaction; not continuous complex gameplay |
| Ashen intelligence practice | [#118](https://github.com/AndrewLamSingapore/living-worlds/pull/118) | Local CLI; 64 active turns, journal replay, bounded trust |
| Local browser practice | [#119](https://github.com/AndrewLamSingapore/living-worlds/pull/119), [quality run 48292051217](https://github.com/AndrewLamSingapore/living-worlds/actions/runs/48292051217) | Chromium 320/390/1360px, reload, invalid journal preservation and reset; no server writes |
| Private database journal | [#120](https://github.com/AndrewLamSingapore/living-worlds/pull/120), [quality run 48292450411](https://github.com/AndrewLamSingapore/living-worlds/actions/runs/48292450411) | Disposable PostgreSQL locking, owner/GM checks, immutable command prefix, request replay and recovery; trusted fixture service validates feasibility |
| Retired cinematic RPC privileges | [#106](https://github.com/AndrewLamSingapore/living-worlds/pull/106), [#107](https://github.com/AndrewLamSingapore/living-worlds/pull/107) | Exact revocation/rollback SQL rehearsed; no live revocation |

All rows above are isolated candidate qualifications, not evidence of production commissioning. Inspect exact commits and workflow results in the linked records. The authenticated service [#121](https://github.com/AndrewLamSingapore/living-worlds/pull/121) is a subsequent candidate; inspect its current status rather than inferring acceptance from this baseline.

## Reproduce locally

Use Node 24. Run `npm ci && npm test` for the standard suite. Run `npm run practice:ashen` for the CLI, or `npm run dev:tabletop` and visit `http://127.0.0.1:8766/_dev/ashen-practice` for the loopback-only browser demonstration. The independent Ashen intelligence practice is distinct from the original hosted narrative campaign and The Broken Seal tabletop scenario. Its fixed aid/harm/wait/report vocabulary, 64-turn local journal and synthetic factions are deliberately bounded. Local storage is device/origin-specific and has only best-effort multi-tab conflict detection; it is not an authoritative campaign save. NPC recommendations are not automatically executed. The development route is not a new public hosted route.

The existing disposable schema-recovery and Auth/Edge suites remain the qualification infrastructure. No production URL, credentials, linked project, or migration history rewrite is required.

## Vertical commissioning sequence

1. Qualify the authenticated service against actual local GoTrue identities, private journal operations, exact request replay, forbidden client fields, outsider/spectator denial and role revocation at commit.
2. Join a secured disposable Supabase Edge endpoint to server-only database adapters; test bounded HTTP request bodies, JWT validation, origin policy, actor/request/revision scope, stale conflicts, direct client RPC denial and sanitized errors. No client-supplied world snapshots.
3. Exercise actual Chromium to Auth to Edge to database, reload from authoritative state, concurrency and retry, identity isolation and recovery. Keep the existing local practice available and separate.
4. Implement actual rule-validated NPC action execution and authoritative historical scene/outcome binding; preserve existing quest/combat and NPC trigger behavior until a reviewed no-double-counting cutover. Expand active-world endurance and measure player comprehension/agency with matched scenarios; quiet-tick fixtures are insufficient.
5. Commission The Ashen Gate as the first flagship narrative world, only after integration, recovery, narrative quality and independent acceptance. Do not claim commercial demand or cross-device guest continuity without evidence.
6. Obtain explicit independent hosted staging approval (region, cost, retention, tester access and protected preview) using [P4H](TABLETOP_P4H_PRIVATE_STAGING_PREP.md). No reuse of production or other portfolio databases. Production release requires separate approval and live checks; Vercel manual deployment remains deferred pending quota reset.

## Production boundary

The last read-only control-plane baseline documented in [the original qualification record](WORLD_INTELLIGENCE_QUALIFICATION_20261209.md) was revision `8858d6a8` on 9 December. This register does not recheck the live alias. Hosted migrations, Edge release, staging resources and legacy NPC trigger cutover are not performed by the source work above. No additional paid infrastructure is requested. The existing narrative guest preview and browser-only tabletop practice remain separate from this new simulation path.
