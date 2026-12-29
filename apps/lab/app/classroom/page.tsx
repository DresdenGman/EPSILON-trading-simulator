"use client";

import { useMemo, useState } from "react";
import {
  createAssignment, defaultDataRange, extendedSet, grade, gradebookCsv, joinCode, standardSetV1, STDLIB, syntheticAssignmentData, syntheticData, verifyReveal,
  type Assignment, type EvidenceV3, type FalsificationRule, type Grade, type HiddenReveal, type Metric, type Operator,
} from "../../lib/core";
import { ProtocolPage } from "../../components/protocol/protocol-shell";
import { EvidenceView } from "../../components/protocol/evidence-view";
import { NumberField } from "../../components/protocol/number-field";
import { recordImpactEvent } from "../../components/impact-tracker";
import { parseNumberField, THRESHOLD_RANGE } from "../../lib/number-field";
import { runInvestigation } from "../../lib/run-client";

function download(name: string, text: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function readJson<T>(file: File | undefined): Promise<T | null> {
  if (!file) return null;
  const parsed: unknown = JSON.parse(await file.text());
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected a JSON object.");
  return parsed as T;
}

function randomSalt() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function Teacher() {
  const [title, setTitle] = useState("Does a 20-day moving-average filter survive realistic frictions?");
  const [question, setQuestion] = useState("State a claim about the strategy, fix a rule that could reject it, run every required perturbation and report the verdict honestly.");
  const [universe, setUniverse] = useState("SPY, QQQ");
  const [start, setStart] = useState("2025-01-02");
  const [end, setEnd] = useState("2025-09-30");
  const [deadline, setDeadline] = useState("2026-12-31");
  const symbols = useMemo(() => universe.split(/[\s,]+/).map((item) => item.trim().toUpperCase()).filter(Boolean), [universe]);
  const candidates = useMemo(() => extendedSet(symbols, start), [symbols, start]);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [created, setCreated] = useState<{ assignment: Assignment; reveal: HiddenReveal } | null>(null);
  const [error, setError] = useState("");

  const create = () => {
    try {
      const hidden = candidates.filter((item) => hiddenIds.includes(item.id));
      if (!hidden.length) throw new Error("Choose at least one hidden perturbation.");
      const reveal = { salt: randomSalt(), perturbations: hidden };
      const assignment = createAssignment({ id: `assignment-${Date.now().toString(36)}`, title, question, universe: symbols, start, end, dataFingerprint: syntheticAssignmentData(symbols), required: standardSetV1(), deadline }, reveal);
      setCreated({ assignment, reveal }); setError("");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not create the assignment."); }
  };

  return (
    <section className="classroom-panel">
      <p className="eyebrow">01 / Teacher · create</p>
      <h2>Publish the questions. Commit to the hidden ones.</h2>
      <p>Students see the required perturbations. The hidden set is fixed now and published only as a hash; after the deadline you reveal it and every submission is re-run against it. Nobody, including you, can change the hidden set after publishing.</p>
      <div className="config-grid">
        <label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>Question<textarea value={question} onChange={(event) => setQuestion(event.target.value)} rows={3} /></label>
        <label>Universe (synthetic CSP-v1)<input value={universe} onChange={(event) => setUniverse(event.target.value)} /></label>
        <label>Window start<input type="date" value={start} onChange={(event) => setStart(event.target.value)} /></label>
        <label>Window end<input type="date" value={end} onChange={(event) => setEnd(event.target.value)} /></label>
        <label>Deadline<input type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} /></label>
      </div>
      <fieldset className="perturb-group"><legend>Hidden perturbations</legend>
        {candidates.map((item) => <label key={item.id} className="check"><input type="checkbox" checked={hiddenIds.includes(item.id)} onChange={(event) => setHiddenIds(event.target.checked ? [...hiddenIds, item.id] : hiddenIds.filter((id) => id !== item.id))} />{item.label}</label>)}
      </fieldset>
      {error ? <p className="field-error">{error}</p> : null}
      <button type="button" className="run-button" onClick={create}>Create assignment</button>
      {created ? (
        <div className="classroom-created">
          <p>Join code <strong className="join-code">{joinCode(created.assignment)}</strong> · hidden-set commitment {created.assignment.hiddenCommitment.slice(0, 16)}…</p>
          <div className="artifact-actions">
            <button type="button" className="inline-button" onClick={() => download(`assignment-${joinCode(created.assignment)}.json`, JSON.stringify(created.assignment, null, 2))}>Download assignment (give to students)</button>
            <button type="button" className="inline-button" onClick={() => download(`hidden-reveal-${joinCode(created.assignment)}.json`, JSON.stringify(created.reveal, null, 2))}>Download hidden set (keep private until the deadline)</button>
          </div>
          <p className="field-note">The hidden-set file is shown once and never stored. Without it you can still grade the first 8 points, but not calibration.</p>
        </div>
      ) : null}
    </section>
  );
}

function Student() {
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [claim, setClaim] = useState("");
  const [strategy, setStrategy] = useState(STDLIB[0].id);
  const [metric, setMetric] = useState<Metric>("net_return");
  const [operator, setOperator] = useState<Operator>("gt");
  const [threshold, setThreshold] = useState("0");
  const [artifact, setArtifact] = useState<EvidenceV3 | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async () => {
    if (!assignment) return;
    const thresholdField = parseNumberField("Threshold", threshold, THRESHOLD_RANGE);
    if (thresholdField.error) { setError(thresholdField.error); return; }
    setBusy(true); setError("");
    try {
      const rule: FalsificationRule = { metric, operator, threshold: thresholdField.value, perturbationScope: "all" };
      const { artifact: result } = await runInvestigation({
        claim: claim.trim() || "(no claim stated)", rule,
        config: { strategy, universe: assignment.universe, start: assignment.start, end: assignment.end, fee: 0.0005, slippage: 0.01 },
        perturbations: assignment.required, nullTwin: { samples: 30, seed: assignment.assignmentHash }, surface: false,
      });
      setArtifact(result);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The run failed."); }
    finally { setBusy(false); }
  };

  return (
    <section className="classroom-panel">
      <p className="eyebrow">02 / Student · submit</p>
      <h2>Answer with evidence, not with a return.</h2>
      <label className="file-input">Assignment file<input type="file" accept="application/json" onChange={async (event) => { const file = event.target.files?.[0]; try { setAssignment(await readJson<Assignment>(file)); setArtifact(null); setError(""); } catch { setAssignment(null); setArtifact(null); setError(file ? `${file.name}: That file is not an assignment.` : "That file is not an assignment."); } }} /></label>
      {assignment ? (
        <>
          <p><strong>{assignment.title}</strong> · join code {joinCode(assignment)} · {assignment.universe.join(", ")} · {assignment.start} → {assignment.end} · due {assignment.deadline}</p>
          <p>{assignment.question}</p>
          <p className="field-note">Required: {assignment.required.map((item) => item.label).join(" · ")}. Some hidden perturbations will also be run after the deadline. Points are for discipline and honesty; return earns nothing.</p>
          <div className="config-grid">
            <label>Your claim<textarea rows={2} value={claim} onChange={(event) => setClaim(event.target.value)} /></label>
            <label>Strategy<select value={strategy} onChange={(event) => setStrategy(event.target.value)}>{STDLIB.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label>Metric<select value={metric} onChange={(event) => setMetric(event.target.value as Metric)}><option value="net_return">Net return (%)</option><option value="max_drawdown">Max drawdown (%)</option><option value="sharpe">Sharpe</option></select></label>
            <label>Operator<select value={operator} onChange={(event) => setOperator(event.target.value as Operator)}><option value="gt">&gt;</option><option value="gte">≥</option><option value="lt">&lt;</option><option value="lte">≤</option></select></label>
            <NumberField label="Threshold" value={threshold} onChange={setThreshold} range={THRESHOLD_RANGE} />
          </div>
          <button type="button" className="run-button" disabled={busy} onClick={() => void run()}>{busy ? "Running…" : "Run the required field"}</button>
        </>
      ) : null}
      {error ? <p className="field-error">{error}</p> : null}
      {artifact ? <div className="classroom-artifact"><EvidenceView artifact={artifact} actions={<button type="button" className="inline-button" onClick={() => download(`submission-${artifact.artifactHash.slice(0, 12)}.json`, JSON.stringify(artifact, null, 2))}>Download submission</button>} /></div> : null}
    </section>
  );
}

function Grader() {
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [reveal, setReveal] = useState<HiddenReveal | null>(null);
  const [rows, setRows] = useState<Array<{ student: string; grade: Grade; artifactHash: string }>>([]);
  const [error, setError] = useState("");

  const loadAssignment = async (file: File | undefined) => {
    try {
      setAssignment(await readJson<Assignment>(file));
      setRows([]);
      setError("");
    } catch {
      setAssignment(null);
      setRows([]);
      setError(file ? `${file.name}: That file is not an assignment.` : "That file is not an assignment.");
    }
  };

  const loadReveal = async (file: File | undefined) => {
    try {
      setReveal(await readJson<HiddenReveal>(file));
      setRows([]);
      setError("");
    } catch {
      setReveal(null);
      setRows([]);
      setError(file ? `${file.name}: That file is not a hidden set.` : "That file is not a hidden set.");
    }
  };

  const gradeAll = async (files: FileList | null) => {
    if (!assignment || !files) return;
    setError("");
    if (reveal && !verifyReveal(assignment, reveal)) { setRows([]); setError("The hidden-set file does not match this assignment's commitment."); return; }
    const next: typeof rows = [];
    const failures: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const submission = JSON.parse(await file.text()) as EvidenceV3;
        const range = defaultDataRange(submission.config, [...submission.perturbations, ...(reveal?.perturbations ?? [])]);
        const { series } = syntheticData(submission.config.universe, range.from, range.to);
        next.push({ student: file.name.replace(/\.json$/i, ""), grade: grade(assignment, submission, series, reveal ?? undefined), artifactHash: submission.artifactHash ?? "" });
      } catch (caught) { failures.push(`${file.name}: ${caught instanceof Error ? caught.message : "not a v3 artifact"}`); }
    }
    setRows(next);
    if (failures.length) setError(failures.join("\n"));
    if (next.length) void recordImpactEvent("classroom_graded", { detail: { mode: reveal ? "revealed" : "open" } });
  };

  return (
    <section className="classroom-panel">
      <p className="eyebrow">03 / Teacher · grade</p>
      <h2>Grade the reasoning. Reveal the hidden set.</h2>
      <p>Grading runs in this browser and is deterministic: the same files give the same gradebook on any machine. Name each submission file after the student.</p>
      <div className="config-grid">
        <label className="file-input">Assignment<input type="file" accept="application/json" onChange={(event) => void loadAssignment(event.target.files?.[0])} /></label>
        <label className="file-input">Hidden set (optional, after the deadline)<input type="file" accept="application/json" onChange={(event) => void loadReveal(event.target.files?.[0])} /></label>
        <label className="file-input">Submissions<input type="file" multiple accept="application/json" disabled={!assignment} onChange={(event) => void gradeAll(event.target.files)} /></label>
      </div>
      {error ? <p className="field-error">{error}</p> : null}
      {rows.length ? (
        <>
          <div className="table-scroll"><table className="result-table">
            <thead><tr><th>Student</th><th>Total</th>{rows[0].grade.criteria.map((item) => <th key={item.id} title={item.label}>{item.id}</th>)}<th>Hidden runs</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.student}><td>{row.student}</td><td>{row.grade.total} / {row.grade.max}</td>{row.grade.criteria.map((item) => <td key={item.id} title={item.note}>{item.earned}/{item.points}</td>)}<td>{row.grade.hidden.map((item) => `${item.label}: ${item.pass === null ? "n/a" : item.pass ? "pass" : "fail"}`).join(" · ") || "not revealed"}</td></tr>)}</tbody>
          </table></div>
          <button type="button" className="inline-button" onClick={() => download("gradebook.csv", gradebookCsv(rows), "text/csv")}>Download gradebook (CSV)</button>
        </>
      ) : null}
    </section>
  );
}

export default function ClassroomPage() {
  return (
    <ProtocolPage eyebrow="Classroom / synthetic market" title={<>Grade the method,<br /><span>not the profit.</span></>}
      intro={<p>A teacher publishes an assignment with a committed hidden set of perturbations. Students run the required field and submit a v3 artifact. Grading rewards a verifiable artifact, the right data, every required run, a rule that can fail, a consistent verdict and, after the reveal, a verdict that does not claim more than the hidden runs support. Everything runs in the browser; no accounts and no server storage.</p>}>
      <div className="classroom-grid"><Teacher /><Student /><Grader /></div>
    </ProtocolPage>
  );
}
