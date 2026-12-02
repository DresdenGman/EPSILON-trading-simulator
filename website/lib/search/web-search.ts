import { formatKeenableResults, keenableSearch } from "./keenable";
import { formatSearchResults, tavilySearch } from "./tavily";

export type WebSearchProvider = "keenable" | "tavily";

/**
 * Pick the web search backend from the configured server-side keys.
 * KEENABLE_API_KEY selects Keenable; otherwise TAVILY_API_KEY keeps Tavily, exactly as before.
 */
export function webSearchProvider(
  env: Record<string, string | undefined> = process.env,
): WebSearchProvider | null {
  if (env.KEENABLE_API_KEY?.trim()) return "keenable";
  if (env.TAVILY_API_KEY?.trim()) return "tavily";
  return null;
}

/**
 * Run one web search and return a compact context string for the research critic prompt.
 * Returns "" when no search key is configured.
 */
export async function searchWebContext(
  query: string,
  maxResults: number,
): Promise<string> {
  const provider = webSearchProvider();
  if (provider === "keenable") {
    return formatKeenableResults(await keenableSearch({ query, maxResults }));
  }
  if (provider === "tavily") {
    return formatSearchResults(
      await tavilySearch({ query, searchDepth: "basic", maxResults }),
    );
  }
  return "";
}
