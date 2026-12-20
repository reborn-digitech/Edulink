import "server-only";
import type { Prisma } from "@prisma/client";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import {
  OFFER_START,
  OUR_PLAN_PRICE,
  SUBSCRIPTION_STATUSES,
  adminDutiesHeld,
  billFor,
  liveCover,
  isCollegeKind,
  offerChangeEntrySchema,
  planPriceProblem,
  plansOpenShown,
  premiumBilling,
  premiumTerms,
  renewalReached,
  schoolPlanPrices,
  subscriptionTerms,
  termsState,
  type BulkAnswer,
  type OfficeSubscription,
  type BulkBody,
  type PlansOpenBulkBody,
  type OfferBody,
  type OfferChange,
  type OurPlanPrices,
  type PartTerms,
  type PartTermsBody,
  type PlanPrice,
  type PlanPriceRefusal,
  type PremiumPlan,
  type SchoolPlansOpen,
  type SchoolPlansOpenBody,
  type SchoolOfferAnswer,
  type SchoolTerms,
  type SubscriptionStatus,
  type SubscriptionsAnswer,
  type SubscriptionsQuery,
  type TermsBody,
  type TermsChange,
} from "@edulink/contracts";
import { db } from "./db";
import { planSaleDays } from "./plan-sale-days";
import { lockPlanPrices } from "./plan-price-lock";
import { audit, type AuditTx } from "./audit";
import { assertSuperuser } from "./superuser";
import { forTenant } from "./tenant-context";
import { activePlans } from "./person-plans";
import { addDaysToKey, safeTimeZone, todayKey } from "./dates";
import type { ActiveContext } from "./session";

/**
 * THE SCHOOL'S TERMS (decision 0010 parts 1 to 3; the brief of 21 November 2026, version 3). The one writer of our offer
 * (SchoolOffer), each school's premium switches, its own terms for the two parts, its note and `termsSetAt`. Two
 * separately priced things, as the owner said: the school's Shalaghar subscription and the premium add-on, each a price
 * a student a year, our figure for all schools or the school's own discount or own price. What a school pays, its
 * bill and its state are worked out on read (packages/contracts v1/school-offer.ts); nothing derived is stored.
 *
 * The operator alone writes here (assertSuperuser). Each write is one transaction, compared and set against what the
 * form read, with its audit rows inside it: the operator's log (no school) and, for a school's terms, the school's own
 * log, which its safety centre shows. The office and the head are told, best-effort, after the write: when premium goes
 * on or off or the terms are set or moved; never about a note, and never a school whose terms are not set about a
 * price. Premium is billed only while its plan is asked for (the owner's "Not billed until then", 21 November 2026; C3
 * and C3a). RECORDED, never collected (decision 0003). Nothing here opens or closes a door:
 * premium's cover on the plan lock comes with the gate (phase 4), the read-only pause with the lock (phase 12).
 */

export type Refusal = { ok: false; errorKey: TranslationKey };
const refusal = (errorKey: TranslationKey): Refusal => ({ ok: false, errorKey });

/** Our offer as it stands: the saved row, or the owner's starting values before the first save. */
export type Offer = {
  subscriptionPricePaise: number;
  subscriptionDiscountBps: number;
  premiumPricePaise: number;
  premiumDiscountBps: number;
  freeMonths: number;
  studentsByDefault: boolean;
  teachersByDefault: boolean;
  updatedAt: Date | null;
  updatedByUserId: string | null;
  starting: boolean;
};

export async function readOffer(): Promise<Offer> {
  const row = await db.schoolOffer.findUnique({ where: { id: "offer" } });
  if (row) return { ...row, starting: false };
  return { ...OFFER_START, updatedAt: null, updatedByUserId: null, starting: true };
}

function offerView(offer: Offer): OfferChange["offer"] {
  return {
    subscription: { pricePaise: offer.subscriptionPricePaise, discountBps: offer.subscriptionDiscountBps },
    premium: { pricePaise: offer.premiumPricePaise, discountBps: offer.premiumDiscountBps },
    freeMonths: offer.freeMonths,
    studentsByDefault: offer.studentsByDefault,
    teachersByDefault: offer.teachersByDefault,
    updatedAt: offer.updatedAt?.toISOString() ?? null,
    starting: offer.starting,
  };
}

const TERMS_SELECT = {
  id: true,
  name: true,
  kind: true,
  timezone: true,
  removedAt: true,
  isTestFixture: true,
  subscriptionStatus: true,
  subscriptionStartsAt: true,
  subscriptionDueAt: true,
  subscriptionPaidAt: true,
  subscriptionPricePaise: true,
  subscriptionDiscountBps: true,
  premiumStudents: true,
  premiumTeachers: true,
  premiumPricePaise: true,
  premiumDiscountBps: true,
  termsNote: true,
  termsSetAt: true,
  recordingClosedAt: true,
  plan: { select: { code: true } },
} satisfies Prisma.SchoolSelect;
type TermsRow = Prisma.SchoolGetPayload<{ select: typeof TERMS_SELECT }>;

const dayOf = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);
const statusOf = (value: string | null): SubscriptionStatus | null => ((SUBSCRIPTION_STATUSES as readonly string[]).includes(value ?? "") ? (value as SubscriptionStatus) : null);

/** A part's own terms as the chip the forms show. */
export function chipOf(pricePaise: number | null, discountBps: number | null): PartTermsBody {
  if (pricePaise !== null) return { mode: "OWN_PRICE", pricePaise };
  if (discountBps !== null) return { mode: "OWN_DISCOUNT", discountBps };
  return { mode: "OURS" };
}
/** A chip as the two columns of its part: an own price, an own discount, or neither (ours). */
export function columnsOf(chip: PartTermsBody): { price: number | null; discount: number | null } {
  if (chip.mode === "OWN_PRICE") return { price: chip.pricePaise, discount: null };
  if (chip.mode === "OWN_DISCOUNT") return { price: null, discount: chip.discountBps };
  return { price: null, discount: null };
}
function sameChip(a: PartTermsBody, b: PartTermsBody): boolean {
  const x = columnsOf(a);
  const y = columnsOf(b);
  return x.price === y.price && x.discount === y.discount;
}

type Figures = { subscription: PartTerms | null; premium: PartTerms };
function figuresOf(row: Pick<TermsRow, "kind" | "plan" | "subscriptionPricePaise" | "subscriptionDiscountBps" | "premiumPricePaise" | "premiumDiscountBps">, offer: Offer): Figures {
  return {
    subscription: subscriptionTerms(
      { kind: row.kind, planCode: row.plan?.code ?? null, own: { pricePaise: row.subscriptionPricePaise, discountBps: row.subscriptionDiscountBps } },
      { pricePaise: offer.subscriptionPricePaise, discountBps: offer.subscriptionDiscountBps },
    ),
    premium: premiumTerms({ pricePaise: row.premiumPricePaise, discountBps: row.premiumDiscountBps }, { pricePaise: offer.premiumPricePaise, discountBps: offer.premiumDiscountBps }),
  };
}

/** The newest count of pupils for each school (UsageSample, never members: a look inside writes no member). */
export async function newestPupils(schoolIds: string[]): Promise<Map<string, number>> {
  if (schoolIds.length === 0) return new Map();
  const rows = await db.usageSample.findMany({
    where: { schoolId: { in: schoolIds } },
    orderBy: [{ schoolId: "asc" }, { month: "desc" }, { computedAt: "desc" }],
    distinct: ["schoolId"],
    select: { schoolId: true, pupils: true },
  });
  return new Map(rows.map((r) => [r.schoolId, r.pupils]));
}

/**
 * A school's terms on read. `asked` is the plans the operator has made active (activePlans): premium is billed only while
 * its plan is asked for (the owner's "Not billed until then", C3), and with premium on and not billed the view says why,
 * its terms not set first, then the plan (C3a).
 */
function viewOf(row: TermsRow, offer: Offer, pupils: number | null, now: Date, asked: ReadonlySet<string>): SchoolTerms {
  const { subscription, premium } = figuresOf(row, offer);
  const zone = safeTimeZone(row.timezone);
  const status = statusOf(row.subscriptionStatus);
  const renewsOn = dayOf(row.subscriptionDueAt);
  const termsSet = row.termsSetAt !== null;
  const premiumBill = premiumBilling({ termsSet, students: row.premiumStudents, teachers: row.premiumTeachers }, asked);
  const state = termsState({
    status,
    dueDay: renewsOn,
    todayDay: todayKey(zone, now),
    termsSet,
    recordingClosedDay: row.recordingClosedAt ? todayKey(zone, row.recordingClosedAt) : null,
    kind: row.kind,
    planCode: row.plan?.code ?? null,
  });
  return {
    schoolId: row.id,
    name: row.name,
    kind: row.kind ?? null,
    planCode: row.plan?.code ?? null,
    termsSet,
    termsSetAt: row.termsSetAt?.toISOString() ?? null,
    subscription: chipOf(row.subscriptionPricePaise, row.subscriptionDiscountBps),
    subscriptionFigure: subscription,
    premiumStudents: row.premiumStudents,
    premiumTeachers: row.premiumTeachers,
    premium: chipOf(row.premiumPricePaise, row.premiumDiscountBps),
    premiumFigure: premium,
    premiumBilled: premiumBill.billed,
    premiumNotBilled: premiumBill.notBilled,
    premiumWaitsFor: premiumBill.waitsFor,
    note: row.termsNote ?? null,
    status,
    startsOn: dayOf(row.subscriptionStartsAt),
    renewsOn,
    paidOn: dayOf(row.subscriptionPaidAt),
    state: state.state,
    stateDay: state.day,
    noTierChosen: state.noTierChosen,
    pupils,
    bill: billFor({ pupils, termsSet, renewalDay: renewsOn, subscription, premium, premiumOn: premiumBill.billed }),
  };
}

/** A school's terms and standing, for the operator. */
export async function readSchoolTerms(session: ActiveContext, schoolId: string, now: Date = new Date()): Promise<SchoolTerms | Refusal> {
  assertSuperuser(session);
  const row = await db.school.findUnique({ where: { id: schoolId }, select: TERMS_SELECT });
  if (!row) return refusal("root.noSuchSchool");
  const [offer, pupils, asked] = await Promise.all([readOffer(), newestPupils([schoolId]), activePlans()]);
  return viewOf(row, offer, pupils.get(schoolId) ?? null, now, asked);
}

/** Thrown inside a write's transaction when the row moved since it was read; answered as the matching refusal. */
class ChangedMeanwhile extends Error {
  constructor(readonly errorKey: TranslationKey) {
    super(errorKey);
  }
}

/** The office and the head of each school, told in the app; best-effort, so a notice that fails never undoes the write. */
export async function tellOffices(session: ActiveContext, schools: { id: string; name: string }[]): Promise<number> {
  let told = 0;
  try {
    const { notify } = await import("./notify");
    for (const school of schools) {
      await forTenant({ schoolIds: [school.id], userId: session.user.id, joinCode: null, isSuperuser: true }, async () => {
        const office = await db.membership.findMany({
          where: { schoolId: school.id, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null },
          select: { userId: true, role: true, dutiesJson: true },
        });
        const head = office.some((m) => m.role === "PRINCIPAL");
        const reads = new Set(office.filter((m) => m.role === "PRINCIPAL" || adminDutiesHeld(m.dutiesJson, head).includes("HEAD_PAGES")).map((m) => m.userId));
        for (const member of [...new Map(office.map((m) => [m.userId, m])).values()]) {
          await notify({
            userId: member.userId,
            schoolId: school.id,
            kind: "SYSTEM",
            titleKey: "notifTitle.schoolTermsChanged",
            titleVars: { school: school.name },
            bodyKey: "notifBody.schoolTermsChanged",
            bodyVars: { school: school.name },
            // At the school's card (#subscription): in the safety centre for the head, who cannot open settings, and in
            // settings for the office (C4a point 1).
            url: reads.has(member.userId) ? "/admin/safety#subscription" : "/admin/settings#subscription",
            meta: { event: "school.terms" },
          });
          told += 1;
        }
      });
    }
  } catch (error) {
    console.error("[school-terms] notice failed", error instanceof Error ? error.message : error);
  }
  return told;
}

/**
 * How many of the schools' office and head a notice would reach (a preview's count). Read with those schools bound, as
 * tellOffices reads them: Membership has no policy for the operator, so the app role would count none unbound.
 */
export async function officeCount(session: ActiveContext, schoolIds: string[]): Promise<number> {
  if (schoolIds.length === 0) return 0;
  const rows = await forTenant({ schoolIds, userId: session.user.id, joinCode: null, isSuperuser: true }, () =>
    db.membership.findMany({ where: { schoolId: { in: schoolIds }, role: { in: ["ADMIN", "PRINCIPAL"] }, status: "ACTIVE", leftAt: null }, select: { schoolId: true, userId: true } }),
  );
  return new Set(rows.map((r) => `${r.schoolId}:${r.userId}`)).size;
}

/**
 * What asking for a premium plan, or ceasing to, does through premium (decision 0010 decisions 10 and 11; the coordinating
 * session's C2, C3's fourth point, C3a, C4 points 3 and 4, C4a points 3 and 4), worked out on read before the switch moves,
 * for the confirmation the server words (rule 12) and for the notices after it. Counts are of live schools, test fixtures
 * included, since the lock, the cover and the notice reach them alike. `covered`: live cover for the plan's role now
 * (liveCover: the switch on, the status not SUSPENDED or ENDED, not removed; never a college's teachers). `others`: live
 * schools without it where the plan can lock someone (every kind for the Student plan; for the Teacher plan never a college,
 * whose staff no plan locks), a SUSPENDED or ENDED school with its switch on among them. `billed`: schools where premium
 * starts (asking) or stops (ceasing) being billed, premiumBilled changing, with a premium price above ₹0, the status not
 * read (C3a), each with whether it has no bill yet (no count, no renewal, or a college with no tier: it is told all the
 * same, its card's premium line changing) and whether it has ended (not told, as updateOffer tells). `scope` is for the
 * suites, which never move the Student or Teacher switch itself (C4c point 1); the door and the page never pass one.
 */
export async function premiumAskEffect(
  plan: PremiumPlan,
  active: boolean,
  scope?: { schoolIds: string[] },
): Promise<{ covered: number; others: number; billed: { id: string; name: string; ended: boolean; noBill: boolean }[] }> {
  const [schools, offer, asked] = await Promise.all([
    db.school.findMany({ where: { removedAt: null, ...(scope ? { id: { in: scope.schoolIds } } : {}) }, select: TERMS_SELECT }),
    readOffer(),
    activePlans(),
  ]);
  const pupils = await newestPupils(schools.map((s) => s.id));
  const after = new Set<string>(asked);
  if (active) after.add(plan);
  else after.delete(plan);
  let covered = 0;
  let others = 0;
  const billed: { id: string; name: string; ended: boolean; noBill: boolean }[] = [];
  for (const s of schools) {
    const status = statusOf(s.subscriptionStatus);
    if (liveCover({ kind: s.kind, premiumStudents: s.premiumStudents, premiumTeachers: s.premiumTeachers, status, removed: false }).includes(plan)) covered += 1;
    else if (plan === "STUDENT" || !isCollegeKind(s.kind)) others += 1;
    const switches = { termsSet: s.termsSetAt !== null, students: s.premiumStudents, teachers: s.premiumTeachers };
    if (premiumBilling(switches, asked).billed === premiumBilling(switches, after).billed) continue;
    const figures = figuresOf(s, offer);
    if (figures.premium.paysPaise <= 0) continue;
    const bill = billFor({ pupils: pupils.get(s.id) ?? null, termsSet: switches.termsSet, renewalDay: dayOf(s.subscriptionDueAt), subscription: figures.subscription, premium: figures.premium, premiumOn: true });
    billed.push({ id: s.id, name: s.name, ended: status === "ENDED", noBill: bill === null });
  }
  return { covered, others, billed };
}

/**
 * Change a school's terms: either part's own terms (any save of a part's terms sets the school's terms, even one that
 * keeps the chip it had), premium's switches, the note. Compared and set against the terms as read. A college has no
 * own subscription price and no teachers' premium (college teachers hold no plan). A preview writes nothing.
 */
export async function setSchoolTerms(session: ActiveContext, schoolId: string, body: TermsBody, now: Date = new Date()): Promise<TermsChange | Refusal> {
  assertSuperuser(session);
  const row = await db.school.findUnique({ where: { id: schoolId }, select: TERMS_SELECT });
  if (!row) return refusal("root.noSuchSchool");
  if (row.removedAt) return refusal("root.schoolWasRemoved");
  const asRead = {
    termsSetAt: row.termsSetAt?.toISOString() ?? null,
    premiumStudents: row.premiumStudents,
    premiumTeachers: row.premiumTeachers,
    subscription: chipOf(row.subscriptionPricePaise, row.subscriptionDiscountBps),
    premium: chipOf(row.premiumPricePaise, row.premiumDiscountBps),
  };
  const expect = body.expect;
  if (expect.termsSetAt !== asRead.termsSetAt || expect.premiumStudents !== asRead.premiumStudents || expect.premiumTeachers !== asRead.premiumTeachers || !sameChip(expect.subscription, asRead.subscription) || !sameChip(expect.premium, asRead.premium) || expect.note !== (row.termsNote ?? null)) {
    return refusal("root.termsChangedMeanwhile");
  }
  const college = isCollegeKind(row.kind);
  if (college && body.subscription?.mode === "OWN_PRICE") return refusal("root.termsOwnPriceAtCollege");
  if (college && body.premium?.teachers === true) return refusal("root.termsTeachersAtCollege");

  const data: Prisma.SchoolUncheckedUpdateManyInput = {};
  const changes: Record<string, unknown> = {};
  const termsSaved = body.subscription !== undefined || body.premium?.terms !== undefined;
  if (body.subscription) {
    const c = columnsOf(body.subscription);
    if (!sameChip(body.subscription, asRead.subscription)) changes.subscription = { before: asRead.subscription, after: body.subscription };
    data.subscriptionPricePaise = c.price;
    data.subscriptionDiscountBps = c.discount;
  }
  if (body.premium?.terms) {
    const c = columnsOf(body.premium.terms);
    if (!sameChip(body.premium.terms, asRead.premium)) changes.premium = { before: asRead.premium, after: body.premium.terms };
    data.premiumPricePaise = c.price;
    data.premiumDiscountBps = c.discount;
  }
  const switched: Record<string, boolean> = {};
  if (body.premium?.students !== undefined && body.premium.students !== row.premiumStudents) switched.premiumStudents = data.premiumStudents = body.premium.students;
  if (body.premium?.teachers !== undefined && body.premium.teachers !== row.premiumTeachers) switched.premiumTeachers = data.premiumTeachers = body.premium.teachers;
  const note = body.note === undefined ? undefined : body.note?.trim() || null;
  const noteChanged = note !== undefined && note !== (row.termsNote ?? null);
  if (noteChanged) data.termsNote = note;
  // A terms save changes something when it sets the school's terms for the first time (even keeping the chip it had) or
  // moves a part; one that keeps what was there writes nothing, records nothing in the school's log and tells nobody.
  const firstSet = termsSaved && row.termsSetAt === null;
  const termsMoved = Object.keys(changes).length > 0;
  const schoolSees = firstSet || termsMoved;
  if (schoolSees) data.termsSetAt = now;

  const after: TermsRow = { ...row, ...(data as Partial<TermsRow>) };
  const [offer, pupils, asked] = await Promise.all([readOffer(), newestPupils([schoolId]), activePlans()]);
  const changed = schoolSees || Object.keys(switched).length > 0 || noteChanged;
  const tells = schoolSees || Object.keys(switched).length > 0;
  if (!changed) return { preview: Boolean(body.preview), terms: viewOf(row, offer, pupils.get(schoolId) ?? null, now, asked), changed: false, told: 0 };
  if (body.preview) return { preview: true, terms: viewOf(after, offer, pupils.get(schoolId) ?? null, now, asked), changed: true, told: tells ? await officeCount(session, [schoolId]) : 0 };

  try {
    await db.$tenantTransaction(async (tx: unknown) => {
      const t = tx as typeof db;
      const moved = await t.school.updateMany({
        where: {
          id: schoolId,
          removedAt: null,
          termsSetAt: row.termsSetAt,
          premiumStudents: row.premiumStudents,
          premiumTeachers: row.premiumTeachers,
          subscriptionPricePaise: row.subscriptionPricePaise,
          subscriptionDiscountBps: row.subscriptionDiscountBps,
          premiumPricePaise: row.premiumPricePaise,
          premiumDiscountBps: row.premiumDiscountBps,
          // The note too (the review's B-3): its text is in no log, so a stale form must not write over a newer one.
          termsNote: row.termsNote,
        },
        data,
      });
      if (moved.count !== 1) throw new ChangedMeanwhile("root.termsChangedMeanwhile");
      const reason = body.reason?.trim() || null;
      // The school's own log (decision 17) reads the parts that moved, that its terms were set, and the reason when one
      // was typed: never the note, which is the operator's own.
      const forSchool = reason ? { reason } : {};
      if (schoolSees || noteChanged) {
        await audit({ schoolId: null, actorUserId: session.user.id, action: "superuser.school.terms", targetType: "School", targetId: schoolId, meta: { schoolId, name: row.name, ...changes, termsSet: firstSet, noteChanged, reason } }, tx as AuditTx);
        if (schoolSees) await audit({ schoolId, actorUserId: session.user.id, action: "superuser.school.terms", targetType: "School", targetId: schoolId, meta: { ...changes, ...(firstSet ? { termsSet: true } : {}), ...forSchool } }, tx as AuditTx);
      }
      if (Object.keys(switched).length > 0) {
        await audit({ schoolId: null, actorUserId: session.user.id, action: "superuser.school.premium", targetType: "School", targetId: schoolId, meta: { schoolId, name: row.name, ...switched, reason } }, tx as AuditTx);
        await audit({ schoolId, actorUserId: session.user.id, action: "superuser.school.premium", targetType: "School", targetId: schoolId, meta: { ...switched, ...forSchool } }, tx as AuditTx);
      }
    });
  } catch (error) {
    if (error instanceof ChangedMeanwhile) return refusal(error.errorKey);
    throw error;
  }
  const told = tells ? await tellOffices(session, [{ id: row.id, name: row.name }]) : 0;
  const fresh = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: TERMS_SELECT });
  return { preview: false, terms: viewOf(fresh, offer, pupils.get(schoolId) ?? null, now, asked), changed: true, told };
}

/* -------------------------------------------------------------------------- */
/* Who may enroll, and a school's price for each plan (decision 0012)          */
/* -------------------------------------------------------------------------- */

const PLANS_OPEN_SELECT = {
  id: true,
  name: true,
  kind: true,
  removedAt: true,
  studentPlanOpen: true,
  teacherPlanOpen: true,
  studentPlanDiscountBps: true,
  studentPlanMonthPaise: true,
  studentPlanYearPaise: true,
  teacherPlanDiscountBps: true,
  teacherPlanMonthPaise: true,
  teacherPlanYearPaise: true,
} satisfies Prisma.SchoolSelect;
type PlansOpenRow = Prisma.SchoolGetPayload<{ select: typeof PLANS_OPEN_SELECT }>;
type OpenPlan = "STUDENT" | "TEACHER";

const studentPriceOf = (r: PlansOpenRow): PlanPrice => ({ discountBps: r.studentPlanDiscountBps, monthPaise: r.studentPlanMonthPaise, yearPaise: r.studentPlanYearPaise });
const teacherPriceOf = (r: PlansOpenRow): PlanPrice => ({ discountBps: r.teacherPlanDiscountBps, monthPaise: r.teacherPlanMonthPaise, yearPaise: r.teacherPlanYearPaise });
const samePrice = (a: PlanPrice, b: PlanPrice): boolean => a.discountBps === b.discountBps && a.monthPaise === b.monthPaise && a.yearPaise === b.yearPaise;
const samePaid = (a: { monthPaise: number; yearPaise: number } | null, b: { monthPaise: number; yearPaise: number } | null): boolean =>
  a === null || b === null ? a === b : a.monthPaise === b.monthPaise && a.yearPaise === b.yearPaise;

/** Each price refusal's sentence, by name: the writer answers it, so the database's CHECK never does (a 500). */
export const PLAN_PRICE_REFUSAL_KEY: Record<PlanPriceRefusal, TranslationKey> = {
  discountWithOwn: "root.planPriceDiscountWithOwn",
  ownNeedsBoth: "root.planPriceOwnNeedsBoth",
  discountWholePercent: "root.planPriceDiscountWholePercent",
  ownWholeRupees: "root.planPriceOwnWholeRupees",
  oursHasNoPrice: "root.planPriceOursHasNoPrice",
  ownAboveOurs: "root.planPriceOwnAboveOurs",
  underOneRupee: "root.planPriceUnderOneRupee",
};

/**
 * Our Student and Teacher prices for the enrolment writer and its preview (PersonPlan; 0 is a period with no price).
 * While VITEST is set and a suite gave them, they come from it, never from the platform's Student and Teacher rows,
 * whose prices no suite saves (as setPassSaleForTests gives the sale's prices). Never read by a running server.
 */
const PLAN_PRICES_TEST_KEY = "__edulinkOurPlanPricesForTests";
export function setOurPlanPricesForTests(value: Record<OpenPlan, OurPlanPrices> | null): void {
  if (!process.env.VITEST) throw new Error("setOurPlanPricesForTests is for the test suites alone");
  (globalThis as Record<string, unknown>)[PLAN_PRICES_TEST_KEY] = value;
}
export async function ourPlanPrices(client: Pick<typeof db, "personPlan"> = db): Promise<Record<OpenPlan, OurPlanPrices>> {
  if (process.env.VITEST) {
    const forTests = (globalThis as Record<string, unknown>)[PLAN_PRICES_TEST_KEY] as Record<OpenPlan, OurPlanPrices> | undefined;
    if (forTests) return forTests;
  }
  const rows = await client.personPlan.findMany({ where: { code: { in: ["STUDENT", "TEACHER"] } }, select: { code: true, pricePaise: true, yearlyPricePaise: true } });
  const of = (code: OpenPlan): OurPlanPrices => {
    const r = rows.find((x) => x.code === code);
    return { monthPaise: r?.pricePaise ?? 0, yearPaise: r?.yearlyPricePaise ?? 0 };
  };
  return { STUDENT: of("STUDENT"), TEACHER: of("TEACHER") };
}

function plansOpenView(row: PlansOpenRow, ours: Record<OpenPlan, OurPlanPrices>): SchoolPlansOpen {
  const college = isCollegeKind(row.kind);
  const view = (plan: OpenPlan, setting: PlanPrice) => ({ setting, ...schoolPlanPrices(ours[plan], setting) });
  return {
    schoolId: row.id,
    name: row.name,
    college,
    students: row.studentPlanOpen,
    teachers: college ? false : row.teacherPlanOpen,
    studentPrice: view("STUDENT", studentPriceOf(row)),
    teacherPrice: college ? null : view("TEACHER", teacherPriceOf(row)),
  };
}

/** A school's enrolment as it stands, for the operator. */
export async function readSchoolPlansOpen(session: ActiveContext, schoolId: string): Promise<SchoolPlansOpen | Refusal> {
  assertSuperuser(session);
  const row = await db.school.findUnique({ where: { id: schoolId }, select: PLANS_OPEN_SELECT });
  if (!row) return refusal("root.noSuchSchool");
  if (row.removedAt) return refusal("root.schoolWasRemoved");
  return plansOpenView(row, await ourPlanPrices());
}

/** The plan switches of the schools a list shows, for the Schools tab's rows (decision 0012, decision 6); a college's Teachers switch reads off. */
export async function plansOpenForSchools(session: ActiveContext, schoolIds: string[]): Promise<Map<string, { students: boolean; teachers: boolean }>> {
  assertSuperuser(session);
  if (schoolIds.length === 0) return new Map();
  const rows = await db.school.findMany({ where: { id: { in: schoolIds } }, select: { id: true, kind: true, studentPlanOpen: true, teacherPlanOpen: true } });
  return new Map(rows.map((r) => [r.id, { students: r.studentPlanOpen, teachers: isCollegeKind(r.kind) ? false : r.teacherPlanOpen }]));
}

/**
 * WHO MAY ENROLL HERE, AND THE SCHOOL'S PRICE FOR EACH PLAN (decision 0012, decisions 2, 6 and 7 and points 13, 18 and
 * 26): this file is the one writer of School.studentPlanOpen, teacherPlanOpen and the six plan-price columns, which a
 * fence test holds (tests/plans-open-columns-fence.test.ts): this function sets them, and at a restore
 * takeOffPlanPricesAtRestore takes off a setting that no longer stands against our price. The operator's alone. Tied to nothing else (invariant 4): it reads the
 * school's kind and nothing of its status, its recording, its terms or its renewal, so a school whose terms are not
 * set, or that is Suspended or Ended, takes it as any other. A college has no Teachers switch and no Teacher price.
 * Each price refusal is named before the database's CHECK could answer. Compared and set against what the form read,
 * and, where a save sends back what its preview showed a person pays there, against that for each plan it leaves open,
 * judged under the plans' lock; a preview writes nothing. A switch is written to the operator's log with the reason
 * when one is typed, and so is a price setting; in this release nothing goes to the school's own log and nobody is
 * told.
 */
export async function setSchoolPlansOpen(session: ActiveContext, schoolId: string, body: SchoolPlansOpenBody): Promise<{ preview: boolean; changed: boolean; plansOpen: SchoolPlansOpen } | Refusal> {
  assertSuperuser(session);
  const row = await db.school.findUnique({ where: { id: schoolId }, select: PLANS_OPEN_SELECT });
  if (!row) return refusal("root.noSuchSchool");
  if (row.removedAt) return refusal("root.schoolWasRemoved");
  const college = isCollegeKind(row.kind);
  // What the form was drawn from is what the reader answers (plansOpenView). At a college the reader answers no Teachers
  // switch and no Teacher price, whatever the row's own Teacher columns hold, and a form sends our price back for it, so
  // an answer read can always be sent back.
  const read = { students: row.studentPlanOpen, teachers: college ? false : row.teacherPlanOpen, studentPrice: studentPriceOf(row), teacherPrice: college ? OUR_PLAN_PRICE : teacherPriceOf(row) };
  const expect = body.expect;
  if (expect.students !== read.students || expect.teachers !== read.teachers || !samePrice(expect.studentPrice, read.studentPrice) || !samePrice(expect.teacherPrice, read.teacherPrice)) {
    return refusal("root.plansOpenChangedMeanwhile");
  }
  if (college && body.teachers === true) return refusal("root.teacherPlanOpenAtCollege");
  if (college && body.teacherPrice && !samePrice(body.teacherPrice, OUR_PLAN_PRICE)) return refusal("root.planPriceTeacherAtCollege");
  const ours = await ourPlanPrices();
  // Only a setting that changes the row is judged, here as under the plans' lock below: a setting sent as the row
  // holds it (the card's plan prices sheet sends each plan's setting with every preview and save) is not judged again.
  for (const [plan, setting] of [["STUDENT", body.studentPrice], ["TEACHER", body.teacherPrice]] as const) {
    if (!setting || samePrice(setting, plan === "STUDENT" ? studentPriceOf(row) : teacherPriceOf(row))) continue;
    const problem = planPriceProblem(ours[plan], setting);
    if (problem) return refusal(PLAN_PRICE_REFUSAL_KEY[problem]);
  }

  const data: Prisma.SchoolUncheckedUpdateManyInput = {};
  const switched: Record<string, boolean> = {};
  if (body.students !== undefined && body.students !== row.studentPlanOpen) switched.studentPlanOpen = data.studentPlanOpen = body.students;
  if (body.teachers !== undefined && body.teachers !== row.teacherPlanOpen) switched.teacherPlanOpen = data.teacherPlanOpen = body.teachers;
  const priced: Record<string, { before: PlanPrice; after: PlanPrice }> = {};
  if (body.studentPrice && !samePrice(body.studentPrice, read.studentPrice)) {
    priced.STUDENT = { before: read.studentPrice, after: body.studentPrice };
    data.studentPlanDiscountBps = body.studentPrice.discountBps;
    data.studentPlanMonthPaise = body.studentPrice.monthPaise;
    data.studentPlanYearPaise = body.studentPrice.yearPaise;
  }
  // Against the row's own columns, so that a college's save puts back a Teacher setting it can hold none of.
  if (body.teacherPrice && !samePrice(body.teacherPrice, teacherPriceOf(row))) {
    priced.TEACHER = { before: teacherPriceOf(row), after: body.teacherPrice };
    data.teacherPlanDiscountBps = body.teacherPrice.discountBps;
    data.teacherPlanMonthPaise = body.teacherPrice.monthPaise;
    data.teacherPlanYearPaise = body.teacherPrice.yearPaise;
  }
  const changed = Object.keys(switched).length > 0 || Object.keys(priced).length > 0;
  if (!changed) return { preview: Boolean(body.preview), changed: false, plansOpen: plansOpenView(row, ours) };
  if (body.preview) return { preview: true, changed: true, plansOpen: plansOpenView({ ...row, ...(data as Partial<PlansOpenRow>) }, ours) };

  // The answer is drawn with our price as the save judged it: read again under the plans' lock, where a price is saved
  // or what a preview showed is sent back.
  let oursAsSaved = ours;
  try {
    await db.$tenantTransaction(async (tx: unknown) => {
      const t = tx as typeof db;
      // Our price is judged again under the plans' lock, read through this transaction (the test seam still first), so a
      // change of ours committed since the read above is seen, and this school's price is not left above ours
      // (lockPlanPrices); a removed school's settings are judged at its restore (takeOffPlanPricesAtRestore).
      const pricedPlans = Object.keys(priced) as OpenPlan[];
      // A save that sends back what its preview showed takes both plans' locks, STUDENT first, as a restore does.
      const locked: OpenPlan[] = body.shown ? ["STUDENT", "TEACHER"] : pricedPlans;
      if (locked.length > 0) {
        await lockPlanPrices(t, locked);
        const oursNow = await ourPlanPrices(t);
        oursAsSaved = oursNow;
        for (const plan of pricedPlans) {
          const problem = planPriceProblem(oursNow[plan], priced[plan]!.after);
          if (problem) throw new ChangedMeanwhile(PLAN_PRICE_REFUSAL_KEY[problem]);
        }
      }
      // For each plan open once saved, what a person pays there must be what its preview showed: what its sentence
      // named.
      const after = plansOpenView({ ...row, ...(data as Partial<PlansOpenRow>) }, oursAsSaved);
      const now = plansOpenShown(after);
      if (body.shown && ((after.students && !samePaid(body.shown.student, now.student)) || (after.teachers && after.teacherPrice !== null && !samePaid(body.shown.teacher, now.teacher)))) {
        throw new ChangedMeanwhile("root.plansOpenChangedMeanwhile");
      }
      const moved = await t.school.updateMany({
        where: {
          id: schoolId,
          removedAt: null,
          studentPlanOpen: row.studentPlanOpen,
          teacherPlanOpen: row.teacherPlanOpen,
          studentPlanDiscountBps: row.studentPlanDiscountBps,
          studentPlanMonthPaise: row.studentPlanMonthPaise,
          studentPlanYearPaise: row.studentPlanYearPaise,
          teacherPlanDiscountBps: row.teacherPlanDiscountBps,
          teacherPlanMonthPaise: row.teacherPlanMonthPaise,
          teacherPlanYearPaise: row.teacherPlanYearPaise,
        },
        data,
      });
      if (moved.count !== 1) throw new ChangedMeanwhile("root.plansOpenChangedMeanwhile");
      const reason = body.reason?.trim() || null;
      // The operator's log alone (point 26, invariant 8): in this release the school's own log reads nothing of it.
      if (Object.keys(switched).length > 0) await audit({ schoolId: null, actorUserId: session.user.id, action: "superuser.school.plansOpen", targetType: "School", targetId: schoolId, meta: { schoolId, name: row.name, ...switched, reason } }, tx as AuditTx);
      if (Object.keys(priced).length > 0) await audit({ schoolId: null, actorUserId: session.user.id, action: "superuser.school.planPrice", targetType: "School", targetId: schoolId, meta: { schoolId, name: row.name, ...priced, reason } }, tx as AuditTx);
    });
  } catch (error) {
    if (error instanceof ChangedMeanwhile) return refusal(error.errorKey);
    throw error;
  }
  const fresh = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: PLANS_OPEN_SELECT });
  return { preview: false, changed: true, plansOpen: plansOpenView(fresh, oursAsSaved) };
}

/** A plan whose setting a restore took off: the setting as it stood, and the refusal it met against our price. */
export type PlanPriceTakenOff = { plan: OpenPlan; before: PlanPrice; refusal: PlanPriceRefusal };

/** Thrown inside a restore's transaction where the school's removal is not the one the restore read; nothing is written. */
export class RemovalMovedOn extends Error {
  constructor() {
    super("the school's removal is not the one the restore read");
  }
}

/**
 * A SCHOOL'S PLAN PRICES AT ITS RESTORE (decision 0012, point 18 and invariant 5; the owner's ruling of 5 December 2026,
 * "Give it our price"). The writer of our price judges every school's setting against it but reads no removed school
 * (refuseBreakingSchoolPrices, person-plans.ts), so a school removed may come back with a setting that no longer stands.
 * Run inside restoreSchool's transaction, given its client and the removal's stamp the restore read: under the plans'
 * lock (lockPlanPrices, both plans), each of the school's settings, a college's Teacher columns among them, is judged
 * against our prices as read under the lock (planPriceProblem); a setting that does not stand is taken off whole, its
 * three columns set to null, so that the school has our price for that plan, whatever it meets: an own price above ours
 * in one period or both, a discount that would leave under ₹1, or any setting while a period of ours is at ₹0. A setting
 * that stands is left as it is, and so is every switch. The write is compared and set on the removal's stamp, and where
 * the row is not as the restore read it, RemovalMovedOn is thrown and the restore writes nothing. One row in the
 * operator's log for the plans taken off, in the shape setSchoolPlansOpen writes, through the transaction's client.
 * Answers every plan taken off, and the plans a restore names to the operator: at a college, the Student plan alone.
 */
export async function takeOffPlanPricesAtRestore(tx: unknown, session: ActiveContext, schoolId: string, removedAt: Date): Promise<{ takenOff: PlanPriceTakenOff[]; named: OpenPlan[] }> {
  const t = tx as typeof db;
  await lockPlanPrices(t, ["STUDENT", "TEACHER"]);
  const ours = await ourPlanPrices(t);
  const row = await t.school.findUnique({ where: { id: schoolId }, select: PLANS_OPEN_SELECT });
  if (!row || row.removedAt?.getTime() !== removedAt.getTime()) throw new RemovalMovedOn();
  const takenOff: PlanPriceTakenOff[] = [];
  const data: Prisma.SchoolUncheckedUpdateManyInput = {};
  for (const [plan, setting] of [["STUDENT", studentPriceOf(row)], ["TEACHER", teacherPriceOf(row)]] as const) {
    const refusal = planPriceProblem(ours[plan], setting);
    if (!refusal) continue;
    takenOff.push({ plan, before: setting, refusal });
    if (plan === "STUDENT") Object.assign(data, { studentPlanDiscountBps: null, studentPlanMonthPaise: null, studentPlanYearPaise: null });
    else Object.assign(data, { teacherPlanDiscountBps: null, teacherPlanMonthPaise: null, teacherPlanYearPaise: null });
  }
  const named = takenOff.map((p) => p.plan).filter((plan) => !(plan === "TEACHER" && isCollegeKind(row.kind)));
  if (takenOff.length === 0) return { takenOff, named };
  const moved = await t.school.updateMany({ where: { id: schoolId, removedAt }, data });
  if (moved.count !== 1) throw new RemovalMovedOn();
  const priced = Object.fromEntries(takenOff.map((p) => [p.plan, { before: p.before, after: OUR_PLAN_PRICE, refusal: p.refusal }]));
  // The operator's log alone (point 26, invariant 8), as a price the operator saves is logged; nobody is told.
  await audit({ schoolId: null, actorUserId: session.user.id, action: "superuser.school.planPrice", targetType: "School", targetId: schoolId, meta: { schoolId, name: row.name, ...priced, reason: null, atRestore: true } }, tx as AuditTx);
  return { takenOff, named };
}

/**
 * One enrolment switch over 1 to 100 schools (decision 0012, decision 6), its own act apart from bulkTerms, whose loop writes the
 * school's log and tells the offices. A college is skipped for Teachers, and a school not found or removed is skipped;
 * a school already as asked is left. Each school changed is compared and set on its switch as read, with one row in the
 * operator's log; nothing goes to the school's log, and nobody is told.
 */
export async function bulkPlansOpen(session: ActiveContext, body: PlansOpenBulkBody): Promise<{ preview: boolean; changed: number; skipped: { schoolId: string; name: string; reasonKey: TranslationKey }[] }> {
  assertSuperuser(session);
  const ids = [...new Set(body.schoolIds)];
  const rows = await db.school.findMany({ where: { id: { in: ids } }, select: PLANS_OPEN_SELECT });
  const teachers = body.action.startsWith("TEACHERS");
  const on = body.action.endsWith("_ON");
  const skipped: { schoolId: string; name: string; reasonKey: TranslationKey }[] = [];
  const targets: PlansOpenRow[] = [];
  for (const id of ids) {
    const row = rows.find((r) => r.id === id);
    if (!row) skipped.push({ schoolId: id, name: "", reasonKey: "root.noSuchSchool" });
    else if (row.removedAt) skipped.push({ schoolId: id, name: row.name, reasonKey: "root.schoolWasRemoved" });
    else if (teachers && isCollegeKind(row.kind)) skipped.push({ schoolId: id, name: row.name, reasonKey: "root.teacherPlanOpenAtCollege" });
    else if ((teachers ? row.teacherPlanOpen : row.studentPlanOpen) !== on) targets.push(row);
  }
  if (body.preview || targets.length === 0) return { preview: Boolean(body.preview), changed: targets.length, skipped };
  const reason = body.reason?.trim() || null;
  let changed = 0;
  await db.$tenantTransaction(async (tx: unknown) => {
    const t = tx as typeof db;
    for (const row of targets) {
      const field = teachers ? "teacherPlanOpen" : "studentPlanOpen";
      const moved = await t.school.updateMany({ where: { id: row.id, removedAt: null, [field]: !on }, data: { [field]: on } });
      if (moved.count !== 1) continue;
      changed += 1;
      await audit({ schoolId: null, actorUserId: session.user.id, action: "superuser.school.plansOpen", targetType: "School", targetId: row.id, meta: { schoolId: row.id, name: row.name, [field]: on, bulk: true, reason } }, tx as AuditTx);
    }
  });
  return { preview: false, changed, skipped };
}

/**
 * Change our offer: both parts, the free months, the onboarding ticks. Compared and set against the offer as read (no
 * row: null). Every school whose terms are set and that follows our price or has its own discount moves at once; a
 * school with its own price, and one whose terms are not set, does not. Premium moves only a school whose premium is
 * billed (only while its plan is asked for, C3 and C3a). The answer names each move, the year's difference at the newest
 * count, and how many schools are told. A preview writes nothing.
 */
export async function updateOffer(session: ActiveContext, body: OfferBody, now: Date = new Date(), scope?: { schoolIds: string[] }): Promise<OfferChange | Refusal> {
  assertSuperuser(session);
  const current = await readOffer();
  if ((current.updatedAt?.toISOString() ?? null) !== body.expect.updatedAt) return refusal("root.offerChangedMeanwhile");
  const next: Offer = {
    subscriptionPricePaise: body.subscription.pricePaise,
    subscriptionDiscountBps: body.subscription.discountBps,
    premiumPricePaise: body.premium.pricePaise,
    premiumDiscountBps: body.premium.discountBps,
    freeMonths: body.freeMonths,
    studentsByDefault: body.studentsByDefault,
    teachersByDefault: body.teachersByDefault,
    updatedAt: now,
    updatedByUserId: session.user.id,
    starting: false,
  };
  // The suites' scope keeps the moves and the notices to their own schools; the door never passes one.
  const schools = await db.school.findMany({ where: { removedAt: null, ...(scope ? { id: { in: scope.schoolIds } } : {}) }, select: TERMS_SELECT, orderBy: { name: "asc" } });
  const [pupils, asked] = await Promise.all([newestPupils(schools.map((s) => s.id)), activePlans()]);
  const moves: OfferChange["moves"] = [];
  const told = new Map<string, string>();
  let ownPrice = 0;
  let notSet = 0;
  let premiumNotBilled = 0;
  let yearDeltaPaise = 0;
  // Which of our parts this change moves: a school is held by its own price only on a part that changes (the review of phase 5, A2).
  const subscriptionChanges = current.subscriptionPricePaise !== next.subscriptionPricePaise || current.subscriptionDiscountBps !== next.subscriptionDiscountBps;
  const premiumChanges = current.premiumPricePaise !== next.premiumPricePaise || current.premiumDiscountBps !== next.premiumDiscountBps;
  for (const school of schools) {
    const before = figuresOf(school, current);
    const after = figuresOf(school, next);
    const billed = premiumBilling({ termsSet: school.termsSetAt !== null, students: school.premiumStudents, teachers: school.premiumTeachers }, asked).billed;
    // A premium price that moves with ours where premium is not billed: no move is listed, but the price is the new one (A1).
    if (!billed && before.premium.paysPaise !== after.premium.paysPaise) premiumNotBilled += 1;
    if (!school.termsSetAt) {
      notSet += 1;
      continue;
    }
    const count = pupils.get(school.id) ?? 0;
    // The year's difference counts exactly what the totals count (totalsOf, rule 8: real schools, terms set, Trial, Active or
    // Due, recording open, with a subscription figure, a count and a renewal, so with a bill), so it agrees with the year
    // billed beside it: a college with no tier is not in it, though its premium figure moves; a school that left is listed
    // but not told about a price (rule 10).
    const status = statusOf(school.subscriptionStatus);
    const counted = !school.isTestFixture && (status === "TRIAL" || status === "ACTIVE" || status === "DUE") && school.recordingClosedAt === null && after.subscription !== null && pupils.has(school.id) && school.subscriptionDueAt !== null;
    const tellable = status !== "ENDED";
    let moved = false;
    if (before.subscription && after.subscription && before.subscription.paysPaise !== after.subscription.paysPaise) {
      moves.push({ schoolId: school.id, name: school.name, part: "SUBSCRIPTION", beforePaise: before.subscription.paysPaise, afterPaise: after.subscription.paysPaise, source: after.subscription.source });
      if (counted) yearDeltaPaise += (after.subscription.paysPaise - before.subscription.paysPaise) * count;
      if (tellable) told.set(school.id, school.name);
      moved = true;
    }
    // Premium moves only where it is billed, only while its plan is asked for (C3, C3a): elsewhere its figure moves unseen,
    // nobody is told, and the school's bill gains the line, at the price then in force, once the plan is asked for.
    if (billed && before.premium.paysPaise !== after.premium.paysPaise) {
      moves.push({ schoolId: school.id, name: school.name, part: "PREMIUM", beforePaise: before.premium.paysPaise, afterPaise: after.premium.paysPaise, source: after.premium.source });
      if (counted) yearDeltaPaise += (after.premium.paysPaise - before.premium.paysPaise) * count;
      if (tellable) told.set(school.id, school.name);
      moved = true;
    }
    // Not moving, held by its own price on a part that changes, and moving on no part (A2).
    if (!moved && ((subscriptionChanges && school.subscriptionPricePaise !== null) || (premiumChanges && school.premiumPricePaise !== null))) ownPrice += 1;
  }
  const unchanged = { ownPrice, notSet };
  if (body.preview) return { preview: true, offer: offerView(next), moves, unchanged, premiumNotBilled, yearDeltaPaise, told: await officeCount(session, [...told.keys()]) };

  let saved: Offer;
  try {
    saved = await db.$tenantTransaction(async (tx: unknown) => {
      const t = tx as typeof db;
      const values = {
        subscriptionPricePaise: next.subscriptionPricePaise,
        subscriptionDiscountBps: next.subscriptionDiscountBps,
        premiumPricePaise: next.premiumPricePaise,
        premiumDiscountBps: next.premiumDiscountBps,
        freeMonths: next.freeMonths,
        studentsByDefault: next.studentsByDefault,
        teachersByDefault: next.teachersByDefault,
        updatedByUserId: session.user.id,
      };
      // Compared and set in the write itself, so two saves made against the same offer cannot both land: the second's
      // update meets the first's new updatedAt, or its create meets the first's row, and is refused by name.
      let written: Awaited<ReturnType<typeof t.schoolOffer.findUniqueOrThrow>>;
      if (body.expect.updatedAt === null) {
        try {
          written = await t.schoolOffer.create({ data: { id: "offer", ...values } });
        } catch (error) {
          if ((error as { code?: string }).code === "P2002") throw new ChangedMeanwhile("root.offerChangedMeanwhile");
          throw error;
        }
      } else {
        const moved = await t.schoolOffer.updateMany({ where: { id: "offer", updatedAt: new Date(body.expect.updatedAt) }, data: { ...values, updatedAt: new Date() } });
        if (moved.count !== 1) throw new ChangedMeanwhile("root.offerChangedMeanwhile");
        written = await t.schoolOffer.findUniqueOrThrow({ where: { id: "offer" } });
      }
      await audit(
        { schoolId: null, actorUserId: session.user.id, action: "operator.offer.update", targetType: "SchoolOffer", targetId: "offer", meta: { before: offerView(current), after: offerView({ ...next, updatedAt: written.updatedAt }), moved: told.size, yearDeltaPaise, reason: body.reason.trim() } },
        tx as AuditTx,
      );
      return { ...written, starting: false };
    });
  } catch (error) {
    if (error instanceof ChangedMeanwhile) return refusal(error.errorKey);
    throw error;
  }
  const toldPeople = await tellOffices(session, [...told].map(([id, name]) => ({ id, name })));
  return { preview: false, offer: offerView(saved), moves, unchanged, premiumNotBilled, yearDeltaPaise, told: toldPeople };
}

/** The live schools that count toward the year billed: real, terms set, running (Trial, Active, Due), recording open, with a count and a figure. Exported for its suite. */
export function totalsOf(views: { view: SchoolTerms; fixture: boolean; closed: boolean }[]): SchoolOfferAnswer["totals"] {
  const totals = { billedYearPaise: 0, countedSchools: 0, notCounted: { notSet: 0, noTier: 0, noCount: 0, notRunning: 0, noRenewal: 0, test: 0 } };
  for (const { view, fixture, closed } of views) {
    // Money leaves a test school out, and says so (C5 point 5).
    if (fixture) totals.notCounted.test += 1;
    else if (!view.termsSet) totals.notCounted.notSet += 1;
    else if (!view.status || view.status === "SUSPENDED" || view.status === "ENDED" || closed) totals.notCounted.notRunning += 1;
    else if (!view.subscriptionFigure) totals.notCounted.noTier += 1;
    else if (view.pupils === null) totals.notCounted.noCount += 1;
    // A count with no renewal on record has no bill: said as that, not as no count (the review of phase 5, A9).
    else if (!view.renewsOn) totals.notCounted.noRenewal += 1;
    else if (!view.bill) totals.notCounted.noCount += 1;
    else {
      totals.billedYearPaise += view.bill.totalPaise;
      totals.countedSchools += 1;
    }
  }
  return totals;
}

/** Our offer, how the live schools stand against it, and the year billed. */
export async function readOfferAnswer(session: ActiveContext, now: Date = new Date()): Promise<SchoolOfferAnswer> {
  assertSuperuser(session);
  const [offer, schools, asked] = await Promise.all([readOffer(), db.school.findMany({ where: { removedAt: null }, select: TERMS_SELECT }), activePlans()]);
  const pupils = await newestPupils(schools.map((s) => s.id));
  const views = schools.map((s) => ({ view: viewOf(s, offer, pupils.get(s.id) ?? null, now, asked), fixture: s.isTestFixture, closed: s.recordingClosedAt !== null }));
  return { offer: offerView(offer), groups: groupsOf(views.map((v) => v.view)), totals: totalsOf(views), recent: await recentOfferChanges() };
}

/**
 * How the live schools stand against our offer. Every count of schools counts the rows the Schools tab shows, test schools
 * included; only money leaves them out (C5 point 5). Exported for its suite.
 */
export function groupsOf(views: Pick<SchoolTerms, "premiumStudents" | "premiumTeachers" | "termsSet" | "kind" | "subscription">[]): SchoolOfferAnswer["groups"] {
  const groups = { follow: 0, ownDiscount: 0, ownPrice: 0, colleges: 0, notSet: 0, premiumOn: 0 };
  for (const view of views) {
    if (view.premiumStudents || view.premiumTeachers) groups.premiumOn += 1;
    if (!view.termsSet) groups.notSet += 1;
    else if (isCollegeKind(view.kind)) groups.colleges += 1;
    else if (view.subscription.mode === "OWN_PRICE") groups.ownPrice += 1;
    else if (view.subscription.mode === "OWN_DISCOUNT") groups.ownDiscount += 1;
    else groups.follow += 1;
  }
  return groups;
}

/** The year billed across the live schools at today's prices, last count (rule 8), as the Schools tab and our offer total it: the dashboard's tile. */
export async function billedYear(session: ActiveContext, now: Date = new Date()): Promise<SchoolOfferAnswer["totals"]> {
  assertSuperuser(session);
  const [offer, schools, asked] = await Promise.all([readOffer(), db.school.findMany({ where: { removedAt: null }, select: TERMS_SELECT }), activePlans()]);
  const pupils = await newestPupils(schools.map((s) => s.id));
  return totalsOf(schools.map((s) => ({ view: viewOf(s, offer, pupils.get(s.id) ?? null, now, asked), fixture: s.isTestFixture, closed: s.recordingClosedAt !== null })));
}

/** The last ten changes of our offer, newest first, from the operator's own log (§5): when, why, before and after. */
async function recentOfferChanges(): Promise<SchoolOfferAnswer["recent"]> {
  const rows = await db.auditLog.findMany({ where: { action: "operator.offer.update", schoolId: null }, orderBy: { createdAt: "desc" }, take: 10, select: { createdAt: true, meta: true } });
  const recent: SchoolOfferAnswer["recent"] = [];
  for (const row of rows) {
    const entry = offerChangeEntrySchema.safeParse({ ...(JSON.parse(row.meta) as Record<string, unknown>), at: row.createdAt.toISOString() });
    if (entry.success) recent.push(entry.data);
  }
  return recent;
}

/** The Schools tab: every school not removed, with its terms and state, narrowed by the filters; the totals count real schools only. */
export async function listSubscriptions(session: ActiveContext, query: SubscriptionsQuery, now: Date = new Date()): Promise<SubscriptionsAnswer> {
  assertSuperuser(session);
  const q = query.q?.trim().toLowerCase() ?? "";
  const [offer, schools, asked] = await Promise.all([readOffer(), db.school.findMany({ where: { removedAt: null }, select: TERMS_SELECT, orderBy: { name: "asc" } }), activePlans()]);
  const pupils = await newestPupils(schools.map((s) => s.id));
  const all = schools.map((s) => ({ view: viewOf(s, offer, pupils.get(s.id) ?? null, now, asked), fixture: s.isTestFixture, closed: s.recordingClosedAt !== null, zone: safeTimeZone(s.timezone) }));
  const keep = all.filter(({ view, closed, zone }) => {
    if (q && !view.name.toLowerCase().includes(q)) return false;
    const premiumOn = view.premiumStudents || view.premiumTeachers;
    if (query.premium === "on" && !premiumOn) return false;
    if (query.premium === "off" && premiumOn) return false;
    if (query.terms === "notset" && view.termsSet) return false;
    // Ours: both parts at our prices; own: either part on its own terms, as the Prices tab lists them (the review of phase 5, B6).
    const own = view.subscription.mode !== "OURS" || view.premium.mode !== "OURS";
    if (query.terms === "ours" && (!view.termsSet || own)) return false;
    if (query.terms === "own" && (!view.termsSet || !own)) return false;
    const today = todayKey(zone, now);
    if (query.renewal === "passed" && !renewalReached(view.renewsOn, today)) return false;
    // Both ends on the school's own day (C1c): not yet reached, and no later than thirty days on from it.
    if (query.renewal === "30" && (view.renewsOn === null || renewalReached(view.renewsOn, today) || view.renewsOn > addDaysToKey(today, 30))) return false;
    if (query.recording === "paused" && !closed) return false;
    if (query.recording === "open" && closed) return false;
    return true;
  });
  // A row carries no note (it is the operator's own "why") and its bill as one figure.
  const rows = keep.map(({ view }) => {
    const row: Partial<SchoolTerms> = { ...view };
    delete row.note;
    delete row.bill;
    return { ...(row as Omit<SchoolTerms, "note" | "bill">), billedYearPaise: view.bill?.totalPaise ?? null };
  });
  return { rows, totals: totalsOf(all) };
}

/**
 * One change over many schools (1 to 100): a premium switch on or off, or our prices for both parts ("Put on our
 * prices", which sets each school's terms). Never a pause. A school already so is left as it is and counted; a
 * college's teachers' premium does not apply and is left. Every school must exist and not be removed, or nothing is
 * done. One transaction, an audit pair a school changed; the changed schools' offices are told.
 */
export async function bulkTerms(session: ActiveContext, body: BulkBody, now: Date = new Date()): Promise<BulkAnswer | Refusal> {
  assertSuperuser(session);
  const ids = [...new Set(body.schoolIds)];
  const schools = await db.school.findMany({ where: { id: { in: ids } }, select: TERMS_SELECT, orderBy: { name: "asc" } });
  if (schools.length !== ids.length || schools.some((s) => s.removedAt)) return refusal("root.bulkSchoolMissing");
  // `meta` is what the school's own log reads, as setSchoolTerms writes it there (decision 17; the review's B-2): the parts
  // that moved and, only the first time, that its terms were set; `operator` adds what the platform's log reads besides.
  const plans: { school: TermsRow; data: Prisma.SchoolUncheckedUpdateManyInput; action: "superuser.school.premium" | "superuser.school.terms"; meta: Record<string, unknown>; operator?: Record<string, unknown> }[] = [];
  for (const school of schools) {
    const college = isCollegeKind(school.kind);
    switch (body.action) {
      case "STUDENTS_ON":
      case "STUDENTS_OFF": {
        const on = body.action === "STUDENTS_ON";
        if (school.premiumStudents !== on) plans.push({ school, data: { premiumStudents: on }, action: "superuser.school.premium", meta: { premiumStudents: on } });
        break;
      }
      case "TEACHERS_ON":
      case "TEACHERS_OFF": {
        const on = body.action === "TEACHERS_ON";
        if (!(college && on) && school.premiumTeachers !== on) plans.push({ school, data: { premiumTeachers: on }, action: "superuser.school.premium", meta: { premiumTeachers: on } });
        break;
      }
      case "OUR_PRICES": {
        const moved: Record<string, unknown> = {};
        const subscription = chipOf(school.subscriptionPricePaise, school.subscriptionDiscountBps);
        const premium = chipOf(school.premiumPricePaise, school.premiumDiscountBps);
        if (subscription.mode !== "OURS") moved.subscription = { before: subscription, after: { mode: "OURS" } };
        if (premium.mode !== "OURS") moved.premium = { before: premium, after: { mode: "OURS" } };
        const firstSet = school.termsSetAt === null;
        // A school already on our prices with its terms set is left as it is and counted.
        if (firstSet || Object.keys(moved).length > 0) {
          plans.push({
            school,
            data: { subscriptionPricePaise: null, subscriptionDiscountBps: null, premiumPricePaise: null, premiumDiscountBps: null, termsSetAt: now },
            action: "superuser.school.terms",
            meta: { ...moved, ...(firstSet ? { termsSet: true } : {}) },
            operator: { termsSet: firstSet },
          });
        }
        break;
      }
    }
  }
  const changed = plans.map((p) => ({ schoolId: p.school.id, name: p.school.name }));
  const unchanged = schools.length - plans.length;
  if (body.preview || plans.length === 0) return { preview: Boolean(body.preview), changed, unchanged, told: body.preview ? await officeCount(session, changed.map((c) => c.schoolId)) : 0 };
  const reason = body.reason?.trim() || null;
  try {
    await db.$tenantTransaction(async (tx: unknown) => {
      const t = tx as typeof db;
      for (const { school, data, action, meta, operator } of plans) {
        const moved = await t.school.updateMany({
          where: {
            id: school.id,
            removedAt: null,
            termsSetAt: school.termsSetAt,
            premiumStudents: school.premiumStudents,
            premiumTeachers: school.premiumTeachers,
            subscriptionPricePaise: school.subscriptionPricePaise,
            subscriptionDiscountBps: school.subscriptionDiscountBps,
            premiumPricePaise: school.premiumPricePaise,
            premiumDiscountBps: school.premiumDiscountBps,
          },
          data,
        });
        if (moved.count !== 1) throw new ChangedMeanwhile("root.termsChangedMeanwhile");
        await audit({ schoolId: null, actorUserId: session.user.id, action, targetType: "School", targetId: school.id, meta: { schoolId: school.id, name: school.name, ...meta, ...operator, bulk: body.action, reason } }, tx as AuditTx);
        await audit({ schoolId: school.id, actorUserId: session.user.id, action, targetType: "School", targetId: school.id, meta: { ...meta, ...(reason ? { reason } : {}) } }, tx as AuditTx);
      }
    });
  } catch (error) {
    if (error instanceof ChangedMeanwhile) return refusal(error.errorKey);
    throw error;
  }
  const told = await tellOffices(session, changed.map((c) => ({ id: c.schoolId, name: c.name })));
  return { preview: false, changed, unchanged, told };
}

/**
 * The school's own read-only card (GET /api/v1/office/subscription), for its office and head: both parts as they
 * stand, free until, renews on, and whether recording is paused. Terms not set: no figure (the brief's "not recorded
 * yet"). Read through the school's own row, inside its fence.
 */
export async function officeSubscription(ctx: ActiveContext, now: Date = new Date()): Promise<OfficeSubscription> {
  if (!ctx.schoolId) throw new Error("officeSubscription: no school in the session");
  const [row, offer, asked, saleDays] = await Promise.all([db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: TERMS_SELECT }), readOffer(), activePlans(), planSaleDays()]);
  const view = viewOf(row, offer, null, now, asked);
  // Who may enroll here (decision 0012, point 25): read only once the first day people could buy is on record.
  const plansOpenHere = saleDays.firstOnSale ? await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { kind: true, studentPlanOpen: true, teacherPlanOpen: true } }) : null;
  return {
    termsSet: view.termsSet,
    subscriptionFigure: view.termsSet ? view.subscriptionFigure : null,
    // Terms not set: no figure for either part, "not recorded yet" (§2.6), though premium may be on.
    // A premium price only while premium is on and billed (C2b; the review's C-1): with both switches off the card says the
    // add-on is not on, with no price; on and its plan not asked for, "No charge for it yet" (C3); terms not set, "not recorded yet".
    premium: { students: view.premiumStudents, teachers: view.premiumTeachers, figure: view.premiumBilled ? view.premiumFigure : null, billed: view.premiumBilled, notBilled: view.premiumNotBilled },
    freeUntil: view.status === "TRIAL" ? view.renewsOn : null,
    renewsOn: view.renewsOn,
    state: view.state,
    recording: { paused: row.recordingClosedAt !== null, since: row.recordingClosedAt?.toISOString() ?? null },
    plansOpen: plansOpenHere ? { students: plansOpenHere.studentPlanOpen, teachers: isCollegeKind(plansOpenHere.kind) ? null : plansOpenHere.teacherPlanOpen, minorSaleShut: saleDays.minorSaleOpened === null } : null,
  };
}

/** What the school's card names as its last change (§2.3), from the operator's own log. */
export type LastTermsChange = {
  what: "TERMS" | "NOTE" | "PREMIUM_STUDENTS_ON" | "PREMIUM_STUDENTS_OFF" | "PREMIUM_TEACHERS_ON" | "PREMIUM_TEACHERS_OFF" | "PREMIUM" | "PAYMENT" | "SUBSCRIPTION";
  at: Date;
  /** The day it was made, on the school's own clock (the review of phase 5, A5). */
  day: string;
  byUserId: string | null;
  byName: string | null;
};

/**
 * The newest of the operator's own rows about one school's terms, premium, payment or status and dates (the platform's log,
 * schoolId null, as the server log reads it), for the card's "Last change: premium on for students, by you, 21 Nov 2026".
 * None before the first.
 */
export async function lastTermsChange(session: ActiveContext, schoolId: string): Promise<LastTermsChange | null> {
  assertSuperuser(session);
  const row = await db.auditLog.findFirst({
    where: { schoolId: null, targetType: "School", targetId: schoolId, action: { in: ["superuser.school.terms", "superuser.school.premium", "superuser.school.subscription"] } },
    orderBy: { createdAt: "desc" },
    select: { action: true, createdAt: true, actorUserId: true, meta: true },
  });
  if (!row) return null;
  let meta: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.meta);
    if (parsed && typeof parsed === "object") meta = parsed as Record<string, unknown>;
  } catch {
    meta = {};
  }
  let what: LastTermsChange["what"];
  if (row.action === "superuser.school.subscription") what = meta.kind === "payment" ? "PAYMENT" : "SUBSCRIPTION";
  else if (row.action === "superuser.school.premium") {
    const students = typeof meta.premiumStudents === "boolean" ? meta.premiumStudents : null;
    const teachers = typeof meta.premiumTeachers === "boolean" ? meta.premiumTeachers : null;
    what = students !== null && teachers !== null ? "PREMIUM" : students !== null ? (students ? "PREMIUM_STUDENTS_ON" : "PREMIUM_STUDENTS_OFF") : teachers ? "PREMIUM_TEACHERS_ON" : "PREMIUM_TEACHERS_OFF";
  } else what = meta.subscription || meta.premium || meta.termsSet ? "TERMS" : "NOTE";
  const [by, school] = await Promise.all([
    row.actorUserId ? db.user.findUnique({ where: { id: row.actorUserId }, select: { name: true, preferredName: true } }) : null,
    db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } }),
  ]);
  return { what, at: row.createdAt, day: todayKey(safeTimeZone(school?.timezone), row.createdAt), byUserId: row.actorUserId, byName: by ? by.preferredName || by.name : null };
}

/** The school's own day today (C1b), for a sentence that says "today" of it (record payment's preview). */
export async function schoolDay(session: ActiveContext, schoolId: string, now: Date = new Date()): Promise<string | null> {
  assertSuperuser(session);
  const row = await db.school.findUnique({ where: { id: schoolId }, select: { timezone: true } });
  return row ? todayKey(safeTimeZone(row.timezone), now) : null;
}
