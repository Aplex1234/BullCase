import { summarizeCompanyDescription } from "./company-description.ts";
import { requestProviderJson } from "./provider-http.ts";
import { DEFAULT_USER_AGENT } from "./sec-client.ts";

export type WikipediaCompanyDescription = {
  description: string;
  rawExtract: string;
  title: string;
  sourceUrl: string;
};

type WikipediaQueryResponse = {
  query?: {
    pages?: Array<{
      index?: number;
      title?: string;
      fullurl?: string;
      extract?: string;
    }>;
  };
};

const WIKIPEDIA_API_BASE = "https://en.wikipedia.org/w/api.php";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MISS_TTL_MS = 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 256;
const WIKIPEDIA_MIN_INTERVAL_MS = 250;
const WIKIPEDIA_THROTTLE_COOLDOWN_MS = 30 * 1000;

const LEGAL_SUFFIXES = new Set([
  "ag", "class", "co", "company", "corp", "corporation", "group", "holding", "holdings",
  "inc", "incorporated", "limited", "llc", "llp", "lp", "ltd", "new", "nv", "pbc",
  "plc", "sa", "se", "the",
]);

const GENERIC_SINGLE_WORDS = new Set([
  "american", "united", "general", "national", "first", "global", "standard", "international",
  "pacific", "atlantic", "western", "eastern", "northern", "southern", "central", "federal",
  "capital", "financial", "energy", "digital", "health", "bio", "tech", "systems", "solutions",
  "services", "industries", "enterprise", "enterprises", "partners", "ventures", "trust",
  "bank", "bancorp", "resources", "materials", "products", "consumer", "commercial", "universal",
]);

const BUSINESS_PARENTHETICAL = /\b(?:company|corporation|corp|inc|bank|retailer|brand|automaker|airline|restaurant|publisher|manufacturer|enterprise|software|technology|holding|financial|energy|group|business|firm|chain|stores?|insurer|conglomerate|pharmaceutical|biotech|semiconductor)\b/i;

const COMPANY_EXTRACT_SIGNAL = /\b(?:company|corporation|inc\.|corp\.|manufacturer|retailer|bank|banking|financial services|conglomerate|holding company|enterprise|multinational|publicly traded|pharmaceutical|biotechnology|semiconductor|software|restaurant|airline|insurer|insurance|utility|telecommunications|automaker|automotive|real estate|operator|operates|provider|provides|develops|designs|manufactures|headquartered|warehouse club|e-commerce|payment|social media|streaming)\b/i;

const NON_COMPANY_EXTRACT_SIGNAL = /\b(?:was born|is an? (?:american|british|canadian|french|german|japanese|chinese|australian|indian|italian|spanish)?\s*(?:actor|actress|singer|musician|politician|author|writer|athlete|player|film|movie|television|song|album|novel|river|city|town|village|genus|species|fruit|tree|flower|county|mountain|island|character))\b/i;

const descriptionCache = new Map<string, { expiresAt: number; value: WikipediaCompanyDescription | null }>();
const inFlightDescriptions = new Map<string, Promise<WikipediaCompanyDescription | null>>();
let nextWikipediaSlotAt = 0;
let wikipediaThrottledUntil = 0;

async function waitForWikipediaSlot(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(nextWikipediaSlotAt, now);
  nextWikipediaSlotAt = slot + WIKIPEDIA_MIN_INTERVAL_MS;
  const waitMs = slot - now;
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

export function resetWikipediaCache(): void {
  descriptionCache.clear();
  inFlightDescriptions.clear();
  nextWikipediaSlotAt = 0;
  wikipediaThrottledUntil = 0;
}

function stripSecSuffix(name: string): string {
  return name
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/\s*\/\s*(?:NEW|DE|MD|NV|VA|TX|WA|OH|FL|CA|PA|IL|CO|MN|CT|NJ|MA|NC|GA|MI|UT|AZ|OR|WI|IN|TN|MO|SC|AL|LA|KY|OK|IA|KS|AR|MS|NE|ID|HI|ME|NH|RI|MT|SD|ND|WY|VT|AK|DC|BD|FI|CN)\/?\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCompanyTokens(value: string): string[] {
  const cleaned = value
    .replace(/&/g, " and ")
    .replace(/['’.]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  while (tokens.length > 1 && LEGAL_SUFFIXES.has(tokens[0])) tokens.shift();
  while (tokens.length > 1 && LEGAL_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  return tokens;
}

function normalizedBaseName(value: string): string {
  return normalizeCompanyTokens(value).join(" ");
}

function cleanWikipediaExtract(raw: string): string {
  return raw
    .replace(/\(\s*(?:\/[^)]*\/|[^)]*(?:listen|ˈ|ˌ|ə|ɪ|ɛ|æ|ɔ|ʊ|ɑ|ʃ|ʒ|θ|ð|ŋ|pronounced|stylized as)[^)]*)\)/gi, "")
    .replace(/\(\s*[,;:\s]*\)/g, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function isConfidentWikipediaMatch(
  page: { title?: string; fullurl?: string; extract?: string },
  candidateNames: string[],
): boolean {
  const title = page.title?.trim() ?? "";
  const extract = page.extract?.trim() ?? "";
  if (!title || !extract || !page.fullurl) return false;
  if (/^(?:List of|History of|Timeline of|Criticism of|Acquisition of|Category:|Template:)/i.test(title)) return false;
  if (/\bv\.\s/i.test(title) || /\(disambiguation\)/i.test(title) || /\bmay refer to:/i.test(extract)) return false;

  const parenMatch = title.match(/\(([^)]+)\)\s*$/);
  const hasBusinessParen = Boolean(parenMatch && BUSINESS_PARENTHETICAL.test(parenMatch[1]));
  if (parenMatch && !hasBusinessParen) return false;

  const titleWithoutParen = title.replace(/\s*\([^)]+\)\s*$/, "").trim();
  const titleBase = normalizedBaseName(titleWithoutParen);
  const titleTokens = normalizeCompanyTokens(titleWithoutParen);
  if (!titleBase || !titleTokens.length) return false;

  const firstSentence = extract.split(/(?<=[.!?])\s+/)[0] ?? extract;
  const leadWindow = extract.slice(0, 420);
  if (NON_COMPANY_EXTRACT_SIGNAL.test(firstSentence)) return false;
  if (!COMPANY_EXTRACT_SIGNAL.test(leadWindow)) return false;

  const normalizedFirstSentence = ` ${normalizedBaseName(firstSentence.slice(0, 140))} `;

  for (const rawName of candidateNames) {
    const cleanName = stripSecSuffix(rawName);
    const targetBase = normalizedBaseName(cleanName);
    const targetTokens = normalizeCompanyTokens(cleanName);
    if (!targetBase || !targetTokens.length) continue;

    if (titleBase === targetBase) return true;

    // Example: title "Nvidia" vs "NVIDIA Corporation", or "Costco" vs "Costco Wholesale Corporation".
    const titleIsPrefixOfTarget = targetBase.startsWith(`${titleBase} `);
    const targetIsPrefixOfTitle = titleBase.startsWith(`${targetBase} `);
    if (titleIsPrefixOfTarget) {
      const singleWord = titleTokens.length === 1 ? titleTokens[0] : null;
      if (singleWord && (singleWord.length < 4 || GENERIC_SINGLE_WORDS.has(singleWord))) {
        if (normalizedFirstSentence.includes(` ${targetBase} `)) return true;
        continue;
      }
      if (normalizedFirstSentence.includes(` ${targetBase} `) || titleTokens.length >= 2 || hasBusinessParen) {
        return true;
      }
      if (singleWord && normalizedFirstSentence.startsWith(` ${singleWord} `)) {
        return true;
      }
    }

    if (targetIsPrefixOfTitle && (targetTokens.length >= 2 || (targetTokens[0].length >= 5 && !GENERIC_SINGLE_WORDS.has(targetTokens[0])))) {
      return true;
    }

    // Example: title "JPMorgan Chase" vs "JPMorgan Chase & Co." or "The Coca-Cola Company" vs "COCA COLA CO".
    const compactTitle = titleBase.replace(/\s+/g, "");
    const compactTarget = targetBase.replace(/\s+/g, "");
    if (compactTitle === compactTarget && compactTarget.length >= 4) return true;
    if (compactTarget.startsWith(compactTitle) && compactTitle.length >= 5 && normalizedFirstSentence.replace(/\s+/g, "").includes(compactTarget)) {
      return true;
    }
  }

  return false;
}

export function selectWikipediaCompanyPage(
  pages: Array<{ index?: number; title?: string; fullurl?: string; extract?: string }>,
  candidateNames: string[],
  displayName: string,
): WikipediaCompanyDescription | null {
  const ordered = [...pages].sort((left, right) => (left.index ?? 99) - (right.index ?? 99));
  for (const page of ordered) {
    if (!isConfidentWikipediaMatch(page, candidateNames)) continue;
    const cleaned = cleanWikipediaExtract(page.extract ?? "");
    const summary = summarizeCompanyDescription(cleaned, displayName);
    if (!summary || !page.fullurl || !page.title) continue;
    return {
      description: summary,
      rawExtract: cleaned,
      title: page.title,
      sourceUrl: page.fullurl,
    };
  }
  return null;
}

function remember(key: string, value: WikipediaCompanyDescription | null, ttlMs: number) {
  descriptionCache.delete(key);
  descriptionCache.set(key, { expiresAt: Date.now() + ttlMs, value });
  while (descriptionCache.size > MAX_CACHE_ENTRIES) {
    const oldest = descriptionCache.keys().next().value as string | undefined;
    if (!oldest) break;
    descriptionCache.delete(oldest);
  }
}

export async function fetchWikipediaCompanyDescription(
  primaryName: string,
  alternateNames: string[] = [],
  ticker?: string | null,
): Promise<WikipediaCompanyDescription | null> {
  const names = [primaryName, ...alternateNames]
    .map((name) => stripSecSuffix(name))
    .filter((name, index, list) => Boolean(name) && list.indexOf(name) === index);
  if (!names.length) return null;

  const queryName = names[0];
  const cacheKey = normalizedBaseName(queryName) || queryName.toLowerCase();
  const cached = descriptionCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const pending = inFlightDescriptions.get(cacheKey);
  if (pending) return pending;

  if (Date.now() < wikipediaThrottledUntil) return null;

  const request = (async () => {
    await waitForWikipediaSlot();
    if (Date.now() < wikipediaThrottledUntil) return null;
    const params = new URLSearchParams({
      action: "query",
      generator: "search",
      gsrsearch: queryName,
      gsrlimit: "5",
      prop: "extracts|info",
      exintro: "1",
      explaintext: "1",
      exsentences: "4",
      inprop: "url",
      format: "json",
      formatversion: "2",
    });

    try {
      const payload = await requestProviderJson<WikipediaQueryResponse>({
        provider: "Wikipedia",
        operation: "company_description",
        ticker,
        url: `${WIKIPEDIA_API_BASE}?${params}`,
        headers: {
          "User-Agent": DEFAULT_USER_AGENT,
          Accept: "application/json",
        },
        timeoutMs: 4_500,
      });

      const match = selectWikipediaCompanyPage(payload.query?.pages ?? [], names, queryName);
      remember(cacheKey, match, match ? CACHE_TTL_MS : MISS_TTL_MS);
      return match;
    } catch (error) {
      if (error && typeof error === "object" && "category" in error && (error as { category?: string }).category === "provider_throttled") {
        const retryAfter = "retryAfterSeconds" in error && typeof (error as { retryAfterSeconds?: unknown }).retryAfterSeconds === "number"
          ? Math.max(5, Math.min(60, (error as { retryAfterSeconds: number }).retryAfterSeconds)) * 1000
          : WIKIPEDIA_THROTTLE_COOLDOWN_MS;
        wikipediaThrottledUntil = Date.now() + retryAfter;
      }
      throw error;
    }
  })().finally(() => {
    inFlightDescriptions.delete(cacheKey);
  });

  inFlightDescriptions.set(cacheKey, request);
  return request;
}
