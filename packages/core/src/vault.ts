import { digest } from "./hash.ts";
import { isIsoDate, toTime } from "./dates.ts";
import type { RunConfig, Series } from "./types.ts";

// The vault turns "out of sample" from a promise into a mechanism. A
// preregistration fixes the claim, rule, strategy, data policy and windows and
// is hashed. The vault seals every bar on or after `sealedFrom`: data loaders
// truncate sealed bars and the runner refuses any configuration that reaches
// into the sealed period. The vault opens only when (1) the real-world clock
// has passed `sealedUntil`, (2) the preregistration was anchored before
// `sealedFrom`, and (3) the preregistration presented at opening hashes to the
// committed value. Nothing here can make a past window unseen; that is why
// sealed windows must lie in the future when the preregistration is anchored.

export type Preregistration = {
  id: string;
  version: string;
  title: string;
  createdAt: string;
  claim: string;
  decisionRule: string;
  protocol: Record<string, unknown>;
  windows: { primary: [string, string]; replication: [string, string]; selectionRule: string };
  dataPolicy: { provider: string; adjusted: boolean | null; snapshotRule: string; missingData: string };
  strongestCounterargument: string;
  freezeRule: string[];
};

export type VaultState = {
  preregistrationId: string;
  preregistrationHash: string;
  sealedFrom: string;
  sealedUntil: string;
  /** When and where the preregistration hash was anchored (e.g. a public git commit). */
  anchor: { at: string; method: string; reference: string } | null;
  opened: { at: string } | null;
};

export class VaultSealedError extends Error {}

export function preregistrationHash(prereg: Preregistration): string {
  return digest(prereg);
}

export function sealVault(prereg: Preregistration): VaultState {
  const [primaryStart, primaryEnd] = prereg.windows.primary;
  const [replicationStart, replicationEnd] = prereg.windows.replication;
  for (const date of [primaryStart, primaryEnd, replicationStart, replicationEnd]) if (!isIsoDate(date)) throw new Error(`Invalid window date ${date}.`);
  const sealedFrom = [primaryStart, replicationStart].sort()[0];
  const sealedUntil = [primaryEnd, replicationEnd].sort()[1];
  if (toTime(sealedFrom) <= Date.parse(prereg.createdAt)) throw new Error("Sealed windows must begin after the preregistration is created; a past window cannot be made unseen.");
  return { preregistrationId: prereg.id, preregistrationHash: preregistrationHash(prereg), sealedFrom, sealedUntil, anchor: null, opened: null };
}

export function anchorVault(vault: VaultState, anchor: { at: string; method: string; reference: string }): VaultState {
  if (!(Date.parse(anchor.at) < toTime(vault.sealedFrom))) throw new Error("The anchor must predate the sealed period.");
  return { ...vault, anchor };
}

export function vaultStatus(vault: VaultState, now = new Date()): { state: "sealed" | "awaiting-time" | "openable" | "opened"; reason: string } {
  if (vault.opened) return { state: "opened", reason: `Opened at ${vault.opened.at}.` };
  if (!vault.anchor) return { state: "sealed", reason: "The preregistration hash has not been anchored yet." };
  if (now.getTime() <= toTime(vault.sealedUntil) + 86_400_000) return { state: "awaiting-time", reason: `Sealed until ${vault.sealedUntil} has passed in real time.` };
  return { state: "openable", reason: "The sealed period has elapsed and the anchor predates it." };
}

export function openVault(vault: VaultState, prereg: Preregistration, now = new Date()): VaultState {
  const status = vaultStatus(vault, now);
  if (status.state === "opened") return vault;
  if (status.state !== "openable") throw new VaultSealedError(status.reason);
  if (preregistrationHash(prereg) !== vault.preregistrationHash) throw new VaultSealedError("The presented preregistration does not match the committed hash; any change makes it a new protocol version.");
  return { ...vault, opened: { at: now.toISOString() } };
}

/** Throw if a run would read sealed data. */
export function assertAccessible(config: RunConfig, vault: VaultState): void {
  if (vault.opened) return;
  if (toTime(config.end) >= toTime(vault.sealedFrom)) {
    throw new VaultSealedError(`Data from ${vault.sealedFrom} is sealed by preregistration ${vault.preregistrationId} until ${vault.sealedUntil} has elapsed and the vault is opened.`);
  }
}

/** Remove sealed bars from a data set (defence in depth for loaders). */
export function redactSealed(series: Series, vault: VaultState): Series {
  if (vault.opened) return series;
  const cutoff = toTime(vault.sealedFrom);
  return Object.fromEntries(Object.entries(series).map(([symbol, bars]) => [symbol, bars.filter((bar) => toTime(bar.date) < cutoff)]));
}
