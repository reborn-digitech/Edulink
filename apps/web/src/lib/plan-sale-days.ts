import "server-only";
import { db } from "./db";

/**
 * THE DAYS THE SALE RESTS ON (decision 0012): the first day people could buy a plan, and the day the sale for a child under
 * eighteen opened, both on the platform's one settings row (GigSettings.plansFirstOnSaleAt and minorSaleOpenedAt) and both
 * written when the sale opens, in a later release; until then each is null on every copy. The office's line on who may
 * enroll (point 25) is drawn only once the first is on record, and the sale for a younger pupil is shut while the second is
 * null.
 *
 * Under the test runner a suite sets them through setPlanSaleDaysForTests, as the sale's prices are read, so that no suite
 * writes the stored row (the platform's own, on the database the owner tests by hand).
 */
export type PlanSaleDays = { firstOnSale: Date | null; minorSaleOpened: Date | null };

const TEST_KEY = "__edulinkPlanSaleDaysForTests";

/** FOR THE TEST SUITES ONLY: the two days as a suite wants them, or null to read the row. Refused outside the test runner. */
export function setPlanSaleDaysForTests(value: PlanSaleDays | null): void {
  if (!process.env.VITEST) throw new Error("setPlanSaleDaysForTests is for the test suites alone");
  (globalThis as Record<string, unknown>)[TEST_KEY] = value;
}

/** The two days, from the settings row (absent: neither), or from the suite's seam under the test runner. */
export async function planSaleDays(): Promise<PlanSaleDays> {
  if (process.env.VITEST) {
    const forTests = (globalThis as Record<string, unknown>)[TEST_KEY] as PlanSaleDays | null | undefined;
    if (forTests) return forTests;
  }
  const row = await db.gigSettings.findUnique({ where: { id: "gigs" }, select: { plansFirstOnSaleAt: true, minorSaleOpenedAt: true } });
  return { firstOnSale: row?.plansFirstOnSaleAt ?? null, minorSaleOpened: row?.minorSaleOpenedAt ?? null };
}
