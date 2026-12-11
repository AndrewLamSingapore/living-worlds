[![LIVING WORLDS — A world that remembers your choices.](docs/repository-banner.svg)](https://living-worlds-andrew-lam-singapore.vercel.app/)

# Living Worlds

> 简体中文：[README.zh-CN.md](README.zh-CN.md)

## First-time visitor

Living Worlds explores interactive storytelling in which a player's choices affect game state. Start with browser tabletop practice to understand the rules and the difference between device-local and hosted play.

[Open Living Worlds](https://living-worlds-andrew-lam-singapore.vercel.app/) · [Try tabletop practice](https://living-worlds-andrew-lam-singapore.vercel.app/tabletop/practice) · [Fresh installation](docs/FRESH_INSTALL.md)

**What is established:** This is a prototype; device-local practice is distinct from server-authoritative campaigns, commercial adoption and validated outcomes.

[Browse the complete portfolio](https://github.com/AndrewLamSingapore#selected-projects).


[**Open Living Worlds ↗**](https://living-worlds-andrew-lam-singapore.vercel.app/) · [**Discuss this project**](https://authority-engine-app.vercel.app/contact?source=living-worlds) · [**Meet Andrew Lam**](https://authority-engine-app.vercel.app/about)

An independent working prototype of an AI-assisted persistent role-playing platform. Commercial adoption and outcomes are not asserted.

This product implements Shared Design Language v1 concepts independently. It owns its runtime, database, secrets and deployment. Optional portfolio event exchange and public navigation connect it to the wider work without transferring game authority.

## Persistent World Intelligence — development track

Living Worlds is developing a sovereign computational world simulator, with RPG and tabletop gameplay as its first applications. The merged synthetic simulation combines witness-specific memory, perception, sourced knowledge, constrained character decisions and faction progression. Its matched histories passed 10,000 quiet-world ticks after one initial interaction. The separate Ashen intelligence practice supports 64 active turns, deterministic journal replay and locally tested mobile/desktop browser play. The private database journal has passed disposable concurrency and restore tests.

**Try locally:** `npm run practice:ashen`, or `npm run dev:tabletop` and open `http://127.0.0.1:8766/_dev/ashen-practice`. This is not the hosted Ashen Gate narrative campaign. NPC recommendations do not execute automatically, and live campaign integration is not commissioned.

[Commissioning register and evidence](docs/WORLD_INTELLIGENCE_COMMISSIONING.md) · [Open commissioning gate #92](https://github.com/AndrewLamSingapore/living-worlds/issues/92). Next: authenticated browser-to-Edge-to-database acceptance, actual NPC action execution, flagship-world integration and independently approved protected staging. Source and live deployment remain separate.

## Independent device-local tabletop practice

The existing no-save practice remains unchanged. An explicit [device-local practice mode](https://living-worlds-andrew-lam-singapore.vercel.app/tabletop/practice?save=local) records a bounded journal of validated actions and reconstructs game state using the owning deterministic rules. No model inference, account, hosted game API or database is required. This is a device-only teaching adventure, not a server-authoritative campaign or competitive record. Use one tab; clearing browser storage or explicitly clearing the journal deletes progress. The journal allows 256 actions and rejects malformed or incompatible data rather than silently restoring it. Run `npm run dev:tabletop` and open `http://127.0.0.1:8766/tabletop/practice?save=local`; verify with `node --test tests/tabletop-saved-practice.test.mjs`. Source and deployment acceptance remain separate.

## Independent intelligence replacement

Narration now runs the existing deterministic rule-based narrator unconditionally; ambient provider keys cannot activate an external model. The historical video API retires new generation and polling, preserving only authorized historical metadata. The existing browser-prepared cinematic experience (`cinematics.js`) supplies the active animation. Authentication, campaign membership, quota and database persistence remain required for hosted campaigns. Device-local tabletop remains database-free. This is not a claim of generative-model-equivalent narrative or video quality. Historical provider code remains in Git history. Source and deployed behavior must be qualified separately; see the dated production evidence below.

## Public verification pathway

[Portfolio public Trust Centre](https://authority-engine-app.vercel.app/about#trust) · [Dated public browser audit history](https://github.com/AndrewLamSingapore/authority-engine/actions/workflows/live-public-browser-evidence.yml) · [Ecosystem evidence profile](https://github.com/AndrewLamSingapore).

Authority Engine's live browser evidence pipeline captures its public production surface using Chromium and WebKit. Its permanent navigation and recurring checks are tracked in [PR #181](https://github.com/AndrewLamSingapore/authority-engine/pull/181). These links are a shared discovery pathway, not a claim that this repository's latest deployed revision was tested by that pipeline. Inspect the owning project's source, current CI and deployment separately. No private data, runtime authority or product ownership is transferred.

## How it works — public engine and evidence

**Narrative RPG and tabletop practice — campaign memory design, deterministic game rules and bounded creative assistance.**

**Decision/data flow:** Player choice → action envelope and policy → bounded reasoning or deterministic rules → state update → verification and narrative; browser tabletop practice is separate.

**Inspect the implementation:** [Architecture](#architecture), [verification](#reproducible-verification-and-remaining-gates), [fresh installation](docs/FRESH_INSTALL.md).

**Reproduce and understand the limits:** Use a disposable campaign. Guest continuity is browser-bound; original tabletop board is read-only; separate browser practice is unsaved by default, with explicit device-local journal saving available. Hosted saved tabletop and competitive workers are not established.

[Public CI history](https://github.com/AndrewLamSingapore/living-worlds/actions). Source, automated checks, live deployment and independently verified outcomes are separate. Public logic is inspectable; private records, credentials and runtime contents remain protected. AI-assisted development is not a claim of unaided authorship.

## Start here

| You want to… | Go to |
| --- | --- |
| Explore the prototype | [Living Worlds](https://living-worlds-andrew-lam-singapore.vercel.app/), [browser-only tabletop practice](https://living-worlds-andrew-lam-singapore.vercel.app/tabletop/practice), and [guest-preview limits](#current-release) |
| Run or inspect the source | [Architecture](#architecture), [verification](#reproducible-verification-and-remaining-gates) and [fresh installation](docs/FRESH_INSTALL.md) |
| Discuss or report a problem | [Issues](https://github.com/AndrewLamSingapore/living-worlds/issues) and [Discussions](https://github.com/AndrewLamSingapore/living-worlds/discussions) · [Wiki](https://github.com/AndrewLamSingapore/living-worlds/wiki); include reproduction steps without credentials or private campaign data |

[Browse the project and source directory](https://github.com/AndrewLamSingapore/AndrewLamSingapore#selected-work) · [About Andrew](https://authority-engine-app.vercel.app/about)

## Connected work

[**Explore ORQEVIA**](https://authority-engine-app.vercel.app/orqevia) · [**Meet Andrew**](https://authority-engine-app.vercel.app/about) · [**Start a conversation**](https://authority-engine-app.vercel.app/contact?source=living-worlds&intent=collaboration)

ORQEVIA’s public walkthrough connects this project to Andrew’s wider work. Public navigation and enquiries do not merge accounts, data or runtime authority. Each product owns its source and domain records. Current operation requires its own deployment and runtime evidence; this README describes source capabilities.

## Product thesis

A persistent AI-native role-playing universe where the world remembers what the player did and consequences propagate through campaign state.

## Planned Tabletop Mode

An original tabletop adventure, **Ashen Gate — The Broken Seal**, is in staged
development. Its first target is a solo six-region board with twelve original
skill cards, three quest objectives, server-checked turns and reload-safe state.
The existing narrative game and all player data remain independent. A separate
**browser-only practice adventure** now supports moves, cards, day changes,
victory/defeat and restart. It uses the same deterministic scenario rules with
no login, network action, persistence or access to real campaigns; **the
server-authoritative saved Tabletop Mode is not yet publicly playable.**
The practice action-guidance candidate previews a selected move or card using the
same deterministic rules without committing a turn; it shows remaining action
points or the exact rule refusal and keeps state snapshots detached. Source
changes require separate release validation.

Implemented development slices: the server-ready pure rules and original
scenario content (P1), followed by a read-only, responsive interface preview
at [`/tabletop/`](tabletop/index.html) (P2). Its read-only preview shows six
rule-verified sample checkpoints, map inspection, and card descriptions. It
does not accept live actions or save data. Its distinct
[`/tabletop/practice`](https://living-worlds-andrew-lam-singapore.vercel.app/tabletop/practice)
route is a disposable client-only game, not an authenticated P4 release. P3 adds **source-only** authenticated
action orchestration, an additive session/event/private-state migration, atomic
revision-checked saves and idempotent replay receipts. **The P3 migration and Edge
Function have not been applied or deployed**. P4A/B adds a **localhost-only playable
development loop** using the same rules and action protocol: movement, card play,
day transitions, victory/defeat, idempotent retries and reload recovery. This
does not authenticate real guests or use hosted Postgres. P4C adds the **source-only,
preview-gated staging browser integration**: guest sign-in, a dedicated tabletop
campaign, owner-scoped session discovery, authenticated requests and recovery.
No independent staging Supabase project has been commissioned, so live guest play
and the release gate remain future work.

See the [Tabletop Mode implementation blueprint](docs/TABLETOP_IMPLEMENTATION_BLUEPRINT.md)
for architecture and milestones, and [P3 security and staging gate](docs/TABLETOP_P3_SECURITY.md)
for the deployment contract and remaining live acceptance checks.

To run the isolated game locally, follow the [P4 localhost playtest guide](docs/TABLETOP_LOCAL_PLAYTEST.md).
For the preview-only authenticated wiring and its commissioning requirements, see
the [P4C staging handoff](docs/TABLETOP_P4C_STAGING_HANDOFF.md).
The [P4D disposable PostgreSQL gate](docs/TABLETOP_P4D_POSTGRES_GATE.md)
adds real SQL/RLS/concurrent-commit and restore assertions to the existing
isolated CI recovery job; it does not claim real Supabase Auth or hosted play.
The [P4E isolated Auth/Edge gate](docs/TABLETOP_P4E_AUTH_EDGE_GATE.md) uses
a disposable local Supabase stack to exercise real anonymous JWTs, PostgREST
access control and the Deno turn endpoint.
The [P4F browser gate](docs/TABLETOP_P4F_BROWSER_GATE.md) adds real desktop,
390px and 320px Chrome gameplay/reload/keyboard/touch tests on disposable
localhost-only sessions; hosted browser-to-Edge acceptance remains separate.
The [P4G joined browser/Auth/Edge gate](docs/TABLETOP_P4G_BROWSER_AUTH_GATE.md)
drives the original tabletop interface in real Chrome through guest GoTrue,
PostgREST and the Edge action into a fresh disposable SQL database, then reloads
server-persisted state. It does not commission hosted staging or public play.
The [P4H private staging preparation](docs/TABLETOP_P4H_PRIVATE_STAGING_PREP.md)
locks staged gameplay to one explicit protected preview branch and a new
independent Supabase project reference, with an offline preflight and hosted
acceptance checklist. Hosted commissioning and feature activation remain off.

The [29 November refresh and retirement audit](docs/LIVING_WORLDS_REFRESH_AUDIT_20261129.md)
records the canonical product identity, retired public media, preserved compatibility
contracts, live security advisor observations and remaining staging decisions.

## Architecture

- GM Reasoner: authoritative game mechanics with deterministic rule-based narration on the current narration endpoint; external model inference is disabled on that path.
- Cinematic experience: prepared browser animation; the historical provider video endpoint no longer starts or polls jobs and exposes only authorized historical metadata.
- Campaign memory: episodic, semantic, decisions, quests and quest graph.
- Living entities: player-owned PCs, autonomous NPCs, factions and items.
- Game Systems v2: multiplayer roles/invites, world clock, rulesets, inventory/equipment, health and deterministic combat.
- Competitive AI primitives: tested deterministic FSM, telemetry, Elo/ranking and risk libraries plus database contracts. Reachable match execution, matchmaking and asynchronous rating/risk workers are not yet demonstrated by this application.
- Competitive integration contract: Living Characters and the Game Master must remain outside any future authoritative competitive hot path.
- Stable Spine: Action Envelope -> classification -> policy -> execution -> verification -> audit.
- Policy states: AUTO, BOUNDED_AUTO, GATED, PROHIBITED.
- Consequential external actions remain gated.
- Dedicated Supabase project with campaign isolation, RLS, server-authoritative game actions and JWT-enforced Edge Functions.
- Temporary public guest preview uses Supabase anonymous identities: no email/password login, while each guest remains isolated by `auth.uid()` ownership and membership policies.

## Infrastructure

Dedicated Supabase project: `vtrfgckzpjgtmqsnumur` (Singapore).

Production web application: `living-worlds-andrew-lam-singapore.vercel.app`.
Production deployment source: `main`.

The repository intentionally contains no service-role keys or private secrets.

## Current release

**Game Systems v2 — temporary public guest preview.** Visitors enter with an isolated anonymous identity and can create private campaigns without an email/password login. Guest continuity is browser-bound; clearing browser storage or changing devices can remove access. The temporary mode intentionally produces Supabase anonymous-access advisor warnings, while ownership and campaign-membership predicates remain enforced.

**Production baseline verified 29 November 2026:** the canonical Vercel production deployment and `GET /`, `/tabletop/` and `/api/health` returned healthy HTTP responses at `main` `ceb6696`. The narrative guest preview is live; the existing `/tabletop/` route remains inspection-only. The separate practice route is not a hosted saved session. The live database still lacks tabletop session tables and the `tabletop-action` Edge Function. The [production deployment record and next release gates](docs/PRODUCTION_DEPLOYMENT_STATUS_20261129.md) distinguish these observed facts from the remaining hosted staging and production acceptance requirements.


## Status and evidence

> Current ORQEVIA source: [ORQEVIA-CURRENT-STATE.md](https://github.com/AndrewLamSingapore/orqevia/blob/main/ORQEVIA-CURRENT-STATE.md), reached through the portfolio pointer [STATUS.md](https://github.com/AndrewLamSingapore/orqevia/blob/main/STATUS.md). Each product owns its source, configuration, contracts and domain records. The [operational manifest](https://github.com/AndrewLamSingapore/orqevia/blob/main/governance/operational-manifest.json) is a dated historical reference. Source, CI, deployment and runtime acceptance are separate evidence.

The [ORQEVIA technical-interface retirement register](docs/ORQEVIA_LEGACY_CONTRACT_RETIREMENT.md) identifies deprecated wire aliases, the canonical portfolio-contract 3.0.0 consumer pin, and the staged checks required before any live SQL or credential retirement.


## Reproducible verification and remaining gates

The open character-intelligence commissioning gate is [Issue #92](https://github.com/AndrewLamSingapore/living-worlds/issues/92). See the [commissioning register](docs/WORLD_INTELLIGENCE_COMMISSIONING.md) for merged candidate evidence and remaining end-to-end gates, and the [original qualification record](docs/WORLD_INTELLIGENCE_QUALIFICATION_20261209.md) for the dated audit baseline. Synthetic tests are not evidence of hosted NPC integration or autonomous execution.

`npm ci && npm test` verifies the local candidate. `npm run test:schema-recovery`
verifies real PostgreSQL/pgvector replay, isolation and dump/restore in a disposable
offline container; see [DATABASE_RECOVERY.md](docs/DATABASE_RECOVERY.md) for the
pinned image and historical migration collision. It does not deploy services or
repair production migration history.

The [21 October engineering audit](docs/SOVEREIGNTY_AUDIT_20261021.md) classifies
this product as **PARTIALLY COMPLETE**. Candidate credential, schema recovery and
optional-relay repairs passed local tests. Actual deployed guest gameplay,
production recovery and the competitive integrations remain separate unpassed
gates. The production health endpoint checks configuration only.

Independent empty database commissioning uses the deterministic staged CLI path in [FRESH_INSTALL.md](docs/FRESH_INSTALL.md). Existing installations retain their original ledger; no production reset or history rewrite is required.

## Campaign visual

Repository advertising creative, generated through the bounded Higgsfield
campaign (batch 2026-10-22, zero retries, under the US$0.03 cap):

![Living Worlds campaign visual](docs/ads/ad-1600x900.png)

## Cinematic experience standard

[Shared Authority cinematic design standard](https://github.com/AndrewLamSingapore/authority-engine/blob/main/docs/CINEMATIC-STANDARD.md) · [Cinematic showcase source](https://github.com/AndrewLamSingapore/authority-engine/blob/main/src/pages/CinematicShowcase.jsx).

The three illustrated opening worlds and cropped character portraits are reference implementations: [artwork](assets/worlds), [character identity mapping](experience.js), [cinematic sequence](cinematics.js), and [atmosphere styles](atmosphere.css). The [August 31 cast release](https://github.com/AndrewLamSingapore/living-worlds/pull/11) precedes the separate October 22 Higgsfield advertising artwork. The current browser-driven 7.6-second sequence uses prepared images and deterministic animation; provider-backed video generation is retired; historical metadata is separate from this sequence. Retain narrative and game-state authority independently of visual effects.

<!-- portfolio-cinematic-alignment-20261202 -->
## The wider journey — from experience to possibility

Interactive narrative and browser-only tabletop practice, with saved tabletop release gates preserved. This is one chapter in Andrew Lam's wider work connecting operations experience, applied AI, scientific curiosity and ongoing cloud engineering learning.

[Follow the cinematic journey](https://authority-engine-app.vercel.app/cinematic) · [Inspect operating evidence](https://authority-engine-app.vercel.app/evidence) · [Explore the complete GitHub portfolio](https://github.com/AndrewLamSingapore) · [Connect on LinkedIn](https://www.linkedin.com/in/lam-teck-sing-andrew-79886719/)

Sky Tablet's Project Genesis and Authority Engine's updated cinematic journey have been merged in source; deployment and independent acceptance remain separate. Each product retains ownership of its source, data, runtime and release gates. No new private integration, commercial availability or verified outcome is implied by this narrative alignment.
<!-- /portfolio-cinematic-alignment-20261202 -->

## 中文桌游练习 · Chinese practice adventure

The separate `tabletop/practice-zh.html` candidate presents the original six regions, five card types, objectives and committed rules in Simplified Chinese. Temporary mode is default; `?save=local` explicitly opts into the same bounded device journal as English practice. No network inference or hosted campaign access. Automated terminology/rule tests are added; the new board still requires actual browser, keyboard, screen-reader and physical-device acceptance. No production deployment is requested.

## Independent Python practice replay / 独立 Python 桌游回放

The standalone script accepts the exact version-1 device practice action journal from stdin, replays the original curated seed 17 and returns JSON containing the entire derived state and actions. It does not trust imported snapshots, change the browser save, connect to a hosted campaign, or write a file. Run with Python 3.10+ and no dependencies:

```sh
python -I -S scripts/portable-tabletop.py < practice-journal.json
node --test tests/portable-tabletop.test.mjs
``

A journal is shaped as `{"version":1,"actions":[{"type":"MOVE","destination":"lantern-market"}]}`. No credentials or private records are needed. Cross-runtime tests compare all state fields, history, shuffle order, victory, defeat, restart, and invalid journals against the owning JS engine. Node is required only for parity tests. This is a separate replay utility, not a new rules authority or interactive Python game. The portable reader deliberately rejects duplicate JSON keys and imposes a UTF-8 byte limit; it may reject malformed inputs the browser tolerates. No physical-device or live campaign qualification is implied.

中文：独立回放本地练习行动记录，保留原版规则、随机种子及胜负判断。不联网、不调用模型、不修改存档。不是多人战役服务。


## Technical interview and independent reproduction

[Technical assessment, reproduction exercise and reviewer criteria](TECHNICAL_ASSESSMENT.md). Independent execution and interview results are not yet certified.
