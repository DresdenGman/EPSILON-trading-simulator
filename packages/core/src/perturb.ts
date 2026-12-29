import { digest } from "./hash.ts";
import { PyRandom } from "./pyrandom.ts";
import { isIsoDate, shiftDays, toTime } from "./dates.ts";
import type { Bar, RunConfig, Series } from "./types.ts";

// The unified perturbation library. A perturbation is a list of atomic edits;
// one edit is an atomic stress, several edits form a joint stress. Eight
// categories cover every stress that has existed in EPSILON:
//
//   cost      fee / slippage / minimum-fee multipliers   (instrument, website)
//   timing    extra signal lag in bars                    (new)
//   window    shift start and end by N calendar days      (instrument)
//   universe  first half of the universe, or drop one     (instrument, website)
//   tail      seeded jump-diffusion / GEV / Pareto shocks (archive/analysis/stress_test.py)
//   scenario  scripted news shocks {code, start, days, impactPct} (mock.py)
//   regime    crisis shock templates GFC-2008 / COVID-2020 / TECH-2021 (mock.py)
//   custom    a participant-registered change, hashed before the run (Assumption Clinic)

export type CostEdit = { category: "cost"; fee?: number; slippage?: number; minFee?: number };
export type TimingEdit = { category: "timing"; lag: number };
export type WindowEdit = { category: "window"; shiftDays: number };
export type UniverseEdit = { category: "universe"; mode: "narrow-half" } | { category: "universe"; mode: "drop"; symbol: string };
export type TailModel = "jump" | "gev" | "pareto" | "simple";
export type TailEdit = {
  category: "tail";
  model: TailModel;
  /** Daily event probability per asset. */
  probability: number;
  /** Jump sizes as fractions, e.g. -0.10 (jump model). */
  jumpSizes?: number[];
  direction?: "down" | "up" | "both";
  /** GEV shape / location / scale, Pareto scale = |threshold|. */
  shape?: number;
  threshold?: number;
  scale?: number;
  /** Number of seeded paths and the reported quantile of the rule metric. */
  seeds: number;
  quantile: number;
};
export type ScenarioEvent = { code: string; start: string; days: number; impactPct: number };
export type ScenarioEdit = { category: "scenario"; events: ScenarioEvent[] };
export type RegimeTemplate = "GFC-2008" | "COVID-2020" | "TECH-2021";
export type RegimeEdit = { category: "regime"; template: RegimeTemplate; anchor?: string };
export type CustomOverrides = Partial<Pick<RunConfig, "fee" | "slippage" | "minFee" | "lag" | "start" | "end" | "universe" | "params">>;
export type CustomEdit = {
  category: "custom";
  label: string;
  rationale: string;
  overrides: CustomOverrides;
  events?: ScenarioEvent[];
  author?: string;
  /** ISO timestamp at which the perturbation was registered (before the run). */
  registeredAt: string;
  /** digest() of this edit without registrationHash. */
  registrationHash: string;
};

export type Edit = CostEdit | TimingEdit | WindowEdit | UniverseEdit | TailEdit | ScenarioEdit | RegimeEdit | CustomEdit;
export type Category = Edit["category"];
export const CATEGORIES: readonly Category[] = ["cost", "timing", "window", "universe", "tail", "scenario", "regime", "custom"];

export type Perturbation = { id: string; label: string; edits: Edit[] };

// Shock templates translated from mock.py challenge presets. mock.py added
// impact_pct to each day's quoted change without compounding; on a continuous
// path that would be a −15% move every day for a month. Here impactPct is the
// total move of each event, spread geometrically over its trading days.
export const REGIME_TEMPLATES: Record<RegimeTemplate, { name: string; period: [string, string]; events: Array<{ offsetDays: number; days: number; impactPct: number }> }> = {
  "GFC-2008": { name: "2008 Financial Crisis", period: ["2008-09-15", "2009-03-09"], events: [{ offsetDays: 0, days: 30, impactPct: -15 }, { offsetDays: 16, days: 20, impactPct: -20 }] },
  "COVID-2020": { name: "2020 COVID-19 shock", period: ["2020-02-20", "2020-04-30"], events: [{ offsetDays: 0, days: 15, impactPct: -25 }, { offsetDays: 24, days: 10, impactPct: -30 }] },
  "TECH-2021": { name: "2021 tech correction", period: ["2021-02-15", "2021-03-31"], events: [{ offsetDays: 0, days: 20, impactPct: -12 }] },
};

export const TAIL_PRESETS: Record<"moderate" | "default" | "aggressive", Omit<TailEdit, "category" | "seeds" | "quantile">> = {
  moderate: { model: "jump", probability: 0.02, jumpSizes: [-0.15, -0.1, -0.05], direction: "down" },
  default: { model: "jump", probability: 0.02, jumpSizes: [-0.2, -0.15, -0.1], direction: "down" },
  aggressive: { model: "jump", probability: 0.05, jumpSizes: [-0.25, -0.2, -0.15, -0.1], direction: "down" },
};

export function registerCustom(edit: Omit<CustomEdit, "registrationHash" | "registeredAt">, registeredAt = new Date().toISOString()): CustomEdit {
  const body = { ...edit, registeredAt };
  return { ...body, registrationHash: digest(body) };
}

export function verifyRegistration(edit: CustomEdit, runStartedAt: string): { ok: boolean; reason?: string } {
  const { registrationHash, ...body } = edit;
  if (digest(body) !== registrationHash) return { ok: false, reason: "Registration hash does not match the perturbation content." };
  if (!(Date.parse(edit.registeredAt) <= Date.parse(runStartedAt))) return { ok: false, reason: "The perturbation was registered after the run started." };
  return { ok: true };
}

function validateEdit(edit: Edit, universe: string[]) {
  const finiteMultiplier = (value: number | undefined, name: string) => {
    if (value !== undefined && !(Number.isFinite(value) && value >= 0 && value <= 1000)) throw new Error(`${name} multiplier must be between 0 and 1000.`);
  };
  switch (edit.category) {
    case "cost":
      if (edit.fee == null && edit.slippage == null && edit.minFee == null) throw new Error("A cost edit must set at least one of fee, slippage or minFee.");
      finiteMultiplier(edit.fee, "fee"); finiteMultiplier(edit.slippage, "slippage"); finiteMultiplier(edit.minFee, "minFee"); return;
    case "timing": if (!Number.isInteger(edit.lag) || edit.lag < 0 || edit.lag > 20) throw new Error("lag must be an integer 0–20."); return;
    case "window": if (!Number.isInteger(edit.shiftDays) || Math.abs(edit.shiftDays) > 730) throw new Error("shiftDays must be an integer within ±730."); return;
    case "universe":
      if (edit.mode !== "narrow-half" && edit.mode !== "drop") throw new Error("Unknown universe mode.");
      if (edit.mode === "drop" && !universe.includes(edit.symbol)) throw new Error(`Cannot drop ${edit.symbol}: not in the universe.`);
      if (edit.mode === "drop" && universe.length < 2) throw new Error("Cannot drop the only asset.");
      return;
    case "tail":
      if (!["jump", "gev", "pareto", "simple"].includes(edit.model)) throw new Error("Unknown tail model.");
      if (!(edit.probability >= 0 && edit.probability <= 0.5)) throw new Error("Tail probability must be in [0, 0.5].");
      if (!Number.isInteger(edit.seeds) || edit.seeds < 1 || edit.seeds > 1000) throw new Error("Tail seeds must be 1–1000.");
      if (!(edit.quantile >= 0 && edit.quantile <= 1)) throw new Error("Tail quantile must be in [0, 1].");
      return;
    case "scenario":
      if (!Array.isArray(edit.events) || edit.events.length === 0) throw new Error("A scenario edit must include at least one event.");
      edit.events.forEach(validateEvent);
      return;
    case "regime": if (!(edit.template in REGIME_TEMPLATES)) throw new Error("Unknown regime template."); if (edit.anchor && !isIsoDate(edit.anchor)) throw new Error("Regime anchor must be an ISO date."); return;
    default: throw new Error(`Unknown perturbation category "${(edit as { category: string }).category}".`);
    case "custom":
      if (!edit.label?.trim() || edit.label.length > 80) throw new Error("Custom perturbation needs a 1–80 character label.");
      if (!edit.rationale?.trim() || edit.rationale.length > 500) throw new Error("Custom perturbation needs a 1–500 character rationale written before the run.");
      (edit.events ?? []).forEach(validateEvent);
      return;
  }
}

function validateEvent(event: ScenarioEvent) {
  if (!(event.code === "ALL" || /^[A-Z][A-Z0-9.-]{0,9}$/.test(event.code))) throw new Error(`Invalid event code ${event.code}.`);
  if (!isIsoDate(event.start)) throw new Error("Event start must be an ISO date.");
  if (!Number.isInteger(event.days) || event.days < 1 || event.days > 365) throw new Error("Event days must be 1–365.");
  if (!(event.impactPct > -95 && event.impactPct < 500)) throw new Error("Event impactPct must be in (−95, 500).");
}

/** Multiply the close-to-close returns of a bar series by (1 + shock) on shocked dates. */
export function applyShocks(bars: Bar[], shocks: Map<string, number>): Bar[] {
  if (!shocks.size || !bars.length) return bars;
  const out: Bar[] = [bars[0]];
  let factor = 1;
  for (let index = 1; index < bars.length; index += 1) {
    const shock = Math.max(-0.95, shocks.get(bars[index].date) ?? 0);
    factor *= 1 + shock;
    const bar = bars[index];
    out.push({ ...bar, open: bar.open * factor, high: bar.high * factor, low: bar.low * factor, close: bar.close * factor });
  }
  return out;
}

function eventShocks(series: Series, events: ScenarioEvent[], symbols: string[]): Record<string, Map<string, number>> {
  const shocks: Record<string, Map<string, number>> = Object.fromEntries(symbols.map((symbol) => [symbol, new Map<string, number>()]));
  for (const event of events) {
    const from = toTime(event.start);
    const to = toTime(shiftDays(event.start, event.days - 1));
    for (const symbol of symbols) {
      if (event.code !== "ALL" && event.code !== symbol) continue;
      const dates = (series[symbol] ?? []).map((bar) => bar.date).filter((date) => toTime(date) >= from && toTime(date) <= to);
      if (!dates.length) continue;
      const daily = (1 + event.impactPct / 100) ** (1 / dates.length) - 1;
      for (const date of dates) {
        const existing = shocks[symbol].get(date) ?? 0;
        shocks[symbol].set(date, (1 + existing) * (1 + daily) - 1);
      }
    }
  }
  return shocks;
}

export function regimeEvents(template: RegimeTemplate, anchor: string): ScenarioEvent[] {
  return REGIME_TEMPLATES[template].events.map((event) => ({ code: "ALL", start: shiftDays(anchor, event.offsetDays), days: event.days, impactPct: event.impactPct }));
}

// Tail draws follow the scipy-free fallbacks in archive/analysis/stress_test.py,
// but every draw (including the uniform for the inverse CDF) comes from the
// seeded per-day stream so runs are reproducible in any language.
function tailShock(edit: TailEdit, rng: PyRandom): number {
  if (rng.random() >= edit.probability) return 0;
  if (edit.model === "jump") {
    let size = rng.choice(edit.jumpSizes?.length ? edit.jumpSizes : [-0.2, -0.15, -0.1]);
    if ((edit.direction ?? "down") === "down" && size > 0) size = -Math.abs(size);
    if (edit.direction === "up" && size < 0) size = Math.abs(size);
    return size;
  }
  const threshold = edit.threshold ?? -0.15;
  if (edit.model === "gev") {
    const u = Math.min(Math.max(rng.random(), 1e-12), 1 - 1e-12);
    const c = edit.shape ?? -0.3;
    const scale = edit.scale ?? 0.1;
    const value = Math.abs(c) < 1e-10 ? threshold - scale * Math.log(-Math.log(u)) : threshold + (scale / c) * (1 - (-Math.log(u)) ** -c);
    return Math.max(-0.95, Math.min(value, -0.05));
  }
  if (edit.model === "pareto") {
    const u = rng.random();
    const value = -(Math.abs(threshold) / (1 - u) ** (1 / 2.5));
    return Math.max(-0.95, Math.min(value, -0.05));
  }
  const variation = rng.uniform(-0.2, 0.2) * Math.abs(threshold);
  return Math.min(threshold + variation, -0.05);
}

function tailShocks(series: Series, edit: TailEdit, symbols: string[], seed: number, start: string, end: string): Record<string, Map<string, number>> {
  const from = toTime(start);
  const to = toTime(end);
  return Object.fromEntries(symbols.map((symbol) => {
    const map = new Map<string, number>();
    for (const bar of series[symbol] ?? []) {
      const time = toTime(bar.date);
      if (time < from || time > to) continue;
      const shock = tailShock(edit, new PyRandom(`EPSILON-tail-v1:${edit.model}:${seed}:${symbol}:${bar.date}`));
      if (shock !== 0) map.set(bar.date, shock);
    }
    return [symbol, map];
  }));
}

export type Applied = { config: RunConfig; series: Series; changed: string[]; seeds: number; quantile: number | null };

/**
 * Apply a perturbation to a configuration and its data. `seed` selects the
 * tail path (0-based); perturbations without a tail edit ignore it.
 */
export function applyPerturbation(base: RunConfig, series: Series, perturbation: Perturbation, seed = 0): Applied {
  let config: RunConfig = { ...base, universe: [...base.universe] };
  let data = series;
  const changed: string[] = [];
  let seeds = 1;
  let quantile: number | null = null;
  const events: ScenarioEvent[] = [];
  let tail: TailEdit | null = null;

  if (!Array.isArray(perturbation.edits) || perturbation.edits.length === 0) throw new Error(`Perturbation ${perturbation.id} has no edits.`);
  for (const edit of perturbation.edits) {
    validateEdit(edit, config.universe);
    switch (edit.category) {
      case "cost":
        if (edit.fee !== undefined) { config.fee = base.fee * edit.fee; changed.push(`fee ×${edit.fee}`); }
        if (edit.slippage !== undefined) { config.slippage = base.slippage * edit.slippage; changed.push(`slippage ×${edit.slippage}`); }
        if (edit.minFee !== undefined) { config.minFee = (base.minFee ?? 0) * edit.minFee; changed.push(`min fee ×${edit.minFee}`); }
        break;
      case "timing": config.lag = (base.lag ?? 0) + edit.lag; changed.push(`signal lag +${edit.lag} bar${edit.lag === 1 ? "" : "s"}`); break;
      case "window":
        config.start = shiftDays(config.start, edit.shiftDays);
        config.end = shiftDays(config.end, edit.shiftDays);
        changed.push(`window ${edit.shiftDays >= 0 ? "+" : ""}${edit.shiftDays}d`);
        break;
      case "universe":
        if (edit.mode === "narrow-half") {
          const narrow = config.universe.slice(0, Math.max(1, Math.ceil(config.universe.length / 2)));
          changed.push(`${config.universe.join(",")} → ${narrow.join(",")}`);
          config.universe = narrow;
        } else {
          config.universe = config.universe.filter((symbol) => symbol !== edit.symbol);
          changed.push(`drop ${edit.symbol}`);
        }
        break;
      case "tail":
        tail = edit; seeds = edit.seeds; quantile = edit.quantile;
        changed.push(`${edit.model} tail p=${edit.probability} × ${edit.seeds} seeds (q${Math.round(edit.quantile * 100)})`);
        break;
      case "scenario": events.push(...edit.events); changed.push(`${edit.events.length} scripted event${edit.events.length === 1 ? "" : "s"}`); break;
      case "regime": {
        const anchor = edit.anchor ?? config.start;
        events.push(...regimeEvents(edit.template, anchor));
        changed.push(`${REGIME_TEMPLATES[edit.template].name} template from ${anchor}`);
        break;
      }
      case "custom": {
        const { overrides } = edit;
        config = { ...config, ...overrides, universe: overrides.universe ? [...overrides.universe] : config.universe, params: overrides.params ? { ...(config.params ?? {}), ...overrides.params } : config.params };
        if (edit.events) events.push(...edit.events);
        changed.push(`custom: ${edit.label}`);
        break;
      }
    }
  }

  if (events.length || tail) {
    const symbols = config.universe;
    const eventMap = events.length ? eventShocks(data, events, symbols) : null;
    const tailMap = tail ? tailShocks(data, tail, symbols, seed, config.start, config.end) : null;
    data = { ...data };
    for (const symbol of symbols) {
      const merged = new Map<string, number>();
      for (const source of [eventMap?.[symbol], tailMap?.[symbol]]) {
        for (const [date, shock] of source ?? []) merged.set(date, (1 + (merged.get(date) ?? 0)) * (1 + shock) - 1);
      }
      data[symbol] = applyShocks(data[symbol] ?? [], merged);
    }
  }
  return { config, series: data, changed, seeds, quantile };
}

export function categoryOf(perturbation: Perturbation): string {
  const categories = [...new Set(perturbation.edits.map((edit) => edit.category))];
  return categories.length === 1 ? categories[0] : "joint";
}

/** The five stresses of evidence v2, kept as "standard set v1" for comparability. */
export function standardSetV1(): Perturbation[] {
  return [
    { id: "epsilon-1", label: "Fee ×5", edits: [{ category: "cost", fee: 5 }] },
    { id: "epsilon-2", label: "Slippage ×5", edits: [{ category: "cost", slippage: 5 }] },
    { id: "epsilon-3", label: "Window +30d", edits: [{ category: "window", shiftDays: 30 }] },
    { id: "epsilon-4", label: "Narrow universe", edits: [{ category: "universe", mode: "narrow-half" }] },
    { id: "epsilon-5", label: "Joint execution stress", edits: [{ category: "cost", fee: 5, slippage: 5 }, { category: "window", shiftDays: 30 }] },
  ];
}

/** A broader default set exercising every non-custom category. */
export function extendedSet(universe: string[], start: string): Perturbation[] {
  const drops: Perturbation[] = universe.length > 1 ? universe.map((symbol) => ({ id: `drop-${symbol.toLowerCase()}`, label: `Drop ${symbol}`, edits: [{ category: "universe", mode: "drop", symbol }] })) : [];
  return [
    { id: "lag-1", label: "Signal lag +1 bar", edits: [{ category: "timing", lag: 1 }] },
    { id: "window-minus-30", label: "Window −30d", edits: [{ category: "window", shiftDays: -30 }] },
    ...drops,
    { id: "tail-default", label: "Jump tail (default preset, q10)", edits: [{ category: "tail", ...TAIL_PRESETS.default, seeds: 40, quantile: 0.1 }] },
    { id: "scenario-shock", label: "Market-wide −10% over 10 days", edits: [{ category: "scenario", events: [{ code: "ALL", start: shiftDays(start, 20), days: 10, impactPct: -10 }] }] },
    { id: "regime-covid", label: "COVID-2020 shock template", edits: [{ category: "regime", template: "COVID-2020", anchor: shiftDays(start, 14) }] },
  ];
}

/** The calendar range a set of perturbations needs, including warm-up. */
export function requiredRange(base: RunConfig, perturbations: Perturbation[], warmupDays: number): { from: string; to: string } {
  let from = toTime(base.start);
  let to = toTime(base.end);
  for (const perturbation of perturbations) {
    for (const edit of perturbation.edits) {
      if (edit.category === "window") {
        from = Math.min(from, toTime(shiftDays(base.start, edit.shiftDays)));
        to = Math.max(to, toTime(shiftDays(base.end, edit.shiftDays)));
      }
      if (edit.category === "custom") {
        if (edit.overrides.start) from = Math.min(from, toTime(edit.overrides.start));
        if (edit.overrides.end) to = Math.max(to, toTime(edit.overrides.end));
      }
    }
  }
  return { from: shiftDays(new Date(from).toISOString().slice(0, 10), -warmupDays), to: new Date(to).toISOString().slice(0, 10) };
}
