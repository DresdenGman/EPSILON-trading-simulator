import {
  AXES, assertAccessible, redactSealed, VaultSealedError, barsFromAggregates, compileStrategy, defaultDataRange, investigate, isRule, providerData, ruleIssue, verifyRegistration,
  type AxisId, type Bar, type Lineage, type Perturbation, type ProviderAdapter, type RunConfig, type StrategySpec,
} from "../../../../lib/core";
import hvpVault from "../../../../../../hvp/vault.json";
import type { VaultState } from "../../../../lib/core";
import { checkRateLimit } from "../../../../lib/rate-limit";
import { consumeProviderBudget } from "../../../../lib/provider-budget";
import { missingProviderSymbols } from "../../../../lib/provider-cache";
import { readBoundedJson, RequestBodyError } from "../../../../lib/http";
import { recordVerifiedHistoricalRun } from "../../../../lib/impact";
import { SOFTWARE_BUILD } from "../../../../lib/build-info";

export const runtime = "edge";

const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86_400_000;
type CacheEntry = { expiresAt: number; bars: Bar[] };
const runtimeState = globalThis as typeof globalThis & { epsilonMarketCacheV3?: Map<string, CacheEntry> };
const marketCache = runtimeState.epsilonMarketCacheV3 ?? new Map<string, CacheEntry>();
runtimeState.epsilonMarketCacheV3 = marketCache;

function response(body: unknown, status = 200, headers?: Record<string, string>) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });
}

function pruneCache() {
  const now = Date.now();
  for (const [key, entry] of marketCache) if (entry.expiresAt <= now) marketCache.delete(key);
  while (marketCache.size > 64) marketCache.delete(marketCache.keys().next().value as string);
}

function massiveAdapter(apiKey: string): ProviderAdapter {
  return {
    name: "Massive adjusted daily aggregates",
    adjusted: true,
    async load(symbol, from, to) {
      const cacheKey = `${symbol}:${from}:${to}`;
      const cached = marketCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) return cached.bars;
      const url = new URL(`https://api.massive.com/v2/aggs/ticker/${encodeURIComponent(symbol)}/range/1/day/${from}/${to}`);
      url.searchParams.set("adjusted", "true");
      url.searchParams.set("sort", "asc");
      url.searchParams.set("limit", "50000");
      const upstream = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(12_000) });
      if (!upstream.ok) {
        if (upstream.status === 403) throw new Error("provider_access_window");
        if (upstream.status === 429) throw new Error("provider_rate_limit");
        throw new Error(`provider_unavailable:${symbol}`);
      }
      const payload = await upstream.json() as { results?: Array<{ t: number; o?: number; h?: number; l?: number; c: number; v?: number }> };
      const bars = barsFromAggregates(payload.results ?? []);
      if (!bars.length) throw new Error(`provider_empty:${symbol}`);
      marketCache.set(cacheKey, { expiresAt: Date.now() + 300_000, bars });
      pruneCache();
      return bars;
    },
  };
}

type RunInput = { claim?: unknown; falsification?: unknown; rule?: unknown; config?: Partial<RunConfig>; strategy?: StrategySpec; perturbations?: Perturbation[]; epsilon?: unknown; lineage?: Lineage };

/** Provider data mode: fetch adjusted bars server-side and return a v3 artifact. */
export async function POST(request: Request) {
  if (process.env.HISTORICAL_DATA_ENABLED !== "true") return response({ error: "Provider mode is not enabled for this release." }, 503);
  const apiKey = process.env.MASSIVE_API_KEY;
  if (!apiKey) return response({ error: "Provider data is not configured." }, 503);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return response({ error: "Content-Type must be application/json." }, 415);
  const limit = checkRateLimit(request, "evidence-run", 6);
  if (limit.limited) return response({ error: "Provider evidence limit reached. Try again shortly." }, 429, { "Retry-After": String(limit.retryAfter) });

  let input: RunInput;
  try { input = await readBoundedJson<RunInput>(request, 60_000); }
  catch (error) {
    if (error instanceof RequestBodyError) return response({ error: error.message }, error.status);
    return response({ error: "Request body must be valid JSON." }, 400);
  }

  const claim = typeof input.claim === "string" ? input.claim.trim() : "";
  if (!claim || claim.length > 240) return response({ error: "Claim must contain 1–240 characters." }, 400);
  if (!isRule(input.rule)) return response({ error: "Provide a valid machine-evaluable rejection rule." }, 400);
  const ruleProblem = ruleIssue(input.rule);
  if (ruleProblem) return response({ error: ruleProblem }, 400);
  const config = input.config ?? {};
  const universe = Array.isArray(config.universe) ? [...new Set(config.universe.map((item) => String(item).trim().toUpperCase()))] : [];
  if (!universe.length || universe.length > 5 || universe.some((symbol) => !SYMBOL.test(symbol))) return response({ error: "Use one to five valid ticker symbols." }, 400);
  if (!config.start || !config.end || !ISO_DATE.test(config.start) || !ISO_DATE.test(config.end)) return response({ error: "Use ISO dates (YYYY-MM-DD)." }, 400);
  const rangeDays = (Date.parse(`${config.end}T00:00:00Z`) - Date.parse(`${config.start}T00:00:00Z`)) / DAY;
  if (!(rangeDays >= 30 && rangeDays <= 730)) return response({ error: "Date range must be between 30 days and 2 years." }, 400);
  const fee = Number(config.fee);
  const slippage = Number(config.slippage);
  const lag = Number(config.lag ?? 0);
  if (!(fee >= 0 && fee <= 0.05 && slippage >= 0 && slippage <= 10 && Number.isInteger(lag) && lag >= 0 && lag <= 10)) return response({ error: "Execution assumptions are outside supported bounds." }, 400);
  if (!input.strategy) return response({ error: "A strategy specification is required." }, 400);
  try { compileStrategy(input.strategy); } catch (error) { return response({ error: error instanceof Error ? error.message : "Invalid strategy." }, 400); }
  const perturbations = Array.isArray(input.perturbations) ? input.perturbations.slice(0, 20) : [];
  if (!perturbations.length) return response({ error: "Choose at least one perturbation." }, 400);
  const startedAt = new Date().toISOString();
  for (const perturbation of perturbations) {
    for (const edit of perturbation.edits ?? []) {
      if (edit.category === "tail" && !(edit.seeds <= 40)) return response({ error: "Server-side tail perturbations are limited to 40 seeds." }, 400);
      if (edit.category === "custom" && !verifyRegistration(edit, startedAt).ok) return response({ error: "A custom perturbation is not validly registered." }, 400);
    }
  }
  const axes = Array.isArray(input.epsilon) ? input.epsilon.filter((axis): axis is AxisId => (AXES as readonly string[]).includes(String(axis))) : [...AXES];
  const runConfig: RunConfig = { strategy: input.strategy.id, start: config.start, end: config.end, universe, fee, slippage, lag };
  // Preregistered out-of-sample windows (hvp/) stay sealed for every caller until the vault is opened.
  const vault = hvpVault as unknown as VaultState;
  try { assertAccessible(runConfig, vault); }
  catch (error) { if (error instanceof VaultSealedError) return response({ error: error.message }, 423); throw error; }

  try {
    const range = defaultDataRange(runConfig, perturbations);
    const adapter = massiveAdapter(apiKey);
    const misses = missingProviderSymbols(universe, (symbol) => { const entry = marketCache.get(`${symbol}:${range.from}:${range.to}`); return Boolean(entry && entry.expiresAt > Date.now()); });
    if (misses.length && !(await consumeProviderBudget(misses.length))) return response({ error: "The shared provider budget is busy. Try again after the next minute, or use synthetic data." }, 429, { "Retry-After": "60" });
    const fetched = await providerData(adapter, universe, range.from, range.to);
    const data = { ...fetched, series: redactSealed(fetched.series, vault) };
    const artifact = investigate({
      claim, falsification: typeof input.falsification === "string" ? input.falsification.slice(0, 500) : "", rule: input.rule, config: runConfig, strategy: input.strategy,
      data, perturbations, epsilon: axes, surface: false, nullTwin: { samples: 40 }, lineage: input.lineage,
      software: { commitSha: SOFTWARE_BUILD.commitSha, sourceState: SOFTWARE_BUILD.sourceState, sourceFingerprint: SOFTWARE_BUILD.sourceFingerprint },
    });
    await recordVerifiedHistoricalRun(artifact.evidenceId, artifact.artifactHash, artifact.generatedAt).catch(() => undefined);
    return response(artifact);
  } catch (error) {
    const message = error instanceof Error ? error.message : "provider_evidence_failed";
    if (message === "provider_access_window") return response({ error: "This window is outside the provider's available range. Choose more recent dates." }, 422);
    if (message === "provider_rate_limit") return response({ error: "Market-data provider limit reached. Try again later." }, 429, { "Retry-After": "60" });
    if (message.startsWith("provider_")) return response({ error: "Provider data is temporarily unavailable for one or more symbols." }, 502);
    if (message.includes("observations") || message.includes("Strategy") || message.includes("parameter")) return response({ error: message }, 422);
    return response({ error: "Provider evidence could not be completed." }, 500);
  }
}
