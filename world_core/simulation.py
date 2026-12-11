"""Bounded, offline Python mirror of the synthetic portfolio simulator.

No campaign authority, live predictions, evidence promotion or network access.
Accepts integer-valued parameters in a documented subset of the JS contract.
"""
import hashlib
import json
import sys

MASK = (1 << 32) - 1
PARAMETERS = {"baseline", "volatility", "drift"}


def digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def text(value):
    if not isinstance(value, str) or not 1 <= len(value) <= 256:
        raise ValueError("Expected bounded nonempty text")
    value.encode("utf-8")
    return value


def number(value):
    if type(value) is not int or not -1_000_000 <= value <= 1_000_000:
        raise ValueError("Expected bounded integer parameter")
    return value


def random_stream(seed):
    state = int(digest(seed)[:8], 16)
    while True:
        state = (1664525 * state + 1013904223) & MASK
        yield state / (1 << 32)


def metrics(outcomes):
    ordered = sorted(outcomes)
    def quantile(q):
        return ordered[int((len(ordered) - 1) * q)]
    # Explicit sequential addition mirrors JavaScript reduce, including
    # Python 3.12+'s different built-in floating-point sum behavior.
    total = 0.0
    for value in outcomes:
        total += value
    return dict(mean=total / len(outcomes), p10=quantile(.1), median=quantile(.5),
                p90=quantile(.9), min=ordered[0], max=ordered[-1])


def simulate(spec):
    if not isinstance(spec, dict) or not set(spec) <= {
        "id", "scenario_id", "seed", "iterations", "baseline", "volatility",
        "drift", "strategies", "assumptions"
    }:
        raise ValueError("Unsupported simulation specification")
    iterations = spec.get("iterations", 500)
    if type(iterations) is not int or not 10 <= iterations <= 10_000:
        raise ValueError("Expected 10 to 10000 iterations")
    seed = text(spec.get("seed", "portfolio"))
    baseline = number(spec.get("baseline", 0))
    volatility = max(0, number(spec.get("volatility", 1)))
    drift = number(spec.get("drift", 0))
    assumptions = spec.get("assumptions", [])
    if not isinstance(assumptions, list) or len(assumptions) > 32:
        raise ValueError("Expected bounded assumptions")
    assumptions = [text(item) for item in assumptions]
    strategies = spec.get("strategies")
    if strategies is None or strategies == []:
        strategies = [dict(id="baseline", parameters=dict(
            baseline=baseline, volatility=volatility, drift=drift))]
    if not isinstance(strategies, list) or not 1 <= len(strategies) <= 16:
        raise ValueError("Expected 1 to 16 strategies")
    results = []
    seen = set()
    for strategy in strategies:
        if not isinstance(strategy, dict) or set(strategy) != {"id", "parameters"}:
            raise ValueError("Invalid strategy")
        identifier = text(strategy["id"])
        if identifier in seen:
            raise ValueError("Duplicate strategy identifier")
        seen.add(identifier)
        parameters = strategy["parameters"]
        if not isinstance(parameters, dict) or not set(parameters) <= PARAMETERS:
            raise ValueError("Unsupported parameter")
        for value in parameters.values():
            number(value)
        center = parameters.get("baseline", sum(parameters.values()))
        scale = max(0, parameters.get("volatility", volatility))
        shift = parameters.get("drift", drift)
        stream = random_stream(f"{seed}:{identifier}")
        outcomes = []
        for _ in range(iterations):
            noise = (next(stream) + next(stream) + next(stream) +
                     next(stream) + next(stream) + next(stream) - 3) * scale
            outcomes.append(center + shift + noise)
        results.append(dict(strategy_id=identifier, parameters=parameters,
                            metrics=metrics(outcomes)))
    descriptor = dict(seed=seed, iterations=iterations, strategies=strategies,
                      assumptions=assumptions)
    for key in ("scenario_id", "id"):
        if key in spec:
            text(spec[key])
    scenario_id = spec.get("scenario_id") or spec.get("id") or (
        "scenario-" + digest(compact(descriptor))[:16])
    simulation_id = "sim-" + digest(compact(dict(scenarioId=scenario_id, **descriptor)))[:24]
    return dict(schema_version="1.0", simulation_id=simulation_id,
                scenario_id=scenario_id, seed=seed, iterations=iterations,
                assumptions=assumptions, results=results,
                metrics=results[0]["metrics"] if len(results) == 1 else None,
                authoritative=False, real_world_proof=False, evidence_level="E1")


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result


def main():
    try:
        raw = sys.stdin.buffer.read(65537)
        if len(raw) > 65536:
            raise ValueError("Input too large")
        spec = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object)
        print(compact(simulate(spec)))
    except (ValueError, UnicodeError, RecursionError, TypeError) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
