import type { Metadata } from "next";

import { ResearchTerminal } from "../../../../../frontend/components/ResearchTerminal";
import { companyPath, parseRoute } from "../../../../../frontend/lib/routes";
import { readCachedAnalysis } from "@/lib/server/analysis-cache";
import { buildOverviewSnapshot, markSnapshotFreshness } from "@/lib/server/analysis-service";
import NotFound from "../../../not-found";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ ticker: string; section?: string[] }> };

async function routeFrom({ params }: Params) {
  const { ticker, section } = await params;
  return parseRoute(`/stock/${ticker}/${section?.[0] ?? ""}`);
}

export async function generateMetadata(props: Params): Promise<Metadata> {
  const { ticker, page } = await routeFrom(props);
  if (!ticker) return {};
  return { title: `${ticker} | BullCase`, alternates: { canonical: companyPath(ticker, page) } };
}

export default async function StockPage(props: Params) {
  const route = await routeFrom(props);
  if (!route.ticker) return <NotFound />;
  // A saved analysis paints immediately. The client then refreshes it.
  const cached = await readCachedAnalysis(route.ticker).catch(() => null);
  const initialAnalysis = cached
    ? buildOverviewSnapshot(markSnapshotFreshness(cached.analysis, cached.isFresh ? "cached" : "stale"))
    : null;
  return <ResearchTerminal initialRoute={route} initialAnalysis={initialAnalysis} />;
}
