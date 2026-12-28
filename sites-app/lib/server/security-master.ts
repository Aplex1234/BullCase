import { getCacheDatabase } from "./cache-database.ts";
import { InvalidTickerError } from "./provider-errors.ts";
import { configuredSecUserAgent, hasSecContact, resetSecClientCaches, secClient } from "./sec-client.ts";

export type SecuritySearchResult = {
  issuer_id: string;
  security_id: string;
  listing_id: string;
  ticker: string;
  name: string;
  cik: string;
  exchange: string;
  mic: string;
  security_type: "Equity";
  coverage: "SEC filer";
};

type ExchangePayload = { fields?: unknown; data?: unknown };

type EftsHit = {
  _id?: string;
  _score?: number;
  _source?: {
    entity?: string;
    tickers?: string;
    rank?: number;
  };
};

type EftsPayload = {
  hits?: {
    hits?: EftsHit[];
  };
};

type SecSubmissionsIdentity = {
  name?: string;
  tickers?: string[];
  exchanges?: string[];
  entityType?: string;
};

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MASTER_BACKOFF_MS = 15 * 60 * 1000;
const EFTS_SEARCH_TTL_MS = 15 * 60 * 1000;
const MAX_SEARCH_CACHE_ENTRIES = 256;
const MAX_RESOLVED_CACHE_ENTRIES = 512;

const EXCHANGE_MIC: Record<string, string> = {
  NASDAQ: "XNAS",
  NYSE: "XNYS",
  "NYSE AMERICAN": "XASE",
  "NYSE ARCA": "ARCX",
  CBOE: "BATS",
  OTC: "OTCM",
};

const COMPANY_LEGAL_SUFFIXES = new Set([
  "AG", "CO", "COMPANY", "CORP", "CORPORATION", "INC", "INCORPORATED",
  "LIMITED", "LLC", "LLP", "LP", "LTD", "NV", "PBC", "PLC", "SA", "SE",
]);

const FUND_ENTITY_PATTERN = /\b(?:ETF|ETN|EXCHANGE[- ]TRADED|INDEX FUND|MUTUAL FUND|CLOSED[- ]END|UNIT INVESTMENT TRUST|INVESTMENT TRUST|INCOME FUND|BOND FUND|MUNICIPAL FUND|EQUITY FUND|BALANCED FUND|GROWTH FUND|VALUE FUND|TARGET RETIREMENT|MONEY MARKET|GRANTOR TRUST|ROYALTY TRUST|SPDR|ISHARES|PROSHARES|DIREXION|POWERSHARES|WISDOMTREE|FIRST TRUST|VANECK|INVESCO QQQ|SCHWAB STRATEGIC|SELECT SECTOR|ULTRASHORT|ULTRAPRO|ADVISORSHARES|GLOBAL X|ARK ETF)\b/i;

const NON_COMMON_TICKER_SUFFIX = /^[A-Z0-9]+-(?:P[A-Z0-9]*|W[A-Z0-9]*|U|R|WS)$/;

let cachedMaster: { expiresAt: number; entries: SecuritySearchResult[] } | null = null;
let masterBlocked: { until: number; userAgent: string } | null = null;
const eftsSearchCache = new Map<string, { expiresAt: number; entries: RankedEftsEntry[] }>();
const resolvedTickerCache = new Map<string, { expiresAt: number; entry: SecuritySearchResult }>();

type RankedEftsEntry = {
  entry: SecuritySearchResult;
  entityRank: number;
};

export function normalizeTicker(value: string): string {
  return value.trim().toUpperCase().replace(/[./\s]+/g, "-");
}

function identifierToken(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
}

function baseCompanyName(value: string): string {
  const tokens = value.toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  while (tokens.length > 1 && COMPANY_LEGAL_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(" ");
}

function cleanEftsEntityName(rawEntity: string): string {
  return rawEntity
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/\s*\/\s*(?:NEW|DE|MD|NV|VA|TX|WA|OH|FL|CA|PA|IL|CO|MN|CT|NJ|MA|NC|GA|MI|UT|AZ|OR|WI|IN|TN|MO|SC|AL|LA|KY|OK|IA|KS|AR|MS|NE|ID|HI|ME|NH|RI|MT|SD|ND|WY|VT|AK|DC|BD|FI|CN)\/?\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isFundEntity(name: string): boolean {
  return FUND_ENTITY_PATTERN.test(name);
}

function securityIdentity(
  cik: number | string,
  name: string,
  ticker: string,
  exchange: string,
  coverage: SecuritySearchResult["coverage"] = "SEC filer",
): SecuritySearchResult {
  const normalizedCik = String(cik).padStart(10, "0");
  const normalizedTicker = normalizeTicker(ticker);
  const normalizedExchange = exchange.trim() || "Unknown";
  const mic = EXCHANGE_MIC[normalizedExchange.toUpperCase()] ?? (identifierToken(normalizedExchange) || "unknown");
  const tickerToken = identifierToken(normalizedTicker);
  return {
    issuer_id: `sec-cik:${normalizedCik}`,
    security_id: `sec-cik:${normalizedCik}:equity:${tickerToken}`,
    listing_id: `listing:${mic.toLowerCase()}:${tickerToken}`,
    ticker: normalizedTicker,
    name: name.trim(),
    cik: normalizedCik,
    exchange: normalizedExchange,
    mic,
    security_type: "Equity",
    coverage,
  };
}

export function parseSecurityMaster(payload: ExchangePayload): SecuritySearchResult[] {
  if (!Array.isArray(payload.fields) || !Array.isArray(payload.data)) return [];
  const fields = payload.fields.map(String);
  const indexes = Object.fromEntries(fields.map((field, index) => [field, index]));
  if (["cik", "name", "ticker", "exchange"].some((field) => indexes[field] == null)) return [];

  return payload.data.flatMap((rawRow) => {
    if (!Array.isArray(rawRow) || rawRow.length < fields.length) return [];
    const name = String(rawRow[indexes.name] ?? "").trim();
    const ticker = String(rawRow[indexes.ticker] ?? "").trim();
    if (!ticker || !name || isFundEntity(name)) return [];
    return [
      securityIdentity(
        String(rawRow[indexes.cik]),
        name,
        ticker,
        String(rawRow[indexes.exchange] ?? "Unknown"),
      ),
    ];
  });
}

function matchRankFor(entry: SecuritySearchResult, query: string): number | null {
  const needle = query.trim().toUpperCase();
  const normalizedNeedleWords = needle.replace(/[^A-Z0-9]+/g, " ").trim();
  const tickerNeedle = normalizeTicker(query);
  const compactNeedle = identifierToken(query);
  const baseNameNeedle = baseCompanyName(query);

  const compactTicker = identifierToken(entry.ticker);
  const upperName = entry.name.toUpperCase();
  const normalizedNameWords = upperName.replace(/[^A-Z0-9]+/g, " ").trim();
  const baseName = baseCompanyName(entry.name);

  if (entry.ticker === tickerNeedle || compactTicker === compactNeedle) return 0;
  if (entry.ticker.startsWith(tickerNeedle) || compactTicker.startsWith(compactNeedle)) return 1;
  if (upperName === needle || (baseNameNeedle && baseName === baseNameNeedle)) return 2;
  if (upperName.startsWith(needle) || (normalizedNeedleWords && normalizedNameWords.startsWith(normalizedNeedleWords))) return 3;
  if (upperName.includes(needle) || (normalizedNeedleWords && normalizedNameWords.includes(normalizedNeedleWords))) return 4;
  return null;
}

export function searchSecurityEntries(
  entries: SecuritySearchResult[],
  query: string,
  limit = 8,
): SecuritySearchResult[] {
  return entries
    .flatMap((entry) => {
      const rank = matchRankFor(entry, query);
      return rank == null ? [] : [{ entry, rank }];
    })
    .sort((left, right) => left.rank - right.rank || left.entry.ticker.length - right.entry.ticker.length || left.entry.ticker.localeCompare(right.entry.ticker))
    .slice(0, Math.max(1, Math.min(limit, 20)))
    .map(({ entry }) => entry);
}

function normalizeEftsQuery(query: string): string {
  const trimmed = query.trim();
  if (/^[A-Za-z]{1,5}\.[A-Za-z]$/.test(trimmed)) {
    return trimmed.replace(".", "-").toUpperCase();
  }
  return trimmed;
}

function shareClassRoot(ticker: string): string {
  return ticker.replace(/-[A-Z0-9]+$/, "");
}

function isSiblingShareClass(primaryTicker: string, candidateTicker: string): boolean {
  if (NON_COMMON_TICKER_SUFFIX.test(candidateTicker)) return false;
  if (/^[A-Z]{1,5}-[A-Z]$/.test(candidateTicker)) {
    return shareClassRoot(candidateTicker) === shareClassRoot(primaryTicker);
  }
  if (primaryTicker.length >= 3 && candidateTicker.length <= 5 && candidateTicker.startsWith(primaryTicker)) {
    return candidateTicker.length === primaryTicker.length + 1 && candidateTicker.endsWith("L");
  }
  return false;
}

function selectHitTickers(rawTickers: string, query: string, exactOnly: boolean): string[] {
  const tickers = rawTickers
    .split(",")
    .map((item) => normalizeTicker(item))
    .filter((item, index, list) => Boolean(item) && /^[A-Z0-9-]+$/.test(item) && list.indexOf(item) === index);
  if (!tickers.length) return [];

  const tickerNeedle = normalizeTicker(query);
  if (exactOnly) {
    return tickers.filter((ticker) => ticker === tickerNeedle);
  }

  const explicitNonCommon = NON_COMMON_TICKER_SUFFIX.test(tickerNeedle);
  const directMatches = tickers.filter((ticker) => {
    if (!explicitNonCommon && NON_COMMON_TICKER_SUFFIX.test(ticker)) return false;
    return ticker === tickerNeedle || ticker.startsWith(tickerNeedle);
  });
  if (directMatches.length) return directMatches.slice(0, 3);

  const common = tickers.filter((ticker) => !NON_COMMON_TICKER_SUFFIX.test(ticker));
  if (!common.length) return [];
  const primary = common[0];
  const siblings = common.slice(1).filter((ticker) => isSiblingShareClass(primary, ticker));
  return [primary, ...siblings].slice(0, 2);
}

export function parseEftsSearchHits(payload: EftsPayload, query: string, exactOnly = false): RankedEftsEntry[] {
  const hits = payload.hits?.hits ?? [];
  const entries: RankedEftsEntry[] = [];
  const seenTickers = new Set<string>();

  for (const hit of hits) {
    const cik = String(hit._id ?? "").replace(/\D+/g, "");
    const rawTickers = hit._source?.tickers?.trim();
    const rawEntity = hit._source?.entity?.trim();
    if (!cik || !rawTickers || !rawEntity) continue;

    const name = cleanEftsEntityName(rawEntity);
    if (!name || isFundEntity(name)) continue;

    const tickers = selectHitTickers(rawTickers, query, exactOnly);
    const entityRank = Number(hit._source?.rank ?? 0);

    for (const ticker of tickers) {
      if (seenTickers.has(ticker)) continue;
      seenTickers.add(ticker);
      const cached = resolvedTickerCache.get(ticker);
      const knownExchange = cached && cached.expiresAt > Date.now() ? cached.entry.exchange : "Unknown";
      entries.push({
        entry: securityIdentity(cik, name, ticker, knownExchange),
        entityRank: Number.isFinite(entityRank) ? entityRank : 0,
      });
    }
  }

  return entries;
}

function rememberResolved(entry: SecuritySearchResult) {
  resolvedTickerCache.delete(entry.ticker);
  resolvedTickerCache.set(entry.ticker, { expiresAt: Date.now() + CACHE_TTL_MS, entry });
  while (resolvedTickerCache.size > MAX_RESOLVED_CACHE_ENTRIES) {
    const oldest = resolvedTickerCache.keys().next().value as string | undefined;
    if (!oldest) break;
    resolvedTickerCache.delete(oldest);
  }
}

function rememberEftsSearch(key: string, entries: RankedEftsEntry[]) {
  eftsSearchCache.delete(key);
  eftsSearchCache.set(key, { expiresAt: Date.now() + EFTS_SEARCH_TTL_MS, entries });
  while (eftsSearchCache.size > MAX_SEARCH_CACHE_ENTRIES) {
    const oldest = eftsSearchCache.keys().next().value as string | undefined;
    if (!oldest) break;
    eftsSearchCache.delete(oldest);
  }
}

function isMasterUsable(): boolean {
  if (!hasSecContact()) return false;
  const currentUa = configuredSecUserAgent();
  if (masterBlocked && masterBlocked.userAgent === currentUa && masterBlocked.until > Date.now()) {
    return false;
  }
  return true;
}

async function tryLoadSecurityMaster(): Promise<SecuritySearchResult[] | null> {
  if (!isMasterUsable()) return null;
  if (cachedMaster && cachedMaster.expiresAt > Date.now()) return cachedMaster.entries;
  try {
    const entries = parseSecurityMaster(await secClient.getSecurityMaster<ExchangePayload>());
    if (!entries.length) throw new Error("SEC security master was empty");
    cachedMaster = { entries, expiresAt: Date.now() + CACHE_TTL_MS };
    masterBlocked = null;
    return entries;
  } catch {
    masterBlocked = { until: Date.now() + MASTER_BACKOFF_MS, userAgent: configuredSecUserAgent() };
    return null;
  }
}

async function fetchEftsEntries(query: string, exactOnly = false): Promise<RankedEftsEntry[]> {
  const eftsQuery = normalizeEftsQuery(query);
  const cacheKey = `${exactOnly ? "exact" : "search"}:${eftsQuery.toLowerCase()}`;
  const cached = eftsSearchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.entries;

  const payload = await secClient.searchEntities<EftsPayload>(eftsQuery);
  const entries = parseEftsSearchHits(payload, eftsQuery, exactOnly);
  rememberEftsSearch(cacheKey, entries);
  return entries;
}

export function resetSecurityMasterCache(): void {
  cachedMaster = null;
  masterBlocked = null;
  eftsSearchCache.clear();
  resolvedTickerCache.clear();
  resetSecClientCaches();
}

async function lookupPersistedSecurity(normalizedTicker: string): Promise<SecuritySearchResult | null> {
  try {
    const db = await getCacheDatabase();
    if (!db) return null;
    const row = await db.prepare(`
      SELECT c.cik, c.name, l.ticker, l.exchange
      FROM listings l
      INNER JOIN companies c ON c.id = l.company_id
      WHERE l.ticker = ? COLLATE NOCASE
      ORDER BY l.is_primary DESC LIMIT 1
    `).bind(normalizedTicker).first<{ cik: string; name: string; ticker: string; exchange: string | null }>();
    if (!row || !row.cik || !row.name || isFundEntity(row.name)) return null;
    const entry = securityIdentity(row.cik, row.name, row.ticker, row.exchange ?? "Unknown");
    rememberResolved(entry);
    return entry;
  } catch {
    return null;
  }
}

export async function searchSecurities(query: string, limit = 8): Promise<SecuritySearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const boundedLimit = Math.max(1, Math.min(limit, 20));

  const master = await tryLoadSecurityMaster();
  if (master) {
    return searchSecurityEntries(master, trimmed, boundedLimit);
  }

  const eftsEntries = await fetchEftsEntries(trimmed, false);
  return eftsEntries
    .map((item) => ({
      ...item,
      matchRank: matchRankFor(item.entry, trimmed) ?? 5,
    }))
    .sort((left, right) =>
      left.matchRank - right.matchRank
      || right.entityRank - left.entityRank
      || left.entry.ticker.length - right.entry.ticker.length
      || left.entry.ticker.localeCompare(right.entry.ticker),
    )
    .slice(0, boundedLimit)
    .map(({ entry }) => entry);
}

export async function resolveSecurityCandidate(ticker: string): Promise<{
  entry: SecuritySearchResult;
  verified: boolean;
}> {
  const normalized = normalizeTicker(ticker);
  if (!normalized || !/^[A-Z0-9-]{1,12}$/.test(normalized)) {
    throw new InvalidTickerError(normalized || ticker);
  }

  const cached = resolvedTickerCache.get(normalized);
  if (cached && cached.expiresAt > Date.now()) return { entry: cached.entry, verified: true };

  const persisted = await lookupPersistedSecurity(normalized);
  if (persisted) return { entry: persisted, verified: true };

  const master = await tryLoadSecurityMaster();
  if (master) {
    const match = master.find((entry) => entry.ticker === normalized);
    if (!match) throw new InvalidTickerError(normalized);
    rememberResolved(match);
    return { entry: match, verified: true };
  }

  const candidates = await fetchEftsEntries(normalized, true);
  const exactMatches = candidates
    .filter((item) => item.entry.ticker === normalized)
    .sort((left, right) => right.entityRank - left.entityRank);

  const best = exactMatches[0]?.entry;
  if (!best) throw new InvalidTickerError(normalized);
  return { entry: best, verified: false };
}

export function finalizeSecurityCandidate(
  candidate: SecuritySearchResult,
  submissions: SecSubmissionsIdentity,
): SecuritySearchResult {
  const normalized = candidate.ticker;
  const subTickers = (submissions.tickers ?? []).map((item) => normalizeTicker(String(item)));
  const tickerIndex = subTickers.indexOf(normalized);
  if (subTickers.length > 0 && tickerIndex < 0) {
    throw new InvalidTickerError(normalized);
  }
  const exchange = (tickerIndex >= 0 ? submissions.exchanges?.[tickerIndex] : submissions.exchanges?.[0]) ?? candidate.exchange;
  const name = submissions.name?.trim() || candidate.name;
  if (isFundEntity(name)) throw new InvalidTickerError(normalized);
  const resolved = securityIdentity(candidate.cik, name, normalized, exchange || "Unknown");
  rememberResolved(resolved);
  return resolved;
}

export async function resolveSecurityFast(ticker: string): Promise<SecuritySearchResult> {
  // Not remembered: opening this company directly still has to verify it.
  return (await resolveSecurityCandidate(ticker)).entry;
}

export async function resolveSecurity(ticker: string): Promise<SecuritySearchResult> {
  const { entry: best, verified } = await resolveSecurityCandidate(ticker);
  if (verified) return best;

  try {
    const submissions = await secClient.getSubmissions<SecSubmissionsIdentity>(best.cik, best.ticker, 8_000);
    return finalizeSecurityCandidate(best, submissions);
  } catch (error) {
    if (error instanceof InvalidTickerError) throw error;
    rememberResolved(best);
    return best;
  }
}
