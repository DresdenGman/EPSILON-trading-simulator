"use client";

import { useMemo } from "react";
import { preregistrationHash, vaultStatus, type Preregistration, type VaultState } from "../../lib/core";
import { ProtocolPage } from "../../components/protocol/protocol-shell";
import preregistration from "../../../../hvp/preregistration.json";
import vaultFile from "../../../../hvp/vault.json";

const REPOSITORY = "https://github.com/DresdenGman/EPSILON-protocol";
const prereg = preregistration as unknown as Preregistration;
const vault = vaultFile as unknown as VaultState;

export default function VaultPage() {
  // Recomputed in the reader's browser (and at render); the status depends on the real-world clock.
  const check: { hashOk: boolean; status: ReturnType<typeof vaultStatus> } | null = useMemo(() => ({ hashOk: preregistrationHash(prereg) === vault.preregistrationHash, status: vaultStatus(vault) }), []);
  const protocol = prereg.protocol as Record<string, unknown>;
  return (
    <ProtocolPage eyebrow="Vault / preregistered out-of-sample" title={<>Sealed before<br /><span>the data exists.</span></>}
      intro={<><p>A preregistration fixes the claim, rule, strategy, data policy and windows, and is hashed. Every bar inside the sealed windows is refused by the provider route and redacted from loaded data until the real-world clock passes the end of the windows and the vault is opened with a preregistration that still hashes to the committed value.</p><p>Nothing can make a past window unseen; that is why both windows lie in the future.</p></>}>
      <section className="vault-status">
        <div><p className="eyebrow">{prereg.id} · version {prereg.version}</p><h2>{prereg.title}</h2></div>
        <dl className="vault-facts">
          <div><dt>Status</dt><dd className={`vault-state vault-${check?.status.state ?? "sealed"}`}>{check ? check.status.state : "checking…"}</dd></div>
          <div><dt>Why</dt><dd>{check?.status.reason ?? "—"}</dd></div>
          <div><dt>Committed hash</dt><dd><code>{vault.preregistrationHash}</code></dd></div>
          <div><dt>Recomputed here</dt><dd className={check?.hashOk === false ? "check-fail" : "check-ok"}>{check ? (check.hashOk ? "The preregistration below hashes to the committed value." : "MISMATCH: the preregistration was changed after sealing.") : "…"}</dd></div>
          <div><dt>Sealed</dt><dd>{vault.sealedFrom} → {vault.sealedUntil}</dd></div>
          <div><dt>Anchor</dt><dd>{vault.anchor ? <>{vault.anchor.method} · <a className="text-link" href={`${REPOSITORY}/commit/${vault.anchor.reference}`}>{vault.anchor.reference.slice(0, 12)} ↗</a> · {vault.anchor.at}</> : "The git commit that first contains hvp/vault.json. It becomes an anchor once that commit is public."}</dd></div>
          <div><dt>Result</dt><dd><strong>None.</strong> The protocol has not been executed and no result exists. Execution waits for real time.</dd></div>
        </dl>
      </section>
      <section className="vault-prereg">
        <h3 className="block-heading">Claim</h3><p>{prereg.claim}</p>
        <h3 className="block-heading">Decision rule</h3><p>{prereg.decisionRule}</p>
        <h3 className="block-heading">Windows</h3><p>Primary {prereg.windows.primary.join(" → ")} · replication {prereg.windows.replication.join(" → ")}. {prereg.windows.selectionRule}</p>
        <h3 className="block-heading">Protocol</h3>
        <div className="table-scroll"><table className="result-table"><tbody>{Object.entries(protocol).map(([key, value]) => <tr key={key}><th>{key}</th><td>{typeof value === "string" ? value : JSON.stringify(value)}</td></tr>)}</tbody></table></div>
        <h3 className="block-heading">Data policy</h3><p>{prereg.dataPolicy.provider}. {prereg.dataPolicy.snapshotRule} {prereg.dataPolicy.missingData}</p>
        <h3 className="block-heading">Strongest counterargument</h3><p>{prereg.strongestCounterargument}</p>
        <h3 className="block-heading">Freeze rule</h3><ul>{prereg.freezeRule.map((item) => <li key={item}>{item}</li>)}</ul>
        <p><a className="text-link" href={`${REPOSITORY}/blob/main/hvp/preregistration.json`}>hvp/preregistration.json ↗</a> <a className="text-link" href={`${REPOSITORY}/blob/main/hvp/vault.json`}>hvp/vault.json ↗</a></p>
      </section>
    </ProtocolPage>
  );
}
