"""Deflated Sharpe conformance against the TypeScript reference vectors."""

import json
import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from epsilon_core.stats import deflated_sharpe  # noqa: E402

VECTORS = Path(__file__).resolve().parents[3] / "spec" / "vectors" / "stats.json"


class StatsConformance(unittest.TestCase):
    def test_deflated_sharpe(self):
        data = json.loads(VECTORS.read_text(encoding="utf-8"))
        for case in data["cases"]:
            with self.subTest(input=case["input"]):
                inputs = case["input"]
                result = deflated_sharpe(
                    sharpe_per_period=inputs["sharpePerPeriod"], observations=inputs["observations"],
                    skew=inputs["skew"], kurtosis=inputs["kurtosis"], trials=inputs["trials"],
                    trial_sharpe_variance=inputs["trialSharpeVariance"],
                )
                for key in ("trials", "annualizedSharpe", "trialSharpeVariance", "expectedMaxNullSharpe", "psr", "dsr"):
                    expected = case["result"][key]
                    if expected == "NaN":
                        self.assertTrue(math.isnan(result[key]), key)
                    else:
                        self.assertTrue(math.isclose(result[key], expected, rel_tol=1e-9, abs_tol=1e-9),
                                        f"{key}: {result[key]} vs {expected}")


if __name__ == "__main__":
    unittest.main()
