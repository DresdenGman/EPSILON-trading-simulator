"""Regression tests for #50 and #157: perturbations that cannot stress anything must fail."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from epsilon_core.csp import csp_series  # noqa: E402
from epsilon_core.perturb import apply_perturbation  # noqa: E402
from epsilon_core.runner import run_field  # noqa: E402

CONFIG = {"strategy": "buy-and-hold", "start": "2024-03-01", "end": "2024-08-30", "universe": ["AAA", "BBB"], "fee": 0.001, "slippage": 0.01}
RULE = {"metric": "net_return", "operator": "gt", "threshold": -100, "perturbationScope": "all"}
SERIES = csp_series(CONFIG["universe"], "2024-01-01", CONFIG["end"])


def field(edits):
    return run_field(CONFIG, SERIES, [{"id": "x", "label": "x", "edits": edits}], RULE, run_started_at="2024-01-02T00:00:00.000Z")


class NoOpPerturbationTests(unittest.TestCase):
    def assert_rejected(self, edits, message):
        result = field(edits)
        run = result["perturbations"][0]
        self.assertEqual(run["status"], "failed")
        self.assertIn(message, str(run.get("error", "")))
        self.assertEqual(result["verdict"]["verdict"], "inconclusive")

    def test_unknown_category_is_rejected(self):
        self.assert_rejected([{"category": "costs", "fee": 3}], "Unknown perturbation category")

    def test_cost_edit_without_multiplier_is_rejected(self):
        for edit in ({"category": "cost", "fees": 3}, {"category": "cost"}, {"category": "cost", "fee": None}):
            with self.subTest(edit=edit):
                self.assert_rejected([edit], "A cost edit must set at least one of fee, slippage or minFee")

    def test_empty_edits_list_is_rejected(self):
        self.assert_rejected([], "Perturbation x has no edits")

    def test_unknown_universe_mode_is_rejected_even_with_a_valid_drop_symbol(self):
        for edit in ({"category": "universe", "mode": "halve"}, {"category": "universe", "mode": "halve", "symbol": "BBB"}):
            with self.subTest(edit=edit):
                self.assert_rejected([edit], "Unknown universe mode")

    def test_scenario_without_events_is_rejected(self):
        self.assert_rejected([{"category": "scenario", "events": []}], "A scenario edit must include at least one event")

    def test_valid_cost_edit_still_runs(self):
        for edit in ({"category": "cost", "fee": 3}, {"category": "cost", "slippage": 2}, {"category": "cost", "minFee": 0}):
            with self.subTest(edit=edit):
                result = field([edit])
                self.assertEqual(result["perturbations"][0]["status"], "succeeded")
                self.assertNotEqual(result["verdict"]["verdict"], "inconclusive")
                self.assertTrue(apply_perturbation(CONFIG, SERIES, {"id": "x", "label": "x", "edits": [edit]})["changed"])

    def test_cost_edit_ignores_none_sibling_and_none_base_min_fee(self):
        applied = apply_perturbation(
            {**CONFIG, "minFee": None},
            SERIES,
            {"id": "x", "label": "x", "edits": [{"category": "cost", "fee": 5, "slippage": None, "minFee": 2}]},
        )
        self.assertEqual(applied["config"]["fee"], CONFIG["fee"] * 5)
        self.assertEqual(applied["config"]["slippage"], CONFIG["slippage"])
        self.assertEqual(applied["config"]["minFee"], 0)
        self.assertEqual(applied["changed"], ["fee ×5", "min fee ×2"])

    def test_bool_multipliers_and_lag_are_rejected(self):
        self.assert_rejected([{"category": "cost", "fee": True}], "fee multiplier must be between 0 and 1000")
        self.assert_rejected([{"category": "cost", "slippage": False}], "slippage multiplier must be between 0 and 1000")
        self.assert_rejected([{"category": "timing", "lag": True}], "lag must be an integer 0–20")
        self.assert_rejected([{"category": "timing", "lag": False}], "lag must be an integer 0–20")


if __name__ == "__main__":
    unittest.main()
