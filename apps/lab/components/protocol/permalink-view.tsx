"use client";

import Link from "next/link";
import { ProtocolHeader } from "./protocol-shell";
import { useEffect, useState } from "react";
import type { EvidenceV3 } from "../../lib/core";
import { openPortableEvidence, openStoredEvidence, type EvidenceChild } from "../../lib/evidence-permalink";
import { recordImpactEvent } from "../impact-tracker";
import { EvidenceView } from "./evidence-view";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="lab-shell permalink-shell">
      <ProtocolHeader />
      <section className="result-panel permalink-panel">{children}</section>
    </main>
  );
}

/** /e/<hash>: fetch the stored artifact and verify it here, in the reader's browser. */
export function StoredPermalink({ hash }: { hash: string }) {
  const [state, setState] = useState<{ artifact?: EvidenceV3; children?: EvidenceChild[]; error?: string }>({});
  useEffect(() => {
    openStoredEvidence(hash).then(({ artifact, children }) => {
      setState({ artifact, children });
      void recordImpactEvent("evidence_verified", { artifactHash: hash, detail: { verdict: artifact.verdict.verdict } });
    }).catch((error: unknown) => setState({ error: error instanceof Error ? error.message : "Could not load." }));
  }, [hash]);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return (
    <Shell>
      {state.error ? <div className="empty-evidence"><p className="eyebrow">/e/{hash.slice(0, 12)}</p><h2>{state.error}</h2><p><Link href="/lab" className="text-link">Open the lab →</Link></p></div> : null}
      {!state.artifact && !state.error ? <div className="empty-evidence"><p className="eyebrow">Loading and verifying…</p></div> : null}
      {state.artifact ? (
        <>
          <EvidenceView artifact={state.artifact} permalink={`${origin}/e/${hash}`} actions={
            <div className="artifact-actions"><p>Badge: <code>{`[![ε-evidence](${origin}/e/${hash}/badge.svg)](${origin}/e/${hash})`}</code></p><div><a href={`/e/${hash}/badge.svg`}>Badge SVG</a><a href={`/e/${hash}/card.svg`}>Card SVG</a><a href={`/api/evidence/${hash}`}>Raw JSON</a></div></div>
          } />
          <section className="lineage-children">
            <p className="eyebrow">Forks of this evidence</p>
            {state.children?.length ? <ul>{state.children.map((child) => <li key={child.artifact_hash}><Link href={`/e/${child.artifact_hash}`}><code>{child.artifact_hash.slice(0, 16)}</code></Link> · {child.verdict} · {child.claim}</li>)}</ul> : <p>No published forks yet. Fork it in the lab: download the JSON, change one assumption, publish.</p>}
          </section>
        </>
      ) : null}
    </Shell>
  );
}

/** /e/view#e3.…: the artifact travels in the URL fragment, which browsers never send to the server. */
export function PortablePermalink() {
  const [state, setState] = useState<{ artifact?: EvidenceV3; error?: string }>({});
  useEffect(() => {
    let requestId = 0;

    const loadFromHash = () => {
      const currentId = ++requestId;
      const fragment = window.location.hash.slice(1);
      if (!fragment) {
        setState({ error: "This link carries no artifact." });
        return;
      }
      setState({});
      openPortableEvidence(fragment).then((artifact) => {
        if (currentId !== requestId) return;
        setState({ artifact });
        void recordImpactEvent("evidence_verified", { detail: { verdict: artifact.verdict.verdict } });
      }).catch((error: unknown) => {
        if (currentId !== requestId) return;
        setState({ error: error instanceof Error ? error.message : "The link could not be decoded." });
      });
    };

    loadFromHash();
    window.addEventListener("hashchange", loadFromHash);
    return () => {
      requestId++;
      window.removeEventListener("hashchange", loadFromHash);
    };
  }, []);
  return (
    <Shell>
      {state.error ? <div className="empty-evidence"><p className="eyebrow">Portable evidence</p><h2>{state.error}</h2></div> : null}
      {!state.artifact && !state.error ? <div className="empty-evidence"><p className="eyebrow">Decoding and verifying…</p></div> : null}
      {state.artifact ? <EvidenceView artifact={state.artifact} actions={<div className="artifact-actions"><p>Portable link: the artifact is inside the address itself; this page stored nothing.</p></div>} /> : null}
    </Shell>
  );
}
