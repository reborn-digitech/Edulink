import "server-only";
import { randomUUID } from "node:crypto";
import { normaliseLocale } from "@edulink/i18n";
import {
  PASS_PERIODS,
  PASS_REFUND_DAYS,
  passFeaturesSchema,
  passSaleAtSchema,
  planPriceProblem,
  schoolPlanPrices,
  type FeatureCode,
  type OperatorPassOrder,
  type OperatorPassOrders,
  type PassBuyState,
  type PassCheckout,
  type PassFeatures,
  type PassOffer,
  type PassOrderStatus,
  type PassOrderView,
  type PassOverview,
  type PassPeriod,
  type PassPrice,
  type PassSaleAt,
  type PlanCode,
  type PlanPriceRefusal,
} from "@edulink/contracts";
import { translator, type TranslationKey } from "@/lib/i18n/dictionary";
import { db } from "./db";
import { audit } from "./audit";
import { notify } from "./notify";
import { AccessError } from "./access-error";
import { forOwnSchools, forUser } from "./tenant-context";
import { readJson } from "./json";
import { dateKeyInZone } from "./dates";
import { noticeDate } from "./notice-dates";
import { countsUnderEighteen } from "./under-eighteen";
import { BIRTHDAY_ZONE } from "./adulthood";
import { familyChildren, type FamilyChild } from "./family-child";
import { schoolOfStudy } from "./student-place";
import { birthdateNotOnRecord } from "./birthdate-not-on-record";
import { planSaleDays } from "./plan-sale-days";
import { featuresOn } from "./platform-features";
import { companyDetails, invoiceNumberOf, invoiceSeriesOf, type CompanyDetails, type InvoiceParty } from "./gig-payments";
import { createPassOrderAtGateway, GigGatewayError, paymentRefundedAtGateway, platformAccount, refundSeat, transport, verifySeatCheckout } from "./gig-gateway";
import { activePlans, grantPassFromOrder, lockHolderPlan, moveUpAfterRefund, myPlans, PLAN_NAME_KEY, PLAN_TABLE, planForCard, planHeldUntilMany, planLastDay, passWindows, putBackPassEntitlements, revokePassEntitlements, windowsEndingBetween, schoolCover, schoolForSale, type SchoolForSale } from "./person-plans";
import type { ActiveContext } from "./session";

/**
 * PASSES BOUGHT THROUGH RAZORPAY (17 October 2026; decision 0006 and its collection rule).
 *
 * WHAT A PASS IS. A month or a year of one plan sold per person (person-plans.ts): STUDENT, TEACHER or EXPERT. What the
 * person pays is the taxable value, frozen on the order when it is made: for the Student and Teacher plans the price at
 * the holder's school (ours, ours less the school's discount, or the school's own: contracts schoolPlanPrices, decision
 * 0012 point 18), for the Expert plan ours. The order records how it was priced (point 19): the school, our price for
 * the period bought, and the school's discount or own price; and, for the Student and Teacher plans, what the plan gave
 * the holder at the holder's school (decision 9). GST at the pass's rate (GigSettings.passGstPercent, else the
 * company's rate) is added and the gateway charges the total.
 *
 * WHO PAYS. A student who is eighteen or over, a teacher and an expert buy their own plan, on a session of that role
 * (PLAN_TABLE), or at a school and a role that the request names and the account holds a place in (the phone's link,
 * point 17). A guardian buys the STUDENT plan for a child under eighteen, picked from their own children, the
 * school's stand-in for a pupil with no family on the app among them (decision 0012's amendment to point 32, clause
 * (c)); a child who is eighteen or over buys their own. A pupil under eighteen never pays: they ask, and their
 * guardians receive a notice in the app (once a day at most). Who counts as under eighteen is the rule's answer
 * (under-eighteen.ts). Policy 0002: no card detail ever touches the platform — the gateway's page takes it.
 *
 * WHERE THE MONEY GOES. The company's own gateway account (gig-gateway.ts, the same transport, key and devbox as
 * paid seats), as the company's own revenue: a plain order, no transfer, no Route, no split. Decision 0003 is
 * untouched — a school's fees never come here.
 *
 * ONE DOOR FOR A CAPTURE: `markPassPaid`, used by the checkout's confirm, the platform webhook
 * (/api/webhooks/razorpay/platform) and the devbox page alike, so a pass settles once and the rest are told
 * "already". Inside one transaction it claims the order (CREATED or FAILED → PAID, the gateway's payment id unique
 * on the table), writes the ORDER entitlements through person-plans.ts grantPassFromOrder (the one writer of
 * Entitlement; a renewal extends from the current end) and issues the tax invoice in the company's "PASS" series
 * under the GigSettings row lock. The amount is compared with the order the server itself made.
 *
 * WHEN A PASS IS ON SALE. The plan is asked for (active); the holder's school is enabled for the holder's role (the
 * Student and Teacher plans alone: at a school that is not enabled there is no offer, and a checkout or an ask is
 * refused as a plan not on sale is; decision 0012, decision 3 and point 22); a period is offered only where our price
 * and the price at the school are each at least ₹1, and the school's is not above ours (points 18 and 20); the gateway
 * is there (transport not "off"); the company's invoice details are complete (legal name, GSTIN, state code); and, for
 * a Student or Teacher plan whose holder counts as under eighteen, the sale for a child under eighteen has been opened
 * (GigSettings.minorSaleOpenedAt, point 32). Otherwise the offer reads not on sale, and a checkout is refused with that
 * reason. Each holder is judged at the holder's own school, the child's for a guardian's child (points 15 and 17),
 * read once for a call under that school's own binding.
 *
 * REFUNDS. The operator's alone: the whole total, within PASS_REFUND_DAYS of payment, revoking the entitlements the
 * pass opened. A Student or Teacher plan of the holder's that waits behind the refunded pass moves up by the time that
 * pass had left (decision 0012 point 30; person-plans.ts moveUpAfterRefund); an Expert refund moves nothing. The order
 * is claimed REFUNDED first (so two clicks refund once), in one transaction with the move and the revoke, under the
 * holder's lock (person-plans.ts lockHolderPlan); then the gateway is asked. A gateway that refuses puts the order back
 * to PAID and the pass back for the time it had left, from where the holder's latest plan of that kind ends, or from
 * that moment where none is still to end (an Expert pass as it was). A refund.failed from the webhook does the same.
 */

const SETTINGS_ID = "gigs";
const ZONE = "Asia/Kolkata";
const DAY_MS = 86_400_000;
/**
 * A checkout reopened within this long, for the same pass priced alike at the same school, is handed the same order.
 */
const REUSE_ORDER_MS = 30 * 60_000;
const MONTHS_OF: Record<PassPeriod, number> = { MONTH: 1, YEAR: 12 };

export type PassResult<T> = ({ ok: true } & T) | { ok: false; errorKey: TranslationKey; vars?: Record<string, string | number> };

/* -------------------------------------------------------------------------- */
/* For the test suites                                                         */
/* -------------------------------------------------------------------------- */

/**
 * FOR THE TEST SUITES ONLY, as person-plans.ts setActivePlansForTests: the suites run against the developer's own
 * database and in parallel, and the company's invoice details and the plans' prices are shared rows another suite
 * (gig-payments) blanks and restores while it runs. While VITEST is set and this was given, the seller and the
 * prices come from it, never from those rows. Never read by a running server.
 */
type SaleForTests = { company: CompanyDetails; prices: Record<PlanCode, { monthly: number; yearly: number }> };
const TEST_KEY = "__edulinkPassSaleForTests";
export function setPassSaleForTests(value: SaleForTests | null): void {
  if (!process.env.VITEST) throw new Error("setPassSaleForTests is for the test suites alone");
  (globalThis as Record<string, unknown>)[TEST_KEY] = value;
}
function saleForTests(): SaleForTests | null {
  if (!process.env.VITEST) return null;
  return ((globalThis as Record<string, unknown>)[TEST_KEY] as SaleForTests | undefined) ?? null;
}

/* -------------------------------------------------------------------------- */
/* Prices, the seller, the sale                                                */
/* -------------------------------------------------------------------------- */

/** The company as the seller: GigSettings' details (the payouts' seller block). */
async function seller(): Promise<CompanyDetails> {
  return saleForTests()?.company ?? (await companyDetails());
}

/** The plan's two prices in paise, as the operator set them. */
async function pricesOf(plan: PlanCode): Promise<{ monthly: number; yearly: number }> {
  const forTests = saleForTests();
  if (forTests) return forTests.prices[plan];
  const card = await planForCard(plan);
  return { monthly: card.pricePaise, yearly: card.yearlyPricePaise };
}

/** GST on a price, rounded to the paisa as every company figure is. */
export const passGstOf = (amountPaise: number, percent: number): number => Math.round((amountPaise * percent) / 100);

/** One period's figures under today's rate. */
export function passFigures(period: PassPeriod, amountPaise: number, gstPercent: number): PassPrice {
  const gstPaise = passGstOf(amountPaise, gstPercent);
  return { period, amountPaise, gstPaise, totalPaise: amountPaise + gstPaise };
}

/** The periods a plan is sold for: those priced at ₹1 or more. */
async function pricesFor(plan: PlanCode, gstPercent: number): Promise<PassPrice[]> {
  const p = await pricesOf(plan);
  return PASS_PERIODS.map((period) => passFigures(period, period === "MONTH" ? p.monthly : p.yearly, gstPercent)).filter((x) => x.amountPaise >= 100);
}

/** How one period was priced (decision 0012, point 19): the school, our price, the school's discount or own price. */
type PriceRecord = { pricedAtSchoolId: string | null; listPricePaise: number; schoolDiscountBps: number | null; schoolOwnPricePaise: number | null };
/** A plan's periods for one holder, each with how it was priced; `problem` where the school's setting cannot stand. */
type PricedAt = { prices: PassPrice[]; records: Map<PassPeriod, PriceRecord>; problem: PlanPriceRefusal | null };

/**
 * A plan's price for one holder (decision 0012, points 18 and 20): the Student and Teacher plans at the price at the
 * holder's school (contracts schoolPlanPrices), the Expert plan and a plan read with no school at ours. A period is
 * offered only where our price and the price at the school are each at least ₹1, and the school's is not above ours; a
 * setting that cannot stand against our price offers none.
 */
async function pricesAt(plan: PlanCode, sale: SchoolForSale | null, rate: number, oursOf: (plan: PlanCode) => Promise<{ monthly: number; yearly: number }> = pricesOf): Promise<PricedAt> {
  const ours = await oursOf(plan);
  const ourPrices = { monthPaise: ours.monthly, yearPaise: ours.yearly };
  const oursFor = (period: PassPeriod) => (period === "MONTH" ? ours.monthly : ours.yearly);
  const records = new Map<PassPeriod, PriceRecord>();
  const setting = sale && plan !== "EXPERT" ? sale.price[plan] : null;
  if (!sale || !setting) {
    const prices = PASS_PERIODS.filter((period) => oursFor(period) >= 100).map((period) => passFigures(period, oursFor(period), rate));
    for (const p of prices) records.set(p.period, { pricedAtSchoolId: null, listPricePaise: p.amountPaise, schoolDiscountBps: null, schoolOwnPricePaise: null });
    return { prices, records, problem: null };
  }
  const problem = planPriceProblem(ourPrices, setting);
  if (problem) return { prices: [], records, problem };
  const at = schoolPlanPrices(ourPrices, setting);
  const own = setting.monthPaise !== null && setting.yearPaise !== null;
  const prices: PassPrice[] = [];
  for (const period of PASS_PERIODS) {
    const list = oursFor(period);
    const pays = period === "MONTH" ? at.monthPaise : at.yearPaise;
    if (list < 100 || pays < 100 || pays > list) continue;
    prices.push(passFigures(period, pays, rate));
    records.set(period, { pricedAtSchoolId: sale.id, listPricePaise: list, schoolDiscountBps: setting.discountBps, schoolOwnPricePaise: own ? (period === "MONTH" ? setting.monthPaise : setting.yearPaise) : null });
  }
  return { prices, records, problem: null };
}

/**
 * Whether a person can buy this plan here now, and at what: the company can sell (a gateway, a seller a tax invoice can
 * name) and the plan is priced. The operator's confirmation when a plan is asked for says so, or "Nobody can buy this plan
 * yet: payment is not set up." while not (decision 0010; C3a, C4 point 4).
 */
export async function planSale(plan: PlanCode): Promise<{ onSale: boolean; price: { monthlyPaise: number; yearlyPaise: number } | null }> {
  const { open, company } = await saleOpen();
  const prices = await pricesFor(plan, company.gstPercent);
  if (!open || prices.length === 0) return { onSale: false, price: null };
  return { onSale: true, price: { monthlyPaise: prices.find((p) => p.period === "MONTH")?.amountPaise ?? 0, yearlyPaise: prices.find((p) => p.period === "YEAR")?.amountPaise ?? 0 } };
}

/** Whether the company can sell anything at all just now: a gateway, and a seller a tax invoice can name. */
async function saleOpen(): Promise<{ open: boolean; company: CompanyDetails }> {
  const company = await seller();
  return { open: transport() !== "off" && company.missing.length === 0, company };
}

/** The pass's GST rate and the invoice's service code: GigSettings' own for passes where set, else the company's. */
const passRate = (company: CompanyDetails): number => company.passGstPercent ?? company.gstPercent;
const passSac = (company: CompanyDetails): string => company.passSacCode ?? company.sacCode;

/* -------------------------------------------------------------------------- */
/* Who may buy what                                                            */
/* -------------------------------------------------------------------------- */

const nameOf = (u: { name: string; preferredName: string | null }) => u.preferredName ?? u.name;

/** Whether the account counts as under eighteen today in India: the rule's answer (under-eighteen.ts). */
async function isMinorNow(userId: string, now: Date): Promise<boolean> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { id: true, birthdate: true, isMinor: true } });
  return u ? countsUnderEighteen(u, BIRTHDAY_ZONE, now) : false;
}

/**
 * `schoolId`: where the holder is judged (the cover, the switch and the price): the session's school for oneself, the
 * child's place's school for a guardian's child (decision 0012, points 15 and 17).
 */
type Holder = { userId: string; name: string; studentMembershipId: string | null; self: boolean; minor: boolean; adultChild: boolean; schoolId: string | null };

/** A guardian's child as a holder, under eighteen by the rule on the institution's calendar (`adult` there). */
const holderOfChild = (child: FamilyChild): Holder => ({ userId: child.studentUserId, name: child.name, studentMembershipId: child.studentMembershipId, self: false, minor: !child.adult, adultChild: child.adult, schoolId: child.schoolId });

/**
 * The holders this session may buy for, each with the one plan it buys: oneself by the session's role, or by the role a
 * link or a body names with a school where that pair counts (judgedAt), or a guardian's children.
 */
async function holdersFor(ctx: ActiveContext, now: Date, at: SaleAt | null = null): Promise<{ plan: PlanCode; holder: Holder }[]> {
  const out: { plan: PlanCode; holder: Holder }[] = [];
  // A school and a role named by a link or a body that count (judgedAt): oneself alone, judged as that role there.
  if (at) return [{ plan: at.plan, holder: { userId: ctx.user.id, name: ctx.user.preferredName ?? ctx.user.name, studentMembershipId: null, self: true, minor: await isMinorNow(ctx.user.id, now), adultChild: false, schoolId: at.schoolId } }];
  const own = ctx.role ? PLAN_TABLE[ctx.role] : undefined;
  if (own) {
    out.push({ plan: own.plan, holder: { userId: ctx.user.id, name: ctx.user.preferredName ?? ctx.user.name, studentMembershipId: null, self: true, minor: await isMinorNow(ctx.user.id, now), adultChild: false, schoolId: ctx.schoolId } });
  }
  if (ctx.role === "PARENT") {
    // The offers read every child's age, a school's child among them: `everyAge`.
    for (const child of await familyChildren(ctx.user.id, { everyAge: true })) {
      if (child.leftAt) continue;
      out.push({ plan: "STUDENT", holder: holderOfChild(child) });
    }
  }
  return out;
}

/**
 * What the person may do about one offer, or null where there is none: the Student and Teacher plans are offered only
 * at a school enabled for the holder's role (decision 0012, decision 3), and to a holder who counts as under eighteen
 * only once the sale for a child under eighteen has been opened (point 32). A plan of which nothing it gives is
 * switched on for the holder (each of its features off for everyone, or off at the holder's school) is not on sale to
 * them (`gives`); a plan already held is not touched by it.
 */
async function buyState(input: { plan: PlanCode; asked: boolean; covered: boolean; enabled: boolean; open: boolean; priced: boolean; gives: boolean; holder: Holder; minorSaleOpen: () => Promise<boolean> }): Promise<PassBuyState | null> {
  const atSchool = input.plan !== "EXPERT";
  if (!input.asked) return "NOT_ASKED";
  // A covered holder is offered no Pay (decision 0010 decision 12): their school's premium already opens the plan.
  if (input.covered) return "INCLUDED";
  if (atSchool && !input.enabled) return null;
  if (input.holder.adultChild) return "ADULT_BUYS_OWN";
  if (!input.open || !input.priced || !input.gives) return "NOT_ON_SALE";
  if (atSchool && input.holder.minor && !(await input.minorSaleOpen())) return "NOT_ON_SALE";
  if (input.holder.self && input.holder.minor) return "ASK_GUARDIAN";
  return "PAY";
}

/**
 * The offers that say what the plan gives there: a Student or Teacher plan's offer that a plan card can stand behind,
 * not NOT_ASKED or INCLUDED.
 */
const SHOWS_FEATURES: ReadonlySet<PassBuyState> = new Set<PassBuyState>(["PAY", "ASK_GUARDIAN", "ADULT_BUYS_OWN", "NOT_ON_SALE"]);
const showsFeatures = (plan: PlanCode, state: PassBuyState | null): boolean => plan !== "EXPERT" && state !== null && SHOWS_FEATURES.has(state);

/**
 * WHAT THE PLAN GIVES ITS HOLDER THERE (decision 0012, decision 9 and point 31): each feature the plan's row names,
 * included or not. Not included: a feature the operator has switched off for everyone (`on`, the platform's switches);
 * at the holder's school, the assistant where its ASSISTANT module is off and teacher sessions where it does not let
 * its teachers offer guidance.
 */
function featuresAt(listed: readonly FeatureCode[], on: readonly FeatureCode[], school: { assistantOn: boolean; guidanceOn: boolean }): PassFeatures {
  const off = (f: FeatureCode): boolean => !on.includes(f) || (f === "ASSISTANT" && !school.assistantOn) || (f === "TEACHER_SESSIONS" && !school.guidanceOn);
  return { included: listed.filter((f) => !off(f)), notIncluded: listed.filter(off) };
}

/** What a school decides of the Expert plan: nothing, so the plan is judged by the platform's switches alone. */
const EVERY_SCHOOL_SWITCH: { assistantOn: boolean; guidanceOn: boolean } = { assistantOn: true, guidanceOn: true };

/** Whether two readings of what a plan gives name the same features in each group, whatever their order. */
const sameFeatures = (a: PassFeatures, b: PassFeatures): boolean => [...a.included].sort().join() === [...b.included].sort().join() && [...a.notIncluded].sort().join() === [...b.notIncluded].sort().join();

/**
 * One holder's offer as the sale judges it: its state (null: no offer), its periods and how each was priced, and the
 * holder's school as read for it (null where none was read).
 */
type Judged = PricedAt & { state: PassBuyState | null; sale: SchoolForSale | null };

/**
 * THE SALE AS ONE CALL READS IT, for the overview and the checkout alike: the company, the plans asked for, our prices
 * of each plan and each holder's school (schoolForSale), each handed on within the call, and the day the sale for a
 * child under eighteen opened, where a holder meets that step. A call made afresh reads them afresh.
 */
async function saleReading() {
  const { open, company } = await saleOpen();
  const rate = passRate(company);
  const asked = await activePlans();
  const schools = new Map<string, Promise<SchoolForSale>>();
  const ours = new Map<PlanCode, Promise<{ monthly: number; yearly: number }>>();
  let minorDay: Promise<boolean> | null = null;
  const minorSaleOpen = () => (minorDay ??= planSaleDays().then((days) => days.minorSaleOpened !== null));
  const schoolOf = (schoolId: string): Promise<SchoolForSale> => {
    const read = schools.get(schoolId) ?? schoolForSale(schoolId);
    schools.set(schoolId, read);
    return read;
  };
  const oursOf = (plan: PlanCode): Promise<{ monthly: number; yearly: number }> => {
    const read = ours.get(plan) ?? pricesOf(plan);
    ours.set(plan, read);
    return read;
  };
  const listed = new Map<PlanCode, Promise<FeatureCode[]>>();
  let on: Promise<FeatureCode[]> | null = null;
  /**
   * What a plan gives a holder at a school with these two switches; the plan's row and the platform's switches are
   * read once in a call.
   */
  const givenAt = async (plan: PlanCode, school: { assistantOn: boolean; guidanceOn: boolean }): Promise<PassFeatures> => {
    const features = listed.get(plan) ?? planForCard(plan).then((row) => row.features);
    listed.set(plan, features);
    return featuresAt(await features, await (on ??= featuresOn()), school);
  };
  const judge = async (plan: PlanCode, holder: Holder): Promise<Judged> => {
    const sale = asked.has(plan) && plan !== "EXPERT" && holder.schoolId ? await schoolOf(holder.schoolId) : null;
    const priced = await pricesAt(plan, sale, rate, oursOf);
    const enabled = sale !== null && (plan === "STUDENT" ? sale.open.students : sale.open.teachers);
    // Whether the plan gives the holder anything: a Student or Teacher plan at the school read for the holder,
    // the Expert plan by the platform's switches alone.
    const school = plan === "EXPERT" ? EVERY_SCHOOL_SWITCH : sale;
    const gives = !asked.has(plan) || !school || (await givenAt(plan, school)).included.length > 0;
    const state = await buyState({ plan, asked: asked.has(plan), covered: sale?.cover.has(plan) ?? false, enabled, open, priced: priced.prices.length > 0, gives, holder, minorSaleOpen });
    return { ...priced, state, sale };
  };
  /**
   * What a plan gives the holder at the school their offer was judged at (decision 0012, decision 9), on an offer that
   * says it; else null.
   */
  const readingOf = async (plan: PlanCode, judged: Judged): Promise<PassFeatures | null> => {
    if (!showsFeatures(plan, judged.state) || !judged.sale) return null;
    return givenAt(plan, judged.sale);
  };
  return { rate, judge, schoolOf, oursOf, asked, readingOf };
}

type Reading = Awaited<ReturnType<typeof saleReading>>;

/** The plans I hold, and each pass I may buy, for whom, at what price: judged at `at` where a named school counts. */
async function offersFor(ctx: ActiveContext, now: Date, reading: Reading, at: SaleAt | null): Promise<PassOverview> {
  const held = await myPlans(ctx.user.id, now);
  const shown: { plan: PlanCode; holder: Holder; judged: Judged & { state: PassBuyState } }[] = [];
  for (const { plan, holder } of await holdersFor(ctx, now, at)) {
    const judged = await reading.judge(plan, holder);
    if (judged.state !== null) shown.push({ plan, holder, judged: { ...judged, state: judged.state } });
  }
  const ends = new Map<PlanCode, Map<string, Date | null>>();
  for (const plan of new Set(shown.map((s) => s.plan))) ends.set(plan, await planHeldUntilMany(shown.filter((s) => s.plan === plan).map((s) => s.holder.userId), plan, now));
  const offers: PassOffer[] = [];
  for (const { plan, holder, judged } of shown) {
    const until = ends.get(plan)?.get(holder.userId) ?? null;
    // A person's own Student offer that reads not on sale or asks a guardian, whose holder counts as under eighteen,
    // says whether their date of birth is on record (decision 0012's amendment to point 32, clause (e)), at the school
    // they are judged at.
    const waits = judged.state === "NOT_ON_SALE" || judged.state === "ASK_GUARDIAN";
    const sign = plan === "STUDENT" && holder.self && holder.minor && waits && holder.schoolId ? await birthdateNotOnRecord("a plan's offer", holder.userId, holder.schoolId) : null;
    // What the plan gives the holder at the school they are judged at, on a Student or Teacher plan's offer that a plan
    // card can stand behind (decision 0012, decision 9).
    const features = await reading.readingOf(plan, judged);
    offers.push({
      plan,
      holder: { userId: holder.userId, name: holder.name, studentMembershipId: holder.studentMembershipId, self: holder.self },
      holdsUntil: until ? until.toISOString() : null,
      prices: judged.prices,
      buy: judged.state,
      ...(sign ? { birthdateNotOnRecord: sign } : {}),
      ...(features ? { features } : {}),
    });
  }
  return { held: held.map((h) => ({ plan: h.plan, validTo: h.validTo.toISOString() })), gstPercent: reading.rate, offers };
}

/** GET /api/v1/account/pass and /account/plan: the plans I hold, and each pass I may buy, for whom, at what price. */
export async function passOverview(ctx: ActiveContext, now: Date = new Date()): Promise<PassOverview> {
  return offersFor(ctx, now, await saleReading(), null);
}

/**
 * A SCHOOL AND A ROLE NAMED BY A LINK OR A BODY (decision 0012, point 17): they count where the plan of that role is
 * asked for and the account holds the account's own place at that school in that role, on the roll and active; the
 * person is then judged as that role at that school, the session itself not switched. A pair that does not count is
 * ignored on the Plans page and refused at the checkout.
 */
type SaleAt = { plan: PlanCode; role: "STUDENT" | "TEACHER"; schoolId: string; membershipId: string };
async function judgedAt(ctx: ActiveContext, named: PassSaleAt, reading: Reading): Promise<SaleAt | null> {
  const plan = PLAN_TABLE[named.role]?.plan;
  if (!plan || !reading.asked.has(plan)) return null;
  const place = await forUser(ctx.user.id, () => db.membership.findFirst({ where: { userId: ctx.user.id, schoolId: named.schoolId, role: named.role, status: "ACTIVE", leftAt: null }, select: { id: true, schoolId: true } }));
  if (!place) return null;
  if ((await reading.schoolOf(place.schoolId)).removed) return null;
  return { plan, role: named.role, schoolId: place.schoolId, membershipId: place.id };
}

/** What the Plans page draws, from one reading of the sale (account/plan/page.tsx). */
export type PlansPageView = { overview: PassOverview; at: SaleAt | null; hideSchoolPlans: boolean; own: { plan: PlanCode; prices: PassPrice[] } | null; marked: string | null };

/**
 * THE PLANS PAGE (account/plan/page.tsx): the overview, judged at the school and role the link names where they count;
 * whether the Student and Teacher plans' cards are left out (the person's own plan asked for, their school neither
 * covering it nor enabled for it); their own plan's two prices at their school; and the offer the link marks: the
 * place a child= names, or, where the child has left that place, the same child's offer at the school where the child
 * studies now, where this account is linked to the child there.
 */
export async function plansPageView(ctx: ActiveContext, link: { child?: string; school?: string; role?: string }, now: Date = new Date()): Promise<PlansPageView> {
  const reading = await saleReading();
  const named = passSaleAtSchema.safeParse({ schoolId: link.school, role: link.role });
  const at = named.success ? await judgedAt(ctx, named.data, reading) : null;
  const overview = await offersFor(ctx, now, reading, at);
  const role = at?.role ?? ctx.role;
  const plan = role ? PLAN_TABLE[role]?.plan : undefined;
  const schoolId = at?.schoolId ?? ctx.schoolId;
  let hideSchoolPlans = false;
  let own: PlansPageView["own"] = null;
  if ((plan === "STUDENT" || plan === "TEACHER") && reading.asked.has(plan)) {
    const sale = schoolId ? await reading.schoolOf(schoolId) : null;
    const enabled = sale !== null && (plan === "STUDENT" ? sale.open.students : sale.open.teachers);
    hideSchoolPlans = !enabled && !(sale?.cover.has(plan) ?? false);
    // Their own plan at the price at their school: the periods offered there alone.
    if (sale && enabled) own = { plan, prices: (await pricesAt(plan, sale, reading.rate, reading.oursOf)).prices };
  }
  const marked = await markedOffer(ctx, link.child);
  // The offer the link marks first, every other after it as it stood.
  if (marked) overview.offers.sort((a, b) => Number(b.holder.studentMembershipId === marked) - Number(a.holder.studentMembershipId === marked));
  return { overview, at, hideSchoolPlans, own, marked };
}

/**
 * THE OFFER A PLAN CARD IS ABOUT (decision 0012, decision 9 and point 21): the person's own offer of this plan, or, on a
 * guardian's card, the offer the Plans page marks for the child's place named, as the overview gives it. The card shows
 * its price and what the plan gives there for a Student or Teacher plan, so that the card and the Plans page say the same.
 */
export async function cardOffer(ctx: ActiveContext, plan: PlanCode, studentMembershipId: string | null, now: Date = new Date()): Promise<PassOffer | null> {
  const view = await plansPageView(ctx, studentMembershipId ? { child: studentMembershipId } : {}, now);
  if (studentMembershipId) return view.marked ? (view.overview.offers.find((o) => o.plan === plan && o.holder.studentMembershipId === view.marked) ?? null) : null;
  return view.overview.offers.find((o) => o.plan === plan && o.holder.self) ?? null;
}

/**
 * The offer a child= link marks for a guardian: that place, where this account is linked to it; where the child has
 * left it, the same child's place at the school where the child studies now, where this account is linked to that
 * place too; otherwise none. The guardian's Practice page asks it too: where it answers none, the plan card says why
 * in place of Subscribe.
 */
export async function markedOffer(ctx: ActiveContext, child: string | undefined): Promise<string | null> {
  if (!child || ctx.role !== "PARENT") return null;
  const kids = await familyChildren(ctx.user.id);
  const named = kids.find((k) => k.studentMembershipId === child);
  if (!named) return null;
  if (!named.leftAt) return named.studentMembershipId;
  const studies = await schoolOfStudy(named.studentUserId);
  return kids.find((k) => k.studentUserId === named.studentUserId && k.schoolId === studies && !k.leftAt)?.studentMembershipId ?? null;
}

/**
 * A CHILD'S PLAN FROM ANOTHER ROLE'S SESSION (decision 0012's amendment to point 32, clause (c); point 22): where the
 * account is an active guardian of the place a link names and is working in another role, the child's offer as the
 * guardian's entry would hold it, for that child alone; the child's name where the offer is there and the plan is
 * asked for, else null. The page then offers the switch to that entry.
 */
export async function childOfferElsewhere(ctx: ActiveContext, place: string): Promise<string | null> {
  if (ctx.role === "PARENT") return null;
  const link = await db.guardianship.findFirst({ where: { parentUserId: ctx.user.id, studentMembershipId: place, status: "ACTIVE" }, select: { studentSchoolId: true } });
  if (!link) return null;
  return forOwnSchools(ctx.user.id, [link.studentSchoolId], async () => {
    const [child] = await familyChildren(ctx.user.id, { everyAge: true, only: place });
    if (!child || child.leftAt) return null;
    const judged = await (await saleReading()).judge("STUDENT", holderOfChild(child));
    return judged.state !== null && judged.state !== "NOT_ASKED" ? child.name : null;
  });
}

const REFUSAL_OF: Record<Exclude<PassBuyState, "PAY">, TranslationKey> = {
  NOT_ASKED: "passes.refuseNotAsked",
  INCLUDED: "passes.refuseIncluded",
  NOT_ON_SALE: "passes.refuseNotOnSale",
  ASK_GUARDIAN: "passes.refuseAskGuardian",
  ADULT_BUYS_OWN: "passes.refuseAdultBuysOwn",
};

/* -------------------------------------------------------------------------- */
/* Views                                                                       */
/* -------------------------------------------------------------------------- */

const ORDER_SELECT = {
  id: true,
  userId: true,
  payerUserId: true,
  planCode: true,
  period: true,
  amountPaise: true,
  gstPaise: true,
  totalPaise: true,
  gstPercent: true,
  gatewayOrderId: true,
  gatewayPaymentId: true,
  status: true,
  paidAt: true,
  failedReason: true,
  refundedAt: true,
  refundedByUserId: true,
  gatewayRefundId: true,
  invoiceId: true,
  createdAt: true,
} as const;
type OrderRow = {
  id: string;
  userId: string;
  payerUserId: string;
  planCode: string;
  period: string;
  amountPaise: number;
  gstPaise: number;
  totalPaise: number;
  gstPercent: number;
  gatewayOrderId: string;
  gatewayPaymentId: string | null;
  status: string;
  paidAt: Date | null;
  failedReason: string | null;
  refundedAt: Date | null;
  refundedByUserId: string | null;
  gatewayRefundId: string | null;
  invoiceId: string | null;
  createdAt: Date;
};

async function viewsOf(rows: OrderRow[]): Promise<PassOrderView[]> {
  if (rows.length === 0) return [];
  const people = [...new Set(rows.flatMap((r) => [r.userId, r.payerUserId]))];
  const names = new Map((await db.user.findMany({ where: { id: { in: people } }, select: { id: true, name: true, preferredName: true } })).map((u) => [u.id, nameOf(u)]));
  const invoiceIds = rows.map((r) => r.invoiceId).filter((x): x is string => Boolean(x));
  const numbers = new Map((invoiceIds.length ? await db.passInvoice.findMany({ where: { id: { in: invoiceIds } }, select: { id: true, number: true } }) : []).map((i) => [i.id, i.number]));
  const windows = await passWindows(rows.map((r) => r.id));
  return rows.map((r) => {
    const w = windows.get(r.id);
    return {
      id: r.id,
      plan: r.planCode as PlanCode,
      period: r.period as PassPeriod,
      holderUserId: r.userId,
      holderName: names.get(r.userId) ?? "",
      payerUserId: r.payerUserId,
      payerName: names.get(r.payerUserId) ?? "",
      amountPaise: r.amountPaise,
      gstPaise: r.gstPaise,
      totalPaise: r.totalPaise,
      status: r.status as PassOrderStatus,
      createdAt: r.createdAt.toISOString(),
      paidAt: r.paidAt?.toISOString() ?? null,
      failedReason: r.failedReason,
      refundedAt: r.refundedAt?.toISOString() ?? null,
      validFrom: w ? w.validFrom.toISOString() : null,
      validTo: w ? w.validTo.toISOString() : null,
      invoiceNumber: r.invoiceId ? (numbers.get(r.invoiceId) ?? null) : null,
    };
  });
}

const keyIdNow = (): string => {
  try {
    return platformAccount()?.keyId ?? "devbox";
  } catch {
    return "off";
  }
};

async function checkoutOf(r: OrderRow, ctxUser: { name: string; email: string | null }, holderName: string, t: { planName: string }): Promise<PassCheckout> {
  return { paymentId: r.id, orderId: r.gatewayOrderId, keyId: keyIdNow(), amountPaise: r.totalPaise, currency: "INR", transport: transport(), title: t.planName, holderName, payerName: ctxUser.name, payerEmail: ctxUser.email };
}

/** The plan's name and period in the payer's language, for the gateway's panel and the invoice line. */
async function planTitle(plan: PlanCode, period: PassPeriod, locale: string): Promise<string> {
  const t = translator(normaliseLocale(locale));
  return t(period === "MONTH" ? "passes.titleMonth" : "passes.titleYear", { plan: t(PLAN_NAME_KEY[plan]) });
}

async function localeOf(userId: string): Promise<string> {
  const u = await db.user.findUnique({ where: { id: userId }, select: { prefs: true } });
  return normaliseLocale(readJson<{ locale?: string }>(u?.prefs ?? "{}", {}).locale);
}

/* -------------------------------------------------------------------------- */
/* Checkout                                                                    */
/* -------------------------------------------------------------------------- */

const PRICING_CHECK = "PassOrder_pricing_check";

/**
 * The database's refusal of an order's figures (PassOrder_pricing_check), read by the constraint's name in the error's
 * message, which stands in both of Prisma's error formats: the name as read, SQLSTATE 23514 where the message names no
 * constraint, or null for any other error.
 */
export function orderCheckRefusal(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const named = /check constraint\W+([A-Za-z_]\w*)/.exec(message)?.[1];
  if (named) return named === PRICING_CHECK ? named : null;
  return /\b23514\b/.test(message) ? "23514" : null;
}

/** A price that moved: the period's price as it now is, before GST and with it, in paise (the door writes them out). */
function priceNow(judged: Judged, period: PassPeriod): PassResult<never> {
  const price = judged.prices.find((p) => p.period === period);
  if (!price) return { ok: false, errorKey: "passes.refusePeriod" };
  return { ok: false, errorKey: "passes.refusePriceChanged", vars: { amount: price.amountPaise, total: price.totalPaise } };
}

/**
 * THE CHECKOUT: a plan and a period, for oneself (by the session's role, or at a school and a role the body names, which
 * judgedAt counts or the checkout refuses with nothing written) or (a guardian) for one child. Refused, with the reason,
 * unless the offer is PAY. The price is the price at the holder's school as read now (decision 0012, point 18), never
 * the client's, and the order records how it was priced (point 19). Where that reading names a setting that cannot
 * stand against our price, both are read once more: a price that then stands is refused with the price as it now is,
 * so that the person checks it before paying; one that does not is not on sale. The order is made at the company's
 * gateway with our row's id as its receipt. A checkout reopened within half an hour for the same pass, priced alike at
 * the same school and with the same record of what the plan gives, is handed the same order. Audited
 * "pass.order.start". The order of a Student or Teacher plan records what the plan gives the holder at the holder's
 * school at that moment (decision 0012, decision 9); a reading sent back with Pay that differs from it is refused, and
 * nothing is written.
 */
export async function openPassCheckout(ctx: ActiveContext, input: { plan: PlanCode; period: PassPeriod; studentMembershipId?: string | null; at?: PassSaleAt; shown?: PassFeatures }, now: Date = new Date()): Promise<PassResult<{ order: PassOrderView; checkout: PassCheckout }>> {
  let reading = await saleReading();
  // A school and a role named in the body count, or the checkout is refused with nothing written (point 17).
  const at = input.at ? await judgedAt(ctx, input.at, reading) : null;
  if (input.at && !at) throw new AccessError("access.wrongRoleForThisAction");
  const candidates = await holdersFor(ctx, now, at);
  const match = candidates.find((c) => c.plan === input.plan && (input.studentMembershipId ? c.holder.studentMembershipId === input.studentMembershipId : c.holder.self));
  if (!match) {
    // A child who is not this guardian's is "not found", as every family door says; a plan the role does not buy is a refusal.
    if (input.studentMembershipId) throw new AccessError("access.notYourChild", "NOT_FOUND");
    throw new AccessError("passes.refuseWrongPlan");
  }
  let judged = await reading.judge(input.plan, match.holder);
  // A setting that cannot stand against our price as read: the school and our price are read again, and a price
  // that then stands is refused with the price as it now is, so that the person checks it before paying (point 19).
  if (judged.problem) {
    reading = await saleReading();
    judged = await reading.judge(input.plan, match.holder);
    if (judged.state === "PAY") return priceNow(judged, input.period);
  }
  if (judged.state !== "PAY") return { ok: false, errorKey: judged.state ? REFUSAL_OF[judged.state] : "passes.refuseNotOnSale" };
  const price = judged.prices.find((p) => p.period === input.period);
  const record = judged.records.get(input.period);
  if (!price || !record) return { ok: false, errorKey: "passes.refusePeriod" };
  // What the plan gives the holder there now (decision 0012, decision 9), as the overview reads it, from the answer the
  // states were judged on: the order of a Student or Teacher plan records it, and a reading sent back with Pay that
  // differs from it is refused, with nothing written.
  const shown = await reading.readingOf(input.plan, judged);
  if (shown && input.shown && !sameFeatures(input.shown, shown)) return { ok: false, errorKey: "passes.refuseIncludedChanged" };

  const payer = await db.user.findUniqueOrThrow({ where: { id: ctx.user.id }, select: { name: true, email: true, prefs: true } });
  const locale = normaliseLocale(readJson<{ locale?: string }>(payer.prefs, {}).locale);
  const title = await planTitle(input.plan, input.period, locale);

  const waiting = await db.passOrder.findFirst({
    where: { payerUserId: ctx.user.id, userId: match.holder.userId, planCode: input.plan, period: input.period, status: "CREATED", totalPaise: price.totalPaise, pricedAtSchoolId: record.pricedAtSchoolId, listPricePaise: record.listPricePaise, schoolDiscountBps: record.schoolDiscountBps, schoolOwnPricePaise: record.schoolOwnPricePaise, ...(shown ? { featuresShown: { equals: shown } } : {}), createdAt: { gt: new Date(now.getTime() - REUSE_ORDER_MS) }, gatewayOrderId: { not: { startsWith: "pending_" } } },
    orderBy: { createdAt: "desc" },
    select: ORDER_SELECT,
  });
  if (waiting) {
    const [view] = await viewsOf([waiting]);
    return { ok: true, order: view!, checkout: await checkoutOf(waiting, payer, match.holder.name, { planName: title }) };
  }

  // The row first, so the gateway's order carries our id; the order id is written once the gateway answers. The order
  // records how it was priced (decision 0012, point 19); the database checks the figures (PassOrder_pricing_check).
  let row: OrderRow;
  try {
    row = await db.passOrder.create({
      data: { userId: match.holder.userId, payerUserId: ctx.user.id, planCode: input.plan, period: input.period, amountPaise: price.amountPaise, gstPaise: price.gstPaise, totalPaise: price.totalPaise, gstPercent: reading.rate, ...record, ...(shown ? { featuresShown: passFeaturesSchema.parse(shown) } : {}), gatewayOrderId: `pending_${randomUUID()}`, status: "CREATED" },
      select: ORDER_SELECT,
    });
  } catch (error) {
    const refusedBy = orderCheckRefusal(error);
    if (!refusedBy) throw error;
    console.error(`[pass-orders] the database refused an order's figures: ${refusedBy}`);
    // Answered by a fresh reading: the price as it now is where it differs from the refused row's, else not on sale.
    const fresh = await (await saleReading()).judge(input.plan, match.holder);
    const asNow = fresh.state === "PAY" ? fresh.prices.find((p) => p.period === input.period) : undefined;
    if (asNow && (asNow.amountPaise !== price.amountPaise || asNow.totalPaise !== price.totalPaise)) return { ok: false, errorKey: "passes.refusePriceChanged", vars: { amount: asNow.amountPaise, total: asNow.totalPaise } };
    return { ok: false, errorKey: "passes.refuseNotOnSale" };
  }
  let gatewayOrderId: string;
  try {
    gatewayOrderId = (await createPassOrderAtGateway({ amountPaise: price.totalPaise, receipt: row.id, notes: { shalaghar_pass_order: row.id, plan: input.plan, period: input.period } })).orderId;
  } catch (error) {
    const reason = error instanceof GigGatewayError ? error.message : "gateway error";
    await db.passOrder.update({ where: { id: row.id }, data: { status: "FAILED", failedReason: reason.slice(0, 200) } });
    return { ok: false, errorKey: "passes.refuseGatewayDown" };
  }
  const made = await db.passOrder.update({ where: { id: row.id }, data: { gatewayOrderId }, select: ORDER_SELECT });
  await audit({ schoolId: null, actorUserId: ctx.user.id, action: "pass.order.start", targetType: "PassOrder", targetId: made.id, meta: { plan: input.plan, period: input.period, holderUserId: match.holder.userId, amountPaise: price.amountPaise, gstPaise: price.gstPaise, totalPaise: price.totalPaise, gatewayOrderId } });
  const [view] = await viewsOf([made]);
  return { ok: true, order: view!, checkout: await checkoutOf(made, payer, match.holder.name, { planName: title }) };
}

/* -------------------------------------------------------------------------- */
/* The one door a capture comes through                                        */
/* -------------------------------------------------------------------------- */

export type PassCaptureOutcome = "settled" | "already" | "unknown-order" | "amount-mismatch" | "not-settleable";

type InvoiceTx = typeof db;

/**
 * The next number in the company's pass series, under the GigSettings row lock the caller's transaction then holds;
 * refused (InvoiceNumberRefused, so the capture's transaction is rolled back whole) over sixteen characters or outside
 * letters, digits, hyphen and slash (TA-525, decision 0006 as amended on 14 November 2026).
 */
async function nextPassNumber(tx: InvoiceTx, series: string): Promise<{ serial: number; number: string }> {
  await tx.$queryRaw`SELECT "id" FROM "GigSettings" WHERE "id" = ${SETTINGS_ID} FOR UPDATE`;
  const last = (await tx.passInvoice.findFirst({ where: { series }, orderBy: { serial: "desc" }, select: { serial: true } }))?.serial;
  const serial = (last ?? 0) + 1;
  return { serial, number: invoiceNumberOf(series, serial) };
}

/**
 * The tax invoice for one paid pass, inside the caller's transaction: the next number of the financial year's PASS
 * series, the seller as GigSettings states it, the payer as the buyer (no GSTIN: a person; no address on record, so
 * the place of supply is the company's own state and the tax CGST+SGST — the accountant confirms, decision 0006),
 * one line, every figure the order's own. Null while the company's details are incomplete (nothing is sold then).
 */
async function writePassInvoice(tx: InvoiceTx, company: CompanyDetails, order: OrderRow, window: { validFrom: Date; validTo: Date }, issuedAt: Date): Promise<{ id: string; number: string } | null> {
  if (company.missing.length > 0) return null;
  const payer = await tx.user.findUniqueOrThrow({ where: { id: order.payerUserId }, select: { name: true, prefs: true } });
  const holder = order.userId === order.payerUserId ? payer : await tx.user.findUniqueOrThrow({ where: { id: order.userId }, select: { name: true, prefs: true } });
  const locale = normaliseLocale(readJson<{ locale?: string }>(payer.prefs, {}).locale);
  const sellerParty: InvoiceParty = { name: company.legalName ?? "", gstin: company.gstin, address: company.address, stateCode: company.stateCode };
  const buyer: InvoiceParty = { name: payer.name, gstin: null, address: null, stateCode: null };
  const cgstPaise = Math.floor(order.gstPaise / 2);
  const sgstPaise = order.gstPaise - cgstPaise;
  const series = invoiceSeriesOf(company.invoicePrefix, "P", issuedAt);
  const n = await nextPassNumber(tx, series);
  const lines = [{ passOrderId: order.id, plan: order.planCode, period: order.period, holderName: holder.name, validFrom: window.validFrom.toISOString(), validTo: window.validTo.toISOString(), amountPaise: order.amountPaise, gstPaise: order.gstPaise }];
  const made = await tx.passInvoice.create({
    data: { number: n.number, series, serial: n.serial, passOrderId: order.id, payerUserId: order.payerUserId, issuedAt, locale, taxableValuePaise: order.amountPaise, cgstPaise, sgstPaise, igstPaise: 0, totalPaise: order.totalPaise, sacCode: passSac(company), sellerJson: JSON.stringify(sellerParty), buyerJson: JSON.stringify(buyer), linesJson: JSON.stringify(lines) },
    select: { id: true, number: true },
  });
  await tx.passOrder.update({ where: { id: order.id }, data: { invoiceId: made.id } });
  return made;
}

const PAID_KEY: Record<PlanCode, TranslationKey> = { STUDENT: "passes.notifPaidStudent", TEACHER: "passes.notifPaidTeacher", EXPERT: "passes.notifPaidExpert" };

/** A notice that belongs to no school, written as the person (person-plans.ts's way); a failed notice never fails the payment. */
async function tell(userId: string, input: { titleKey: TranslationKey; titleVars?: Record<string, string | number>; url: string; meta?: Record<string, unknown> }): Promise<boolean> {
  try {
    await forUser(userId, () => notify({ userId, schoolId: null, kind: "SYSTEM", titleKey: input.titleKey, titleVars: input.titleVars, url: input.url, meta: input.meta }));
    return true;
  } catch (error) {
    console.error("[pass-orders] notice failed", error);
    return false;
  }
}

/**
 * THE ONE DOOR A CAPTURE COMES THROUGH (the checkout's confirm, the platform webhook, the devbox page): CREATED or
 * FAILED → PAID with the gateway's payment id, the ORDER entitlements and the tax invoice, in one transaction; a
 * second arrival is "already". An amount other than the order's total is refused and audited. The holder (and the
 * payer, when another) is told in the app once.
 */
export async function markPassPaid(input: { orderId: string; gatewayPaymentId: string; amountPaise: number }, now: Date = new Date()): Promise<{ outcome: PassCaptureOutcome; order: PassOrderView | null }> {
  const o = await db.passOrder.findUnique({ where: { gatewayOrderId: input.orderId }, select: ORDER_SELECT });
  if (!o) return { outcome: "unknown-order", order: null };
  if (o.status === "PAID" || o.status === "REFUNDED") return { outcome: "already", order: (await viewsOf([o]))[0]! };
  if (o.status !== "CREATED" && o.status !== "FAILED") return { outcome: "not-settleable", order: (await viewsOf([o]))[0]! };
  if (o.totalPaise !== input.amountPaise) {
    await audit({ schoolId: null, action: "pass.order.mismatch", targetType: "PassOrder", targetId: o.id, meta: { expected: o.totalPaise, got: input.amountPaise, gatewayPaymentId: input.gatewayPaymentId } });
    return { outcome: "amount-mismatch", order: (await viewsOf([o]))[0]! };
  }
  // The seller is read before the transaction: inside it every read goes through the transaction's own client.
  const company = await seller();
  const settled = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const claimed = await tx.passOrder.updateMany({ where: { id: o.id, status: { in: ["CREATED", "FAILED"] } }, data: { status: "PAID", paidAt: now, gatewayPaymentId: input.gatewayPaymentId, failedReason: null } });
    if (claimed.count === 0) return null;
    const window = await grantPassFromOrder({ id: o.id, userId: o.userId, planCode: o.planCode, period: o.period as PassPeriod }, now, tx);
    const invoice = await writePassInvoice(tx, company, o, window, now);
    return { window, invoice };
  });
  const after = await db.passOrder.findUniqueOrThrow({ where: { id: o.id }, select: ORDER_SELECT });
  if (!settled) return { outcome: "already", order: (await viewsOf([after]))[0]! };
  await audit({ schoolId: null, actorUserId: o.payerUserId, action: "pass.order.paid", targetType: "PassOrder", targetId: o.id, meta: { plan: o.planCode, period: o.period, holderUserId: o.userId, totalPaise: o.totalPaise, gatewayPaymentId: input.gatewayPaymentId, validFrom: settled.window.validFrom.toISOString(), validTo: settled.window.validTo.toISOString(), invoiceNumber: settled.invoice?.number ?? null } });
  const plan = o.planCode as PlanCode;
  const until = noticeDate(dateKeyInZone(planLastDay(settled.window.validTo), ZONE), "plain");
  await tell(o.userId, { titleKey: PAID_KEY[plan], titleVars: { date: until }, url: "/account/plan", meta: { passOrderId: o.id } });
  if (o.payerUserId !== o.userId) {
    const holder = await db.user.findUnique({ where: { id: o.userId }, select: { name: true, preferredName: true } });
    await tell(o.payerUserId, { titleKey: "passes.notifPaidForChild", titleVars: { name: holder ? nameOf(holder) : "", date: until }, url: "/account/plan", meta: { passOrderId: o.id } });
  }
  return { outcome: "settled", order: (await viewsOf([after]))[0]! };
}

/** The gateway says the attempt failed: a CREATED order is FAILED (a later signed capture on it still settles). */
export async function markPassFailed(gatewayOrderId: string, reason: string): Promise<boolean> {
  const { count } = await db.passOrder.updateMany({ where: { gatewayOrderId, status: "CREATED" }, data: { status: "FAILED", failedReason: reason.slice(0, 200) } });
  return count > 0;
}

/**
 * The checkout page's own confirmation, a fallback for a slow webhook: the payer's own order, the handler signature
 * checked under the company's key secret, then the one door.
 */
export async function confirmPassCheckout(ctx: ActiveContext, input: { orderId: string; gatewayPaymentId: string; signature: string }, now: Date = new Date()): Promise<{ outcome: PassCaptureOutcome; order: PassOrderView }> {
  const o = await db.passOrder.findFirst({ where: { id: input.orderId, payerUserId: ctx.user.id }, select: { gatewayOrderId: true, totalPaise: true } });
  if (!o) throw new AccessError("passes.noSuchOrder", "NOT_FOUND");
  if (!verifySeatCheckout(o.gatewayOrderId, input.gatewayPaymentId, input.signature)) throw new AccessError("passes.refuseBadSignature");
  const result = await markPassPaid({ orderId: o.gatewayOrderId, gatewayPaymentId: input.gatewayPaymentId, amountPaise: o.totalPaise }, now);
  return { outcome: result.outcome, order: result.order! };
}

/* -------------------------------------------------------------------------- */
/* Reads                                                                       */
/* -------------------------------------------------------------------------- */

/** The orders I paid for or hold, newest first. */
export async function myPassOrders(ctx: ActiveContext): Promise<PassOrderView[]> {
  const rows = await db.passOrder.findMany({ where: { OR: [{ payerUserId: ctx.user.id }, { userId: ctx.user.id }], NOT: { gatewayOrderId: { startsWith: "pending_" } } }, orderBy: { createdAt: "desc" }, take: 50, select: ORDER_SELECT });
  return viewsOf(rows);
}

/** One of my orders (as payer or holder), with its checkout while it waits and I am the payer; anybody else's is not found. */
export async function passOrderStatus(ctx: ActiveContext, id: string): Promise<{ order: PassOrderView; status: PassOrderStatus; reason: string | null; checkout: PassCheckout | null }> {
  const r = await db.passOrder.findFirst({ where: { id, OR: [{ payerUserId: ctx.user.id }, { userId: ctx.user.id }] }, select: ORDER_SELECT });
  if (!r) throw new AccessError("passes.noSuchOrder", "NOT_FOUND");
  const [view] = await viewsOf([r]);
  let checkout: PassCheckout | null = null;
  if (r.status === "CREATED" && r.payerUserId === ctx.user.id && !r.gatewayOrderId.startsWith("pending_")) {
    const payer = await db.user.findUniqueOrThrow({ where: { id: ctx.user.id }, select: { name: true, email: true } });
    checkout = await checkoutOf(r, payer, view!.holderName, { planName: await planTitle(r.planCode as PlanCode, r.period as PassPeriod, await localeOf(ctx.user.id)) });
  }
  return { order: view!, status: r.status as PassOrderStatus, reason: r.failedReason, checkout };
}

export type PassInvoiceView = {
  id: string;
  number: string;
  issuedAt: string;
  locale: "en" | "hi" | "mr";
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  sacCode: string;
  seller: InvoiceParty;
  buyer: InvoiceParty;
  line: { passOrderId: string; plan: PlanCode; period: PassPeriod; holderName: string; validFrom: string; validTo: string; amountPaise: number; gstPaise: number };
  refundedAt: string | null;
};

/**
 * One pass's tax invoice: the payer reads their own, the operator any; anybody else's is not found. A PAID order
 * whose invoice could not be issued at capture (the company's details were blank then) is issued now, once they are
 * complete — the same series, the same lock.
 */
export async function passInvoiceView(ctx: ActiveContext, orderId: string, now: Date = new Date()): Promise<PassInvoiceView> {
  const o = await db.passOrder.findFirst({ where: { id: orderId, ...(ctx.user.isSuperuser ? {} : { payerUserId: ctx.user.id }) }, select: ORDER_SELECT });
  if (!o || (o.status !== "PAID" && o.status !== "REFUNDED")) throw new AccessError("passes.noSuchInvoice", "NOT_FOUND");
  if (!o.invoiceId) {
    const window = (await passWindows([o.id])).get(o.id) ?? { validFrom: o.paidAt ?? now, validTo: o.paidAt ?? now };
    const company = await seller();
    await db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      // The order's row first (QA-36): reads arriving together wait here, and each then sees what the first wrote,
      // rather than all checking invoiceId before the series lock and the losers failing on passOrderId's unique key.
      // A late invoice carries the date it is issued (issuedAt = this read), as a tax invoice must; never backdated.
      await tx.$queryRaw`SELECT "id" FROM "PassOrder" WHERE "id" = ${o.id} FOR UPDATE`;
      const fresh = await tx.passOrder.findUniqueOrThrow({ where: { id: o.id }, select: { invoiceId: true } });
      if (!fresh.invoiceId) await writePassInvoice(tx, company, o, window, now);
    });
  }
  const inv = await db.passInvoice.findUnique({ where: { passOrderId: o.id } });
  if (!inv) throw new AccessError("passes.noSuchInvoice", "NOT_FOUND");
  const party = (raw: string): InvoiceParty => {
    const j = readJson<Partial<InvoiceParty>>(raw, {});
    return { name: j.name ?? "", gstin: j.gstin ?? null, address: j.address ?? null, stateCode: j.stateCode ?? null };
  };
  const line = readJson<PassInvoiceView["line"][]>(inv.linesJson, [])[0]!;
  return {
    id: inv.id,
    number: inv.number,
    issuedAt: inv.issuedAt.toISOString(),
    locale: inv.locale === "hi" || inv.locale === "mr" ? inv.locale : "en",
    taxableValuePaise: inv.taxableValuePaise,
    cgstPaise: inv.cgstPaise,
    sgstPaise: inv.sgstPaise,
    igstPaise: inv.igstPaise,
    totalPaise: inv.totalPaise,
    sacCode: inv.sacCode,
    seller: party(inv.sellerJson),
    buyer: party(inv.buyerJson),
    line,
    refundedAt: o.refundedAt?.toISOString() ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/* The operator                                                                */
/* -------------------------------------------------------------------------- */

function assertOperator(ctx: ActiveContext): void {
  if (!ctx.user.isSuperuser) throw new AccessError("access.thisAreaBelongsToWhoeverRunsThe", "NOT_FOUND");
}

/** The first instant of this calendar month in India. */
function monthStartIndia(now: Date): Date {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - 330 * 60_000);
}

const refundableAt = (r: { status: string; paidAt: Date | null }, now: Date) => r.status === "PAID" && r.paidAt !== null && now.getTime() - r.paidAt.getTime() <= PASS_REFUND_DAYS * DAY_MS;

async function operatorViews(rows: OrderRow[], now: Date): Promise<OperatorPassOrder[]> {
  const views = await viewsOf(rows);
  return views.map((v, i) => ({ ...v, gatewayPaymentId: rows[i]!.gatewayPaymentId, refundable: refundableAt(rows[i]!, now) }));
}

/** /root/features and GET /api/v1/operator/pass-orders: this month's pass revenue by plan (refunded passes out), and the last twenty orders. */
export async function operatorPassOrders(ctx: ActiveContext, now: Date = new Date()): Promise<OperatorPassOrders> {
  assertOperator(ctx);
  const monthStart = monthStartIndia(now);
  const grouped = await db.passOrder.groupBy({ by: ["planCode"], where: { status: "PAID", paidAt: { gte: monthStart } }, _count: { _all: true }, _sum: { amountPaise: true, gstPaise: true, totalPaise: true } });
  const revenue = (["STUDENT", "TEACHER", "EXPERT"] as const).map((plan) => {
    const g = grouped.find((x) => x.planCode === plan);
    return { plan, count: g?._count._all ?? 0, amountPaise: g?._sum.amountPaise ?? 0, gstPaise: g?._sum.gstPaise ?? 0, totalPaise: g?._sum.totalPaise ?? 0 };
  });
  const rows = await db.passOrder.findMany({ where: { NOT: { gatewayOrderId: { startsWith: "pending_" } } }, orderBy: { createdAt: "desc" }, take: 20, select: ORDER_SELECT });
  return { monthStart: monthStart.toISOString(), revenue, orders: await operatorViews(rows, now) };
}

/** One person's passes, as holder or payer, for the operator's entitlement lookup (with each invoice to download). */
export async function operatorPassOrdersOf(ctx: ActiveContext, userId: string, now: Date = new Date()): Promise<OperatorPassOrder[]> {
  assertOperator(ctx);
  const rows = await db.passOrder.findMany({ where: { OR: [{ userId }, { payerUserId: userId }], NOT: { gatewayOrderId: { startsWith: "pending_" } } }, orderBy: { createdAt: "desc" }, take: 50, select: ORDER_SELECT });
  return operatorViews(rows, now);
}

/**
 * THE OPERATOR'S REFUND: the whole total back to the payer's instrument, within PASS_REFUND_DAYS of payment, the
 * entitlements the pass opened revoked and a Student or Teacher plan waiting behind it moved up. Claimed first (PAID →
 * REFUNDED with the move and the revocation, in one transaction under the holder's lock, so a second click refunds
 * nothing), then the gateway asked; a gateway that refuses puts the order back to PAID and, where that statement put
 * it back, the pass too, a Student or Teacher pass after the holder's latest plan of its kind and an Expert pass as it
 * was (putBackPassEntitlements), and says so. Audited "operator.pass.refund", with how many waiting plans moved up;
 * the payer and the holder are told.
 */
export async function refundPassOrder(ctx: ActiveContext, id: string, now: Date = new Date()): Promise<PassResult<{ order: OperatorPassOrder; revoked: number; already?: boolean }>> {
  assertOperator(ctx);
  const o = await db.passOrder.findUnique({ where: { id }, select: ORDER_SELECT });
  if (!o) throw new AccessError("passes.noSuchOrder", "NOT_FOUND");
  // A pass already refunded (the other half of a double press, or a press on a stale list) is answered as it stands,
  // `already`, rather than "only a paid pass can be refunded" (QA-37).
  const asRefunded = async () => {
    const after = await db.passOrder.findUniqueOrThrow({ where: { id }, select: ORDER_SELECT });
    if (after.status !== "REFUNDED") return null;
    return { ok: true as const, order: (await operatorViews([after], now))[0]!, revoked: 0, already: true };
  };
  if (o.status === "REFUNDED") return (await asRefunded()) ?? { ok: false, errorKey: "passes.refuseNotRefundable" };
  if (o.status !== "PAID" || !o.gatewayPaymentId) return { ok: false, errorKey: "passes.refuseNotRefundable" };
  if (!refundableAt(o, now)) return { ok: false, errorKey: "passes.refuseRefundLate", vars: { days: PASS_REFUND_DAYS } };
  const claimed = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // The claim moves the holder's later windows up, so it takes the holder's lock first, as the grant and a pass's
    // settling do before they place a window (TA-415).
    await lockHolderPlan(tx, o.userId, o.planCode);
    const { count } = await tx.passOrder.updateMany({ where: { id, status: "PAID" }, data: { status: "REFUNDED", refundedAt: now, refundedByUserId: ctx.user.id } });
    if (count === 0) return null;
    // The move comes before the revoke: it reckons from the purchase's unrevoked rows, which the revoke then ends.
    const { plans } = await moveUpAfterRefund({ id, userId: o.userId, planCode: o.planCode }, now, tx);
    return { revoked: await revokePassEntitlements(id, ctx.user.id, now, tx), movedUp: plans };
  });
  if (!claimed) return (await asRefunded()) ?? { ok: false, errorKey: "passes.refuseNotRefundable" };
  let refundId: string | null = null;
  let refused: unknown = null;
  try {
    refundId = (await refundSeat(o.gatewayPaymentId, o.totalPaise, { shalaghar_pass_order: o.id }, false)).refundId;
  } catch (error) {
    refused = error;
  }
  // TA-258: a refused call may be a refund the gateway made whose answer was lost; the payment says which. Only a
  // refund the gateway did not make puts the pass back, and the refund's id is written apart from that undo.
  if (refused !== null && !(await paymentRefundedAtGateway(o.gatewayPaymentId, o.totalPaise))) {
    const error = refused;
    await db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      await lockHolderPlan(tx, o.userId, o.planCode);
      // The pass is put back only where this statement put the order back: an order no longer REFUNDED stays as it is.
      const { count } = await tx.passOrder.updateMany({ where: { id, status: "REFUNDED" }, data: { status: "PAID", refundedAt: null, refundedByUserId: null } });
      if (count === 1) await putBackPassEntitlements({ id, userId: o.userId, planCode: o.planCode }, now, now, tx);
    });
    console.error("[pass-orders] refund refused at the gateway", error instanceof Error ? error.message : error);
    return { ok: false, errorKey: "passes.refuseGatewayDown" };
  }
  if (refundId) await db.passOrder.updateMany({ where: { id, status: "REFUNDED" }, data: { gatewayRefundId: refundId } }).catch((error) => console.error("[pass-orders] refund id not written", error instanceof Error ? error.message : error));
  await audit({ schoolId: null, actorUserId: ctx.user.id, action: "operator.pass.refund", targetType: "PassOrder", targetId: id, meta: { plan: o.planCode, holderUserId: o.userId, payerUserId: o.payerUserId, totalPaise: o.totalPaise, revoked: claimed.revoked, movedUp: claimed.movedUp, ...(refused !== null ? { readBack: true } : {}) } });
  await tell(o.payerUserId, { titleKey: "passes.notifRefunded", url: "/account/plan", meta: { passOrderId: id } });
  if (o.userId !== o.payerUserId) await tell(o.userId, { titleKey: "passes.notifRefundedHolder", url: "/account/plan", meta: { passOrderId: id } });
  const after = await db.passOrder.findUniqueOrThrow({ where: { id }, select: ORDER_SELECT });
  return { ok: true, order: (await operatorViews([after], now))[0]!, revoked: claimed.revoked };
}

/**
 * The gateway says a refund failed (refund.failed on the platform webhook): the money never left, so the order is
 * PAID again and the entitlements the refund ended are open again, a Student or Teacher purchase after the holder's
 * latest plan of its kind (putBackPassEntitlements). Audited "pass.refund.failed", with how many of the holder's plans
 * of that kind the purchase was put back behind, where the put-back placed it anew.
 */
export async function markPassRefundFailed(gatewayRefundId: string, reason: string, now: Date = new Date()): Promise<boolean> {
  const o = await db.passOrder.findFirst({ where: { gatewayRefundId, status: "REFUNDED" }, select: { id: true, userId: true, planCode: true, refundedAt: true } });
  if (!o || !o.refundedAt) return false;
  const refundedAt = o.refundedAt;
  const put = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await lockHolderPlan(tx, o.userId, o.planCode);
    const { count } = await tx.passOrder.updateMany({ where: { id: o.id, status: "REFUNDED" }, data: { status: "PAID", refundedAt: null, refundedByUserId: null, gatewayRefundId: null, failedReason: `refund failed: ${reason}`.slice(0, 200) } });
    if (count === 0) return null;
    return putBackPassEntitlements(o, refundedAt, now, tx);
  });
  if (put) await audit({ schoolId: null, action: "pass.refund.failed", targetType: "PassOrder", targetId: o.id, meta: { gatewayRefundId, reason: reason.slice(0, 200), ...(put.behind === null ? {} : { behind: put.behind }) } });
  return put !== null;
}

/* -------------------------------------------------------------------------- */
/* A pupil under eighteen asks                                                 */
/* -------------------------------------------------------------------------- */

const ASK_AGAIN_MS = DAY_MS;

/**
 * "ASK YOUR PARENT": a pupil under eighteen never pays; they ask, and each active guardian is told in the app with a
 * link to buy it for them. Once a day at most per guardian: a second ask within the day tells nobody (`already`).
 * The STUDENT plan, on the pupil's own STUDENT session, alone.
 */
export async function askGuardianForPass(ctx: ActiveContext, plan: PlanCode, now: Date = new Date()): Promise<{ told: number; already: boolean }> {
  if (ctx.role !== "STUDENT" || !ctx.membershipId) throw new AccessError("access.wrongRoleForThisAction");
  if (plan !== "STUDENT") throw new AccessError("passes.refuseWrongPlan");
  // This ask goes through no buyState, so it is refused here as the checkout refuses it, in buyState's order: a plan
  // not asked for; a pupil their school's premium covers, who has nothing to ask a guardian for (decision 0010 decision
  // 12); a plan that cannot be bought there (a school not enabled for its students, a sale that is not open, no price);
  // a pupil who is eighteen or over, who buys their own; and the sale for a child under eighteen while it is shut.
  if (!(await activePlans()).has("STUDENT")) throw new AccessError("passes.refuseNotAsked");
  const school = ctx.schoolId ? await schoolForSale(ctx.schoolId) : null;
  if (school?.cover.has("STUDENT")) throw new AccessError("passes.refuseIncluded");
  const { open, company } = await saleOpen();
  if (!school?.open.students) throw new AccessError("passes.refuseNotOnSale");
  if (!open || (await pricesAt("STUDENT", school, passRate(company))).prices.length === 0) throw new AccessError("passes.refuseNotOnSale");
  if (!(await isMinorNow(ctx.user.id, now))) throw new AccessError("passes.refuseAskAdult");
  if (!(await planSaleDays()).minorSaleOpened) throw new AccessError("passes.refuseNotOnSale");
  const guardians = await db.guardianship.findMany({ where: { studentMembershipId: ctx.membershipId, status: "ACTIVE" }, select: { parentUserId: true } });
  const name = ctx.user.preferredName ?? ctx.user.name;
  let told = 0;
  let skipped = 0;
  for (const g of guardians) {
    const recent = await forUser(g.parentUserId, () =>
      db.notification.findFirst({ where: { userId: g.parentUserId, titleKey: "passes.notifAsk", createdAt: { gt: new Date(now.getTime() - ASK_AGAIN_MS) }, meta: { contains: ctx.membershipId! } }, select: { id: true } }),
    );
    if (recent) {
      skipped += 1;
      continue;
    }
    if (await tell(g.parentUserId, { titleKey: "passes.notifAsk", titleVars: { name }, url: `/account/plan?plan=STUDENT&child=${encodeURIComponent(ctx.membershipId)}`, meta: { studentMembershipId: ctx.membershipId } })) told += 1;
  }
  if (told > 0) await audit({ schoolId: ctx.schoolId, actorUserId: ctx.user.id, action: "pass.ask.guardian", targetType: "Membership", targetId: ctx.membershipId, meta: { plan, told } });
  return { told, already: told === 0 && skipped > 0 };
}

/* -------------------------------------------------------------------------- */
/* The job                                                                     */
/* -------------------------------------------------------------------------- */

/** The India day number of an instant, so "seven days before" is counted in calendar days. */
const indiaDay = (at: Date) => Math.floor((at.getTime() + 330 * 60_000) / DAY_MS);
function dayStartIndia(now: Date): Date {
  return new Date(indiaDay(now) * DAY_MS - 330 * 60_000);
}

const ENDS_WEEK_KEY: Record<PlanCode, TranslationKey> = { STUDENT: "passes.notifEndsWeekStudent", TEACHER: "passes.notifEndsWeekTeacher", EXPERT: "passes.notifEndsWeekExpert" };
const ENDS_DAY_KEY: Record<PlanCode, TranslationKey> = { STUDENT: "passes.notifEndsDayStudent", TEACHER: "passes.notifEndsDayTeacher", EXPERT: "passes.notifEndsDayExpert" };

/**
 * Whether a holder needs this plan nowhere: every school where they hold a role that needs it (PLAN_TABLE) covers it with
 * its premium now, and there is at least one (decision 0010 decision 12; the brief's rule 12). Such a holder is not told
 * their plan ends; one covered at only some of their schools still needs it at the others, and is told.
 */
async function coveredEverywhere(userId: string, plan: PlanCode): Promise<boolean> {
  const roles = Object.entries(PLAN_TABLE).filter(([, row]) => row?.plan === plan).map(([role]) => role);
  if (roles.length === 0) return false;
  const schools = await db.membership.findMany({ where: { userId, role: { in: roles }, status: "ACTIVE", leftAt: null, school: { removedAt: null } }, select: { schoolId: true }, distinct: ["schoolId"] });
  if (schools.length === 0) return false;
  for (const s of schools) if (!(await schoolCover(s.schoolId)).has(plan)) return false;
  return true;
}

/**
 * THE pass:expiring JOB (05:10 daily): each person whose plan — their latest running window of it, a pass or a grant
 * — ends seven days from today or tomorrow (India's calendar) is told in the app; there is no auto-renewal and no
 * mandate, so the notice is the only reminder. Told once a day at most per plan and notice (a second run the same day
 * finds the notice and skips it), and never a holder their school's premium covers wherever they need the plan
 * (coveredEverywhere; both counted as skipped). `scope.userIds` narrows it to a test's own people.
 */
export async function passExpiringNotices(now: Date = new Date(), scope: { userIds?: string[] } = {}): Promise<{ week: number; day: number; skipped: number }> {
  const today = indiaDay(now);
  const todayStart = dayStartIndia(now);
  const windows = await windowsEndingBetween(now, new Date(todayStart.getTime() + 8 * DAY_MS), scope);
  let week = 0;
  let day = 0;
  let skipped = 0;
  for (const w of windows) {
    // The window ends at an instant; the person's last day with the plan is the India day before that instant when it ends at midnight.
    const lastDay = indiaDay(new Date(w.validTo.getTime() - 1));
    const left = lastDay - today;
    const titleKey = left === 7 ? ENDS_WEEK_KEY[w.plan] : left === 1 ? ENDS_DAY_KEY[w.plan] : null;
    if (!titleKey) continue;
    if (await coveredEverywhere(w.userId, w.plan)) {
      skipped += 1;
      continue;
    }
    const seen = await forUser(w.userId, () => db.notification.findFirst({ where: { userId: w.userId, titleKey, createdAt: { gte: todayStart } }, select: { id: true } }));
    if (seen) {
      skipped += 1;
      continue;
    }
    const date = noticeDate(dateKeyInZone(new Date(w.validTo.getTime() - 1), ZONE), "plain");
    if (await tell(w.userId, { titleKey, titleVars: { date }, url: "/account/plan" })) {
      if (left === 7) week += 1;
      else day += 1;
    }
  }
  return { week, day, skipped };
}

/** The months a period buys, for the pages. */
export const passMonths = (period: PassPeriod): number => MONTHS_OF[period];
