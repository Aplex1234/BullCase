export const WATCHLIST_KEY = "bullcase-watchlist";
export const WATCHLIST_LIMIT = 50;

export type WatchedCompany = { ticker: string; name: string };

export function parseWatchlist(value: string | null): WatchedCompany[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is WatchedCompany => typeof item?.ticker === "string" && typeof item?.name === "string")
      .slice(0, WATCHLIST_LIMIT);
  } catch {
    return [];
  }
}

export function toggleWatched(current: WatchedCompany[], company: WatchedCompany): WatchedCompany[] {
  return current.some((item) => item.ticker === company.ticker)
    ? current.filter((item) => item.ticker !== company.ticker)
    : [{ ticker: company.ticker, name: company.name }, ...current].slice(0, WATCHLIST_LIMIT);
}
