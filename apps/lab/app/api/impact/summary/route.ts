import { impactDb, pruneImpactEvents } from "../../../../lib/impact";
import { clientImpactEvents, verifiedImpactEvents } from "../../../../lib/impact-contract";
import { evidenceCounts } from "../../../../lib/evidence-store";

type MetricRow = { event_name: string; events: number; sessions: number };
type DetailRow = { event_name: string; mode: string; events: number };
type DayRow = { day: string; events: number };

export async function GET() {
  try {
    const retainedAfter = await pruneImpactEvents();
    const names = [...clientImpactEvents, ...verifiedImpactEvents];
    const placeholders = names.map(() => "?").join(", ");
    const db = impactDb();
    const [metricResult, detailResult, dayResult] = await db.batch([
      db.prepare(`SELECT event_name, COUNT(*) AS events, COUNT(DISTINCT session_id) AS sessions
        FROM impact_events WHERE event_name IN (${placeholders}) AND created_at >= ? GROUP BY event_name`).bind(...names, retainedAfter),
      db.prepare(`SELECT event_name, mode, COUNT(*) AS events FROM impact_events
        WHERE mode IS NOT NULL AND created_at >= ? GROUP BY event_name, mode ORDER BY events DESC LIMIT 60`).bind(retainedAfter),
      db.prepare(`SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS events FROM impact_events
        WHERE event_name NOT IN ('site_visit', 'lab_opened') AND created_at >= ? GROUP BY day ORDER BY day DESC LIMIT 30`).bind(retainedAfter),
    ]);
    const rows = (metricResult.results ?? []) as unknown as MetricRow[];
    const metrics = Object.fromEntries(rows.map((row) => [row.event_name, { events: Number(row.events), sessions: Number(row.sessions) }]));
    const details: Record<string, Record<string, number>> = {};
    for (const row of (detailResult.results ?? []) as unknown as DetailRow[]) (details[row.event_name] ??= {})[row.mode] = Number(row.events);
    const daily = ((dayResult.results ?? []) as unknown as DayRow[]).map((row) => ({ day: row.day, events: Number(row.events) })).reverse();
    const published = await evidenceCounts().catch(() => ({}));
    return Response.json({ status: "live", updatedAt: new Date().toISOString(), metrics, details, daily, published, measurement: { verified: [...verifiedImpactEvents, "published_artifacts"], unverifiedSignals: clientImpactEvents, retentionDays: 90, countingWindow: "rolling" } }, { headers: { "Cache-Control": "public, max-age=15, s-maxage=15" } });
  } catch {
    return Response.json({ status: "initializing", updatedAt: new Date().toISOString(), metrics: {}, details: {}, daily: [], published: {}, measurement: { verified: [], unverifiedSignals: [], retentionDays: 90 } }, { status: 200 });
  }
}
