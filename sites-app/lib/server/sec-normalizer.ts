export type FinancialValues = Record<string, number | undefined>;

export type SecPoint = {
  form?: string;
  fy?: number | string;
  fp?: string;
  filed?: string;
  val?: number | string;
  accn?: string;
  start?: string;
  end?: string;
  frame?: string;
};

export type SecFact = {
  units?: Record<string, SecPoint[] | undefined>;
};

export type SecCompanyFacts = {
  cik: number | string;
  facts?: { "us-gaap"?: Record<string, SecFact> };
};

export type NormalizedPeriod = {
  fiscal_year: number;
  fiscal_quarter?: 1 | 2 | 3 | 4;
  period_type: "FY" | "Q1" | "Q2" | "Q3" | "Q4";
  period_end: string | null;
  filed_at: string | null;
  accession_number: string | null;
  form: string;
  currency: "USD";
  values: FinancialValues;
  provenance: Record<string, Record<string, string>>;
};

type MetricDefinition = {
  period: "duration" | "instant";
  unit: "USD" | "shares" | "USD/shares";
  tags: string[];
};

type StockSplitEvent = {
  effectiveDate: string;
  ratio: number;
};

const ANNUAL_FORMS = new Set(["10-K", "20-F", "40-F"]);
const QUARTERLY_FORMS = new Set(["10-Q"]);

const METRICS: Record<string, MetricDefinition> = {
  revenue: {
    period: "duration",
    unit: "USD",
    tags: [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
      "SalesRevenueGoodsNet",
      "SalesRevenueServicesNet",
      "RegulatedAndUnregulatedOperatingRevenue",
      "HealthCareOrganizationRevenue",
    ],
  },
  gross_profit: {
    period: "duration",
    unit: "USD",
    tags: ["GrossProfit"],
  },
  operating_income: {
    period: "duration",
    unit: "USD",
    tags: ["OperatingIncomeLoss"],
  },
  net_income: {
    period: "duration",
    unit: "USD",
    tags: ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"],
  },
  operating_cash_flow: {
    period: "duration",
    unit: "USD",
    tags: [
      "NetCashProvidedByUsedInOperatingActivities",
      "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ],
  },
  capex: {
    period: "duration",
    unit: "USD",
    tags: [
      "PaymentsToAcquirePropertyPlantAndEquipment",
      "PaymentsForAdditionsToPropertyPlantAndEquipment",
      "PaymentsToAcquireProductiveAssets",
      "PaymentsToAcquirePropertyPlantAndEquipmentAndIntangibleAssets",
    ],
  },
  dividends_paid: {
    period: "duration",
    unit: "USD",
    tags: ["PaymentsOfDividends", "PaymentsOfDividendsCommonStock", "PaymentsOfOrdinaryDividends"],
  },
  share_repurchases: {
    period: "duration",
    unit: "USD",
    tags: ["PaymentsForRepurchaseOfCommonStock"],
  },
  cash: {
    period: "instant",
    unit: "USD",
    tags: [
      "CashAndCashEquivalentsAtCarryingValue",
      "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
    ],
  },
  short_term_investments: {
    period: "instant",
    unit: "USD",
    tags: [
      "ShortTermInvestments",
      "MarketableSecuritiesCurrent",
      "AvailableForSaleSecuritiesCurrent",
      "MarketableSecurities",
    ],
  },
  cash_and_investments: {
    period: "instant",
    unit: "USD",
    tags: ["CashCashEquivalentsAndShortTermInvestments"],
  },
  total_assets: {
    period: "instant",
    unit: "USD",
    tags: ["Assets"],
  },
  current_assets: {
    period: "instant",
    unit: "USD",
    tags: ["AssetsCurrent"],
  },
  total_liabilities: {
    period: "instant",
    unit: "USD",
    tags: ["Liabilities"],
  },
  current_liabilities: {
    period: "instant",
    unit: "USD",
    tags: ["LiabilitiesCurrent"],
  },
  equity: {
    period: "instant",
    unit: "USD",
    tags: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
  },
  long_term_debt: {
    period: "instant",
    unit: "USD",
    tags: [
      "LongTermDebtAndFinanceLeaseObligationsNoncurrent",
      "LongTermDebtNoncurrent",
      "LongTermDebtAndCapitalLeaseObligationsNoncurrent",
      "LongTermDebtAndCapitalLeaseObligations",
    ],
  },
  current_debt: {
    period: "instant",
    unit: "USD",
    tags: [
      "LongTermDebtAndFinanceLeaseObligationsCurrent",
      "LongTermDebtCurrent",
      "LongTermDebtAndCapitalLeaseObligationsCurrent",
    ],
  },
  short_term_borrowings: {
    period: "instant", unit: "USD", tags: ["ShortTermBorrowings", "ShortTermDebtCurrent"],
  },
  commercial_paper: {
    period: "instant", unit: "USD", tags: ["CommercialPaper"],
  },
  inventory: {
    period: "instant",
    unit: "USD",
    tags: ["InventoryNet"],
  },
  accounts_receivable: {
    period: "instant",
    unit: "USD",
    tags: ["AccountsReceivableNetCurrent", "AccountsNotesAndLoansReceivableNetCurrent"],
  },
  diluted_shares: {
    period: "duration",
    unit: "shares",
    tags: ["WeightedAverageNumberOfDilutedSharesOutstanding"],
  },
  diluted_eps: {
    period: "duration",
    unit: "USD/shares",
    tags: ["EarningsPerShareDiluted"],
  },
  shares_outstanding: {
    period: "instant",
    unit: "shares",
    tags: ["CommonStockSharesOutstanding", "EntityCommonStockSharesOutstanding"],
  },
};

function parseDate(value: string | undefined): number | null {
  if (!value) return null;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function durationDays(point: SecPoint): number | null {
  const start = parseDate(point.start);
  const end = parseDate(point.end);
  if (start == null || end == null) return null;
  return Math.round((end - start) / 86_400_000);
}

function secNumber(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

function isUsableAnnualPoint(point: SecPoint, period: MetricDefinition["period"]): boolean {
  if (!ANNUAL_FORMS.has(String(point.form)) || point.fp !== "FY" || !point.end) return false;
  if (secNumber(point.val) == null) return false;
  if (period === "instant") return !point.start;
  const days = durationDays(point);
  return days != null && days >= 300 && days <= 400;
}

function pointYear(point: SecPoint): number | null {
  const endYear = Number(String(point.end ?? "").slice(0, 4));
  if (Number.isInteger(endYear) && endYear >= 1900 && endYear <= 2200) return endYear;
  const fiscalYear = Number(point.fy);
  return Number.isInteger(fiscalYear) ? fiscalYear : null;
}

function pointFiscalYear(point: SecPoint): number | null {
  const fiscalYear = Number(point.fy);
  if (Number.isInteger(fiscalYear) && fiscalYear >= 1900 && fiscalYear <= 2200) return fiscalYear;
  return pointYear(point);
}

function pointQuarter(point: SecPoint): 1 | 2 | 3 | null {
  if (point.fp === "Q1") return 1;
  if (point.fp === "Q2") return 2;
  if (point.fp === "Q3") return 3;
  return null;
}

function isBetterPoint(candidate: SecPoint, current: SecPoint): boolean {
  const candidateFiled = String(candidate.filed ?? "");
  const currentFiled = String(current.filed ?? "");
  if (candidateFiled !== currentFiled) return candidateFiled > currentFiled;

  const candidateEnd = String(candidate.end ?? "");
  const currentEnd = String(current.end ?? "");
  if (candidateEnd !== currentEnd) return candidateEnd > currentEnd;

  const candidateFrame = String(candidate.frame ?? "");
  const currentFrame = String(current.frame ?? "");
  if (Boolean(candidateFrame) !== Boolean(currentFrame)) return Boolean(candidateFrame);

  return String(candidate.accn ?? "") > String(current.accn ?? "");
}

function annualPoints(fact: SecFact | undefined, definition: MetricDefinition): SecPoint[] {
  const rows = fact?.units?.[definition.unit] ?? [];
  const byPeriodEnd = new Map<string, SecPoint>();

  for (const point of rows) {
    if (!isUsableAnnualPoint(point, definition.period)) continue;
    const key = String(point.end);
    const current = byPeriodEnd.get(key);
    if (!current || isBetterPoint(point, current)) byPeriodEnd.set(key, point);
  }

  const byYear = new Map<number, SecPoint>();
  for (const point of byPeriodEnd.values()) {
    const year = pointYear(point);
    if (year == null) continue;
    const current = byYear.get(year);
    if (!current || String(point.end) > String(current.end)) byYear.set(year, point);
  }

  return [...byYear.values()].sort((left, right) => (pointYear(left) ?? 0) - (pointYear(right) ?? 0));
}

function quarterlyPoints(
  fact: SecFact | undefined,
  definition: MetricDefinition,
  mode: "direct" | "cumulative",
  identities: Map<string, SecPoint>,
) {
  const rows = fact?.units?.[definition.unit] ?? [];
  const byQuarter = new Map<string, SecPoint>();

  for (const point of rows) {
    if (!QUARTERLY_FORMS.has(String(point.form)) || !point.end) continue;
    if (secNumber(point.val) == null) continue;
    const identity = identities.get(point.end) ?? point;
    const fiscalYear = pointFiscalYear(identity);
    const quarter = pointQuarter(identity);
    if (fiscalYear == null || quarter == null) continue;

    if (definition.period === "instant") {
      if (point.start) continue;
    } else {
      const days = durationDays(point);
      if (days == null) continue;
      const direct = days >= 60 && days <= 120;
      const expectedMinimum = quarter === 1 ? 60 : quarter === 2 ? 140 : 220;
      const expectedMaximum = quarter === 1 ? 120 : quarter === 2 ? 220 : 320;
      const cumulative = days >= expectedMinimum && days <= expectedMaximum;
      if (mode === "direct" ? !direct : !cumulative) continue;
    }

    const key = `${fiscalYear}-Q${quarter}`;
    const current = byQuarter.get(key);
    if (!current || isBetterPoint(point, current)) byQuarter.set(key, point);
  }

  return byQuarter;
}

function setDerivedValue(
  values: FinancialValues,
  provenance: NormalizedPeriod["provenance"],
  key: string,
  value: number | undefined,
  formula: string,
) {
  if (value == null || !Number.isFinite(value)) return;
  values[key] = value;
  provenance[key] = { formula };
}

function stockSplitEvents(facts: Record<string, SecFact>): StockSplitEvent[] {
  const rows = facts.StockholdersEquityNoteStockSplitConversionRatio1?.units?.pure ?? [];
  const events = rows
    .map((point) => ({ effectiveDate: String(point.end ?? ""), ratio: Number(point.val) }))
    .filter((event) => event.effectiveDate && Number.isFinite(event.ratio) && event.ratio > 0 && event.ratio !== 1)
    .sort((left, right) => left.effectiveDate.localeCompare(right.effectiveDate));

  const deduplicated: StockSplitEvent[] = [];
  for (const event of events) {
    const prior = deduplicated.at(-1);
    const daysApart = prior
      ? Math.abs((Date.parse(`${event.effectiveDate}T00:00:00Z`) - Date.parse(`${prior.effectiveDate}T00:00:00Z`)) / 86_400_000)
      : Number.POSITIVE_INFINITY;
    if (prior && prior.ratio === event.ratio && daysApart <= 180) {
      deduplicated[deduplicated.length - 1] = event;
    } else {
      deduplicated.push(event);
    }
  }
  return deduplicated;
}

function adjustMetricForStockSplits(
  values: FinancialValues,
  provenance: NormalizedPeriod["provenance"],
  metric: "diluted_shares" | "shares_outstanding" | "diluted_eps",
  events: StockSplitEvent[],
  fallbackFiledAt: string | undefined,
) {
  const value = values[metric];
  if (value == null || !Number.isFinite(value)) return;
  const filedAt = provenance[metric]?.filed || fallbackFiledAt || "";
  const applicable = events.filter((event) => !filedAt || filedAt < event.effectiveDate);
  if (!applicable.length) return;
  const factor = applicable.reduce((product, event) => product * event.ratio, 1);
  values[metric] = metric === "diluted_eps" ? value / factor : value * factor;
  const splitSummary = applicable.map((event) => `${event.ratio}x on ${event.effectiveDate}`).join(", ");
  provenance[metric] = {
    ...provenance[metric],
    formula: `split-adjusted using ${splitSummary}`,
  };
}

function adjustForStockSplits(
  values: FinancialValues,
  provenance: NormalizedPeriod["provenance"],
  events: StockSplitEvent[],
  fallbackFiledAt: string | undefined,
) {
  adjustMetricForStockSplits(values, provenance, "diluted_shares", events, fallbackFiledAt);
  adjustMetricForStockSplits(values, provenance, "shares_outstanding", events, fallbackFiledAt);
  adjustMetricForStockSplits(values, provenance, "diluted_eps", events, fallbackFiledAt);
}

const LONG_TERM_DEBT_INCLUDING_CURRENT_DEFINITION: MetricDefinition = {
  period: "instant",
  unit: "USD",
  tags: ["LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities"],
};

type ReportedCombinedTotals = {
  longTermDebtIncludingCurrent?: {
    value: number;
    provenance: Record<string, string>;
  };
};

function deriveFinancialValues(
  values: FinancialValues,
  provenance: NormalizedPeriod["provenance"],
  combined: ReportedCombinedTotals = {},
) {
  if (values.operating_cash_flow != null && values.capex != null) {
    setDerivedValue(
      values,
      provenance,
      "free_cash_flow",
      values.operating_cash_flow - Math.abs(values.capex),
      "operating_cash_flow - abs(capex)",
    );
  }
  if (values.diluted_eps == null && values.net_income != null && values.diluted_shares) {
    setDerivedValue(
      values,
      provenance,
      "diluted_eps",
      values.net_income / values.diluted_shares,
      "net_income / diluted_shares",
    );
  }

  // A directly reported combined total replaces cash + short-term investments without double counting.
  // A missing investment tag is not a reported zero (issuer extensions may be absent).
  let cashAndInvestments = values.cash_and_investments;
  if (cashAndInvestments == null) {
    cashAndInvestments = values.cash != null && values.short_term_investments != null
      ? values.cash + values.short_term_investments : undefined;
    setDerivedValue(
      values,
      provenance,
      "cash_and_investments",
      cashAndInvestments,
      "cash + short_term_investments",
    );
    if (cashAndInvestments == null) {
      provenance.cash_and_investments = { status: "unavailable", reason: "Complete cash and current investments were not returned by SEC Company Facts." };
    }
  }

  const shortTerm = values.short_term_borrowings ?? values.commercial_paper;
  if (shortTerm != null) {
    setDerivedValue(values, provenance, "current_debt", (values.current_debt ?? 0) + shortTerm,
      "current portion of long-term debt + (short_term_borrowings or commercial_paper)");
  }

  let totalDebt: number | undefined;
  if (values.long_term_debt != null) {
    totalDebt = values.long_term_debt + (values.current_debt ?? 0);
    setDerivedValue(
      values,
      provenance,
      "total_debt",
      totalDebt,
      "long_term_debt + current_debt",
    );
  } else if (combined.longTermDebtIncludingCurrent != null) {
    // LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities already includes the current portion of long-term debt.
    totalDebt = combined.longTermDebtIncludingCurrent.value + (shortTerm ?? 0);
    values.total_debt = totalDebt;
    provenance.total_debt = shortTerm == null
      ? combined.longTermDebtIncludingCurrent.provenance
      : {
          ...combined.longTermDebtIncludingCurrent.provenance,
          formula: "long_term_debt_including_current + (short_term_borrowings or commercial_paper)",
        };
  } else {
    totalDebt = values.current_debt;
    setDerivedValue(
      values,
      provenance,
      "total_debt",
      totalDebt,
      "long_term_debt + current_debt",
    );
  }

  if (totalDebt != null && cashAndInvestments != null) {
    setDerivedValue(
      values,
      provenance,
      "net_debt",
      totalDebt - cashAndInvestments,
      "total_debt - cash_and_investments",
    );
  }
  if (values.current_assets != null && values.current_liabilities != null) {
    setDerivedValue(
      values,
      provenance,
      "working_capital",
      values.current_assets - values.current_liabilities,
      "current_assets - current_liabilities",
    );
  }
}

export function normalizeCompanyFacts(payload: SecCompanyFacts): NormalizedPeriod[] {
  const facts = payload?.facts?.["us-gaap"] ?? {};
  const splits = stockSplitEvents(facts);
  const years = new Map<
    number,
    {
      values: FinancialValues;
      provenance: NormalizedPeriod["provenance"];
      meta: SecPoint;
      instantEnds: Record<string, string | undefined>;
      combined: ReportedCombinedTotals;
      combinedDebtEnd?: string;
    }
  >();

  for (const [metric, definition] of Object.entries(METRICS)) {
    const pointsByYear = new Map<number, { point: SecPoint; tag: string }>();

    for (const tag of definition.tags) {
      for (const point of annualPoints(facts[tag], definition)) {
        const year = pointYear(point);
        if (year == null || pointsByYear.has(year)) continue;
        pointsByYear.set(year, { point, tag });
      }
    }

    for (const [year, { point, tag }] of pointsByYear) {
      const bucket = years.get(year) ?? { values: {}, provenance: {}, meta: point, instantEnds: {}, combined: {} };
      bucket.values[metric] = Number(point.val);
      if (definition.period === "instant") bucket.instantEnds[metric] = point.end;
      bucket.provenance[metric] = {
        provider: "SEC EDGAR Company Facts",
        taxonomy: `us-gaap:${tag}`,
        accession_number: point.accn ?? "",
        filed: point.filed ?? "",
        source_url: `https://www.sec.gov/Archives/edgar/data/${Number(payload.cik)}/${String(point.accn ?? "").replaceAll("-", "")}`,
      };
      if (String(point.end) > String(bucket.meta.end)) bucket.meta = point;
      years.set(year, bucket);
    }
  }

  for (const tag of LONG_TERM_DEBT_INCLUDING_CURRENT_DEFINITION.tags) {
    for (const point of annualPoints(facts[tag], LONG_TERM_DEBT_INCLUDING_CURRENT_DEFINITION)) {
      const year = pointYear(point);
      if (year == null) continue;
      const bucket = years.get(year);
      if (!bucket || bucket.combined.longTermDebtIncludingCurrent != null) continue;
      bucket.combinedDebtEnd = point.end;
      bucket.combined.longTermDebtIncludingCurrent = {
        value: Number(point.val),
        provenance: {
          provider: "SEC EDGAR Company Facts",
          taxonomy: `us-gaap:${tag}`,
          accession_number: point.accn ?? "",
          filed: point.filed ?? "",
          source_url: `https://www.sec.gov/Archives/edgar/data/${Number(payload.cik)}/${String(point.accn ?? "").replaceAll("-", "")}`,
        },
      };
    }
  }

  return [...years.entries()]
    .sort(([left], [right]) => left - right)
    .map(([fiscalYear, bucket]) => {
      const values = bucket.values;
      const provenance = bucket.provenance;
      const balanceDate = bucket.meta.end;
      if (balanceDate && bucket.instantEnds.cash_and_investments && bucket.instantEnds.cash_and_investments !== balanceDate) {
        delete values.cash_and_investments;
        delete provenance.cash_and_investments;
      }
      if (balanceDate && bucket.combinedDebtEnd && bucket.combinedDebtEnd !== balanceDate) {
        delete bucket.combined.longTermDebtIncludingCurrent;
      }

      adjustForStockSplits(values, provenance, splits, bucket.meta.filed);
      deriveFinancialValues(values, provenance, bucket.combined);

      return {
        fiscal_year: fiscalYear,
        period_type: "FY" as const,
        period_end: bucket.meta.end ?? null,
        filed_at: bucket.meta.filed ?? null,
        accession_number: bucket.meta.accn ?? null,
        form: bucket.meta.form ?? "10-K",
        currency: "USD" as const,
        values,
        provenance,
      };
    })
    .filter((period) =>
      [
        period.values.revenue,
        period.values.operating_income,
        period.values.net_income,
        period.values.operating_cash_flow,
      ].some((value) => value != null),
    )
    .slice(-10);
}

export function normalizeQuarterlyCompanyFacts(payload: SecCompanyFacts): NormalizedPeriod[] {
  const facts = payload?.facts?.["us-gaap"] ?? {};
  const splits = stockSplitEvents(facts);
  // SEC fy/fp describe the filing, including comparative prior-year facts.
  // The earliest filing for each period end supplies its original fiscal identity.
  const identities = new Map<string, SecPoint>();
  for (const fact of Object.values(facts)) {
    for (const point of Object.values(fact.units ?? {}).flat()) {
      if (!point || point.form !== "10-Q" || !point.end || !pointQuarter(point)) continue;
      const current = identities.get(point.end);
      if (!current || String(point.filed ?? "") < String(current.filed ?? "")) identities.set(point.end, point);
    }
  }
  const quarters = new Map<
    string,
    {
      fiscalYear: number;
      quarter: 1 | 2 | 3 | 4;
      values: FinancialValues;
      provenance: NormalizedPeriod["provenance"];
      meta: SecPoint;
      combined: ReportedCombinedTotals;
    }
  >();

  const writeMetric = (
    metric: string,
    fiscalYear: number,
    quarter: 1 | 2 | 3 | 4,
    value: number,
    point: SecPoint,
    tag: string,
    formula?: string,
  ) => {
    if (!Number.isFinite(value)) return;
    const key = `${fiscalYear}-Q${quarter}`;
    const bucket = quarters.get(key) ?? { fiscalYear, quarter, values: {}, provenance: {}, meta: point, combined: {} };
    if (bucket.values[metric] != null) return;
    bucket.values[metric] = value;
    bucket.provenance[metric] = {
      provider: "SEC EDGAR Company Facts",
      taxonomy: `us-gaap:${tag}`,
      accession_number: point.accn ?? "",
      filed: point.filed ?? "",
      source_url: `https://www.sec.gov/Archives/edgar/data/${Number(payload.cik)}/${String(point.accn ?? "").replaceAll("-", "")}`,
      ...(formula ? { formula } : {}),
    };
    if (String(point.end) > String(bucket.meta.end)) bucket.meta = point;
    quarters.set(key, bucket);
  };

  for (const [metric, definition] of Object.entries(METRICS)) {
    const direct = new Map<string, { point: SecPoint; tag: string }>();
    const cumulative = new Map<string, { point: SecPoint; tag: string }>();
    const annual = new Map<number, { point: SecPoint; tag: string }>();

    for (const tag of definition.tags) {
      for (const [key, point] of quarterlyPoints(facts[tag], definition, "direct", identities)) {
        if (!direct.has(key)) direct.set(key, { point, tag });
      }
      if (definition.period === "duration") {
        for (const [key, point] of quarterlyPoints(facts[tag], definition, "cumulative", identities)) {
          if (!cumulative.has(key)) cumulative.set(key, { point, tag });
        }
      }
      for (const point of annualPoints(facts[tag], definition)) {
        const fiscalYear = pointYear(point);
        if (fiscalYear != null && !annual.has(fiscalYear)) annual.set(fiscalYear, { point, tag });
      }
    }

    const fiscalYears = new Set<number>();
    for (const key of [...direct.keys(), ...cumulative.keys()]) fiscalYears.add(Number(key.split("-Q")[0]));
    for (const fiscalYear of annual.keys()) fiscalYears.add(fiscalYear);

    for (const fiscalYear of fiscalYears) {
      const quarterValues = new Map<1 | 2 | 3, number>();
      const quarterDays = new Map<1 | 2 | 3, number>();
      for (const quarter of [1, 2, 3] as const) {
        const key = `${fiscalYear}-Q${quarter}`;
        const directValue = direct.get(key);
        if (directValue) {
          const value = Number(directValue.point.val);
          quarterValues.set(quarter, value);
          quarterDays.set(quarter, (durationDays(directValue.point) ?? 0) + 1);
          writeMetric(metric, fiscalYear, quarter, value, directValue.point, directValue.tag);
          continue;
        }

        const cumulativeValue = cumulative.get(key);
        if (!cumulativeValue) continue;
        const current = Number(cumulativeValue.point.val);
        const priorPoint = cumulative.get(`${fiscalYear}-Q${quarter - 1}`)?.point;
        const prior = quarter === 1 ? 0 : Number(priorPoint?.val);
        if (quarter > 1 && !Number.isFinite(prior)) continue;
        // Weighted-average shares are averages, not additive cash-flow amounts.
        const currentDays = (durationDays(cumulativeValue.point) ?? 0) + 1;
        const priorDays = priorPoint ? (durationDays(priorPoint) ?? 0) + 1 : 0;
        const days = currentDays - priorDays;
        if (days <= 0) continue;
        const value = metric === "diluted_shares"
          ? (current * currentDays - prior * priorDays) / days : current - prior;
        quarterValues.set(quarter, value);
        quarterDays.set(quarter, days);
        writeMetric(
          metric,
          fiscalYear,
          quarter,
          value,
          cumulativeValue.point,
          cumulativeValue.tag,
          metric === "diluted_shares" ? "day-weighted year-to-date shares less prior year-to-date shares"
            : quarter === 1 ? "reported first-quarter value" : `year-to-date Q${quarter} minus year-to-date Q${quarter - 1}`,
        );
      }

      const annualValue = annual.get(fiscalYear);
      if (!annualValue) continue;
      if (definition.period === "instant") {
        writeMetric(metric, fiscalYear, 4, Number(annualValue.point.val), annualValue.point, annualValue.tag);
        continue;
      }
      if (![1, 2, 3].every((quarter) => quarterValues.has(quarter as 1 | 2 | 3))) continue;
      const firstNineMonths = [...quarterValues.values()].reduce((sum, value) => sum + value, 0);
      const annualDays = (durationDays(annualValue.point) ?? 0) + 1;
      const nineMonthDays = [...quarterDays.values()].reduce((sum, days) => sum + days, 0);
      const fourthQuarterDays = annualDays - nineMonthDays;
      if (metric === "diluted_shares" && fourthQuarterDays <= 0) continue;
      const q4 = metric === "diluted_shares"
        ? (Number(annualValue.point.val) * annualDays - [...quarterValues].reduce((sum, [q, value]) => sum + value * (quarterDays.get(q) ?? 0), 0)) / fourthQuarterDays
        : Number(annualValue.point.val) - firstNineMonths;
      if (metric === "diluted_shares" && q4 <= 0) continue;
      writeMetric(
        metric,
        fiscalYear,
        4,
        q4,
        annualValue.point,
        annualValue.tag,
        metric === "diluted_shares" ? "day-weighted fiscal-year shares less Q1, Q2 and Q3 shares" : "fiscal-year value minus Q1, Q2 and Q3",
      );
    }
  }

  for (const tag of LONG_TERM_DEBT_INCLUDING_CURRENT_DEFINITION.tags) {
    for (const [key, point] of quarterlyPoints(facts[tag], LONG_TERM_DEBT_INCLUDING_CURRENT_DEFINITION, "direct", identities)) {
      const bucket = quarters.get(key);
      if (!bucket || bucket.combined.longTermDebtIncludingCurrent != null) continue;
      if (bucket.meta.end && point.end && point.end !== bucket.meta.end) continue;
      bucket.combined.longTermDebtIncludingCurrent = {
        value: Number(point.val),
        provenance: {
          provider: "SEC EDGAR Company Facts",
          taxonomy: `us-gaap:${tag}`,
          accession_number: point.accn ?? "",
          filed: point.filed ?? "",
          source_url: `https://www.sec.gov/Archives/edgar/data/${Number(payload.cik)}/${String(point.accn ?? "").replaceAll("-", "")}`,
        },
      };
    }
    for (const point of annualPoints(facts[tag], LONG_TERM_DEBT_INCLUDING_CURRENT_DEFINITION)) {
      const fiscalYear = pointYear(point);
      if (fiscalYear == null) continue;
      const bucket = quarters.get(`${fiscalYear}-Q4`);
      if (!bucket || bucket.combined.longTermDebtIncludingCurrent != null) continue;
      if (bucket.meta.end && point.end && point.end !== bucket.meta.end) continue;
      bucket.combined.longTermDebtIncludingCurrent = {
        value: Number(point.val),
        provenance: {
          provider: "SEC EDGAR Company Facts",
          taxonomy: `us-gaap:${tag}`,
          accession_number: point.accn ?? "",
          filed: point.filed ?? "",
          source_url: `https://www.sec.gov/Archives/edgar/data/${Number(payload.cik)}/${String(point.accn ?? "").replaceAll("-", "")}`,
        },
      };
    }
  }

  return [...quarters.values()]
    .sort((left, right) => left.fiscalYear - right.fiscalYear || left.quarter - right.quarter)
    .map((bucket) => {
      adjustForStockSplits(bucket.values, bucket.provenance, splits, bucket.meta.filed);
      deriveFinancialValues(bucket.values, bucket.provenance, bucket.combined);
      return {
        fiscal_year: bucket.fiscalYear,
        fiscal_quarter: bucket.quarter,
        period_type: `Q${bucket.quarter}` as "Q1" | "Q2" | "Q3" | "Q4",
        period_end: bucket.meta.end ?? null,
        filed_at: bucket.meta.filed ?? null,
        accession_number: bucket.meta.accn ?? null,
        form: bucket.quarter === 4 ? "10-K" : bucket.meta.form ?? "10-Q",
        currency: "USD" as const,
        values: bucket.values,
        provenance: bucket.provenance,
      };
    })
    .filter((period) =>
      [period.values.revenue, period.values.operating_income, period.values.net_income, period.values.operating_cash_flow]
        .some((value) => value != null),
    )
    .slice(-24);
}
