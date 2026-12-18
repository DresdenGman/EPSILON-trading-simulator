"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { recordImpactEvent } from "../../components/impact-tracker";

type Count = { events: number; sessions: number };
type Summary = {
  status: "live" | "initializing"; updatedAt: string; metrics: Record<string, Count>;
  details?: Record<string, Record<string, number>>; daily?: Array<{ day: string; events: number }>; published?: Record<string, number>;
};

const empty: Summary = { status: "initializing", updatedAt: "", metrics: {} };
const POLL_MS = 20_000;

const PROTOCOL_LABELS: Record<string, string> = {
  field_run: "Evidence fields run", epsilon_profile: "ε* profiles computed", survival_surface: "Survival surfaces", null_twin: "Null-twin tests",
  evidence_created: "Artifacts created", evidence_published: "Artifacts published", evidence_verified: "Permalinks verified in a browser",
  evidence_forked: "Forks", evidence_signed: "Artifacts signed", prosecution_viewed: "Prosecutions read", court_case_viewed: "Court cases opened",
  classroom_graded: "Classroom gradings", crisis_completed: "Crisis challenges finished", csv_loaded: "Own CSV data loaded",
};

function value(summary: Summary, event: string, field: keyof Count = "sessions") {
  if (summary.status !== "live") return "—";
  return summary.metrics[event]?.[field] ?? 0;
}

function Daily({ daily }: { daily: Array<{ day: string; events: number }> }) {
  if (!daily.length) return <p className="field-note">No protocol events in the window yet.</p>;
  const max = Math.max(...daily.map((item) => item.events), 1);
  return (
    <svg className="impact-daily" viewBox={`0 0 ${daily.length * 14} 80`} aria-labelledby="impact-daily-title"><title id="impact-daily-title">{`Protocol events per day, last ${daily.length} days`}</title>
      {daily.map((item, index) => <rect key={item.day} x={index * 14 + 2} y={80 - (item.events / max) * 76} width={10} height={(item.events / max) * 76} fill="#a88cff"><title>{`${item.day}: ${item.events}`}</title></rect>)}
    </svg>
  );
}

export default function ImpactPage() {
  const [summary, setSummary] = useState<Summary>(empty);

  useEffect(() => {
    let active = true;
    const load = () => fetch("/api/impact/summary", { cache: "no-store" })
      .then(async (response) => await response.json() as Summary)
      .then((payload) => { if (active) setSummary(payload); })
      .catch(() => { if (active) setSummary(empty); });
    void load();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, POLL_MS);
    return () => { active = false; clearInterval(timer); };
  }, []);

  const published = summary.published ?? {};
  const publishedTotal = Object.values(published).reduce((sum, count) => sum + count, 0);
  return (
    <main className="impact-shell">
      <header className="site-header impact-header">
        <Link href="/" className="brand"><span className="epsilon-glyph">ε</span><span>EPSILON</span></Link>
        <nav aria-label="Impact navigation"><Link href="/lab">Open instrument</Link><Link href="/status">Disclosure</Link><a href="https://github.com/DresdenGman/EPSILON-trading-simulator" target="_blank" rel="noreferrer">Source ↗</a></nav>
      </header>

      <section className="impact-intro">
        <div><p className="eyebrow">Public impact record / measured conservatively</p><h1>Reach is visible.<br /><span>Impact must be earned.</span></h1></div>
        <p>EPSILON separates anonymous browser signals from server-verified research use and independently reviewable contribution. A page view is unverified reach. A historical evidence run is counted only after the server completes it. A substantive external challenge becomes impact only when it remains publicly inspectable.</p>
      </section>

      <section className="impact-scorecard" aria-label="Anonymous product activity">
        <article><span>Anonymous lab signals</span><strong>{value(summary, "lab_opened")}</strong><p>Deduplicated, unverified browser sessions that opened the instrument.</p></article>
        <article><span>Verified historical experiments</span><strong>{value(summary, "verified_historical_run", "events")}</strong><p>Unique real-data evidence configurations completed and recorded by the server.</p></article>
        <article><span>Challenge-link signals</span><strong>{value(summary, "challenge_opened")}</strong><p>Unverified sessions that opened the external review channel.</p></article>
        <article><span>Public reproductions</span><strong>Review log</strong><p><a href="https://github.com/DresdenGman/EPSILON-trading-simulator/blob/main/docs/INDEPENDENT_REVIEW_LOG.md">Inspect dated external records ↗</a>. This is not inferred from browser clicks.</p></article>
      </section>

      <section className="impact-protocol" aria-label="Protocol activity">
        <div className="impact-protocol-head"><p className="eyebrow">Protocol events / live · refreshes every {POLL_MS / 1000}s</p><h2>What people did with the protocol.</h2><p>Anonymous, deduplicated browser signals (unverified) unless marked. Sessions are browser sessions, not people.</p></div>
        <div className="impact-protocol-grid">
          {Object.entries(PROTOCOL_LABELS).map(([event, label]) => (
            <article key={event}><span>{label}</span><strong>{value(summary, event, "events")}</strong><small>{value(summary, event)} sessions</small>
              {summary.details?.[event] ? <ul>{Object.entries(summary.details[event]).slice(0, 4).map(([detail, count]) => <li key={detail}>{detail.replace(":", " ")} · {count}</li>)}</ul> : null}
            </article>
          ))}
          <article className="verified"><span>Published artifacts (server-stored, hash-verified)</span><strong>{summary.status === "live" ? publishedTotal : "—"}</strong><small>{Object.entries(published).map(([verdict, count]) => `${verdict} ${count}`).join(" · ") || "none yet"}</small></article>
        </div>
        <Daily daily={summary.daily ?? []} />
      </section>

      <section className="impact-layers">
        <div><p className="eyebrow">Evidence hierarchy</p><h2>Not every number means the same thing.</h2></div>
        <ol>
          <li><span>01 / Reach</span><div><h3>Someone encountered the work.</h3><p>Visits, impressions, and video views are useful distribution diagnostics. They are not counted as adoption or educational impact.</p></div></li>
          <li><span>02 / Use</span><div><h3>The server completed a research action.</h3><p>Only completed historical-data evidence runs are shown as verified product use. Browser openings and link clicks remain explicitly unverified signals.</p></div></li>
          <li><span>03 / External challenge</span><div><h3>Someone tested the method itself.</h3><p>A review counts only when a real person identifies a specific assumption, evidence gap, interpretation risk, or product weakness in a publicly linkable record.</p></div></li>
          <li><span>04 / Change</span><div><h3>The criticism altered the work.</h3><p>Accepted challenges link to the resulting experiment, issue, correction, or product change. Unfavorable findings remain visible.</p></div></li>
        </ol>
      </section>

      <section className="impact-challenge">
        <div><p className="eyebrow">Falsification challenge / open</p><h2>Find the assumption<br />we failed to expose.</h2></div>
        <div><p>Start with a question about a backtest conclusion. Describe the claim, the assumption you distrust, and an optional public example. A code contribution is not required. Completed experiments and feedback-led changes need their own records.</p><div className="impact-action-stack"><a href="https://github.com/DresdenGman/EPSILON-trading-simulator/discussions/8" target="_blank" rel="noreferrer" className="primary-button" onClick={() => void recordImpactEvent("challenge_opened")}>Bring a question <span>↗</span></a><a href="https://github.com/DresdenGman/EPSILON-trading-simulator/issues/new?template=reproduction-report.yml" target="_blank" rel="noreferrer" className="text-link" onClick={() => void recordImpactEvent("reproduce_opened")}>File an independent reproduction →</a></div><p className="impact-integrity">Participation requires no stars or endorsements. No investment claims. No account identifiers in the measurement ledger; coarse source categories only; rolling 90-day measurement window. Unavailable measurements display a dash, not zero.</p></div>
      </section>

      <footer><span>{summary.status === "live" ? "Measurement live" : "Measurement initializing"}{summary.updatedAt ? ` · ${new Date(summary.updatedAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}` : ""}</span><div><Link href="/">Home →</Link><Link href="/lab">Run an evidence field →</Link></div></footer>
    </main>
  );
}
