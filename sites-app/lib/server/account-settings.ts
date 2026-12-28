import type { D1Database } from "./cache-database.ts";
import { getCacheDatabase } from "./cache-database.ts";
import { readRateLimitUsageForUser } from "./scaling-protection.ts";

export type AccountUser = {
  userId: string;
  email: string;
  displayName: string;
};

const AUTH_ID = "oai-authenticated-user-id";
const AUTH_EMAIL = "oai-authenticated-user-email";
const AUTH_NAME = "oai-authenticated-user-full-name";
const AUTH_NAME_ENCODING = "oai-authenticated-user-full-name-encoding";

export function accountUserFromRequest(request: Request): AccountUser | null {
  const userId = request.headers.get(AUTH_ID)?.trim();
  const email = request.headers.get(AUTH_EMAIL)?.trim();
  if (!userId || !email) return null;
  const encodedName = request.headers.get(AUTH_NAME);
  const displayName = encodedName && request.headers.get(AUTH_NAME_ENCODING) === "percent-encoded-utf-8"
    ? safeDecode(encodedName) ?? email
    : email;
  return { userId, email, displayName };
}

export async function readAccount(user: AccountUser) {
  const db = await requiredDatabase();
  await upsertProfile(db, user);
  const favorites = await db.prepare(`
    SELECT ticker, created_at FROM favorite_stocks WHERE user_id = ? ORDER BY created_at DESC
  `).bind(user.userId).all<{ ticker: string; created_at: string }>();
  const limits = await readRateLimitUsageForUser(user.userId);
  return {
    user: { email: user.email, displayName: user.displayName },
    favorites: favorites.results ?? [],
    limits,
  };
}

export async function saveFavorite(user: AccountUser, ticker: string) {
  const db = await requiredDatabase();
  await upsertProfile(db, user);
  await db.prepare(`
    INSERT INTO favorite_stocks (user_id, ticker, created_at)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id, ticker) DO NOTHING
  `).bind(user.userId, ticker, new Date().toISOString()).run();
}

export async function removeFavorite(userId: string, ticker: string) {
  const db = await requiredDatabase();
  await db.prepare(`DELETE FROM favorite_stocks WHERE user_id = ? AND ticker = ?`)
    .bind(userId, ticker).run();
}

async function upsertProfile(db: D1Database, user: AccountUser) {
  const now = new Date().toISOString();
  await db.prepare(`
    INSERT INTO user_profiles (user_id, email, display_name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      email=excluded.email, display_name=excluded.display_name, updated_at=excluded.updated_at
  `).bind(user.userId, user.email, user.displayName, now, now).run();
}

async function requiredDatabase() {
  const db = await getCacheDatabase();
  if (!db) throw new Error("Account storage is unavailable.");
  return db;
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
