# Technical assessment and independent reproduction

Repository: `living-worlds` · Prepared 2026-12-09 · AI-assisted documentation, source/README inspection only; no fresh execution or independent interview certified.

## Technical description

Narrative RPG and deterministic tabletop practice with separate guest continuity and hosted database boundaries. Fresh-install staging generates a deterministic baseline from pinned historical migrations.

## Source and architecture inspection

[Fresh installation guide](docs/FRESH_INSTALL.md); [package scripts](package.json); [tabletop rule tests](tests/tabletop-rules.test.mjs); [fresh database tests](tests/fresh-database.test.mjs).

Trace inputs, transformations, outputs, state ownership, dependency boundaries and error handling in the linked implementation. Review the owning README for broader architecture and deployment context.

## Clean-environment reproduction exercise

Use a fresh disposable checkout, no owner secrets or production data. Record OS, architecture, tool versions and exact commit before executing. Use the repository's documented tool versions, lockfiles and setup requirements; if unavailable, record the blocker rather than silently substituting.

```sh
git clone https://github.com/AndrewLamSingapore/living-worlds.git
cd living-worlds
git rev-parse HEAD
npm ci
npm run test:tabletop
node --test tests/fresh-database.test.mjs
# Node 22+; use a NEW disposable output directory
npm run stage:fresh-database -- ./fresh-review-output
```

Commands are proposed from existing documentation/manifests, not a report of commands executed by the author of this assessment. Record dependency versions, exit codes, test counts and actual outputs. Do not use live accounts or production services for destructive tests.

## Independent challenge and acceptance criteria

Run tabletop regressions and select one fixture to predict manually. Generate the fresh database baseline in two separate new directories, compare migration bytes and provenance hashes; repeated output should be deterministic. Explain why the historical duplicate 0004 migration fails and why original inputs are retained. Do not apply migrations to any database during this exercise.

Pass only the exercised scope if observations match expectations; otherwise record discrepancies and reproduce failures. Preserve sanitized logs or screenshots and link the tested revision.

## Technical interview (suggested 30–45 minutes)

1. How are deterministic rules distinguished from narrative generation?
2. Why is the duplicate migration version incompatible with the ordinary ledger?
3. What protection prevents staged generation from overwriting existing state?
4. What differs between guest browser persistence and hosted authenticated persistence?

Require a live source walkthrough and a small modification in a disposable checkout; rerun relevant tests and explain the result. Score each answer 0 (unsupported), 1 (partial), or 2 (accurate and evidenced). Record the live exercise separately as pass/fail/not attempted. Do not use an AI-generated answer as proof of personal competence.

## Evidence and limitations

No production DB changes, saved hosted tabletop acceptance or competitive worker claims; inspect local generation only.

[Public CI history](https://github.com/AndrewLamSingapore/living-worlds/actions) is separate from this assessment. Existing CI evidence must be tied to the exact tested revision. Owner self-test, AI-assisted review, independently reproduced code and independently assessed personal competency are distinct.

## Reviewer record (not yet completed)

| Field | Result |
| --- | --- |
| Reviewer and independence | Not recorded |
| Commit / OS / dependency versions | Not recorded |
| Commands / actual outcomes / artifact links | Not executed in this assessment |
| Reproduction verdict | Not assessed |
| Interview score / live modification | Not assessed |
| Authorship and AI assistance disclosure | Confirm with candidate and commit evidence |
| Discrepancies and follow-up | Not assessed |

