import { NextResponse } from "next/server";
import { getMarketOverview } from "@/lib/server/market-overview";
import { toPublicApiError } from "@/lib/server/provider-errors";
import { RequestRateLimitError, enforceRequestLimit } from "@/lib/server/scaling-protection";

export async function GET(request: Request) {
  const requestStartedAt = Date.now();
  try {
    await enforceRequestLimit(request, "general");
    const { data, stale } = await getMarketOverview();
    return NextResponse.json(
      { data },
      {
        headers: {
          "Cache-Control": stale
            ? "public, max-age=10, s-maxage=15, stale-while-revalidate=60"
            : "public, max-age=30, s-maxage=60, stale-while-revalidate=120",
          "Server-Timing": `app;dur=${Date.now() - requestStartedAt}`,
        },
      },
    );
  } catch (error) {
    if (error instanceof RequestRateLimitError) {
      return NextResponse.json(
        { detail: error.message },
        { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(error.retryAfterSeconds) } },
      );
    }
    const publicError = toPublicApiError(error, "Market data is temporarily unavailable.");
    return NextResponse.json(
      { detail: publicError.detail, code: publicError.code },
      {
        status: publicError.status,
        headers: {
          "Cache-Control": "no-store",
          ...(publicError.retryAfterSeconds == null ? {} : { "Retry-After": String(publicError.retryAfterSeconds) }),
        },
      },
    );
  }
}
