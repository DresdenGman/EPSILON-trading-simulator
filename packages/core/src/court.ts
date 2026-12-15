// Conclusion court: a structured, append-only record of a claim being tried.
//
// A case holds the claim and its pre-committed rule, the exhibits (evidence
// artifacts or recorded snapshots, each with its hash and provenance), the
// prosecution's charges, the defence's answers, and a ruling. The ruling is
// computed from the exhibits by fixed rules, never written by hand, so two
// people with the same exhibits reach the same ruling.

import { digest } from "./hash.ts";
import { describeRule } from "./verdict.ts";
import type { FalsificationRule } from "./types.ts";

export type Exhibit = {
  id: string;
  kind: "evidence-v3" | "evidence-v2" | "recorded-snapshot" | "replication";
  title: string;
  /** Hash of the exhibit's content (artifactHash for evidence artifacts). */
  hash: string;
  dataMode: string;
  dataFingerprint: string | null;
  verdict: "survives" | "fragile" | "rejected" | "inconclusive" | "preserved" | "reversed";
  summary: string;
  /** Relative path or URL of the full exhibit. */
  location: string;
  recordedAt: string;
  /** True when the exhibit was re-computed by this repository's code and matched its stored hash. */
  verified: boolean;
};

export type Argument = { by: "prosecution" | "defence"; text: string; exhibit?: string };

export type Ruling = {
  outcome: "claim-stands" | "claim-falls" | "claim-narrowed" | "undecided";
  reasons: string[];
  /** Exhibits that decided the ruling. */
  decisive: string[];
};

export type CourtCase = {
  id: string;
  title: string;
  /**
   * "market": the claim is about markets; synthetic-data exhibits are method
   * demonstrations and do not count toward the ruling. "method": the claim is
   * about the method on a stated (possibly synthetic) process; every exhibit counts.
   */
  scope: "market" | "method";
  filedAt: string;
  claim: string;
  rule: FalsificationRule | null;
  ruleText: string;
  status: "open" | "ruled";
  exhibits: Exhibit[];
  arguments: Argument[];
  ruling: Ruling;
  caveats: string[];
  caseHash: string;
};

/** Fixed ruling rules. Recorded snapshots count; unverified ones are named in the reasons. */
export function rule(exhibits: Exhibit[], scope: CourtCase["scope"] = "market"): Ruling {
  if (!exhibits.length) return { outcome: "undecided", reasons: ["No exhibits have been filed."], decisive: [] };
  const reasons: string[] = [];
  const synthetic = exhibits.filter((exhibit) => exhibit.dataMode === "controlled-synthetic");
  if (scope === "market" && synthetic.length) reasons.push(`${synthetic.length} exhibit(s) use synthetic data; they demonstrate the method and do not count toward a ruling about markets.`);
  const counted = exhibits.filter((exhibit) => exhibit.verdict !== "inconclusive" && !(scope === "market" && exhibit.dataMode === "controlled-synthetic"));
  const unverified = exhibits.filter((exhibit) => !exhibit.verified);
  if (unverified.length) reasons.push(`${unverified.length} exhibit(s) are recorded snapshots that this repository cannot recompute: ${unverified.map((item) => item.id).join(", ")}.`);
  if (!counted.length) return { outcome: "undecided", reasons: [...reasons, "No exhibit can decide the case (all are inconclusive or synthetic)."], decisive: [] };
  const against = counted.filter((exhibit) => exhibit.verdict === "rejected" || exhibit.verdict === "reversed");
  const fragile = counted.filter((exhibit) => exhibit.verdict === "fragile");
  const support = counted.filter((exhibit) => exhibit.verdict === "survives" || exhibit.verdict === "preserved");
  if (against.length && !support.length) return { outcome: "claim-falls", reasons: [...reasons, `${against.length} exhibit(s) fail the pre-committed rule and none support it.`], decisive: against.map((item) => item.id) };
  if (against.length && support.length) return { outcome: "claim-narrowed", reasons: [...reasons, `The claim holds in ${support.length} exhibit(s) and fails in ${against.length}; it survives only in the narrower conditions of the supporting exhibits.`], decisive: [...against, ...support].map((item) => item.id) };
  if (fragile.length) return { outcome: "claim-narrowed", reasons: [...reasons, `${fragile.length} exhibit(s) show the claim survives some but not all nearby assumptions.`], decisive: fragile.map((item) => item.id) };
  const independent = new Set(support.map((item) => item.dataFingerprint ?? item.id)).size;
  if (independent < 2) return { outcome: "undecided", reasons: [...reasons, "Supporting evidence comes from a single dataset; a ruling for the claim needs at least two independent exhibits (different data)."], decisive: support.map((item) => item.id) };
  return { outcome: "claim-stands", reasons: [...reasons, `${support.length} exhibit(s) on ${independent} independent datasets meet the rule under every tested perturbation. This is local evidence, not proof.`], decisive: support.map((item) => item.id) };
}

export function fileCase(input: Omit<CourtCase, "ruling" | "status" | "caseHash" | "ruleText">): CourtCase {
  const ruling = rule(input.exhibits, input.scope);
  const body = { ...input, ruleText: input.rule ? describeRule(input.rule) : "No machine-readable rule was recorded.", status: (ruling.outcome === "undecided" ? "open" : "ruled") as CourtCase["status"], ruling };
  return { ...body, caseHash: digest(body) };
}

export function verifyCase(courtCase: CourtCase): boolean {
  const { caseHash, ...body } = courtCase;
  return caseHash === digest(body) && JSON.stringify(rule(courtCase.exhibits, courtCase.scope)) === JSON.stringify(courtCase.ruling);
}

export const OUTCOME_LABELS: Record<Ruling["outcome"], string> = {
  "claim-stands": "Claim stands (locally)",
  "claim-falls": "Claim falls",
  "claim-narrowed": "Claim narrowed",
  undecided: "Undecided",
};
