"""ε* breaking-distance conformance against the TypeScript reference vectors."""

import json
import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from epsilon_core.csp import csp_series  # noqa: E402
from epsilon_core.epsilon import epsilon_profile  # noqa: E402

VECTORS = Path(__file__).resolve().parents[3] / "spec" / "vectors" / "epsilon.json"


class EpsilonConformance(unittest.TestCase):
    def test_epsilon_vectors(self):
        data = json.loads(VECTORS.read_text(encoding="utf-8"))
        series = csp_series(["SPY", "QQQ"], data["dataFrom"], data["dataTo"])
        rule = data["rule"]

        seen_statuses: set[str] = set()
        saw_non_monotonic = False

        for case in data["cases"]:
            with self.subTest(case=case["name"]):
                expected = case["profile"]
                actual = epsilon_profile(case["config"], series, rule)

                exp_weakest = expected["weakest"]["axis"] if expected["weakest"] else None
                act_weakest = actual["weakest"]["axis"] if actual["weakest"] else None
                self.assertEqual(act_weakest, exp_weakest, "weakest axis mismatch")

                self.assertEqual(len(actual["axes"]), len(expected["axes"]))
                for act_axis, exp_axis in zip(actual["axes"], expected["axes"]):
                    with self.subTest(axis=exp_axis["axis"]):
                        seen_statuses.add(exp_axis["status"])
                        if exp_axis["nonMonotonic"]:
                            saw_non_monotonic = True

                        self.assertEqual(act_axis["axis"], exp_axis["axis"])
                        self.assertEqual(act_axis["status"], exp_axis["status"])
                        self.assertEqual(act_axis["epsilonStar"], exp_axis["epsilonStar"])
                        self.assertEqual(act_axis["nonMonotonic"], exp_axis["nonMonotonic"])
                        self.assertEqual(act_axis["transitions"], exp_axis["transitions"])
                        self.assertEqual(act_axis["fragility"], exp_axis["fragility"])

                        if exp_axis["status"] == "breaks":
                            self.assertEqual(act_axis["detail"], exp_axis["detail"])

                        if exp_axis["bracket"] is None:
                            self.assertIsNone(act_axis["bracket"])
                        else:
                            self.assertIsNotNone(act_axis["bracket"])
                            self.assertEqual(len(act_axis["bracket"]), 2)
                            for a_val, e_val in zip(act_axis["bracket"], exp_axis["bracket"]):
                                self.assertTrue(
                                    math.isclose(a_val, e_val, rel_tol=1e-5, abs_tol=1e-9),
                                    f"bracket {act_axis['bracket']} vs {exp_axis['bracket']}",
                                )

                        self.assertEqual(
                            [s["pass"] for s in act_axis["scanned"]],
                            [s["pass"] for s in exp_axis["scanned"]],
                            "scanned pass/fail mismatch",
                        )

        self.assertEqual(
            seen_statuses,
            {"breaks", "unbreakable", "baseline-fails", "not-applicable", "error"},
        )
        self.assertTrue(saw_non_monotonic, "expected at least one non-monotonic axis in vectors")


if __name__ == "__main__":
    unittest.main()
