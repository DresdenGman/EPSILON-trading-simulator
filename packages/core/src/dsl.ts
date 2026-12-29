// EPSILON strategy DSL.
//
// A strategy is data, not code: a small expression language evaluated
// deterministically and safely in browsers, workers and Node. Grammar:
//
//   expr    := or
//   or      := and ("or" and)*
//   and     := not ("and" not)*
//   not     := "not" not | cmp
//   cmp     := add (("<" | "<=" | ">" | ">=" | "==" | "!=") add)?
//   add     := mul (("+" | "-") mul)*
//   mul     := unary (("*" | "/") unary)*
//   unary   := "-" unary | postfix
//   postfix := primary ("[" expr "]")?
//   primary := number | name | name "(" expr ("," expr)* ")" | "(" expr ")"
//
// Series names: open, high, low, close, volume. `close[-k]` is the close k
// bars before the decision bar, so `close[-1]` is the prior close (the most
// recent information available). A bare `close` means `close[-1]`.
// Functions: sma(series, n), highest(series, n), lowest(series, n),
// stdev(series, n), ret(n) = close[-1] / close[-1-n] - 1, abs(x), min(a, b),
// max(a, b). Other names are strategy parameters. Booleans evaluate to 1 / 0.
// If an expression needs history that does not exist yet, the strategy is
// flat for that bar (warm-up), matching the original instrument behaviour.

export const SERIES_NAMES = ["open", "high", "low", "close", "volume"] as const;
export type SeriesName = (typeof SERIES_NAMES)[number];
const WINDOW_FUNCTIONS = ["sma", "highest", "lowest", "stdev"] as const;
const SCALAR_FUNCTIONS = ["abs", "min", "max", "ret"] as const;
const KEYWORDS = new Set(["and", "or", "not"]);
const MAX_SOURCE = 600;
const MAX_DEPTH = 40;
const MAX_WINDOW = 500;

export type Node =
  | { kind: "num"; value: number }
  | { kind: "param"; name: string }
  | { kind: "series"; name: SeriesName; offset: Node | null }
  | { kind: "call"; name: string; args: Node[] }
  | { kind: "unary"; op: "-" | "not"; arg: Node }
  | { kind: "binary"; op: string; left: Node; right: Node };

type Token = { type: "num" | "name" | "op" | "eof"; value: string; pos: number };

export class DslError extends Error {
  readonly position: number;
  constructor(message: string, position: number) {
    super(`${message} (at character ${position + 1})`);
    this.position = position;
  }
}

class InsufficientHistory extends Error {}

function tokenize(source: string): Token[] {
  if (source.length > MAX_SOURCE) throw new DslError(`Expression is limited to ${MAX_SOURCE} characters`, MAX_SOURCE);
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) { index += 1; continue; }
    const number = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(source.slice(index));
    if (number) { tokens.push({ type: "num", value: number[0], pos: index }); index += number[0].length; continue; }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(index));
    if (name) { tokens.push({ type: "name", value: name[0], pos: index }); index += name[0].length; continue; }
    const op = /^(?:<=|>=|==|!=|[<>+\-*/()[\],])/.exec(source.slice(index));
    if (op) { tokens.push({ type: "op", value: op[0], pos: index }); index += op[0].length; continue; }
    throw new DslError(`Unexpected character "${char}"`, index);
  }
  tokens.push({ type: "eof", value: "", pos: source.length });
  return tokens;
}

export function parse(source: string): Node {
  const tokens = tokenize(source);
  let position = 0;
  let depth = 0;
  const peek = () => tokens[position];
  const next = () => tokens[position++];
  const expect = (value: string) => {
    const token = next();
    if (token.value !== value) throw new DslError(`Expected "${value}" but found "${token.value || "end of expression"}"`, token.pos);
  };
  const enter = (pos: number) => { depth += 1; if (depth > MAX_DEPTH) throw new DslError("Expression is nested too deeply", pos); };

  function expr(): Node { return or(); }
  function or(): Node {
    let left = and();
    while (peek().type === "name" && peek().value === "or") { next(); left = { kind: "binary", op: "or", left, right: and() }; }
    return left;
  }
  function and(): Node {
    let left = not();
    while (peek().type === "name" && peek().value === "and") { next(); left = { kind: "binary", op: "and", left, right: not() }; }
    return left;
  }
  function not(): Node {
    if (peek().type === "name" && peek().value === "not") { const token = next(); enter(token.pos); const arg = not(); depth -= 1; return { kind: "unary", op: "not", arg }; }
    return cmp();
  }
  function cmp(): Node {
    const left = add();
    if (peek().type === "op" && ["<", "<=", ">", ">=", "==", "!="].includes(peek().value)) {
      const op = next().value;
      return { kind: "binary", op, left, right: add() };
    }
    return left;
  }
  function add(): Node {
    let left = mul();
    while (peek().type === "op" && (peek().value === "+" || peek().value === "-")) { const op = next().value; left = { kind: "binary", op, left, right: mul() }; }
    return left;
  }
  function mul(): Node {
    let left = unary();
    while (peek().type === "op" && (peek().value === "*" || peek().value === "/")) { const op = next().value; left = { kind: "binary", op, left, right: unary() }; }
    return left;
  }
  function unary(): Node {
    if (peek().type === "op" && peek().value === "-") { const token = next(); enter(token.pos); const arg = unary(); depth -= 1; return { kind: "unary", op: "-", arg }; }
    return postfix();
  }
  function postfix(): Node {
    const token = peek();
    const node = primary();
    if (peek().type === "op" && peek().value === "[") {
      if (node.kind !== "series" || node.offset !== null) throw new DslError("Only a series name can be indexed, e.g. close[-1]", peek().pos);
      next();
      enter(token.pos);
      const offset = expr();
      depth -= 1;
      expect("]");
      return { kind: "series", name: node.name, offset };
    }
    return node;
  }
  function primary(): Node {
    const token = next();
    if (token.type === "num") {
      const value = Number(token.value);
      if (!Number.isFinite(value)) throw new DslError("Number is out of range", token.pos);
      return { kind: "num", value };
    }
    if (token.type === "op" && token.value === "(") { enter(token.pos); const inner = expr(); depth -= 1; expect(")"); return inner; }
    if (token.type === "name") {
      if (KEYWORDS.has(token.value)) throw new DslError(`Unexpected keyword "${token.value}"`, token.pos);
      if (peek().type === "op" && peek().value === "(") {
        const name = token.value;
        if (![...WINDOW_FUNCTIONS, ...SCALAR_FUNCTIONS].includes(name as never)) throw new DslError(`Unknown function "${name}"`, token.pos);
        next();
        enter(token.pos);
        const args: Node[] = [];
        if (!(peek().type === "op" && peek().value === ")")) {
          args.push(expr());
          while (peek().type === "op" && peek().value === ",") { next(); args.push(expr()); }
        }
        depth -= 1;
        expect(")");
        const arity: Record<string, number> = { sma: 2, highest: 2, lowest: 2, stdev: 2, abs: 1, min: 2, max: 2, ret: 1 };
        if (args.length !== arity[name]) throw new DslError(`${name}() takes ${arity[name]} argument(s)`, token.pos);
        if ((WINDOW_FUNCTIONS as readonly string[]).includes(name) && !(args[0].kind === "series" && args[0].offset === null)) {
          throw new DslError(`${name}() needs a series name as its first argument, e.g. ${name}(close, 20)`, token.pos);
        }
        return { kind: "call", name, args };
      }
      if ((SERIES_NAMES as readonly string[]).includes(token.value)) return { kind: "series", name: token.value as SeriesName, offset: null };
      return { kind: "param", name: token.value };
    }
    throw new DslError(`Unexpected "${token.value || "end of expression"}"`, token.pos);
  }

  const tree = expr();
  if (peek().type !== "eof") throw new DslError(`Unexpected "${peek().value}"`, peek().pos);
  return tree;
}

export function parameters(node: Node, out = new Set<string>()): Set<string> {
  if (node.kind === "param") out.add(node.name);
  if (node.kind === "series" && node.offset) parameters(node.offset, out);
  if (node.kind === "call") node.args.forEach((arg) => parameters(arg, out));
  if (node.kind === "unary") parameters(node.arg, out);
  if (node.kind === "binary") { parameters(node.left, out); parameters(node.right, out); }
  return out;
}

export type BarArrays = Record<SeriesName, number[]>;

export type EvalContext = { bars: BarArrays; anchor: number; params: Record<string, number> };

function integerArg(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 1 || value > MAX_WINDOW) throw new Error(`${label} must be an integer between 1 and ${MAX_WINDOW}; got ${value}`);
  return value;
}

function seriesAt(context: EvalContext, name: SeriesName, back: number): number {
  const index = context.anchor - back;
  if (index < 0) throw new InsufficientHistory();
  return context.bars[name][index];
}

function windowValues(context: EvalContext, name: SeriesName, length: number): number[] {
  const from = context.anchor - length;
  if (from < 0) throw new InsufficientHistory();
  return context.bars[name].slice(from, context.anchor);
}

export function evaluate(node: Node, context: EvalContext): number {
  switch (node.kind) {
    case "num": return node.value;
    case "param": {
      const value = context.params[node.name];
      if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Parameter "${node.name}" has no numeric value`);
      return value;
    }
    case "series": {
      if (node.offset === null) return seriesAt(context, node.name, 1);
      const offset = evaluate(node.offset, context);
      if (!Number.isInteger(offset) || offset > -1 || offset < -MAX_WINDOW) throw new Error(`Series index must be an integer from -1 to -${MAX_WINDOW} (past bars only); got ${offset}`);
      return seriesAt(context, node.name, -offset);
    }
    case "unary": {
      const value = evaluate(node.arg, context);
      return node.op === "-" ? -value : value ? 0 : 1;
    }
    case "binary": {
      if (node.op === "and") return evaluate(node.left, context) && evaluate(node.right, context) ? 1 : 0;
      if (node.op === "or") return evaluate(node.left, context) || evaluate(node.right, context) ? 1 : 0;
      const left = evaluate(node.left, context);
      const right = evaluate(node.right, context);
      switch (node.op) {
        case "+": return left + right;
        case "-": return left - right;
        case "*": return left * right;
        case "/": return right === 0 ? Number.NaN : left / right;
        case "<": return left < right ? 1 : 0;
        case "<=": return left <= right ? 1 : 0;
        case ">": return left > right ? 1 : 0;
        case ">=": return left >= right ? 1 : 0;
        case "==": return left === right ? 1 : 0;
        case "!=": return left !== right ? 1 : 0;
      }
      throw new Error(`Unknown operator ${node.op}`);
    }
    case "call": {
      const { name, args } = node;
      if (name === "abs") return Math.abs(evaluate(args[0], context));
      if (name === "min") return Math.min(evaluate(args[0], context), evaluate(args[1], context));
      if (name === "max") return Math.max(evaluate(args[0], context), evaluate(args[1], context));
      if (name === "ret") {
        const n = integerArg(evaluate(args[0], context), "ret() length");
        return seriesAt(context, "close", 1) / seriesAt(context, "close", 1 + n) - 1;
      }
      const series = (args[0] as { name: SeriesName }).name;
      const length = integerArg(evaluate(args[1], context), `${name}() length`);
      const values = windowValues(context, series, length);
      if (name === "sma") return values.reduce((sum, value) => sum + value, 0) / values.length;
      if (name === "highest") return Math.max(...values);
      if (name === "lowest") return Math.min(...values);
      if (values.length < 2) return 0;
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
    }
  }
}

/** Evaluate, returning null when history is insufficient (warm-up). */
export function tryEvaluate(node: Node, context: EvalContext): number | null {
  try {
    return evaluate(node, context);
  } catch (error) {
    if (error instanceof InsufficientHistory) return null;
    throw error;
  }
}

// ---------- Strategy specification ----------

export type ParamSpec = { default: number; axis?: number[]; min?: number; max?: number; integer?: boolean; description?: string };

export type StrategySpec = {
  id: string;
  name: string;
  /** Target exposure per asset in [0, 1]; mutually exclusive with entry/exit. */
  signal?: string;
  /** Stateful long/flat: enter when entry is true while flat, exit when exit is true while long. */
  entry?: string;
  exit?: string;
  /** Fraction of each asset's equal allocation that is deployed when long (default 1). */
  weight?: number;
  /** "all" trades every asset in the universe; "first" trades only the first. */
  assets?: "all" | "first";
  params?: Record<string, ParamSpec>;
  source?: string;
  notes?: string;
};

export type CompiledStrategy = {
  spec: StrategySpec;
  params: Record<string, number>;
  signal: Node | null;
  entry: Node | null;
  exit: Node | null;
  weight: number;
  assets: "all" | "first";
};

const ID = /^[a-z0-9][a-z0-9.-]{0,63}$/;

function validateParameterBounds(name: string, param: ParamSpec, value: number): void {
  if (param.integer && !Number.isInteger(value)) throw new Error(`Parameter "${name}" must be an integer.`);
  if (param.min !== undefined && value < param.min) throw new Error(`Parameter "${name}" must be ≥ ${param.min}.`);
  if (param.max !== undefined && value > param.max) throw new Error(`Parameter "${name}" must be ≤ ${param.max}.`);
}

export function compileStrategy(spec: StrategySpec, overrides: Record<string, number> = {}): CompiledStrategy {
  if (!spec || typeof spec !== "object") throw new Error("Strategy must be an object.");
  if (!ID.test(spec.id ?? "")) throw new Error("Strategy id must be 1–64 lowercase letters, digits, dots or dashes.");
  if (typeof spec.name !== "string" || !spec.name.trim() || spec.name.length > 80) throw new Error("Strategy name must contain 1–80 characters.");
  const hasSignal = typeof spec.signal === "string";
  const hasEntry = typeof spec.entry === "string" || typeof spec.exit === "string";
  if (hasSignal === hasEntry) throw new Error("A strategy needs either `signal` or both `entry` and `exit`.");
  if (hasEntry && (typeof spec.entry !== "string" || typeof spec.exit !== "string")) throw new Error("`entry` and `exit` must both be provided.");
  const weight = spec.weight ?? 1;
  if (!Number.isFinite(weight) || weight <= 0 || weight > 1) throw new Error("weight must be in (0, 1].");
  const assets = spec.assets ?? "all";
  if (assets !== "all" && assets !== "first") throw new Error('assets must be "all" or "first".');

  const declared = spec.params ?? {};
  const params: Record<string, number> = {};
  for (const [name, param] of Object.entries(declared)) {
    if (!/^[a-z_][a-z0-9_]{0,31}$/i.test(name) || KEYWORDS.has(name) || (SERIES_NAMES as readonly string[]).includes(name)) throw new Error(`Invalid parameter name "${name}".`);
    if (!Number.isFinite(param?.default)) throw new Error(`Parameter "${name}" needs a numeric default.`);
    validateParameterBounds(name, param, param.default);
    if (param.axis !== undefined && !Array.isArray(param.axis)) throw new Error(`Parameter "${name}" axis must be an array.`);
    for (const value of param.axis ?? []) {
      if (!Number.isFinite(value)) throw new Error(`Parameter "${name}" axis values must be finite numbers.`);
      validateParameterBounds(name, param, value);
    }
    params[name] = param.default;
  }
  for (const [name, value] of Object.entries(overrides)) {
    if (!(name in params)) throw new Error(`Unknown parameter override "${name}".`);
    if (!Number.isFinite(value)) throw new Error(`Override for "${name}" must be a finite number.`);
    const param = declared[name];
    validateParameterBounds(name, param, value);
    params[name] = value;
  }

  const signal = hasSignal ? parse(spec.signal as string) : null;
  const entry = hasEntry ? parse(spec.entry as string) : null;
  const exit = hasEntry ? parse(spec.exit as string) : null;
  for (const node of [signal, entry, exit]) {
    if (!node) continue;
    for (const name of parameters(node)) if (!(name in params)) throw new Error(`Expression uses undeclared parameter "${name}".`);
  }
  return { spec, params, signal, entry, exit, weight, assets };
}

/**
 * Per-bar target exposure for one asset, in [0, 1]. `state` carries the
 * long/flat state for entry/exit strategies; returns the new state.
 */
export function decide(strategy: CompiledStrategy, bars: BarArrays, index: number, lag: number, long: boolean): { exposure: number; long: boolean } {
  const context: EvalContext = { bars, anchor: index - lag, params: strategy.params };
  if (strategy.signal) {
    const value = tryEvaluate(strategy.signal, context);
    if (value === null || !Number.isFinite(value)) return { exposure: 0, long: false };
    const clamped = Math.max(0, Math.min(1, value));
    return { exposure: clamped * strategy.weight, long: clamped > 0 };
  }
  if (long) {
    const exit = tryEvaluate(strategy.exit as Node, context);
    const stillLong = !(exit !== null && Number.isFinite(exit) && exit !== 0);
    return { exposure: stillLong ? strategy.weight : 0, long: stillLong };
  }
  const entry = tryEvaluate(strategy.entry as Node, context);
  const enters = entry !== null && Number.isFinite(entry) && entry !== 0;
  return { exposure: enters ? strategy.weight : 0, long: enters };
}
