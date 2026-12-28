import type { FinancialFingerprint, FinancialSource } from "./analysis.ts";
import { byteLength, cacheIdentity, ensureIdentity, getCacheDatabase } from "./cache-database.ts";
import { CACHE_TTLS, HOT_ANALYSIS_TTL_MS } from "./cache-policy.ts";
import { recordCacheEvent } from "./cache-telemetry.ts";
import { FINANCIAL_CACHE_VERSION } from "./model-versions.ts";

const MEMORY_FINANCIAL_MAX_ENTRIES = 32;
const memoryFinancialCache = new Map<string, { expiresAt: number; entry: CachedFinancialSource }>();

function rememberFinancialSource(ticker: string, cached: CachedFinancialSource, now = Date.now()) {
  const key = ticker.trim().toUpperCase();
  memoryFinancialCache.delete(key);
  memoryFinancialCache.set(key, { expiresAt: now + HOT_ANALYSIS_TTL_MS, entry: cached });
  while (memoryFinancialCache.size > MEMORY_FINANCIAL_MAX_ENTRIES) {
    const oldest = memoryFinancialCache.keys().next().value as string | undefined;
    if (!oldest) break;
    memoryFinancialCache.delete(oldest);
  }
}

function readHotMemoryFinancialSource(ticker: string, now = Date.now()): CachedFinancialSource | null {
  const key = ticker.trim().toUpperCase();
  const memory = memoryFinancialCache.get(key);
  if (!memory || memory.entry.normalizationVersion !== FINANCIAL_CACHE_VERSION) return null;
  if (memory.expiresAt <= now) return null;
  memoryFinancialCache.delete(key);
  memoryFinancialCache.set(key, memory);
  return { ...memory.entry, isFresh: Date.parse(memory.entry.freshUntil) > now };
}

export function hasFreshMemoryFinancialSource(ticker: string, now = Date.now()): boolean {
  return Boolean(readHotMemoryFinancialSource(ticker, now)?.isFresh);
}

type FinancialRow = {
  company_id: string;
  listing_id: string;
  profile_json: string;
  annual_json: string;
  quarterly_json: string;
  filings_json: string;
  risks_json: string;
  normalization_version: string;
  source_fingerprint: string | null;
  source_filing_at: string | null;
  normalized_at: string;
  fresh_until: string;
};

export type CachedFinancialSource = {
  source: FinancialSource;
  companyId: string;
  listingId: string;
  normalizationVersion: string;
  sourceFingerprint: string | null;
  sourceFilingAt: string | null;
  normalizedAt: string;
  freshUntil: string;
  isFresh: boolean;
};

export function hasSameFinancialFingerprint(cached: Pick<CachedFinancialSource, "sourceFingerprint">, fingerprint: FinancialFingerprint) {
  return Boolean(cached.sourceFingerprint && cached.sourceFingerprint === fingerprint.accessionNumber);
}

export async function readFinancialSourceCache(ticker: string): Promise<CachedFinancialSource | null> {
  const startedAt = Date.now();
  const normalizedTicker = ticker.trim().toUpperCase();
  const hot = readHotMemoryFinancialSource(normalizedTicker, startedAt);
  if (hot) return hot;
  const db = await getCacheDatabase();
  if (!db) {
    const memory = memoryFinancialCache.get(normalizedTicker);
    if (!memory || memory.entry.normalizationVersion !== FINANCIAL_CACHE_VERSION) return null;
    return { ...memory.entry, isFresh: Date.parse(memory.entry.freshUntil) > startedAt };
  }
  const row = await db.prepare(`
    SELECT nf.company_id, l.id AS listing_id, nf.profile_json, nf.annual_json,
      nf.quarterly_json, nf.filings_json, nf.risks_json, nf.normalization_version,
      nf.source_fingerprint, nf.source_filing_at, nf.normalized_at, nf.fresh_until
    FROM normalized_financial_cache nf
    INNER JOIN listings l ON l.company_id = nf.company_id
    WHERE l.ticker = ? COLLATE NOCASE
    ORDER BY l.is_primary DESC LIMIT 1
  `).bind(normalizedTicker).first<FinancialRow>();
  if (!row || row.normalization_version !== FINANCIAL_CACHE_VERSION) {
    await recordCacheEvent(db, { listingId: row?.listing_id, ticker: normalizedTicker, component: "financials", outcome: row ? "version_miss" : "miss", durationMs: Date.now() - startedAt });
    return null;
  }
  try {
    const source: FinancialSource = {
      profile: JSON.parse(row.profile_json),
      periods: JSON.parse(row.annual_json),
      quarterlyPeriods: JSON.parse(row.quarterly_json),
      filings: JSON.parse(row.filings_json),
      filingRisks: JSON.parse(row.risks_json),
    };
    if (!source.profile?.cik || source.periods.length < 3) throw new Error("Cached normalized financials are incomplete");
    const isFresh = Date.parse(row.fresh_until) > Date.now();
    const cached: CachedFinancialSource = {
      source,
      companyId: row.company_id,
      listingId: row.listing_id,
      normalizationVersion: row.normalization_version,
      sourceFingerprint: row.source_fingerprint,
      sourceFilingAt: row.source_filing_at,
      normalizedAt: row.normalized_at,
      freshUntil: row.fresh_until,
      isFresh,
    };
    rememberFinancialSource(normalizedTicker, cached);
    await recordCacheEvent(db, { listingId: row.listing_id, ticker: normalizedTicker, component: "financials", outcome: isFresh ? "hit" : "stale", durationMs: Date.now() - startedAt, jsonBytes: byteLength(row.annual_json) + byteLength(row.quarterly_json) });
    return cached;
  } catch (error) {
    await recordCacheEvent(db, { listingId: row.listing_id, ticker: normalizedTicker, component: "financials", outcome: "corrupt", error: error instanceof Error ? error.message : "Invalid financial cache" });
    return null;
  }
}

function fingerprintFromSource(source: FinancialSource): FinancialFingerprint {
  const filing = source.filings.find((item) => ["10-K", "10-Q", "20-F", "40-F"].includes(item.form));
  return { accessionNumber: filing?.accession_number ?? "none", filingDate: filing?.filing_date ?? null, form: filing?.form ?? null };
}

export async function writeFinancialSourceCache(ticker: string, source: FinancialSource, now = new Date()) {
  const startedAt = Date.now();
  const timestamp = now.toISOString();
  const fingerprint = fingerprintFromSource(source);
  const freshUntil = new Date(now.getTime() + CACHE_TTLS.financial_check).toISOString();
  const db = await getCacheDatabase();
  if (!db) {
    const identity = cacheIdentity(source.profile, ticker);
    rememberFinancialSource(identity.ticker, {
      source,
      companyId: identity.companyId,
      listingId: identity.listingId,
      normalizationVersion: FINANCIAL_CACHE_VERSION,
      sourceFingerprint: fingerprint.accessionNumber,
      sourceFilingAt: fingerprint.filingDate,
      normalizedAt: timestamp,
      freshUntil,
      isFresh: true,
    });
    return { ...identity, fingerprint, normalizedAt: timestamp, freshUntil };
  }
  const identity = await ensureIdentity(db, ticker, source.profile, timestamp);
  const annualJson = JSON.stringify(source.periods);
  const quarterlyJson = JSON.stringify(source.quarterlyPeriods);
  const filingsJson = JSON.stringify(source.filings);
  const risksJson = JSON.stringify(source.filingRisks);
  const profileJson = JSON.stringify(source.profile);
  const latestJson = JSON.stringify(source.periods.at(-1)?.values ?? {});
  const provenanceJson = JSON.stringify({
    annual: source.periods.at(-1)?.provenance ?? {},
    quarterly: source.quarterlyPeriods.at(-1)?.provenance ?? {},
  });
  const jsonBytes = [profileJson, annualJson, quarterlyJson, filingsJson, risksJson, latestJson, provenanceJson]
    .reduce((sum, value) => sum + byteLength(value), 0);
  await db.prepare(`
    INSERT INTO normalized_financial_cache (
      company_id, profile_json, annual_json, quarterly_json, filings_json, risks_json,
      latest_json, provenance_json, normalization_version, source_fingerprint,
      source_filing_at, normalized_at, fresh_until, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(company_id) DO UPDATE SET profile_json=excluded.profile_json,
      annual_json=excluded.annual_json, quarterly_json=excluded.quarterly_json,
      filings_json=excluded.filings_json, risks_json=excluded.risks_json,
      latest_json=excluded.latest_json, provenance_json=excluded.provenance_json,
      normalization_version=excluded.normalization_version,
      source_fingerprint=excluded.source_fingerprint, source_filing_at=excluded.source_filing_at,
      normalized_at=excluded.normalized_at, fresh_until=excluded.fresh_until,
      updated_at=excluded.updated_at
  `).bind(
    identity.companyId, profileJson, annualJson, quarterlyJson, filingsJson, risksJson,
    latestJson, provenanceJson, FINANCIAL_CACHE_VERSION, fingerprint.accessionNumber,
    fingerprint.filingDate, timestamp, freshUntil, timestamp,
  ).run();
  rememberFinancialSource(identity.ticker, {
    source,
    companyId: identity.companyId,
    listingId: identity.listingId,
    normalizationVersion: FINANCIAL_CACHE_VERSION,
    sourceFingerprint: fingerprint.accessionNumber,
    sourceFilingAt: fingerprint.filingDate,
    normalizedAt: timestamp,
    freshUntil,
    isFresh: true,
  }, now.getTime());
  await recordCacheEvent(db, { listingId: identity.listingId, ticker: identity.ticker, component: "financials", outcome: "refresh_success", durationMs: Date.now() - startedAt, jsonBytes, provider: "SEC EDGAR" });
  return { ...identity, fingerprint, normalizedAt: timestamp, freshUntil };
}

export async function extendFinancialFreshness(ticker: string, cached: CachedFinancialSource, fingerprint: FinancialFingerprint, now = new Date()) {
  const db = await getCacheDatabase();
  if (!db) return cached;
  const freshUntil = new Date(now.getTime() + CACHE_TTLS.financial_check).toISOString();
  await db.prepare(`
    UPDATE normalized_financial_cache SET source_fingerprint=?, source_filing_at=?,
      fresh_until=?, updated_at=? WHERE company_id=?
  `).bind(fingerprint.accessionNumber, fingerprint.filingDate, freshUntil, now.toISOString(), cached.companyId).run();
  const extended = { ...cached, sourceFingerprint: fingerprint.accessionNumber, sourceFilingAt: fingerprint.filingDate, freshUntil, isFresh: true };
  rememberFinancialSource(ticker, extended, now.getTime());
  await recordCacheEvent(db, { listingId: cached.listingId, ticker: ticker.trim().toUpperCase(), component: "financials", outcome: "filing_unchanged" });
  return extended;
}
