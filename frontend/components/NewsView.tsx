"use client";

import { useMemo, useState } from "react";
import { Button } from "./BullCasePrimitives";
import Renew from "@carbon/icons-react/es/Renew.js";

import type { Analysis, NewsItem } from "@/lib/types";
import { SectionHeading, Segmented } from "./PagePrimitives";

type NewsFilter = "direct" | "ticker" | "industry";

const FILTERS: Array<{ key: NewsFilter; label: string }> = [
  { key: "direct", label: "Company" },
  { key: "ticker", label: "Mentions" },
  { key: "industry", label: "Industry" },
];

function formatPublished(value: string) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "Date unavailable";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: new Date(timestamp).getUTCFullYear() === new Date().getUTCFullYear() ? undefined : "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(timestamp);
}

function relevanceOf(item: NewsItem): NewsFilter {
  if (item.scope === "industry") return "industry";
  return item.relevance === "ticker" ? "ticker" : "direct";
}

/** Filings have their own page, and central-bank notices say nothing about the company. */
function isStory(item: NewsItem) {
  return item.scope !== "filing" && !item.source.startsWith("Federal Reserve (");
}

function NewsRow({ item }: { item: NewsItem }) {
  return (
    <li>
      <h3><a href={item.url} target="_blank" rel="noreferrer">{item.title}</a></h3>
      <p className="news-meta">{item.source}, <time dateTime={item.published_at}>{formatPublished(item.published_at)}</time></p>
    </li>
  );
}

export function NewsView({ analysis, onRetry }: { analysis: Analysis; onRetry: () => void }) {
  const { news } = analysis;
  const stories = useMemo(() => news.items.filter(isStory), [news.items]);
  const filters = FILTERS.filter(({ key }) => stories.some((item) => relevanceOf(item) === key));
  const [chosen, setChosen] = useState<NewsFilter>("direct");
  const filter = filters.some(({ key }) => key === chosen) ? chosen : filters[0]?.key;
  const items = stories.filter((item) => relevanceOf(item) === filter);

  if (!filter) {
    return (
      <div className="empty-state">
        <h2>No recent news</h2>
        <p>{news.warnings[0] ?? `Nothing about ${analysis.company.name} turned up in the news sources.`}</p>
        <Button renderIcon={Renew} onClick={onRetry}>Try again</Button>
      </div>
    );
  }
  return (
    <div className="page-stack">
      <section aria-labelledby="news-title">
        <SectionHeading id="news-title" title="Latest news">
          {filters.length > 1 && <Segmented label="Filter news" value={filter} onChange={setChosen} options={filters} />}
        </SectionHeading>
        <ul className="news-list" aria-live="polite">{items.map((item) => <NewsRow key={item.id} item={item} />)}</ul>
      </section>
    </div>
  );
}
