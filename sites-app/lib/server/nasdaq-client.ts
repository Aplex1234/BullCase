import { ProviderRequestError } from "./provider-errors.ts";
import { requestProviderJson } from "./provider-http.ts";
import { DEFAULT_USER_AGENT } from "./sec-client.ts";

const NASDAQ_API_BASE = "https://api.nasdaq.com/api";
const NASDAQ_TIMEOUT_MS = 1_200;
const NASDAQ_CIRCUIT_BREAKER_MS = 15 * 60 * 1000;
const NASDAQ_CIRCUIT_OPEN_MESSAGE = "Nasdaq requests are paused after a recent timeout";

const NASDAQ_HEADERS: HeadersInit = {
  "User-Agent": DEFAULT_USER_AGENT,
  Accept: "application/json, text/plain, */*",
  Origin: "https://www.nasdaq.com",
  Referer: "https://www.nasdaq.com/",
};

let nasdaqCircuitOpenUntil = 0;

export function isNasdaqCircuitOpen(now = Date.now()): boolean {
  return now < nasdaqCircuitOpenUntil;
}

export function isNasdaqCircuitOpenError(error: unknown): boolean {
  return error instanceof ProviderRequestError
    && error.provider === "Nasdaq"
    && error.message === NASDAQ_CIRCUIT_OPEN_MESSAGE;
}

export function resetNasdaqCircuit(): void {
  nasdaqCircuitOpenUntil = 0;
}

function symbol(ticker: string) {
  return ticker.replaceAll("-", ".");
}

async function get<T>(operation: string, path: string, ticker?: string | null, timeoutMs = NASDAQ_TIMEOUT_MS): Promise<T> {
  if (isNasdaqCircuitOpen()) {
    throw new ProviderRequestError({
      provider: "Nasdaq",
      operation,
      category: "provider_timeout",
      ticker,
      message: NASDAQ_CIRCUIT_OPEN_MESSAGE,
    });
  }
  try {
    return await requestProviderJson<T>({
      provider: "Nasdaq",
      operation,
      ticker,
      url: `${NASDAQ_API_BASE}${path}`,
      headers: NASDAQ_HEADERS,
      timeoutMs,
    });
  } catch (error) {
    if (error instanceof ProviderRequestError && error.category === "provider_timeout") {
      nasdaqCircuitOpenUntil = Date.now() + NASDAQ_CIRCUIT_BREAKER_MS;
    }
    throw error;
  }
}

export const nasdaqClient = {
  getCompanyProfile<T>(ticker: string) {
    return get<T>("company_profile", `/company/${symbol(ticker)}/company-profile`, ticker);
  },
  getAnalystForecast<T>(ticker: string) {
    return get<T>("analyst_forecast", `/analyst/${symbol(ticker)}/earnings-forecast`, ticker);
  },
  getStockUniverse<T>(params: URLSearchParams) {
    return get<T>("stock_screener", `/screener/stocks?${params}`, null, NASDAQ_TIMEOUT_MS);
  },
  getQuoteInfo<T>(ticker: string) {
    return get<T>("quote_info", `/quote/${symbol(ticker)}/info?assetclass=stocks`, ticker);
  },
  getQuoteSummary<T>(ticker: string) {
    return get<T>("quote_summary", `/quote/${symbol(ticker)}/summary?assetclass=stocks`, ticker);
  },
  getHistorical<T>(ticker: string, params: URLSearchParams) {
    return get<T>("price_history", `/quote/${symbol(ticker)}/historical?${params}`, ticker, NASDAQ_TIMEOUT_MS);
  },
  getCompanyNews<T>(ticker: string) {
    const query = encodeURIComponent(`${symbol(ticker)}|stocks`);
    return get<T>("company_news", `/news/topic/articlebysymbol?q=${query}&limit=16&offset=0`, ticker, NASDAQ_TIMEOUT_MS);
  },
};
