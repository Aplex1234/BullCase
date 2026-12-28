import { requestProviderText } from "./provider-http.ts";
import { DEFAULT_USER_AGENT } from "./sec-client.ts";

export const googleNewsClient = {
  getIndustryFeed(query: string, ticker?: string | null) {
    const params = new URLSearchParams({ q: `${query} stocks`, hl: "en-US", gl: "US", ceid: "US:en" });
    return requestProviderText({
      provider: "Google News",
      operation: "industry_news",
      ticker,
      url: `https://news.google.com/rss/search?${params}`,
      headers: {
        Accept: "application/rss+xml, application/xml, text/xml",
        "User-Agent": DEFAULT_USER_AGENT,
      },
      timeoutMs: 7_000,
    });
  },
};
