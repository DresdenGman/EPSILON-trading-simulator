"""CSP-v1 controlled synthetic market (spec/DATA.md)."""

from __future__ import annotations

import hashlib
import math
import random
from datetime import date, timedelta

CSP_MODEL_VERSION = "CSP-v1"
CSP_ANCHOR = date(2020, 1, 1)
_memo: dict[str, tuple[date, float, list[dict]]] = {}


def _constants(code: str) -> tuple[float, float, int]:
    stable = int.from_bytes(hashlib.sha256(code.encode("utf-8")).digest()[:8], "big")
    return 50 + stable % 250, ((stable % 900) - 450) / 10_000_000, 1_000_000 + stable % 500_000


def csp_history(code: str, start: str, end: str) -> list[dict]:
    end_day = date.fromisoformat(end)
    start_day = date.fromisoformat(start)
    if end_day < CSP_ANCHOR:
        return []
    base_price, drift, base_volume = _constants(code)
    last, close, bars = _memo.get(code, (CSP_ANCHOR - timedelta(days=1), float(base_price), []))
    day = last + timedelta(days=1)
    while day <= end_day:
        if day.weekday() < 5:
            iso = day.isoformat()
            gap = random.Random(f"{CSP_MODEL_VERSION}:{code}:{iso}:gap")
            ret = random.Random(f"{CSP_MODEL_VERSION}:{code}:{iso}:return")
            rng = random.Random(f"{CSP_MODEL_VERSION}:{code}:{iso}:range")
            vol = random.Random(f"{CSP_MODEL_VERSION}:{code}:{iso}:volume")
            open_ = close * math.exp(gap.uniform(-0.003, 0.003))
            nxt = open_ * math.exp(drift + ret.uniform(-0.018, 0.018))
            spread = max(open_, nxt) * rng.uniform(0.002, 0.012)
            bars.append({
                "date": iso,
                "open": round(open_, 2),
                "high": round(max(open_, nxt) + spread, 2),
                "low": round(max(0.01, min(open_, nxt) - spread), 2),
                "close": round(nxt, 2),
                "volume": int(base_volume * vol.uniform(0.75, 1.25)),
            })
            close = nxt
        day += timedelta(days=1)
    if end_day > last:
        last = end_day
    _memo[code] = (last, close, bars)
    return [dict(bar) for bar in bars if start_day.isoformat() <= bar["date"] <= end]


def csp_series(symbols: list[str], start: str, end: str) -> dict[str, list[dict]]:
    return {symbol: csp_history(symbol, start, end) for symbol in symbols}
