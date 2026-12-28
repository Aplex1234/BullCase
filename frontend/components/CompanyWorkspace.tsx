"use client";

import { useEffect, useRef } from "react";
import Renew from "@carbon/icons-react/es/Renew.js";

import { useCompanyAnalysis } from "@/hooks/useCompanyAnalysis";
import type { Analysis, AnalysisSection, SecuritySearchResult } from "@/lib/types";
import type { WatchlistController } from "../hooks/useWatchlist";
import { COMPANY_PAGES, companyPath } from "../lib/routes";
import { Button, SkeletonText } from "./BullCasePrimitives";
import { CompanyHeader } from "./CompanyHeader";
import { ResearchPages } from "./ResearchPages";

export function CompanyWorkspace({
  ticker,
  page,
  initialAnalysis,
  watchlist,
  rememberSecurity,
  onSelectPage,
  onSelectCompany,
  onGmeEasterEgg,
}: {
  ticker: string;
  page: AnalysisSection;
  initialAnalysis: Analysis | null;
  watchlist: WatchlistController;
  rememberSecurity: (result: SecuritySearchResult) => void;
  onSelectPage: (page: AnalysisSection) => void;
  onSelectCompany: (ticker: string) => void;
  onGmeEasterEgg: () => void;
}) {
  const company = useCompanyAnalysis({ ticker, activePage: page, initialAnalysis, rememberSecurity });
  const companyName = company.analysis?.company.name;
  const pageLabel = COMPANY_PAGES.find((item) => item.key === page)?.label;

  useEffect(() => {
    const previous = document.title;
    document.title = `${companyName ?? ticker} ${pageLabel} | BullCase`;
    return () => { document.title = previous; };
  }, [companyName, pageLabel, ticker]);

  if (company.loading) return <LoadingState ticker={ticker} />;
  if (!company.analysis) {
    return <ErrorState ticker={ticker} error={company.error ?? "No data was returned."} retry={company.retryOverview} />;
  }

  return (
    <>
      <CompanyHeader
        analysis={company.analysis}
        refreshing={company.manualRefreshing}
        refreshStatus={company.manualRefreshStatus}
        watchlist={watchlist}
        onRefresh={company.refresh}
        onGmeEasterEgg={onGmeEasterEgg}
      />
      <SectionTabs ticker={ticker} activePage={page} onSelectPage={onSelectPage} />
      <div className="wrap workspace">
        <ResearchPages
          page={page}
          analysis={company.analysis}
          onSelectCompany={onSelectCompany}
          onSelectPage={onSelectPage}
          loadingSection={company.loadingSection}
          sectionError={company.sectionErrors[page] ?? null}
          onRetrySection={company.retrySection}
        />
      </div>
    </>
  );
}

function SectionTabs({ ticker, activePage, onSelectPage }: {
  ticker: string;
  activePage: AnalysisSection;
  onSelectPage: (page: AnalysisSection) => void;
}) {
  const current = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const tab = current.current;
    const strip = tab?.parentElement;
    if (tab && strip) strip.scrollLeft = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
  }, [activePage]);

  return (
    <nav className="section-tabs" aria-label="Research sections">
      <div className="wrap section-tabs-scroll">
        {COMPANY_PAGES.map((item) => (
          <a
            key={item.key}
            href={companyPath(ticker, item.key)}
            ref={activePage === item.key ? current : undefined}
            aria-current={activePage === item.key ? "page" : undefined}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
              event.preventDefault();
              onSelectPage(item.key);
            }}
          >
            {item.label}
          </a>
        ))}
      </div>
    </nav>
  );
}

function LoadingState({ ticker }: { ticker: string }) {
  return (
    <div className="wrap loading-state" role="status">
      <h1>Reading {ticker}&rsquo;s filings</h1>
      <p>Pulling financial statements from the SEC and the latest price. A company you haven&rsquo;t opened before takes a few seconds.</p>
      <div className="loading-ruler" aria-hidden="true" />
      <div className="loading-grid">
        {Array.from({ length: 4 }, (_, index) => <SkeletonText key={index} paragraph lineCount={3} />)}
      </div>
    </div>
  );
}

function ErrorState({ ticker, error, retry }: { ticker: string; error: string; retry: () => void }) {
  return (
    <div className="wrap error-state">
      <h1>Couldn&rsquo;t analyze {ticker}</h1>
      <p role="alert">{error}</p>
      <p>BullCase covers US-listed companies that file annual reports with the SEC. Funds and recent listings usually don&rsquo;t have enough history.</p>
      <Button renderIcon={Renew} onClick={retry}>Try again</Button>
    </div>
  );
}
