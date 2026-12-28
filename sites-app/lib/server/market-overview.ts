import { isOperatingCommonStock } from "./nasdaq-provider.ts";
import { ProviderRequestError } from "./provider-errors.ts";
import { normalizeTicker } from "./security-master.ts";
import { yahooClient, type YahooScreenerId } from "./yahoo-client.ts";

export type MarketIndex = {
  symbol: string;
  name: string;
  price: number;
  change: number;
  change_percent: number;
  points: number[];
};

export type MarketMover = {
  ticker: string;
  name: string;
  price: number;
  change_percent: number;
  market_cap: number | null;
};

export type MarketOverview = {
  indices: MarketIndex[];
  movers: {
    actives: MarketMover[];
    gainers: MarketMover[];
    losers: MarketMover[];
  };
  as_of: string;
  provider: "Yahoo Finance";
};

type YahooIndexChartResponse = {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        previousClose?: number;
        chartPreviousClose?: number;
        regularMarketChangePercent?: number;
      };
      indicators?: {
        quote?: Array<{
          close?: Array<number | null>;
        }>;
      };
    }>;
  };
};

type YahooScreenerQuote = {
  symbol?: string;
  shortName?: string;
  longName?: string;
  displayName?: string;
  quoteType?: string;
  exchange?: string;
  market?: string;
  regularMarketPrice?: number;
  regularMarketChangePercent?: number;
  marketCap?: number;
};

type YahooScreenerResponse = {
  finance?: {
    result?: Array<{
      quotes?: YahooScreenerQuote[];
    }>;
  };
};

const MARKET_CACHE_TTL_MS = 60 * 1000;
const MAX_SPARKLINE_POINTS = 80;
const MAX_MOVERS_PER_LIST = 6;

const MARKET_INDICES: ReadonlyArray<{ symbol: string; name: string }> = [
  { symbol: "^GSPC", name: "S&P 500" },
  { symbol: "^IXIC", name: "Nasdaq Composite" },
  { symbol: "^DJI", name: "Dow" },
  { symbol: "^RUT", name: "Russell 2000" },
  { symbol: "^TNX", name: "10Y Treasury" },
  { symbol: "^VIX", name: "VIX" },
];

const US_EXCHANGES = new Set(["NMS", "NGM", "NCM", "NYQ", "ASE", "BTS", "PCX", "NASDAQ", "NYSE", "AMEX", "BATS"]);
const NON_STOCK_NAME_PATTERN = /\b(?:ETF|ETN|EXCHANGE[- ]TRADED|INDEX FUND|MUTUAL FUND|TRUST|CLOSED[- ]END|WARRANT|RIGHTS?|UNITS?|PREFERRED)\b/i;

let marketCache: { data: MarketOverview; expiresAt: number } | null = null;
let inFlightRefresh: Promise<MarketOverview> | null = null;

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function finitePositive(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export function downsamplePoints(values: number[], maxPoints = MAX_SPARKLINE_POINTS): number[] {
  if (values.length <= maxPoints) return values;
  if (maxPoints <= 1) return values.slice(-1);
  const result: number[] = [];
  const step = (values.length - 1) / (maxPoints - 1);
  for (let index = 0; index < maxPoints; index += 1) {
    const sourceIndex = index === maxPoints - 1 ? values.length - 1 : Math.round(index * step);
    result.push(values[sourceIndex]);
  }
  return result;
}

async function fetchIndexTile(symbol: string, name: string): Promise<MarketIndex> {
  const params = new URLSearchParams({ range: "1d", interval: "5m" });
  const payload = await yahooClient.getChart<YahooIndexChartResponse>(symbol, params, "market_index", 6_000);
  const result = payload.chart?.result?.[0];
  const meta = result?.meta;
  const rawCloses = (result?.indicators?.quote?.[0]?.close ?? [])
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const price = finiteNumber(meta?.regularMarketPrice) ?? rawCloses.at(-1) ?? null;
  if (price == null) {
    throw new Error(`No usable price returned for ${symbol}`);
  }
  const previousClose = finitePositive(meta?.previousClose) ?? finitePositive(meta?.chartPreviousClose);
  const rawPct = finiteNumber(meta?.regularMarketChangePercent);
  const changePercent = previousClose != null
    ? (price - previousClose) / previousClose
    : rawPct != null
      ? rawPct / 100
      : 0;
  const change = previousClose != null
    ? price - previousClose
    : changePercent !== 0 && (1 + changePercent) !== 0
      ? price - price / (1 + changePercent)
      : 0;

  return {
    symbol,
    name,
    price,
    change,
    change_percent: changePercent,
    points: downsamplePoints(rawCloses, MAX_SPARKLINE_POINTS),
  };
}

export function filterUsCommonMovers(quotes: YahooScreenerQuote[], limit = MAX_MOVERS_PER_LIST): MarketMover[] {
  const seen = new Set<string>();
  const movers: MarketMover[] = [];

  for (const row of quotes) {
    if (row.quoteType?.toUpperCase() !== "EQUITY") continue;
    const rawSymbol = String(row.symbol ?? "").trim().toUpperCase();
    if (!/^[A-Z]{1,5}(?:-[A-Z])?$/.test(rawSymbol)) continue;

    const exchange = String(row.exchange ?? "").trim().toUpperCase();
    const isUsMarket = row.market === "us_market" || (exchange !== "" && US_EXCHANGES.has(exchange));
    if (!isUsMarket) continue;

    const name = String(row.shortName ?? row.longName ?? row.displayName ?? rawSymbol).trim();
    if (!name || !isOperatingCommonStock(name) || NON_STOCK_NAME_PATTERN.test(name)) continue;

    const price = finitePositive(row.regularMarketPrice);
    const pctPoints = finiteNumber(row.regularMarketChangePercent);
    if (price == null || pctPoints == null) continue;

    const ticker = normalizeTicker(rawSymbol);
    if (seen.has(ticker)) continue;
    seen.add(ticker);

    movers.push({
      ticker,
      name,
      price,
      change_percent: pctPoints / 100,
      market_cap: finitePositive(row.marketCap),
    });

    if (movers.length >= limit) break;
  }

  return movers;
}

async function fetchMoverList(scrId: YahooScreenerId): Promise<MarketMover[]> {
  const payload = await yahooClient.getScreener<YahooScreenerResponse>(scrId, 25);
  return filterUsCommonMovers(payload.finance?.result?.[0]?.quotes ?? [], MAX_MOVERS_PER_LIST);
}

async function fetchLiveMarketOverview(): Promise<MarketOverview> {
  const [indexResults, activesResult, gainersResult, losersResult] = await Promise.all([
    Promise.allSettled(MARKET_INDICES.map((entry) => fetchIndexTile(entry.symbol, entry.name))),
    fetchMoverList("most_actives").then(
      (value) => ({ ok: true as const, value }),
      () => ({ ok: false as const, value: [] as MarketMover[] }),
    ),
    fetchMoverList("day_gainers").then(
      (value) => ({ ok: true as const, value }),
      () => ({ ok: false as const, value: [] as MarketMover[] }),
    ),
    fetchMoverList("day_losers").then(
      (value) => ({ ok: true as const, value }),
      () => ({ ok: false as const, value: [] as MarketMover[] }),
    ),
  ]);

  const indices = indexResults
    .filter((result): result is PromiseFulfilledResult<MarketIndex> => result.status === "fulfilled")
    .map((result) => result.value);

  const anySuccess = indices.length > 0 || activesResult.ok || gainersResult.ok || losersResult.ok;
  if (!anySuccess) {
    throw new ProviderRequestError({
      provider: "Yahoo Finance",
      operation: "market_overview",
      category: "provider_unavailable",
      message: "Yahoo Finance market overview sources are unavailable",
    });
  }

  return {
    indices,
    movers: {
      actives: activesResult.value,
      gainers: gainersResult.value,
      losers: losersResult.value,
    },
    as_of: new Date().toISOString(),
    provider: "Yahoo Finance",
  };
}

export async function getMarketOverview(): Promise<{ data: MarketOverview; stale: boolean }> {
  const now = Date.now();
  if (marketCache && marketCache.expiresAt > now) {
    return { data: marketCache.data, stale: false };
  }

  if (!inFlightRefresh) {
    inFlightRefresh = fetchLiveMarketOverview()
      .then((data) => {
        marketCache = { data, expiresAt: Date.now() + MARKET_CACHE_TTL_MS };
        return data;
      })
      .finally(() => {
        inFlightRefresh = null;
      });
  }

  try {
    const data = await inFlightRefresh;
    return { data, stale: false };
  } catch (error) {
    if (marketCache) {
      return { data: marketCache.data, stale: true };
    }
    throw error;
  }
}

export function resetMarketOverviewCache(): void {
  marketCache = null;
  inFlightRefresh = null;
}
