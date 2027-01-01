import "server-only";
import { db } from "../db";
import { todayKey } from "../dates";
import { collegeZone } from "../on-the-rolls";
import { offeredAmounts, type OfferedAmounts } from "../year-account-heads";
import { academicYears, factGroup, MAX_WINDOW_YEARS } from "./context";
import type { Entered } from "./entered";

const lakhsOf = (paise: number) => Math.round((paise / 100 / 100_000) * 100) / 100;

/** What one financial year cost (₹ lakh), as the audited accounts say it; `year` is the one its April falls in. Null: not typed. */
export type SpendingYear = { year: number; total: number | null; infra: number | null; maintenance: number | null };
type Amount = "total" | "infra" | "maintenance";
const TYPED_AS = { total: "NON_SALARY_EXPENDITURE_LAKHS", infra: "INFRA_EXPENDITURE_LAKHS", maintenance: "MAINTENANCE_EXPENDITURE_LAKHS" } as const;

/**
 * WHAT THE COLLEGE SPENT, from the audited amounts the coordinator types for each financial year, and from nothing else:
 * purchase bills are only a part of what a college spends, and buildings and works never stand in the asset register.
 * A share is right only where both its amounts cover the same years, so an amount typed for other years than the total
 * has no sum, and `missing` names the years. A total typed for the whole window before amounts were typed by year
 * stands until the first year is typed.
 */
export function spendingOf(entered: Entered, years: readonly number[]): { years: SpendingYear[]; sum: Record<Amount, number | null>; missing: Partial<Record<Amount, number[]>> } {
  const typed = (of: Amount, year: number) => entered.byYear?.[TYPED_AS[of]]?.[year]?.value ?? null;
  const rows = years.map((year) => ({ year, total: typed("total", year), infra: typed("infra", year), maintenance: typed("maintenance", year) }));
  if (!rows.some((r) => r.total !== null || r.infra !== null || r.maintenance !== null)) {
    const whole = (of: Amount) => entered[TYPED_AS[of]]?.value ?? null;
    return { years: rows, sum: { total: whole("total"), infra: whole("infra"), maintenance: whole("maintenance") }, missing: {} };
  }
  const missing: Partial<Record<Amount, number[]>> = {};
  const sumOf = (of: Amount): number | null => {
    const has = rows.filter((r) => r[of] !== null);
    if (!has.length) return null;
    const apart = rows.filter((r) => (r[of] === null) !== (r.total === null)).map((r) => r.year);
    if (apart.length) {
      missing[of] = apart;
      return null;
    }
    return Math.round(has.reduce((a, r) => a + r[of]!, 0) * 100) / 100;
  };
  return { years: rows, sum: { total: sumOf("total"), infra: sumOf("infra"), maintenance: sumOf("maintenance") }, missing };
}

/**
 * The financial years of a cycle that are over by the college's own calendar, so that their accounts can have been
 * audited, each with the bills recorded in it (₹ lakh; null: none) and the amounts the accounts office typed by head:
 * a help to the one who types, never a figure. A figure is only what the coordinator saved, so that a paper in progress
 * does not move when the accounts office types.
 */
export async function yearsToType(schoolId: string, windowFrom: string, windowTo: string): Promise<{ year: number; billsLakhs: number | null; accounts?: OfferedAmounts }[]> {
  const today = todayKey(await collegeZone(schoolId));
  const years = academicYears(windowFrom, windowTo).slice(0, MAX_WINDOW_YEARS).filter((y) => today >= `${y + 1}-04-01`);
  if (!years.length) return [];
  const [bills, offered] = await Promise.all([
    db.purchaseRecord.groupBy({ by: ["dateKey"], where: { schoolId, dateKey: { gte: `${years[0]}-04-01`, lte: `${years.at(-1)! + 1}-03-31` } }, _sum: { totalPaise: true } }),
    offeredAmounts(schoolId, years),
  ]);
  return years.map((year) => {
    const of = bills.filter((b) => b.dateKey >= `${year}-04-01` && b.dateKey <= `${year + 1}-03-31`);
    return { year, billsLakhs: of.length ? lakhsOf(of.reduce((a, b) => a + (b._sum.totalPaise ?? 0), 0)) : null, ...(offered.has(year) ? { accounts: offered.get(year) } : {}) };
  });
}

/** What was spent on the campus, and the computers for students: both only as the coordinator types them with their document. */
export const campus = factGroup("campus", ["infraLakhs", "computers", "nonSalaryLakhs", "maintenanceLakhs"], (c, { set, because }) => {
  const spent = spendingOf(c.entered, c.years);
  for (const [of, fact] of [["total", "nonSalaryLakhs"], ["infra", "infraLakhs"], ["maintenance", "maintenanceLakhs"]] as const) {
    set(fact, spent.sum[of], { source: "ENTERED" });
    if (spent.sum[of] === null) because(fact, spent.missing[of] ? `years:${spent.missing[of].join(",")}` : "entered");
  }
  // The asset register does not say what is a computer, nor whether students use it: the typed number is laid over this.
  set("computers", null);
  because("computers", "entered");
});
