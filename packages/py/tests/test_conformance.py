"""Cross-engine conformance: this independent Python engine against spec/vectors.

Run from packages/py:  python -m unittest discover -s tests
"""

from __future__ import annotations

import json
import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from epsilon_core import csp_history, digest, evaluate, js_number, js_to_fixed, parse, run_engine, sha256_hex, stable_stringify  # noqa: E402
from epsilon_core.csp import csp_series  # noqa: E402
from epsilon_core.dsl import DslError, InsufficientHistory  # noqa: E402
from epsilon_core.runner import run_field  # noqa: E402

VECTORS = Path(__file__).resolve().parents[3] / "spec" / "vectors"
# Tolerances from spec/CONFORMANCE.md
ABS_TOL = 1e-9
REL_TOL = 1e-9


def load(name: str) -> dict:
    return json.loads((VECTORS / name).read_text(encoding="utf-8"))


def close(a: float, b: float) -> bool:
    return math.isclose(a, b, rel_tol=REL_TOL, abs_tol=ABS_TOL)


class HashConformance(unittest.TestCase):
    def test_canonical_json_and_sha256(self):
        data = load("hash.json")
        for case in data["cases"]:
            self.assertEqual(stable_stringify(case["value"]), case["canonical"])
            self.assertEqual(digest(case["value"]), case["sha256"])
        for case in data["sha256Strings"]:
            self.assertEqual(sha256_hex(case["text"]), case["sha256"])

    def test_number_formatting(self):
        for value, text in [(0.1, "0.1"), (1e21, "1e+21"), (1e-7, "1e-7"), (123e-20, "1.23e-18"), (100.0, "100"), (-0.0, "0"), (5e-324, "5e-324"), (1.5, "1.5"), (123456789012345680000.0, "123456789012345680000"), (0.000001, "0.000001")]:
            self.assertEqual(js_number(value), text)
        self.assertEqual(js_to_fixed(1.005, 2), 1.0)  # binary 1.00499999…
        self.assertEqual(js_to_fixed(0.125, 2), 0.13)  # exact tie rounds away from zero
        self.assertEqual(js_to_fixed(-0.125, 2), -0.13)


class CspConformance(unittest.TestCase):
    def test_bars_match_exactly(self):
        for case in load("csp.json")["cases"]:
            bars = csp_history(case["symbol"], case["start"], case["end"])
            self.assertEqual(len(bars), case["count"])
            self.assertEqual(bars[0], case["first"])
            self.assertEqual(bars[-1], case["last"])
            self.assertEqual(digest(bars), case["sha256"], case["symbol"])


class DslConformance(unittest.TestCase):
    def test_expressions(self):
        data = load("dsl.json")
        meta = data["series"]
        bars = csp_history(meta["symbol"], meta["start"], meta["end"])
        arrays = {name: [bar[name] for bar in bars] for name in ("open", "high", "low", "close", "volume")}
        for case in data["cases"]:
            try:
                value = evaluate(parse(case["source"]), arrays, case["anchor"], data["params"])
                value = "NaN" if math.isnan(value) else value
            except InsufficientHistory:
                value = "insufficient-history"
            except (ValueError, DslError):
                value = "error"
            if isinstance(case["value"], str):
                self.assertEqual(value, case["value"], case["source"])
            else:
                self.assertTrue(close(value, case["value"]), f"{case['source']}@{case['anchor']}: {value} vs {case['value']}")
        for source in data["invalid"]:
            with self.assertRaises(DslError, msg=source):
                parse(source)


class EngineConformance(unittest.TestCase):
    def test_runs(self):
        for case in load("engine.json")["cases"]:
            config = case["config"]
            series = csp_series(config["universe"], case["dataFrom"], config["end"])
            output = run_engine(config, series)
            label = f"{config['strategy']} {config['universe']}"
            self.assertEqual(output["observations"], case["observations"], label)
            self.assertEqual(output["trades"], case["trades"], label)
            for key, expected in case["metrics"].items():
                self.assertTrue(close(output["metrics"][key], expected), f"{label} {key}: {output['metrics'][key]} vs {expected}")
            self.assertTrue(close(output["turnover"], case["turnover"]), label)
            self.assertTrue(close(output["cost"], case["cost"]), label)
            self.assertTrue(close(output["path"][-1], case["finalPath"]), label)
            for sample in case["ledgerSample"]:
                entry = output["ledger"][sample["index"]]
                self.assertEqual(entry["date"], sample["date"])
                self.assertEqual(entry["activePositions"], sample["activePositions"])
                for key in ("grossReturn", "netReturn", "turnover", "executionCost"):
                    self.assertTrue(close(entry[key], sample[key]), f"{label} ledger {sample['index']} {key}")


class FieldConformance(unittest.TestCase):
    def test_perturbation_limits_and_registration(self):
        data = load("perturbations.json")
        config = data["config"]
        series = csp_series(config["universe"], data["dataFrom"], data["dataTo"])
        result = run_field(config, series, data["perturbations"], data["rule"], run_started_at=data["runStartedAt"])
        statuses = {run["id"]: run["status"] for run in result["perturbations"]}
        for name, expected in data["statuses"].items():
            with self.subTest(name=name):
                self.assertEqual(statuses[name], expected)

    def test_default_start_and_offset_start(self):
        data = load("perturbations.json")
        config = data["config"]
        series = csp_series(config["universe"], data["dataFrom"], data["dataTo"])
        registered = next(p for p in data["perturbations"] if p["id"] == "registered-at-start")
        for options in ({}, {"run_started_at": "2025-12-31T19:00:00-05:00"}):
            result = run_field(config, series, [registered], data["rule"], **options)
            self.assertEqual(result["perturbations"][0]["status"], "succeeded")

    def test_python_numeric_limits(self):
        data = load("perturbations.json")
        config = data["config"]
        series = csp_series(config["universe"], data["dataFrom"], data["dataTo"])
        tail = {"category": "tail", "model": "jump", "probability": 0.5, "quantile": 1, "seeds": 2.0}
        edits = [tail, {**tail, "seeds": True}, {**tail, "probability": math.nan}, {**tail, "quantile": math.inf}]
        checks = [{"id": str(i), "label": str(i), "edits": [edit]} for i, edit in enumerate(edits)]
        result = run_field(config, series, checks, data["rule"])
        self.assertEqual([run["status"] for run in result["perturbations"]], ["succeeded", "failed", "failed", "failed"])

    def test_perturbation_field_and_verdict(self):
        data = load("field.json")
        config = data["config"]
        series = csp_series(config["universe"], data["dataFrom"], data["dataTo"])
        result = run_field(config, series, data["perturbations"], data["rule"], run_started_at="2026-01-01T00:00:00.000Z")
        runs = [result["baseline"], *result["perturbations"]]
        self.assertEqual(len(runs), len(data["runs"]))
        for actual, expected in zip(runs, data["runs"]):
            actual = {key: value for key, value in actual.items() if key != "path"}
            self.assertEqual(actual["status"], expected["status"], expected["id"])
            self.assertEqual(actual["changed"], expected["changed"], expected["id"])
            for key in ("returnPct", "sharpe", "drawdown", "annualizedVol", "turnover", "costPct"):
                # Rounded values may differ by one unit in the last place only if the raw values straddle a rounding boundary.
                self.assertLessEqual(abs(actual[key] - expected[key]), 0.0011, f"{expected['id']} {key}")
            self.assertEqual(actual["trades"], expected["trades"], expected["id"])
            self.assertEqual(actual.get("distribution"), expected.get("distribution"), expected["id"])
        bench = {key: value for key, value in result["benchmark"].items() if key != "path"}
        self.assertEqual(bench, data["benchmark"])
        for key in ("verdict", "survivalCount", "testedCount", "failedCount", "nearestFailure", "largestSensitivity", "worstCase", "worstMargin", "reasons"):
            self.assertEqual(result["verdict"][key], data["verdict"][key], key)


if __name__ == "__main__":
    unittest.main()
