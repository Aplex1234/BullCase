import assert from "node:assert/strict";
import test from "node:test";
import { isEmail, withSecContact } from "../../scripts/setup.mjs";
import { axisMoney, compactMoney, signedPercent } from "../lib/format.ts";
import { projectMultipleValuation } from "../lib/multiple-valuation.ts";
import { COMPANY_PAGES, companyPath, parseRoute } from "../lib/routes.ts";
import { spreadLabels } from "../lib/ruler.ts";
import { parseWatchlist, toggleWatched, WATCHLIST_LIMIT } from "../lib/watchlist.ts";

test("every company page address round-trips", () => {
  for (const { key } of COMPANY_PAGES) assert.deepEqual(parseRoute(companyPath("BRK.B", key)), { ticker: "BRK.B", page: key });
  assert.deepEqual(parseRoute("/stock/aapl"), { ticker: "AAPL", page: "overview" });
});

test("unusable addresses fall back to the home page", () => {
  for (const path of ["/", "/stock", "/stock/%E0%A4%A", "/stock/%3Cscript%3E", "/other/AAPL"]) {
    assert.equal(parseRoute(path).ticker, null, path);
  }
  assert.equal(parseRoute("/stock/AAPL/nonsense").page, "overview");
});

test("the watchlist toggles, stays bounded and survives bad storage", () => {
  const apple = { ticker: "AAPL", name: "Apple Inc." };
  assert.deepEqual(toggleWatched([], apple), [apple]);
  assert.deepEqual(toggleWatched([apple], apple), []);
  const full = Array.from({ length: WATCHLIST_LIMIT }, (_, index) => ({ ticker: `T${index}`, name: "x" }));
  assert.equal(toggleWatched(full, apple).length, WATCHLIST_LIMIT);
  for (const bad of [null, "", "{", "{}", "[1,null]"]) assert.deepEqual(parseWatchlist(bad), []);
});

test("ruler labels stay apart, in order and in bounds", () => {
  for (const positions of [[7, 7.2, 7.4], [50, 51, 52], [92, 92.5, 93], [7, 63, 83]]) {
    const placed = spreadLabels(positions, 27);
    assert.ok(placed[0] >= 13.4 && placed[2] <= 86.6, String(placed));
    assert.ok(placed[1] - placed[0] >= 26.99 && placed[2] - placed[1] >= 26.99, String(placed));
  }
  assert.deepEqual(spreadLabels([7, 63, 83], 9), [7, 63, 83]);
});

test("money keeps one decimal in tables and none on round axis ticks", () => {
  assert.equal(compactMoney(112_000_000_000), "$112.0B");
  assert.equal(compactMoney(5_010_000_000_000), "$5.0T");
  assert.equal(compactMoney(12), "$12");
  assert.equal(axisMoney(300_000_000_000), "$300B");
  assert.equal(signedPercent(-0.034, 1), "\u22123.4%");
});

test("a shareholder's return follows the projected share price, including buybacks", () => {
  const result = projectMultipleValuation({
    basis: "net_income", forecastYears: 1, currentNetIncome: 100, currentEps: 1, currentShares: 100,
    currentPrice: 10, currentMarketCap: 1000, annualShareChange: -0.5, scenario: { growthRate: 0, exitPe: 10 },
  });
  assert.equal(result.projectedSharePrice, 20);
  assert.equal(result.totalUpside, 1);
});

test("setup saves the SEC contact without disturbing other settings", () => {
  assert.equal(
    withSecContact('A=1\nSEC_USER_AGENT="old"\nB=2\n', "me@example.com"),
    'A=1\nB=2\nSEC_USER_AGENT="BullCase/0.2 me@example.com"\n',
  );
  assert.ok(isEmail("me@example.com"));
  for (const bad of ["", "me", "me@x", 'a"b@example.com', "a b@example.com"]) assert.equal(isEmail(bad), false, bad);
});
