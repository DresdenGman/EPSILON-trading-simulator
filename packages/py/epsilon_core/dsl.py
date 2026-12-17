"""Strategy DSL (spec/DSL.md): tokenizer, recursive-descent parser, evaluator."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from typing import Any

SERIES_NAMES = ("open", "high", "low", "close", "volume")
WINDOW_FUNCTIONS = ("sma", "highest", "lowest", "stdev")
SCALAR_FUNCTIONS = ("abs", "min", "max", "ret")
ARITY = {"sma": 2, "highest": 2, "lowest": 2, "stdev": 2, "abs": 1, "min": 2, "max": 2, "ret": 1}
KEYWORDS = {"and", "or", "not"}
MAX_SOURCE = 600
MAX_DEPTH = 40
MAX_WINDOW = 500
NAN = float("nan")

_NUMBER = re.compile(r"(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?")
_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")
_OP = re.compile(r"<=|>=|==|!=|[<>+\-*/()\[\],]")
_ID = re.compile(r"^[a-z0-9][a-z0-9.-]{0,63}$")
_PARAM = re.compile(r"^[a-z_][a-z0-9_]{0,31}$", re.IGNORECASE)


class DslError(ValueError):
    pass


class InsufficientHistory(Exception):
    pass


def _tokenize(source: str) -> list[tuple[str, str, int]]:
    if len(source) > MAX_SOURCE:
        raise DslError(f"Expression is limited to {MAX_SOURCE} characters")
    tokens = []
    index = 0
    while index < len(source):
        if source[index].isspace():
            index += 1
            continue
        for kind, pattern in (("num", _NUMBER), ("name", _NAME), ("op", _OP)):
            match = pattern.match(source, index)
            if match:
                tokens.append((kind, match.group(0), index))
                index = match.end()
                break
        else:
            raise DslError(f'Unexpected character "{source[index]}"')
    tokens.append(("eof", "", len(source)))
    return tokens


def parse(source: str) -> dict:
    tokens = _tokenize(source)
    state = {"pos": 0, "depth": 0}

    def peek():
        return tokens[state["pos"]]

    def take():
        token = tokens[state["pos"]]
        state["pos"] += 1
        return token

    def is_op(value):
        kind, text, _ = peek()
        return kind == "op" and text == value

    def is_kw(value):
        kind, text, _ = peek()
        return kind == "name" and text == value

    def enter():
        state["depth"] += 1
        if state["depth"] > MAX_DEPTH:
            raise DslError("Expression is nested too deeply")

    def leave():
        state["depth"] -= 1

    def expect(value):
        if take()[1] != value:
            raise DslError(f'Expected "{value}"')

    def expr():
        return or_()

    def or_():
        left = and_()
        while is_kw("or"):
            take()
            left = {"kind": "binary", "op": "or", "left": left, "right": and_()}
        return left

    def and_():
        left = not_()
        while is_kw("and"):
            take()
            left = {"kind": "binary", "op": "and", "left": left, "right": not_()}
        return left

    def not_():
        if is_kw("not"):
            take()
            enter()
            arg = not_()
            leave()
            return {"kind": "unary", "op": "not", "arg": arg}
        return cmp()

    def cmp():
        left = add()
        kind, text, _ = peek()
        if kind == "op" and text in ("<", "<=", ">", ">=", "==", "!="):
            take()
            return {"kind": "binary", "op": text, "left": left, "right": add()}
        return left

    def add():
        left = mul()
        while is_op("+") or is_op("-"):
            op = take()[1]
            left = {"kind": "binary", "op": op, "left": left, "right": mul()}
        return left

    def mul():
        left = unary()
        while is_op("*") or is_op("/"):
            op = take()[1]
            left = {"kind": "binary", "op": op, "left": left, "right": unary()}
        return left

    def unary():
        if is_op("-"):
            take()
            enter()
            arg = unary()
            leave()
            return {"kind": "unary", "op": "-", "arg": arg}
        return postfix()

    def postfix():
        node = primary()
        if is_op("["):
            if node["kind"] != "series" or node["offset"] is not None:
                raise DslError("Only a series name can be indexed, e.g. close[-1]")
            take()
            enter()
            offset = expr()
            leave()
            expect("]")
            return {"kind": "series", "name": node["name"], "offset": offset}
        return node

    def primary():
        kind, text, _ = take()
        if kind == "num":
            value = float(text)
            if not math.isfinite(value):
                raise DslError("Number is out of range")
            return {"kind": "num", "value": value}
        if kind == "op" and text == "(":
            enter()
            inner = expr()
            leave()
            expect(")")
            return inner
        if kind == "name":
            if text in KEYWORDS:
                raise DslError(f'Unexpected keyword "{text}"')
            if is_op("("):
                if text not in ARITY:
                    raise DslError(f'Unknown function "{text}"')
                take()
                enter()
                args = []
                if not is_op(")"):
                    args.append(expr())
                    while is_op(","):
                        take()
                        args.append(expr())
                leave()
                expect(")")
                if len(args) != ARITY[text]:
                    raise DslError(f"{text}() takes {ARITY[text]} argument(s)")
                if text in WINDOW_FUNCTIONS and not (args[0]["kind"] == "series" and args[0]["offset"] is None):
                    raise DslError(f"{text}() needs a series name as its first argument")
                return {"kind": "call", "name": text, "args": args}
            if text in SERIES_NAMES:
                return {"kind": "series", "name": text, "offset": None}
            return {"kind": "param", "name": text}
        raise DslError(f'Unexpected "{text or "end of expression"}"')

    tree = expr()
    if peek()[0] != "eof":
        raise DslError(f'Unexpected "{peek()[1]}"')
    return tree


def parameters(node: dict, out: set | None = None) -> set:
    out = set() if out is None else out
    if node["kind"] == "param":
        out.add(node["name"])
    elif node["kind"] == "series" and node["offset"] is not None:
        parameters(node["offset"], out)
    elif node["kind"] == "call":
        for arg in node["args"]:
            parameters(arg, out)
    elif node["kind"] == "unary":
        parameters(node["arg"], out)
    elif node["kind"] == "binary":
        parameters(node["left"], out)
        parameters(node["right"], out)
    return out


def _truthy(value: float) -> bool:
    """ECMAScript ToBoolean on a number: 0, -0 and NaN are false."""
    return value != 0 and not math.isnan(value)


def _is_integer(value: float) -> bool:
    return math.isfinite(value) and float(value).is_integer()


def _js_min(a: float, b: float) -> float:
    return NAN if math.isnan(a) or math.isnan(b) else min(a, b)


def _js_max(a: float, b: float) -> float:
    return NAN if math.isnan(a) or math.isnan(b) else max(a, b)


def _series_at(bars: dict, anchor: int, name: str, back: int) -> float:
    index = anchor - back
    if index < 0:
        raise InsufficientHistory()
    return bars[name][index]


def _integer_arg(value: float, label: str) -> int:
    if not _is_integer(value) or value < 1 or value > MAX_WINDOW:
        raise ValueError(f"{label} must be an integer between 1 and {MAX_WINDOW}; got {value}")
    return int(value)


def evaluate(node: dict, bars: dict, anchor: int, params: dict[str, float]) -> float:
    kind = node["kind"]
    if kind == "num":
        return node["value"]
    if kind == "param":
        value = params.get(node["name"])
        if not isinstance(value, (int, float)) or not math.isfinite(value):
            raise ValueError(f'Parameter "{node["name"]}" has no numeric value')
        return float(value)
    if kind == "series":
        if node["offset"] is None:
            return _series_at(bars, anchor, node["name"], 1)
        offset = evaluate(node["offset"], bars, anchor, params)
        if not _is_integer(offset) or offset > -1 or offset < -MAX_WINDOW:
            raise ValueError(f"Series index must be an integer from -1 to -{MAX_WINDOW} (past bars only); got {offset}")
        return _series_at(bars, anchor, node["name"], int(-offset))
    if kind == "unary":
        value = evaluate(node["arg"], bars, anchor, params)
        return -value if node["op"] == "-" else (0.0 if _truthy(value) else 1.0)
    if kind == "binary":
        op = node["op"]
        if op == "and":
            return 1.0 if _truthy(evaluate(node["left"], bars, anchor, params)) and _truthy(evaluate(node["right"], bars, anchor, params)) else 0.0
        if op == "or":
            return 1.0 if _truthy(evaluate(node["left"], bars, anchor, params)) or _truthy(evaluate(node["right"], bars, anchor, params)) else 0.0
        left = evaluate(node["left"], bars, anchor, params)
        right = evaluate(node["right"], bars, anchor, params)
        if op == "+":
            return left + right
        if op == "-":
            return left - right
        if op == "*":
            return left * right
        if op == "/":
            return NAN if right == 0 else left / right
        compare = {"<": left < right, "<=": left <= right, ">": left > right, ">=": left >= right, "==": left == right, "!=": left != right}
        return 1.0 if compare[op] else 0.0
    name = node["name"]
    args = node["args"]
    if name == "abs":
        return abs(evaluate(args[0], bars, anchor, params))
    if name == "min":
        return _js_min(evaluate(args[0], bars, anchor, params), evaluate(args[1], bars, anchor, params))
    if name == "max":
        return _js_max(evaluate(args[0], bars, anchor, params), evaluate(args[1], bars, anchor, params))
    if name == "ret":
        n = _integer_arg(evaluate(args[0], bars, anchor, params), "ret() length")
        return _series_at(bars, anchor, "close", 1) / _series_at(bars, anchor, "close", 1 + n) - 1
    series = args[0]["name"]
    length = _integer_arg(evaluate(args[1], bars, anchor, params), f"{name}() length")
    start = anchor - length
    if start < 0:
        raise InsufficientHistory()
    values = bars[series][start:anchor]
    if name == "sma":
        total = 0.0
        for value in values:
            total += value
        return total / len(values)
    if name == "highest":
        return max(values)
    if name == "lowest":
        return min(values)
    if len(values) < 2:
        return 0.0
    total = 0.0
    for value in values:
        total += value
    mean = total / len(values)
    squares = 0.0
    for value in values:
        squares += (value - mean) ** 2
    return math.sqrt(squares / (len(values) - 1))


def try_evaluate(node: dict, bars: dict, anchor: int, params: dict) -> float | None:
    try:
        return evaluate(node, bars, anchor, params)
    except InsufficientHistory:
        return None


@dataclass
class CompiledStrategy:
    spec: dict
    params: dict[str, float]
    signal: dict | None
    entry: dict | None
    exit: dict | None
    weight: float
    assets: str


def compile_strategy(spec: dict[str, Any], overrides: dict[str, float] | None = None) -> CompiledStrategy:
    overrides = overrides or {}
    if not _ID.match(spec.get("id", "")):
        raise ValueError("Strategy id must be 1–64 lowercase letters, digits, dots or dashes.")
    name = spec.get("name")
    if not isinstance(name, str) or not name.strip() or len(name) > 80:
        raise ValueError("Strategy name must contain 1–80 characters.")
    has_signal = isinstance(spec.get("signal"), str)
    has_entry = isinstance(spec.get("entry"), str) or isinstance(spec.get("exit"), str)
    if has_signal == has_entry:
        raise ValueError("A strategy needs either `signal` or both `entry` and `exit`.")
    if has_entry and not (isinstance(spec.get("entry"), str) and isinstance(spec.get("exit"), str)):
        raise ValueError("`entry` and `exit` must both be provided.")
    weight = spec.get("weight", 1)
    if not (isinstance(weight, (int, float)) and math.isfinite(weight) and 0 < weight <= 1):
        raise ValueError("weight must be in (0, 1].")
    assets = spec.get("assets", "all")
    if assets not in ("all", "first"):
        raise ValueError('assets must be "all" or "first".')
    declared = spec.get("params") or {}
    params: dict[str, float] = {}
    for key, param in declared.items():
        if not _PARAM.match(key) or key in KEYWORDS or key in SERIES_NAMES:
            raise ValueError(f'Invalid parameter name "{key}".')
        params[key] = param["default"]
    for key, value in overrides.items():
        if key not in params:
            raise ValueError(f'Unknown parameter override "{key}".')
        param = declared[key]
        if param.get("integer") and not _is_integer(value):
            raise ValueError(f'Parameter "{key}" must be an integer.')
        if "min" in param and value < param["min"]:
            raise ValueError(f'Parameter "{key}" must be ≥ {param["min"]}.')
        if "max" in param and value > param["max"]:
            raise ValueError(f'Parameter "{key}" must be ≤ {param["max"]}.')
        params[key] = value
    signal = parse(spec["signal"]) if has_signal else None
    entry = parse(spec["entry"]) if has_entry else None
    exit_ = parse(spec["exit"]) if has_entry else None
    for node in (signal, entry, exit_):
        if node is not None:
            for used in parameters(node):
                if used not in params:
                    raise ValueError(f'Expression uses undeclared parameter "{used}".')
    return CompiledStrategy(spec, params, signal, entry, exit_, float(weight), assets)


def decide(strategy: CompiledStrategy, bars: dict, index: int, lag: int, long: bool) -> tuple[float, bool]:
    anchor = index - lag
    if strategy.signal is not None:
        value = try_evaluate(strategy.signal, bars, anchor, strategy.params)
        if value is None or not math.isfinite(value):
            return 0.0, False
        clamped = max(0.0, min(1.0, value))
        return clamped * strategy.weight, clamped > 0
    if long:
        value = try_evaluate(strategy.exit, bars, anchor, strategy.params)
        still = not (value is not None and math.isfinite(value) and value != 0)
        return (strategy.weight if still else 0.0), still
    value = try_evaluate(strategy.entry, bars, anchor, strategy.params)
    enters = value is not None and math.isfinite(value) and value != 0
    return (strategy.weight if enters else 0.0), enters
