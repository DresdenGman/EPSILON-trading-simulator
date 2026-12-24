"""Perturbation library (spec/PERTURBATIONS.md). The custom category is applied
as configuration overrides; its registration check lives in the runner."""

from __future__ import annotations

import math
import random

from .dates import shift_days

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
                if key in edit:
                    if not (math.isfinite(edit[key]) and 0 <= edit[key] <= 1000):
                        raise ValueError(f"{key} multiplier must be between 0 and 1000.")
                    config[key] = base.get(key, 0) * edit[key]
                    changed.append(f"{label} ×{_fmt(edit[key])}")
        elif category == "timing":
            if not float(edit["lag"]).is_integer() or not 0 <= edit["lag"] <= 20:
                raise ValueError("lag must be an integer 0–20.")
            config["lag"] = (base.get("lag") or 0) + edit["lag"]
            changed.append(f"signal lag +{edit['lag']} bar{'' if edit['lag'] == 1 else 's'}")
        elif category == "window":
            config["start"] = shift_days(config["start"], edit["shiftDays"])
            config["end"] = shift_days(config["end"], edit["shiftDays"])
            changed.append(f"window {'+' if edit['shiftDays'] >= 0 else ''}{edit['shiftDays']}d")
        elif category == "universe":
            if edit["mode"] == "narrow-half":
                narrow = config["universe"][: max(1, math.ceil(len(config["universe"]) / 2))]
                changed.append(f"{','.join(config['universe'])} → {','.join(narrow)}")
                config["universe"] = narrow
            else:
                if edit["symbol"] not in config["universe"] or len(config["universe"]) < 2:
                    raise ValueError(f"Cannot drop {edit['symbol']}.")
                config["universe"] = [symbol for symbol in config["universe"] if symbol != edit["symbol"]]
                changed.append(f"drop {edit['symbol']}")
        elif category == "tail":
            tail, seeds, quantile = edit, edit["seeds"], edit["quantile"]
            changed.append(f"{edit['model']} tail p={_fmt(edit['probability'])} × {edit['seeds']} seeds (q{math.floor(edit['quantile'] * 100 + 0.5)})")
        elif category == "scenario":
            events.extend(edit["events"])
            changed.append(f"{len(edit['events'])} scripted event{'' if len(edit['events']) == 1 else 's'}")
        elif category == "regime":
            anchor = edit.get("anchor") or config["start"]
            events.extend(regime_events(edit["template"], anchor))
            changed.append(f"{REGIME_TEMPLATES[edit['template']]['name']} template from {anchor}")
        elif category == "custom":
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
