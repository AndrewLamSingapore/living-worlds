# World intelligence qualification — 9 December 2026

This is an incremental qualification of the existing Living Worlds architecture, not a new service, API gateway, engine repository, or production release. The owning game rules and committed state remain authoritative. ORQEVIA interoperability remains optional.

## Evidence baseline

At the read-only review on 9 December, GitHub main and Vercel production identified revision `8858d6a8ea3ffd80f3d6e5f7e0f0f641eb712b55`. GitHub reported successful Living Worlds Quality, STATUS consistency and mirror workflows for that revision. Supabase production was active; join-campaign, gm-turn and game-action were deployed with JWT verification enabled. The tabletop-action endpoint was absent. This is a dated control-plane observation, not a new gameplay acceptance result. The candidate's own CI must pass separately.

The 1 December retirement migration has removed anonymous and authenticated EXECUTE on the historical PRIME report ingestion function, according to read-only privilege metadata. The current advisor reports five remaining authenticated-callable SECURITY DEFINER functions, six RLS-enabled tables without policies, 34 anonymous-sign-in policy observations and one password-protection warning. These are review items, not proven vulnerabilities. Do not disable guest sign-in or broaden grants to clear notices.

## P0 — retire obsolete privilege safely

The current cinematic API retires provider starts and polling. Historical migration definitions still expose reserve, retry and transition job RPCs to authenticated callers. Before revoking anything, reconcile current live definitions, effective role grants, all callers (including old clients), historical metadata read paths and rollback behavior. In a disposable database, prove the retired writes are denied while authorized historical metadata remains readable and outsiders cannot read it. Review prime_identity and admit_game_narration separately: active authentication/quota behavior must be preserved. Require a reviewed additive migration, restore rehearsal and explicit production release approval. No live privileges or data changed in this candidate.

## P1 — prove consequential character memory

Use the existing issue [#92](https://github.com/AndrewLamSingapore/living-worlds/issues/92), not a duplicate governance system. The matched synthetic fixtures in tests/character-adaptation.test.mjs test aid, harm, promises kept/broken and neutral effects with the same baseline NPC state. Assert witness-specific recall, expected typed relationship changes, permitted intent, serialization repeatability and no duplicate projection on replay. These are software invariants only; serialization is not hosted database recovery. Test results must be obtained from candidate CI; they are not presumed here.

Remaining gates: trusted server-owned committed receipts, historical witness roster, atomic identity/role/source/revision checks, cross-campaign denial, no double-counting against existing NPC triggers, rollback/restore and blinded player comprehension evaluation. Do not enable asserted real outcomes in the synthetic service or use recalled text as an instruction to act.

## Release decision

Protected independent staging is required before hosted character memory or saved tabletop commissioning. Obtain explicit approval for scope, cost, region, access and retention in accordance with the existing P4H checklist. Preserve existing production campaigns and migrations; no new resources, live resets or deployment requested by this candidate. Defer autonomous world clock expansion, API extraction and commercial positioning until the foundational acceptance is demonstrated.
