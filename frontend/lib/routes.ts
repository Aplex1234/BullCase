import type { AnalysisSection } from "./types";

/** URL slugs for each company page. Order is the tab order. */
export const COMPANY_PAGES: Array<{ key: AnalysisSection; slug: string; label: string }> = [
  { key: "overview", slug: "", label: "Overview" },
  { key: "financials", slug: "financials", label: "Financials" },
  { key: "valuation", slug: "valuation", label: "Valuation" },
  { key: "comps", slug: "peers", label: "Peers" },
  { key: "news", slug: "news", label: "News" },
  { key: "filings", slug: "filings", label: "Filings" },
  { key: "risks", slug: "risks", label: "Risks" },
  { key: "research", slug: "ask", label: "Ask AI" },
];

/** Pages that were folded into another one. Old links still land in the right place. */
const MOVED: Record<string, AnalysisSection> = { "price-range": "valuation", earnings: "financials" };

export type AppRoute = { ticker: string | null; page: AnalysisSection };

const TICKER_PATTERN = /^[A-Z][A-Z0-9.-]{0,9}$/;

export function companyPath(ticker: string, page: AnalysisSection = "overview"): string {
  const slug = COMPANY_PAGES.find((item) => item.key === page)?.slug;
  return `/stock/${encodeURIComponent(ticker)}${slug ? `/${slug}` : ""}`;
}

export function parseRoute(pathname: string): AppRoute {
  const [root, rawTicker, slug = ""] = pathname.split("/").filter(Boolean);
  if (root !== "stock" || !rawTicker) return { ticker: null, page: "overview" };
  let ticker: string;
  try {
    ticker = decodeURIComponent(rawTicker).trim().toUpperCase();
  } catch {
    return { ticker: null, page: "overview" };
  }
  if (!TICKER_PATTERN.test(ticker)) return { ticker: null, page: "overview" };
  return { ticker, page: COMPANY_PAGES.find((item) => item.slug === slug)?.key ?? MOVED[slug] ?? "overview" };
}
