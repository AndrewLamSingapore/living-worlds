# Counterfactual practice replay — candidate

The existing portable Python tabletop mirror replays one public seed-17 journal. This offline analysis extends that mirror without replacing its transition rules: validate one shared action prefix, then independently replay each of two to eight named alternative suffixes from genesis. Each complete journal is bounded to 256 actions. The result includes the shared-state digest, independent final-state and journal digests, selected outcome fields, and explicit rejection of invalid branches without partial state.

Example from repository root:

```sh
PYTHONPATH=scripts python3 -c 'from counterfactual_replay import compare_forks; import json; print(json.dumps(compare_forks([{"type":"MOVE","destination":"lantern-market"}], {"tower":[{"type":"MOVE","destination":"watchtower"}],"grove":[{"type":"MOVE","destination":"whisper-grove"}]}),indent=2))'
python3 -m unittest discover -s scripts -p test_counterfactual_replay.py -v
```

The two fictional decisions have different consequences under the same deterministic world rules. Identical branches must produce identical digests; malformed or impossible actions must never masquerade as committed outcomes. Hashing uses this Python laboratory's sorted JSON format, not an authenticated cross-language receipt standard. No signed proof, trusted timestamp, hosted authority, memory persistence, player data, external inference or production deployment is provided.

Next qualification: preregister held-out branching journals, compare complete replay states with the owning JavaScript rules, test restart and cross-branch isolation, and separately qualify any hosted authorization and atomic persistence. This complements rather than changes the existing authenticated service and character-memory candidates. See [estate outcome validation #82](https://github.com/AndrewLamSingapore/AndrewLamSingapore/issues/82).
