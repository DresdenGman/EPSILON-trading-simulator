"use client";

import { useMemo, useState } from "react";
import { CRISIS_PRESETS, compositeScore, crisisMarket, references, replay, stressDecisions, templatePeriod, type CrisisMarket, type Decision } from "../../lib/core";
import { ProtocolPage } from "../../components/protocol/protocol-shell";
import { recordImpactEvent } from "../../components/impact-tracker";
import { signed } from "../../components/protocol/evidence-view";

/** Equal-weight basket index (first game date = 100) through every game date. */
function basket(market: CrisisMarket): number[] {
  const first = market.dates[0];
  const lookup = market.preset.universe.map((symbol) => new Map(market.series[symbol].map((bar) => [bar.date, bar.close])));
  return market.dates.map((date) => 100 * lookup.reduce((sum, closes) => sum + (closes.get(date) ?? 0) / (closes.get(first) ?? 1), 0) / lookup.length);
}

function Chart({ values, upto, exposures }: { values: number[]; upto: number; exposures: number[] }) {
  const width = 720, height = 220;
  const shown = values.slice(0, Math.max(upto, 1));
  const min = Math.min(...values.slice(0, Math.max(upto, 1))) * 0.98, max = Math.max(...values.slice(0, Math.max(upto, 1))) * 1.02;
  const x = (index: number) => (index / Math.max(values.length - 1, 1)) * width;
  const y = (value: number) => height - ((value - min) / Math.max(max - min, 1e-9)) * height;
  return (
    <svg className="crisis-chart" viewBox={`0 0 ${width} ${height + 24}`} aria-labelledby="crisis-chart-title"><title id="crisis-chart-title">{`Basket index through day ${upto} of ${values.length}; shaded bars show your committed exposure`}</title>
      {exposures.slice(0, upto).map((exposure, index) => <rect key={index} x={x(index)} y={height + 6} width={Math.max(width / values.length, 1)} height={14} fill="#a88cff" opacity={0.15 + 0.85 * exposure} />)}
      <polyline fill="none" stroke="#f2f1eb" strokeWidth="1.6" points={shown.map((value, index) => `${x(index)},${y(value)}`).join(" ")} />
      <line x1={x(upto)} x2={x(upto)} y1={0} y2={height} stroke="#555751" strokeDasharray="3 4" />
    </svg>
  );
}

export default function CrisisPage() {
  const [presetId, setPresetId] = useState(CRISIS_PRESETS[0].id);
  const market = useMemo(() => crisisMarket(CRISIS_PRESETS.find((item) => item.id === presetId) ?? CRISIS_PRESETS[0]), [presetId]);
  const index = useMemo(() => basket(market), [market]);
  const [day, setDay] = useState(0);
  const [exposure, setExposure] = useState(100);
  const [exposures, setExposures] = useState<number[]>([]);
  const finished = day >= market.dates.length;

  const reset = (id = presetId) => { setPresetId(id); setDay(0); setExposures([]); setExposure(100); };
  const advance = (days: number) => {
    const steps = Math.min(days, market.dates.length - day);
    const next = [...exposures, ...Array.from({ length: steps }, () => exposure / 100)];
    setExposures(next);
    setDay(day + steps);
    if (day + steps >= market.dates.length) void recordImpactEvent("crisis_completed", { detail: { mode: market.preset.id } });
  };

  const decisions: Decision[] = useMemo(() => exposures.map((value, position) => ({ date: market.dates[position], exposure: value })), [exposures, market]);
  const live = useMemo(() => (decisions.length ? replay({ ...market, dates: market.dates.slice(0, decisions.length) }, decisions) : null), [decisions, market]);
  const result = useMemo(() => {
    if (!finished) return null;
    const played = replay(market, decisions);
    return { score: compositeScore(played), played, stress: stressDecisions(market, decisions), refs: references(market) };
  }, [finished, market, decisions]);
  const [periodStart, periodEnd] = templatePeriod(market.preset.template);

  return (
    <ProtocolPage eyebrow="Crisis challenge / forward-only" title={<>Decide one day<br /><span>at a time.</span></>}
      intro={<><p>Set the share of your portfolio in an equal-weight basket, one trading day at a time, without seeing the future. The market is the CSP-v1 synthetic market with the shape of a historical crisis replayed into it ({periodStart} → {periodEnd}). The dates and tickers are synthetic; the shock shape is the only historical input.</p><p>At the end your decisions are scored with the original desktop simulator’s composite score, then replayed under higher costs and delayed execution: the same choices, nearby assumptions.</p></>}>
      <section className="crisis-setup">
        <label>Scenario<select value={presetId} onChange={(event) => reset(event.target.value)}>{CRISIS_PRESETS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <p>{market.preset.description} Basket: {market.preset.universe.join(", ")} · fee {market.preset.cost.fee * 100}% · slippage ${market.preset.cost.slippage}/share.</p>
      </section>
      <section className="crisis-board">
        <div className="crisis-status"><span>Day {Math.min(day + 1, market.dates.length)} / {market.dates.length}</span><span>{market.dates[Math.min(day, market.dates.length - 1)]}</span><span>Portfolio {live ? signed(live.metrics.totalReturn * 100) : "+0.00%"}</span></div>
        <Chart values={index} upto={day} exposures={exposures} />
        {!finished ? (
          <div className="crisis-controls">
            <label>Exposure for {market.dates[day]}: <strong>{exposure}%</strong><input type="range" min={0} max={100} step={5} value={exposure} onChange={(event) => setExposure(Number(event.target.value))} /></label>
            <div className="run-actions"><button type="button" className="run-button" onClick={() => advance(1)}>Commit day</button><button type="button" className="inline-button" onClick={() => advance(5)}>Commit 5 days</button><button type="button" className="inline-button" onClick={() => advance(market.dates.length)}>Hold to the end</button></div>
            <p className="field-note">A decision for a day uses closes through the previous day only, and cannot be changed after it is committed.</p>
          </div>
        ) : null}
      </section>
      {result ? (
        <section className="crisis-result" aria-live="polite">
          <div className="crisis-grade"><span className={`grade grade-${result.score.grade}`}>{result.score.grade}</span><div><p className="eyebrow">Composite score</p><strong>{result.score.total.toFixed(1)}</strong><p>Return {signed(result.played.metrics.totalReturn * 100)} · {result.played.trades} trades · summed costs {(result.played.cost * 100).toFixed(2)}% of equity</p></div></div>
          <div className="table-scroll"><table className="result-table">
            <thead><tr><th>Component</th><th>Raw</th><th>Normalized</th><th>Weight</th></tr></thead>
            <tbody>{Object.entries(result.score.breakdown).map(([key, item]) => <tr key={key}><td>{key}</td><td>{item.raw.toFixed(3)}</td><td>{(item.normalized * 100).toFixed(1)}</td><td>{item.weight}</td></tr>)}</tbody>
          </table></div>
          <h3 className="block-heading">Same decisions, nearby assumptions</h3>
          <div className="table-scroll"><table className="result-table">
            <thead><tr><th>Run</th><th>Return</th><th>Score</th><th>Grade</th></tr></thead>
            <tbody>{[result.stress.base, ...result.stress.rows].map((row) => <tr key={row.id}><td>{row.label}</td><td>{signed(row.returnPct)}</td><td>{row.score.toFixed(1)}</td><td>{row.grade}</td></tr>)}</tbody>
          </table></div>
          <p className="field-note">Score spread across these runs: <strong>{result.stress.spread.toFixed(1)} points</strong>. A grade that changes under one day of delay was partly luck of timing.</p>
          <h3 className="block-heading">Reference players on the same market</h3>
          <div className="table-scroll"><table className="result-table">
            <thead><tr><th>Player</th><th>Return</th><th>Score</th><th>Grade</th></tr></thead>
            <tbody>{result.refs.map((row) => <tr key={row.id}><td>{row.label}</td><td>{signed(row.returnPct)}</td><td>{row.score.toFixed(1)}</td><td>{row.grade}</td></tr>)}</tbody>
          </table></div>
          <button type="button" className="run-button" onClick={() => reset()}>Play again</button>
        </section>
      ) : null}
    </ProtocolPage>
  );
}
