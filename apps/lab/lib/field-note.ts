import { standardSetV1, type EvidenceV3 } from "./core.ts";

/**
 * A sentence for a verdict whose perturbation field is not standard set v1, the
 * field the 30-second quickstart tests. Returns null when the fields match.
 */
export function fieldNote(artifact: Pick<EvidenceV3, "runs">): string | null {
  const standard = standardSetV1().map((item) => item.id);
  const tested = artifact.runs.filter((run) => run.id !== "baseline");
  const added = tested.filter((run) => !standard.includes(run.id)).map((run) => run.label);
  const omitted = standard.filter((id) => !tested.some((run) => run.id === id)).length;
  if (!added.length && !omitted) return null;

  const changes = [
    added.length ? `adds ${added.length} perturbation${added.length === 1 ? "" : "s"} (${added.join(", ")})` : "",
    omitted ? `leaves out ${omitted}` : "",
  ].filter(Boolean).join(" and ");
  return `Compared with standard set v1, this field ${changes}. Verdicts are stated for the field they name; the 30-second quickstart tests the standard set only.`;
}
