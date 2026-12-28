import type { Quote } from "./analysis-types.ts";
import { fetchNasdaqQuote } from "./nasdaq-provider.ts";
import { providerInvalidResponse } from "./provider-http.ts";
import { normalizeTicker } from "./security-master.ts";
import { yahooClient } from "./yahoo-client.ts";

export type YahooCompanyProfile = {
  ticker: string;
  name: string | null;
  sector: string | null;
  industry: string | null;
  exchange: string | null;
  quoteType: string | null;
};

type YahooChartMeta = {
  currency?: string;
  symbol?: string;
  exchangeName?: string;
  fullExchangeName?: string;
  regularMarketTime?: number;
  regularMarketPrice?: number;
  regularMarketChangePercent?: number;
  previousClose?: number;
  chartPreviousClose?: number;
};

type YahooChartResponse = {
  chart?: {
    result?: Array<{
      meta?: YahooChartMeta;
    }>;
    error?: { description?: string } | null;
  };
};

type YahooSearchResponse = {
  quotes?: Array<{
    symbol?: string;
    shortname?: string;
    longname?: string;
    quoteType?: string;
    exchDisp?: string;
    sector?: string;
    industry?: string;
  }>;
};

type YahooRecommendationsResponse = {
  finance?: {
    result?: Array<{
      symbol?: string;
      recommendedSymbols?: Array<{
        symbol?: string;
        score?: number;
      }>;
    }>;
  };
};

const QUOTE_MEMORY_TTL_MS = 60 * 1000;
const PROFILE_MEMORY_TTL_MS = 6 * 60 * 60 * 1000;
const RECS_MEMORY_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 256;

const quoteMemoryCache = new Map<string, { expiresAt: number; quote: Quote }>();
const profileMemoryCache = new Map<string, { expiresAt: number; profile: YahooCompanyProfile | null }>();
const recsMemoryCache = new Map<string, { expiresAt: number; symbols: string[] }>();

function finitePositive(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

function sanitizeLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[\u2013\u2014]/g, " - ").replace(/\s+/g, " ").trim();
  return cleaned || null;
}

function formatAsOfDate(unixSeconds: number | undefined): string {
  const timestamp = typeof unixSeconds === "number" && Number.isFinite(unixSeconds)
    ? new Date(unixSeconds * 1000)
    : new Date();
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(timestamp);
}

function setBounded<T>(cache: Map<string, T>, key: string, value: T) {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value as string | undefined;
    if (!oldest) break;
    cache.delete(oldest);
  }
}

export async function fetchYahooQuote(rawTicker: string): Promise<Quote> {
  const ticker = normalizeTicker(rawTicker);
  const params = new URLSearchParams({
    range: "1d",
    interval: "5m",
  });
  const payload = await yahooClient.getChart<YahooChartResponse>(ticker, params, "quote", 7_000);
  if (payload.chart?.error) {
    throw providerInvalidResponse(
      "Yahoo Finance",
      "quote",
      ticker,
      payload.chart.error.description ?? "Yahoo Finance quote lookup failed",
    );
  }
  const meta = payload.chart?.result?.[0]?.meta;
  const price = finitePositive(meta?.regularMarketPrice);
  if (price == null || !meta) {
    throw providerInvalidResponse("Yahoo Finance", "quote", ticker, "Yahoo Finance did not return a usable market price");
  }

  // With range=1d, both previousClose and chartPreviousClose represent the previous trading day's close.
  const previousClose = finitePositive(meta.previousClose) ?? finitePositive(meta.chartPreviousClose);
  const change = previousClose != null ? price - previousClose : null;
  const rawPct = finiteNumber(meta.regularMarketChangePercent);
  const changePercent = previousClose != null
    ? (price - previousClose) / previousClose
    : rawPct != null
      ? rawPct / 100
      : null;

  return {
    price,
    market_cap: null,
    previous_close: previousClose,
    change,
    change_percent: changePercent,
    as_of: formatAsOfDate(meta.regularMarketTime),
    currency: meta.currency?.trim() || "USD",
    provider: "Yahoo Finance",
    source_url: `https://finance.yahoo.com/quote/${encodeURIComponent(ticker)}`,
    is_delayed: true,
  };
}

export async function fetchQuote(rawTicker: string): Promise<Quote> {
  const ticker = normalizeTicker(rawTicker);
  const cached = quoteMemoryCache.get(ticker);
  if (cached && cached.expiresAt > Date.now()) return cached.quote;

  try {
    const quote = await fetchYahooQuote(ticker);
    setBounded(quoteMemoryCache, ticker, { expiresAt: Date.now() + QUOTE_MEMORY_TTL_MS, quote });
    return quote;
  } catch (yahooError) {
    try {
      const fallback = await fetchNasdaqQuote(ticker);
      setBounded(quoteMemoryCache, ticker, { expiresAt: Date.now() + QUOTE_MEMORY_TTL_MS, quote: fallback });
      return fallback;
    } catch {
      throw yahooError;
    }
  }
}

export async function fetchYahooProfile(rawTicker: string): Promise<YahooCompanyProfile | null> {
  const ticker = normalizeTicker(rawTicker);
  const cached = profileMemoryCache.get(ticker);
  if (cached && cached.expiresAt > Date.now()) return cached.profile;

  const payload = await yahooClient.getSearchQuotes<YahooSearchResponse>(ticker, 8);
  const quotes = payload.quotes ?? [];
  const exact = quotes.find((item) => normalizeTicker(String(item.symbol ?? "")) === ticker);
  const profile: YahooCompanyProfile | null = exact
    ? {
        ticker,
        name: sanitizeLabel(exact.longname ?? exact.shortname),
        sector: sanitizeLabel(exact.sector),
        industry: sanitizeLabel(exact.industry),
        exchange: sanitizeLabel(exact.exchDisp),
        quoteType: exact.quoteType?.trim().toUpperCase() ?? null,
      }
    : null;

  setBounded(profileMemoryCache, ticker, { expiresAt: Date.now() + PROFILE_MEMORY_TTL_MS, profile });
  return profile;
}

export async function fetchYahooPeerRecommendations(rawTicker: string): Promise<string[]> {
  const ticker = normalizeTicker(rawTicker);
  const cached = recsMemoryCache.get(ticker);
  if (cached && cached.expiresAt > Date.now()) return cached.symbols;

  const payload = await yahooClient.getRecommendations<YahooRecommendationsResponse>(ticker);
  const rawSymbols = payload.finance?.result?.[0]?.recommendedSymbols ?? [];
  const symbols = rawSymbols
    .map((item) => String(item.symbol ?? "").trim().toUpperCase())
    .filter((symbol) => /^[A-Z]{1,5}(?:-[A-Z])?$/.test(symbol) && symbol !== ticker)
    .filter((symbol, index, list) => list.indexOf(symbol) === index);

  setBounded(recsMemoryCache, ticker, { expiresAt: Date.now() + RECS_MEMORY_TTL_MS, symbols });
  return symbols;
}

export function clearYahooProviderCaches(): void {
  quoteMemoryCache.clear();
  profileMemoryCache.clear();
  recsMemoryCache.clear();
}
