"use client";

import { useMemo, useState } from "react";
import { Button } from "./BullCasePrimitives";
import Renew from "@carbon/icons-react/es/Renew.js";

import type { Analysis, NewsItem } from "@/lib/types";
import { PageIntro, Segmented } from "./PagePrimitives";

type NewsFilter = "all" | "direct" | "ticker" | "industry" | "filing";

const FILTERS: Array<{ key: NewsFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "direct", label: "Company" },
  { key: "ticker", label: "Mentions" },
  { key: "industry", label: "Industry" },
  { key: "filing", label: "SEC filings" },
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

function scopeLabel(scope: NewsItem["scope"]) {
  if (scope === "filing") return "SEC filing";
  return scope === "industry" ? "Industry" : "Company";
}

function relevanceOf(item: NewsItem): Exclude<NewsFilter, "all"> {
  if (item.scope === "filing") return "filing";
  if (item.scope === "industry") return "industry";
  return item.relevance === "ticker" ? "ticker" : "direct";
}

function NewsRow({ item }: { item: NewsItem }) {
  const policy = item.source.startsWith("Federal Reserve (");
  const relevance = relevanceOf(item);
  return (
    <li>
      <p className="news-meta">
        <span>{policy ? "Policy" : relevance === "ticker" ? "Mention" : scopeLabel(item.scope)}</span>
        {item.source}, <time dateTime={item.published_at}>{formatPublished(item.published_at)}</time>
      </p>
      <h3><a href={item.url} target="_blank" rel="noreferrer">{item.title}</a></h3>
      {item.summary && <p className="news-summary">{item.summary}</p>}
    </li>
  );
}

export function NewsView({ analysis, onRetry }: { analysis: Analysis; onRetry: () => void }) {
  const [filter, setFilter] = useState<NewsFilter>("all");
  const { news } = analysis;
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(({ key }) => [
    key,
    key === "all" ? news.items.length : news.items.filter((item) => relevanceOf(item) === key).length,
  ])) as Record<NewsFilter, number>, [news.items]);
  const items = filter === "all" ? news.items : news.items.filter((item) => relevanceOf(item) === filter);

  if (!news.items.length) {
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
      <PageIntro title="News">Recent stories about {analysis.company.name} and its industry. Updated {formatPublished(news.fetched_at)}.</PageIntro>
      <Segmented label="Filter news" value={filter} onChange={setFilter} options={FILTERS
        .filter(({ key }) => counts[key] > 0)
        .map(({ key, label }) => ({ key, label: `${label} ${counts[key]}` }))} />
      <ul className="news-list" aria-live="polite">{items.map((item) => <NewsRow key={item.id} item={item} />)}</ul>
      <div className="fine-print">
        <p>From {news.providers.join(", ")}. Open the original before relying on a story.</p>
        {news.warnings.map((warning) => <p key={warning}>{warning}</p>)}
      </div>
    </div>
  );
}
