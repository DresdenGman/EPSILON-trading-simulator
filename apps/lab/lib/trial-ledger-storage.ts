import type { Trial } from "./core.ts";

export const TRIALS_KEY = "epsilon_trials_v1";
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function parseTrials(raw: string | null): Trial[] | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Trial[]) : null;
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
  if (!adopted || sessionRaw === null) return [];
  // Adopt the old per-tab ledger once so it is not counted twice.
  try { local.setItem(TRIALS_KEY, sessionRaw); session.removeItem(TRIALS_KEY); } catch { /* ignore */ }
  return adopted;
}

export function save(local: StorageLike | null | undefined, trials: Trial[]): void {
  if (!local) return;
  try { local.setItem(TRIALS_KEY, JSON.stringify(trials)); } catch { /* ignore */ }
}
