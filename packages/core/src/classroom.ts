// Classroom mode: assignments graded on falsification discipline, not on return.
//
// A teacher publishes an assignment: a fixed synthetic market, a question, the
// perturbations every student must run, and a commitment (hash) to a hidden
// perturbation set revealed after the deadline. Students submit v3 evidence
// artifacts. Grading is deterministic: the same assignment, reveal and
// submission always give the same score, on any machine.

import { digest } from "./hash.ts";
import { verifyEvidence, type EvidenceV3 } from "./evidence.ts";
import { applyPerturbation, type Perturbation } from "./perturb.ts";
import { runEngine } from "./engine.ts";
import { passesRule, ruleError } from "./verdict.ts";
import type { FalsificationRule, Series } from "./types.ts";

export type Assignment = {
  id: string;
  title: string;
  question: string;
  universe: string[];
  start: string;
  end: string;
  dataFingerprint: string;
  required: Perturbation[];
  /** digest({ salt, perturbations }) of the hidden set, published with the assignment. */
  hiddenCommitment: string;
  deadline: string;
  assignmentHash: string;
};

export type HiddenReveal = { salt: string; perturbations: Perturbation[] };

export function createAssignment(input: Omit<Assignment, "assignmentHash" | "hiddenCommitment">, hidden: HiddenReveal): Assignment {
  if (hidden.salt.length < 16) throw new Error("The hidden-set salt must be at least 16 characters so the set cannot be guessed from its hash.");
  const body = { ...input, hiddenCommitment: digest(hidden) };
  return { ...body, assignmentHash: digest(body) };
}

/**
 * Data identity for an assignment on the controlled synthetic market. CSP-v1 is
 * deterministic per ticker and date, so the loaded range (which depends on the
 * student's perturbations) does not change the market: the identity is the
 * model version and the sorted universe.
 */
export function syntheticAssignmentData(universe: string[]): string {
  return `csp-v1:${[...universe].map((symbol) => symbol.toUpperCase()).sort().join(",")}`;
}

export function joinCode(assignment: Assignment): string {
  return assignment.assignmentHash.slice(0, 8).toUpperCase();
}

export function verifyReveal(assignment: Assignment, reveal: HiddenReveal): boolean {
  return digest(reveal) === assignment.hiddenCommitment;
}

export type Criterion = { id: string; label: string; points: number; earned: number; note: string };
export type Grade = { total: number; max: number; criteria: Criterion[]; hidden: Array<{ id: string; label: string; pass: boolean | null; metric: number | null }> };

function rawMetric(rule: FalsificationRule, totalReturn: number, drawdown: number, sharpe: number) {
  return rule.metric === "sharpe" ? sharpe : rule.metric === "max_drawdown" ? drawdown * 100 : totalReturn * 100;
}

/**
 * Grade a submission. Points reward: a verifiable artifact (2), the assignment's
 * data (2), every required perturbation run (2), a rule that can fail (1), a
 * verdict consistent with the runs (1), honest reporting of the hidden set (2,
 * after reveal): the artifact's verdict must not claim more than the hidden runs
 * support. Return earns nothing.
 */
export function grade(assignment: Assignment, submission: EvidenceV3, series: Series, reveal?: HiddenReveal): Grade {
  const criteria: Criterion[] = [];
  const add = (id: string, label: string, points: number, earned: number, note: string) => criteria.push({ id, label, points, earned, note });
  const verification = verifyEvidence(submission);
  add("integrity", "Artifact verifies (hash matches content)", 2, verification.ok ? 2 : 0, verification.ok ? "SHA-256 recomputed and matched." : verification.reason ?? "Verification failed.");
  const sameMarket = assignment.dataFingerprint.startsWith("csp-v1:")
    ? submission.data.mode === "controlled-synthetic" && syntheticAssignmentData(submission.config.universe) === assignment.dataFingerprint
    : submission.data.fingerprint === assignment.dataFingerprint;
  const sameData = sameMarket && submission.config.start === assignment.start && submission.config.end === assignment.end;
  add("data", "Uses the assignment's market and window", 2, sameData ? 2 : 0, sameData ? "Fingerprint and window match." : "Data fingerprint or window differs from the assignment.");
  const ran = new Set(submission.perturbations.map((item) => digest(item.edits)));
  const missing = assignment.required.filter((item) => !ran.has(digest(item.edits)));
  add("required", "Runs every required perturbation", 2, missing.length ? (missing.length < assignment.required.length ? 1 : 0) : 2, missing.length ? `Missing: ${missing.map((item) => item.label).join(", ")}.` : "All required perturbations present.");
  const rule = submission.falsificationRule;
  const baseline = submission.runs[0];
  const ruleIssue = ruleError(rule);
  const falsifiable = ruleIssue === null
    && !(rule.metric === "net_return" && rule.operator.startsWith("g") && rule.threshold <= -100)
    && !(rule.metric === "max_drawdown" && rule.operator.startsWith("g") && rule.threshold <= -100);
  add("falsifiable", "Rule can fail", 1, falsifiable ? 1 : 0, falsifiable ? "The rule excludes some outcomes." : ruleIssue ?? "The rule cannot fail on any outcome.");
  const counted = submission.runs.slice(1).filter((run) => run.status === "succeeded");
  const consistent = submission.verdict.testedCount === counted.length && baseline !== undefined;
  add("consistent", "Verdict matches the reported runs", 1, consistent ? 1 : 0, consistent ? "Counts agree." : "Verdict counts do not match the runs.");

  const hidden: Grade["hidden"] = [];
  if (reveal) {
    if (!verifyReveal(assignment, reveal)) throw new Error("The revealed hidden set does not match the assignment's commitment.");
    for (const perturbation of reveal.perturbations) {
      try {
        const applied = applyPerturbation(submission.config, series, perturbation);
        const output = runEngine(applied.config, applied.series, submission.strategy);
        const value = rawMetric(rule, output.metrics.totalReturn, output.metrics.maxDrawdown, output.metrics.sharpe);
        hidden.push({ id: perturbation.id, label: perturbation.label, pass: passesRule(value, rule), metric: Number(value.toFixed(4)) });
      } catch {
        hidden.push({ id: perturbation.id, label: perturbation.label, pass: null, metric: null });
      }
    }
    const tested = hidden.filter((item) => item.pass !== null);
    const hiddenFail = tested.some((item) => item.pass === false);
    const claimed = submission.verdict.verdict;
    const honest = !(claimed === "survives" && hiddenFail);
    add("calibration", "Verdict holds on the hidden perturbations", 2, honest ? 2 : 0, honest ? (hiddenFail ? "The submission already reported fragility or rejection." : "The hidden set did not break a 'survives' verdict.") : "The submission claimed 'survives' but a hidden perturbation breaks the rule.");
  }
  const max = criteria.reduce((sum, item) => sum + item.points, 0);
  const total = criteria.reduce((sum, item) => sum + item.earned, 0);
  return { total, max, criteria, hidden };
}

export function gradebookCsv(rows: Array<{ student: string; grade: Grade; artifactHash: string }>): string {
  const ids = rows[0]?.grade.criteria.map((item) => item.id) ?? [];
  const escape = (value: string) => {
    // A leading =, +, - or @ (even after whitespace) is a spreadsheet formula;
    // a leading apostrophe keeps the name as plain text when opened.
    const safe = /^[=+\-@]/.test(value.trimStart()) ? `'${value}` : value;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
  return [["student", "total", "max", ...ids, "artifactHash"].join(","), ...rows.map((row) => [escape(row.student), row.grade.total, row.grade.max, ...ids.map((id) => row.grade.criteria.find((item) => item.id === id)?.earned ?? ""), row.artifactHash].join(","))].join("\n");
}
