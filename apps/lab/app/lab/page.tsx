"use client";

import Link from "next/link";
import { ProtocolHeader } from "../../components/protocol/protocol-shell";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AXES, DEFAULT_SURFACE, csvProvenance, describeRule, draftFromText, encodePortable, extendedSet, forkLineage, isRule, openDataPack, parseCsv, registerCustom, ruleError,
  standardSetV1, STDLIB, TAIL_PRESETS, compileStrategy, type AxisId, type DataPack, type DataProvenance, type Draft, type EvidenceV3,
  type FalsificationRule, type Metric, type Operator, type Perturbation, type Series, type StrategySpec, type Trial,
} from "../../lib/core";
import { runInvestigation, SURFACE_AXES } from "../../lib/run-client";
import { signInBrowser } from "../../lib/signing";
import { recordImpactEvent } from "../../components/impact-tracker";
import { EvidenceView } from "../../components/protocol/evidence-view";
import { fieldNote } from "../../lib/field-note";
import { copyText } from "../../lib/clipboard";
import { NumberField } from "../../components/protocol/number-field";
import { parseNumberField, THRESHOLD_RANGE } from "../../lib/number-field";
import { load, save, TRIALS_KEY, type StorageLike } from "../../lib/trial-ledger-storage";
import referenceCase from "../../data/cases/historical-sensitivity-001.json";

type DataMode = "synthetic" | "csv" | "pack" | "provider";
type LoadedData = { series: Series; provenance: DataProvenance; label: string } | null;

function browserStorage(kind: "localStorage" | "sessionStorage"): StorageLike | null { try { return window[kind]; } catch { return null; } }
const metricLabels: Record<Metric, string> = { net_return: "Net total return (%)", max_drawdown: "Maximum drawdown (%)", sharpe: "Annualized Sharpe" };
const operatorLabels: Record<Operator, string> = { gt: ">", gte: "≥", lt: "<", lte: "≤" };
const V2_TO_ID: Record<string, string> = { "Buy & Hold": "buy-and-hold", "Moving Average (20-day)": "moving-average-20", "Momentum (2%)": "momentum-2pct" };
const FEE_RANGE = { min: 0, max: 0.05 };
const SLIPPAGE_RANGE = { min: 0, max: 10 };
const LAG_RANGE = { min: 0, max: 10, integer: true };

function catalogue(universe: string[], start: string): Array<{ group: string; items: Perturbation[] }> {
  const extended = extendedSet(universe, start);
  return [
    { group: "Standard set v1 (comparable with evidence v2)", items: standardSetV1() },
    { group: "Timing · window · universe", items: extended.filter((item) => ["lag-1", "window-minus-30"].includes(item.id) || item.id.startsWith("drop-")) },
    { group: "Tail · scenario · regime", items: [
      ...extended.filter((item) => ["tail-default", "scenario-shock", "regime-covid"].includes(item.id)),
      { id: "tail-aggressive", label: "Aggressive jump tail (q10)", edits: [{ category: "tail", ...TAIL_PRESETS.aggressive, seeds: 40, quantile: 0.1 }] },
      { id: "regime-gfc", label: "GFC-2008 shock template", edits: [{ category: "regime", template: "GFC-2008" }] },
      { id: "regime-tech", label: "2021 tech correction template", edits: [{ category: "regime", template: "TECH-2021" }] },
    ] },
  ];
}

export default function LabPage() {
  const [prompt, setPrompt] = useState("A 20-day moving average on SPY and QQQ keeps net return above 0% from 2025-01-02 to 2025-12-31 under every stress.");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [claim, setClaim] = useState("A 20-day moving-average filter on SPY and QQQ stays profitable after realistic costs.");
  const [metric, setMetric] = useState<Metric>("net_return");
  const [operator, setOperator] = useState<Operator>("gt");
  const [threshold, setThreshold] = useState("0");
  const [scope, setScope] = useState<"all" | "any">("all");
  const [strategyId, setStrategyId] = useState("moving-average-20");
  const [customSpec, setCustomSpec] = useState(JSON.stringify({ id: "my-breakout", name: "Breakout", signal: "close[-1] > highest(close, lookback)", params: { lookback: { default: 20, min: 2, max: 250, integer: true } } }, null, 2));
  const [paramOverrides, setParamOverrides] = useState<Record<string, string>>({});
  const [universe, setUniverse] = useState("SPY,QQQ");
  const [start, setStart] = useState("2025-01-02");
  const [end, setEnd] = useState("2025-12-31");
  const [fee, setFee] = useState("0.0005");
  const [slippage, setSlippage] = useState("0.01");
  const [lag, setLag] = useState("0");
  const [dataMode, setDataMode] = useState<DataMode>("synthetic");
  const [loaded, setLoaded] = useState<LoadedData>(null);
  const [providerAvailable, setProviderAvailable] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(["epsilon-1", "epsilon-2", "epsilon-3", "epsilon-4", "epsilon-5", "lag-1", "tail-default", "regime-covid"]));
  const [customPerturbations, setCustomPerturbations] = useState<Perturbation[]>([]);
  const [customDraft, setCustomDraft] = useState({ label: "", rationale: "", fee: "", slippage: "", lag: "" });
  const [axes, setAxes] = useState<Set<AxisId>>(() => new Set(AXES));
  const [showSurface, setShowSurface] = useState(true);
  const [surfaceAxes, setSurfaceAxes] = useState(DEFAULT_SURFACE);
  const surface = dataMode !== "provider" && showSurface ? surfaceAxes : false;
  const [nullSamples, setNullSamples] = useState(100);
  const [parent, setParent] = useState<EvidenceV3 | null>(null);
  const [forkChange, setForkChange] = useState("");
  const [evidence, setEvidence] = useState<EvidenceV3 | null>(null);
  const [trials, setTrials] = useState<Trial[]>([]);
  const [status, setStatus] = useState("Ready / state the claim and the rule that would reject it");
  const [pending, setPending] = useState(false);
  const [locked, setLocked] = useState(false);
  const [permalink, setPermalink] = useState<string | null>(null);
  const [notice, setNotice] = useState<ReactNode>("");

  const symbols = useMemo(() => universe.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean), [universe]);
  const thresholdField = parseNumberField("Threshold", threshold, THRESHOLD_RANGE);
  const feeField = parseNumberField("Fee rate", fee, FEE_RANGE);
  const slippageField = parseNumberField("Slip / share", slippage, SLIPPAGE_RANGE);
  const lagField = parseNumberField("Signal lag (bars)", lag, LAG_RANGE);
  const thresholdValue = thresholdField.value;
  const rule = useMemo<FalsificationRule>(() => ({ metric, operator, threshold: thresholdValue, perturbationScope: scope }), [metric, operator, thresholdValue, scope]);
  const ruleIssue = useMemo(() => (!thresholdField.error && isRule(rule) ? ruleError(rule) : null), [rule, thresholdField.error]);
  const groups = useMemo(() => catalogue(symbols, start), [symbols, start]);
  const baseSpec = useMemo<StrategySpec | null>(() => {
    if (strategyId !== "custom") return STDLIB.find((item) => item.id === strategyId) ?? null;
    try { return JSON.parse(customSpec) as StrategySpec; } catch { return null; }
  }, [strategyId, customSpec]);
  const paramFields = useMemo(() => Object.fromEntries(Object.entries(paramOverrides).map(([name, text]) => [name, parseNumberField(name, text, baseSpec?.params?.[name])])), [baseSpec, paramOverrides]);
  const strategyError = useMemo(() => {
    if (!baseSpec) return "Strategy JSON does not parse.";
    const invalid = Object.values(paramFields).find((field) => field.error);
    if (invalid) return invalid.error;
    try { compileStrategy(baseSpec, Object.fromEntries(Object.entries(paramFields).map(([name, field]) => [name, field.value]))); return null; } catch (error) { return error instanceof Error ? error.message : "Invalid strategy."; }
  }, [baseSpec, paramFields]);
  const disabled = pending || locked;

  useEffect(() => {
    // The trial ledger lives in localStorage (an external store); read it after mount.
    queueMicrotask(() => setTrials(load(browserStorage("localStorage"), browserStorage("sessionStorage"))));
    const onStorage = (event: StorageEvent) => { if (event.key === TRIALS_KEY || event.key === null) setTrials(load(browserStorage("localStorage"))); };
    window.addEventListener("storage", onStorage);
    fetch("/api/health", { cache: "no-store" }).then((response) => response.json()).then((payload) => {
      const health = payload as { historicalAdapter?: { configured?: boolean; enabled?: boolean } };
      setProviderAvailable(Boolean(health.historicalAdapter?.configured && health.historicalAdapter?.enabled));
    }).catch(() => setProviderAvailable(false));
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  function applyDraft() {
    if (!draft) return;
    if (draft.rule) { setMetric(draft.rule.metric); setOperator(draft.rule.operator); setThreshold(String(draft.rule.threshold)); setScope(draft.rule.perturbationScope); }
    if (draft.strategy) {
      const known = STDLIB.find((item) => item.signal === draft.strategy?.signal && item.id !== draft.strategy?.id);
      if (known) { setStrategyId(known.id); setParamOverrides(Object.fromEntries(Object.entries(draft.strategy.params ?? {}).map(([name, spec]) => [name, String(spec.default)]))); }
      else { setStrategyId("custom"); setCustomSpec(JSON.stringify(draft.strategy, null, 2)); }
    }
    if (draft.universe.length) setUniverse(draft.universe.join(","));
    if (draft.window) { setStart(draft.window.start); setEnd(draft.window.end); }
    setClaim(prompt.slice(0, 240));
    setDraft(null);
    setStatus("Draft applied / review every field before locking — the draft is a reading, not a decision");
  }

  async function onCsv(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > 20_000_000) throw new Error("CSV files are limited to 20 MB.");
      const parsed = parseCsv(await file.text(), file.name.replace(/\..*$/, "").toUpperCase().replace(/[^A-Z0-9.-]/g, "").slice(0, 10) || "CSV");
      const skippedNote = parsed.skippedRows > 0 ? ` · ${parsed.skippedRows} ${parsed.skippedRows === 1 ? "row" : "rows"} skipped` : "";
      setLoaded({ series: parsed.series, provenance: csvProvenance(parsed.series, parsed.adjusted, file.name), label: `${file.name} · ${Object.keys(parsed.series).join(", ")}${skippedNote}` });
      setUniverse(Object.keys(parsed.series).slice(0, 8).join(","));
      const dates = Object.values(parsed.series).flat().map((bar) => bar.date).sort();
      if (dates.length) { setStart(dates[Math.min(dates.length - 1, 60)]); setEnd(dates[dates.length - 1]); }
      setStatus(`CSV parsed in this browser / bars never leave the page${skippedNote}`);
      void recordImpactEvent("csv_loaded", { detail: { mode: parsed.adjusted ? "adjusted" : "unadjusted" } });
    } catch (error) { setLoaded(null); setStatus(error instanceof Error ? error.message : "CSV could not be read."); }
  }

  async function onPack(file: File | undefined) {
    if (!file) return;
    try {
      const opened = openDataPack(JSON.parse(await file.text()) as DataPack);
      setLoaded({ ...opened, label: opened.provenance.source });
      setUniverse(Object.keys(opened.series).slice(0, 8).join(","));
      setStatus("Data pack verified (approved, licensed, hash matches)");
    } catch (error) { setLoaded(null); setStatus(error instanceof Error ? error.message : "Pack could not be opened."); }
  }

  function registerCustomPerturbation() {
    const { label, rationale } = customDraft;
    const overrides: Record<string, number> = {};
    if (customDraft.fee !== "") overrides.fee = Number(customDraft.fee);
    if (customDraft.slippage !== "") overrides.slippage = Number(customDraft.slippage);
    if (customDraft.lag !== "") overrides.lag = Number(customDraft.lag);
    if (!label.trim() || !rationale.trim()) { setStatus("A custom perturbation needs a label and a rationale written before the run."); return; }
    if (!Object.keys(overrides).length || Object.values(overrides).some((value) => !Number.isFinite(value) || value < 0)) { setStatus("Give at least one non-negative override (fee, slippage or lag)."); return; }
    const edit = registerCustom({ category: "custom", label: label.trim().slice(0, 80), rationale: rationale.trim().slice(0, 500), overrides });
    const perturbation: Perturbation = { id: `custom-${edit.registrationHash.slice(0, 8)}`, label: edit.label, edits: [edit] };
    setCustomPerturbations((items) => [...items, perturbation]);
    setSelected((items) => new Set(items).add(perturbation.id));
    setCustomDraft({ label: "", rationale: "", fee: "", slippage: "", lag: "" });
    setStatus(`Registered “${edit.label}” at ${edit.registeredAt} · hash ${edit.registrationHash.slice(0, 12)}`);
  }

  function chosenPerturbations(extra: Perturbation[] = []): Perturbation[] {
    const all = [...groups.flatMap((group) => group.items), ...customPerturbations, ...extra];
    const seen = new Set<string>();
    return all.filter((item) => (selected.has(item.id) || extra.includes(item)) && !seen.has(item.id) && seen.add(item.id));
  }

  function validate(): string | null {
    if (!claim.trim() || claim.length > 240) return "The claim must contain 1–240 characters.";
    if (thresholdField.error) return thresholdField.error;
    if (!isRule(rule)) return "The rule is incomplete.";
    if (ruleIssue) return ruleIssue;
    if (strategyError) return strategyError;
    if (!symbols.length || symbols.length > 8 || symbols.some((item) => !/^[A-Z][A-Z0-9.-]{0,9}$/.test(item))) return "Use one to eight valid ticker symbols.";
    const days = (Date.parse(end) - Date.parse(start)) / 86_400_000;
    if (!Number.isFinite(days) || days < 30 || days > 3650) return "The window must span 30 days to 10 years.";
    const costError = feeField.error ?? slippageField.error ?? lagField.error;
    if (costError) return costError;
    if ((dataMode === "csv" || dataMode === "pack") && !loaded) return "Load a data file first.";
    if (parent && !forkChange.trim()) return "A fork must say what changed from its parent.";
    return null;
  }

  async function run(extra: Perturbation[] = []) {
    const problem = validate();
    if (problem) { setStatus(problem); return; }
    const perturbations = chosenPerturbations(extra);
    if (!perturbations.length) { setStatus("Choose at least one perturbation."); return; }
    setPending(true);
    setPermalink(null);
    setNotice("");
    setStatus(`Running ${perturbations.length} perturbations, ε* on ${axes.size} axes${surface ? ", the survival surface" : ""}${nullSamples ? ` and ${nullSamples} null-twin markets` : ""}…`);
    const strategy = { ...(baseSpec as StrategySpec), params: Object.fromEntries(Object.entries(baseSpec?.params ?? {}).map(([name, spec]) => [name, { ...spec, default: paramFields[name]?.value ?? spec.default }])) };
    const config = { strategy: strategy.id, start, end, universe: symbols, fee: feeField.value, slippage: slippageField.value, lag: lagField.value };
    const lineage = parent ? forkLineage(parent, forkChange) : undefined;
    try {
      let artifact: EvidenceV3;
      if (dataMode === "provider") {
        const response = await fetch("/api/evidence/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ claim, falsification: describeRule(rule), rule, config, strategy, perturbations, epsilon: [...axes], lineage }) });
        const payload = await response.json() as EvidenceV3 & { error?: string };
        if (!response.ok) throw new Error(payload.error ?? "Provider run failed.");
        artifact = payload;
      } else {
        const local = browserStorage("localStorage");
        // Another tab may have added trials; without localStorage, this page keeps its own count.
        const before = local ? load(local, browserStorage("sessionStorage")) : trials;
        const result = await runInvestigation({
          claim, falsification: describeRule(rule), rule, config, strategy, perturbations,
          data: loaded && (dataMode === "csv" || dataMode === "pack") ? { series: loaded.series, provenance: loaded.provenance } : undefined,
          epsilon: [...axes], surface, nullTwin: nullSamples ? { samples: nullSamples } : false, lineage,
        }, before);
        const fresh = local ? load(local) : before;
        const next = [...fresh, ...result.trials.slice(before.length).filter((trial) => !fresh.some((item) => item.configHash === trial.configHash))];
        artifact = result.artifact;
        setTrials(next);
        save(local, next);
      }
      setEvidence(artifact);
      setLocked(true);
      setParent(null);
      setForkChange("");
      setStatus(`Done / ${artifact.verdict.verdict} · ${artifact.verdict.survivalCount}/${artifact.verdict.testedCount}`);
      void recordImpactEvent("field_run", { detail: { verdict: artifact.verdict.verdict } });
      if (artifact.epsilon?.weakest) void recordImpactEvent("epsilon_profile", { detail: { axis: artifact.epsilon.weakest.axis } });
      if (lineage) void recordImpactEvent("evidence_forked", { detail: { verdict: artifact.verdict.verdict } });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "The run failed.");
    } finally {
      setPending(false);
    }
  }

  function adopt(perturbation: Perturbation) {
    if (!evidence) return;
    setSelected((items) => new Set(items).add(perturbation.id));
    if (!groups.some((group) => group.items.some((item) => item.id === perturbation.id))) setCustomPerturbations((items) => items.some((item) => item.id === perturbation.id) ? items : [...items, perturbation]);
    setParent(evidence);
    setForkChange(`Added red-team perturbation: ${perturbation.label}`);
    setLocked(false);
    setStatus("Red-team perturbation added / the next run is a fork of the current evidence — review and run");
  }

  function startFork() {
    if (!evidence) return;
    setParent(evidence);
    setLocked(false);
    setStatus("Forking / change one assumption, say what changed, then run");
  }

  function download() {
    if (!evidence) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(evidence, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `epsilon-${evidence.artifactHash.slice(0, 12)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function sign() {
    if (!evidence) return;
    try {
      const signed = await signInBrowser(evidence);
      setEvidence(signed);
      setNotice("Signed with this browser's Ed25519 key. The signature sits outside the hash, so the artifact hash is unchanged.");
      void recordImpactEvent("evidence_signed", { artifactHash: evidence.artifactHash });
    } catch { setNotice("This browser does not support Ed25519 signing."); }
  }

  async function publish() {
    if (!evidence) return;
    setNotice("Publishing…");
    try {
      const response = await fetch("/api/evidence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(evidence) });
      const payload = await response.json() as { url?: string; error?: string };
      if (!response.ok || !payload.url) throw new Error(payload.error ?? "Publishing failed.");
      setPermalink(`${window.location.origin}${payload.url}`);
      setNotice("Published. Anyone can open the permalink and re-verify the hash in their own browser.");
      void recordImpactEvent("evidence_published", { artifactHash: evidence.artifactHash });
    } catch (error) {
      const portable = await encodePortable(evidence);
      const url = `${window.location.origin}/e/view#${portable}`;
      setPermalink(url);
      setNotice(`${error instanceof Error ? error.message : "Publishing is unavailable"} — a portable link that carries the whole artifact was made instead.`);
    }
  }

  async function portableLink() {
    if (!evidence) return;
    const url = `${window.location.origin}/e/view#${await encodePortable(evidence)}`;
    const copied = await copyText(url);
    setPermalink(url);
    setNotice(copied
      ? "Portable link copied. It contains the whole artifact; nothing is stored on a server."
      : "The browser did not allow copying. Select the link next to Permalink further down to copy it.");
  }

  async function copyBadge(link: string) {
    const markdown = `[![ε-evidence](${link}/badge.svg)](${link})`;
    setNotice(await copyText(markdown)
      ? "Badge markdown copied."
      : <>The browser did not allow copying. Select the badge markdown here to copy it: <code>{markdown}</code></>);
  }

  function loadCase001() {
    setClaim(referenceCase.claim);
    setMetric(referenceCase.falsificationRule.metric as Metric);
    setOperator(referenceCase.falsificationRule.operator as Operator);
    setThreshold(String(referenceCase.falsificationRule.threshold));
    setScope(referenceCase.falsificationRule.perturbationScope as "all" | "any");
    setStrategyId(V2_TO_ID[referenceCase.strategy] ?? "momentum-2pct");
    setParamOverrides({});
    setStart(referenceCase.start);
    setEnd(referenceCase.end);
    setUniverse(referenceCase.universe.join(","));
    setFee(String(referenceCase.fee));
    setSlippage(String(referenceCase.slippage));
    setLag("0");
    setSelected(new Set(["epsilon-1", "epsilon-2", "epsilon-3", "epsilon-4", "epsilon-5"]));
    setStatus(dataMode === "provider" ? "Case 001 loaded / historical bars from the provider" : "Case 001 loaded / on synthetic data this is a method demonstration, not the recorded historical case");
  }

  const paramSpecs = Object.entries(baseSpec?.params ?? {});

  return (
    <main className="lab-shell" id="main-content">
      <a className="skip-link" href="#experiment">Skip to experiment</a>
      <ProtocolHeader />
      <section className="lab-intro">
        <div><p className="eyebrow">Evidence protocol v3 / lab</p><h1>Find the distance<br /><span>at which it breaks.</span></h1></div>
        <p>Fix the rule that would reject your claim, run it through eight kinds of perturbation, and measure ε* — how far each assumption can move before the claim fails. Everything computes in this browser.</p>
      </section>

      <div className="lab-grid" id="experiment">
        <section className="setup-panel" aria-label="Experiment setup">
          <div className="panel-title"><div><p className="eyebrow">00 / Say it in words</p><h2>Draft from a sentence</h2></div></div>
          <label>Your claim, in plain language<textarea disabled={disabled} rows={3} maxLength={1000} value={prompt} onChange={(event) => setPrompt(event.target.value)} /></label>
          <div className="run-actions"><button type="button" className="edit-button" disabled={disabled} onClick={() => setDraft(draftFromText(prompt))}>Draft rule & strategy</button></div>
          {draft ? (
            <section className="draft-box" aria-live="polite" aria-label="Draft">
              <p className="eyebrow">Draft · {draft.confidence} · needs your confirmation</p>
              <ul>{draft.explanation.map((line) => <li key={line}>{line}</li>)}{draft.unresolved.map((line) => <li key={line} className="unresolved">{line}</li>)}</ul>
              <div className="run-actions"><button type="button" className="edit-button" onClick={applyDraft} disabled={draft.confidence === "none"}>I have read it — apply</button><button type="button" className="edit-button" onClick={() => setDraft(null)}>Discard</button></div>
            </section>
          ) : null}

          <div className="panel-title"><div><p className="eyebrow">01 / Define</p><h2>One claim. One rejection rule.</h2></div><span className={`mode-pill ${dataMode !== "synthetic" ? "mode-live" : ""}`}>{{ synthetic: "Synthetic", csv: "Your CSV", pack: "Open pack", provider: "Provider" }[dataMode]}</span></div>
          <label>Falsifiable claim<textarea disabled={disabled} maxLength={240} value={claim} onChange={(event) => setClaim(event.target.value)} rows={2} /></label>
          <fieldset className="rule-fieldset" disabled={disabled}>
            <legend>Machine rejection rule</legend>
            <div className="rule-grid rule-grid-4">
              <label>Metric<select value={metric} onChange={(event) => setMetric(event.target.value as Metric)}>{Object.entries(metricLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <label>Must be<select value={operator} onChange={(event) => setOperator(event.target.value as Operator)}>{Object.entries(operatorLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <NumberField label={metric === "max_drawdown" ? "Threshold (≤ 0%)" : "Threshold"} value={threshold} onChange={setThreshold} range={THRESHOLD_RANGE} />
              <label>Under<select value={scope} onChange={(event) => setScope(event.target.value as "all" | "any")}><option value="all">every perturbation</option><option value="any">any perturbation</option></select></label>
            </div>
            {metric === "max_drawdown" ? <p className="field-note">Drawdown is 0% or negative (for example, -15 for a 15% drawdown limit; use &gt; -15 or ≥ -15).</p> : null}
            {ruleIssue ? <div className="field-error" role="alert">{ruleIssue}</div> : null}
            {thresholdField.error ? null : <p>{describeRule(rule)}</p>}
          </fieldset>

          <label>Data<select disabled={disabled} value={dataMode} onChange={(event) => { setDataMode(event.target.value as DataMode); setLoaded(null); }}>
            <option value="synthetic">Controlled synthetic market (CSP-v1)</option>
            <option value="csv">Your CSV — computed in this browser</option>
            <option value="pack">Open data pack (verified by hash)</option>
            <option value="provider" disabled={!providerAvailable}>Server data provider{providerAvailable ? "" : " · not configured"}</option>
          </select></label>
          {dataMode === "csv" ? <label className="file-input">CSV with date + close (or adj close), optional symbol column<input disabled={disabled} type="file" accept=".csv,text/csv" onChange={(event) => void onCsv(event.target.files?.[0])} /></label> : null}
          {dataMode === "pack" ? <label className="file-input">Data pack JSON (manifest + series)<input disabled={disabled} type="file" accept=".json,application/json" onChange={(event) => void onPack(event.target.files?.[0])} /></label> : null}
          <p className="field-note">{dataMode === "synthetic" ? "Deterministic per ticker and date; any symbol works. Learning the method, not market history." : dataMode === "provider" ? "Adjusted daily bars fetched server-side; the credential never reaches the browser." : loaded ? `Loaded: ${loaded.label} · fingerprint ${loaded.provenance.fingerprint.slice(0, 16)}` : "Nothing is uploaded; parsing happens on this page."}</p>
          <button type="button" className="edit-button" disabled={disabled} onClick={loadCase001}>Load case 001 configuration</button>

          <div className="config-grid">
            <label>Strategy<select disabled={disabled} value={strategyId} onChange={(event) => { setStrategyId(event.target.value); setParamOverrides({}); }}>{STDLIB.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="custom">Custom (strategy language)…</option></select></label>
            <label>Universe<input disabled={disabled} value={universe} onChange={(event) => setUniverse(event.target.value.toUpperCase())} maxLength={80} spellCheck={false} /></label>
            {paramSpecs.map(([name, spec]) => <NumberField key={name} label={name} disabled={disabled} range={spec} value={paramOverrides[name] ?? String(spec.default)} onChange={(text) => setParamOverrides((items) => ({ ...items, [name]: text }))} />)}
            <label>Start<input disabled={disabled} type="date" value={start} onChange={(event) => setStart(event.target.value)} /></label>
            <label>End<input disabled={disabled} type="date" value={end} onChange={(event) => setEnd(event.target.value)} /></label>
            <NumberField label="Fee rate" disabled={disabled} range={FEE_RANGE} value={fee} onChange={setFee} />
            <NumberField label="Slip / share" disabled={disabled} range={SLIPPAGE_RANGE} value={slippage} onChange={setSlippage} />
            <NumberField label="Signal lag (bars)" disabled={disabled} range={LAG_RANGE} value={lag} onChange={setLag} />
          </div>
          {strategyId === "custom" ? <label>Strategy specification (JSON)<textarea className="code-input" disabled={disabled} rows={8} value={customSpec} onChange={(event) => setCustomSpec(event.target.value)} spellCheck={false} /></label> : <p className="field-note">{baseSpec?.signal ? `signal: ${baseSpec.signal}` : `entry: ${baseSpec?.entry} · exit: ${baseSpec?.exit}`}{baseSpec?.notes ? ` — ${baseSpec.notes}` : ""}</p>}
          {strategyError ? <p className="field-error">{strategyError}</p> : null}

          <div className="panel-title"><div><p className="eyebrow">02 / Perturb</p><h2>Choose the neighbourhood</h2></div></div>
          {groups.map((group) => (
            <fieldset key={group.group} className="perturb-group" disabled={disabled}>
              <legend>{group.group}</legend>
              {group.items.map((item) => <label key={item.id} className="check"><input type="checkbox" checked={selected.has(item.id)} onChange={(event) => setSelected((items) => { const next = new Set(items); if (event.target.checked) next.add(item.id); else next.delete(item.id); return next; })} />{item.label}</label>)}
            </fieldset>
          ))}
          <fieldset className="perturb-group" disabled={disabled}>
            <legend>Custom · registered before the run</legend>
            {customPerturbations.map((item) => <label key={item.id} className="check"><input type="checkbox" checked={selected.has(item.id)} onChange={(event) => setSelected((items) => { const next = new Set(items); if (event.target.checked) next.add(item.id); else next.delete(item.id); return next; })} />{item.label}</label>)}
            <div className="config-grid">
              <label>Label<input value={customDraft.label} maxLength={80} onChange={(event) => setCustomDraft({ ...customDraft, label: event.target.value })} /></label>
              <label>Fee (absolute)<input value={customDraft.fee} inputMode="decimal" onChange={(event) => setCustomDraft({ ...customDraft, fee: event.target.value })} /></label>
              <label>Slippage (absolute)<input value={customDraft.slippage} inputMode="decimal" onChange={(event) => setCustomDraft({ ...customDraft, slippage: event.target.value })} /></label>
              <label>Lag (bars)<input value={customDraft.lag} inputMode="numeric" onChange={(event) => setCustomDraft({ ...customDraft, lag: event.target.value })} /></label>
            </div>
            <label>Why this perturbation matters (written before you see results)<input value={customDraft.rationale} maxLength={500} onChange={(event) => setCustomDraft({ ...customDraft, rationale: event.target.value })} /></label>
            <button type="button" className="edit-button" onClick={registerCustomPerturbation}>Register (timestamp + hash)</button>
          </fieldset>

          <fieldset className="perturb-group" disabled={disabled}>
            <legend>Analyses</legend>
            {AXES.map((axis) => <label key={axis} className="check"><input type="checkbox" checked={axes.has(axis)} onChange={(event) => setAxes((items) => { const next = new Set(items); if (event.target.checked) next.add(axis); else next.delete(axis); return next; })} />ε* on {axis}</label>)}
            <label className="check">
              <input type="checkbox" disabled={dataMode === "provider"} checked={Boolean(surface)} onChange={(event) => setShowSurface(event.target.checked)} />
              Survival surface{dataMode === "provider" ? " (unavailable with provider data)" : ""}
            </label>
            {surface && (
              <div className="config-grid">
                {(["x", "y"] as const).map((side) => {
                  const otherAxis = surface[side === "x" ? "y" : "x"].axis;
                  return (
                    <label key={side}>{side.toUpperCase()} axis
                      <select value={surface[side].axis} onChange={(event) => {
                        const axis = event.target.value as keyof typeof SURFACE_AXES;
                        setSurfaceAxes({ ...surface, [side]: SURFACE_AXES[axis] });
                      }}>
                        {Object.keys(SURFACE_AXES).map((axis) => (
                          <option key={axis} value={axis} disabled={axis === otherAxis}>{axis}</option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              </div>
            )}
            <label>Null-twin markets<select value={nullSamples} onChange={(event) => setNullSamples(Number(event.target.value))}><option value={0}>Off</option><option value={60}>60</option><option value={100}>100</option><option value={200}>200</option></select></label>
            <p className="field-note">Trials kept in this browser: {trials.length} (the deflated Sharpe counts every distinct configuration you try). <button type="button" className="inline-button" onClick={() => { setTrials([]); for (const kind of ["localStorage", "sessionStorage"] as const) { try { browserStorage(kind)?.removeItem(TRIALS_KEY); } catch { /* ignore */ } } }}>Reset</button></p>
          </fieldset>

          {parent ? <label className="fork-box">Fork of {parent.artifactHash.slice(0, 12)} — what changed?<input value={forkChange} maxLength={300} onChange={(event) => setForkChange(event.target.value)} /></label> : null}
          <div className="run-actions">
            <button type="button" className="run-button" disabled={disabled} onClick={() => void run()}>{pending ? "Computing…" : locked ? "Locked" : parent ? "Run fork" : "Lock & run"} <span>{pending ? "◌" : "→"}</span></button>
            {locked && evidence ? <button type="button" className="edit-button" onClick={startFork}>Fork & change one thing</button> : null}
            {locked ? <button type="button" className="edit-button" onClick={() => { setLocked(false); setEvidence(null); setStatus("Ready / a new experiment"); }}>New experiment</button> : null}
          </div>
          <output aria-live="polite" className="run-status">{status}</output>
        </section>

        <section className="result-panel" aria-label="Evidence">
          {!evidence ? <EmptyEvidence /> : (
            <EvidenceView artifact={evidence} note={fieldNote(evidence)} onAdopt={adopt} permalink={permalink ?? undefined} actions={
              <div className="artifact-actions">
                <p>{notice || "Research use only · not investment advice"}</p>
                <div>
                  <button type="button" onClick={download}>Download JSON ↓</button>
                  <button type="button" onClick={() => void sign()}>Sign (Ed25519)</button>
                  <button type="button" onClick={() => void publish()}>Publish permalink</button>
                  <button type="button" onClick={() => void portableLink()}>Portable link</button>
                  {permalink?.includes("/e/") && !permalink.includes("/e/view") ? <button type="button" onClick={() => void copyBadge(permalink)}>Copy badge markdown</button> : null}
                </div>
              </div>
            } />
          )}
        </section>
      </div>
      <footer className="lab-footer"><span>Claims, settings and data are processed in your browser. Nothing is stored unless you press Publish.</span><Link href="/status">Method, limitations & data disclosure →</Link></footer>
    </main>
  );
}

function EmptyEvidence() {
  return <div className="empty-evidence"><p className="eyebrow">ε* / breaking distance</p><h2>A single backtest is an answer.<br />The distance to failure is evidence.</h2><div className="empty-lines">{["Fee", "Slippage", "Signal lag", "Window", "Asset removal"].map((item) => <div key={item}><span>ε* / {item}</span><i /></div>)}</div></div>;
}
