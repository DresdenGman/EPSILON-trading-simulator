import type { Metadata } from "next";
import Link from "next/link";
import { ProtocolPage } from "../../components/protocol/protocol-shell";
import { OutcomeBadge } from "../../components/protocol/court-view";
import { COURT_CASES } from "../../lib/court-data";

export const metadata: Metadata = {
  title: "Conclusion court",
  description: "Claims tried against their own pre-committed rules, with every exhibit and argument on the record.",
  alternates: { canonical: "/court" },
};

export default function CourtIndex() {
  return (
    <ProtocolPage eyebrow="Conclusion court / append-only" title={<>Claims on trial.<br /><span>Rulings by rule.</span></>}
      intro={<><p>Each case holds a claim, the rule fixed before the evidence, the exhibits with their hashes, the prosecution’s charges and the defence’s answers. The ruling is computed from the exhibits by fixed rules (packages/core/src/court.ts), never written by hand, and your browser recomputes it.</p><p>A claim about markets cannot be supported by synthetic exhibits; they count only for claims about the method. Recorded snapshots that this repository cannot recompute are named as such.</p></>}>
      <section className="court-list">
        {COURT_CASES.map((item) => (
          <Link key={item.id} href={`/court/${item.id}`} className="court-card">
            <p className="eyebrow">{item.id} · filed {item.filedAt} · {item.scope} scope · {item.exhibits.length} exhibits</p>
            <h2>{item.title}</h2>
            <OutcomeBadge outcome={item.ruling.outcome} />
            <p>{item.ruling.reasons.at(-1)}</p>
          </Link>
        ))}
      </section>
      <section className="mode-note protocol-note"><p><strong>Filing a case.</strong> Add a builder entry to cases/build.ts with the dated source of every exhibit, run <code>node cases/build.ts</code>, and open a pull request. Cases are never edited after filing; new exhibits create a new case version.</p></section>
    </ProtocolPage>
  );
}
