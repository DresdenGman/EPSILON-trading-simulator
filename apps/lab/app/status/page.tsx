import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "System status",
  alternates: { canonical: "/status" },
};

const checks = [
  ["Evidence engine", "Operational", "packages/core: baseline, eight perturbation families, ε* search on five axes, survival surface; identical in the browser, the CLI and the server"],
  ["Cross-engine conformance", "Operational", "An independent Python engine reproduces every spec vector within 1e-9; CI checks both"],
  ["Rejection rule", "Operational", "Machine-evaluable metric, operator, threshold and scope; inconclusive when a required run cannot be computed"],
  ["Statistics", "Operational", "Buy-and-hold row, null twin, deflated Sharpe over the session's trial ledger"],
  ["Evidence artifact", "Operational", "epsilon.evidence.v3: SHA-256 identity, lineage, optional Ed25519 signatures, permalinks verified in the reader's browser; v2 artifacts still verify"],
  ["Execution timing", "Documented", "Signals use information through the prior close; lag adds whole bars"],
  ["HVP-1 vault", "Sealed", "Preregistered windows in 2027 are refused by the provider route until the vault opens; not executed"],
  ["Real-capital execution", "Not connected", "Research instrument only; no orders, brokerage, or custody"],
];

export default function StatusPage() {
  const historicalConfigured = Boolean(process.env.MASSIVE_API_KEY);
  const historicalEnabled = process.env.HISTORICAL_DATA_ENABLED === "true";

  return (
    <main className="status-shell" id="main-content">
      <a className="skip-link" href="#system-status">Skip to system status</a>
      <header className="lab-header">
        <Link href="/" className="brand"><span className="epsilon-glyph">ε</span><span>EPSILON</span></Link>
        <span className="status-header-label">System disclosure</span>
        <Link href="/lab" className="quiet-link">Open instrument →</Link>
      </header>
      <section className="status-intro">
        <div><p className="eyebrow">System status / disclosure</p><h1>What is live.<br /><span>What is not.</span></h1></div>
        <p>EPSILON separates working behavior from future ambition. This page is the public contract for method, data, and limitations.</p>
      </section>
      <section className="status-grid" id="system-status">
        {checks.map(([name, state, detail]) => (
          <article key={name}><div><i className={state === "Operational" || state === "Documented" || state === "Sealed" ? "status-dot live" : "status-dot"} /><span>{state}</span></div><h2>{name}</h2><p>{detail}</p></article>
        ))}
        <article>
          <div><i className={`status-dot ${historicalConfigured && historicalEnabled ? "live" : ""}`} /><span>{historicalConfigured && historicalEnabled ? "Evaluation access" : "Not enabled"}</span></div>
          <h2>Historical adapter</h2>
          <p>{historicalConfigured && historicalEnabled ? "Adjusted daily bars are queried server-side under the owner’s provider account and remain subject to provider terms." : "The adapter is present but no public historical computation is active."}</p>
        </article>
      </section>

      <section className="disclosure-section">
        <div><p className="eyebrow">Method / no hidden leap</p><h2>What the verdict means.</h2></div>
        <div className="disclosure-grid">
          <article><span>01</span><h3>Pre-register</h3><p>A claim is paired with a metric, comparison operator, threshold, and perturbation scope before computation.</p></article>
          <article><span>02</span><h3>Lag signals</h3><p>Historical strategies use only information available through the prior close. This prevents same-period look-ahead.</p></article>
          <article><span>03</span><h3>Measure the distance</h3><p>Named perturbations isolate sensitivity; ε* reports the smallest change on each axis that breaks the rule, found by a bounded scan and bisection and flagged when an axis is non-monotonic. Survival is evidence about the tested neighbourhood, not proof.</p></article>
          <article><span>04</span><h3>Keep the trail</h3><p>The artifact holds the configuration, strategy specification, every run, the ε* profile, statistics, data fingerprint, software identity and limitations under a SHA-256 hash. The hash detects changes; an optional Ed25519 signature identifies the signer. Neither certifies the data or the method.</p></article>
        </div>
      </section>

      <section className="limits-section">
        <div><p className="eyebrow">Limitations / read before use</p><h2>Honest boundaries.</h2></div>
        <ul>
          <li><strong>Not investment advice.</strong><span>Results are research outputs and do not recommend trades or predict future performance.</span></li>
          <li><strong>Historical universes are user-selected.</strong><span>EPSILON does not yet provide a point-in-time constituent database, so survivorship bias remains possible.</span></li>
          <li><strong>Adjusted bars simplify reality.</strong><span>Daily close-to-close simulation omits intraday liquidity, market impact, taxes, borrow constraints, and partial fills.</span></li>
          <li><strong>Synthetic and user data are what they are.</strong><span>CSP-v1 synthetic bars say nothing about real tickers. EPSILON cannot verify the origin or adjustment of a CSV or data pack; it records the fingerprint so others can check they used the same file.</span></li>
          <li><strong>Only what you publish is stored.</strong><span>Runs happen in your browser; provider runs happen on the server, which keeps only the artifact hash in the impact ledger. An artifact is stored only when you publish it, addressed by its hash, and cannot be edited afterwards.</span></li>
        </ul>
      </section>
      <footer><span>Honest state over inflated claims.</span><div><a href="https://github.com/DresdenGman/EPSILON-trading-simulator" target="_blank" rel="noreferrer">Source & research trail ↗</a><Link href="/api/health">Machine-readable health →</Link></div></footer>
    </main>
  );
}
