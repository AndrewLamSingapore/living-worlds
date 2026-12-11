"""Offline counterfactual Ashen Gate replay; never hosted game authority."""
import hashlib
import importlib.util
import json
from pathlib import Path

# Reuse the existing Python mirror, rather than duplicate gameplay rules.
_spec = importlib.util.spec_from_file_location(
    "portable_tabletop", Path(__file__).with_name("portable-tabletop.py"))
_rules = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_rules)


def _digest(value):
    raw = json.dumps(value, sort_keys=True, separators=(",", ":"),
                     ensure_ascii=True, allow_nan=False).encode("ascii")
    return hashlib.sha256(raw).hexdigest()


def compare_forks(prefix, alternatives):
    """Replay independent branches from one validated, public seed-17 prefix.

    An invalid suffix is rejected in full. No state from a failed suffix is
    returned and no caller-supplied snapshot is accepted.
    """
    if not isinstance(prefix, list) or len(prefix) > 256:
        raise ValueError("invalid_prefix")
    if not isinstance(alternatives, dict) or not 2 <= len(alternatives) <= 8:
        raise ValueError("expected_two_to_eight_branches")
    for name, actions in alternatives.items():
        if (not isinstance(name, str) or not name.strip() or len(name) > 80
                or not isinstance(actions, list) or len(prefix)+len(actions) > 256):
            raise ValueError("invalid_branch")
    shared = _rules.replay({"version": 1, "actions": prefix})["state"]
    rows = []
    # Replay from genesis for each branch: no mutable state is shared.
    for name, actions in sorted(alternatives.items()):
        journal = {"version": 1, "actions": prefix + actions}
        try:
            state = _rules.replay(journal)["state"]
        except ValueError as exc:
            rows.append({"id": name, "status": "rejected", "reason": str(exc)})
            continue
        fields = ("location", "day", "health", "actionPoints", "status",
                  "outcome", "objectives", "events", "attempt", "revision")
        rows.append({"id": name, "status": "replayed",
                     "journal_sha256": _digest(journal),
                     "state_sha256": _digest(state),
                     "outcome": {k: state[k] for k in fields}})
    return {"synthetic_practice_only": True, "prefix_actions": len(prefix),
            "prefix_sha256": _digest({"version": 1, "actions": prefix}),
            "shared_state_sha256": _digest(shared), "branches": rows,
            "limitations": "Deterministic practice rules only. Hashes are not signatures, "
                           "trusted timestamps or proof of hosted campaign state. "
                           "No causal inference about the real world or autonomous play."}
