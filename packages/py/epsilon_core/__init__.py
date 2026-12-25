"""EPSILON protocol engine, independent Python implementation.

Written from spec/ (not transpiled from the TypeScript reference) so that the
conformance vectors check two implementations against one specification.
Standard library only.
"""

from .canonical import digest, js_number, js_to_fixed, sha256_hex, stable_stringify
from .csp import CSP_MODEL_VERSION, csp_history, csp_series
from .dsl import DslError, InsufficientHistory, compile_strategy, evaluate, parse
from .engine import EngineError, compute_metrics, run_engine, to_run_result
from .perturb import apply_perturbation
from .runner import run_field
from .stats import deflated_sharpe, expected_max_sharpe, probabilistic_sharpe
from .surface import survival_surface
from .verdict import evaluate_verdict, passes_rule

__all__ = [
    "CSP_MODEL_VERSION", "DslError", "EngineError", "InsufficientHistory", "apply_perturbation", "compile_strategy",
    "compute_metrics", "csp_history", "csp_series", "deflated_sharpe", "digest", "evaluate", "evaluate_verdict",
    "expected_max_sharpe", "js_number", "js_to_fixed", "parse", "passes_rule", "probabilistic_sharpe", "run_engine",
    "run_field", "sha256_hex", "stable_stringify", "survival_surface","to_run_result",
]
