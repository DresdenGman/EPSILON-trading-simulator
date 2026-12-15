// Protocol impact events. The lab records these (anonymous, no personal data)
// so /impact can show live counts of protocol use rather than page views.

export const PAGE_EVENTS = ["site_visit", "lab_opened", "challenge_opened", "reproduce_opened"] as const;
export const PROTOCOL_EVENTS = [
  "field_run",
  "epsilon_profile",
  "survival_surface",
  "null_twin",
  "evidence_created",
  "evidence_published",
  "evidence_verified",
  "evidence_forked",
  "evidence_signed",
  "prosecution_viewed",
  "court_case_viewed",
  "classroom_graded",
  "crisis_completed",
  "csv_loaded",
] as const;
export const SERVER_EVENTS = ["verified_historical_run"] as const;

export type PageEvent = (typeof PAGE_EVENTS)[number];
export type ProtocolEvent = (typeof PROTOCOL_EVENTS)[number];
export type ImpactEvent = PageEvent | ProtocolEvent | (typeof SERVER_EVENTS)[number];

export const CLIENT_EVENTS: readonly string[] = [...PAGE_EVENTS, ...PROTOCOL_EVENTS];

export function isClientEvent(value: unknown): value is PageEvent | ProtocolEvent {
  return typeof value === "string" && CLIENT_EVENTS.includes(value);
}

/** Optional, non-identifying detail attached to a protocol event. */
export type EventDetail = { verdict?: "survives" | "fragile" | "rejected" | "inconclusive"; axis?: string; mode?: string; artifactHash?: string };

export function sanitizeDetail(value: unknown): EventDetail {
  if (!value || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  const out: EventDetail = {};
  if (["survives", "fragile", "rejected", "inconclusive"].includes(String(raw.verdict))) out.verdict = raw.verdict as EventDetail["verdict"];
  if (typeof raw.axis === "string" && /^[a-z-]{1,16}$/.test(raw.axis)) out.axis = raw.axis;
  if (typeof raw.mode === "string" && /^[a-z0-9-]{1,24}$/.test(raw.mode)) out.mode = raw.mode;
  if (typeof raw.artifactHash === "string" && /^[0-9a-f]{64}$/.test(raw.artifactHash)) out.artifactHash = raw.artifactHash;
  return out;
}
