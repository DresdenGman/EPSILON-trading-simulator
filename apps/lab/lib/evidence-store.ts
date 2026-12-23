import { env } from "cloudflare:workers";
import type { EvidenceV3 } from "./core.ts";

export async function ensureEvidenceSchema() {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS evidence_artifacts (
      artifact_hash TEXT PRIMARY KEY,
      evidence_id TEXT NOT NULL,
      parent_hash TEXT,
      root_id TEXT,
      verdict TEXT NOT NULL,
      data_mode TEXT NOT NULL,
      claim TEXT NOT NULL,
      signatures INTEGER NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_evidence_parent ON evidence_artifacts(parent_hash)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_evidence_created ON evidence_artifacts(created_at)"),
  ]);
}

export async function storeEvidence(artifact: EvidenceV3, body: string): Promise<{ created: boolean }> {
  await ensureEvidenceSchema();
  const result = await env.DB.prepare(`INSERT OR IGNORE INTO evidence_artifacts
    (artifact_hash, evidence_id, parent_hash, root_id, verdict, data_mode, claim, signatures, body, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(artifact.artifactHash, artifact.evidenceId, artifact.lineage.parent?.artifactHash ?? null, artifact.lineage.root ?? artifact.evidenceId, artifact.verdict.verdict, artifact.data.mode, artifact.claim.slice(0, 300), artifact.signatures?.length ?? 0, body, new Date().toISOString())
    .run();
  return { created: (result.meta?.changes ?? 0) > 0 };
}

export async function loadEvidence(hash: string): Promise<string | null> {
  await ensureEvidenceSchema();
  const row = await env.DB.prepare("SELECT body FROM evidence_artifacts WHERE artifact_hash = ?").bind(hash).first<{ body: string }>();
  return row?.body ?? null;
}

export async function loadChildren(hash: string): Promise<Array<{ artifact_hash: string; verdict: string; claim: string; created_at: string }>> {
  await ensureEvidenceSchema();
  const rows = await env.DB.prepare("SELECT artifact_hash, verdict, claim, created_at FROM evidence_artifacts WHERE parent_hash = ? ORDER BY created_at LIMIT 50").bind(hash).all();
  return (rows.results ?? []) as Array<{ artifact_hash: string; verdict: string; claim: string; created_at: string }>;
}

export async function evidenceCounts(): Promise<Record<string, number>> {
  await ensureEvidenceSchema();
  const rows = await env.DB.prepare("SELECT verdict, COUNT(*) AS n FROM evidence_artifacts GROUP BY verdict").all();
  return Object.fromEntries(((rows.results ?? []) as Array<{ verdict: string; n: number }>).map((row) => [row.verdict, Number(row.n)]));
}
