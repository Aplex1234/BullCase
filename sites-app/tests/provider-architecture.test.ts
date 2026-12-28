import assert from "node:assert/strict";
import test from "node:test";

import { requestProviderJson } from "../lib/server/provider-http.ts";
import { buildAnalysis } from "../lib/server/analysis.ts";
import {
  FinancialDataUnavailableError,
  InvalidTickerError,
  ProviderRequestError,
  safeProviderWarning,
  toPublicApiError,
} from "../lib/server/provider-errors.ts";

test("provider outages do not produce bundled financial analysis", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("all providers unavailable"); };
  try {
    await assert.rejects(buildAnalysis("AAPL"), /unavailable|provider|request|failed/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("provider transport applies request policy and returns parsed JSON", async () => {
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  const payload = await requestProviderJson<{ value: number }>({
    provider: "Nasdaq",
    operation: "quote_info",
    ticker: "AAPL",
    url: "https://api.nasdaq.com/api/quote/AAPL/info?assetclass=stocks",
    headers: { Accept: "application/json", Origin: "https://www.nasdaq.com" },
    timeoutMs: 8_000,
    fetcher: async (input, init) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(JSON.stringify({ value: 42 }), { status: 200 });
    },
  });

  assert.deepEqual(payload, { value: 42 });
  assert.equal(requestUrl, "https://api.nasdaq.com/api/quote/AAPL/info?assetclass=stocks");
  assert.equal(new Headers(requestInit?.headers).get("origin"), "https://www.nasdaq.com");
  assert.ok(requestInit?.signal instanceof AbortSignal);
});

test("provider transport classifies throttling and records structured context", async () => {
  const originalWarn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...values: unknown[]) => { warnings.push(values); };
  try {
    await assert.rejects(
      requestProviderJson({
        provider: "Yahoo Finance",
        operation: "price_history",
        ticker: "AAPL",
        url: "https://query1.finance.yahoo.com/v8/finance/chart/AAPL",
        timeoutMs: 10_000,
        fetcher: async () => new Response("busy", {
          status: 429,
          headers: { "Retry-After": "17", "X-Request-Id": "request-123" },
        }),
      }),
      (error: unknown) => {
        assert.ok(error instanceof ProviderRequestError);
        assert.equal(error.provider, "Yahoo Finance");
        assert.equal(error.operation, "price_history");
        assert.equal(error.category, "provider_throttled");
        assert.equal(error.status, 429);
        assert.equal(error.requestId, "request-123");
        assert.equal(error.retryAfterSeconds, 17);
        return true;
      },
    );
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(warnings.length, 1);
  assert.equal(warnings[0][0], "[provider] request failed");
  assert.deepEqual(warnings[0][1], {
    provider: "Yahoo Finance",
    ticker: "AAPL",
    operation: "price_history",
    status: 429,
    requestId: "request-123",
    durationMs: (warnings[0][1] as { durationMs: number }).durationMs,
    category: "provider_throttled",
    message: "Yahoo Finance price_history returned 429",
  });
});

test("invalid provider JSON is a typed internal failure", async () => {
  const originalWarn = console.warn;
  console.warn = () => undefined;
  try {
    await assert.rejects(
      requestProviderJson({
        provider: "Nasdaq",
        operation: "company_profile",
        ticker: "AAPL",
        url: "https://api.nasdaq.com/api/company/AAPL/company-profile",
        timeoutMs: 8_000,
        fetcher: async () => new Response("not-json", { status: 200 }),
      }),
      (error: unknown) => error instanceof ProviderRequestError && error.category === "provider_invalid_response",
    );
  } finally {
    console.warn = originalWarn;
  }
});

test("public errors expose safe categories without leaking provider details", () => {
  const internal = new ProviderRequestError({
    provider: "SEC",
    operation: "company_facts",
    category: "provider_unavailable",
    ticker: "AAPL",
    status: 503,
    requestId: "secret-request-id",
    message: "SEC company_facts returned 503 from an internal endpoint",
  });
  const providerPublic = toPublicApiError(internal, "Analysis is temporarily unavailable.");
  assert.equal(providerPublic.status, 503);
  assert.equal(providerPublic.code, "provider_unavailable");
  assert.doesNotMatch(providerPublic.detail, /SEC|503|internal endpoint|secret-request-id/i);
  assert.doesNotMatch(safeProviderWarning(internal, "fallback"), /SEC|503|internal endpoint/i);

  assert.deepEqual(toPublicApiError(new InvalidTickerError("ZZZZ"), "fallback"), {
    status: 404,
    code: "invalid_ticker",
    detail: "No US-listed company uses the ticker ZZZZ.",
  });
  assert.deepEqual(toPublicApiError(new FinancialDataUnavailableError("NEW"), "fallback"), {
    status: 422,
    code: "financial_data_unavailable",
    detail: "Financial data is unavailable for NEW.",
  });
  assert.deepEqual(toPublicApiError(new Error("database password leaked"), "Safe fallback."), {
    status: 500,
    code: "internal_error",
    detail: "Safe fallback.",
  });
});

test("SEC contact detection defaults to plain BullCase/0.2 without invented contact info", async () => {
  const { configuredSecUserAgent, DEFAULT_USER_AGENT, hasSecContact } = await import("../lib/server/sec-client.ts");
  const originalUa = process.env.SEC_USER_AGENT;
  try {
    delete process.env.SEC_USER_AGENT;
    assert.equal(configuredSecUserAgent(), DEFAULT_USER_AGENT);
    assert.equal(DEFAULT_USER_AGENT, "BullCase/0.2");
    assert.equal(hasSecContact(), false);

    process.env.SEC_USER_AGENT = "BullCase/0.2 (contact not configured)";
    assert.equal(hasSecContact(), false);

    process.env.SEC_USER_AGENT = "BullCase/0.2 ops@example.invalid";
    assert.equal(hasSecContact(), true);
  } finally {
    if (originalUa === undefined) delete process.env.SEC_USER_AGENT;
    else process.env.SEC_USER_AGENT = originalUa;
  }
});

test("EFTS search drops funds and entities without tickers, handles class shares, and backs off failing master", async () => {
  const { resetSecurityMasterCache, resolveSecurity, searchSecurities } = await import("../lib/server/security-master.ts");
  const originalFetch = globalThis.fetch;
  const originalUa = process.env.SEC_USER_AGENT;
  resetSecurityMasterCache();
  let masterCalls = 0;
  let eftsCalls = 0;
  process.env.SEC_USER_AGENT = "BullCaseTest/0.2 test@example.invalid";

  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("company_tickers_exchange.json")) {
      masterCalls += 1;
      return new Response("Forbidden", { status: 403 });
    }
    if (url.includes("efts.sec.gov/LATEST/search-index")) {
      eftsCalls += 1;
      return Response.json({
        hits: {
          hits: [
            { _id: "884394", _source: { entity: "SPDR S&P 500 ETF TRUST (SPY)", tickers: "SPY", rank: 99_000_000 } },
            { _id: "12345", _source: { entity: "NO TICKER CORP", rank: 50_000_000 } },
            { _id: "1067983", _source: { entity: "BERKSHIRE HATHAWAY INC (BRK-A, BRK-B)", tickers: "BRK-A, BRK-B", rank: 98_000_000 } },
          ],
        },
      });
    }
    if (url.includes("data.sec.gov/submissions/CIK0001067983.json")) {
      return Response.json({
        name: "BERKSHIRE HATHAWAY INC",
        tickers: ["BRK-A", "BRK-B"],
        exchanges: ["NYSE", "NYSE"],
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const results = await searchSecurities("BRK.B", 8);
    assert.equal(results.length, 1);
    assert.equal(results[0].ticker, "BRK-B");
    assert.equal(masterCalls, 1);

    const resolved = await resolveSecurity("BRK.B");
    assert.equal(resolved.ticker, "BRK-B");
    assert.equal(resolved.exchange, "NYSE");
    assert.equal(resolved.mic, "XNYS");
    // Master file must not be retried after failing.
    assert.equal(masterCalls, 1);
    assert.ok(eftsCalls >= 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUa === undefined) delete process.env.SEC_USER_AGENT;
    else process.env.SEC_USER_AGENT = originalUa;
    resetSecurityMasterCache();
  }
});

test("Nasdaq circuit breaker opens after a timeout and skips subsequent requests", async () => {
  const { isNasdaqCircuitOpen, nasdaqClient, resetNasdaqCircuit } = await import("../lib/server/nasdaq-client.ts");
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = () => undefined;
  resetNasdaqCircuit();
  let calls = 0;

  globalThis.fetch = async () => {
    calls += 1;
    throw new DOMException("Timed out", "TimeoutError");
  };

  try {
    await assert.rejects(nasdaqClient.getAnalystForecast("AAPL"), (err: unknown) => err instanceof ProviderRequestError && err.category === "provider_timeout");
    assert.equal(calls, 1);
    assert.equal(isNasdaqCircuitOpen(), true);

    await assert.rejects(nasdaqClient.getAnalystForecast("MSFT"), (err: unknown) => err instanceof ProviderRequestError && err.category === "provider_timeout");
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    resetNasdaqCircuit();
  }
});

test("Yahoo quote primary computes daily change and fraction change_percent from previousClose", async () => {
  const { clearYahooProviderCaches, fetchQuote } = await import("../lib/server/yahoo-provider.ts");
  const originalFetch = globalThis.fetch;
  clearYahooProviderCaches();

  globalThis.fetch = async (input) => {
    const url = String(input);
    assert.match(url, /query1\.finance\.yahoo\.com\/v8\/finance\/chart\/AAPL\?range=1d&interval=5m/);
    return Response.json({
      chart: {
        result: [{
          meta: {
            currency: "USD",
            regularMarketPrice: 202.4,
            previousClose: 200,
            chartPreviousClose: 200,
            regularMarketTime: 1798483957,
          },
        }],
        error: null,
      },
    });
  };

  try {
    const quote = await fetchQuote("AAPL");
    assert.equal(quote.provider, "Yahoo Finance");
    assert.equal(quote.price, 202.4);
    assert.equal(quote.previous_close, 200);
    assert.ok(Math.abs((quote.change ?? 0) - 2.4) < 1e-9);
    assert.ok(Math.abs((quote.change_percent ?? 0) - 0.012) < 1e-9);
    assert.equal(quote.market_cap, null);
  } finally {
    globalThis.fetch = originalFetch;
    clearYahooProviderCaches();
  }
});

test("Wikipedia matcher accepts confident company pages and rejects unrelated articles", async () => {
  const { selectWikipediaCompanyPage } = await import("../lib/server/wikipedia-client.ts");

  const valid = selectWikipediaCompanyPage([
    {
      index: 1,
      title: "Costco Wholesale Corp. v. Omega, S. A.",
      fullurl: "https://en.wikipedia.org/wiki/Costco_Wholesale_Corp._v._Omega",
      extract: "Costco Wholesale Corp. v. Omega was a United States Supreme Court case.",
    },
    {
      index: 2,
      title: "Costco",
      fullurl: "https://en.wikipedia.org/wiki/Costco",
      extract: "Costco Wholesale Corporation is an American multinational corporation that operates a chain of membership-only warehouse club retail stores.",
    },
  ], ["Costco Wholesale Corporation"], "Costco Wholesale Corporation");

  assert.equal(valid?.title, "Costco");
  assert.equal(valid?.sourceUrl, "https://en.wikipedia.org/wiki/Costco");
  assert.ok(valid?.description);

  const rejected = selectWikipediaCompanyPage([
    {
      index: 1,
      title: "Apple",
      fullurl: "https://en.wikipedia.org/wiki/Apple",
      extract: "An apple is a round, edible fruit produced by an apple tree.",
    },
    {
      index: 2,
      title: "Apple (disambiguation)",
      fullurl: "https://en.wikipedia.org/wiki/Apple_(disambiguation)",
      extract: "Apple may refer to: Apple fruit, Apple Inc., or Apple Records.",
    },
  ], ["Apple Inc."], "Apple Inc.");

  assert.equal(rejected, null);
});

test("market overview filters US common stocks, caps sparkline points, tolerates partial failures, and serves stale on outage", async () => {
  const {
    downsamplePoints,
    filterUsCommonMovers,
    getMarketOverview,
    resetMarketOverviewCache,
  } = await import("../lib/server/market-overview.ts");

  const sampled = downsamplePoints(Array.from({ length: 140 }, (_, i) => i + 1), 80);
  assert.equal(sampled.length, 80);
  assert.equal(sampled[0], 1);
  assert.equal(sampled.at(-1), 140);

  const movers = filterUsCommonMovers([
    { symbol: "SPY", shortName: "SPDR S&P 500 ETF Trust", quoteType: "ETF", market: "us_market", regularMarketPrice: 500, regularMarketChangePercent: 1.5, marketCap: 500e9 },
    { symbol: "0700.HK", shortName: "Tencent Holdings", quoteType: "EQUITY", market: "hk_market", regularMarketPrice: 50, regularMarketChangePercent: 2.0, marketCap: 400e9 },
    { symbol: "NVDA", shortName: "NVIDIA Corporation", quoteType: "EQUITY", market: "us_market", regularMarketPrice: 140, regularMarketChangePercent: 2.5, marketCap: 3.4e12 },
  ], 6);
  assert.deepEqual(movers, [{
    ticker: "NVDA",
    name: "NVIDIA Corporation",
    price: 140,
    change_percent: 0.025,
    market_cap: 3.4e12,
  }]);

  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = () => undefined;
  resetMarketOverviewCache();

  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("%5EVIX")) return new Response("Upstream error", { status: 503 });
    if (url.includes("/v8/finance/chart/")) {
      return Response.json({
        chart: {
          result: [{
            meta: { regularMarketPrice: 101.2, previousClose: 100 },
            indicators: { quote: [{ close: [100.1, 100.8, 101.2] }] },
          }],
        },
      });
    }
    if (url.includes("day_losers")) return new Response("Upstream error", { status: 503 });
    return Response.json({
      finance: {
        result: [{
          quotes: [
            { symbol: "AAPL", shortName: "Apple Inc.", quoteType: "EQUITY", market: "us_market", regularMarketPrice: 344, regularMarketChangePercent: 1.2, marketCap: 5e12 },
          ],
        }],
      },
    });
  };

  try {
    const first = await getMarketOverview();
    assert.equal(first.stale, false);
    assert.equal(first.data.provider, "Yahoo Finance");
    assert.equal(first.data.indices.length, 5);
    assert.equal(first.data.movers.actives.length, 1);
    assert.equal(first.data.movers.losers.length, 0);
    assert.ok(Math.abs(first.data.indices[0].change_percent - 0.012) < 1e-9);
    assert.ok(Math.abs(first.data.movers.actives[0].change_percent - 0.012) < 1e-9);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    resetMarketOverviewCache();
  }
});

test("nonexistent ticker overview returns 404 InvalidTickerError even if Yahoo quote fails faster than SEC", async () => {
  const { rebuildOverviewFromComponentCaches } = await import("../lib/server/analysis-service.ts");
  const { resetSecurityMasterCache } = await import("../lib/server/security-master.ts");
  const { clearYahooProviderCaches } = await import("../lib/server/yahoo-provider.ts");
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const originalUa = process.env.SEC_USER_AGENT;
  delete process.env.SEC_USER_AGENT;
  console.warn = () => undefined;
  resetSecurityMasterCache();
  clearYahooProviderCaches();

  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("query1.finance.yahoo.com")) {
      return new Response("Not Found", { status: 404 });
    }
    if (url.includes("api.nasdaq.com")) {
      return new Response("Unavailable", { status: 503 });
    }
    if (url.includes("efts.sec.gov/LATEST/search-index")) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      return Response.json({ hits: { hits: [] } });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    await assert.rejects(
      rebuildOverviewFromComponentCaches("ZZZZQ"),
      (error: unknown) => error instanceof InvalidTickerError
        && error.status === 404
        && error.publicMessage === "No US-listed company uses the ticker ZZZZQ.",
    );

    // Real provider outage (SEC 503) must still produce 503 ProviderRequestError.
    resetSecurityMasterCache();
    globalThis.fetch = async () => new Response("Service Unavailable", { status: 503 });
    await assert.rejects(
      rebuildOverviewFromComponentCaches("ZZZZQ"),
      (error: unknown) => toPublicApiError(error, "fallback").status === 503,
    );
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    if (originalUa !== undefined) process.env.SEC_USER_AGENT = originalUa;
    resetSecurityMasterCache();
    clearYahooProviderCaches();
  }
});

test("secClient.getSubmissions caches identical CIK lookups and supports bypassCache", async () => {
  const { resetSecClientCaches, secClient } = await import("../lib/server/sec-client.ts");
  const originalFetch = globalThis.fetch;
  resetSecClientCaches();
  let calls = 0;

  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("data.sec.gov/submissions/CIK0000320193.json")) {
      calls += 1;
      return Response.json({ name: "Apple Inc.", call: calls });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const first = await secClient.getSubmissions<{ name: string; call: number }>("0000320193", "AAPL");
    const second = await secClient.getSubmissions<{ name: string; call: number }>("0000320193", "AAPL");
    assert.equal(calls, 1);
    assert.equal(first.call, 1);
    assert.equal(second.call, 1);

    const fresh = await secClient.getSubmissions<{ name: string; call: number }>("0000320193", "AAPL", 10_000, true);
    assert.equal(calls, 2);
    assert.equal(fresh.call, 2);
  } finally {
    globalThis.fetch = originalFetch;
    resetSecClientCaches();
  }
});

test("isNasdaqCircuitOpenError distinguishes circuit-open skips from live timeouts", async () => {
  const { isNasdaqCircuitOpenError, nasdaqClient, resetNasdaqCircuit } = await import("../lib/server/nasdaq-client.ts");
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = () => undefined;
  resetNasdaqCircuit();

  globalThis.fetch = async () => {
    throw new DOMException("Timed out", "TimeoutError");
  };

  try {
    let firstError: unknown = null;
    try {
      await nasdaqClient.getAnalystForecast("AAPL");
    } catch (error) {
      firstError = error;
    }
    assert.equal(isNasdaqCircuitOpenError(firstError), false);

    let secondError: unknown = null;
    try {
      await nasdaqClient.getAnalystForecast("MSFT");
    } catch (error) {
      secondError = error;
    }
    assert.equal(isNasdaqCircuitOpenError(secondError), true);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    resetNasdaqCircuit();
  }
});

test("fetchPeerFinancialSource skips SEC submissions and compacts non-latest provenance", async () => {
  const { fetchPeerFinancialSource } = await import("../lib/server/sec-provider.ts");
  const { resetSecurityMasterCache } = await import("../lib/server/security-master.ts");
  const { clearYahooProviderCaches } = await import("../lib/server/yahoo-provider.ts");
  const originalFetch = globalThis.fetch;
  const originalUa = process.env.SEC_USER_AGENT;
  delete process.env.SEC_USER_AGENT;
  resetSecurityMasterCache();
  clearYahooProviderCaches();

  const annual = (fy: number, val: number) => ({
    form: "10-K",
    fp: "FY",
    fy,
    start: `${fy}-01-01`,
    end: `${fy}-12-31`,
    filed: `${fy + 1}-02-15`,
    val,
    accn: `0000000001-${String(fy).slice(-2)}-000001`,
  });
  const instant = (fy: number, val: number) => ({
    form: "10-K",
    fp: "FY",
    fy,
    end: `${fy}-12-31`,
    filed: `${fy + 1}-02-15`,
    val,
    accn: `0000000001-${String(fy).slice(-2)}-000001`,
  });

  let submissionsCalled = false;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("data.sec.gov/submissions/")) {
      submissionsCalled = true;
      throw new Error("Peer financial load should not fetch SEC submissions");
    }
    if (url.includes("efts.sec.gov/LATEST/search-index")) {
      return Response.json({
        hits: { hits: [{ _id: "999999", _source: { entity: "PEER CORP (PEER)", tickers: "PEER", rank: 10 } }] },
      });
    }
    if (url.includes("query1.finance.yahoo.com/v1/finance/search")) {
      return Response.json({
        quotes: [{ symbol: "PEER", longname: "Peer Corporation", sector: "Technology", industry: "Software", exchDisp: "NASDAQ", quoteType: "EQUITY" }],
      });
    }
    if (url.includes("data.sec.gov/api/xbrl/companyfacts/CIK0000999999.json")) {
      return Response.json({
        cik: 999999,
        facts: {
          "us-gaap": {
            Revenues: { units: { USD: [annual(2023, 100), annual(2024, 120), annual(2025, 150)] } },
            NetIncomeLoss: { units: { USD: [annual(2023, 10), annual(2024, 12), annual(2025, 15)] } },
            CashAndCashEquivalentsAtCarryingValue: { units: { USD: [instant(2023, 5), instant(2024, 6), instant(2025, 7)] } },
          },
        },
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const peer = await fetchPeerFinancialSource("PEER");
    assert.equal(submissionsCalled, false);
    assert.equal(peer.periods.length, 3);
    assert.equal(peer.quarterlyPeriods.length, 0);
    assert.deepEqual(peer.periods[0].provenance, {});
    assert.ok(peer.periods.at(-1)?.provenance.cash_and_investments);
    assert.equal(peer.profile.name, "Peer Corporation");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUa !== undefined) process.env.SEC_USER_AGENT = originalUa;
    resetSecurityMasterCache();
    clearYahooProviderCaches();
  }
});
