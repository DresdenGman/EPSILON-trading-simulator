"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { OUTCOME_LABELS, verifyCase, verifyEvidence, type CourtCase, type Exhibit } from "../../lib/core";
import { COURT_ARTIFACTS } from "../../lib/court-data";
import { recordImpactEvent } from "../impact-tracker";
import { EvidenceView } from "./evidence-view";

const REPOSITORY = "https://github.com/DresdenGman/EPSILON-protocol";

function exhibitHref(exhibit: Exhibit) {
  return /^https?:\/\//.test(exhibit.location) ? exhibit.location : `${REPOSITORY}/blob/main/${exhibit.location}`;
}

export function OutcomeBadge({ outcome }: { outcome: CourtCase["ruling"]["outcome"] }) {
  return <span className={`court-outcome outcome-${outcome}`}>{OUTCOME_LABELS[outcome]}</span>;
}

/** One court case. The case hash, the ruling and every v3 exhibit are recomputed here, in the reader's browser. */
export function CourtCaseView({ courtCase }: { courtCase: CourtCase }) {
  const [caseOk, setCaseOk] = useState<boolean | null>(null);
  const [exhibitChecks, setExhibitChecks] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    setCaseOk(verifyCase(courtCase));
    void recordImpactEvent("court_case_viewed", { detail: { mode: courtCase.id } });
    void Promise.all(courtCase.exhibits.filter((exhibit) => exhibit.kind === "evidence-v3").map(async (exhibit) => {
      const artifact = COURT_ARTIFACTS[exhibit.hash];
      const result = artifact ? await verifyEvidence(artifact) : null;
      return [exhibit.id, Boolean(result?.ok && artifact.artifactHash === exhibit.hash)] as const;
    })).then((entries) => setExhibitChecks(Object.fromEntries(entries)));
  }, [courtCase]);

  const opened = open ? COURT_ARTIFACTS[open] : undefined;
  return (
    <article className="court-case">
      <header className="court-case-head">
        <p className="eyebrow">{courtCase.id} · filed {courtCase.filedAt} · {courtCase.scope === "market" ? "claim about markets" : "claim about the method"}</p>
        <h2>{courtCase.title}</h2>
        <blockquote>{courtCase.claim}</blockquote>
        <p className="court-rule"><span>Pre-committed rule</span>{courtCase.ruleText}</p>
      </header>

      <section className="court-ruling" aria-label="Ruling">
        <div><p className="eyebrow">Ruling (computed from the exhibits by fixed rules)</p><OutcomeBadge outcome={courtCase.ruling.outcome} /></div>
        <ul>{courtCase.ruling.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        <p className={caseOk === false ? "check-fail" : "check-ok"}>{caseOk === null ? "Checking the case hash…" : caseOk ? `Case hash ${courtCase.caseHash.slice(0, 16)}… and ruling recomputed in this browser: they match.` : "The case hash or ruling does NOT match its contents."}</p>
      </section>

      <section aria-label="Exhibits">
        <h3 className="block-heading">Exhibits</h3>
        <div className="table-scroll"><table className="result-table court-exhibits">
          <thead><tr><th>Id</th><th>Exhibit</th><th>Data</th><th>Verdict</th><th>Integrity</th></tr></thead>
          <tbody>{courtCase.exhibits.map((exhibit) => (
            <tr key={exhibit.id}>
              <td>{exhibit.id}</td>
              <td><strong>{exhibit.title}</strong><p>{exhibit.summary}</p><small>Recorded {exhibit.recordedAt} · hash {exhibit.hash.slice(0, 12)}…</small></td>
              <td>{exhibit.dataMode}{exhibit.dataFingerprint ? <small> · {exhibit.dataFingerprint.slice(0, 10)}…</small> : null}</td>
              <td><span className={`verdict-text verdict-${exhibit.verdict}`}>{exhibit.verdict}</span></td>
              <td>{exhibit.kind === "evidence-v3"
                ? <>{exhibit.id in exhibitChecks ? <span className={exhibitChecks[exhibit.id] ? "check-ok" : "check-fail"}>{exhibitChecks[exhibit.id] ? "Artifact verified here" : "Artifact FAILS verification"}</span> : "Verifying…"}<br /><button type="button" className="inline-button" onClick={() => setOpen(open === exhibit.hash ? null : exhibit.hash)}>{open === exhibit.hash ? "Close" : "Open artifact"}</button></>
                : <><span className="unverified">{exhibit.verified ? "Recomputed from the record" : "Recorded snapshot · not recomputable here"}</span><br /><a className="text-link" href={exhibitHref(exhibit)}>Source record ↗</a></>}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      </section>

      {opened ? <section className="court-artifact" aria-label="Exhibit artifact"><EvidenceView artifact={opened} /></section> : null}

      <section className="court-arguments" aria-label="Arguments">
        <h3 className="block-heading">Arguments</h3>
        <ol>{courtCase.arguments.map((argument, index) => <li key={index} className={`argument argument-${argument.by}`}><span>{argument.by}{argument.exhibit ? ` · ${argument.exhibit}` : ""}</span><p>{argument.text}</p></li>)}</ol>
      </section>

      {courtCase.caveats.length ? <section className="limitations"><h3 className="block-heading">Caveats</h3><ul>{courtCase.caveats.map((caveat) => <li key={caveat}>{caveat}</li>)}</ul></section> : null}
      <p className="court-foot"><Link href="/court" className="text-link">← All cases</Link> <a className="text-link" href={`${REPOSITORY}/blob/main/cases/court/${courtCase.id}.json`}>Case file ↗</a></p>
    </article>
  );
}
