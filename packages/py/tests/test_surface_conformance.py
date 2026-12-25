"""Survival surfaces against the TypeScript reference vectors."""

import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from epsilon_core import csp_series, survival_surface  # noqa: E402

VECTOR = Path(__file__).resolve().parents[3] / "spec" / "vectors" / "surface.json"


class SurfaceConformance(unittest.TestCase):
    def test_vectors(self):
        data = json.loads(VECTOR.read_text(encoding="utf-8"))
        config = data["config"]
        series = csp_series(config["universe"], data["dataFrom"], config["end"])
        for case in data["cases"]:
            with self.subTest(metric=case["rule"]["metric"]):
                expected = case["expected"]
                actual = survival_surface(config, series, case["rule"], axes=case.get("axes"))
                for key in ("x", "y", "evaluated", "survivalRate"):
                    self.assertEqual(actual[key], expected[key])
                self.assertEqual(len(actual["cells"]), len(expected["cells"]))
                for row, target in zip(actual["cells"], expected["cells"]):
                    self.assertEqual(len(row), len(target))
                    for cell, reference in zip(row, target):
                        self.assertIs(cell["pass"], reference["pass"])
                        if reference["metric"] is None:
                            self.assertIsNone(cell["metric"])
                        else:
                            self.assertAlmostEqual(cell["metric"], reference["metric"], delta=0.00011)

    def test_equal_axes(self):
        axis = {"axis": "fee", "values": [1]}
        with self.assertRaisesRegex(ValueError, "Surface axes must differ"):
            survival_surface({}, {}, {}, axes={"x": axis, "y": axis})

    def test_cell_limit_and_no_evaluations(self):
        axes = {"x": {"axis": "fee", "values": [1]}, "y": {"axis": "lag", "values": list(range(401))}}
        with self.assertRaisesRegex(ValueError, "Surface is limited to 400 cells"):
            survival_surface({}, {}, {}, axes=axes)
        axes["y"]["values"].pop()
        base = {"fee": 0, "strategy": "buy-and-hold", "universe": ["SPY"]}
        rule = {"metric": "net_return", "operator": "gt", "threshold": 0}
        result = survival_surface(base, {}, rule, axes=axes)
        self.assertEqual(result["evaluated"], 0)
        self.assertEqual(result["survivalRate"], 0)
        self.assertEqual(result["cells"], [[{"metric": None, "pass": None}]] * 400)

    @patch("epsilon_core.surface.run_engine", return_value={"metrics": {"sharpe": 0.03125}})
    def test_rule_precedes_rounding(self, engine):
        axes = {"x": {"axis": "lag", "values": [1]}, "y": {"axis": "fee", "values": [2]}}
        rule = {"metric": "sharpe", "operator": "lt", "threshold": 0.0313}
        strategy = {"id": "custom"}
        result = survival_surface({"fee": 0.01}, {}, rule, strategy, axes)
        engine.assert_called_once_with({"fee": 0.02, "lag": 1}, {}, strategy)
        self.assertEqual(result["cells"], [[{"metric": 0.0313, "pass": True}]])


if __name__ == "__main__":
    unittest.main()
