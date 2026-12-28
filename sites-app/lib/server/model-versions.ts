export const ANALYSIS_SCHEMA_VERSION = 10;
export const NORMALIZATION_VERSION = "sec-normalizer-1.3";
export const FINANCIAL_CACHE_VERSION = "sec-normalizer-1.3:balance-totals-v2";
export const VALUATION_MODEL_VERSION = "valuation-0.3.0";
export const SCORE_MODEL_VERSION = "score-peg-1.1";

export const COMPONENT_SOURCE_VERSIONS = {
  quote: "yahoo-quote-1.0",
  analyst_estimates: "nasdaq-estimates-1.0",
  comps: "comps-engine-5.1",
  risks: "sec-risk-themes-2.3",
  news: "news-aggregate-1.3",
} as const;
