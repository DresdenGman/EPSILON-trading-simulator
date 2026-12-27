"use client";

import { DEFAULT_SURFACE, investigate, TrialLedger, type EvidenceV3, type InvestigationInput, type SurfaceAxis, type Trial } from "./core.ts";

export const SURFACE_AXES: Record<SurfaceAxis["axis"], SurfaceAxis> = {
  fee: DEFAULT_SURFACE.x,
  slippage: { axis: "slippage", values: [1, 2, 4, 8, 16, 32] },
  lag: DEFAULT_SURFACE.y,
  window: { axis: "window", values: [-60, -30, 0, 30, 60, 90] },
};

type Result = { artifact: EvidenceV3; trials: Trial[] };
let worker: Worker | null = null;
let workerBroken = false;
let sequence = 0;
const pending = new Map<number, { resolve: (value: Result) => void; reject: (error: Error) => void }>();

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === "undefined") return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL("./lab-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<{ id: number; artifact?: EvidenceV3; trials?: Trial[]; error?: string }>) => {
      const entry = pending.get(event.data.id);
      if (!entry) return;
      pending.delete(event.data.id);
      if (event.data.artifact) entry.resolve({ artifact: event.data.artifact, trials: event.data.trials ?? [] });
      else entry.reject(new Error(event.data.error ?? "Computation failed."));
    };
    worker.onerror = () => {
      workerBroken = true;
      worker = null;
      for (const [, entry] of pending) entry.reject(new Error("worker-unavailable"));
      pending.clear();
    };
    return worker;
  } catch {
    workerBroken = true;
    return null;
  }
}

/**
 * Run an investigation in a Web Worker, falling back to the main thread when
 * workers are unavailable. `trials` is the session's trial ledger (for the
 * deflated Sharpe); the updated ledger is returned.
 */
export async function runInvestigation(input: Omit<InvestigationInput, "ledger">, trials: Trial[] = []): Promise<Result> {
  const active = getWorker();
  if (active) {
    try {
      return await new Promise<Result>((resolve, reject) => {
        const id = ++sequence;
        pending.set(id, { resolve, reject });
        active.postMessage({ id, input, trials });
      });
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "worker-unavailable") throw error;
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  const ledger = new TrialLedger(trials);
  const artifact = investigate({ ...input, ledger });
  return { artifact, trials: ledger.toJSON() };
}
