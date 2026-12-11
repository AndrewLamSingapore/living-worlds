# Python-owned offline world core

Run from the repository root with Python 3.10+; no network or additional packages required.

```sh
python -m world_core < request.json
```

Example request:

```json
{"synthetic_only":true,"operation":"simulation","spec":{"seed":"demo","iterations":100,"baseline":10,"volatility":2}}
```

Other operations: `replay` with a version-1 bounded action journal; `compare-forks` with a shared prefix and two to eight named action suffixes. The existing standalone scripts remain compatibility entrypoints. The package contains the single Python implementation of each algorithm, not duplicate copies.

The output is synthetic and non-authoritative. No hosted campaign state, external inference, database, persistence or player authority is involved. Existing hosted and browser JavaScript interfaces remain unchanged. Verification includes the existing cross-language journal/simulation parity tests, counterfactual tests and new CLI tests.
