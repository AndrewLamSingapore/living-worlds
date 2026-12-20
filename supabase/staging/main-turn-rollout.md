# Main narrator transaction rollout

This is an opt-in mechanics path for existing main campaigns. It is enabled on the approved Singapore staging project (`wikcykvzeosaijizkakz`); production database and Edge functions are not changed by a source merge.

`gm-turn` authenticates the bearer token with GoTrue. Staging additionally requires the expiring private tester allowlist. The request may contain only a campaign, an action ID, an expected turn, and a client request ID. A service-only SQL function resolves the action from current inventory, stats, NPC placement and membership. It commits mechanics, transcript, clock, witnesses, memories, directed relationships and an exact receipt together. Narration and client-provided state cannot patch mechanics.

Supported actions include rest, approaching a local NPC, typed healing, item damage, promises/delivery and relationship-dependent supplies. The progression extension adds configured travel, two-character combat and typed quest completion with XP. See [the progression rules and rollout](main-progression-rollout.md). Healing requires a positive `inventory_items.state.heal_hp` value and is capped at 20. Character creation and rules editing remain unavailable in enrolled campaigns. Unenrolled production campaigns continue using their current backend.

## Existing campaign rehearsal

1. Create a synthetic existing campaign with a controlled living PC, stats, inventory, an earlier paired transcript, historical memories, known local/absent NPCs and an NPC whose location is unknown.
2. As an active owner or GM, send `{"campaign_id":"…","operation":"PLAN"}` to staging `gm-turn`. Review counts, source fingerprint, unknown locations, active combat and turn consistency.
3. Quiesce other writers for the campaign. Enroll with `operation: "ENROLL"` and the exact `expected_fingerprint`. A changed fingerprint, active combat, missing controlled stats, existing tabletop/authored narrative registration or inconsistent counters prevents enrollment.
4. Verify the historical transcript, memories, relationships and inventory remain byte-identical. Unknown locations remain unknown; no historical witness is invented.
5. Open the actual main app on the private staging deployment. Per-member `READ` supplies stable action IDs and current choices. Only active NPCs with a known matching scene appear as present.
6. Exercise a late SQL failure, concurrent turns, response loss, reload/retry, forged fields, cross-campaign access, spectator writes and membership revocation. Restore an independent full database dump and compare the committed source and projections.

The browser stores only the unresolved command, scoped by user and campaign. It retries that same command after a lost response. Authoritative state stays in Postgres. Exact receipts are checked after current membership, so revocation also prevents replay.

## Deployment and retention

Apply migrations through the management API and preserve the hosted ledger's assigned versions. Fresh commissioning uses the source CLI migration filenames. Deploy `gm-turn` and `game-action` only to the approved staging project. The former validates tokens inside its body; it does not rely on the legacy gateway JWT verifier. Local CI uses `MAIN_TURN_ATOMIC=true` on its disposable stack. No production flag is enabled.

Apply `main-turn-retention-upgrade.sql` to extend the existing hourly retention job to migrated campaigns and synthetic rehearsals. Access expires after seven days. The cleanup removes expired synthetic campaigns and anonymous testers with no other owned campaigns. There is no new paid service or scheduled job. This file is the canonical staging retention upgrade for tabletop, narrative and main-turn campaigns. The formerly identical narrative-retention-upgrade.sql is preserved in Git history (ab65ad364c2fdcc57e5645a208f3cd9f850b8738); use the canonical file for future staging setup. Do not replay or rename already applied ledger entries.

A production rollout requires passing the joined SQL/Auth/browser gates, a migration rehearsal on a copy of the intended campaign, a tested backup and separate production cutover authorization. Do not enroll live campaigns merely because source CI passes.

## Staging ledger mapping

| Source migration | Hosted version |
| --- | --- |
| 20261215112547_main_narrator_transactions.sql | 20261215112925 |
| 20261215113440_main_turn_write_isolation.sql | 20261215113542 |
| 20261215113725_main_turn_catalog_scene.sql | 20261215113749 |
| 20261215113804_main_turn_member_view.sql | 20261215113903 |
| main-turn-retention-upgrade.sql (staging setup) | 20261215120936 |
| 20261215121247_main_turn_typed_healing.sql | 20261215121311 |
| 20261215121630_main_turn_preserve_narrative_guard.sql | 20261215121647 |
| 20261215121818_main_turn_readable_transcript.sql | 20261215121846 |

These are separate existing ledger identities; do not relabel applied migrations.
