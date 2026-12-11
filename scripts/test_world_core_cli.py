"""Exercise the Python-owned offline entrypoint without hosted services."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]


def invoke(raw):
    return subprocess.run([sys.executable, "-m", "world_core"], cwd=ROOT,
                          input=raw, text=True, capture_output=True, timeout=15)


class OfflineWorldCoreTests(unittest.TestCase):
    def run_case(self, operation, **fields):
        request = {"synthetic_only": True, "operation": operation, **fields}
        response = invoke(json.dumps(request))
        self.assertEqual(response.returncode, 0, response.stderr)
        output = json.loads(response.stdout)
        self.assertEqual(output["schema"], "living-worlds.offline-core.v1")
        self.assertFalse(output["authoritative"])
        self.assertFalse(output["real_world_proof"])
        self.assertEqual(output["model_calls"], 0)
        return output["result"]

    def test_replay(self):
        result = self.run_case("replay", journal={"version":1,"actions":[{"type":"END_TURN"}]})
        self.assertEqual(result["state"]["day"], 2)

    def test_simulation(self):
        result = self.run_case("simulation", spec={"seed":"same","iterations":10,"baseline":4,"volatility":0})
        self.assertEqual(result["metrics"]["mean"], 4)
        self.assertFalse(result["authoritative"])

    def test_forks(self):
        result = self.run_case("compare-forks", prefix=[],
            alternatives={"valid":[{"type":"END_TURN"}],
                          "invalid":[{"type":"MOVE","destination":"watchtower"}]})
        self.assertEqual(result["branches"][0]["status"], "rejected")
        self.assertNotIn("outcome", result["branches"][0])
        self.assertEqual(result["branches"][1]["outcome"]["day"], 2)

    def test_reject_invalid_envelopes(self):
        for raw in ('{}','{"synthetic_only":false}', '{"synthetic_only":true,"synthetic_only":true}',
                    '{"synthetic_only":true,"operation":"simulation","spec":{"baseline":NaN}}',
                    '{"synthetic_only":true,"operation":"simulation","spec":{},"extra":1}',
                    ' '*131073):
            result = invoke(raw)
            self.assertEqual(result.returncode, 2, result.stderr)
            self.assertEqual(result.stdout, "")


if __name__ == "__main__":
    unittest.main()
