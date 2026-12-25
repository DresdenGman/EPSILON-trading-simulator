"""Probabilistic and deflated Sharpe ratios (spec/STATISTICS.md)."""

from __future__ import annotations

import math
from statistics import NormalDist

EULER_GAMMA = 0.5772156649015329
_NORMAL = NormalDist()


def probabilistic_sharpe(sr: float, benchmark_sr: float, observations: float, skew: float, kurtosis: float) -> float:
    """Return the probability of exceeding the benchmark, or NaN if undefined."""
    if observations < 2:
        return math.nan
    denominator = 1 - skew * sr + ((kurtosis - 1) / 4) * sr * sr
    if not denominator > 0:
        return math.nan
    return _NORMAL.cdf(((sr - benchmark_sr) * math.sqrt(observations - 1)) / math.sqrt(denominator))


def expected_max_sharpe(trials: int, variance: float) -> float:
    """Expected maximum Sharpe ratio of independent null trials."""
    if trials <= 1 or not variance > 0:
        return 0.0
    return math.sqrt(variance) * (
        (1 - EULER_GAMMA) * _NORMAL.inv_cdf(1 - 1 / trials)
        + EULER_GAMMA * _NORMAL.inv_cdf(1 - 1 / (trials * math.e))
    )


def deflated_sharpe(*, sharpe_per_period: float, observations: float, skew: float,
                    kurtosis: float, trials: float, trial_sharpe_variance: float) -> dict[str, float | int | str]:
    """Calculate selection-adjusted confidence from per-period Sharpe inputs."""
    count = max(1, math.floor(trials))
    # With multiple trials and no measured dispersion, use null-sampling variance.
    variance = (trial_sharpe_variance if trial_sharpe_variance > 0 else 1 / max(1, observations - 1)) if count > 1 else 0.0
    threshold = expected_max_sharpe(count, variance)
    return {
        "trials": count,
        "sharpePerPeriod": sharpe_per_period,
        "annualizedSharpe": sharpe_per_period * math.sqrt(252),
        "trialSharpeVariance": variance,
        "expectedMaxNullSharpe": threshold,
        "psr": probabilistic_sharpe(sharpe_per_period, 0, observations, skew, kurtosis),
        "dsr": probabilistic_sharpe(sharpe_per_period, threshold, observations, skew, kurtosis),
        "note": (
            f"{count} configurations were tried in this session; the best of {count} pure-noise strategies "
            f"would be expected to reach a daily Sharpe of {threshold:.4f} by luck alone."
            if count > 1 else "One configuration was tried, so no selection adjustment applies."
        ),
    }
