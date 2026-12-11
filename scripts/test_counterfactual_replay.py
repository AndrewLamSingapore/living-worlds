import copy
import unittest

from counterfactual_replay import compare_forks


class CounterfactualReplayTests(unittest.TestCase):
    def test_divergent_worlds_share_prefix(self):
        prefix = [{"type": "MOVE", "destination": "lantern-market"}]
        branches = {"tower": [{"type": "MOVE", "destination": "watchtower"}],
                    "grove": [{"type": "MOVE", "destination": "whisper-grove"}]}
        originals = copy.deepcopy((prefix, branches))
        result = compare_forks(prefix, branches)
        grove, tower = result["branches"]
        self.assertEqual(grove["outcome"]["location"], "whisper-grove")
        self.assertTrue(grove["outcome"]["events"]["supplyFound"])
        self.assertTrue(tower["outcome"]["objectives"]["watchtower"])
        self.assertNotEqual(grove["state_sha256"], tower["state_sha256"])
        self.assertEqual((prefix, branches), originals)
        self.assertEqual(result, compare_forks(prefix, dict(reversed(list(branches.items())))))

    def test_same_actions_produce_same_state(self):
        actions = [{"type": "END_TURN"}]
        result = compare_forks([], {"a": actions, "b": actions})
        a, b = result["branches"]
        self.assertEqual(a["state_sha256"], b["state_sha256"])
        self.assertEqual(a["journal_sha256"], b["journal_sha256"])

    def test_invalid_suffix_never_returns_partial_state(self):
        result = compare_forks([], {
            "bad": [{"type": "END_TURN"}, {"type": "MOVE", "destination": "watchtower"}],
            "good": [{"type": "END_TURN"}]})
        bad, good = result["branches"]
        self.assertEqual(bad["status"], "rejected")
        self.assertNotIn("outcome", bad)
        self.assertNotIn("state_sha256", bad)
        self.assertEqual(good["outcome"]["day"], 2)

    def test_invalid_prefix_and_limits(self):
        for prefix, branches in [
            ([{"type": "MOVE", "destination": "watchtower"}], {"a": [], "b": []}),
            ([], {"a": []}), ([], {"a": [], " ": []}),
            ([], {"a": [{}]*257, "b": []}),
            ([], {str(i): [] for i in range(9)})]:
            with self.subTest(prefix=prefix, names=list(branches)), self.assertRaises(ValueError):
                compare_forks(prefix, branches)


if __name__ == "__main__":
    unittest.main()
