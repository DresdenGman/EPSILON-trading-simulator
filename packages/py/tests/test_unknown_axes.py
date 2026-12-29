"""Regression tests for issue #163: an unknown axis name must not measure another axis."""

from __future__ import annotations

import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from epsilon_core.csp import csp_series  # noqa: E402
from epsilon_core.epsilon import epsilon_profile  # noqa: E402
from epsilon_core.surface import survival_surface  # noqa: E402

CONFIG = {"strategy": "buy-and-hold", "start": "2024-03-01", "end": "2024-05-31", "universe": ["AAA", "BBB"], "fee": 0.001, "slippage": 0.01}
RULE = {"metric": "net_return", "operator": "gt", "threshold": -100, "perturbationScope": "all"}


class UnknownAxisTests(unittest.TestCase):
    def test_unknown_epsilon_axis_is_rejected_even_when_the_baseline_cannot_run(self):
        message = re.escape('Unknown epsilon axis "fees". Valid axes: fee, slippage, lag, window, drop-asset.')
        for series in (csp_series(CONFIG["universe"], "2024-01-01", CONFIG["end"]), {}):
            with self.subTest(has_data=bool(series)), self.assertRaisesRegex(ValueError, message):
                epsilon_profile(CONFIG, series, RULE, axes=["fee", "fees"])

    def test_unknown_surface_axis_is_rejected_on_either_side(self):
        lag = {"axis": "lag", "values": [0]}
        # drop-asset is an epsilon axis but has no numeric values to put on a surface.
        for name in ("fees", "drop-asset"):
            bad = {"axis": name, "values": [1]}
            message = re.escape(f'Unknown surface axis "{name}". Valid axes: fee, slippage, lag, window.')
            for axes in ({"x": bad, "y": lag}, {"x": lag, "y": bad}):
                with self.subTest(axes=axes), self.assertRaisesRegex(ValueError, message):
                    survival_surface(CONFIG, {}, RULE, axes=axes)


if __name__ == "__main__":
    unittest.main()
