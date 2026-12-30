import { TrialLedger, type EvidenceV3, type Trial } from "./core.ts";

export const TRIALS_KEY = "epsilon_trials_v1";
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function isTrial(value: unknown): value is Trial {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const trial = value as Partial<Trial>;
  return typeof trial.id === "string" && typeof trial.configHash === "string"
    && typeof trial.strategyId === "string" && typeof trial.at === "string"
    && Number.isFinite(trial.sharpePerPeriod)
    && typeof trial.observations === "number" && Number.isSafeInteger(trial.observations) && trial.observations >= 0;
}

function parseTrials(raw: string | null): Trial[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isTrial) : null;
  } catch { return null; }
}

export function load(local: StorageLike | null | undefined, session?: StorageLike | null): Trial[] {
  if (!local) return [];
  let raw: string | null;
  try { raw = local.getItem(TRIALS_KEY); } catch { return []; }
  if (raw !== null) return parseTrials(raw) ?? [];
  if (!session) return [];
  let sessionRaw: string | null;
  try { sessionRaw = session.getItem(TRIALS_KEY); } catch { return []; }
  const adopted = parseTrials(sessionRaw);
  if (!adopted) return [];
  // Adopt the old per-tab ledger once so it is not counted twice.
  try { local.setItem(TRIALS_KEY, JSON.stringify(adopted)); session.removeItem(TRIALS_KEY); } catch { /* ignore */ }
  return adopted;
}

export function save(local: StorageLike | null | undefined, trials: Trial[]): void {
  if (!local) return;
  try { local.setItem(TRIALS_KEY, JSON.stringify(trials)); } catch { /* ignore */ }
}

/** The ledger after a run whose artifact was built without it, as the server route does. */
export function recordArtifact(artifact: Pick<EvidenceV3, "config" | "strategy" | "runs" | "generatedAt">, trials: Trial[]): Trial[] {
  const baseline = artifact.runs[0];
  // A failed baseline has no Sharpe; investigate() does not record it either.
  if (baseline?.status !== "succeeded") return trials;
  const ledger = new TrialLedger(trials);
  ledger.record(artifact.config, artifact.strategy.id, baseline.sharpe / Math.sqrt(252), baseline.observations, artifact.generatedAt);
  return ledger.toJSON();
}

/** Save the trials a run added to `before`, keeping any that another tab stored during the run. */
export function saveRun(local: StorageLike | null | undefined, before: Trial[], after: Trial[]): Trial[] {
  const fresh = local ? load(local) : before;
  const next = [...fresh, ...after.slice(before.length).filter((trial) => !fresh.some((item) => item.configHash === trial.configHash))];
  save(local, next);
  return next;
}
