/**
 * A school's price for a person's plan (decision 0012, decision 2 and point 18): the one price function every
 * reader takes the price from, and the refusals the writer names, each before the database's CHECK could answer; and a
 * restore's answer, which names the plans whose setting no longer stood against our price and was taken off, and says how
 * many pupils stay recorded as left.
 */
import { describe, expect, it } from "vitest";
import { OUR_PLAN_PRICE, planPriceProblem, schoolPlanPrices, type PlanPrice } from "./v1/school-offer";
import { operatorSchoolRestoreAnswerSchema } from "./v1/operator";

const ours = (monthPaise: number, yearPaise: number) => ({ monthPaise, yearPaise });
const discount = (discountBps: number): PlanPrice => ({ discountBps, monthPaise: null, yearPaise: null });
const own = (monthPaise: number | null, yearPaise: number | null): PlanPrice => ({ discountBps: null, monthPaise, yearPaise });

describe("the one price function", () => {
  it("₹999 at 50 % is ₹500, each period rounded half up to the whole rupee", () => {
    expect(schoolPlanPrices(ours(99_900, 999_900), discount(5000))).toEqual({ monthPaise: 50_000, yearPaise: 500_000 });
  });

  it("₹99 at 99 % is ₹1", () => {
    expect(schoolPlanPrices(ours(9_900, 99_900), discount(9900))).toEqual({ monthPaise: 100, yearPaise: 1_000 });
  });

  it("own prices come back as set", () => {
    expect(schoolPlanPrices(ours(9_900, 99_900), own(5_000, 50_000))).toEqual({ monthPaise: 5_000, yearPaise: 50_000 });
  });

  it("no setting gives ours", () => {
    expect(schoolPlanPrices(ours(9_900, 99_900), OUR_PLAN_PRICE)).toEqual({ monthPaise: 9_900, yearPaise: 99_900 });
  });
});

describe("the refusals, each by name", () => {
  const ninetyNine = ours(9_900, 99_900);

  it("takes our price, a whole percent from 1 to 99, and own prices of whole rupees from ₹1 to ours", () => {
    expect([OUR_PLAN_PRICE, discount(100), discount(9900), own(100, 100), own(9_900, 99_900)].map((s) => planPriceProblem(ninetyNine, s))).toEqual([null, null, null, null, null]);
  });

  it("refuses a discount with own prices, and own prices without both periods", () => {
    expect(planPriceProblem(ninetyNine, { discountBps: 1000, monthPaise: 5_000, yearPaise: 50_000 })).toBe("discountWithOwn");
    expect([planPriceProblem(ninetyNine, own(5_000, null)), planPriceProblem(ninetyNine, own(null, 50_000))]).toEqual(["ownNeedsBoth", "ownNeedsBoth"]);
  });

  it("refuses a discount of 12.5 %, of 0 and of 100 %", () => {
    expect([discount(1250), discount(0), discount(10_000)].map((s) => planPriceProblem(ninetyNine, s))).toEqual(["discountWholePercent", "discountWholePercent", "discountWholePercent"]);
  });

  it("refuses an own price of ₹0.50, of ₹1.50 and of ₹1,00,001", () => {
    expect([own(50, 50), own(150, 150), own(10_000_100, 10_000_100)].map((s) => planPriceProblem(ours(10_000_000, 10_000_000), s))).toEqual(["ownWholeRupees", "ownWholeRupees", "ownWholeRupees"]);
  });

  it("refuses an own price above ours", () => {
    expect(planPriceProblem(ninetyNine, own(10_000, 99_900))).toBe("ownAboveOurs");
    expect(planPriceProblem(ninetyNine, own(9_900, 100_000))).toBe("ownAboveOurs");
  });

  it("refuses a discount that leaves a period under ₹1 (ours ₹1 at 51 %), and takes ours ₹99 at 99 %", () => {
    expect(planPriceProblem(ours(100, 1_000), discount(5100))).toBe("underOneRupee");
    expect(planPriceProblem(ninetyNine, discount(9900))).toBeNull();
  });

  it("refuses any setting on a plan of ours with a period at ₹0", () => {
    expect([own(100, 100), discount(1000)].map((s) => planPriceProblem(ours(9_900, 0), s))).toEqual(["oursHasNoPrice", "oursHasNoPrice"]);
    expect(planPriceProblem(ours(9_900, 0), OUR_PLAN_PRICE)).toBeNull();
  });
});

describe("a restore's answer", () => {
  it("names the plans whose setting was taken off, one or both and no other; an answer that names none, as from a server without the field, still parses", () => {
    expect(operatorSchoolRestoreAnswerSchema.parse({ ok: true, planPricesReset: ["STUDENT"] })).toEqual({ ok: true, planPricesReset: ["STUDENT"] });
    expect(operatorSchoolRestoreAnswerSchema.parse({ ok: true, planPricesReset: ["STUDENT", "TEACHER"] })).toEqual({ ok: true, planPricesReset: ["STUDENT", "TEACHER"] });
    expect(operatorSchoolRestoreAnswerSchema.parse({ ok: true })).toEqual({ ok: true });
    expect(operatorSchoolRestoreAnswerSchema.safeParse({ ok: true, planPricesReset: [] }).success).toBe(false);
    expect(operatorSchoolRestoreAnswerSchema.safeParse({ ok: true, planPricesReset: ["PARENT"] }).success).toBe(false);
  });

  it("says how many pupils stay recorded as left, one or more, and whether at a college; an answer without them still parses", () => {
    expect(operatorSchoolRestoreAnswerSchema.parse({ ok: true, pupilsOnOtherRolls: 1 })).toEqual({ ok: true, pupilsOnOtherRolls: 1 });
    expect(operatorSchoolRestoreAnswerSchema.parse({ ok: true, planPricesReset: ["STUDENT"], pupilsOnOtherRolls: 3, atCollege: true })).toEqual({ ok: true, planPricesReset: ["STUDENT"], pupilsOnOtherRolls: 3, atCollege: true });
    expect(operatorSchoolRestoreAnswerSchema.parse({ ok: true })).toEqual({ ok: true });
    expect(operatorSchoolRestoreAnswerSchema.safeParse({ ok: true, pupilsOnOtherRolls: 0 }).success).toBe(false);
    expect(operatorSchoolRestoreAnswerSchema.safeParse({ ok: true, pupilsOnOtherRolls: 1.5 }).success).toBe(false);
  });
});
