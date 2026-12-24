"""Perturbation validation tests (spec/PERTURBATIONS.md)."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from epsilon_core.csp import csp_series  # noqa: E402
from epsilon_core.perturb import apply_perturbation  # noqa: E402
from epsilon_core.runner import run_field  # noqa: E402

CONFIG = {
    "strategy": "moving-average-20",
    "start": "2025-03-03",
    "end": "2025-09-30",
    "universe": ["SPY", "QQQ", "IWM"],
    "fee": 0.0005,
    "slippage": 0.01,
}
RULE = {"metric": "net_return", "operator": "gt", "threshold": 0, "perturbationScope": "all"}


class PerturbationValidation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.config = CONFIG
        cls.series = csp_series(CONFIG["universe"], "2024-12-01", "2025-11-30")

    def test_unknown_category_is_rejected_and_names_the_bad_value(self):
        update = {"id": "x", "label": "x", "edits": [{"category": "costs", "fee": 2}]}
        with self.assertRaisesRegex(ValueError, 'Unknown perturbation category "costs"'):
            apply_perturbation(self.config, self.series, update)

    def test_cost_edit_requires_a_multiplier(self):
        update = {"id": "x", "label": "x", "edits": [{"category": "cost"}]}
        with self.assertRaisesRegex(ValueError, "at least one of fee, slippage or minFee"):
            apply_perturbation(self.config, self.series, update)

    def test_empty_edits_are_rejected(self):
        update = {"id": "x", "label": "x", "edits": []}
        with self.assertRaisesRegex(ValueError, "at least one edit"):
            apply_perturbation(self.config, self.series, update)

    def test_invalid_perturbations_fail_and_verdict_is_inconclusive(self):
        perturbations = [
            {"id": "unknown", "label": "Unknown category", "edits": [{"category": "costs"}]},
            {"id": "cost", "label": "Empty cost", "edits": [{"category": "cost"}]},
            {"id": "empty", "label": "Empty edits", "edits": []},
        ]
        result = run_field(self.config, self.series, perturbations, RULE, run_started_at="2026-01-01T00:00:00.000Z")
        for run in result["perturbations"]:
            self.assertEqual(run["status"], "failed", run["id"])
            self.assertTrue(run["error"], run["id"])
        self.assertEqual(result["verdict"]["verdict"], "inconclusive")


if __name__ == "__main__":
    unittest.main()
