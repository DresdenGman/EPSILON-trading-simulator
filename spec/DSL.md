# Strategy language

A strategy is data: an expression evaluated per symbol and date. It cannot read
the future, perform I/O or loop.

```
expr    := or
or      := and ("or" and)*
and     := not ("and" not)*
not     := "not" not | cmp
cmp     := add (("<" | "<=" | ">" | ">=" | "==" | "!=") add)?
add     := mul (("+" | "-") mul)*
mul     := unary (("*" | "/") unary)*
unary   := "-" unary | postfix
postfix := primary ("[" expr "]")?
primary := number | name | name "(" expr ("," expr)* ")" | "(" expr ")"
```

- Series: `open high low close volume`. `close[-k]` is the value `k` bars
  before the decision bar (`k` an integer 1–500); a bare `close` means
  `close[-1]`. Non-negative indexes are errors (no look-ahead).
- Functions: `sma(s, n)`, `highest(s, n)`, `lowest(s, n)`, `stdev(s, n)`
  (sample, 0 when `n < 2`) over the `n` bars before the decision bar;
  `ret(n) = close[-1] / close[-1-n] − 1`; `abs(x)`, `min(a, b)`, `max(a, b)`
  (NaN-propagating).
- Other names are parameters and MUST be declared with a numeric default.
- Booleans are 1/0. `a / 0` is NaN. NaN, 0 and −0 are false. `and`/`or`
  short-circuit.
- Needing a bar before the start of the series is *insufficient history*: the
  strategy is flat for that bar (warm-up). Any other evaluation error fails the
  run.
- Limits: 600 characters, nesting depth 40.

## Specification object

```json
{ "id": "moving-average-20", "name": "Moving Average (20-day)",
  "signal": "close[-1] > sma(close, lookback)",
  "params": { "lookback": { "default": 20, "min": 2, "max": 250, "integer": true } },
  "weight": 1, "assets": "all" }
```

Either `signal` (target exposure, clamped to [0, 1]; a non-finite value means
flat) or both `entry` and `exit` (long/flat state machine: enter when `entry`
is true while flat, leave when `exit` is true while long). `weight` ∈ (0, 1]
scales exposure. `assets` is `all` or `first`.

`stdlib.json` lists the standard library: the three instrument strategies
(exact; locked by `packages/core/tests/golden-case-001.test.ts`) and the six
legacy Python strategies (translated; each entry's `notes` states how).
