"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  charges, describeAxis, describeRule, publicKeyFingerprint, redTeam, verifyEvidence, verifySignature,
  type AxisProfile, type EpsilonProfile, type EvidenceV3, type Metric, type Perturbation, type RunResult, type StatisticsBlock, type SurfaceAxis, type SurvivalSurface,
} from "../../lib/core";

export const RUN_COLORS = ["#f5f5f0", "#a88cff", "#ff8b5d", "#4dd9c0", "#ffc857", "#ef5da8", "#7fb3ff", "#c3e88d", "#f78c6c", "#89ddff", "#ffcb6b", "#c792ea"];
const VERDICT_TEXT = { survives: "Survives the tested neighbourhood", fragile: "Fragile", rejected: "Rejected", inconclusive: "Inconclusive — no verdict" } as const;
const AXIS_NAMES: Record<string, string> = { fee: "Fee", slippage: "Slippage", lag: "Signal lag", window: "Window shift", "drop-asset": "Asset removal" };

export function signed(value: number, digits = 2, suffix = "%") {
  return `${value > 0 ? "+" : ""}${value.toFixed(digits)}${suffix}`;
}

export function metricText(value: number | null, metric: Metric) {
  if (value === null) return "—";
  return metric === "sharpe" ? signed(value, 3, "") : signed(value);
}

export function VerdictPill({ verdict, survived, tested }: { verdict: EvidenceV3["verdict"]["verdict"]; survived: number; tested: number }) {
  return <div className={`verdict verdict-${verdict}`}><span>{VERDICT_TEXT[verdict]}</span><strong>{survived}/{tested}</strong></div>;
}

function polyline(path: number[], min: number, max: number, width = 640, height = 190) {
  return path.map((value, index) => `${((index / Math.max(1, path.length - 1)) * width).toFixed(1)},${(height - ((value - min) / (max - min || 1)) * (height - 40)).toFixed(1)}`).join(" ");
}

export function RunChart({ runs, benchmark }: { runs: RunResult[]; benchmark: RunResult | null }) {
  const drawn = [...runs, ...(benchmark ? [benchmark] : [])].filter((run) => run.status === "succeeded" && run.path.length > 1);
  if (!drawn.length) return null;
  const values = drawn.flatMap((run) => run.path);
  const min = Math.min(...values) - 0.5;
  const max = Math.max(...values) + 0.5;
  return (
    <figure className="lab-chart">
      <figcaption><span>Equity paths, baseline in white</span><span>Start = 100{benchmark ? " · dashed = buy & hold" : ""}</span></figcaption>
      <svg viewBox="0 0 640 210" role="img" aria-label="Normalized equity paths of the baseline, each perturbation and the buy-and-hold reference">
        {[40, 90, 140, 190].map((y) => <line key={y} x1="0" y1={y} x2="640" y2={y} className="grid-line" />)}
        {drawn.map((run, index) => (
          <polyline key={run.id} points={polyline(run.path, min, max)} fill="none" stroke={run.category === "benchmark" ? "#6f716a" : RUN_COLORS[index % RUN_COLORS.length]} strokeDasharray={run.category === "benchmark" ? "5 5" : undefined} strokeWidth={run.id === "baseline" ? 2.5 : 1.4} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </figure>
  );
}

export function RunsTable({ runs, benchmark, metric }: { runs: RunResult[]; benchmark: RunResult | null; metric: Metric }) {
  const rows = [...runs, ...(benchmark ? [benchmark] : [])];
  return (
    <div className="table-scroll">
      <table className="result-table">
        <caption className="sr-only">Baseline, perturbation and reference outcomes</caption>
        <thead><tr><th>Run</th><th>Changed</th><th>Return</th><th>Sharpe</th><th>Drawdown</th><th>Cost</th><th>Trades</th></tr></thead>
        <tbody>
          {rows.map((run, index) => (
            <tr key={run.id} className={run.category === "benchmark" ? "benchmark-row" : undefined}>
              <th scope="row"><i style={{ background: run.category === "benchmark" ? "#6f716a" : RUN_COLORS[index % RUN_COLORS.length] }} />{run.label}{run.distribution ? <small className="dist-note">q{Math.round(run.distribution.quantile * 100)} of {run.distribution.seeds} · {metric === "sharpe" ? "Sharpe" : "%"} {run.distribution.min.toFixed(2)} … {run.distribution.max.toFixed(2)}</small> : null}</th>
              {run.status === "succeeded" ? (
                <><td>{run.changed}</td><td><strong>{signed(run.returnPct)}</strong></td><td>{run.sharpe.toFixed(3)}</td><td>{run.drawdown.toFixed(2)}%</td><td>{run.costPct.toFixed(3)}%</td><td>{run.trades}</td></>
              ) : <td colSpan={6} className="failed-cell">Could not be computed: {run.error}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function axisValue(profile: AxisProfile) {
  if (profile.status === "breaks") {
    if (profile.axis === "fee" || profile.axis === "slippage") return `${profile.epsilonStar}×`;
    if (profile.axis === "lag") return `+${profile.epsilonStar} bar${profile.epsilonStar === 1 ? "" : "s"}`;
    if (profile.axis === "window") return `${profile.epsilonStar}d ${profile.detail}`;
    return `drop ${profile.detail}`;
  }
  if (profile.status === "baseline-fails") return "0";
  if (profile.status === "unbreakable") return "not reached";
  if (profile.status === "not-applicable") return "n/a";
  return "error";
}

export function EpsilonProfileView({ profile }: { profile: EpsilonProfile }) {
  return (
    <section className="epsilon-profile" aria-label="Breaking distance profile">
      <div className="block-heading"><p className="eyebrow">ε* / breaking distance</p><h3>How far each assumption can move before the rule fails</h3></div>
      <ol>
        {profile.axes.map((axis) => (
          <li key={axis.axis} className={`axis-row axis-${axis.status}${profile.weakest?.axis === axis.axis ? " axis-weakest" : ""}`}>
            <span className="axis-name">{AXIS_NAMES[axis.axis]}{profile.weakest?.axis === axis.axis ? <em>weakest</em> : null}</span>
            <strong className="axis-value">{axisValue(axis)}</strong>
            <span className="axis-bar" aria-hidden="true"><i style={{ width: `${Math.round(axis.fragility * 100)}%` }} /></span>
            <span className="axis-scan" aria-hidden="true">{axis.scanned.slice(0, 24).map((sample, index) => <b key={index} className={sample.pass === null ? "scan-null" : sample.pass ? "scan-pass" : "scan-fail"} title={`${sample.value}: ${sample.metric === null ? "error" : sample.metric.toFixed(3)}`} />)}</span>
            <span className="axis-note">{describeAxis(axis)}{axis.note && axis.status !== "not-applicable" && axis.status !== "error" ? ` · ${axis.note}` : ""}</span>
          </li>
        ))}
      </ol>
      <p className="block-foot">{profile.evaluations} engine evaluations. Bars rank closeness to failure; a ⚠ non-monotonic axis passes and fails more than once, so ε* is the nearest break, not a cliff edge.</p>
    </section>
  );
}

export function SurfaceView({ surface, metric }: { surface: SurvivalSurface; metric: Metric }) {
  const label = (axis: string, value: number) => axis === "lag" ? `+${value}` : axis === "window" ? `${value}d` : `${value}×`;
  const metricName = metric === "sharpe" ? "Annualized Sharpe" : metric === "max_drawdown" ? "Maximum drawdown" : "Net total return";
  const columns = surface.x.values.length;
  const last = columns * surface.cells.length - 1;
  const [cursor, setCursor] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const active = Math.min(cursor, last);

  function coordinate({ axis, values }: SurfaceAxis, index: number) {
    const value = values[index];
    const name = AXIS_NAMES[axis];
    if (axis === "window") return `${name} ${value} day${Math.abs(value) === 1 ? "" : "s"}`;
    if (axis === "lag") return `${name} +${value} bar${value === 1 ? "" : "s"}`;
    return `${name} ${label(axis, value)}`;
  }

  // Keep one Tab stop even on large surfaces. Arrow keys stay in the current row or column.
  function navigate(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.metaKey || event.shiftKey) return;
    const column = active % columns;
    let target = active;
    switch (event.key) {
      case "ArrowLeft": if (column > 0) target--; break;
      case "ArrowRight": if (column < columns - 1) target++; break;
      case "ArrowUp": target -= columns; break;
      case "ArrowDown": target += columns; break;
      case "Home": target = event.ctrlKey ? 0 : active - column; break;
      case "End": target = event.ctrlKey ? last : active - column + columns - 1; break;
      case "Escape": setDismissed(true); return;
      default: return;
    }
    event.preventDefault();
    event.currentTarget.querySelectorAll<HTMLElement>('[role="gridcell"]')[target]?.focus();
  }

  return (
    <section className="surface-view" aria-label="Survival surface">
      <div className="block-heading"><p className="eyebrow">Survival surface</p><h3>{AXIS_NAMES[surface.x.axis]} × {AXIS_NAMES[surface.y.axis]} — {Math.round(surface.survivalRate * 100)}% of {surface.evaluated} cells pass</h3></div>
      <div className="surface-grid" role="grid" aria-label="Survival surface" aria-readonly="true"
        aria-description="Use the arrow keys to move between cells." onKeyDown={navigate}
        data-dismissed={dismissed || undefined} style={{ gridTemplateColumns: `4rem repeat(${columns}, minmax(0, 1fr))` }}>
        <div role="row" style={{ display: "contents" }}>
          <span role="columnheader"><span className="sr-only">{AXIS_NAMES[surface.y.axis]}</span></span>
          {surface.x.values.map((value) => <span role="columnheader" key={`x${value}`} className="surface-label">{label(surface.x.axis, value)}</span>)}
        </div>
        {surface.cells.map((row, y) => (
          <div key={`r${y}`} className="surface-row" role="row" style={{ display: "contents" }}>
            <span role="rowheader" className="surface-label">{label(surface.y.axis, surface.y.values[y])}</span>
            {row.map((cell, x) => {
              const index = y * columns + x;
              const result = cell.pass === null ? "Not evaluated" : cell.pass ? "Pass" : "Fail";
              const value = cell.metric === null ? "unavailable" : `${cell.metric.toFixed(3)}${metric === "sharpe" ? "" : "%"}`;
              const description = `${coordinate(surface.x, x)}, ${coordinate(surface.y, y)}. ${result}. ${metricName} ${value}`;
              return (
                <span key={`c${x}`} className={`surface-cell ${cell.pass === null ? "cell-null" : cell.pass ? "cell-pass" : "cell-fail"}`}
                  role="gridcell" title={description} tabIndex={index === active ? 0 : -1}
                  onFocus={() => { setCursor(index); setDismissed(false); }}>
                  <span className="sr-only">{description}</span>
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <p className="block-foot">Rows: {AXIS_NAMES[surface.y.axis]}; columns: {AXIS_NAMES[surface.x.axis]}. Teal passes the rule, orange fails it.</p>
    </section>
  );
}

export function StatisticsView({ statistics, metric }: { statistics: StatisticsBlock; metric: Metric }) {
  const dsr = statistics.deflatedSharpe;
  const twin = statistics.nullTwin;
  const maxCount = twin ? Math.max(1, ...twin.histogram.counts) : 1;
  const observedX = twin && twin.histogram.edges.length > 1 ? Math.min(1, Math.max(0, (twin.observed - twin.histogram.edges[0]) / (twin.histogram.edges[twin.histogram.edges.length - 1] - twin.histogram.edges[0] || 1))) : null;
  return (
    <section className="stats-view" aria-label="Statistical checks">
      <div className="block-heading"><p className="eyebrow">Statistics</p><h3>Was this result chosen, or merely lucky?</h3></div>
      <div className="stats-grid">
        {dsr ? (
          <article>
            <span>Deflated Sharpe confidence</span><strong>{Number.isFinite(dsr.dsr) ? `${(dsr.dsr * 100).toFixed(1)}%` : "—"}</strong>
            <p>{dsr.note} Probabilistic Sharpe (no selection adjustment): {Number.isFinite(dsr.psr) ? `${(dsr.psr * 100).toFixed(1)}%` : "—"}. Trials counted: {statistics.trialCount}.</p>
          </article>
        ) : null}
        {twin ? (
          <article>
            <span>Null twin · {twin.method}</span><strong>p = {twin.pValue}</strong>
            <svg viewBox="0 0 200 60" className="null-hist" role="img" aria-label={`Distribution of the rule metric on ${twin.samples} surrogate markets, with the observed value marked`}>
              {twin.histogram.counts.map((count, index) => <rect key={index} x={(index / twin.histogram.counts.length) * 200} y={60 - (count / maxCount) * 52} width={200 / twin.histogram.counts.length - 1} height={(count / maxCount) * 52} />)}
              {observedX !== null ? <line x1={observedX * 200} x2={observedX * 200} y1="0" y2="60" className="observed-line" /> : null}
            </svg>
            <p>{twin.samples} surrogate markets with the direction removed; the strategy met the rule on {(twin.nullPassRate * 100).toFixed(0)}% of them. Observed {metric === "sharpe" ? twin.observed.toFixed(3) : `${twin.observed.toFixed(2)}%`} (line).</p>
          </article>
        ) : null}
      </div>
    </section>
  );
}

export function ProsecutorView({ artifact, onAdopt }: { artifact: EvidenceV3; onAdopt?: (perturbation: Perturbation) => void }) {
  const list = charges(artifact);
  const proposals = redTeam(artifact.config, artifact.perturbations, artifact.epsilon, 5);
  return (
    <section className="prosecutor" aria-label="Prosecution">
      <div className="block-heading"><p className="eyebrow">Prosecutor</p><h3>The case against this claim</h3></div>
      <ul className="charges">
        {list.length ? list.map((charge, index) => <li key={index} className={`charge charge-${charge.severity}`}><span>{charge.severity}</span><p>{charge.text}<small>{charge.evidence}</small></p></li>) : <li className="charge"><p>No measured axis broke within the scanned range. That is local evidence, not proof.</p></li>}
      </ul>
      <div className="red-team">
        <p className="eyebrow">Untested — red-team proposals</p>
        {proposals.map((proposal) => (
          <div key={proposal.perturbation.id} className="proposal">
            <div><strong>{proposal.perturbation.label}</strong><p>{proposal.rationale}</p></div>
            {onAdopt ? <button type="button" className="edit-button" onClick={() => onAdopt(proposal.perturbation)}>Add & re-run</button> : null}
          </div>
        ))}
      </div>
    </section>
  );
}

type SignatureState = { publicKey: string; signer?: string; signedAt: string; ok: boolean | null };

export function IntegrityView({ artifact, permalink }: { artifact: EvidenceV3; permalink?: string }) {
  const result = useMemo(() => verifyEvidence(artifact), [artifact]);
  const [sigState, setSigState] = useState<{ artifact: EvidenceV3; list: SignatureState[] } | null>(null);
  const signatures: SignatureState[] =
    sigState && sigState.artifact === artifact
      ? sigState.list
      : (artifact.signatures ?? []).map((item) => ({ publicKey: item.publicKey, signer: item.signer, signedAt: item.signedAt, ok: null }));
  useEffect(() => {
    let cancelled = false;
    void Promise.all((artifact.signatures ?? []).map((item) => verifySignature(artifact.artifactHash, item))).then((outcomes) => {
      if (!cancelled) {
        setSigState({
          artifact,
          list: (artifact.signatures ?? []).map((item, index) => ({ publicKey: item.publicKey, signer: item.signer, signedAt: item.signedAt, ok: outcomes[index] })),
        });
      }
    });
    return () => { cancelled = true; };
  }, [artifact]);
  return (
    <section className="integrity" aria-label="Integrity and provenance">
      <div className={`integrity-check ${result.ok ? "check-ok" : "check-fail"}`}>
        <strong>{result.ok ? "✓ Verified in this browser" : "✗ Does not verify"}</strong>
        <p>{result.ok ? "SHA-256 of the canonical content was recomputed here and matches both evidenceId and artifactHash." : `${result.reason ?? "Hash mismatch."} The content was altered after it was hashed.`}</p>
      </div>
      <dl className="proof-grid">
        <div><dt>artifactHash</dt><dd><code>{artifact.artifactHash}</code></dd></div>
        <div><dt>evidenceId</dt><dd><code>{artifact.evidenceId}</code></dd></div>
        <div><dt>Data fingerprint</dt><dd><code>{artifact.data.fingerprint}</code></dd></div>
        <div><dt>Data</dt><dd>{artifact.data.mode} · {artifact.data.source}{artifact.data.adjusted === null ? "" : artifact.data.adjusted ? " · adjusted" : " · unadjusted"}</dd></div>
        <div><dt>Engine</dt><dd>{artifact.software.engine} · protocol {artifact.software.protocol}{artifact.software.commitSha ? ` · ${artifact.software.commitSha.slice(0, 12)}` : ""}</dd></div>
        <div><dt>Generated</dt><dd>{artifact.generatedAt}</dd></div>
        <div><dt>Lineage</dt><dd>{artifact.lineage.parent ? <>Fork (depth {artifact.lineage.depth}) of <Link href={`/e/${artifact.lineage.parent.artifactHash}`}><code>{artifact.lineage.parent.artifactHash.slice(0, 16)}</code></Link> — {artifact.lineage.change}</> : "Original (no parent)"}</dd></div>
        {permalink ? <div><dt>Permalink</dt><dd><code>{permalink}</code></dd></div> : null}
      </dl>
      <div className="signatures">
        <p className="eyebrow">Signatures</p>
        {signatures.length ? signatures.map((item, index) => <p key={index} className={item.ok === false ? "sig-bad" : item.ok ? "sig-ok" : undefined}>{item.ok === null ? "…" : item.ok ? "✓" : "✗"} Ed25519 key <code>{publicKeyFingerprint(item.publicKey)}</code>{item.signer ? ` (“${item.signer}”)` : ""} · {item.signedAt}</p>) : <p>Unsigned. The hash proves the content is unchanged, not who produced it.</p>}
      </div>
    </section>
  );
}

export function EvidenceView({ artifact, onAdopt, permalink, actions, note }: { artifact: EvidenceV3; onAdopt?: (perturbation: Perturbation) => void; permalink?: string; actions?: React.ReactNode; note?: string | null }) {
  const metric = artifact.falsificationRule.metric;
  return (
    <article className="generated-evidence">
      <div className="result-heading">
        <div><p className="eyebrow">Evidence / {artifact.data.mode} / epsilon.evidence.v3</p><h2>{artifact.claim}</h2></div>
        <VerdictPill verdict={artifact.verdict.verdict} survived={artifact.verdict.survivalCount} tested={artifact.verdict.testedCount} />
      </div>
      {note ? <p className="field-note">{note}</p> : null}
      <div className="rejection"><span>Pre-committed rule</span><p>{describeRule(artifact.falsificationRule)}</p>{artifact.verdict.reasons.length ? <p className="reasons">{artifact.verdict.reasons.join(" ")}</p> : null}</div>
      {actions}
      <RunChart runs={artifact.runs} benchmark={artifact.benchmark} />
      <RunsTable runs={artifact.runs} benchmark={artifact.benchmark} metric={metric} />
      <div className="evidence-metrics">
        <div><span>Worst tested value</span><strong>{metricText(artifact.verdict.worstCase, metric)}</strong></div>
        <div><span>Worst margin to the rule</span><strong>{metricText(artifact.verdict.worstMargin, metric)}</strong></div>
        <div><span>Largest sensitivity</span><strong>{artifact.verdict.largestSensitivity ? `${artifact.verdict.largestSensitivity.label} ${signed(artifact.verdict.largestSensitivity.delta, 2, "")}` : "—"}</strong></div>
        <div><span>Nearest failure</span><strong>{artifact.verdict.nearestFailure ? artifact.verdict.nearestFailure.label : "none"}</strong></div>
      </div>
      {artifact.epsilon ? <EpsilonProfileView profile={artifact.epsilon} /> : null}
      {artifact.surface ? <SurfaceView surface={artifact.surface} metric={metric} /> : null}
      {artifact.statistics ? <StatisticsView statistics={artifact.statistics} metric={metric} /> : null}
      <ProsecutorView artifact={artifact} onAdopt={onAdopt} />
      <IntegrityView artifact={artifact} permalink={permalink} />
      <details className="strategy-source"><summary>Strategy specification</summary><pre>{JSON.stringify(artifact.strategy, null, 2)}</pre></details>
      <ul className="limitations">{artifact.limitations.map((item) => <li key={item}>{item}</li>)}</ul>
    </article>
  );
}
