# BullCase

Type in a US-listed company and get an analysis built from its SEC filings: ten years of financials, a bear/base/bull fair-value range, close peers, earnings, news, filings and disclosed risks. It runs on your own computer, with no account and no API key.

## Run it

1. On GitHub, choose **Code**, then **Download ZIP**, and unzip it.
2. Open the folder and double-click **Start BullCase.bat** on Windows or **Start BullCase.command** on a Mac.

Your browser opens when it's ready. The first start takes a few minutes, because it downloads what the app needs, including Node.js if you don't have it. Later starts are quick. Close the window to stop the app.

Your computer may warn you about a file from the internet. On Windows, choose **More info**, then **Run anyway**. On a Mac, allow it under **System Settings > Privacy & Security**.

### From a terminal

With [Node.js](https://nodejs.org) 22.13 or newer:

```text
npm install
npm run dev
```

Then open http://localhost:3000.

### Turn on risk factors

The SEC only sends filing documents to apps that give a contact email. Everything except the Risks page works without one. To add yours:

```text
npm run setup
```

It is saved in `sites-app/.env`, which git ignores, and sent only to sec.gov. Restart the app afterwards.

### Ask questions with AI (optional)

The Ask AI page answers questions using only the company's SEC data. Add your own OpenRouter, Groq or Google AI Studio key on that page. No LLM is used for scores or valuations.

## What's on each page

| Page | What it shows |
| --- | --- |
| Overview | Fair value against today's price, share price chart, key numbers, growth and the BullCase score |
| Financials | Income statement, margins, cash flow and balance sheet, annual or quarterly, plus earnings per share and analyst estimates when Nasdaq provides them |
| Valuation | The blended fair value and its four methods, an entry price at a discount you pick, and a calculator for your own assumptions |
| Peers | Close competitors side by side, and why each was chosen |
| News, Filings, Risks | Recent stories, original SEC documents and the risk factors the company disclosed |

Your watchlist, theme and valuation assumptions are saved in your browser.

## Where the data comes from

- **SEC EDGAR**: company search, financial statements, filings and risk factors.
- **Yahoo Finance**: delayed quotes, price history, sectors, market overview and news.
- **Wikipedia**: company descriptions.
- **Google News and the Federal Reserve**: industry and policy news.
- **Nasdaq**: analyst estimates. Its service is often unreachable, and the app then says estimates are unavailable.

These are free public services that can change or go down. When one does, the app marks that part as unavailable instead of filling in a guess.

## Repository layout

- `sites-app/`: the app itself (Vinext pages, API routes, Cloudflare Worker, local D1 database, analysis engine and tests).
- `frontend/`: the shared React interface and browser-side financial utilities that `sites-app/` uses.

See [`docs/architecture-and-operations.md`](docs/architecture-and-operations.md) for request flow, caching, rate limits and deployment.

## Accuracy and provenance

SEC values are selected from annual 10-K facts, de-duplicated by fiscal year, and keep their taxonomy tag, filing date, accession number and source URL in the local database. Free cash flow and diluted EPS are derived with explicit formulas.

Comparable companies are selected dynamically from reviewed relationships, industry candidates, company descriptions, filing context, business-model overlap, and size relevance. Every selected peer carries its score factors and evidence metadata. The relevance floor permits fewer peers rather than padding the result with unrelated companies.

## Methodology

The blended fair value is 55% DCF, 20% peer P/E, 15% growth-adjusted P/E and 10% normalized P/E. The score weights are valuation 30%, quality 20%, growth 15%, financial strength 10%, capital allocation 10%, earnings quality 5%, momentum 5% and risk 5%.

## Tests

```text
npm run typecheck
npm run lint
npm test
```

These cover both packages. `npm test` runs a production build first, then the full suite, including frozen financial results for representative companies.

## Disclaimer

This software is for research and education. It is not investment advice. Verify source filings and assumptions before making financial decisions.
