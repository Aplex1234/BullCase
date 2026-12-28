import { requestProviderJson } from "./provider-http.ts";
import { DEFAULT_USER_AGENT } from "./sec-client.ts";

const YAHOO_API_BASE = "https://query1.finance.yahoo.com";
const YAHOO_HEADERS: HeadersInit = {
  "User-Agent": DEFAULT_USER_AGENT,
  Accept: "application/json, text/plain, */*",
};

export type YahooScreenerId = "most_actives" | "day_gainers" | "day_losers";

export const yahooClient = {
  getChart<T>(ticker: string, params: URLSearchParams, operation = "price_history", timeoutMs = 8_000) {
    return requestProviderJson<T>({
      provider: "Yahoo Finance",
      operation,
      ticker,
      url: `${YAHOO_API_BASE}/v8/finance/chart/${encodeURIComponent(ticker)}?${params}`,
      headers: YAHOO_HEADERS,
      timeoutMs,
    });
  },
  getSearchQuotes<T>(query: string, quotesCount = 8) {
    const params = new URLSearchParams({
      q: query,
      quotesCount: String(quotesCount),
      newsCount: "0",
      enableFuzzyQuery: "false",
    });
    return requestProviderJson<T>({
      provider: "Yahoo Finance",
      operation: "company_profile",
      ticker: query,
      url: `${YAHOO_API_BASE}/v1/finance/search?${params}`,
      headers: YAHOO_HEADERS,
      timeoutMs: 6_000,
    });
  },
  getRecommendations<T>(ticker: string) {
    return requestProviderJson<T>({
      provider: "Yahoo Finance",
      operation: "peer_recommendations",
      ticker,
      url: `${YAHOO_API_BASE}/v6/finance/recommendationsbysymbol/${encodeURIComponent(ticker)}`,
      headers: YAHOO_HEADERS,
      timeoutMs: 6_000,
    });
  },
  getScreener<T>(scrId: YahooScreenerId, count = 25) {
    const params = new URLSearchParams({
      scrIds: scrId,
      count: String(count),
    });
    return requestProviderJson<T>({
      provider: "Yahoo Finance",
      operation: `screener_${scrId}`,
      url: `${YAHOO_API_BASE}/v1/finance/screener/predefined/saved?${params}`,
      headers: YAHOO_HEADERS,
      timeoutMs: 7_000,
    });
  },
  getCompanyNews<T>(ticker: string) {
    const params = new URLSearchParams({
      q: ticker,
      quotesCount: "0",
      newsCount: "16",
      enableFuzzyQuery: "false",
    });
    return requestProviderJson<T>({
      provider: "Yahoo Finance",
      operation: "company_news",
      ticker,
      url: `${YAHOO_API_BASE}/v1/finance/search?${params}`,
      headers: YAHOO_HEADERS,
      timeoutMs: 7_000,
    });
  },
};
