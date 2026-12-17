"""The strategy standard library, read from spec/stdlib.json (single source of truth)."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

_CANDIDATES = [Path(__file__).resolve().parents[3] / "spec" / "stdlib.json", Path(__file__).resolve().parent / "stdlib.json"]


@lru_cache(maxsize=1)
def stdlib() -> dict[str, dict]:
    for path in _CANDIDATES:
        if path.exists():
            return {spec["id"]: spec for spec in json.loads(path.read_text(encoding="utf-8"))["strategies"]}
    raise FileNotFoundError("spec/stdlib.json not found")


def find_strategy(strategy_id: str) -> dict:
    try:
        return stdlib()[strategy_id]
    except KeyError as error:
        raise ValueError(f'Unknown strategy "{strategy_id}".') from error
