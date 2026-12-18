CREATE TABLE IF NOT EXISTS evidence_artifacts (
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
);

CREATE INDEX IF NOT EXISTS idx_evidence_parent ON evidence_artifacts(parent_hash);
CREATE INDEX IF NOT EXISTS idx_evidence_created ON evidence_artifacts(created_at);

PRAGMA optimize;
