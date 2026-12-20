/**
 * Keenable Search API client for web evidence gathering.
 * Optional alternative to Tavily; used only when KEENABLE_API_KEY is set.
 *
 * API docs: https://docs.keenable.ai
 */

export interface KeenableResult {
  title: string;
  url: string;
  snippet: string;
}

export interface KeenableSearchResponse {
  results: KeenableResult[];
}

interface KeenableSearchParams {
  query: string;
  maxResults?: number;
  snippetMaxLength?: number;
}

const KEENABLE_BASE_URL = "https://api.keenable.ai/v1/search";
export const KEENABLE_SEARCH_TIMEOUT_MS = 10_000;
// Bounds accepted by the API for snippet_max_length.
const SNIPPET_MIN = 180;
const SNIPPET_MAX = 10_000;
// formatKeenableResults keeps 300 characters per result, the same as the Tavily formatter.
const SNIPPET_CHARS = 300;

export async function keenableSearch(
  params: KeenableSearchParams,
): Promise<KeenableSearchResponse> {
  const apiKey = process.env.KEENABLE_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("KEENABLE_API_KEY is not configured");
  }

  const snippetMaxLength = Math.min(
    SNIPPET_MAX,
    Math.max(SNIPPET_MIN, params.snippetMaxLength ?? SNIPPET_CHARS),
  );

  const response = await fetch(KEENABLE_BASE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
    },
    signal: AbortSignal.timeout(KEENABLE_SEARCH_TIMEOUT_MS),
    body: JSON.stringify({
      query: params.query,
      mode: "realtime",
      max_results: params.maxResults ?? 5,
      snippet_max_length: snippetMaxLength,
      // Card links expire after a day; plain page URLs keep saved citations working.
      disable_cards: true,
    }),
  });

  if (!response.ok) {
    const error = await response.text().catch(() => "Unknown error");
    throw new Error(`Keenable search failed: ${response.status} - ${error}`);
  }

  const data: unknown = await response.json();
  const results = (data as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) {
    throw new Error("Keenable search returned no results array");
  }

  return {
    results: results
      .filter(
        (r): r is { title?: unknown; url: string; snippet?: unknown } =>
          typeof r === "object" &&
          r !== null &&
          typeof (r as { url?: unknown }).url === "string",
      )
      .map((r) => ({
        title: typeof r.title === "string" ? r.title : r.url,
        url: r.url,
        snippet: typeof r.snippet === "string" ? r.snippet : "",
      })),
  };
}

/**
 * Format Keenable search results into the same compact context string the Tavily formatter produces.
 */
export function formatKeenableResults(
  response: KeenableSearchResponse,
): string {
  if (response.results.length === 0) {
    return "";
  }
  const parts = ["### Web Results"];
  for (const r of response.results.slice(0, 5)) {
    parts.push(
      `- [${r.title}](${r.url})\n  ${r.snippet.slice(0, SNIPPET_CHARS)}`,
    );
  }
  return parts.join("\n\n");
}
