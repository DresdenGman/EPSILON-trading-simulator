"use client";

import Link from "next/link";
import { useState } from "react";
import { QUICKSTART_INPUT, type EvidenceV3 } from "../../lib/core";
import { runInvestigation } from "../../lib/run-client";
import { recordImpactEvent } from "../impact-tracker";
import { EpsilonProfileView, VerdictPill, signed } from "./evidence-view";

/** Home-page entry: one click runs the synthetic quickstart and shows the ε* breaking-distance profile. */
export function QuickstartPanel() {
  const [artifact, setArtifact] = useState<EvidenceV3 | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async () => {
    setBusy(true); setError("");
    try {
      const { artifact: result } = await runInvestigation({ ...QUICKSTART_INPUT, generatedAt: "2026-01-01T00:00:00.000Z" });
      setArtifact(result);
      void recordImpactEvent("epsilon_profile", { detail: { mode: "quickstart", verdict: result.verdict.verdict } });
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The run failed."); }
    finally { setBusy(false); }
  };
  const baseline = artifact?.runs[0];
  return (
    <section className="quickstart" aria-labelledby="quickstart-title">
      <div className="quickstart-copy">
        <p className="eyebrow">30 seconds / no data, no account</p>
        <h2 id="quickstart-title">How far can the assumptions move before the claim breaks?</h2>
        <p>“{QUICKSTART_INPUT.claim}” Run it on the deterministic synthetic market: EPSILON stresses costs, slippage, delay, window and universe, then searches each axis for ε*, the smallest change that breaks the pre-committed rule.</p>
        <div className="overview-actions"><button type="button" className="primary-button" disabled={busy} onClick={() => void run()}>{busy ? "Computing…" : "Run the ε* profile"} <span>→</span></button><Link href="/lab" className="text-link">Test your own claim →</Link></div>
        <p className="microcopy">Same result on every machine · or from a terminal: node packages/core/bin/epsilon.ts quickstart</p>
      </div>
      <div className="quickstart-result" aria-live="polite">
        {error ? <p className="field-error">{error}</p> : null}
        {artifact && baseline ? (
          <>
            <VerdictPill verdict={artifact.verdict.verdict} survived={artifact.verdict.survivalCount} tested={artifact.verdict.testedCount} />
            <p className="quickstart-line">Baseline {signed(baseline.returnPct)}{artifact.benchmark ? ` · buy-and-hold ${signed(artifact.benchmark.returnPct)}` : ""}{artifact.statistics?.nullTwin ? ` · null-twin p = ${artifact.statistics.nullTwin.pValue.toFixed(3)}` : ""}</p>
            {artifact.epsilon ? <EpsilonProfileView profile={artifact.epsilon} /> : null}
            <p className="field-note">Synthetic data demonstrates the method; it says nothing about SPY or QQQ. Artifact {artifact.artifactHash.slice(0, 12)}…</p>
          </>
        ) : !error ? <div className="quickstart-placeholder"><span>ε*</span><p>Run the ε* profile to see here how far each assumption can move.</p><p>fee · slippage · delay · window · universe</p></div> : null}
      </div>
    </section>
  );
}
