"""Breaking-distance ε* conformance against the TypeScript reference vectors."""

from __future__ import annotations

import json
import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from epsilon_core.csp import csp_series  # noqa: E402
from epsilon_core.epsilon import describe_axis, epsilon_profile  # noqa: E402

VECTORS = Path(__file__).resolve().parents[3] / "spec" / "vectors" / "epsilon.json"


class EpsilonConformance(unittest.TestCase):
    def test_epsilon_profile_conformance(self):
        data = json.loads(VECTORS.read_text(encoding="utf-8"))
        rule = data["rule"]
        universe: list[str] = []
        for case in data["cases"]:
            for symbol in case["config"]["universe"]:
                if symbol not in universe:
                    universe.append(symbol)
        series = csp_series(universe, data["dataFrom"], data["dataTo"])

        seen_statuses: set[str] = set()
        saw_non_monotonic = False

        for case in data["cases"]:
            config = case["config"]
            expected = case["profile"]
            label = f"{config['strategy']} {config['universe']} {config['start']}..{config['end']}"
            with self.subTest(case=label):
                actual = epsilon_profile(config, series, rule)
                self.assertEqual(actual["baselinePasses"], expected["baselinePasses"])

                if expected["weakest"] is None:
                    self.assertIsNone(actual["weakest"])
                else:
                    self.assertIsNotNone(actual["weakest"])
                    self.assertEqual(actual["weakest"]["axis"], expected["weakest"]["axis"])

                self.assertEqual(len(actual["axes"]), len(expected["axes"]))
                for actual_axis, expected_axis in zip(actual["axes"], expected["axes"]):
                    axis_name = expected_axis["axis"]
                    seen_statuses.add(expected_axis["status"])
                    if expected_axis["nonMonotonic"]:
                        saw_non_monotonic = True

                    self.assertEqual(actual_axis["axis"], axis_name)
                    self.assertEqual(actual_axis["status"], expected_axis["status"], axis_name)
                    self.assertEqual(actual_axis["epsilonStar"], expected_axis["epsilonStar"], axis_name)
                    self.assertEqual(actual_axis["nonMonotonic"], expected_axis["nonMonotonic"], axis_name)
                    self.assertEqual(actual_axis["transitions"], expected_axis["transitions"], axis_name)
                    self.assertEqual(actual_axis["fragility"], expected_axis["fragility"], axis_name)

                    if expected_axis["status"] == "breaks":
                        self.assertEqual(actual_axis["detail"], expected_axis["detail"], axis_name)

                    if expected_axis["bracket"] is None:
                        self.assertIsNone(actual_axis["bracket"], axis_name)
                    else:
                        self.assertIsNotNone(actual_axis["bracket"], axis_name)
                        self.assertEqual(len(actual_axis["bracket"]), len(expected_axis["bracket"]), axis_name)
                        for a_bound, e_bound in zip(actual_axis["bracket"], expected_axis["bracket"]):
                            self.assertTrue(
                                math.isclose(a_bound, e_bound, rel_tol=1e-5, abs_tol=0.0),
                                f"{label} {axis_name} bracket: {actual_axis['bracket']} vs {expected_axis['bracket']}",
                            )

                    self.assertEqual(len(actual_axis["scanned"]), len(expected_axis["scanned"]), axis_name)
                    for a_sample, e_sample in zip(actual_axis["scanned"], expected_axis["scanned"]):
                        self.assertEqual(a_sample["value"], e_sample["value"], axis_name)
                        self.assertEqual(a_sample["pass"], e_sample["pass"], f"{axis_name}@{e_sample['value']}")

                    self.assertTrue(describe_axis(actual_axis).startswith("ε*("))

        self.assertEqual(
            seen_statuses,
            {"breaks", "unbreakable", "baseline-fails", "not-applicable", "error"},
        )
        self.assertTrue(saw_non_monotonic)

    def test_lag_axis_reports_last_reached_when_capped(self):
        series = csp_series(["SPY"], "2024-06-01", "2025-12-31")
        rule = {"metric": "net_return", "operator": "gt", "threshold": -100, "perturbationScope": "all"}
        base = {
            "strategy": "buy-and-hold",
            "start": "2025-01-02",
            "end": "2025-12-31",
            "universe": ["SPY"],
            "fee": 0,
            "slippage": 0,
        }

        lag0 = epsilon_profile({**base, "lag": 0}, series, rule, axes=("lag",))["axes"][0]
        self.assertEqual(lag0["status"], "unbreakable")
        self.assertEqual(lag0["detail"], "holds up to +10 bars")
        self.assertNotIn("note", lag0)

        lag15 = epsilon_profile({**base, "lag": 15}, series, rule, axes=("lag",))["axes"][0]
        self.assertEqual(lag15["status"], "unbreakable")
        self.assertEqual(lag15["detail"], "holds up to +5 bars")
        self.assertIn("stopped at +5 bars", lag15.get("note", ""))

        lag20 = epsilon_profile({**base, "lag": 20}, series, rule, axes=("lag",))["axes"][0]
        self.assertEqual(lag20["status"], "unbreakable")
        self.assertEqual(lag20["detail"], "holds up to +0 bars")
        self.assertIn("stopped at +0 bars", lag20.get("note", ""))
