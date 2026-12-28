#!/usr/bin/env node
/**
 * BullCase backend benchmark script (zero external dependencies).
 *
 * Usage:
 *   node scripts/benchmark.mjs [--base=http://localhost:3000] [--mode=all|warm|cold|concurrent]
 *                              [--warm-ticker=AAPL] [--cold-tickers=HD,UNH,XOM,CAT,IBM,PG,V]
 *                              [--cold-same=LOW] [--samples=5] [--concurrency=8]
 *                              [--json=path/to/out.json]
 *
 * Notes:
 * - Against `vinext dev` (localhost:3000), numbers include Vite dev-server overhead:
 *   especially HTML SSR routes (/ and /stock/{T}) and any first-hit module transforms.
 * - Be polite to public services: SEC stays well under 10 req/s; samples are small.
 * - Risks view is skipped (requires SEC_USER_AGENT contact email).
 */

import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const stripped = arg.replace(/^--/, "");
    const eq = stripped.indexOf("=");
    return eq === -1 ? [stripped, "true"] : [stripped.slice(0, eq), stripped.slice(eq + 1)];
  }),
);

const BASE = (args.base || "http://localhost:3000").replace(/\/+$/, "");
const MODE = args.mode || "all";
const WARM_TICKER = (args["warm-ticker"] || "AAPL").toUpperCase();
const COLD_TICKERS = (args["cold-tickers"] || "HD,UNH,XOM,CAT,IBM,PG,V")
  .split(",")
  .map((t) => t.trim().toUpperCase())
  .filter(Boolean);
const COLD_SAME_TICKER = (args["cold-same"] || "").trim().toUpperCase();
const COLD_SEARCH = (args["cold-search"] || "honeywell").trim();
const SAMPLES = Math.max(1, Number(args.samples || 5));
const CONCURRENCY = Math.max(5, Math.min(10, Number(args.concurrency || 8)));
const JSON_OUT = args.json || null;
const REQUEST_TIMEOUT_MS = Math.max(5_000, Number(args.timeout || 35_000));

const ANALYSIS_VIEWS = ["overview", "financials", "valuation", "comps", "news", "filings", "full"];
const PRICE_RANGES = ["1d", "1y", "5y", "max"];
const WARM_CONCURRENT_TICKERS = ["AAPL", "KO", "COST", "MSFT", "NFLX", "GOOGL", "AMZN", "META", "NVDA", "JPM"];

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarize(name, results) {
  const durations = results.map((r) => r.ms).sort((a, b) => a - b);
  const appDurs = results.map((r) => r.appMs).filter((v) => v != null).sort((a, b) => a - b);
  const sizes = results.map((r) => r.bytes);
  const errors = results.filter((r) => !r.ok).length;
  const edgeCounts = {};
  for (const r of results) {
    const key = r.edgeCache || "-";
    edgeCounts[key] = (edgeCounts[key] || 0) + 1;
  }
  const edgeSummary = Object.entries(edgeCounts)
    .map(([k, v]) => `${k}:${v}`)
    .join(" ");
  return {
    name,
    n: results.length,
    minMs: durations[0] ?? 0,
    medianMs: percentile(durations, 50),
    p95Ms: percentile(durations, 95),
    maxMs: durations[durations.length - 1] ?? 0,
    appMedianMs: appDurs.length ? percentile(appDurs, 50) : null,
    avgBytes: sizes.length ? Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length) : 0,
    errors,
    edge: edgeSummary,
    notes: results.find((r) => r.note)?.note || "",
  };
}

async function timedFetch(path, { headers = {} } = {}) {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${path}`, {
      headers,
      signal: controller.signal,
    });
    const buf = new Uint8Array(await res.arrayBuffer());
    const ms = performance.now() - started;
    let note = "";
    const ct = res.headers.get("content-type") || "";
    if (ct.includes("application/json")) {
      try {
        const parsed = JSON.parse(new TextDecoder().decode(buf));
        const pending = parsed?.data?.valuation?.peers_pending;
        const cacheMeta = parsed?.meta?.cache;
        const parts = [];
        if (cacheMeta) parts.push(`meta=${cacheMeta}`);
        if (pending) parts.push("peers_pending");
        if (!res.ok && parsed?.detail) parts.push(`err=${String(parsed.detail).slice(0, 40)}`);
        note = parts.join(",");
      } catch {
        // Ignore parse failures in diagnostic note
      }
    }
    const serverTiming = res.headers.get("server-timing");
    const appMatch = serverTiming ? serverTiming.match(/app;dur=([\d.]+)/) : null;
    const appMs = appMatch ? Number(appMatch[1]) : null;
    return {
      ok: res.ok,
      status: res.status,
      ms,
      appMs: Number.isFinite(appMs) ? appMs : null,
      bytes: buf.byteLength,
      edgeCache: res.headers.get("x-bullcase-edge-cache"),
      serverTiming,
      note,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      ms: performance.now() - started,
      bytes: 0,
      edgeCache: null,
      serverTiming: null,
      note: err instanceof Error ? err.message.slice(0, 40) : "fetch error",
    };
  } finally {
    clearTimeout(timer);
  }
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatMs(ms) {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms.toFixed(0)}ms`;
}

function printTable(title, rows) {
  console.log(`\n=== ${title} ===`);
  const header = [
    "Endpoint".padEnd(44),
    "N".padStart(3),
    "Min".padStart(8),
    "Median".padStart(8),
    "p95".padStart(8),
    "AppMed".padStart(7),
    "Size".padStart(10),
    "Err".padStart(4),
    "Edge / Notes",
  ].join(" | ");
  console.log(header);
  console.log("-".repeat(header.length + 12));
  for (const row of rows) {
    const extra = [row.edge !== "-:1" && row.edge !== `-:${row.n}` ? row.edge : "", row.notes]
      .filter(Boolean)
      .join(" | ");
    console.log([
      row.name.padEnd(44),
      String(row.n).padStart(3),
      formatMs(row.minMs).padStart(8),
      formatMs(row.medianMs).padStart(8),
      formatMs(row.p95Ms).padStart(8),
      (row.appMedianMs != null ? formatMs(row.appMedianMs) : "-").padStart(7),
      formatBytes(row.avgBytes).padStart(10),
      String(row.errors).padStart(4),
      extra,
    ].join(" | "));
  }
}

function analysisPath(ticker, view) {
  return view === "full"
    ? `/api/v1/companies/${encodeURIComponent(ticker)}/analysis`
    : `/api/v1/companies/${encodeURIComponent(ticker)}/analysis?view=${view}`;
}

async function runWarm() {
  const rows = [];
  // Prime once so we truly measure repeat warm requests
  await timedFetch(analysisPath(WARM_TICKER, "full"));

  // 1. Analysis views (edge-cached anonymous)
  for (const view of ANALYSIS_VIEWS) {
    const path = analysisPath(WARM_TICKER, view);
    await timedFetch(path); // prime edge cache for this view
    const results = [];
    for (let i = 0; i < SAMPLES; i += 1) {
      results.push(await timedFetch(path));
    }
    rows.push(summarize(`warm-edge analysis?view=${view} (${WARM_TICKER})`, results));
  }

  // 2. Analysis views (app-warm: bypass edge cache via Cookie header to measure Worker + D1 + memory path)
  for (const view of ANALYSIS_VIEWS) {
    const path = analysisPath(WARM_TICKER, view);
    const results = [];
    for (let i = 0; i < SAMPLES; i += 1) {
      results.push(await timedFetch(path, { headers: { Cookie: "bench=1" } }));
    }
    rows.push(summarize(`warm-app  analysis?view=${view} (${WARM_TICKER})`, results));
  }

  // 3. Price history ranges (prime + repeat edge + app)
  for (const range of PRICE_RANGES) {
    const path = `/api/v1/companies/${encodeURIComponent(WARM_TICKER)}/price-history?range=${range}`;
    await timedFetch(path);
    const edgeResults = [];
    const appResults = [];
    for (let i = 0; i < SAMPLES; i += 1) {
      edgeResults.push(await timedFetch(path));
      appResults.push(await timedFetch(path, { headers: { Cookie: "bench=1" } }));
    }
    rows.push(summarize(`warm-edge price-history?range=${range}`, edgeResults));
    rows.push(summarize(`warm-app  price-history?range=${range}`, appResults));
  }

  // 4. Search & Market (repeat)
  await timedFetch("/api/v1/search?q=apple");
  const searchResults = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    searchResults.push(await timedFetch("/api/v1/search?q=apple"));
  }
  rows.push(summarize("warm search?q=apple", searchResults));

  await timedFetch("/api/v1/market");
  const marketResults = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    marketResults.push(await timedFetch("/api/v1/market"));
  }
  rows.push(summarize("warm /api/v1/market", marketResults));

  // 5. HTML pages (includes Vite dev SSR overhead when running against vinext dev)
  await timedFetch("/");
  const homeResults = [];
  for (let i = 0; i < Math.min(3, SAMPLES); i += 1) {
    homeResults.push(await timedFetch("/"));
  }
  rows.push(summarize("warm HTML / [dev SSR overhead]", homeResults));

  await timedFetch(`/stock/${WARM_TICKER}`);
  const stockHtmlResults = [];
  for (let i = 0; i < Math.min(3, SAMPLES); i += 1) {
    stockHtmlResults.push(await timedFetch(`/stock/${WARM_TICKER}`));
  }
  rows.push(summarize(`warm HTML /stock/${WARM_TICKER} [dev SSR overhead]`, stockHtmlResults));

  return rows;
}

async function runCold() {
  const rows = [];
  if (COLD_TICKERS.length < 7) {
    console.warn(`Warning: provided ${COLD_TICKERS.length} cold tickers; 7 recommended for isolated per-view cold tests.`);
  }
  const tickerFor = (idx) => COLD_TICKERS[idx % COLD_TICKERS.length];

  // Test HTML /stock/{T} on an unseen ticker before its analysis is cached
  const htmlTicker = tickerFor(0);
  rows.push(summarize(`cold HTML /stock/${htmlTicker} [dev SSR overhead]`, [
    await timedFetch(`/stock/${encodeURIComponent(htmlTicker)}`),
  ]));

  // Test each analysis view on a distinct unseen ticker so earlier requests don't warm caches
  for (let i = 0; i < ANALYSIS_VIEWS.length; i += 1) {
    const view = ANALYSIS_VIEWS[i];
    const ticker = tickerFor(i);
    const res = await timedFetch(analysisPath(ticker, view));
    rows.push(summarize(`cold analysis?view=${view} (${ticker})`, [res]));
    // Small polite pause between distinct cold tickers to keep SEC rate well under 10 req/s
    await new Promise((r) => setTimeout(r, 250));
  }

  // Test cold price-history ranges on the first cold ticker (independent of analysis cache)
  const phTicker = tickerFor(0);
  for (const range of PRICE_RANGES) {
    const res = await timedFetch(`/api/v1/companies/${encodeURIComponent(phTicker)}/price-history?range=${range}`);
    rows.push(summarize(`cold price-history?range=${range} (${phTicker})`, [res]));
  }

  // Test cold search with a fresh unseen query
  rows.push(summarize(`cold search?q=${COLD_SEARCH}`, [
    await timedFetch(`/api/v1/search?q=${encodeURIComponent(COLD_SEARCH)}`),
  ]));

  // Test /api/v1/market (cold if >60s since last call) and HTML /
  rows.push(summarize("first /api/v1/market", [await timedFetch("/api/v1/market")]));
  rows.push(summarize("first HTML / [dev SSR overhead]", [await timedFetch("/")]));

  return rows;
}

async function runConcurrent() {
  const rows = [];

  // 1. N simultaneous requests for the SAME warm company (app path, bypassing edge cache)
  const sameWarmApp = await Promise.all(
    Array.from({ length: CONCURRENCY }, () =>
      timedFetch(analysisPath(WARM_TICKER, "overview"), { headers: { Cookie: "bench=1" } }),
    ),
  );
  rows.push(summarize(`concurrent x${CONCURRENCY} same warm-app (${WARM_TICKER} ov)`, sameWarmApp));

  // 2. N simultaneous requests for the SAME warm company (edge path)
  const sameWarmEdge = await Promise.all(
    Array.from({ length: CONCURRENCY }, () => timedFetch(analysisPath(WARM_TICKER, "overview"))),
  );
  rows.push(summarize(`concurrent x${CONCURRENCY} same warm-edge (${WARM_TICKER} ov)`, sameWarmEdge));

  // 3. N simultaneous requests for DIFFERENT warm companies (app path)
  const diffTickers = WARM_CONCURRENT_TICKERS.slice(0, CONCURRENCY);
  const diffWarmApp = await Promise.all(
    diffTickers.map((t) => timedFetch(analysisPath(t, "overview"), { headers: { Cookie: "bench=1" } })),
  );
  rows.push(summarize(`concurrent x${CONCURRENCY} diff warm-app (overview)`, diffWarmApp));

  // 4. N simultaneous requests for DIFFERENT warm companies (full analysis, app path)
  const diffWarmFull = await Promise.all(
    diffTickers.map((t) => timedFetch(analysisPath(t, "full"), { headers: { Cookie: "bench=1" } })),
  );
  rows.push(summarize(`concurrent x${CONCURRENCY} diff warm-app (full)`, diffWarmFull));

  // 5. Optional: N simultaneous cold requests for the SAME unseen company (tests coalescing!)
  if (COLD_SAME_TICKER) {
    const sameCold = await Promise.all(
      Array.from({ length: CONCURRENCY }, () => timedFetch(analysisPath(COLD_SAME_TICKER, "overview"))),
    );
    rows.push(summarize(`concurrent x${CONCURRENCY} same COLD (${COLD_SAME_TICKER} ov)`, sameCold));
  }

  return rows;
}

async function main() {
  const startedAll = performance.now();
  console.log(`BullCase Benchmark -> ${BASE} (mode=${MODE}, samples=${SAMPLES}, concurrency=${CONCURRENCY})`);
  console.log("Dev-server note: HTML SSR routes (/ and /stock/{T}) and cold module loads include Vite dev overhead.");
  console.log("App-warm rows pass Cookie: bench=1 to bypass edge cache and measure Worker + D1 + memory latency.\n");

  const report = {
    base: BASE,
    mode: MODE,
    timestamp: new Date().toISOString(),
    sections: {},
  };

  if (MODE === "all" || MODE === "warm") {
    const warmRows = await runWarm();
    report.sections.warm = warmRows;
    printTable("WARM (Repeat Requests)", warmRows);
  }

  if (MODE === "all" || MODE === "cold") {
    const coldRows = await runCold();
    report.sections.cold = coldRows;
    printTable("COLD (First-Ever Loads)", coldRows);
  }

  if (MODE === "all" || MODE === "concurrent") {
    const concurrentRows = await runConcurrent();
    report.sections.concurrent = concurrentRows;
    printTable(`CONCURRENT (${CONCURRENCY} Simultaneous Requests)`, concurrentRows);
  }

  const totalSec = ((performance.now() - startedAll) / 1000).toFixed(1);
  console.log(`\nCompleted in ${totalSec}s.`);

  if (JSON_OUT) {
    writeFileSync(JSON_OUT, JSON.stringify(report, null, 2));
    console.log(`Saved JSON report to ${JSON_OUT}`);
  }
}

main().catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
