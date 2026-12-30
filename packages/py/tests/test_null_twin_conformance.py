"""Null twins and their random generator against the TypeScript reference vectors."""

import json
import math
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from epsilon_core import csp_series, digest, mulberry32, null_twin, seed_from_string  # noqa: E402
from epsilon_core.null_twin import _surrogate_bars  # noqa: E402

VECTOR = Path(__file__).resolve().parents[3] / "spec" / "vectors" / "null-twin.json"
RULE = {"metric": "sharpe", "operator": "gt", "threshold": 0}
# The package exports a function with the same name as this module.
MODULE = sys.modules["epsilon_core.null_twin"]
CONFIG = {"universe": ["SPY"]}


def runs(*sharpes):
    """Engine results in call order: the observed run, then the null runs."""
    return [value if isinstance(value, Exception) else {"metrics": {"sharpe": value}} for value in sharpes]


class NullTwinConformance(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads(VECTOR.read_text(encoding="utf-8"))

    def test_generator(self):
        for case in self.data["generator"]:
            with self.subTest(seed=case["seed"]):
                state = seed_from_string(case["seed"])
                self.assertEqual(state, case["state"])
                random = mulberry32(state)
                self.assertEqual([random() for _ in case["values"]], case["values"])

    def test_null_twins(self):
        for case in self.data["cases"]:
            config, options, expected = case["config"], case["options"], case["expected"]
            with self.subTest(strategy=config["strategy"], method=expected["method"], universe=config["universe"]):
                series = csp_series(config["universe"], self.data["dataFrom"], config["end"])
                names = {"blockSize": "block_size"}
                actual = null_twin(config, series, case["rule"], case.get("strategy"),
                                   **{names.get(key, key): value for key, value in options.items()})
                self.assertEqual(actual.keys(), expected.keys())
                for key in ("method", "samples", "blockSize", "seed", "failedSamples", "pValue", "nullPassRate"):
                    self.assertEqual(actual[key], expected[key], key)
                self.assertTrue(math.isclose(actual["observed"], expected["observed"], rel_tol=1e-9, abs_tol=1e-9),
                                f"{actual['observed']} vs {expected['observed']}")
                self.assertEqual(len(actual["nullValues"]), len(expected["nullValues"]))
                for value, reference in zip(actual["nullValues"], expected["nullValues"]):
                    self.assertAlmostEqual(value, reference, delta=0.00011)


class NullTwinRules(unittest.TestCase):
    """Rules of spec/STATISTICS.md that the vectors do not reach."""

    def test_short_series_draw_nothing(self):
        bars = [{"date": "2025-01-02", "open": 1, "high": 3, "low": 1, "close": 2, "volume": 5}] * 2

        def random():
            self.fail("a series with fewer than 3 bars must not draw")

        for method in ("block-bootstrap", "sign-flip"):
            self.assertEqual(_surrogate_bars(bars, method, 5, random), bars)

    def test_defaults_and_clamps(self):
        with patch.object(MODULE, "run_engine", return_value=runs(1.0)[0]):
            result = null_twin(CONFIG, {}, RULE)
            self.assertEqual((result["method"], result["samples"], result["blockSize"]), ("block-bootstrap", 200, 5))
            self.assertEqual(result["seed"], digest({"config": CONFIG, "method": "block-bootstrap", "blockSize": 5})[:16])
            self.assertEqual(null_twin(CONFIG, {}, RULE, samples=5000)["samples"], 2000)
            self.assertEqual(null_twin(CONFIG, {}, RULE, block_size=0)["blockSize"], 1)
            self.assertEqual(null_twin(CONFIG, {}, RULE, seed="")["seed"], "")

    def test_failed_samples_are_left_out(self):
        outputs = runs(1.0, *[ValueError("failed")] * 6, 2.0, 0.5, -1.0, -2.0)
        with patch.object(MODULE, "run_engine", side_effect=outputs):
            result = null_twin(CONFIG, {}, RULE, samples=10)
        self.assertEqual(result["failedSamples"], 6)
        self.assertEqual(result["nullValues"], [2.0, 0.5, -1.0, -2.0])
        self.assertEqual(result["pValue"], 0.4)
        self.assertEqual(result["nullPassRate"], 0.5)

    def test_all_samples_failed(self):
        with patch.object(MODULE, "run_engine", side_effect=runs(1.0, *[ValueError("failed")] * 10)):
            result = null_twin(CONFIG, {}, RULE, samples=10)
        self.assertEqual((result["failedSamples"], result["nullValues"]), (10, []))
        self.assertEqual((result["pValue"], result["nullPassRate"]), (1, 0))

    def test_observed_failure_is_raised(self):
        with patch.object(MODULE, "run_engine", side_effect=ValueError("no data")):
            with self.assertRaisesRegex(ValueError, "no data"):
                null_twin(CONFIG, {}, RULE)

    def test_comparisons_precede_rounding(self):
        # Every null value rounds to 0.5, the observed value and the threshold.
        rule = {"metric": "sharpe", "operator": "gte", "threshold": 0.5}
        outputs = runs(0.5, *[0.50001] * 4, 0.5, *[0.49999] * 5)
        with patch.object(MODULE, "run_engine", side_effect=outputs):
            result = null_twin(CONFIG, {}, rule, samples=10)
        self.assertEqual(result["nullValues"], [0.5] * 10)
        self.assertEqual(result["pValue"], 0.5455)  # (1 + 5) / 11: the tie counts
        self.assertEqual(result["nullPassRate"], 0.5)

    def test_unknown_method(self):
        with self.assertRaisesRegex(ValueError, "Unknown null method"):
            null_twin(CONFIG, {}, RULE, method="shuffle")

    def test_non_integer_samples_and_block_size(self):
        for bad in (10.5, float("nan"), float("inf"), True, "20"):
            with self.assertRaisesRegex(ValueError, "samples.*integer"):
                null_twin(CONFIG, {}, RULE, samples=bad)
        for bad in (2.5, float("nan"), float("inf"), False, "5"):
            with self.assertRaisesRegex(ValueError, "block_size.*integer"):
                null_twin(CONFIG, {}, RULE, block_size=bad)


if __name__ == "__main__":
    unittest.main()
