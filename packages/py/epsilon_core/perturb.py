"""Perturbation library (spec/PERTURBATIONS.md). The custom category is applied
as configuration overrides; its registration check lives in the runner."""

from __future__ import annotations

import math
import random
import re

from .dates import parse_date, shift_days

REGIME_TEMPLATES = {
    "GFC-2008": {"name": "2008 Financial Crisis", "events": [(0, 30, -15), (16, 20, -20)]},
    "COVID-2020": {"name": "2020 COVID-19 shock", "events": [(0, 15, -25), (24, 10, -30)]},
    "TECH-2021": {"name": "2021 tech correction", "events": [(0, 20, -12)]},
}


def regime_events(template: str, anchor: str) -> list[dict]:
    return [{"code": "ALL", "start": shift_days(anchor, offset), "days": days, "impactPct": impact} for offset, days, impact in REGIME_TEMPLATES[template]["events"]]


def apply_shocks(bars: list[dict], shocks: dict[str, float]) -> list[dict]:
    if not shocks or not bars:
        return bars
    out = [bars[0]]
    factor = 1.0
    for bar in bars[1:]:
        shock = max(-0.95, shocks.get(bar["date"], 0.0))
        factor *= 1 + shock
        out.append({**bar, "open": bar["open"] * factor, "high": bar["high"] * factor, "low": bar["low"] * factor, "close": bar["close"] * factor})
    return out


def _event_shocks(series: dict, events: list[dict], symbols: list[str]) -> dict[str, dict[str, float]]:
    shocks = {symbol: {} for symbol in symbols}
    for event in events:
        start, end = event["start"], shift_days(event["start"], event["days"] - 1)
        for symbol in symbols:
            if event["code"] not in ("ALL", symbol):
                continue
            dates = [bar["date"] for bar in series.get(symbol, []) if start <= bar["date"] <= end]
            if not dates:
                continue
            daily = (1 + event["impactPct"] / 100) ** (1 / len(dates)) - 1
            for date in dates:
                shocks[symbol][date] = (1 + shocks[symbol].get(date, 0.0)) * (1 + daily) - 1
    return shocks


def _tail_shock(edit: dict, rng: random.Random) -> float:
    if rng.random() >= edit["probability"]:
        return 0.0
    model = edit["model"]
    if model == "jump":
        size = rng.choice(edit.get("jumpSizes") or [-0.2, -0.15, -0.1])
        direction = edit.get("direction", "down")
        if direction == "down" and size > 0:
            size = -abs(size)
        if direction == "up" and size < 0:
            size = abs(size)
        return size
    threshold = edit.get("threshold", -0.15)
    if model == "gev":
        u = min(max(rng.random(), 1e-12), 1 - 1e-12)
        c = edit.get("shape", -0.3)
        scale = edit.get("scale", 0.1)
        value = threshold - scale * math.log(-math.log(u)) if abs(c) < 1e-10 else threshold + (scale / c) * (1 - (-math.log(u)) ** -c)
        return max(-0.95, min(value, -0.05))
    if model == "pareto":
        u = rng.random()
        value = -(abs(threshold) / (1 - u) ** (1 / 2.5))
        return max(-0.95, min(value, -0.05))
    variation = rng.uniform(-0.2, 0.2) * abs(threshold)
    return min(threshold + variation, -0.05)


def _tail_shocks(series: dict, edit: dict, symbols: list[str], seed: int, start: str, end: str) -> dict[str, dict[str, float]]:
    out = {}
    for symbol in symbols:
        shocks = {}
        for bar in series.get(symbol, []):
            if not start <= bar["date"] <= end:
                continue
            shock = _tail_shock(edit, random.Random(f"EPSILON-tail-v1:{edit['model']}:{seed}:{symbol}:{bar['date']}"))
            if shock != 0:
                shocks[bar["date"]] = shock
        out[symbol] = shocks
    return out


def _integer(value: object) -> bool:
    # Number.isInteger accepts 2.0 but not true.
    return type(value) is int or (isinstance(value, float) and value.is_integer())


def _validate_date(value: str) -> None:
    if parse_date(value).isoformat() != value:
        raise ValueError("Expected a YYYY-MM-DD date.")


def _validate_events(events: list[dict]) -> None:
    for event in events:
        if not re.fullmatch(r"[A-Z][A-Z0-9.-]{0,9}", event["code"]):
            raise ValueError(f"Invalid event code {event['code']}.")
        _validate_date(event["start"])
        if not _integer(event["days"]) or not 1 <= event["days"] <= 365:
            raise ValueError("Event days must be 1–365.")
        if not -95 < event["impactPct"] < 500:
            raise ValueError("Event impactPct must be in (−95, 500).")


def _valid_text(text: str, limit: int) -> bool:
    # ECMAScript trim and String.length (UTF-16 code units).
    whitespace = "\t\n\v\f\r \xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
    return isinstance(text, str) and len(text) <= limit and bool(text.strip(whitespace)) and len(text.encode("utf-16-le")) <= 2 * limit


def _fmt(value: float) -> str:
    from .canonical import js_number
    return js_number(value)


def apply_perturbation(base: dict, series: dict, perturbation: dict, seed: int = 0) -> dict:
    config = {**base, "universe": list(base["universe"])}
    data = series
    changed: list[str] = []
    seeds, quantile = 1, None
    events: list[dict] = []
    tail = None
    edits = perturbation.get("edits")
    if not isinstance(edits, list) or not edits:
        raise ValueError(f"Perturbation {perturbation['id']} has no edits.")
    for edit in edits:
        category = edit["category"]
        if category == "cost":
            if all(edit.get(key) is None for key in ("fee", "slippage", "minFee")):
                raise ValueError("A cost edit must set at least one of fee, slippage or minFee.")
            for key, label in (("fee", "fee"), ("slippage", "slippage"), ("minFee", "min fee")):
                value = edit.get(key)
                if value is not None:
                    if isinstance(value, bool) or not (math.isfinite(value) and 0 <= value <= 1000):
                        raise ValueError(f"{key} multiplier must be between 0 and 1000.")
                    config[key] = (base.get(key) or 0) * value
                    changed.append(f"{label} ×{_fmt(value)}")
        elif category == "timing":
            if not _integer(edit["lag"]) or not 0 <= edit["lag"] <= 20:
                raise ValueError("lag must be an integer 0–20.")
            lag = int(edit["lag"])
            config["lag"] = (base.get("lag") or 0) + lag
            changed.append(f"signal lag +{lag} bar{'' if lag == 1 else 's'}")
        elif category == "window":
            if not _integer(edit["shiftDays"]) or abs(edit["shiftDays"]) > 730:
                raise ValueError("shiftDays must be an integer within ±730.")
            shift = int(edit["shiftDays"])
            config["start"] = shift_days(config["start"], shift)
            config["end"] = shift_days(config["end"], shift)
            changed.append(f"window {'+' if shift >= 0 else ''}{shift}d")
        elif category == "universe":
            mode = edit.get("mode")
            if mode == "narrow-half":
                narrow = config["universe"][: max(1, math.ceil(len(config["universe"]) / 2))]
                changed.append(f"{','.join(config['universe'])} → {','.join(narrow)}")
                config["universe"] = narrow
            elif mode == "drop":
                if edit["symbol"] not in config["universe"] or len(config["universe"]) < 2:
                    raise ValueError(f"Cannot drop {edit['symbol']}.")
                config["universe"] = [symbol for symbol in config["universe"] if symbol != edit["symbol"]]
                changed.append(f"drop {edit['symbol']}")
            else:
                raise ValueError("Unknown universe mode.")
        elif category == "tail":
            if edit["model"] not in ("jump", "gev", "pareto", "simple"):
                raise ValueError("Unknown tail model.")
            if not 0 <= edit["probability"] <= 0.5:
                raise ValueError("Tail probability must be in [0, 0.5].")
            if not _integer(edit["seeds"]) or not 1 <= edit["seeds"] <= 1000:
                raise ValueError("Tail seeds must be 1–1000.")
            if not 0 <= edit["quantile"] <= 1:
                raise ValueError("Tail quantile must be in [0, 1].")
            tail, seeds, quantile = edit, int(edit["seeds"]), edit["quantile"]
            changed.append(f"{edit['model']} tail p={_fmt(edit['probability'])} × {seeds} seeds (q{math.floor(quantile * 100 + 0.5)})")
        elif category == "scenario":
            if not isinstance(edit.get("events"), list) or not edit["events"]:
                raise ValueError("A scenario edit must include at least one event.")
            _validate_events(edit["events"])
            events.extend(edit["events"])
            changed.append(f"{len(edit['events'])} scripted event{'' if len(edit['events']) == 1 else 's'}")
        elif category == "regime":
            if edit["template"] not in REGIME_TEMPLATES:
                raise ValueError("Unknown regime template.")
            anchor = edit.get("anchor")
            if anchor is None:
                anchor = config["start"]
            else:
                _validate_date(anchor)
            events.extend(regime_events(edit["template"], anchor))
            changed.append(f"{REGIME_TEMPLATES[edit['template']]['name']} template from {anchor}")
        elif category == "custom":
            if not _valid_text(edit["label"], 80):
                raise ValueError("Custom perturbation needs a 1–80 character label.")
            if not _valid_text(edit["rationale"], 500):
                raise ValueError("Custom perturbation needs a 1–500 character rationale.")
            _validate_events(edit.get("events") or [])
            overrides = edit["overrides"]
            prior_params = config.get("params")
            config = {**config, **overrides, "universe": list(overrides.get("universe", config["universe"]))}
            if "params" in overrides:
                config["params"] = {**(prior_params or {}), **overrides["params"]}
            events.extend(edit.get("events") or [])
            changed.append(f"custom: {edit['label']}")
        else:
            raise ValueError(f"Unknown perturbation category {category}.")
    if events or tail:
        symbols = config["universe"]
        event_map = _event_shocks(data, events, symbols) if events else {}
        tail_map = _tail_shocks(data, tail, symbols, seed, config["start"], config["end"]) if tail else {}
        data = dict(data)
        for symbol in symbols:
            merged: dict[str, float] = {}
            for source in (event_map.get(symbol, {}), tail_map.get(symbol, {})):
                for date, shock in source.items():
                    merged[date] = (1 + merged.get(date, 0.0)) * (1 + shock) - 1
            data[symbol] = apply_shocks(data.get(symbol, []), merged)
    return {"config": config, "series": data, "changed": changed, "seeds": seeds, "quantile": quantile}


def category_of(perturbation: dict) -> str:
    categories = list(dict.fromkeys(edit["category"] for edit in perturbation["edits"]))
    return categories[0] if len(categories) == 1 else "joint"
