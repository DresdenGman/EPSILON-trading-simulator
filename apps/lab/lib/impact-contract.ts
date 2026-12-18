import { PAGE_EVENTS, PROTOCOL_EVENTS, SERVER_EVENTS } from "../../../packages/core/src/impact.ts";

export const clientImpactEvents = [...PAGE_EVENTS, ...PROTOCOL_EVENTS] as const;
export const verifiedImpactEvents = SERVER_EVENTS;
export const protocolImpactEvents = PROTOCOL_EVENTS;
export const impactEvents = [...clientImpactEvents, ...verifiedImpactEvents] as const;
export type ImpactEventName = (typeof impactEvents)[number];
export type ClientImpactEventName = (typeof clientImpactEvents)[number];

export function isClientImpactEvent(value: unknown): value is ClientImpactEventName {
  return typeof value === "string" && (clientImpactEvents as readonly string[]).includes(value);
}

const sourceLabels = ["direct", "internal", "github", "stocktwits", "x", "linkedin", "reddit", "youtube", "producthunt", "substack", "email", "school", "other"] as const;

export function normalizeImpactSource(value: unknown) {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "direct";
  return (sourceLabels as readonly string[]).includes(normalized) ? normalized : "other";
}

/** A protocol event's optional detail, reduced to one short non-identifying label stored in the `mode` column. */
export function detailLabel(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  for (const key of ["verdict", "axis", "mode"]) {
    const item = raw[key];
    if (typeof item === "string" && /^[a-z0-9-]{1,24}$/.test(item)) return `${key}:${item}`;
  }
  return null;
}
