import { describe, expect, it } from "vitest";
import {
  BULK_SCHOOLS_MAX,
  END_KEEP_DAYS,
  FREE_MONTHS,
  OFFER_START,
  OPEN_GROUPS,
  OWN_DISCOUNT_CHIPS_BPS,
  PAUSE_WARNING_DAYS,
  PRICE_MAX_PAISE,
  PRICE_MIN_PAISE,
  SCHOOL_TERMS_STATES,
  STANDING_ACTIONS,
  SUBSCRIPTION_PRICE_CHIPS_PAISE,
  billFor,
  earliestPauseDay,
  freeMonthsImplied,
  mayPauseOn,
  nextRenewalOnPayment,
  offerBodySchema,
  officeSubscriptionSchema,
  operatorDashboardSchema,
  operatorPartnerSchema,
  paidFromOnPayment,
  partnerMonth,
  partTermsSchema,
  paymentBodySchema,
  paysPaise,
  renewalFrom,
  renewalOverAYear,
  renewalReached,
  standingBodySchema,
  statusByRenewal,
  subscriptionMonthPaise,
  subscriptionTerms,
  subscriptionsQuerySchema,
  termsState,
  tierMonthPaise,
  wholeRupeesPaise,
} from "./index";
import * as contracts from "./index";

/**
 * The school's Shalaghar subscription and the premium add-on (decision 0010 parts 1 to 3, the brief's version 3 of 21
 * November 2026): two parts, each a price a student a year in whole rupees before GST, one figure for all schools with a
 * school's own discount or own price; the sums, the renewal dates and the state badge are pure and worked out on read.
 * The owner's starting values (21 November 2026, "Rs 100 + Rs 50 premium"): ₹100, ₹50 more, no discounts, six months free.
 */
const OURS = { pricePaise: OFFER_START.subscriptionPricePaise, discountBps: OFFER_START.subscriptionDiscountBps };
const OURS_20 = { pricePaise: 10_000, discountBps: 2_000 };
const school = (own: { pricePaise?: number | null; discountBps?: number | null } = {}, kind = "SCHOOL", planCode: string | null = null) => ({ kind, planCode, own });

describe("the starting offer and the coded lists", () => {
  it("OFFER_START is the owner's: ₹100, no discount, six months free, and nothing of premium or the onboarding ticks (decision 0012, points 27 and 29)", () => {
    expect(OFFER_START).toEqual({ subscriptionPricePaise: 10_000, subscriptionDiscountBps: 0, freeMonths: 6 });
  });
  it("the lists the forms offer, and the bounds: ₹1 to ₹10,000 in whole rupees, 0 to 100 %", () => {
    expect(FREE_MONTHS).toEqual([0, 1, 3, 6, 12]);
    expect(SUBSCRIPTION_PRICE_CHIPS_PAISE).toEqual([5_000, 10_000, 15_000, 20_000]);
    expect(OWN_DISCOUNT_CHIPS_BPS).toEqual([1_000, 2_000, 2_500, 5_000]);
    expect([PRICE_MIN_PAISE, PRICE_MAX_PAISE]).toEqual([100, 1_000_000]);
    expect([PAUSE_WARNING_DAYS, END_KEEP_DAYS, BULK_SCHOOLS_MAX]).toEqual([7, 90, 100]);
    expect(STANDING_ACTIONS).toEqual(["warn", "pause", "resume", "end", "restore"]);
    expect(OPEN_GROUPS).toEqual(["OWN_ACCOUNT", "CONSENT", "HARM", "WHEREABOUTS", "HEALTH_CARD", "LEAVING", "CUTTING_ACCESS", "MONEY_IN_MOTION", "ONE_NOTICE", "READS_ONLY"]);
    expect(SCHOOL_TERMS_STATES).toEqual(["FREE", "FREE_ENDED", "PAID", "RENEWAL_PASSED", "INVOICED_UNPAID", "DUE_SINCE", "RECORDING_PAUSED", "ENDED", "SUSPENDED_OPEN", "NO_RECORD"]);
  });
});

describe("what a part pays: floor((base × (10000 − discount) + 500000) / 1000000) × 100, whole rupees, half up", () => {
  it("₹199 at 50 % is ₹100; ₹100 at 0.51 % is ₹99; 100 % is ₹0; no discount is the price", () => {
    expect(paysPaise(19_900, 5_000)).toBe(10_000);
    expect(paysPaise(10_000, 51)).toBe(9_900);
    expect(paysPaise(10_000, 10_000)).toBe(0);
    expect(paysPaise(10_000, 0)).toBe(10_000);
    expect(paysPaise(19_900, 1_000)).toBe(17_900);
  });
});

describe("the subscription at a school", () => {
  it("follows ours: our price, our discount", () => {
    expect(subscriptionTerms(school(), OURS)).toEqual({ basePaise: 10_000, discountBps: 0, paysPaise: 10_000, source: "OURS", tierCode: null });
    expect(subscriptionTerms(school(), OURS_20)).toMatchObject({ discountBps: 2_000, paysPaise: 8_000, source: "OURS" });
  });
  it("an own price ignores our discount", () => {
    expect(subscriptionTerms(school({ pricePaise: 12_000 }), OURS_20)).toEqual({ basePaise: 12_000, discountBps: 0, paysPaise: 12_000, source: "OWN_PRICE", tierCode: null });
  });
  it("an own 0 % beats our 20 %", () => {
    expect(subscriptionTerms(school({ discountBps: 0 }), OURS_20)).toMatchObject({ discountBps: 0, paysPaise: 10_000, source: "OWN_DISCOUNT" });
  });
  it("an own discount moves with our price: 20 % off ₹100 is ₹80, off ₹120 is ₹96", () => {
    expect(subscriptionTerms(school({ discountBps: 2_000 }), OURS)?.paysPaise).toBe(8_000);
    expect(subscriptionTerms(school({ discountBps: 2_000 }), { pricePaise: 12_000, discountBps: 0 })?.paysPaise).toBe(9_600);
  });
  it("a junior college is priced as a school, whatever plan it is on", () => {
    expect(subscriptionTerms(school({}, "JUNIOR_COLLEGE", "college-affiliated"), OURS_20)).toMatchObject({ basePaise: 10_000, paysPaise: 8_000, source: "OURS", tierCode: null });
  });
  it("never an own price and an own discount both", () => {
    expect(() => subscriptionTerms(school({ pricePaise: 12_000, discountBps: 1_000 }), OURS)).toThrow(RangeError);
  });
});

describe("the subscription at a college: its tier", () => {
  it("a tier takes our discount, or its own instead, never an own price", () => {
    expect(subscriptionTerms(school({}, "COLLEGE", "college-affiliated"), OURS)).toEqual({ basePaise: 19_900, discountBps: 0, paysPaise: 19_900, source: "OURS", tierCode: "college-affiliated" });
    expect(subscriptionTerms(school({}, "AUTONOMOUS_COLLEGE", "college-autonomous"), { pricePaise: 10_000, discountBps: 1_000 })).toMatchObject({ basePaise: 29_900, discountBps: 1_000, paysPaise: 26_900 });
    expect(subscriptionTerms(school({ discountBps: 5_000 }, "COLLEGE", "college-affiliated"), OURS_20)).toMatchObject({ discountBps: 5_000, paysPaise: 10_000, source: "OWN_DISCOUNT", tierCode: "college-affiliated" });
    expect(subscriptionTerms(school({ pricePaise: 15_000 }, "COLLEGE", "college-affiliated"), OURS)).toMatchObject({ basePaise: 19_900, paysPaise: 19_900, source: "OURS" });
  });
  it("no tier, no price", () => {
    expect(subscriptionTerms(school({}, "COLLEGE", null), OURS)).toBeNull();
    expect(subscriptionTerms(school({ discountBps: 1_000 }, "AUTONOMOUS_COLLEGE", "basic"), OURS)).toBeNull();
  });
});

describe("the bill, on read at today's prices: the newest count of pupils × the subscription's figure (decision 0012, point 27)", () => {
  const sub = subscriptionTerms(school({ discountBps: 2_000 }), OURS);
  it("412 × ₹80 = ₹32,960, the subscription's one line", () => {
    expect(billFor({ pupils: 412, termsSet: true, renewalDay: "2027-05-21", subscription: sub })).toEqual({ pupils: 412, lines: [{ part: "SUBSCRIPTION", perStudentPaise: 8_000, totalPaise: 3_296_000 }], totalPaise: 3_296_000 });
  });
  it("a school's bill has one part where its premium columns say on: what an older caller sends of premium is not read, and the bill's contract takes no premium line", () => {
    const older = { pupils: 412, termsSet: true, renewalDay: "2027-05-21", subscription: sub, premium: { basePaise: 5_000, discountBps: 0, paysPaise: 5_000, source: "OURS", tierCode: null }, premiumOn: true } as unknown as Parameters<typeof billFor>[0];
    expect(billFor(older)?.lines.map((l) => l.part), "the parts").toEqual(["SUBSCRIPTION"]);
    expect(billFor(older)?.totalPaise, "the total").toBe(3_296_000);
    const withPremium = { pupils: 412, lines: [{ part: "SUBSCRIPTION", perStudentPaise: 8_000, totalPaise: 3_296_000 }, { part: "PREMIUM", perStudentPaise: 5_000, totalPaise: 2_060_000 }], totalPaise: 5_356_000 };
    expect(contracts.billSchema.safeParse(withPremium).success, "a premium line").toBe(false);
    // A partner's base is the subscription's alone, as it was.
    expect(subscriptionMonthPaise(sub, 412)).toBe(Math.round((8_000 * 412) / 12));
  });
  it("a subscription free by agreement is no line", () => {
    const free = subscriptionTerms(school({ discountBps: 10_000 }), OURS);
    expect(billFor({ pupils: 412, termsSet: true, renewalDay: "2027-05-21", subscription: free })).toEqual({ pupils: 412, lines: [], totalPaise: 0 });
  });
  it("no bill without terms, a renewal, a count, or a subscription figure (a college with no tier)", () => {
    expect(billFor({ pupils: 412, termsSet: false, renewalDay: "2027-05-21", subscription: sub })).toBeNull();
    expect(billFor({ pupils: 412, termsSet: true, renewalDay: null, subscription: sub })).toBeNull();
    expect(billFor({ pupils: null, termsSet: true, renewalDay: "2027-05-21", subscription: sub })).toBeNull();
    expect(billFor({ pupils: 412, termsSet: true, renewalDay: "2027-05-21", subscription: null })).toBeNull();
  });
});

describe("the contracts keep no premium switch (decision 0012, decision 1)", () => {
  it("no switch in a school's terms or their expect, the terms body, the bulk acts, our offer's groups or the Schools tab's filters, and no door's lines beside switches", () => {
    for (const key of ["premiumStudents", "premiumTeachers", "premium"]) {
      expect(Object.keys(contracts.schoolTermsSchema.shape), `terms: ${key}`).not.toContain(key);
      expect(Object.keys(contracts.schoolTermsExpectSchema.shape), `expect: ${key}`).not.toContain(key);
    }
    const asRead = { termsSetAt: null, subscription: { mode: "OURS" }, note: null };
    expect(contracts.termsBodySchema.safeParse({ note: "ZZ a note", expect: asRead }).success, "a note").toBe(true);
    expect(contracts.termsBodySchema.safeParse({ premium: { students: true }, expect: asRead }).success, "a premium switch").toBe(false);
    expect(contracts.termsBodySchema.safeParse({ note: "ZZ a note", expect: { ...asRead, premiumStudents: true, premiumTeachers: false, premium: { mode: "OURS" } } }).success, "an older expect").toBe(false);
    expect([...contracts.BULK_ACTIONS]).toEqual(["OUR_PRICES"]);
    expect(contracts.bulkBodySchema.safeParse({ schoolIds: ["s1"], action: "STUDENTS_ON" }).success, "a premium switch over many").toBe(false);
    expect(Object.keys(contracts.offerGroupsSchema.shape)).not.toContain("premiumOn");
    expect(Object.keys(contracts.subscriptionsQuerySchema.shape)).not.toContain("premium");
    for (const name of ["schoolTermsAnswerSchema", "termsChangeAnswerSchema"]) expect(name in contracts, name).toBe(false);
  });
});

describe("our offer keeps no premium and no onboarding ticks (decision 0012, points 27 and 29)", () => {
  it("no premium or tick in our offer as read, its chips or a move's parts; an offer read as an older server answered it still parses, without them", () => {
    for (const key of ["premium", "studentsByDefault", "teachersByDefault"]) expect(Object.keys(contracts.offerReadSchema.shape), key).not.toContain(key);
    const older = { subscription: { pricePaise: 10_000, discountBps: 0 }, premium: { pricePaise: 5_000, discountBps: 0 }, freeMonths: 6, studentsByDefault: true, teachersByDefault: false, updatedAt: null, starting: true };
    const read = contracts.offerReadSchema.safeParse(older);
    expect(read.success, "an older offer").toBe(true);
    expect(Object.keys(read.data ?? {}).sort()).toEqual(["freeMonths", "starting", "subscription", "updatedAt"]);
    const move = { schoolId: "s1", name: "ZZ School", beforePaise: 10_000, afterPaise: 12_000, source: "OURS" };
    expect(contracts.termsMoveSchema.safeParse({ ...move, part: "SUBSCRIPTION" }).success, "the subscription's move").toBe(true);
    expect(contracts.termsMoveSchema.safeParse({ ...move, part: "PREMIUM" }).success, "a premium move").toBe(false);
    expect("PREMIUM_PRICE_CHIPS_PAISE" in contracts, "premium's chips").toBe(false);
  });
});

describe("the contracts keep no rule of premium's billing (decision 0012, point 27)", () => {
  it("no premium figure, billing or reason in a school's terms, the office's card or our offer's change, and no rule that works them out", () => {
    for (const key of ["premiumFigure", "premiumBilled", "premiumNotBilled", "premiumWaitsFor"]) expect(Object.keys(contracts.schoolTermsSchema.shape), key).not.toContain(key);
    expect(Object.keys(contracts.officeSubscriptionSchema.shape), "the office's card").not.toContain("premium");
    expect(Object.keys(contracts.offerChangeSchema.shape), "our offer's change").not.toContain("premiumNotBilled");
    for (const name of ["premiumBilling", "premiumTerms", "PREMIUM_NOT_BILLED"]) expect(name in contracts, name).toBe(false);
  });
});

describe("onboarding's body (decision 0012, point 29)", () => {
  it("the onboarding body takes who may enroll as two ticks, or none, and refuses a premium as invalid (decision 0012, point 29)", () => {
    const body = { name: "ZZ School", contactEmail: "office@zz.test", timezone: "Asia/Kolkata", adminEmail: "admin@zz.test" };
    const read = (sent: Record<string, unknown>) => (contracts.operatorOnboardBodySchema.safeParse({ ...body, ...sent }).success ? "taken" : "refused");
    expect(read({ plansOpen: { students: true, teachers: false } }), "the two ticks").toBe("taken");
    expect(read({}), "no ticks").toBe("taken");
    // Each tick off unless sent: a college sends Students alone, and an empty pair is no tick.
    expect(read({ plansOpen: { students: true } }), "Students alone").toBe("taken");
    expect(read({ plansOpen: {} }), "neither tick sent").toBe("taken");
    expect(read({ premium: { students: true, teachers: false } }), "a premium").toBe("refused");
    expect(read({ plansOpen: { students: true, teachers: false, premium: true } }), "a tick that is no tick").toBe("refused");
  });
});

describe("the subscription month, a partner's base: round(pays × pupils ÷ 12)", () => {
  it("₹100 × 120 pupils is ₹1,000 a month; a tier at no discount is tierMonthPaise", () => {
    expect(subscriptionMonthPaise(subscriptionTerms(school(), OURS), 120)).toBe(100_000);
    expect(subscriptionMonthPaise(subscriptionTerms(school({}, "COLLEGE", "college-affiliated"), OURS), 37)).toBe(tierMonthPaise("college-affiliated", 37));
    expect(subscriptionMonthPaise(null, 120)).toBeNull();
    expect(subscriptionMonthPaise(subscriptionTerms(school(), OURS), null)).toBeNull();
  });
});

describe("the renewal from the free months: calendar months, the day held to the month's end", () => {
  it("21 Nov 2026 + 6 is 21 May 2027; 31 Aug + 6 is 28 Feb, 29 Feb in a leap year; 0 is the start day; 12 a year", () => {
    expect(renewalFrom("2026-11-21", 6)).toBe("2027-05-21");
    expect(renewalFrom("2026-08-31", 6)).toBe("2027-02-28");
    expect(renewalFrom("2027-08-31", 6)).toBe("2028-02-29");
    expect(renewalFrom("2026-11-21", 0)).toBe("2026-11-21");
    expect(renewalFrom("2026-11-21", 12)).toBe("2027-11-21");
    expect(renewalFrom("2028-02-29", 12)).toBe("2029-02-28");
  });
  it("a typed renewal implies its whole months: 21 Jul 2027 is 8; a day short of a month is one fewer; before the start, none", () => {
    expect(freeMonthsImplied("2026-11-21", "2027-07-21")).toBe(8);
    expect(freeMonthsImplied("2026-11-21", "2027-07-20")).toBe(7);
    expect(freeMonthsImplied("2026-11-21", "2026-11-21")).toBe(0);
    expect(freeMonthsImplied("2026-08-31", "2027-02-28")).toBe(6);
    expect(freeMonthsImplied("2026-11-21", "2026-11-20")).toBeNull();
  });
  it("a renewal more than a year on asks the tick, told by the day and not by the whole months: 10 Dec 2027 from 21 Nov 2026 is over, 21 Nov 2027 is not", () => {
    expect(freeMonthsImplied("2026-11-21", "2027-12-10")).toBe(12);
    expect(renewalOverAYear("2026-11-21", "2027-12-10")).toBe(true);
    expect(renewalOverAYear("2026-11-21", "2027-11-21")).toBe(false);
    expect(renewalOverAYear("2026-11-21", "2027-11-22")).toBe(true);
  });
  it("a renewal day is reached on the day itself, never with no renewal on record", () => {
    expect(renewalReached("2027-05-21", "2027-05-20")).toBe(false);
    expect(renewalReached("2027-05-21", "2027-05-21")).toBe(true);
    expect(renewalReached(null, "2027-05-21")).toBe(false);
  });
  it("an unpaid school's renewal calls for DUE on the start day or on or before today, TRIAL after today (rule 5, the coordinator's C1)", () => {
    expect(statusByRenewal("2026-11-21", "2027-05-21", "2026-11-21")).toBe("TRIAL");
    expect(statusByRenewal("2026-10-01", "2026-11-21", "2026-11-21")).toBe("DUE");
    expect(statusByRenewal("2026-10-01", "2026-11-20", "2026-11-21")).toBe("DUE");
    expect(statusByRenewal("2026-10-01", "2026-11-22", "2026-11-21")).toBe("TRIAL");
    // No free months: a start ahead renews, due, on its first day, as onboarding makes it.
    expect(statusByRenewal("2026-12-01", "2026-12-01", "2026-11-21")).toBe("DUE");
    // No start on record: today alone decides.
    expect(statusByRenewal(null, "2026-12-01", "2026-11-21")).toBe("TRIAL");
    expect(statusByRenewal(null, "2026-11-21", "2026-11-21")).toBe("DUE");
  });
});

describe("a payment moves the renewal twelve months, once, never at a paused or ended school", () => {
  it("an early invoice: paid to 21 May 2027, moved to DUE on 20 Apr, paid on 1 May, renews on 21 May 2028", () => {
    expect(nextRenewalOnPayment({ status: "DUE", dueDay: "2027-05-21", paidOnDay: "2027-05-01" })).toEqual({ ok: true, renewalDay: "2028-05-21" });
  });
  it("late, in the free period, or paid up: twelve months from the renewal, whatever the day it was paid", () => {
    expect(nextRenewalOnPayment({ status: "DUE", dueDay: "2027-05-21", paidOnDay: "2027-06-10" })).toEqual({ ok: true, renewalDay: "2028-05-21" });
    expect(nextRenewalOnPayment({ status: "TRIAL", dueDay: "2027-05-21", paidOnDay: "2027-05-02" })).toEqual({ ok: true, renewalDay: "2028-05-21" });
    expect(nextRenewalOnPayment({ status: "ACTIVE", dueDay: "2028-02-29", paidOnDay: "2028-02-01" })).toEqual({ ok: true, renewalDay: "2029-02-28" });
  });
  it("no record, or no renewal on record: the year starts on the day it was paid", () => {
    expect(nextRenewalOnPayment({ status: null, dueDay: null, paidOnDay: "2026-11-21" })).toEqual({ ok: true, renewalDay: "2027-11-21" });
    expect(nextRenewalOnPayment({ status: "ACTIVE", dueDay: null, paidOnDay: "2026-11-21" })).toEqual({ ok: true, renewalDay: "2027-11-21" });
  });
  it("refused while SUSPENDED or ENDED: resume first", () => {
    expect(nextRenewalOnPayment({ status: "SUSPENDED", dueDay: "2027-05-21", paidOnDay: "2027-05-01" })).toEqual({ ok: false, errorKey: "root.paymentStatusFirst" });
    expect(nextRenewalOnPayment({ status: "ENDED", dueDay: "2027-05-21", paidOnDay: "2027-05-01" })).toEqual({ ok: false, errorKey: "root.paymentStatusFirst" });
  });
});

describe("the state badge, worked out on read", () => {
  const base = { dueDay: "2027-05-21", todayDay: "2026-11-21", termsSet: true, recordingClosedDay: null, kind: "SCHOOL", planCode: null };
  const state = (over: Partial<Parameters<typeof termsState>[0]>) => termsState({ ...base, status: "TRIAL", ...over });
  it("each status before and from its renewal day", () => {
    expect(state({ status: "TRIAL" })).toEqual({ state: "FREE", day: "2027-05-21", termsNotSet: false, noTierChosen: false });
    expect(state({ status: "TRIAL", todayDay: "2027-05-21" })).toMatchObject({ state: "FREE_ENDED", day: "2027-05-21" });
    expect(state({ status: "ACTIVE" })).toMatchObject({ state: "PAID", day: "2027-05-21" });
    expect(state({ status: "ACTIVE", todayDay: "2027-06-01" })).toMatchObject({ state: "RENEWAL_PASSED", day: "2027-05-21" });
    expect(state({ status: "DUE", todayDay: "2027-04-20" })).toMatchObject({ state: "INVOICED_UNPAID", day: "2027-05-21" });
    expect(state({ status: "DUE", todayDay: "2027-05-21" })).toMatchObject({ state: "DUE_SINCE", day: "2027-05-21" });
  });
  it("paused since the day recording closed; suspended from before with recording open; ended; no record", () => {
    expect(state({ status: "SUSPENDED", recordingClosedDay: "2026-12-02" })).toMatchObject({ state: "RECORDING_PAUSED", day: "2026-12-02" });
    expect(state({ status: "SUSPENDED", recordingClosedDay: null })).toMatchObject({ state: "SUSPENDED_OPEN", day: null });
    expect(state({ status: "ENDED", recordingClosedDay: "2027-01-10" })).toMatchObject({ state: "ENDED", day: "2027-01-10" });
    expect(state({ status: null, dueDay: null })).toMatchObject({ state: "NO_RECORD", day: null });
  });
  it("a status with no renewal day reads as the day not yet come", () => {
    expect(state({ status: "ACTIVE", dueDay: null })).toMatchObject({ state: "PAID", day: null });
    expect(state({ status: "DUE", dueDay: null })).toMatchObject({ state: "INVOICED_UNPAID", day: null });
  });
  it("terms not set, and a college with terms set but no tier, are badges of their own beside the state", () => {
    expect(state({ termsSet: false })).toMatchObject({ state: "FREE", termsNotSet: true, noTierChosen: false });
    expect(state({ kind: "COLLEGE", planCode: null })).toMatchObject({ noTierChosen: true });
    expect(state({ kind: "COLLEGE", planCode: null, termsSet: false })).toMatchObject({ termsNotSet: true, noTierChosen: false });
    expect(state({ kind: "COLLEGE", planCode: "college-affiliated" })).toMatchObject({ noTierChosen: false });
    expect(state({ kind: "JUNIOR_COLLEGE", planCode: null })).toMatchObject({ noTierChosen: false });
  });
});

describe("a pause opens seven days after the office was warned (the owner's 'Required, 7 days')", () => {
  it("warned on 2 Dec 2026: pause on or after 9 Dec; six days refused, seven pass; never warned, never", () => {
    expect(earliestPauseDay("2026-12-02")).toBe("2026-12-09");
    expect(earliestPauseDay("2027-02-25")).toBe("2027-03-04");
    expect(earliestPauseDay(null)).toBeNull();
    expect(mayPauseOn("2026-12-02", "2026-12-08")).toBe(false);
    expect(mayPauseOn("2026-12-02", "2026-12-09")).toBe(true);
    expect(mayPauseOn(null, "2026-12-09")).toBe(false);
  });
});

describe("the bodies the doors take", () => {
  it("a price is whole rupees from ₹1 to ₹10,000; a discount 0 to 100 %", () => {
    expect(wholeRupeesPaise.safeParse(10_000).success).toBe(true);
    expect(wholeRupeesPaise.safeParse(10_050).success).toBe(false);
    expect(wholeRupeesPaise.safeParse(0).success).toBe(false);
    expect(wholeRupeesPaise.safeParse(1_000_100).success).toBe(false);
  });
  it("a school's own terms for a part: ours, an own discount, or an own price, one at a time, nothing else", () => {
    expect(partTermsSchema.safeParse({ mode: "OURS" }).success).toBe(true);
    expect(partTermsSchema.safeParse({ mode: "OWN_DISCOUNT", discountBps: 2_000 }).success).toBe(true);
    expect(partTermsSchema.safeParse({ mode: "OWN_PRICE", pricePaise: 12_000 }).success).toBe(true);
    expect(partTermsSchema.safeParse({ mode: "OWN_PRICE", pricePaise: 12_000, discountBps: 1_000 }).success).toBe(false);
    expect(partTermsSchema.safeParse({ mode: "OWN_DISCOUNT", discountBps: 10_001 }).success).toBe(false);
  });
  it("our offer: the subscription's price and discount, the free months from the list, a reason, the offer as read; a body that still sends premium or an onboarding tick is refused as invalid (decision 0012, points 27 and 29)", () => {
    const body = { subscription: { pricePaise: 12_000, discountBps: 0 }, freeMonths: 6, reason: "New year's prices", expect: { updatedAt: null } };
    expect(offerBodySchema.safeParse(body).success).toBe(true);
    expect(offerBodySchema.safeParse({ ...body, premium: { pricePaise: 5_000, discountBps: 0 } }).success, "premium").toBe(false);
    expect(offerBodySchema.safeParse({ ...body, studentsByDefault: true }).success, "the Students tick").toBe(false);
    expect(offerBodySchema.safeParse({ ...body, teachersByDefault: false }).success, "the Teachers tick").toBe(false);
    expect(offerBodySchema.safeParse({ ...body, preview: true }).success).toBe(true);
    expect(offerBodySchema.safeParse({ ...body, freeMonths: 2 }).success).toBe(false);
    expect(offerBodySchema.safeParse({ ...body, reason: " " }).success).toBe(false);
    expect(offerBodySchema.safeParse({ ...body, subscription: { pricePaise: 12_050, discountBps: 0 } }).success).toBe(false);
    expect(offerBodySchema.safeParse({ ...body, extra: 1 }).success).toBe(false);
  });
  it("a standing act: pause and end need the school's name typed, every act a reason and the standing as read; a warning names no day and a resume no status", () => {
    const expectRead = { status: "ACTIVE", recordingClosedAt: null };
    expect(standingBodySchema.safeParse({ action: "pause", reason: "Unpaid since May", confirmName: "ZZ Lantern School", expect: expectRead }).success).toBe(true);
    expect(standingBodySchema.safeParse({ action: "pause", reason: "Unpaid since May", expect: expectRead }).success).toBe(false);
    expect(standingBodySchema.safeParse({ action: "end", reason: "Left", expect: expectRead }).success).toBe(false);
    expect(standingBodySchema.safeParse({ action: "warn", reason: "Invoice unpaid", expect: expectRead }).success).toBe(true);
    expect(standingBodySchema.safeParse({ action: "warn", reason: "Invoice unpaid", pauseFrom: "2026-12-20", expect: expectRead }).success).toBe(false);
    expect(standingBodySchema.safeParse({ action: "resume", reason: "Paid", to: "TRIAL", expect: expectRead }).success).toBe(false);
    expect(standingBodySchema.safeParse({ action: "resume", reason: "Paid", expect: { status: "SUSPENDED", recordingClosedAt: "2026-12-09T05:00:00.000Z" } }).success).toBe(true);
    expect(standingBodySchema.safeParse({ action: "resume", reason: "", expect: expectRead }).success).toBe(false);
    expect(standingBodySchema.safeParse({ action: "suspend", reason: "x", expect: expectRead }).success).toBe(false);
  });
  it("a payment: the standing as read, the day paid, the amount; a reference and the tick optional", () => {
    const body = { fromStatus: "DUE", fromDueAt: "2027-05-21", paidOn: "2027-05-01", amountPaise: 5_356_000 };
    expect(paymentBodySchema.safeParse(body).success).toBe(true);
    expect(paymentBodySchema.safeParse({ ...body, ref: "NEFT 1234", acceptDifference: true, preview: true }).success).toBe(true);
    expect(paymentBodySchema.safeParse({ ...body, fromStatus: null, fromDueAt: null }).success).toBe(true);
    expect(paymentBodySchema.safeParse({ ...body, paidOn: "2027-02-30" }).success).toBe(false);
    expect(paymentBodySchema.safeParse({ ...body, amountPaise: -1 }).success).toBe(false);
  });
  it("the Schools tab's filters, each from its list; an older client's premium filter is not read (decision 0012, decision 1)", () => {
    expect(subscriptionsQuerySchema.safeParse({}).success).toBe(true);
    expect(subscriptionsQuerySchema.safeParse({ q: "banyan", terms: "own", renewal: "30", recording: "paused" }).success).toBe(true);
    expect(subscriptionsQuerySchema.safeParse({ terms: "notset" }).success).toBe(true);
    expect(subscriptionsQuerySchema.safeParse({ terms: "maybe" }).success).toBe(false);
    const older = subscriptionsQuerySchema.safeParse({ premium: "on", terms: "own" });
    expect(older.success && !("premium" in older.data), "an older client's premium filter").toBe(true);
  });
});

describe("a partner's month and the partners card's lists (decision 6, the owner's Q5; C4, C4c, C4d, C4e; phase 3)", () => {
  // Premium is never shared: the sum takes the subscription's terms alone, and nothing of premium can reach it.
  const TODAY = "2026-11-21";
  const set = (over: Partial<Parameters<typeof partnerMonth>[0]> = {}) =>
    partnerMonth({ termsSet: true, status: "ACTIVE", renewalDay: "2027-05-21", todayDay: TODAY, subscription: subscriptionTerms(school({ pricePaise: 10_000 }), OURS), pupils: 120, oldMonthPaise: 49_900, ...over });
  const none = { earns: false, renewalReached: false, unpriced: false, freeByAgreement: false, notStarted: false };

  it("terms set, ACTIVE, before the renewal day, with a count: earns the subscription month (pays x count / 12), in no list", () => {
    // Rs 100 x 120 pupils / 12 = Rs 1,000 a month, whatever the old plan's price was.
    expect(set()).toEqual({ monthPaise: 100_000, earns: true, renewalReached: false, unpriced: false, freeByAgreement: false, notStarted: false });
    expect(set({ subscription: subscriptionTerms(school(), OURS_20) }).monthPaise).toBe(80_000);
    expect(set({ subscription: subscriptionTerms(school({ pricePaise: 9_900 }), OURS), pupils: 7 }).monthPaise).toBe(5_775);
    expect(set({ subscription: subscriptionTerms(school({}, "COLLEGE", "college-affiliated"), OURS) }).monthPaise).toBe(199_000);
    // No renewal on record: the day never comes; earns, not named.
    expect(set({ renewalDay: null })).toMatchObject({ earns: true, renewalReached: false });
  });

  it("terms set: renewal day come (the day itself too), with a count: earns nothing, renewal-reached; with no count, or a college with no tier, unpriced; both lists where both hold", () => {
    expect(set({ renewalDay: TODAY })).toEqual({ monthPaise: 100_000, ...none, renewalReached: true });
    expect(set({ renewalDay: "2026-11-16" })).toEqual({ monthPaise: 100_000, ...none, renewalReached: true });
    expect(set({ renewalDay: "2026-11-22" })).toMatchObject({ earns: true, renewalReached: false });
    expect(set({ pupils: null })).toEqual({ monthPaise: null, ...none, unpriced: true });
    expect(set({ subscription: subscriptionTerms(school({}, "COLLEGE", null), OURS) })).toEqual({ monthPaise: null, ...none, unpriced: true });
    expect(set({ pupils: null, renewalDay: "2026-11-16" })).toEqual({ monthPaise: null, ...none, unpriced: true, renewalReached: true });
    // A count of nought is a figure of nought: earns nothing, in no list.
    expect(set({ pupils: 0 })).toEqual({ monthPaise: 0, ...none });
  });

  it("terms set at Rs 0 (free by agreement), reached or not, with a count or without: earns nothing, in neither list, 'Free by agreement'", () => {
    const free = subscriptionTerms(school({ discountBps: 10_000 }), OURS);
    for (const over of [{}, { renewalDay: "2026-11-16" }, { pupils: null }, { status: "DUE" }] as const) {
      expect(set({ subscription: free, ...over })).toEqual({ monthPaise: 0, ...none, freeByAgreement: true });
    }
    // Rs 1 at 51 % rounds to nothing, a Rs 0 subscription without a full discount.
    expect(set({ subscription: subscriptionTerms(school({ pricePaise: 100 }), { pricePaise: 10_000, discountBps: 5_100 }) }).freeByAgreement).toBe(false);
    expect(set({ subscription: subscriptionTerms(school({ discountBps: 5_100 }), { pricePaise: 100, discountBps: 0 }) })).toMatchObject({ freeByAgreement: true, unpriced: false });
  });

  it("only ACTIVE counts: in its free months, with a year owed, paused, ended or with no status, terms set or not, nothing and no list", () => {
    for (const status of ["TRIAL", "DUE", "SUSPENDED", "ENDED", null] as const) {
      expect(set({ status, renewalDay: "2026-11-16" })).toEqual({ monthPaise: 100_000, ...none });
      expect(set({ status, pupils: null })).toEqual({ monthPaise: null, ...none });
      expect(set({ status, termsSet: false, oldMonthPaise: null })).toEqual({ monthPaise: null, ...none });
    }
  });

  it("terms not set: today's reading exactly (the old month while ACTIVE, whatever the renewal; none or Rs 0 unpriced); never renewal-reached", () => {
    const old = (over: Partial<Parameters<typeof partnerMonth>[0]> = {}) => set({ termsSet: false, ...over });
    expect(old()).toEqual({ monthPaise: 49_900, earns: true, renewalReached: false, unpriced: false, freeByAgreement: false, notStarted: false });
    expect(old({ renewalDay: "2026-11-16" })).toMatchObject({ earns: true, renewalReached: false });
    expect(old({ oldMonthPaise: null })).toEqual({ monthPaise: null, ...none, unpriced: true });
    expect(old({ oldMonthPaise: 0 })).toEqual({ monthPaise: 0, ...none, unpriced: true });
  });
});

describe("a partner's share covers only the year paid for (the owner's ruling of 26 November 2026, \"Yes, the paid year only\")", () => {
  const TODAY = "2026-11-26";
  const SUB = subscriptionTerms(school({ pricePaise: 10_000 }), OURS);
  const active = (over: Partial<Parameters<typeof partnerMonth>[0]> = {}) =>
    partnerMonth({ termsSet: true, status: "ACTIVE", renewalDay: renewalFrom(TODAY, 18), todayDay: TODAY, subscription: SUB, pupils: 120, oldMonthPaise: null, ...over });

  it("ACTIVE, its renewal eighteen months ahead, its paid year starting six months ahead: earns nothing and is not started", () => {
    expect(active({ paidFromDay: renewalFrom(TODAY, 6) })).toEqual({ monthPaise: 100_000, earns: false, renewalReached: false, unpriced: false, freeByAgreement: false, notStarted: true });
  });
  it("the same with its paid year started today or before: earns (a guard)", () => {
    for (const paidFromDay of [TODAY, "2026-06-01"]) expect(active({ paidFromDay })).toMatchObject({ earns: true, renewalReached: false });
  });
  it("the same with no paid-from day on record: earns as before (a guard)", () => {
    expect(active({ paidFromDay: null })).toMatchObject({ earns: true, renewalReached: false });
    expect(active()).toMatchObject({ earns: true, renewalReached: false });
  });
  it("not started is in the unpriced list too where it has no figure; never renewal-reached; at Rs 0 free by agreement and in no list", () => {
    const ahead = renewalFrom(TODAY, 6);
    expect(active({ paidFromDay: ahead, pupils: null })).toEqual({ monthPaise: null, earns: false, renewalReached: false, unpriced: true, freeByAgreement: false, notStarted: true });
    expect(active({ paidFromDay: ahead, renewalDay: TODAY })).toMatchObject({ renewalReached: true, notStarted: false, earns: false });
    expect(active({ paidFromDay: ahead, subscription: subscriptionTerms(school({ discountBps: 10_000 }), OURS) })).toMatchObject({ freeByAgreement: true, notStarted: false });
    expect(active({ paidFromDay: ahead, status: "TRIAL" })).toMatchObject({ earns: false, notStarted: false });
    expect(active({ paidFromDay: ahead, termsSet: false, oldMonthPaise: 49_900 })).toMatchObject({ earns: true, notStarted: false });
  });

  it("the day the paid period starts, written by a payment: the three cases, on the school's own day", () => {
    const pay = (over: Partial<Parameters<typeof paidFromOnPayment>[0]>) => paidFromOnPayment({ status: "TRIAL", dueDay: "2027-06-01", paidFromDay: null, paidOnDay: "2026-12-10", todayDay: "2026-12-10", ...over });
    // No status, or no renewal on record: the day paid.
    expect(pay({ status: null, dueDay: null })).toBe("2026-12-10");
    expect(pay({ status: "ACTIVE", dueDay: null })).toBe("2026-12-10");
    expect(pay({ status: null, dueDay: "2027-06-01" })).toBe("2026-12-10");
    // ACTIVE, its renewal not yet come on its own day: the paid-from day as it stands, a null staying null.
    expect(pay({ status: "ACTIVE", paidFromDay: "2026-12-01" })).toBe("2026-12-01");
    expect(pay({ status: "ACTIVE", paidFromDay: null })).toBeNull();
    // Otherwise the renewal on record: TRIAL or DUE whatever was paid before, or the renewal come (on the day itself too).
    expect(pay({ status: "TRIAL", paidFromDay: "2025-06-01" })).toBe("2027-06-01");
    expect(pay({ status: "DUE", dueDay: "2026-12-10" })).toBe("2026-12-10");
    expect(pay({ status: "ACTIVE", dueDay: "2026-12-10", paidFromDay: "2025-12-10" })).toBe("2026-12-10");
    expect(pay({ status: "ACTIVE", dueDay: "2026-09-26", paidFromDay: "2025-09-26", paidOnDay: "2026-11-26", todayDay: "2026-11-26" })).toBe("2026-09-26");
  });

  /** One day after another, as keys. */
  const nextDay = (key: string) => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)) + 1)).toISOString().slice(0, 10);
  /** The months from `from` to `to`, as YYYY-MM. */
  const months = (from: string, to: string) => {
    const out: string[] = [];
    for (let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)); `${y}-${String(m).padStart(2, "0")}` <= to; m === 12 ? ((y += 1), (m = 1)) : (m += 1)) out.push(`${y}-${String(m).padStart(2, "0")}`);
    return out;
  };
  type Segment = { on: string; status: "TRIAL" | "ACTIVE" | "DUE" | "SUSPENDED" | "ENDED" | null; renewalDay: string | null; paidFromDay: string | null; termsSet?: boolean };
  /**
   * The months partnerMonth shows a school earning in (a month counts where the figure read on any of its days shows it
   * earning; the renewal's own month only on the days before the renewal day), named as not started, and renewal-reached,
   * from the record's standing in segments, each from its own day.
   */
  function walk(segments: Segment[], from: string, to: string) {
    const earning = new Set<string>();
    const named = new Set<string>();
    const reached = new Set<string>();
    for (let day = from; day <= to; day = nextDay(day)) {
      const seg = [...segments].reverse().find((x) => x.on <= day);
      if (!seg) continue;
      const read = partnerMonth({ termsSet: seg.termsSet ?? true, status: seg.status, renewalDay: seg.renewalDay, todayDay: day, subscription: SUB, pupils: 120, oldMonthPaise: 49_900, paidFromDay: seg.paidFromDay });
      if (read.earns) earning.add(day.slice(0, 7));
      if ((read as { notStarted?: boolean }).notStarted) named.add(day.slice(0, 7));
      if (read.renewalReached) reached.add(day.slice(0, 7));
    }
    return { earning: [...earning], named: [...named], reached: [...reached] };
  }

  it("(a) six free months (renewal 1 Jun 2027), paid 10 Jan 2027: earns June 2027 to May 2028, twelve months; nothing and named January to May 2027", () => {
    const w = walk([{ on: "2026-12-01", status: "TRIAL", renewalDay: "2027-06-01", paidFromDay: null }, { on: "2027-01-10", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }], "2026-12-01", "2028-07-31");
    expect(w.earning).toEqual(months("2027-06", "2028-05"));
    expect(w.named).toEqual(months("2027-01", "2027-05"));
  });
  it("(b) no free months, Due on its first day, paid that day: twelve months of time, thirteen calendar months, the first and last in part (a guard)", () => {
    const w = walk([{ on: "2026-11-26", status: "ACTIVE", renewalDay: "2027-11-26", paidFromDay: "2026-11-26" }], "2026-11-26", "2028-01-31");
    expect(w.earning).toEqual(months("2026-11", "2027-11"));
  });
  it("(c) a renewal passed on 26 Sep 2026, paid 26 Nov 2026: eleven months by the count, the paid year's first two never shown (a guard)", () => {
    const w = walk([{ on: "2026-09-01", status: "DUE", renewalDay: "2026-09-26", paidFromDay: null }, { on: "2026-11-26", status: "ACTIVE", renewalDay: "2027-09-26", paidFromDay: "2026-09-26" }], "2026-09-01", "2027-12-31");
    expect(w.earning).toEqual(months("2026-11", "2027-09"));
  });
  it("(d) paid (from 1 Dec 2026, renewal 1 Dec 2027), paid again on 1 Sep 2027: December 2026 to November 2028, twenty-four months, no gap (a guard)", () => {
    const w = walk([{ on: "2026-12-01", status: "ACTIVE", renewalDay: "2027-12-01", paidFromDay: "2026-12-01" }, { on: "2027-09-01", status: "ACTIVE", renewalDay: "2028-12-01", paidFromDay: "2026-12-01" }], "2026-12-01", "2029-01-31");
    expect(w.earning).toEqual(months("2026-12", "2028-11"));
  });
  it("(e) a trial (renewal 1 Jun 2027) paid twice on 10 Dec 2026: June 2027 to May 2029, twenty-four months; named December 2026 to May 2027", () => {
    const w = walk([{ on: "2026-12-01", status: "TRIAL", renewalDay: "2027-06-01", paidFromDay: null }, { on: "2026-12-10", status: "ACTIVE", renewalDay: "2029-06-01", paidFromDay: "2027-06-01" }], "2026-12-01", "2029-07-31");
    expect(w.earning).toEqual(months("2027-06", "2029-05"));
    expect(w.named).toEqual(months("2026-12", "2027-05"));
  });
  it("(f) a trial set Active by hand on 10 Dec 2026 and never paid: its free months, then renewal-reached from 1 Jun 2027 (a guard)", () => {
    const w = walk([{ on: "2026-12-01", status: "TRIAL", renewalDay: "2027-06-01", paidFromDay: null }, { on: "2026-12-10", status: "ACTIVE", renewalDay: "2027-06-01", paidFromDay: null }], "2026-12-01", "2027-08-31");
    expect(w.earning).toEqual(months("2026-12", "2027-05"));
    expect(w.reached).toEqual(months("2027-06", "2027-08"));
  });
  it("(g) as (f), then paid on 10 Feb 2027 (no paid-from day kept): December 2026 to May 2028, eighteen months (a guard)", () => {
    const w = walk([{ on: "2026-12-10", status: "ACTIVE", renewalDay: "2027-06-01", paidFromDay: null }, { on: "2027-02-10", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: null }], "2026-12-01", "2028-07-31");
    expect(w.earning).toEqual(months("2026-12", "2028-05"));
  });
  it("(h) paid (from P, renewal R), Suspended on X and Active again by hand on Y, the paid-from day kept: with P <= X < Y, P to X, nothing, then Y to R (a guard)", () => {
    const w = walk([{ on: "2027-06-01", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2027-09-01", status: "SUSPENDED", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2027-12-01", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }], "2027-06-01", "2028-07-31");
    expect(w.earning).toEqual([...months("2027-06", "2027-08"), ...months("2027-12", "2028-05")]);
  });
  it("(h) with Y before P: nothing until P, named from Y, then P to R", () => {
    const w = walk([{ on: "2026-12-10", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2026-12-20", status: "SUSPENDED", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2027-02-01", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }], "2026-12-10", "2028-07-31");
    expect(w.earning).toEqual(months("2027-06", "2028-05"));
    expect(w.named).toEqual([...months("2026-12", "2026-12"), ...months("2027-02", "2027-05")]);
  });
  it("(i) paid (from 1 Jun 2027, renewal 1 Jun 2028), its renewal corrected: to 1 Aug 2028, fourteen months; to 1 Apr 2028, ten; before 1 Jun 2027, never: named until that renewal, then renewal-reached", () => {
    const paid = { status: "ACTIVE" as const, paidFromDay: "2027-06-01" };
    expect(walk([{ on: "2027-01-10", ...paid, renewalDay: "2028-08-01" }], "2027-01-10", "2028-09-30").earning).toEqual(months("2027-06", "2028-07"));
    expect(walk([{ on: "2027-01-10", ...paid, renewalDay: "2028-04-01" }], "2027-01-10", "2028-09-30").earning).toEqual(months("2027-06", "2028-03"));
    const early = walk([{ on: "2027-01-10", ...paid, renewalDay: "2027-04-01" }], "2027-01-10", "2027-08-31");
    expect(early.earning).toEqual([]);
    expect(early.named).toEqual(months("2027-01", "2027-03"));
    expect(early.reached).toEqual(months("2027-04", "2027-08"));
  });
  it("(j) paid in its free months (from 1 Jun 2027, renewal 1 Jun 2028), a correction clears the paid day only: earns at once through May 2028; moved to Due in the same save, nothing (a guard)", () => {
    expect(walk([{ on: "2027-01-10", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: null }], "2027-01-10", "2028-07-31").earning).toEqual(months("2027-01", "2028-05"));
    expect(walk([{ on: "2027-01-10", status: "DUE", renewalDay: "2028-06-01", paidFromDay: null }], "2027-01-10", "2028-07-31").earning).toEqual([]);
  });
  it("(k) no status, paid 26 Nov 2026 (from that day): thirteen calendar months, twelve of time (a guard)", () => {
    expect(walk([{ on: "2026-11-26", status: "ACTIVE", renewalDay: "2027-11-26", paidFromDay: "2026-11-26" }], "2026-11-26", "2028-01-31").earning).toEqual(months("2026-11", "2027-11"));
  });
  it("(k) a paid-on day typed ahead waits for that day, named until then", () => {
    const w = walk([{ on: "2026-11-26", status: "ACTIVE", renewalDay: "2028-01-15", paidFromDay: "2027-01-15" }], "2026-11-26", "2027-02-28");
    expect(w.earning).toEqual(months("2027-01", "2027-02"));
    expect(w.named).toEqual(months("2026-11", "2027-01"));
  });
  it("(l) terms not set, paid in its free months: earns from the payment whatever its renewal and paid-from day; the paid-from day counts once its terms are set (a guard)", () => {
    const w = walk([{ on: "2026-12-10", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: "2027-06-01", termsSet: false }], "2026-12-10", "2027-08-31");
    expect(w.earning).toEqual(months("2026-12", "2027-08"));
  });
  it("(m) paid (from 1 Jun 2027, renewal 1 Jun 2028), set Due by hand on 1 Sep 2027, paid on 1 Oct 2027 (from 1 Jun 2028): June to August 2027, nothing to May 2028, then June 2028 to May 2029", () => {
    const w = walk([{ on: "2027-06-01", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2027-09-01", status: "DUE", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2027-10-01", status: "ACTIVE", renewalDay: "2029-06-01", paidFromDay: "2028-06-01" }], "2027-06-01", "2029-07-31");
    expect(w.earning).toEqual([...months("2027-06", "2027-08"), ...months("2028-06", "2029-05")]);
    expect(w.named).toEqual(months("2027-10", "2028-05"));
  });
  it("(n) paid (from 1 Jun 2027, renewal 1 Jun 2028), Suspended on 1 Sep 2027, set to Trial on 1 Oct 2027, paid on 1 Nov 2027 (from 1 Jun 2028): June to August 2027, nothing to May 2028, then June 2028 to May 2029", () => {
    const w = walk([{ on: "2027-06-01", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2027-09-01", status: "SUSPENDED", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2027-10-01", status: "TRIAL", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2027-11-01", status: "ACTIVE", renewalDay: "2029-06-01", paidFromDay: "2028-06-01" }], "2027-06-01", "2029-07-31");
    expect(w.earning).toEqual([...months("2027-06", "2027-08"), ...months("2028-06", "2029-05")]);
    expect(w.named).toEqual(months("2027-11", "2028-05"));
  });
  it("(o) paid, Ended on 1 Sep 2027, a new trial set on 1 Mar 2029 with its renewal on 1 Sep 2029, paid on 10 Mar 2029 (from 1 Sep 2029): September 2029 to August 2030, twelve months; named March to August 2029", () => {
    const w = walk([{ on: "2027-06-01", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2027-09-01", status: "ENDED", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2029-03-01", status: "TRIAL", renewalDay: "2029-09-01", paidFromDay: "2027-06-01" }, { on: "2029-03-10", status: "ACTIVE", renewalDay: "2030-09-01", paidFromDay: "2029-09-01" }], "2029-01-01", "2030-10-31");
    expect(w.earning).toEqual(months("2029-09", "2030-08"));
    expect(w.named).toEqual(months("2029-03", "2029-08"));
  });
  it("(p) paid, Ended on 1 Sep 2027, set Active by hand on 1 Mar 2029 with its renewal on 1 Sep 2029, paid on 1 Jul 2029 (the paid-from day kept): March 2029 to August 2030, eighteen months (a guard)", () => {
    const w = walk([{ on: "2027-06-01", status: "ACTIVE", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2027-09-01", status: "ENDED", renewalDay: "2028-06-01", paidFromDay: "2027-06-01" }, { on: "2029-03-01", status: "ACTIVE", renewalDay: "2029-09-01", paidFromDay: "2027-06-01" }, { on: "2029-07-01", status: "ACTIVE", renewalDay: "2030-09-01", paidFromDay: "2027-06-01" }], "2029-01-01", "2030-10-31");
    expect(w.earning).toEqual(months("2029-03", "2030-08"));
  });
  it("the paid-from day each walk's payment writes, by the three cases", () => {
    // (a) and (e)'s first: a trial; (e)'s second and (d)'s and (g)'s and (p)'s: Active, renewal not come, kept; (c): renewal passed.
    expect(paidFromOnPayment({ status: "TRIAL", dueDay: "2027-06-01", paidFromDay: null, paidOnDay: "2027-01-10", todayDay: "2027-01-10" })).toBe("2027-06-01");
    expect(paidFromOnPayment({ status: "ACTIVE", dueDay: "2028-06-01", paidFromDay: "2027-06-01", paidOnDay: "2026-12-10", todayDay: "2026-12-10" })).toBe("2027-06-01");
    expect(paidFromOnPayment({ status: "ACTIVE", dueDay: "2027-12-01", paidFromDay: "2026-12-01", paidOnDay: "2027-09-01", todayDay: "2027-09-01" })).toBe("2026-12-01");
    expect(paidFromOnPayment({ status: "ACTIVE", dueDay: "2027-06-01", paidFromDay: null, paidOnDay: "2027-02-10", todayDay: "2027-02-10" })).toBeNull();
    expect(paidFromOnPayment({ status: "ACTIVE", dueDay: "2029-09-01", paidFromDay: "2027-06-01", paidOnDay: "2029-07-01", todayDay: "2029-07-01" })).toBe("2027-06-01");
    expect(paidFromOnPayment({ status: "DUE", dueDay: "2026-09-26", paidFromDay: null, paidOnDay: "2026-11-26", todayDay: "2026-11-26" })).toBe("2026-09-26");
    // (b): Due on its first day; (k): no status; (m): Due by hand; (n) and (o): a trial by hand.
    expect(paidFromOnPayment({ status: "DUE", dueDay: "2026-11-26", paidFromDay: null, paidOnDay: "2026-11-26", todayDay: "2026-11-26" })).toBe("2026-11-26");
    expect(paidFromOnPayment({ status: null, dueDay: null, paidFromDay: null, paidOnDay: "2026-11-26", todayDay: "2026-11-26" })).toBe("2026-11-26");
    expect(paidFromOnPayment({ status: "DUE", dueDay: "2028-06-01", paidFromDay: "2027-06-01", paidOnDay: "2027-10-01", todayDay: "2027-10-01" })).toBe("2028-06-01");
    expect(paidFromOnPayment({ status: "TRIAL", dueDay: "2028-06-01", paidFromDay: "2027-06-01", paidOnDay: "2027-11-01", todayDay: "2027-11-01" })).toBe("2028-06-01");
    expect(paidFromOnPayment({ status: "TRIAL", dueDay: "2029-09-01", paidFromDay: "2027-06-01", paidOnDay: "2029-03-10", todayDay: "2029-03-10" })).toBe("2029-09-01");
  });
  it("an older answer without the new fields parses: the flag false, the list empty, the count 0", () => {
    const school0 = { id: "s1", name: "ZZ", subscriptionStatus: "ACTIVE", planName: null, priceMonthlyPaise: 100 };
    const partner = operatorPartnerSchema.parse({ id: "p1", name: "ZZ Partner", phone: null, email: null, percentTenths: 100, notes: "", createdAt: "2026-11-26T00:00:00.000Z", schools: [school0], owedThisMonthPaise: 0 });
    expect(partner.schools[0]!.notStarted).toBe(false);
    expect(partner.notStartedSchools).toEqual([]);
    const row = operatorDashboardSchema.shape.partners.element.parse({ id: "p1", name: "ZZ Partner", percentTenths: 100, schools: 1, owedThisMonthPaise: 0 });
    expect(row.notStartedSchools).toBe(0);
  });
});

describe("the office's own card's answer (GET /api/v1/office/subscription)", () => {
  it("the office's answer parses with no plansOpen, as a server from before the field sends it, and with a null one: neither names who may enroll, and an answer that carries the three facts keeps them (a guard)", () => {
    // A whole answer, less the field: terms not set, no figure, no dates, recording open.
    const answer = { termsSet: false, subscriptionFigure: null, freeUntil: null, renewsOn: null, state: SCHOOL_TERMS_STATES[0], recording: { paused: false, since: null } };
    const older = officeSubscriptionSchema.safeParse(answer);
    expect(older.success, "an answer with no plansOpen parses").toBe(true);
    expect(older.success ? (older.data.plansOpen ?? null) : "not parsed", "what it names").toBeNull();
    expect(officeSubscriptionSchema.parse({ ...answer, plansOpen: null }).plansOpen, "a null one").toBeNull();
    const facts = { students: true, teachers: false, minorSaleShut: true };
    expect(officeSubscriptionSchema.parse({ ...answer, plansOpen: facts }).plansOpen, "the three facts").toEqual(facts);
  });
});

describe("no school's premium covers a plan (decision 0012, decision 1)", () => {
  it("the passes' contract holds no INCLUDED: an offer said to be included by a school is refused, and the contracts keep no rule of a school's cover", () => {
    expect(contracts.PASS_BUY_STATES, "the buy states").toEqual(["PAY", "ASK_GUARDIAN", "ADULT_BUYS_OWN", "NOT_ASKED", "NOT_ON_SALE"]);
    expect(contracts.passBuyStateSchema.safeParse("INCLUDED").success ? "taken" : "refused", "INCLUDED").toBe("refused");
    const offer = { plan: "STUDENT", holder: { userId: "czz0000000000000000pupil1", name: "ZZ Pupil", studentMembershipId: null, self: true }, holdsUntil: null, prices: [], buy: "INCLUDED" };
    expect(contracts.passOfferSchema.safeParse(offer).success ? "taken" : "refused", "an offer that says INCLUDED").toBe("refused");
    expect(["liveCover", "COVER_STOPS_WHILE"].filter((name) => name in contracts), "the cover's rule and its statuses").toEqual([]);
  });
});

describe("what a preview of a school's enrolment showed a person pays there (decision 0012, decision 2)", () => {
  it("a save's body takes back what its preview showed a person pays there for each plan, the Teacher plan's null at a college, and refuses it shaped otherwise; it is read from the enrolment as answered", () => {
    // A form's read of a school's enrolment, both plans at our price.
    const asRead = { students: false, teachers: true, studentPrice: contracts.OUR_PLAN_PRICE, teacherPrice: contracts.OUR_PLAN_PRICE };
    const paid = { monthPaise: 9_900, yearPaise: 99_900 };
    const takes = (shown: unknown) => contracts.schoolPlansOpenBodySchema.safeParse({ students: true, expect: asRead, shown }).success;
    const taken = [takes({ student: paid, teacher: null }), takes({ student: paid, teacher: { monthPaise: 19_900 } }), takes({ student: paid, teacher: null, plan: "STUDENT" })].join(" ");
    expect(taken, "taken, a period missing, a key of its own").toBe("true false false");
    const college = { schoolId: "zz-college", name: "ZZ College", college: true, students: true, teachers: false, studentPrice: { setting: contracts.OUR_PLAN_PRICE, ...paid }, teacherPrice: null };
    expect(contracts.plansOpenShown(college)).toEqual({ student: paid, teacher: null });
  });
});
