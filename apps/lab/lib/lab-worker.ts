/// <reference lib="webworker" />
// Runs investigations off the main thread so the page stays responsive while
// ε* search, the survival surface and the null twin compute.
import { investigate, TrialLedger, type InvestigationInput, type Trial } from "./core.ts";

type Request = { id: number; input: Omit<InvestigationInput, "ledger">; trials: Trial[] };

self.onmessage = (event: MessageEvent<Request>) => {
  const { id, input, trials } = event.data;
  try {
    const ledger = new TrialLedger(trials);
    const artifact = investigate({ ...input, ledger });
    (self as unknown as Worker).postMessage({ id, artifact, trials: ledger.toJSON() });
  } catch (error) {
    (self as unknown as Worker).postMessage({ id, error: error instanceof Error ? error.message : "Computation failed." });
  }
};
