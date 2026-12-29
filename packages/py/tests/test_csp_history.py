"""Regression tests for issue #148: the bars depend on the arguments only."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from epsilon_core.csp import csp_history  # noqa: E402


class CspHistoryBounds(unittest.TestCase):
    def test_result_does_not_depend_on_earlier_calls(self):
        for end in ("2020-01-10", "20200110"):
            with self.subTest(end=end):
                code = f"ORDER-{end}"  # not in the memo yet
                before = csp_history(code, "2020-01-01", end)
                csp_history(code, "2020-01-01", "2020-05-31")
                after = csp_history(code, "2020-01-01", end)
                self.assertEqual(len(before), 8)
                self.assertEqual(before[-1]["date"], "2020-01-10")
                self.assertEqual(after, before)

    def test_compact_dates_mean_the_same_on_both_bounds(self):
        want = csp_history("COMPACT", "2020-01-06", "2020-01-10")
        self.assertEqual([want[0]["date"], want[-1]["date"]], ["2020-01-06", "2020-01-10"])
        for start, end in (("20200106", "20200110"), ("20200106", "2020-01-10"), ("2020-01-06", "20200110")):
            with self.subTest(start=start, end=end):
                self.assertEqual(csp_history("COMPACT", start, end), want)

    def test_other_dates_are_rejected_on_every_python_version(self):
        good = "2020-01-10"
        for bad in ("2020-0110", "202001-10", "2020-1-10", "2020-W02-5", "2020W025", "2020-02-30", "20200110 ", "20200110\n", "\u0662\u0660200110", ""):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    csp_history("BAD", good, bad)
                with self.assertRaises(ValueError):
                    csp_history("BAD", bad, good)


if __name__ == "__main__":
    unittest.main()
