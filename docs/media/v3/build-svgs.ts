// Animated README figures for evidence protocol v3:  node docs/media/v3/build-svgs.ts
//
// Every number drawn here is computed by packages/core (or read from the court
// bundle and the HVP vault) when this script runs, so the figures cannot drift
// from the engine. The SVGs use CSS animations only (no scripts), loop, and fall
// back to their final frame under prefers-reduced-motion.

import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  QUICKSTART_INPUT, defaultDataRange, investigate, quickstart, resolveStrategy, standardSetV1, syntheticData,
  type CourtCase, type VaultState,
} from "../../../packages/core/src/index.ts";
import { makeProbe } from "../../../packages/core/src/epsilon.ts";

const root = new URL("../../../", import.meta.url);
const out = (name: string, svg: string) => writeFileSync(new URL(`docs/media/v3/${name}`, root), svg.trim() + "\n");

const C = { paper: "#090a09", panel: "#10110f", rule: "#292b27", ink: "#f2f1eb", muted: "#8d8f88", dim: "#5d5f59", signal: "#a88cff", pass: "#4dd9c0", fail: "#ff8b5d", warn: "#ffc857" };
const RUN = ["#f5f5f0", "#a88cff", "#ff8b5d", "#4dd9c0", "#ffc857", "#ef5da8"];
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";
const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f = (value: number, digits = 1) => Number(value.toFixed(digits));

/**
 * A looping timeline. Each animated element gets its own keyframes so that it
 * appears at `at` seconds of a `cycle`-second loop, holds, and fades out at the
 * end of the loop. Without animation (reduced motion) every element shows its
 * final state.
 */
class Timeline {
  private rules: string[] = [];
  private count = 0;
  readonly cycle: number;
  constructor(cycle: number) { this.cycle = cycle; }
  private pct(seconds: number) { return f(Math.min(100, Math.max(0, (seconds / this.cycle) * 100)), 2); }
  private name() { this.count += 1; return `k${this.count}`; }
  private tail() { return `${this.pct(this.cycle - 0.9)}%{opacity:1}100%{opacity:0}`; }
  /** Fade (and optionally rise) in at `at` seconds. Returns a class name. */
  appear(at: number, duration = 0.5, rise = 0): string {
    const name = this.name();
    const a = this.pct(at), b = this.pct(at + duration);
    const from = rise ? `opacity:0;transform:translateY(${rise}px)` : "opacity:0";
    const to = rise ? "opacity:1;transform:translateY(0)" : "opacity:1";
    this.rules.push(`@keyframes ${name}{0%,${a}%{${from}}${b}%{${to}}${this.tail()}}.${name}{animation:${name} ${this.cycle}s linear infinite both}`);
    return name;
  }
  /** Draw a path of `length` between `at` and `at + duration` seconds. */
  draw(at: number, duration: number, length: number): string {
    const name = this.name();
    this.rules.push(`@keyframes ${name}{0%,${this.pct(at)}%{stroke-dashoffset:${f(length)};opacity:1}${this.pct(at + duration)}%{stroke-dashoffset:0;opacity:1}${this.pct(this.cycle - 0.9)}%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}.${name}{stroke-dasharray:${f(length)};animation:${name} ${this.cycle}s linear infinite both}`);
    return name;
  }
  /** Grow vertically from the baseline between `at` and `at + duration`. */
  grow(at: number, duration = 0.5): string {
    const name = this.name();
    this.rules.push(`@keyframes ${name}{0%,${this.pct(at)}%{transform:scaleY(0)}${this.pct(at + duration)}%{transform:scaleY(1)}${this.pct(this.cycle - 0.9)}%{transform:scaleY(1);opacity:1}100%{transform:scaleY(1);opacity:0}}.${name}{transform-box:fill-box;transform-origin:bottom;animation:${name} ${this.cycle}s ease-out infinite both}`);
    return name;
  }
  /** Grow horizontally from the left edge. */
  growX(at: number, duration = 0.5): string {
    const name = this.name();
    this.rules.push(`@keyframes ${name}{0%,${this.pct(at)}%{transform:scaleX(0)}${this.pct(at + duration)}%{transform:scaleX(1)}${this.pct(this.cycle - 0.9)}%{transform:scaleX(1);opacity:1}100%{transform:scaleX(1);opacity:0}}.${name}{transform-box:fill-box;transform-origin:left;animation:${name} ${this.cycle}s ease-out infinite both}`);
    return name;
  }
  css(extra = "") {
    return `<style>${extra}${this.rules.join("")}@keyframes pulse{0%,100%{opacity:.35}50%{opacity:1}}.pulse{animation:pulse 1.8s ease-in-out infinite}@media (prefers-reduced-motion:reduce){*{animation:none!important;transform:none!important;stroke-dashoffset:0!important}}</style>`;
  }
}

function frame(width: number, height: number, label: string, body: string, style: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">
<title>${esc(label)}</title>
${style}
<defs><radialGradient id="glow" cx="78%" cy="18%" r="60%"><stop offset="0" stop-color="${C.signal}" stop-opacity=".16"/><stop offset="1" stop-color="${C.signal}" stop-opacity="0"/></radialGradient></defs>
<rect width="${width}" height="${height}" rx="14" fill="${C.paper}"/><rect width="${width}" height="${height}" rx="14" fill="url(#glow)"/>
<rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="14" fill="none" stroke="${C.rule}"/>
${body}
</svg>`;
}

const text = (x: number, y: number, value: string, opts: { size?: number; fill?: string; mono?: boolean; weight?: number; anchor?: string; cls?: string; spacing?: number; pre?: boolean } = {}) =>
  `<text x="${f(x)}" y="${f(y)}" font-family="${opts.mono ? MONO : SANS}" font-size="${opts.size ?? 14}" fill="${opts.fill ?? C.ink}"${opts.weight ? ` font-weight="${opts.weight}"` : ""}${opts.anchor ? ` text-anchor="${opts.anchor}"` : ""}${opts.spacing ? ` letter-spacing="${opts.spacing}"` : ""}${opts.cls ? ` class="${opts.cls}"` : ""}${opts.pre ? ' xml:space="preserve" style="white-space:pre"' : ""}>${esc(value)}</text>`;

const eyebrow = (x: number, y: number, value: string, cls?: string) => text(x, y, value.toUpperCase(), { size: 11, fill: C.muted, mono: true, spacing: 2, cls });

function pathLength(points: Array<[number, number]>) {
  let length = 0;
  for (let index = 1; index < points.length; index += 1) length += Math.hypot(points[index][0] - points[index - 1][0], points[index][1] - points[index - 1][1]);
  return length;
}

// ---------------------------------------------------------------- data
const artifact = quickstart();
const profile = artifact.epsilon!;
const fee = profile.axes.find((axis) => axis.axis === "fee")!;

// Replay the fee-axis bisection with real engine runs (same geometric midpoints as epsilon.ts).
const config = { ...QUICKSTART_INPUT.config };
const range = defaultDataRange(config, standardSetV1());
const { series } = syntheticData(config.universe, range.from, range.to);
const probe = makeProbe(series, QUICKSTART_INPUT.rule, resolveStrategy(config.strategy));
const firstFail = fee.scanned.findIndex((sample) => sample.pass === false);
let low = Number(fee.scanned[firstFail - 1].value), high = Number(fee.scanned[firstFail].value);
const bisection: Array<{ value: number; metric: number; pass: boolean }> = [];
for (let iteration = 0; iteration < 14; iteration += 1) {
  const mid = Math.sqrt(low * high);
  const sample = probe.check({ ...config, fee: config.fee * mid });
  bisection.push({ value: mid, metric: sample.metric as number, pass: Boolean(sample.pass) });
  if (sample.pass) low = mid; else high = mid;
}
if (Number(high.toPrecision(4)) !== fee.epsilonStar) throw new Error(`bisection replay ${high} does not match ε* ${fee.epsilonStar}`);

const withSurface = investigate({ ...QUICKSTART_INPUT, surface: true, nullTwin: false, epsilon: false, generatedAt: "2026-01-01T00:00:00.000Z" });
const surface = withSurface.surface!;
const twin = artifact.statistics!.nullTwin!;
const court = JSON.parse(readFileSync(new URL("apps/lab/data/court-bundle.json", root), "utf8")) as { cases: CourtCase[] };
const vault = JSON.parse(readFileSync(new URL("hvp/vault.json", root), "utf8")) as VaultState;
const cli = execFileSync(process.execPath, [fileURLToPath(new URL("packages/core/bin/epsilon.ts", root)), "quickstart"], { encoding: "utf8" }).trimEnd().split("\n");
const vectors = (name: string) => JSON.parse(readFileSync(new URL(`spec/vectors/${name}.json`, root), "utf8"));

// ---------------------------------------------------------------- 1. hero
{
  const W = 1280, H = 460, T = 12;
  const tl = new Timeline(T);
  const runs = artifact.runs.filter((run) => run.status === "succeeded");
  const bench = artifact.benchmark;
  const all = [...runs, ...(bench ? [bench] : [])];
  const values = all.flatMap((run) => run.path);
  const min = Math.min(...values, 100) - 1, max = Math.max(...values) + 1;
  const cx = 680, cy = 70, cw = 390, ch = 300;
  const point = (path: number[], index: number): [number, number] => [cx + (index / (path.length - 1)) * cw, cy + ch - ((path[index] - min) / (max - min)) * ch];
  let chart = `<line x1="${cx}" y1="${f(point([100, 100], 0)[1])}" x2="${cx + cw}" y2="${f(point([100, 100], 0)[1])}" stroke="${C.fail}" stroke-dasharray="4 6" stroke-opacity=".7"/>`;
  chart += text(cx + cw, point([100, 100], 0)[1] + 18, "rule: net return > 0", { size: 11, fill: C.fail, mono: true, anchor: "end", cls: tl.appear(0.6) });
  const labels: Array<{ y: number; index: number; label: string; color: string }> = [];
  all.forEach((run, index) => {
    const points = run.path.map((_, i) => point(run.path, i));
    const isBench = run.category === "benchmark";
    const cls = tl.draw(0.8 + index * 0.45, 1.6, pathLength(points) + 2);
    chart += `<polyline class="${cls}" points="${points.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="none" stroke="${isBench ? "#6f716a" : RUN[index % RUN.length]}" stroke-width="${index === 0 ? 2.6 : 1.6}" stroke-linejoin="round"${isBench ? ' stroke-dasharray="5 5"' : ""}/>`;
    labels.push({ y: points[points.length - 1][1], index, label: `${run.label} ${run.returnPct > 0 ? "+" : ""}${run.returnPct.toFixed(2)}%`, color: isBench ? C.muted : RUN[index % RUN.length] });
  });
  // End labels, spread vertically so none overlap.
  labels.sort((a, b) => a.y - b.y);
  for (let index = 1; index < labels.length; index += 1) labels[index].y = Math.max(labels[index].y, labels[index - 1].y + 15);
  const endX = cx + cw;
  for (const item of labels) {
    chart += `<line x1="${endX + 3}" x2="${endX + 10}" y1="${f(item.y)}" y2="${f(item.y)}" stroke="${item.color}" stroke-opacity=".6" class="${tl.appear(2.2 + item.index * 0.45)}"/>`;
    chart += text(endX + 14, item.y + 4, item.label, { size: 10.5, fill: item.color, mono: true, cls: tl.appear(2.2 + item.index * 0.45) });
  }
  const verdict = artifact.verdict;
  const badge = tl.appear(5.6, 0.5, 8);
  const star = tl.appear(6.6, 0.5, 8);
  const body = `
${eyebrow(64, 92, "Evidence protocol v3 · open source", tl.appear(0, 0.6))}
<text x="60" y="190" font-family="Georgia, 'Times New Roman', serif" font-size="120" fill="${C.ink}" class="${tl.appear(0.2, 0.8, 10)}">ε</text>
${text(150, 186, "EPSILON", { size: 64, weight: 650, spacing: 4, cls: tl.appear(0.4, 0.8, 10) })}
${text(64, 246, "Find the distance at which", { size: 34, weight: 600, cls: tl.appear(0.9, 0.6, 6) })}
${text(64, 288, "a claim breaks.", { size: 34, weight: 600, fill: C.muted, cls: tl.appear(1.1, 0.6, 6) })}
${text(64, 334, "Claim · pre-committed rule · perturbation field · ε* · statistics · verifiable evidence", { size: 15, fill: "#b4b5ae", cls: tl.appear(1.5, 0.6) })}
<g class="${badge}"><rect x="64" y="362" width="236" height="44" rx="6" fill="none" stroke="${C.pass}"/>${text(80, 390, `${verdict.verdict.toUpperCase()} ${verdict.survivalCount}/${verdict.testedCount}`, { size: 16, fill: C.pass, mono: true, weight: 600 })}</g>
<g class="${star}"><rect x="316" y="362" width="236" height="44" rx="6" fill="none" stroke="${C.fail}"/>${text(332, 390, `ε*(fee) = ${fee.epsilonStar}×`, { size: 16, fill: C.fail, mono: true, weight: 600 })}</g>
${text(64, 434, "Synthetic CSP-v1 market · demonstrates the method, not SPY or QQQ", { size: 11, fill: C.dim, mono: true, cls: tl.appear(7) })}
${eyebrow(cx, 52, "Equity paths · baseline (white) and perturbations", tl.appear(0.4))}
${chart}`;
  out("hero.svg", frame(W, H, `EPSILON evidence protocol v3: ${verdict.verdict} ${verdict.survivalCount}/${verdict.testedCount}, ε*(fee) = ${fee.epsilonStar}×`, body, tl.css()));
}

// ---------------------------------------------------------------- 2. pipeline
{
  const W = 1280, H = 300, T = 10;
  const tl = new Timeline(T);
  const steps = [
    ["Claim", "a sentence, or drafted", "from plain language"],
    ["Rule", "metric · operator ·", "threshold, fixed first"],
    ["Field", "8 perturbation", "families"],
    ["ε*", "breaking distance", "on 5 axes"],
    ["Statistics", "null twin · DSR ·", "buy-and-hold row"],
    ["Evidence", "SHA-256 · lineage ·", "Ed25519"],
    ["Challenge", "/e/<hash> · court ·", "classroom · CI"],
  ];
  const boxW = 150, gap = 26, x0 = (W - (steps.length * boxW + (steps.length - 1) * gap)) / 2, y = 110;
  let body = `${eyebrow(x0, 62, "One pipeline, every surface: CLI · browser · server · CI", tl.appear(0))}`;
  steps.forEach(([title, line1, line2], index) => {
    const x = x0 + index * (boxW + gap);
    const at = 0.4 + index * 0.75;
    const color = index === 3 ? C.fail : index === 5 ? C.pass : C.signal;
    body += `<g class="${tl.appear(at, 0.4, 10)}"><rect x="${f(x)}" y="${y}" width="${boxW}" height="110" rx="10" fill="${C.panel}" stroke="${C.rule}"/>
<rect x="${f(x)}" y="${y}" width="${boxW}" height="3" rx="1.5" fill="${color}"/>
${text(x + 16, y + 26, String(index + 1).padStart(2, "0"), { size: 11, fill: C.dim, mono: true })}
${text(x + 16, y + 56, title, { size: 20, weight: 600 })}
${text(x + 16, y + 80, line1, { size: 11.5, fill: C.muted })}
${text(x + 16, y + 96, line2, { size: 11.5, fill: C.muted })}</g>`;
    if (index < steps.length - 1) {
      const ax = x + boxW + 4;
      body += `<path class="${tl.draw(at + 0.45, 0.3, 20)}" d="M${f(ax)} ${y + 55} h18" stroke="${C.dim}" stroke-width="1.5" fill="none"/>`;
    }
  });
  body += text(W / 2, 262, "The same investigate() call runs in the CLI, the browser worker, the provider route, the court builder and the GitHub Action.", { size: 13, fill: C.muted, anchor: "middle", cls: tl.appear(6) });
  out("pipeline.svg", frame(W, H, "EPSILON pipeline: claim, rule, perturbation field, epsilon star, statistics, evidence, challenge", body, tl.css()));
}

// ---------------------------------------------------------------- 3. terminal
{
  const lineHeight = 21, top = 92;
  const W = 1280, H = top + cli.length * lineHeight + 64, T = 14;
  const tl = new Timeline(T);
  let body = `<rect x="24" y="24" width="${W - 48}" height="${H - 48}" rx="10" fill="#0c0d0b" stroke="${C.rule}"/>
<circle cx="50" cy="48" r="6" fill="#ff5f57"/><circle cx="70" cy="48" r="6" fill="#febc2e"/><circle cx="90" cy="48" r="6" fill="#28c840"/>
${text(W / 2, 53, "node packages/core/bin/epsilon.ts quickstart", { size: 12, fill: C.dim, mono: true, anchor: "middle" })}
<g class="${tl.appear(0.2, 0.2)}">${text(48, 84, "$ ", { size: 14, fill: C.pass, mono: true })}${text(66, 84, "node packages/core/bin/epsilon.ts quickstart", { size: 14, mono: true })}</g>`;
  const color = (line: string) => line.startsWith("Verdict") ? C.pass : line.includes("ε*(") && line.includes("=") ? C.fail : line.includes("not reached") ? C.pass : line.startsWith("Null twin") || line.startsWith("Deflated") ? C.warn : line.startsWith("evidenceId") || line.startsWith("artifactHash") ? C.signal : line.startsWith("Run ") || line.startsWith("Breaking") ? C.muted : "#c9cac3";
  cli.forEach((line, index) => {
    body += text(48, top + 20 + index * lineHeight, line, { size: 13.5, fill: color(line), mono: true, pre: true, cls: tl.appear(1.2 + index * 0.24, 0.15) });
  });
  body += `<rect x="48" y="${top + 10 + cli.length * lineHeight}" width="9" height="16" fill="${C.ink}" class="pulse"/>`;
  out("terminal.svg", frame(W, H, "Terminal: the 30-second quickstart printing verdict, epsilon star profile, null twin and artifact hash", body, tl.css()));
}

// ---------------------------------------------------------------- 4. ε* search on the fee axis
{
  const W = 1280, H = 470, T = 15;
  const tl = new Timeline(T);
  const px = 110, py = 90, pw = 1060, ph = 260;
  const coarse = fee.scanned.map((sample) => ({ value: Number(sample.value), metric: sample.metric as number, pass: sample.pass as boolean }));
  const metrics = coarse.map((sample) => sample.metric);
  const yMax = Math.ceil(Math.max(...metrics) / 10) * 10, yMin = Math.floor(Math.min(...metrics) / 10) * 10;
  const X = (value: number) => px + (Math.log(value) / Math.log(64)) * pw;
  const Y = (metric: number) => py + ((yMax - metric) / (yMax - yMin)) * ph;
  let body = `${eyebrow(px, 50, "ε* search · fee axis · coarse scan, then geometric bisection", tl.appear(0))}`;
  for (let tick = yMin; tick <= yMax; tick += 10) body += `<line x1="${px}" x2="${px + pw}" y1="${f(Y(tick))}" y2="${f(Y(tick))}" stroke="${tick === 0 ? C.fail : C.rule}"${tick === 0 ? ' stroke-dasharray="5 6"' : ""}/>${text(px - 12, Y(tick) + 4, `${tick > 0 ? "+" : ""}${tick}%`, { size: 11, fill: tick === 0 ? C.fail : C.dim, mono: true, anchor: "end" })}`;
  body += text(px + pw, Y(0) - 8, "rule: net return > 0", { size: 11, fill: C.fail, mono: true, anchor: "end" });
  for (const sample of coarse) body += text(X(sample.value), py + ph + 26, `×${sample.value}`, { size: 11, fill: C.dim, mono: true, anchor: "middle" });
  body += text(px + pw / 2, py + ph + 50, "fee multiplier (log scale)", { size: 11, fill: C.muted, mono: true, anchor: "middle" });
  const points: Array<[number, number]> = coarse.map((sample) => [X(sample.value), Y(sample.metric)]);
  body += `<polyline class="${tl.draw(0.5, coarse.length * 0.35, pathLength(points) + 2)}" points="${points.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="none" stroke="${C.dim}" stroke-width="1.5"/>`;
  coarse.forEach((sample, index) => {
    body += `<circle class="${tl.appear(0.5 + index * 0.35, 0.2)}" cx="${f(X(sample.value))}" cy="${f(Y(sample.metric))}" r="6" fill="${sample.pass ? C.pass : C.fail}"/>`;
  });
  const tBis = 0.8 + coarse.length * 0.35;
  const lo = Number(coarse[firstFail - 1].value), hi = Number(coarse[firstFail].value);
  body += `<rect class="${tl.appear(tBis, 0.4)}" x="${f(X(lo))}" y="${py}" width="${f(X(hi) - X(lo))}" height="${ph}" fill="${C.signal}" fill-opacity=".09" stroke="${C.signal}" stroke-opacity=".5" stroke-dasharray="3 4"/>`;
  body += text((X(lo) + X(hi)) / 2, py - 10, `bracket ×${lo} – ×${hi}`, { size: 11, fill: C.signal, mono: true, anchor: "middle", cls: tl.appear(tBis, 0.4) });
  bisection.slice(0, 8).forEach((sample, index) => {
    body += `<line class="${tl.appear(tBis + 0.6 + index * 0.35, 0.15)}" x1="${f(X(sample.value))}" x2="${f(X(sample.value))}" y1="${f(Y(0) - 14)}" y2="${f(Y(0) + 14)}" stroke="${sample.pass ? C.pass : C.fail}" stroke-width="2"/>`;
  });
  const tStar = tBis + 0.6 + 8 * 0.35 + 0.3;
  body += `<g class="${tl.appear(tStar, 0.5, 6)}"><line x1="${f(X(fee.epsilonStar!))}" x2="${f(X(fee.epsilonStar!))}" y1="${py}" y2="${py + ph}" stroke="${C.fail}" stroke-width="2"/>
<rect x="${f(X(fee.epsilonStar!) + 12)}" y="${py + 150}" width="208" height="54" rx="6" fill="${C.panel}" stroke="${C.fail}"/>
${text(X(fee.epsilonStar!) + 26, py + 174, `ε*(fee) = ${fee.epsilonStar}×`, { size: 17, fill: C.fail, mono: true, weight: 600 })}
${text(X(fee.epsilonStar!) + 26, py + 194, `${bisection.length} bisection runs`, { size: 11, fill: C.muted, mono: true })}</g>`;
  body += text(px, H - 26, `Each dot is a full backtest at that fee. The claim holds up to ×${lo} (+${coarse[firstFail - 1].metric.toFixed(2)}%) and fails at ×${hi} (${coarse[firstFail].metric.toFixed(2)}%); bisection narrows the edge to ×${fee.epsilonStar}.`, { size: 13, fill: "#b4b5ae", cls: tl.appear(tStar + 0.5) });
  out("epsilon-search.svg", frame(W, H, `Epsilon star search on the fee axis: coarse scan then bisection, breaking at ${fee.epsilonStar} times the baseline fee`, body, tl.css()));
}

// ---------------------------------------------------------------- 5. ε* profile (all axes)
{
  const W = 1280, H = 120 + profile.axes.length * 62, T = 10;
  const tl = new Timeline(T);
  const names: Record<string, string> = { fee: "Fee", slippage: "Slippage", lag: "Signal delay", window: "Window shift", "drop-asset": "Asset removal" };
  const value = (axis: typeof profile.axes[number]) => axis.status === "breaks" ? (axis.axis === "fee" || axis.axis === "slippage" ? `${axis.epsilonStar}×` : axis.axis === "lag" ? `+${axis.epsilonStar} bars` : axis.axis === "window" ? `${axis.epsilonStar} days ${axis.detail}` : `drop ${axis.detail}`) : axis.status === "unbreakable" ? "not reached" : axis.status;
  let body = `${eyebrow(64, 56, "ε* profile · how far each assumption can move before the rule fails", tl.appear(0))}`;
  profile.axes.forEach((axis, index) => {
    const y = 96 + index * 62;
    const at = 0.5 + index * 0.9;
    const breaks = axis.status === "breaks";
    const weakest = profile.weakest?.axis === axis.axis;
    body += `<g class="${tl.appear(at, 0.4, 6)}">
<line x1="64" x2="${W - 64}" y1="${y + 34}" y2="${y + 34}" stroke="${C.rule}"/>
${text(64, y + 14, names[axis.axis] ?? axis.axis, { size: 15, weight: 600 })}
${weakest ? `<rect x="190" y="${y}" width="74" height="20" rx="3" fill="none" stroke="${C.fail}"/>${text(227, y + 14, "WEAKEST", { size: 10, fill: C.fail, mono: true, anchor: "middle", spacing: 1 })}` : ""}
${text(300, y + 15, value(axis), { size: 16, fill: breaks ? C.fail : C.pass, mono: true, weight: 600 })}
<rect x="520" y="${y + 4}" width="260" height="6" rx="3" fill="#1b1c19"/></g>`;
    body += `<rect class="${tl.growX(at + 0.3, 0.6)}" x="520" y="${y + 4}" width="${f(Math.max(2, 260 * axis.fragility))}" height="6" rx="3" fill="${breaks ? C.fail : C.pass}"/>`;
    const scan = axis.scanned.slice(0, 26);
    scan.forEach((sample, cell) => {
      body += `<rect class="${tl.appear(at + 0.3 + cell * 0.04, 0.1)}" x="${820 + cell * 15}" y="${y}" width="12" height="14" rx="2" fill="${sample.pass === null ? "#2b2d29" : sample.pass ? C.pass : C.fail}" fill-opacity=".8"/>`;
    });
  });
  body += text(64, H - 24, `${profile.evaluations} engine evaluations. Bars rank closeness to failure; squares are the scanned samples (teal passes the rule, orange fails).`, { size: 12, fill: C.muted, cls: tl.appear(5.5) });
  out("epsilon-profile.svg", frame(W, H, "Epsilon star profile across fee, slippage, signal delay, window shift and asset removal", body, tl.css()));
}

// ---------------------------------------------------------------- 6. survival surface
{
  const cols = surface.x.values.length, rows = surface.y.values.length;
  const cell = 64, gap = 6, gx = 220, gy = 96;
  const W = 1280, H = gy + rows * (cell + gap) + 36, T = 10;
  const tl = new Timeline(T);
  let body = `${eyebrow(64, 56, `Survival surface · fee × signal delay · ${Math.round(surface.survivalRate * 100)}% of ${cols * rows} cells pass`, tl.appear(0))}`;
  surface.x.values.forEach((value, index) => { body += text(gx + index * (cell + gap) + cell / 2, gy - 14, `×${value}`, { size: 12, fill: C.muted, mono: true, anchor: "middle" }); });
  surface.y.values.forEach((value, index) => { body += text(gx - 16, gy + index * (cell + gap) + cell / 2 + 4, `+${value} bars`, { size: 12, fill: C.muted, mono: true, anchor: "end" }); });
  surface.cells.forEach((row, y) => row.forEach((item, x) => {
    const at = 0.4 + (x + y) * 0.22;
    body += `<g class="${tl.appear(at, 0.25)}"><rect x="${gx + x * (cell + gap)}" y="${gy + y * (cell + gap)}" width="${cell}" height="${cell}" rx="6" fill="${item.pass === null ? "#262824" : item.pass ? C.pass : C.fail}" fill-opacity="${item.pass === null ? 1 : 0.22 + 0.6 * Math.min(1, Math.abs(item.metric ?? 0) / 12)}"/>
${text(gx + x * (cell + gap) + cell / 2, gy + y * (cell + gap) + cell / 2 + 4, item.metric === null ? "—" : `${item.metric > 0 ? "+" : ""}${item.metric.toFixed(1)}`, { size: 11, fill: C.ink, mono: true, anchor: "middle" })}</g>`;
  }));
  const legendX = gx + cols * (cell + gap) + 40;
  body += `<g class="${tl.appear(4.5)}">${text(legendX, gy + 20, "Net return (%) of the", { size: 13, fill: "#b4b5ae" })}${text(legendX, gy + 40, "full backtest in each cell.", { size: 13, fill: "#b4b5ae" })}
<rect x="${legendX}" y="${gy + 64}" width="16" height="16" rx="3" fill="${C.pass}" fill-opacity=".7"/>${text(legendX + 26, gy + 77, "passes the rule", { size: 13, fill: C.muted })}
<rect x="${legendX}" y="${gy + 92}" width="16" height="16" rx="3" fill="${C.fail}" fill-opacity=".7"/>${text(legendX + 26, gy + 105, "fails the rule", { size: 13, fill: C.muted })}
${text(legendX, gy + 150, "Columns: fee multiplier.", { size: 13, fill: C.muted })}${text(legendX, gy + 170, "Rows: extra signal delay.", { size: 13, fill: C.muted })}
${text(legendX, gy + 210, "Costs and delay interact:", { size: 13, fill: "#b4b5ae" })}${text(legendX, gy + 230, "a single-axis ε* misses that.", { size: 13, fill: "#b4b5ae" })}</g>`;
  out("survival-surface.svg", frame(W, H, `Survival surface for fee multiplier and signal delay: ${Math.round(surface.survivalRate * 100)} percent of cells pass the rule`, body, tl.css()));
}

// ---------------------------------------------------------------- 7. null twin
{
  const W = 1280, H = 420, T = 10;
  const tl = new Timeline(T);
  const px = 110, py = 90, pw = 760, ph = 230;
  const counts = twin.histogram.counts, edges = twin.histogram.edges;
  const maxCount = Math.max(...counts);
  const barW = pw / counts.length;
  const X = (value: number) => px + ((value - edges[0]) / (edges[edges.length - 1] - edges[0])) * pw;
  let body = `${eyebrow(64, 56, `Null twin · ${twin.samples} ${twin.method} surrogates with the direction removed`, tl.appear(0))}`;
  body += `<line x1="${px}" x2="${px + pw}" y1="${py + ph}" y2="${py + ph}" stroke="${C.rule}"/>`;
  counts.forEach((count, index) => {
    const height = (count / maxCount) * ph;
    const meets = edges[index] >= 0;
    body += `<rect class="${tl.grow(0.4 + index * 0.08, 0.5)}" x="${f(px + index * barW + 2)}" y="${f(py + ph - height)}" width="${f(barW - 4)}" height="${f(height)}" rx="2" fill="${meets ? C.pass : "#3d3f39"}" fill-opacity="${meets ? 0.55 : 1}"/>`;
  });
  [edges[0], 0, edges[edges.length - 1]].forEach((value) => { body += text(X(value), py + ph + 22, `${value > 0 ? "+" : ""}${value.toFixed(1)}%`, { size: 11, fill: C.dim, mono: true, anchor: "middle" }); });
  body += `<line x1="${f(X(0))}" x2="${f(X(0))}" y1="${py}" y2="${py + ph}" stroke="${C.fail}" stroke-dasharray="4 5"/>${text(X(0) + 6, py + 12, "rule", { size: 11, fill: C.fail, mono: true })}`;
  body += `<g class="${tl.appear(2.6, 0.4, -12)}"><line x1="${f(X(twin.observed))}" x2="${f(X(twin.observed))}" y1="${py - 10}" y2="${py + ph}" stroke="${C.signal}" stroke-width="3"/>${text(X(twin.observed), py - 18, `observed +${twin.observed.toFixed(2)}%`, { size: 12, fill: C.signal, mono: true, anchor: "middle" })}</g>`;
  const sx = 930;
  body += `<g class="${tl.appear(3.4, 0.5, 6)}">${text(sx, 130, `p = ${twin.pValue}`, { size: 40, fill: C.warn, mono: true, weight: 600 })}
${text(sx, 166, `${Math.round(twin.pValue * 100)}% of twins did at least as well`, { size: 14, fill: "#b4b5ae" })}
${text(sx, 196, `${Math.round(twin.nullPassRate * 100)}% of twins met the rule anyway`, { size: 14, fill: "#b4b5ae" })}
${text(sx, 246, `Deflated Sharpe confidence`, { size: 13, fill: C.muted })}
${text(sx, 276, `${(artifact.statistics!.deflatedSharpe!.dsr * 100).toFixed(1)}% over ${artifact.statistics!.trialCount} trial`, { size: 22, fill: C.ink, mono: true })}
${text(sx, 306, "falls as you try more configurations", { size: 13, fill: C.muted })}</g>`;
  body += text(64, H - 30, "Same strategy, same rule, markets resampled in blocks with their drift removed. A survives verdict that the null twin also earns is weak evidence of an edge.", { size: 13, fill: C.muted, cls: tl.appear(4.4) });
  out("null-twin.svg", frame(W, H, `Null twin histogram: observed ${twin.observed.toFixed(2)} percent, p = ${twin.pValue}`, body, tl.css()));
}

// ---------------------------------------------------------------- 8. two engines
{
  const rows = [
    ["Canonical JSON + SHA-256", `${vectors("hash").cases.length + vectors("hash").sha256Strings.length} vectors`],
    ["CSP-v1 synthetic bars (bit-exact)", `${vectors("csp").cases.length} series`],
    ["Strategy DSL expressions", `${vectors("dsl").cases.length} + ${vectors("dsl").invalid.length} invalid`],
    ["Weight engine runs", `${vectors("engine").cases.length} configurations`],
    ["Perturbation field + verdict", `${vectors("field").runs.length} runs`],
  ];
  const W = 1280, H = 150 + rows.length * 52, T = 10;
  const tl = new Timeline(T);
  let body = `${eyebrow(64, 56, "Two independent engines · one specification · CI cross-validation", tl.appear(0))}`;
  body += `<g class="${tl.appear(0.3)}">${text(640, 98, "TypeScript · packages/core", { size: 16, weight: 600, anchor: "middle" })}${text(980, 98, "Python · packages/py", { size: 16, weight: 600, anchor: "middle" })}${text(1160, 98, "Δ", { size: 16, weight: 600, anchor: "middle", fill: C.muted })}</g>`;
  rows.forEach(([name, detail], index) => {
    const y = 130 + index * 52, at = 0.8 + index * 0.9;
    body += `<g class="${tl.appear(at, 0.3)}"><line x1="64" x2="${W - 64}" y1="${y + 20}" y2="${y + 20}" stroke="${C.rule}"/>${text(64, y + 4, name, { size: 15 })}${text(380, y + 4, detail, { size: 12, fill: C.muted, mono: true })}</g>`;
    body += text(640, y + 4, "✓ generates", { size: 14, fill: C.signal, mono: true, anchor: "middle", cls: tl.appear(at + 0.2, 0.2) });
    body += text(980, y + 4, "✓ reproduces", { size: 14, fill: C.pass, mono: true, anchor: "middle", cls: tl.appear(at + 0.5, 0.2) });
    body += text(1160, y + 4, "≤ 1e-9", { size: 13, fill: C.pass, mono: true, anchor: "middle", cls: tl.appear(at + 0.6, 0.2) });
  });
  body += text(64, H - 24, "node spec/tools/generate-vectors.ts writes the vectors; python -m unittest must reproduce every one. A drift in either engine fails the build.", { size: 13, fill: C.muted, cls: tl.appear(6) });
  out("two-engines.svg", frame(W, H, "TypeScript and Python engines reproduce the same conformance vectors within 1e-9", body, tl.css()));
}

// ---------------------------------------------------------------- 9. court
{
  const W = 1280, H = 130 + court.cases.length * 120, T = 12;
  const tl = new Timeline(T);
  const verdictColor = (verdict: string) => verdict === "survives" || verdict === "preserved" ? C.pass : verdict === "fragile" ? C.warn : verdict === "inconclusive" ? C.muted : C.fail;
  const outcome: Record<string, [string, string]> = { "claim-stands": ["CLAIM STANDS", C.pass], "claim-falls": ["CLAIM FALLS", C.fail], "claim-narrowed": ["CLAIM NARROWED", C.warn], undecided: ["UNDECIDED", C.muted] };
  let body = `${eyebrow(64, 56, "Conclusion court · rulings computed from hashed exhibits by fixed rules", tl.appear(0))}`;
  court.cases.forEach((item, index) => {
    const y = 90 + index * 120, at = 0.5 + index * 2.4;
    body += `<g class="${tl.appear(at, 0.4, 6)}"><rect x="64" y="${y}" width="${W - 128}" height="100" rx="10" fill="${C.panel}" stroke="${C.rule}"/>
${text(88, y + 30, `${item.id} · ${item.scope} scope · filed ${item.filedAt}`, { size: 11, fill: C.muted, mono: true, spacing: 1 })}
${text(88, y + 58, item.title.replace(/^[^·]+·\s*/, ""), { size: 16, weight: 600 })}</g>`;
    item.exhibits.forEach((exhibit, e) => {
      const ex = 88 + e * 128;
      const synthetic = item.scope === "market" && exhibit.dataMode === "controlled-synthetic";
      body += `<g class="${tl.appear(at + 0.5 + e * 0.35, 0.3)}"><rect x="${ex}" y="${y + 70}" width="118" height="20" rx="4" fill="none" stroke="${verdictColor(exhibit.verdict)}" stroke-opacity="${synthetic ? 0.35 : 1}"${synthetic ? ' stroke-dasharray="3 3"' : ""}/>${text(ex + 59, y + 84, `${exhibit.id} ${exhibit.verdict}`, { size: 10.5, fill: verdictColor(exhibit.verdict), mono: true, anchor: "middle" })}</g>`;
    });
    const [label, color] = outcome[item.ruling.outcome];
    body += `<g class="${tl.appear(at + 0.6 + item.exhibits.length * 0.35, 0.35, -8)}"><rect x="${W - 300}" y="${y + 30}" width="196" height="40" rx="6" fill="none" stroke="${color}" stroke-width="2"/>${text(W - 202, y + 56, label, { size: 15, fill: color, mono: true, weight: 600, anchor: "middle", spacing: 1 })}</g>`;
  });
  body += text(64, H - 22, "Dashed exhibits use synthetic data: in a claim about markets they demonstrate the method and do not count. Every case hash and ruling is recomputed in the reader's browser.", { size: 12.5, fill: C.muted, cls: tl.appear(8) });
  out("court.svg", frame(W, H, "Conclusion court: case 001 and D1 fall, EXP-001 stands on two independent synthetic datasets", body, tl.css()));
}

// ---------------------------------------------------------------- 10. HVP vault timeline
{
  const W = 1280, H = 300, T = 10;
  const tl = new Timeline(T);
  const start = Date.parse("2026-12-01"), end = Date.parse("2027-08-15");
  const px = 80, pw = W - 160, y = 150;
  const X = (iso: string) => px + ((Date.parse(iso) - start) / (end - start)) * pw;
  const anchor = vault.anchor?.at.slice(0, 10) ?? null;
  let body = `${eyebrow(64, 56, "HVP-1 · preregistered out-of-sample test · sealed, not executed", tl.appear(0))}`;
  body += `<line x1="${px}" x2="${px + pw}" y1="${y}" y2="${y}" stroke="${C.rule}" stroke-width="2"/>`;
  for (const month of ["2026-12-01", "2027-01-01", "2027-02-01", "2027-03-01", "2027-04-01", "2027-05-01", "2027-06-01", "2027-07-01", "2027-08-01"]) {
    body += `<line x1="${f(X(month))}" x2="${f(X(month))}" y1="${y - 5}" y2="${y + 5}" stroke="${C.dim}"/>${text(X(month), y + 52, month.slice(0, 7), { size: 11, fill: C.dim, mono: true, anchor: "middle" })}`;
  }
  body += `<g class="${tl.appear(0.6, 0.5)}"><rect x="${f(X("2027-01-04"))}" y="${y - 22}" width="${f(X("2027-04-02") - X("2027-01-04"))}" height="44" rx="6" fill="${C.warn}" fill-opacity=".14" stroke="${C.warn}"/>${text((X("2027-01-04") + X("2027-04-02")) / 2, y + 5, "primary · sealed", { size: 13, fill: C.warn, mono: true, anchor: "middle" })}</g>`;
  body += `<g class="${tl.appear(1.2, 0.5)}"><rect x="${f(X("2027-04-05"))}" y="${y - 22}" width="${f(X("2027-07-02") - X("2027-04-05"))}" height="44" rx="6" fill="${C.warn}" fill-opacity=".14" stroke="${C.warn}"/>${text((X("2027-04-05") + X("2027-07-02")) / 2, y + 5, "replication · sealed", { size: 13, fill: C.warn, mono: true, anchor: "middle" })}</g>`;
  if (anchor) body += `<g class="${tl.appear(2, 0.4, -8)}"><circle cx="${f(X(anchor))}" cy="${y}" r="8" fill="${C.signal}"/>${text(X(anchor), y - 40, `anchored ${anchor}`, { size: 12, fill: C.signal, mono: true, anchor: "middle" })}${text(X(anchor), y - 24, `commit ${vault.anchor!.reference.slice(0, 7)}`, { size: 11, fill: C.muted, mono: true, anchor: "middle" })}</g>`;
  body += `<g class="${tl.appear(2.8, 0.4)}"><line x1="${f(X("2027-07-03"))}" x2="${f(X("2027-07-03"))}" y1="${y - 40}" y2="${y + 30}" stroke="${C.pass}" stroke-dasharray="3 4"/>${text(X("2027-07-03") + 8, y - 30, "earliest opening", { size: 12, fill: C.pass, mono: true })}</g>`;
  body += text(64, H - 50, `Preregistration hash ${vault.preregistrationHash.slice(0, 16)}… · the provider route refuses sealed dates (HTTP 423) and redacts sealed bars until the vault opens.`, { size: 12.5, fill: "#b4b5ae", cls: tl.appear(3.6) });
  body += text(64, H - 28, "No result exists. Nothing is run before real time passes; any change to the preregistration is a new protocol version.", { size: 12.5, fill: C.muted, cls: tl.appear(4.2) });
  out("hvp-vault.svg", frame(W, H, "HVP-1 timeline: preregistration anchored, primary and replication windows sealed in 2027, not executed", body, tl.css()));
}

console.log("wrote docs/media/v3/*.svg");
