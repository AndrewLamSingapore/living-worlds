# Character-memory integration

The current private narrative implementation and remaining acceptance are in
[NARRATIVE_MEMORY_AUDIT_20261215.md](NARRATIVE_MEMORY_AUDIT_20261215.md).

The older `server/services/characterMemoryService.js` remains a synthetic,
reference-only fixture adapter used by regression tests. It is not the deployed
narrative endpoint. The deployed path is `narrative-action`, its shared versioned
rules and the `committed_narrative_memory` migrations. Existing unregistered
campaigns retain their legacy behavior; independent player acceptance remains open.
