import { digest, fromHex, sha256Hex, stableStringify, toHex, utf8 } from "./hash.ts";
import type { StrategySpec } from "./dsl.ts";
import type { EpsilonProfile, SurvivalSurface } from "./epsilon.ts";
import type { Perturbation } from "./perturb.ts";
import type { DeflatedSharpe, NullTwin } from "./stats.ts";
import type { EvidenceVerdict } from "./verdict.ts";
import type { DataProvenance, FalsificationRule, LedgerEntry, RunConfig, RunResult } from "./types.ts";

export const EVIDENCE_FORMAT_V3 = "epsilon.evidence.v3" as const;
export const PROTOCOL_VERSION = "3.0.0";
export const ENGINE_REVISION = "epsilon-core-3.0.0";

export const EVIDENCE_LIMITATIONS_V3 = [
  "Daily close-to-close simulation does not model intraday liquidity, market impact, taxes, borrow constraints, or partial fills.",
  "ε* and the survival surface describe a finite neighbourhood of nearby assumptions; they are not proof of general robustness.",
  "The artifact hash detects any change to the covered content. Only an attached Ed25519 signature says who vouched for it; a signature is not a review.",
  "Independent reproduction requires equivalent source data (same data fingerprint) and a conforming engine.",
] as const;

export type SoftwareIdentity = {
  protocol: string;
  engine: string;
  commitSha?: string | null;
  sourceState?: string;
  sourceFingerprint?: string | null;
};

export type StatisticsBlock = {
  deflatedSharpe: DeflatedSharpe | null;
  trialCount: number;
  trialHashes: string[];
  nullTwin: Omit<NullTwin, "nullValues"> & { histogram: { edges: number[]; counts: number[] } } | null;
};

export type Lineage = { parent: { evidenceId: string; artifactHash: string } | null; root: string | null; depth: number; change: string | null };

export type EvidenceCore = {
  claim: string;
  falsification: string;
  falsificationRule: FalsificationRule;
  strategy: StrategySpec;
  config: RunConfig;
  data: DataProvenance;
  perturbations: Perturbation[];
  runs: RunResult[];
  benchmark: RunResult | null;
  verdict: EvidenceVerdict;
  epsilon: EpsilonProfile | null;
  surface: SurvivalSurface | null;
  statistics: StatisticsBlock | null;
  baselineLedger: LedgerEntry[];
  lineage: Lineage;
  limitations: string[];
};

export type Signature = { algorithm: "Ed25519"; publicKey: string; signature: string; signedAt: string; signer?: string };

export type EvidenceV3 = EvidenceCore & {
  format: typeof EVIDENCE_FORMAT_V3;
  software: SoftwareIdentity;
  evidenceId: string;
  generatedAt: string;
  integrity: { algorithm: "SHA-256"; canonicalization: "epsilon-canonical-json-v1"; scope: string; authenticity: string };
  artifactHash: string;
  signatures?: Signature[];
};

export function histogram(values: number[], bins = 20): { edges: number[]; counts: number[] } {
  if (!values.length) return { edges: [], counts: [] };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const width = max > min ? (max - min) / bins : 1;
  const counts = Array.from({ length: bins }, () => 0);
  for (const value of values) counts[Math.min(bins - 1, Math.floor((value - min) / width))] += 1;
  return { edges: Array.from({ length: bins + 1 }, (_, index) => Number((min + index * width).toFixed(4))), counts };
}

export function summarizeNullTwin(twin: NullTwin | null): StatisticsBlock["nullTwin"] {
  if (!twin) return null;
  const { nullValues, ...rest } = twin;
  return { ...rest, observed: Number(rest.observed.toFixed(4)), histogram: histogram(nullValues) };
}

function covered(artifact: Record<string, unknown>) {
  const { artifactHash, signatures, ...rest } = artifact;
  void artifactHash;
  void signatures;
  return rest;
}

export function createEvidence(core: EvidenceCore, software: SoftwareIdentity = { protocol: PROTOCOL_VERSION, engine: ENGINE_REVISION }, generatedAt = new Date().toISOString()): EvidenceV3 {
  const identified = { format: EVIDENCE_FORMAT_V3, ...core, software };
  const evidenceId = digest(identified);
  const body = {
    ...identified,
    evidenceId,
    generatedAt,
    integrity: {
      algorithm: "SHA-256" as const,
      canonicalization: "epsilon-canonical-json-v1" as const,
      scope: "every field except artifactHash and signatures; evidenceId additionally excludes evidenceId, generatedAt and integrity",
      authenticity: "checksum only; authorship requires an Ed25519 signature",
    },
  };
  return { ...body, artifactHash: digest(body) };
}

export type Verification = { ok: boolean; format: string; evidenceIdOk: boolean; artifactHashOk: boolean; reason?: string };

export function verifyEvidence(artifact: unknown): Verification {
  if (!artifact || typeof artifact !== "object") return { ok: false, format: "unknown", evidenceIdOk: false, artifactHashOk: false, reason: "Not an object." };
  const record = artifact as Record<string, unknown>;
  const format = String(record.format ?? "unknown");
  if (format !== EVIDENCE_FORMAT_V3) return { ok: false, format, evidenceIdOk: false, artifactHashOk: false, reason: `Expected ${EVIDENCE_FORMAT_V3}.` };
  try {
    const body = covered(record);
    const artifactHashOk = record.artifactHash === digest(body);
    const { evidenceId, generatedAt, integrity, ...identified } = body as Record<string, unknown>;
    void generatedAt; void integrity;
    const evidenceIdOk = evidenceId === digest(identified);
    return { ok: artifactHashOk && evidenceIdOk, format, evidenceIdOk, artifactHashOk, reason: artifactHashOk && evidenceIdOk ? undefined : "Content does not match its hash." };
  } catch (error) {
    return { ok: false, format, evidenceIdOk: false, artifactHashOk: false, reason: error instanceof Error ? error.message : "Verification failed." };
  }
}

// ---------- evidence v2 compatibility (instrument artifacts, case 001) ----------

function canonicalV2(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalV2);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonicalV2(entry)]));
  }
  return value;
}

/** Verify an epsilon.evidence.v2 artifact with the v2 canonicalization (locale key order). */
export function verifyEvidenceV2(artifact: Record<string, unknown>): boolean {
  const { artifactHash, ...rest } = artifact;
  return typeof artifactHash === "string" && artifactHash === sha256Hex(JSON.stringify(canonicalV2(rest)));
}

// ---------- Lineage (forks) ----------

export function rootLineage(): Lineage {
  return { parent: null, root: null, depth: 0, change: null };
}

export function forkLineage(parent: Pick<EvidenceV3, "evidenceId" | "artifactHash" | "lineage">, change: string): Lineage {
  if (!change.trim() || change.length > 300) throw new Error("A fork must state what changed (1–300 characters).");
  return { parent: { evidenceId: parent.evidenceId, artifactHash: parent.artifactHash }, root: parent.lineage.root ?? parent.evidenceId, depth: parent.lineage.depth + 1, change: change.trim() };
}

// ---------- Ed25519 signatures (WebCrypto: browsers, Node ≥ 22, Workers) ----------

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function signingMessage(artifactHash: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(utf8(`${EVIDENCE_FORMAT_V3}:${artifactHash}`));
}

export async function generateSigningKey(): Promise<CryptoKeyPair> {
  return await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]) as CryptoKeyPair;
}

export async function exportPublicKey(key: CryptoKey): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.exportKey("raw", key)));
}

export async function signEvidence(artifact: EvidenceV3, keys: CryptoKeyPair, signer?: string, signedAt = new Date().toISOString()): Promise<EvidenceV3> {
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, keys.privateKey, signingMessage(artifact.artifactHash)));
  const entry: Signature = { algorithm: "Ed25519", publicKey: await exportPublicKey(keys.publicKey), signature: base64url(signature), signedAt, ...(signer ? { signer: signer.slice(0, 80) } : {}) };
  return { ...artifact, signatures: [...(artifact.signatures ?? []), entry] };
}

export async function verifySignature(artifactHash: string, signature: Signature): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey("raw", fromBase64url(signature.publicKey), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, fromBase64url(signature.signature), signingMessage(artifactHash));
  } catch {
    return false;
  }
}

export function publicKeyFingerprint(publicKey: string): string {
  return sha256Hex(fromBase64url(publicKey)).slice(0, 16);
}

// ---------- Portable links (gzip + base64url, bounded) ----------

const PORTABLE_PREFIX = "e3.";
export const MAX_PORTABLE_LENGTH = 400_000;
export const MAX_PORTABLE_BYTES = 4_000_000;

async function readLimited(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) { await reader.cancel(); throw new Error("Portable evidence exceeds the size limit."); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}

export async function encodePortable(artifact: EvidenceV3): Promise<string> {
  const source = new Blob([JSON.stringify(artifact)]).stream();
  const compressed = await readLimited(source.pipeThrough(new CompressionStream("gzip")), MAX_PORTABLE_BYTES);
  return PORTABLE_PREFIX + base64url(compressed);
}

export async function decodePortable(encoded: string): Promise<EvidenceV3> {
  if (!encoded.startsWith(PORTABLE_PREFIX) || encoded.length > MAX_PORTABLE_LENGTH) throw new Error("Not a portable EPSILON v3 evidence link.");
  const bytes = fromBase64url(encoded.slice(PORTABLE_PREFIX.length));
  const json = await readLimited(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")), MAX_PORTABLE_BYTES);
  return JSON.parse(new TextDecoder().decode(json)) as EvidenceV3;
}

// ---------- Badge and social card (SVG) ----------

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[char] as string);
}

export const VERDICT_COLORS: Record<string, string> = { survives: "#2f9e8f", fragile: "#c9962b", rejected: "#d0603a", inconclusive: "#7a7c75" };

export function badgeText(artifact: Pick<EvidenceV3, "verdict" | "epsilon">): { label: string; message: string } {
  const verdict = artifact.verdict;
  let message = `${verdict.verdict} · ${verdict.survivalCount}/${verdict.testedCount}`;
  const weakest = artifact.epsilon?.weakest;
  if (weakest && weakest.epsilonStar !== null) {
    const short = { fee: "fee", slippage: "slip", lag: "lag", window: "win", "drop-asset": "drop" }[weakest.axis];
    const value = weakest.axis === "lag" ? `${weakest.epsilonStar}d` : weakest.axis === "window" ? `${weakest.epsilonStar}d` : weakest.axis === "drop-asset" ? weakest.detail ?? "1" : `${weakest.epsilonStar}×`;
    message += ` · ε*(${short})=${value}`;
  }
  return { label: "ε-evidence", message };
}

export function badgeSvg(artifact: Pick<EvidenceV3, "verdict" | "epsilon">): string {
  const { label, message } = badgeText(artifact);
  const labelWidth = 10 + label.length * 6.5;
  const messageWidth = 10 + message.length * 6.3;
  const width = Math.round(labelWidth + messageWidth);
  const color = VERDICT_COLORS[artifact.verdict.verdict] ?? "#7a7c75";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" role="img" aria-label="${escapeXml(`${label}: ${message}`)}"><title>${escapeXml(`${label}: ${message}`)}</title><rect width="${Math.round(labelWidth)}" height="20" fill="#1b1c1a"/><rect x="${Math.round(labelWidth)}" width="${Math.round(messageWidth)}" height="20" fill="${color}"/><g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11"><text x="5" y="14">${escapeXml(label)}</text><text x="${Math.round(labelWidth) + 5}" y="14">${escapeXml(message)}</text></g></svg>`;
}

// Bound the heading in the SVG viewport across font fallbacks. The estimated
// advance keeps ordinary text close to its natural width; textLength also
// keeps unusually wide lines inside the card.
function cardHeadingWidth(text: string): number {
  let em = 0;
  for (const char of text) {
    if (char === " ") em += 0.35;
    else if ("ilI.,:;!'|".includes(char)) em += 0.38;
    else if ("MW@%".includes(char)) em += 1.08;
    else if ("mw".includes(char)) em += 0.9;
    else if (/[A-Z]/.test(char)) em += 0.78;
    else if (/[a-z0-9]/.test(char)) em += 0.65;
    else em += 1;
  }
  return Math.min(1040, Math.max(1, Math.round(em * 46)));
}

export function cardSvg(artifact: Pick<EvidenceV3, "claim" | "verdict" | "epsilon" | "runs" | "artifactHash" | "data">): string {
  const width = 1200;
  const height = 630;
  const color = VERDICT_COLORS[artifact.verdict.verdict] ?? "#7a7c75";
  const runs = artifact.runs.filter((run) => run.path.length > 1);
  const values = runs.flatMap((run) => run.path);
  const min = values.length ? Math.min(...values) : 99;
  const max = values.length ? Math.max(...values) : 101;
  const lines = runs.slice(0, 12).map((run, index) => {
    const points = run.path.map((value, step) => `${(80 + (step / (run.path.length - 1)) * 1040).toFixed(1)},${(560 - ((value - min) / (max - min || 1)) * 200).toFixed(1)}`).join(" ");
    return `<polyline points="${points}" fill="none" stroke="${index === 0 ? "#f2f1eb" : "#8c8f87"}" stroke-opacity="${index === 0 ? 1 : 0.55}" stroke-width="${index === 0 ? 4 : 2}"/>`;
  }).join("");
  const claim = artifact.claim.length > 110 ? `${artifact.claim.slice(0, 107)}…` : artifact.claim;
  const words = claim.split(" ");
  const rows: string[] = [];
  let row = "";
  for (const word of words) { if ((row + " " + word).trim().length > 48) { rows.push(row.trim()); row = word; } else row += " " + word; }
  rows.push(row.trim());
  const { message } = badgeText(artifact);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#090a09"/><text x="80" y="96" fill="#a2a49c" font-family="ui-monospace,monospace" font-size="22" letter-spacing="4">ε EPSILON · EVIDENCE v3 · ${escapeXml(artifact.data.mode.toUpperCase())}</text>${rows.slice(0, 3).map((text, index) => `<text x="80" y="${170 + index * 56}" fill="#f2f1eb" font-family="Geist,Helvetica,Arial,sans-serif" font-size="46" font-weight="600" textLength="${cardHeadingWidth(text)}" lengthAdjust="spacingAndGlyphs">${escapeXml(text)}</text>`).join("")}<rect x="80" y="310" width="${Math.min(1040, 24 + message.length * 15)}" height="44" fill="${color}"/><text x="96" y="340" fill="#fff" font-family="ui-monospace,monospace" font-size="24">${escapeXml(message)}</text>${lines}<text x="80" y="604" fill="#6f716a" font-family="ui-monospace,monospace" font-size="18">artifact ${artifact.artifactHash.slice(0, 24)} · research use only · not investment advice</text></svg>`;
}

export { stableStringify, toHex, fromHex };
