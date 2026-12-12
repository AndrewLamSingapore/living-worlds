"""Run bounded offline Living Worlds computations using one JSON request."""
import argparse
import json
import sys

from . import replay, simulate, compare_forks
from .tabletop import unique_object


def reject_constant(value):
    raise ValueError("Non-finite JSON number")


def execute(request):
    if not isinstance(request, dict) or request.get("synthetic_only") is not True:
        raise ValueError("Explicit synthetic_only=true required")
    operation = request.get("operation")
    if operation == "replay" and set(request) == {"synthetic_only", "operation", "journal"}:
        result = replay(request["journal"])
    elif operation == "simulation" and set(request) == {"synthetic_only", "operation", "spec"}:
        result = simulate(request["spec"])
    elif operation == "compare-forks" and set(request) == {
        "synthetic_only", "operation", "prefix", "alternatives"
    }:
        result = compare_forks(request["prefix"], request["alternatives"])
    else:
        raise ValueError("Unsupported operation or request fields")
    return {"schema": "living-worlds.offline-core.v1", "operation": operation,
            "synthetic_only": True, "authoritative": False,
            "real_world_proof": False, "model_calls": 0, "result": result}


def main():
    argparse.ArgumentParser(description=__doc__).parse_args()
    try:
        raw = sys.stdin.buffer.read(131073)
        if len(raw) > 131072:
            raise ValueError("Input exceeds byte limit")
        data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object,
                          parse_constant=reject_constant)
        output = json.dumps(execute(data), ensure_ascii=True, allow_nan=False)
        print(output)
    except (ValueError, UnicodeError, TypeError, RecursionError, OverflowError) as exc:
        print("Invalid synthetic request: " + type(exc).__name__, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
