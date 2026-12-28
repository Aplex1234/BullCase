import {
  finalizeSecurityCandidate,
  normalizeTicker,
  resolveSecurity,
  resolveSecurityCandidate,
  resolveSecurityFast,
} from "./security-master.ts";
import { extractRiskFactorThemes } from "./risk-factors.ts";
import { extractPeerBusinessContext } from "./peer-selection.ts";
import {
  normalizeCompanyFacts,
  normalizeQuarterlyCompanyFacts,
  type SecCompanyFacts,
} from "./sec-normalizer.ts";
import { FinancialDataUnavailableError } from "./provider-errors.ts";
import { hasSecContact, secClient } from "./sec-client.ts";
import { fetchWikipediaCompanyDescription } from "./wikipedia-client.ts";
import { fetchYahooProfile } from "./yahoo-provider.ts";
import type { CompanyRisk, Filing, FinancialFingerprint, FinancialSource } from "./analysis-types.ts";

export const SEC_RISKS_CONTACT_WARNING = "Set SEC_USER_AGENT to load risk factors from SEC filings.";

const RISK_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const riskCache = new Map<string, { expiresAt: number; risks: CompanyRisk[] }>();
const filingDocumentCache = new Map<string, { expiresAt: number; html: string }>();

async function fetchFilingDocumentUrl(sourceUrl: string) {
  const cached = filingDocumentCache.get(sourceUrl);
  if (cached && cached.expiresAt > Date.now()) return cached.html;
  const html = await secClient.getFilingDocument(sourceUrl);
  filingDocumentCache.set(sourceUrl, { expiresAt: Date.now() + RISK_CACHE_TTL_MS, html });
  return html;
}

export async function fetchPeerFilingContext(filing: Filing | undefined) {
  if (!filing || !hasSecContact()) return "";
  return extractPeerBusinessContext(await fetchFilingDocumentUrl(filing.source_url));
}

function fortyFExhibitUrls(html: string, filingUrl: string) {
  const urls: string[] = [];
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = match[1];
    const label = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    if (!/(?:ex(?:hibit)?\s*)?99(?:[._-]?1)?|annual information form|\baif\b/i.test(`${href} ${label}`)) continue;
    try {
      const url = new URL(href, filingUrl);
      if (url.protocol !== "https:" || !url.hostname.endsWith("sec.gov")) continue;
      if (!urls.includes(url.toString())) urls.push(url.toString());
    } catch {
      // Ignore malformed exhibit links in filing markup.
    }
  }
  return urls.slice(0, 4);
}

async function fetchFilingRisks(filing: Filing): Promise<CompanyRisk[]> {
  if (!hasSecContact()) return [];
  const cached = riskCache.get(filing.source_url);
  if (cached && cached.expiresAt > Date.now()) return cached.risks;

  const primaryHtml = await fetchFilingDocumentUrl(filing.source_url);
  let sourceUrl = filing.source_url;
  let themes = extractRiskFactorThemes(primaryHtml, filing.form, 8);
  if (!themes.length && filing.form === "40-F") {
    for (const exhibitUrl of fortyFExhibitUrls(primaryHtml, filing.source_url)) {
      try {
        const exhibitThemes = extractRiskFactorThemes(await fetchFilingDocumentUrl(exhibitUrl), filing.form, 8);
        if (exhibitThemes.length) {
          themes = exhibitThemes;
          sourceUrl = exhibitUrl;
          break;
        }
      } catch {
        // Continue through the small set of likely Annual Information Form exhibits.
      }
    }
  }
  const item = filing.form === "20-F" ? "Item 3.D" : filing.form === "10-K" ? "Item 1A" : "Risk Factors section";
  if (!themes.length) throw new Error(`No ${item} risk themes could be extracted from ${filing.form}`);
  const risks: CompanyRisk[] = themes.map((theme) => ({
    severity: "filed",
    kind: "filing_theme",
    theme: theme.key,
    title: theme.title,
    detail: theme.summary,
    evidence: theme.evidence,
    item,
    source_url: sourceUrl,
    filing_date: filing.filing_date,
    report_date: filing.report_date,
    accession_number: filing.accession_number,
    form: filing.form,
  }));
  riskCache.set(filing.source_url, { expiresAt: Date.now() + RISK_CACHE_TTL_MS, risks });
  return risks;
}

export async function fetchCompanyRisks(financials: FinancialSource): Promise<CompanyRisk[]> {
  if (!hasSecContact()) return [];
  const latestAnnualFiling = financials.filings.find((filing) => ["10-K", "20-F", "40-F"].includes(filing.form));
  return latestAnnualFiling ? fetchFilingRisks(latestAnnualFiling) : [];
}

export async function fetchFinancialFingerprint(rawTicker: string): Promise<FinancialFingerprint> {
  const ticker = normalizeTicker(rawTicker);
  const identity = await resolveSecurity(ticker);
  const submissions = await secClient.getSubmissions<{ filings?: { recent?: Record<string, string[]> } }>(identity.cik, ticker, 10_000, true);
  const recent = submissions.filings?.recent ?? {};
  const index = (recent.form ?? []).findIndex((form) => ["10-K", "10-Q", "20-F", "40-F"].includes(form));
  if (index < 0) return { accessionNumber: "none", filingDate: null, form: null };
  return {
    accessionNumber: recent.accessionNumber?.[index] ?? "none",
    filingDate: recent.filingDate?.[index] ?? null,
    form: recent.form?.[index] ?? null,
  };
}

export async function fetchPeerFinancialSource(ticker: string): Promise<FinancialSource> {
  const yahooProfilePromise = fetchYahooProfile(ticker).catch(() => null);
  const identity = await resolveSecurityFast(ticker);
  const cik = identity.cik;
  const [facts, yahooProfile] = await Promise.all([
    secClient.getCompanyFacts<SecCompanyFacts>(cik, ticker),
    yahooProfilePromise,
  ]);
  const periods = normalizeCompanyFacts(facts);
  if (periods.length < 3) throw new FinancialDataUnavailableError(ticker);
  const compactPeriods = periods.map((period, index) => {
    const provenance: Record<string, Record<string, string>> = index === periods.length - 1 && period.provenance.cash_and_investments
      ? { cash_and_investments: period.provenance.cash_and_investments }
      : {};
    return { ...period, provenance };
  });
  const companyName = (yahooProfile?.name ?? identity.name).trim();
  const exchange = yahooProfile?.exchange ?? (identity.exchange !== "Unknown" ? identity.exchange : null);
  return {
    profile: {
      cik,
      name: companyName,
      sector: yahooProfile?.sector ?? null,
      industry: yahooProfile?.industry ?? null,
      exchange,
      description: null,
      description_source: "Unavailable",
      description_source_url: `https://www.sec.gov/edgar/browse/?CIK=${cik}&owner=exclude`,
    },
    periods: compactPeriods,
    quarterlyPeriods: [],
    filings: [],
    filingRisks: [],
  };
}

export async function fetchFinancialSource(
  ticker: string,
  includeRisks = true,
  includeDescription = true,
): Promise<FinancialSource> {
  // Start Yahoo profile lookup immediately in parallel with SEC ticker resolution.
  const yahooProfilePromise = fetchYahooProfile(ticker).catch(() => null);
  const { entry: candidate, verified } = await resolveSecurityCandidate(ticker);
  const cik = candidate.cik;

  type SecSubmissionsPayload = {
    name?: string;
    sicDescription?: string;
    exchanges?: string[];
    tickers?: string[];
    filings?: { recent?: Record<string, string[]> };
  };

  // Fetch company facts and submissions concurrently, overlapping Wikipedia with company facts.
  const factsPromise = secClient.getCompanyFacts<SecCompanyFacts>(cik, ticker);
  const submissionsPromise = secClient.getSubmissions<SecSubmissionsPayload>(cik, ticker);

  const identityAndMetaPromise = Promise.all([submissionsPromise, yahooProfilePromise]).then(
    ([submissions, yahooProfile]) => {
      const identity = verified ? candidate : finalizeSecurityCandidate(candidate, submissions);
      const companyName = (yahooProfile?.name ?? submissions.name ?? identity.name).trim();
      const wikiPromise = includeDescription
        ? fetchWikipediaCompanyDescription(
          companyName,
          [submissions.name ?? "", identity.name],
          ticker,
        ).catch(() => null)
        : Promise.resolve(null);
      return { identity, submissions, yahooProfile, companyName, wikiPromise };
    },
  );

  // Await identity validation first so invalid tickers/funds fail cleanly before normalizing facts.
  const [meta, factsResult] = await Promise.all([
    identityAndMetaPromise,
    factsPromise.then(
      (value) => ({ ok: true as const, value }),
      (error) => ({ ok: false as const, error }),
    ),
  ]);
  if (!factsResult.ok) throw factsResult.error;
  const facts = factsResult.value;
  const { identity, submissions, yahooProfile, companyName, wikiPromise } = meta;

  const periods = normalizeCompanyFacts(facts);
  const quarterlyPeriods = normalizeQuarterlyCompanyFacts(facts);
  if (periods.length < 3) throw new FinancialDataUnavailableError(ticker);
  const recent = submissions.filings?.recent ?? {};
  const relevantFilings = (recent.form ?? [])
    .map((form: string, index: number) => ({
      form,
      filing_date: recent.filingDate?.[index] ?? null,
      report_date: recent.reportDate?.[index] ?? null,
      accession_number: recent.accessionNumber?.[index] ?? "",
      source_url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${String(recent.accessionNumber?.[index] ?? "").replaceAll("-", "")}/${recent.primaryDocument?.[index] ?? ""}`,
    }))
    .filter((item: Filing) => ["10-K", "10-Q", "8-K", "20-F", "40-F", "6-K"].includes(item.form));
  const filings = relevantFilings.slice(0, 20);
  const latestAnnualFiling = relevantFilings.find((filing: Filing) => ["10-K", "20-F", "40-F"].includes(filing.form));

  const [filingRisks, wikiDescription] = await Promise.all([
    includeRisks && latestAnnualFiling && hasSecContact()
      ? fetchFilingRisks(latestAnnualFiling).catch(() => [] as CompanyRisk[])
      : Promise.resolve([] as CompanyRisk[]),
    wikiPromise,
  ]);

  const description = wikiDescription?.description ?? null;
  const descriptionSource = wikiDescription ? "Wikipedia" : "Unavailable";
  const descriptionSourceUrl = wikiDescription
    ? wikiDescription.sourceUrl
    : `https://www.sec.gov/edgar/browse/?CIK=${cik}&owner=exclude`;

  const subTickers = (submissions.tickers ?? []).map((item) => normalizeTicker(String(item)));
  const subIndex = subTickers.indexOf(normalizeTicker(ticker));
  const exchange = (subIndex >= 0 ? submissions.exchanges?.[subIndex] : submissions.exchanges?.[0])
    ?? yahooProfile?.exchange
    ?? (identity.exchange !== "Unknown" ? identity.exchange : null);

  return {
    profile: {
      cik,
      name: companyName,
      sector: yahooProfile?.sector ?? null,
      industry: yahooProfile?.industry ?? submissions.sicDescription ?? null,
      exchange,
      description,
      description_source: descriptionSource,
      description_source_url: descriptionSourceUrl,
    },
    periods,
    quarterlyPeriods,
    filings,
    filingRisks,
  };
}
