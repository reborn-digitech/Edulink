import "server-only";
import { cache } from "react";
import {
  liveCover,
  entitledFromRows,
  isCollegeKind,
  featuresOfPlanRow,
  GRANT_LIST_MAX,
  PERSON_PLANS,
  PLAN_FEATURES,
  PLATFORM_FEATURES,
  PLAN_PRICE_MAX_PAISE,
  PLAN_PRICE_PAISE,
  planPriceProblem,
  grantEmailSchema,
  type Entitlement as EntitlementView,
  type GrantPlaceState,
  type FeatureCode,
  type OperatorPersonPlan,
  type OurPlanPrices,
  type PlanCode,
  type PlanPrice,
} from "@edulink/contracts";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { db } from "./db";
import { lockPlanPrices } from "./plan-price-lock";
import { audit, type AuditTx } from "./audit";
import { notify } from "./notify";
import { AccessError } from "./access-error";
import { forSchool, forUser, isInTenantTransaction } from "./tenant-context";
import { identifierKind, normalisePhone } from "./phone";
import type { Role } from "./constants";
import type { ActiveContext } from "./session";

export { PERSON_PLANS, PLAN_FEATURES, type PlanCode };

/**
 * PLANS SOLD PER PERSON (the owner's decisions of 15–16 October 2026; docs/decisions/0006-plans-and-paid-seats.md).
 *
 * Three plans — STUDENT, TEACHER, EXPERT — each a price list row (PersonPlan) and, per person, one Entitlement row
 * per feature for a window. A person may use a feature that needs a plan while an unrevoked row covers now. This
 * file is the one writer of both tables; the question every gated surface asks stays `mayUse` in
 * platform-features.ts, which ANDs `planLockFor` below into the platform switch.
 *
 * Not the plans a SCHOOL is put on (caps and a recorded price, the `Plan` table, src/lib/plans.ts): those are the
 * school's and older. The brief named this table's home "src/lib/plans.ts"; it lives here so the two kinds of plan
 * do not share a file.
 *
 * THE TABLE — which features need a plan, by the role on the session. Everything not in it needs no plan: an
 * office's or a head's doors, a school posting a vacancy, a guardian (who reads a child's practice only while the
 * CHILD is entitled: platform-features.ts `assertChildMayUse`), the family booking a seat (sold per seat, never in
 * a plan; a seat in an EXPERT's time is booked only while the child holds the STUDENT plan, 16 Dec 2026, which
 * gig-sessions.ts asks of the child for a guardian as for the pupil), a college's staff roles, the operator and the
 * content team.
 *
 *   STUDENT  → QUESTION_BANK, ASSISTANT, COMPETITIONS, EXPERT_SESSIONS      (the STUDENT plan; an expert's sign-up
 *              since 16 Dec 2026: a seat in an expert's time, gig-sessions.ts bookSeat, and the ask for a mentor)
 *   TEACHER  → QUESTION_BANK (setting work, worksheets), QUESTION_GIG, TEACHER_SESSIONS (offering), JOB_BOARD
 *              (reading), ASSISTANT                                         (the TEACHER plan; the bank since 0008)
 *   EXPERT   → EXPERT_SESSIONS (offering)                                   (the EXPERT plan)
 *
 * A pupil without the plan still opens a set a teacher assigned once, scored (practice-once.ts, decision 0008):
 * that door is `planFree` and decides for itself; the bank, the journey and revision stay behind the card.
 *
 * AN INACTIVE PLAN ASKS NOTHING. The rows are created inactive at the decided price (₹99 a month, ₹999 a year,
 * PLAN_PRICE_PAISE, decision 0008; no price before 7 Nov 2026); while a plan is inactive its features
 * follow the platform switch alone, exactly as before this file existed, so the migration locks nobody out. The
 * operator makes a plan active at /root/features when it is to be asked for (the builder's reading of "active",
 * written in the report for the owner to confirm).
 */
export const PLAN_TABLE: Readonly<Partial<Record<Role, { plan: PlanCode; features: readonly FeatureCode[] }>>> = {
  STUDENT: { plan: "STUDENT", features: PLAN_FEATURES.STUDENT },
  TEACHER: { plan: "TEACHER", features: PLAN_FEATURES.TEACHER },
  EXPERT: { plan: "EXPERT", features: PLAN_FEATURES.EXPERT },
};

/** The plan this role must hold for this feature, or null when the feature needs none for the role (a role-less call included). */
export function planNeeded(role: Role | null | undefined, code: FeatureCode): PlanCode | null {
  if (!role) return null;
  const row = PLAN_TABLE[role];
  return row && row.features.includes(code) ? row.plan : null;
}

const isPlan = (code: string): code is PlanCode => (PERSON_PLANS as readonly string[]).includes(code);
const isFeature = (code: string): code is FeatureCode => (PLATFORM_FEATURES as readonly string[]).includes(code);

/** The words of a plan, for the card, the account page and the operator's page. */
export const PLAN_NAME_KEY: Record<PlanCode, TranslationKey> = { STUDENT: "plans.nameStudent", TEACHER: "plans.nameTeacher", EXPERT: "plans.nameExpert" };
export const PLAN_WHO_KEY: Record<PlanCode, TranslationKey> = { STUDENT: "plans.whoStudent", TEACHER: "plans.whoTeacher", EXPERT: "plans.whoExpert" };
/** What each plan includes, in one sentence under the feature list (decision 0008, 7 Nov 2026). */
export const PLAN_INCLUDES_KEY: Record<PlanCode, TranslationKey> = { STUDENT: "plans.includesStudent", TEACHER: "plans.includesTeacher", EXPERT: "plans.includesExpert" };

/* -------------------------------------------------------------------------- */
/* For the test suites                                                         */
/* -------------------------------------------------------------------------- */

/**
 * FOR THE TEST SUITES ONLY, like platform-features.ts setFeaturesForTests: the suites run against the developer's
 * own database, where the operator may have made a plan active, and a suite about practice must not start failing
 * 402 because of it. While VITEST is set and nothing was asked, NO plan is active; a suite about plans names the
 * active ones, or passes null to read the table. Never read by a running server.
 */
const TEST_KEY = "__edulinkActivePlansForTests";
export function setActivePlansForTests(active: readonly PlanCode[] | null): void {
  if (!process.env.VITEST) throw new Error("setActivePlansForTests is for the test suites alone");
  (globalThis as Record<string, unknown>)[TEST_KEY] = active ? [...active] : "table";
}
function activePlansForTests(): PlanCode[] | null {
  if (!process.env.VITEST) return null;
  const value = (globalThis as Record<string, unknown>)[TEST_KEY];
  if (value === "table") return null;
  return Array.isArray(value) ? (value as PlanCode[]) : [];
}

/* -------------------------------------------------------------------------- */
/* Reading: the plans and a person's entitlements                              */
/* -------------------------------------------------------------------------- */

type PlanRow = { id: string; code: string; pricePaise: number; yearlyPricePaise: number; features: unknown; active: boolean; updatedAt: Date; updatedByUserId: string | null };
const PLAN_SELECT = { id: true, code: true, pricePaise: true, yearlyPricePaise: true, features: true, active: true, updatedAt: true, updatedByUserId: true } as const;

/** The three plan rows, the missing ones created first (inactive, at the decided price, with the contracts' features). */
async function planRows(): Promise<PlanRow[]> {
  const found = await db.personPlan.findMany({ select: PLAN_SELECT });
  const missing = PERSON_PLANS.filter((code) => !found.some((r) => r.code === code));
  if (missing.length === 0) return found;
  await db.personPlan.createMany({ data: missing.map((code) => ({ code, features: [...PLAN_FEATURES[code]], active: false, pricePaise: PLAN_PRICE_PAISE.MONTH, yearlyPricePaise: PLAN_PRICE_PAISE.YEAR })), skipDuplicates: true });
  return db.personPlan.findMany({ select: PLAN_SELECT });
}

/** The features a plan row opens, held to the contracts' list. */
function featuresOfRow(row: Pick<PlanRow, "code" | "features">): FeatureCode[] {
  return featuresOfPlanRow(row);
}

/** The plans the operator has made active. Read once per request. */
export const activePlans = cache(async (): Promise<ReadonlySet<PlanCode>> => {
  const forTests = activePlansForTests();
  if (forTests) return new Set(forTests);
  return new Set((await planRows()).filter((r) => r.active && isPlan(r.code)).map((r) => r.code as PlanCode));
});

/** Whether a row covers this instant: unrevoked, started, not yet ended. */
export function covers(row: { validFrom: Date; validTo: Date; revokedAt: Date | null }, now: Date): boolean {
  return !row.revokedAt && row.validFrom.getTime() <= now.getTime() && now.getTime() < row.validTo.getTime();
}

/**
 * The features this person holds an entitlement for now. One indexed read, cached per request. TA-185: a person
 * holding a plan now also holds every feature the plan lists today that their window has no row for — a feature added
 * to the plan after the window was written (COMPETITIONS, QUESTION_BANK) — while a row the operator revoked in that
 * window keeps its feature shut.
 */
export const entitledFeatures = cache(async (userId: string): Promise<ReadonlySet<FeatureCode>> => {
  const now = new Date();
  const rows = await db.entitlement.findMany({
    where: { userId, validFrom: { lte: now }, validTo: { gt: now } },
    select: { feature: true, planCode: true, revokedAt: true },
  });
  // The one rule the sweeps also read (contracts entitledFromRows); the plan rows are read only for a person holding a plan.
  const holdsPlan = rows.some((r) => !r.revokedAt && r.planCode && isPlan(r.planCode));
  const plans = holdsPlan ? await planRows() : [];
  return entitledFromRows(rows, (plan) => {
    const row = plans.find((r) => r.code === plan);
    return row ? featuresOfRow(row) : PLAN_FEATURES[plan];
  });
});

/** A school's cover from its row: the one rule (contracts liveCover), for schoolCover and schoolForSale. */
function coverOfRow(s: { kind: string | null; premiumStudents: boolean; premiumTeachers: boolean; subscriptionStatus: string | null; removedAt: Date | null }): ReadonlySet<PlanCode> {
  return new Set(liveCover({ kind: s.kind, premiumStudents: s.premiumStudents, premiumTeachers: s.premiumTeachers, status: s.subscriptionStatus, removed: s.removedAt !== null }));
}

/**
 * The plans a school's premium covers now (decision 0010 decisions 8 and 9; the brief's rules 1 and 4): its switch for the
 * role on, its status neither SUSPENDED nor ENDED, not removed, terms set or not (contracts `liveCover`). Read once per
 * request, on read, never stored; nothing is written per person.
 */
export const schoolCover = cache(async (schoolId: string): Promise<ReadonlySet<PlanCode>> => {
  const s = await db.school.findUnique({ where: { id: schoolId }, select: { kind: true, premiumStudents: true, premiumTeachers: true, subscriptionStatus: true, removedAt: true } });
  if (!s) return new Set();
  return coverOfRow(s);
});

/**
 * THE PLAN THIS PERSON LACKS FOR THIS FEATURE, or null: null when the feature needs no plan for the role, when that
 * plan is not active, when the school the person is judged at covers that plan (premium, decision 0010: rule 1, a step
 * after the inactive-plan answer and before the signed-out one), or when the person holds an entitlement covering now.
 * `schoolId` is the session's school, or a child's for a guardian's reading. Does not read the platform switch — `mayUse`
 * (platform-features.ts) does that first. The plan the person LACKS, hidden from them or not: what they meet for it, the
 * card or nothing at all, is planLockStateFor's answer.
 */
export async function planLockFor(code: FeatureCode, who: { userId: string | null; role?: Role | null; schoolId?: string | null }): Promise<PlanCode | null> {
  const plan = planNeeded(who.role, code);
  if (!plan) return null;
  if (!(await activePlans()).has(plan)) return null;
  if (who.schoolId && (await schoolCover(who.schoolId)).has(plan)) return null;
  if (!who.userId) return plan;
  return (await entitledFeatures(who.userId)).has(code) ? null : plan;
}

/** Who may enroll at a school, from its row: the two switches, a college's Teachers off (plansOpenAt and the sale). */
function plansOpenOfRow(s: { kind: string | null; studentPlanOpen: boolean; teacherPlanOpen: boolean }): { students: boolean; teachers: boolean } {
  return { students: s.studentPlanOpen, teachers: s.teacherPlanOpen && !isCollegeKind(s.kind) };
}

/**
 * WHO MAY ENROLL AT A SCHOOL, as its people's plans read it (decision 0012, decision 3 and point 22): the school's two
 * enrolment switches, a college's Teachers off, since college teachers hold no plan. Read once per request, on read,
 * never stored. It reads the two switches and the school's kind alone, never its status, its recording, its terms or its
 * renewal (decision 7): a school is enabled or not whatever else stands.
 */
export const plansOpenAt = cache(async (schoolId: string): Promise<{ students: boolean; teachers: boolean }> => {
  const s = await db.school.findUnique({ where: { id: schoolId }, select: { kind: true, studentPlanOpen: true, teacherPlanOpen: true } });
  if (!s) return { students: false, teachers: false };
  return plansOpenOfRow(s);
});

const SALE_SELECT = { kind: true, premiumStudents: true, premiumTeachers: true, subscriptionStatus: true, removedAt: true, studentPlanOpen: true, teacherPlanOpen: true, studentPlanDiscountBps: true, studentPlanMonthPaise: true, studentPlanYearPaise: true, teacherPlanDiscountBps: true, teacherPlanMonthPaise: true, teacherPlanYearPaise: true, teacherGuidanceOn: true, modules: { where: { module: "ASSISTANT" }, select: { id: true } } } as const;
export type SchoolForSale = { id: string; removed: boolean; cover: ReadonlySet<PlanCode>; open: { students: boolean; teachers: boolean }; price: Record<"STUDENT" | "TEACHER", PlanPrice>; assistantOn: boolean; guidanceOn: boolean };

/**
 * A SCHOOL, READ ONCE FOR THE SALE (decision 0012, points 15, 17 and 18): its cover, its two switches and its price for
 * each plan, in one read under that school's own binding. Asked once for a school in a call and handed on, before any
 * transaction the sale opens; it refuses to be asked from inside a tenant transaction's work. It also reads what the
 * school itself switches of a plan's features: whether its ASSISTANT module is on and whether it lets its teachers
 * offer guidance (decision 0012, decision 9).
 */
export async function schoolForSale(schoolId: string): Promise<SchoolForSale> {
  if (isInTenantTransaction()) throw new Error("schoolForSale: asked from inside a tenant transaction's work");
  const s = await forSchool(schoolId, () => db.school.findUnique({ where: { id: schoolId }, select: SALE_SELECT }));
  if (!s) throw new Error(`schoolForSale: ${schoolId}`);
  return {
    id: schoolId,
    removed: s.removedAt !== null,
    cover: coverOfRow(s),
    open: plansOpenOfRow(s),
    assistantOn: s.modules.length > 0,
    guidanceOn: s.teacherGuidanceOn,
    price: {
      STUDENT: { discountBps: s.studentPlanDiscountBps, monthPaise: s.studentPlanMonthPaise, yearPaise: s.studentPlanYearPaise },
      TEACHER: { discountBps: s.teacherPlanDiscountBps, monthPaise: s.teacherPlanMonthPaise, yearPaise: s.teacherPlanYearPaise },
    },
  };
}

/**
 * A plan this person lacks for a feature, and whether the feature is HIDDEN from them there (decision 0012, decision 3):
 * a STUDENT or TEACHER whose school is not enabled for their plan is answered as if the feature were not there, never
 * with the plan card or a price. The Expert plan has no school and is never hidden, and neither is anything for a
 * session that names no school, which is answered as before.
 */
export type PlanLock = { plan: PlanCode; hidden: boolean };

/**
 * WHAT THIS PERSON MEETS FOR THIS FEATURE: planLockFor's steps, every one of them first, then the hidden step. So a
 * plan held works anywhere (decision 5), a school's premium cover still opens the feature while it lasts, and nothing is
 * hidden while the plan is not asked for: the hidden step is reached only by a person who would otherwise meet the card.
 */
export async function planLockStateFor(code: FeatureCode, who: { userId: string | null; role?: Role | null; schoolId?: string | null }): Promise<PlanLock | null> {
  const plan = await planLockFor(code, who);
  if (!plan) return null;
  if (plan === "EXPERT" || !who.schoolId) return { plan, hidden: false };
  const open = await plansOpenAt(who.schoolId);
  return { plan, hidden: plan === "STUDENT" ? !open.students : !open.teachers };
}

/**
 * THE PLAN AS ITS ROW STANDS: our two prices and the features it names, in the row's order. The Plans page's card of
 * each plan reads it; so do the sale, for our prices and for the features a plan names, and the plan card
 * (pass-orders.ts cardOffer gives the card the offer's price and what the plan gives).
 */
export async function planForCard(code: PlanCode): Promise<{ code: PlanCode; pricePaise: number; yearlyPricePaise: number; features: FeatureCode[] }> {
  const row = (await planRows()).find((r) => r.code === code);
  return { code, pricePaise: row?.pricePaise ?? 0, yearlyPricePaise: row?.yearlyPricePaise ?? 0, features: row ? featuresOfRow(row) : [...PLAN_FEATURES[code]] };
}

/**
 * The account page's "Your plan": each plan the person holds now, with the day it runs to. F-10 (18 Oct 2026): the end
 * is planHeldUntil's — the latest unrevoked window still running, a pass already paid for that starts when the current
 * window ends included — so the holder's own line and the guardian's "Held until" (passOverview's holdsUntil) are one
 * reading; it used to stop at the first window's end and showed a month less than the guardian saw.
 */
export async function myPlans(userId: string, now: Date = new Date()): Promise<{ plan: PlanCode; validTo: Date }[]> {
  const rows = await db.entitlement.findMany({
    where: { userId, revokedAt: null, validFrom: { lte: now }, validTo: { gt: now }, planCode: { not: null } },
    select: { planCode: true },
  });
  const heldNow = new Set(rows.flatMap((r) => (r.planCode && isPlan(r.planCode) ? [r.planCode] : [])));
  const out: { plan: PlanCode; validTo: Date }[] = [];
  for (const plan of PERSON_PLANS) {
    if (!heldNow.has(plan)) continue;
    const until = await planHeldUntil(userId, plan, now);
    if (until) out.push({ plan, validTo: until });
  }
  return out;
}

/** A plan window's end is an instant (midnight after its last day, or the moment it was bought); the day shown is the last day held, in India. */
export const PLAN_ZONE = "Asia/Kolkata";
export function planLastDay(validTo: Date | string): Date {
  return new Date(new Date(validTo).getTime() - 1);
}

/* -------------------------------------------------------------------------- */
/* The operator                                                                */
/* -------------------------------------------------------------------------- */

function assertOperator(ctx: ActiveContext): void {
  // "Not here" to anyone else, as every operator door says (superuser.ts assertSuperuser).
  if (!ctx.user.isSuperuser) throw new AccessError("access.thisAreaBelongsToWhoeverRunsThe", "NOT_FOUND");
}

const DAY_MS = 86_400_000;
export const EXPIRING_SOON_DAYS = 7;

/** Each plan for /root/features and GET /api/v1/operator/plans: prices, active, who changed it, and how many hold it. */
export async function listPersonPlans(ctx: ActiveContext, now: Date = new Date()): Promise<OperatorPersonPlan[]> {
  assertOperator(ctx);
  const rows = await planRows();
  const changers = [...new Set(rows.map((r) => r.updatedByUserId).filter((id): id is string => Boolean(id)))];
  const names = new Map((changers.length ? await db.user.findMany({ where: { id: { in: changers } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  // Who holds each plan now: one grouped read.
  const live = await db.entitlement.groupBy({
    by: ["planCode", "userId"],
    where: { revokedAt: null, validFrom: { lte: now }, validTo: { gt: now }, planCode: { not: null } },
    _max: { validTo: true },
  });
  // Where each holding ends: the latest unrevoked window still running, a renewal that starts later included —
  // planHeldUntil's reading (F-10), so a holder who has renewed is not counted as ending soon (TA-597).
  const ends = await db.entitlement.groupBy({
    by: ["planCode", "userId"],
    where: { revokedAt: null, validTo: { gt: now }, planCode: { not: null } },
    _max: { validTo: true },
  });
  const endOf = new Map(ends.map((e) => [`${e.planCode}|${e.userId}`, e._max.validTo]));
  const soon = now.getTime() + EXPIRING_SOON_DAYS * DAY_MS;
  const out: OperatorPersonPlan[] = [];
  for (const code of PERSON_PLANS) {
    const row = rows.find((r) => r.code === code);
    const holders = live.filter((l) => l.planCode === code).map((l) => ({ ...l, _max: { validTo: endOf.get(`${l.planCode}|${l.userId}`) ?? l._max.validTo } }));
    out.push({
      code,
      pricePaise: row?.pricePaise ?? 0,
      yearlyPricePaise: row?.yearlyPricePaise ?? 0,
      features: row ? featuresOfRow(row) : [...PLAN_FEATURES[code]],
      active: row?.active ?? false,
      updatedAt: row?.updatedByUserId ? row.updatedAt.toISOString() : null,
      updatedByName: row?.updatedByUserId ? (names.get(row.updatedByUserId) ?? null) : null,
      entitledNow: holders.length,
      expiringSoon: holders.filter((h) => h._max.validTo && h._max.validTo.getTime() <= soon).length,
    });
  }
  return out;
}

/** `expect`: the switch as the form read it; optional, so a caller sending none switches as before (C4a point 5). */
export type PlanChange = { code: PlanCode; pricePaise?: number; yearlyPricePaise?: number; active?: boolean; expect?: { active: boolean } };

/** The plan's row moved since the form read it, or between this change's read and its write (C4 point 4): refused by name. */
export class PlanChangedMeanwhile extends Error {
  constructor() {
    super("plans.changedMeanwhile");
  }
}

/**
 * Change one plan's prices or its active switch. The operator's alone. A field left out stays; a change to what
 * stands writes nothing. Audited "operator.plan.update" with what was and what is, in the one transaction that writes
 * the row, compared and set on the row as read (decision 0010; C4 point 4: they were two calls with no comparison), so a
 * change committed meanwhile is never written over; with `expect`, a switch that no longer stands as the form read it is
 * refused. Both throw PlanChangedMeanwhile. `preview` checks the change and says whether it would change anything,
 * writing nothing (plan-ask.ts answers what it would do through premium).
 */
export async function setPersonPlan(ctx: ActiveContext, change: PlanChange, opts: { preview?: boolean; scope?: { schoolIds: string[] } } = {}): Promise<{ plan: OperatorPersonPlan; changed: boolean; activeMoved: boolean }> {
  assertOperator(ctx);
  if (!isPlan(change.code)) throw new AccessError("plans.unknownPlan", "NOT_FOUND");
  for (const price of [change.pricePaise, change.yearlyPricePaise]) {
    if (price !== undefined && (!Number.isInteger(price) || price < 0 || price > PLAN_PRICE_MAX_PAISE)) throw new AccessError("plans.priceInvalid");
  }
  const row = (await planRows()).find((r) => r.code === change.code);
  if (!row) throw new AccessError("plans.unknownPlan", "NOT_FOUND");
  // No suite moves the Student or Teacher plan's switch on a shared database (the coordinating session's C4c point 1, and
  // its check of the review fixes, point 2): under the test runner such a save throws before anything else is judged,
  // whatever path reached it (a door, an action, plan-ask), so a lost stub can never ask for a plan, or stop asking, on the
  // development database the owner tests by hand. A preview writes nothing and passes; the Expert plan stays writable.
  if (process.env.VITEST && !opts.preview && change.active !== undefined && change.active !== row.active && (change.code === "STUDENT" || change.code === "TEACHER")) {
    throw new Error(`C4c point 1: no suite moves the ${change.code} plan's switch. Stub setPersonPlan's save, or prove the write on the Expert plan.`);
  }
  if (change.expect && change.expect.active !== row.active) throw new PlanChangedMeanwhile();
  const next = {
    pricePaise: change.pricePaise ?? row.pricePaise,
    yearlyPricePaise: change.yearlyPricePaise ?? row.yearlyPricePaise,
    active: change.active ?? row.active,
  };
  const changed = next.pricePaise !== row.pricePaise || next.yearlyPricePaise !== row.yearlyPricePaise || next.active !== row.active;
  // Our price may not break a school's setting for the plan (decision 0012, point 18), judged in the preview too.
  if ((change.code === "STUDENT" || change.code === "TEACHER") && (next.pricePaise !== row.pricePaise || next.yearlyPricePaise !== row.yearlyPricePaise)) {
    await refuseBreakingSchoolPrices(change.code, { monthPaise: next.pricePaise, yearPaise: next.yearlyPricePaise }, opts.scope);
  }
  // Whether this write moves the switch, against the row it compares and sets on: a save that meets the switch already moved
  // by another hand writes its prices alone and moves nothing (the coordinating session's review, C2).
  const activeMoved = next.active !== row.active;
  if (opts.preview) return { plan: (await listPersonPlans(ctx)).find((p) => p.code === change.code)!, changed, activeMoved };
  if (changed) {
    await db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      // Judged again under the plan's lock, the schools read through this transaction, so a school's price saved since the
      // judgement above is seen and ours is never left below a school's that is not removed (plan-price-lock.ts; decision
      // 0012, point 18); a removed school's settings are judged when it is restored (takeOffPlanPricesAtRestore).
      if ((change.code === "STUDENT" || change.code === "TEACHER") && (next.pricePaise !== row.pricePaise || next.yearlyPricePaise !== row.yearlyPricePaise)) {
        await lockPlanPrices(tx, [change.code]);
        await refuseBreakingSchoolPrices(change.code, { monthPaise: next.pricePaise, yearPaise: next.yearlyPricePaise }, opts.scope, tx);
      }
      const moved = await tx.personPlan.updateMany({
        where: { id: row.id, active: row.active, pricePaise: row.pricePaise, yearlyPricePaise: row.yearlyPricePaise },
        data: { ...next, updatedByUserId: ctx.user.id },
      });
      if (moved.count !== 1) throw new PlanChangedMeanwhile();
      await audit(
        {
          schoolId: null,
          actorUserId: ctx.user.id,
          action: "operator.plan.update",
          targetType: "PersonPlan",
          targetId: change.code,
          meta: { plan: change.code, before: { pricePaise: row.pricePaise, yearlyPricePaise: row.yearlyPricePaise, active: row.active }, after: next },
        },
        tx as unknown as AuditTx,
      );
    });
  }
  const plan = (await listPersonPlans(ctx)).find((p) => p.code === change.code)!;
  return { plan, changed, activeMoved };
}

/**
 * The refusals of our price that name the schools whose setting it would break (decision 0012, point 18). A period of
 * ours at ₹0 that breaks one school's setting is answered in its sentence for one school.
 */
export const SCHOOL_PRICE_REFUSALS = ["plans.priceZeroWithSchoolSetting", "plans.priceZeroWithSchoolSettingOne", "plans.priceBelowSchoolOwn", "plans.priceSchoolDiscountUnderOne"] as const;

/**
 * Our new Student or Teacher price against every school's setting for that plan (decision 0012 point 18): a period of
 * ours at ₹0 while a school has a setting, our price below a school's own price, and a school's discount that would
 * leave under ₹1 once rounded are each refused, naming the schools (in that order, the first that holds). A school
 * removed from the server is not read: its settings are judged when it is restored (takeOffPlanPricesAtRestore,
 * school-terms.ts). `scope` limits the schools read to a suite's own, as premiumAskEffect's does.
 */
async function refuseBreakingSchoolPrices(plan: "STUDENT" | "TEACHER", ours: OurPlanPrices, scope?: { schoolIds: string[] }, client: Pick<typeof db, "school"> = db): Promise<void> {
  const columns = plan === "STUDENT" ? ({ d: "studentPlanDiscountBps", m: "studentPlanMonthPaise", y: "studentPlanYearPaise" } as const) : ({ d: "teacherPlanDiscountBps", m: "teacherPlanMonthPaise", y: "teacherPlanYearPaise" } as const);
  const schools = await client.school.findMany({
    where: { removedAt: null, ...(scope ? { id: { in: scope.schoolIds } } : {}), OR: [{ [columns.d]: { not: null } }, { [columns.m]: { not: null } }, { [columns.y]: { not: null } }] },
    select: { name: true, studentPlanDiscountBps: true, studentPlanMonthPaise: true, studentPlanYearPaise: true, teacherPlanDiscountBps: true, teacherPlanMonthPaise: true, teacherPlanYearPaise: true },
    orderBy: { name: "asc" },
  });
  const named: Record<"plans.priceZeroWithSchoolSetting" | "plans.priceBelowSchoolOwn" | "plans.priceSchoolDiscountUnderOne", string[]> = { "plans.priceZeroWithSchoolSetting": [], "plans.priceBelowSchoolOwn": [], "plans.priceSchoolDiscountUnderOne": [] };
  for (const s of schools) {
    const setting: PlanPrice = { discountBps: s[columns.d], monthPaise: s[columns.m], yearPaise: s[columns.y] };
    const problem = planPriceProblem(ours, setting);
    if (problem === "oursHasNoPrice") named["plans.priceZeroWithSchoolSetting"].push(s.name);
    else if (problem === "ownAboveOurs") named["plans.priceBelowSchoolOwn"].push(s.name);
    else if (problem === "underOneRupee") named["plans.priceSchoolDiscountUnderOne"].push(s.name);
  }
  for (const key of ["plans.priceZeroWithSchoolSetting", "plans.priceBelowSchoolOwn", "plans.priceSchoolDiscountUnderOne"] as const) {
    if (named[key].length === 0) continue;
    const answered = key === "plans.priceZeroWithSchoolSetting" && named[key].length === 1 ? "plans.priceZeroWithSchoolSettingOne" : key;
    throw new AccessError(answered, "FORBIDDEN", { schools: named[key].join(", ") });
  }
}

function personByEmail(email: string) {
  return db.user.findUnique({ where: { email: email.trim().toLowerCase() }, select: { id: true, name: true, email: true, disabledAt: true } });
}

/** Months after a day, held to the month's end (31 January plus one month is 28 or 29 February). */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

export type GrantInput = { email: string; plan: PlanCode; months: 1 | 3 | 6 | 12; note?: string | null };

/**
 * THE OPERATOR'S GRANT: a plan to a person by email for 1, 3, 6 or 12 months, one GRANT row per feature of the
 * plan. A grant to somebody already holding the plan starts where their latest window ends, so two grants add up
 * rather than overlap. Audited "operator.entitlement.grant"; the person is told in the app.
 */
export async function grantPlan(ctx: ActiveContext, input: GrantInput, now: Date = new Date()): Promise<{ userId: string; plan: PlanCode; validFrom: Date; validTo: Date; created: number }> {
  assertOperator(ctx);
  if (!isPlan(input.plan)) throw new AccessError("plans.unknownPlan", "NOT_FOUND");
  if (![1, 3, 6, 12].includes(input.months)) throw new AccessError("plans.monthsInvalid");
  const person = await personByEmail(input.email);
  // An account turned off is refused as an address no account has, as a line naming it is (personByLine).
  if (!person || person.disabledAt) throw new AccessError("plans.grantNoAccount", "NOT_FOUND");
  return grantWindow(ctx, person.id, input.plan, input.months, input.note ?? null, {}, now, null);
}

/**
 * One grant's window: one GRANT row per feature of the plan, starting where the person's latest window of it ends,
 * written under the holder's lock with its audit row "operator.entitlement.grant" (with `more`, how the person was
 * found and a list's size, never the address or the number), the two together or neither; the person told in the
 * app. Given the time of the preview a grant comes from, a person given this plan by this operator since that time, by
 * a grant not revoked, is refused "plans.grantAlreadyGiven", nothing written.
 */
async function grantWindow(ctx: ActiveContext, personId: string, plan: PlanCode, months: number, rawNote: string | null, more: Record<string, string | number>, now: Date, previewedAt: Date | null): Promise<{ userId: string; plan: PlanCode; validFrom: Date; validTo: Date; created: number }> {
  const person = { id: personId };
  const input = { plan, months, note: rawNote };
  const row = (await planRows()).find((r) => r.code === input.plan);
  const features = row ? featuresOfRow(row) : [...PLAN_FEATURES[input.plan]];
  const note = input.note?.trim() ? input.note.trim().slice(0, 300) : null;
  // The end read and the window written under the holder's lock (TA-415), so a pass settled at the same moment
  // starts after this grant, or this after it.
  const { validFrom, validTo, count } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await lockHolderPlan(tx, person.id, input.plan);
    // A grant from a preview gives once: read under the lock, before anything is written.
    if (previewedAt) {
      const since = await tx.entitlement.count({ where: { userId: person.id, planCode: input.plan, source: "GRANT", revokedAt: null, grantedByUserId: ctx.user.id, createdAt: { gte: previewedAt } } });
      if (since > 0) throw new AccessError("plans.grantAlreadyGiven", "FORBIDDEN");
    }
    const latest = await tx.entitlement.aggregate({ where: { userId: person.id, planCode: input.plan, revokedAt: null, validTo: { gt: now } }, _max: { validTo: true } });
    const from = latest._max.validTo && latest._max.validTo > now ? latest._max.validTo : now;
    const to = addMonths(from, input.months);
    // One statement: every feature of the plan or none.
    const made = await tx.entitlement.createMany({
      data: features.map((feature) => ({ userId: person.id, feature, source: "GRANT", planCode: input.plan, validFrom: from, validTo: to, grantedByUserId: ctx.user.id, note })),
    });
    // The log row on the window's transaction: the window and its row are written together, or neither is.
    await audit(
      {
        schoolId: null,
        actorUserId: ctx.user.id,
        action: "operator.entitlement.grant",
        targetType: "User",
        targetId: person.id,
        meta: { plan: input.plan, months: input.months, validFrom: from.toISOString(), validTo: to.toISOString(), features, note, ...more },
      },
      tx as unknown as AuditTx,
    );
    return { validFrom: from, validTo: to, count: made.count };
  });
  // A notice that belongs to no school, written as the person (expert-kyc.ts's way); a failed notice never fails the grant.
  await forUser(person.id, () => notify({ userId: person.id, schoolId: null, kind: "SYSTEM", titleKey: GRANTED_KEY[input.plan], url: "/account/plan" })).catch((error) => console.error("[person-plans] grant notice failed", error));
  return { userId: person.id, plan: input.plan, validFrom, validTo, created: count };
}

/** A place a person holds, for the operator to see whom a line found: a role at a school or college, and its state. */
export type GrantPlace = { role: string; school: string; left: boolean; state: GrantPlaceState };
/** One line of a grant: whom it found, or why it gives nothing; and, once given, the window. */
export type GrantLine = { n: number; found: { userId: string; name: string; places: GrantPlace[] } | null; refusedKey: TranslationKey | null; granted: { validFrom: Date; validTo: Date } | null };

/**
 * The account a line names: an email address as the grant by email takes one (grantEmailSchema), or a phone number in
 * any form `normalisePhone` reads. A closed account is nobody.
 */
async function personByLine(raw: string): Promise<{ id: string; name: string; email: string | null; how: "email" | "phone" } | { refusedKey: TranslationKey }> {
  const text = raw.trim();
  const kind = identifierKind(text);
  const phone = kind === "PHONE" ? normalisePhone(text) : null;
  const email = kind === "EMAIL" ? grantEmailSchema.safeParse(text) : null;
  const where = email ? (email.success ? { email: email.data } : null) : phone ? { phone } : null;
  if (!where) return { refusedKey: "plans.grantNotAnAddress" };
  const person = await db.user.findUnique({ where, select: { id: true, name: true, email: true, disabledAt: true } });
  if (!person || person.disabledAt) return { refusedKey: "plans.grantNobody" };
  return { id: person.id, name: person.name, email: person.email, how: kind === "EMAIL" ? "email" : "phone" };
}

/**
 * A place's state, in this order: a membership whose leftAt is set reads LEFT, whatever its status; otherwise PENDING
 * reads WAITING, SUSPENDED PAUSED, ACTIVE HELD, and any other status ENDED. A guardian's link: ACTIVE reads HELD,
 * PENDING WAITING, and any other status (REVOKED among them) ENDED.
 */
function placeState(place: { status: string; leftAt: Date | null } | { link: string }): GrantPlaceState {
  if ("link" in place) return place.link === "ACTIVE" ? "HELD" : place.link === "PENDING" ? "WAITING" : "ENDED";
  if (place.leftAt) return "LEFT";
  return place.status === "PENDING" ? "WAITING" : place.status === "SUSPENDED" ? "PAUSED" : place.status === "ACTIVE" ? "HELD" : "ENDED";
}

/**
 * Where a person belongs, for the preview: each membership's role, school and state, read as that person's own rows,
 * and each guardianship as a guardian at the child's school. A plan given to a guardian's account does nothing for the
 * child, and this is how the operator sees whose account a family's number found.
 */
async function placesOf(userId: string): Promise<GrantPlace[]> {
  const memberships = await forUser(userId, () => db.membership.findMany({ where: { userId }, select: { role: true, schoolId: true, status: true, leftAt: true }, orderBy: { joinedAt: "asc" } }));
  const guardianships = await db.guardianship.findMany({ where: { parentUserId: userId }, select: { studentSchoolId: true, status: true } });
  const ids = [...new Set([...memberships.map((m) => m.schoolId), ...guardianships.map((g) => g.studentSchoolId)])];
  const names = new Map((ids.length ? await db.school.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((s) => [s.id, s.name]));
  const place = (role: string, schoolId: string, state: GrantPlaceState): GrantPlace => ({ role, school: names.get(schoolId) ?? "", left: state === "LEFT" || state === "ENDED", state });
  return [
    ...memberships.map((m) => place(m.role, m.schoolId, placeState({ status: m.status, leftAt: m.leftAt }))),
    ...guardianships.map((g) => place("PARENT", g.studentSchoolId, placeState({ link: g.status }))),
  ];
}

/**
 * THE GRANT BY EMAIL OR PHONE, TO ONE PERSON OR A LIST (decision 0012 point 12): each line an email address
 * or a phone number, at most GRANT_LIST_MAX. The preview names, for each line, the person found with their roles and
 * schools, or why the line gives nothing (no such account, not an address or a number, the same person again),
 * writes nothing, and answers its time. A grant sends back, for each line, the account its preview found (or null) and
 * the preview's time: each line is looked up again and given only where it finds the account its preview found, else
 * refused "plans.grantChangedSince"; a person given this plan by this operator since that preview, by a grant not
 * revoked, is refused "plans.grantAlreadyGiven". Each person found is given the plan as the email grant does: its own
 * transaction, with its own audit row (saying how the person was found and the list's size, never the address or the
 * number), and its own notice. Each line has its own outcome: a line whose grant fails says so, and the lines after it
 * go on.
 */
export async function grantByLines(
  ctx: ActiveContext,
  input: { lines: readonly string[]; plan: PlanCode; months: number; note?: string | null; preview?: boolean; accounts?: readonly (string | null)[]; previewedAt?: Date },
  now: Date = new Date(),
): Promise<{ preview: boolean; lines: GrantLine[]; granted: number; previewedAt?: Date }> {
  assertOperator(ctx);
  if (!isPlan(input.plan)) throw new AccessError("plans.unknownPlan", "NOT_FOUND");
  if (![1, 3, 6, 12].includes(input.months)) throw new AccessError("plans.monthsInvalid");
  if (input.lines.length === 0) throw new AccessError("plans.grantLinesInvalid", "FORBIDDEN", { max: GRANT_LIST_MAX });
  if (input.lines.length > GRANT_LIST_MAX) throw new AccessError("plans.grantListTooLong", "FORBIDDEN", { max: GRANT_LIST_MAX });
  // A preview takes neither; a grant takes both: for each line the account its preview found, or null, and a time
  // not later than now.
  const asSent = input.preview
    ? input.accounts === undefined && input.previewedAt === undefined
    : input.accounts?.length === input.lines.length && input.previewedAt !== undefined && input.previewedAt.getTime() <= now.getTime();
  if (!asSent) throw new AccessError("plans.grantLinesInvalid", "FORBIDDEN", { max: GRANT_LIST_MAX });
  const seen = new Set<string>();
  const lines: (GrantLine & { how: "email" | "phone" | null })[] = [];
  for (const [i, raw] of input.lines.entries()) {
    const found = await personByLine(raw);
    // A grant gives a line only where it finds the account its preview found.
    const id = "refusedKey" in found ? null : found.id;
    if (!input.preview && id !== (input.accounts?.[i] ?? null)) {
      lines.push({ n: i + 1, found: "refusedKey" in found ? null : { userId: found.id, name: found.name, places: await placesOf(found.id) }, refusedKey: "plans.grantChangedSince", granted: null, how: null });
      continue;
    }
    if ("refusedKey" in found) {
      lines.push({ n: i + 1, found: null, refusedKey: found.refusedKey, granted: null, how: null });
      continue;
    }
    const person = { userId: found.id, name: found.name, places: await placesOf(found.id) };
    const again = seen.has(found.id);
    seen.add(found.id);
    lines.push({ n: i + 1, found: person, refusedKey: again ? "plans.grantDuplicate" : null, granted: null, how: found.how });
  }
  if (!input.preview) {
    for (const line of lines) {
      if (!line.found || line.refusedKey || !line.how) continue;
      // Each line its own outcome: a line whose grant fails says so, and the lines after it go on.
      try {
        const g = await grantWindow(ctx, line.found.userId, input.plan, input.months, input.note ?? null, { found: line.how, ...(input.lines.length > 1 ? { list: input.lines.length } : {}) }, now, input.previewedAt ?? null);
        line.granted = { validFrom: g.validFrom, validTo: g.validTo };
      } catch (error) {
        if (error instanceof AccessError && error.key === "plans.grantAlreadyGiven") {
          line.refusedKey = "plans.grantAlreadyGiven";
          continue;
        }
        // The line's number, the error's name and its code where it has one: never its message, address or number.
        const code = (error as { code?: unknown } | null)?.code;
        console.error(`[person-plans] grant line failed: line ${line.n}, ${error instanceof Error ? error.name : typeof error}${typeof code === "string" ? `, ${code}` : ""}`);
        line.refusedKey = "plans.grantLineFailed";
      }
    }
  }
  return { preview: Boolean(input.preview), lines: lines.map((l) => ({ n: l.n, found: l.found, refusedKey: l.refusedKey, granted: l.granted })), granted: lines.filter((l) => l.granted).length, ...(input.preview ? { previewedAt: now } : {}) };
}

const GRANTED_KEY: Record<PlanCode, TranslationKey> = { STUDENT: "plans.notifGrantedStudent", TEACHER: "plans.notifGrantedTeacher", EXPERT: "plans.notifGrantedExpert" };
const ENDED_KEY: Record<PlanCode, TranslationKey> = { STUDENT: "plans.notifEndedStudent", TEACHER: "plans.notifEndedTeacher", EXPERT: "plans.notifEndedExpert" };

/** One person's entitlements for the operator's list, newest first; `person` null when no account has the address. */
export async function listEntitlements(ctx: ActiveContext, email: string, now: Date = new Date()): Promise<{ person: { id: string; name: string; email: string } | null; entitlements: EntitlementView[] }> {
  assertOperator(ctx);
  const person = await personByEmail(email);
  if (!person) return { person: null, entitlements: [] };
  return { person: { id: person.id, name: person.name, email: person.email ?? email }, entitlements: await entitlementViews(person.id, now) };
}

/**
 * One person's entitlements found by an email address or a phone number: a phone number is looked up by a
 * POST and never put in an address, so the console's lookup takes it here. `person` is null with the reason where
 * the line names nobody or is neither.
 */
export async function lookupEntitlements(ctx: ActiveContext, identifier: string, now: Date = new Date()): Promise<{ person: { id: string; name: string; email: string | null } | null; refusedKey: TranslationKey | null; entitlements: EntitlementView[] }> {
  assertOperator(ctx);
  const found = await personByLine(identifier);
  if ("refusedKey" in found) return { person: null, refusedKey: found.refusedKey, entitlements: [] };
  return { person: { id: found.id, name: found.name, email: found.email }, refusedKey: null, entitlements: await entitlementViews(found.id, now) };
}

async function entitlementViews(userId: string, now: Date): Promise<EntitlementView[]> {
  const rows = await db.entitlement.findMany({ where: { userId }, orderBy: [{ createdAt: "desc" }, { feature: "asc" }], take: 200 });
  const granters = [...new Set(rows.map((r) => r.grantedByUserId).filter((id): id is string => Boolean(id)))];
  const names = new Map((granters.length ? await db.user.findMany({ where: { id: { in: granters } }, select: { id: true, name: true } }) : []).map((u) => [u.id, u.name]));
  return rows
      .filter((r) => isFeature(r.feature))
      .map((r) => ({
        id: r.id,
        feature: r.feature as FeatureCode,
        source: r.source as EntitlementView["source"],
        planCode: r.planCode && isPlan(r.planCode) ? r.planCode : null,
        validFrom: r.validFrom.toISOString(),
        validTo: r.validTo.toISOString(),
        grantedByName: r.grantedByUserId ? (names.get(r.grantedByUserId) ?? null) : null,
        note: r.note,
        revokedAt: r.revokedAt ? r.revokedAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
        live: covers(r, now),
      }));
}

/** End one entitlement now. Revoking a revoked row changes nothing and writes nothing. Audited "operator.entitlement.revoke". */
export async function revokeEntitlement(ctx: ActiveContext, id: string, now: Date = new Date()): Promise<{ id: string; revokedAt: Date; changed: boolean }> {
  assertOperator(ctx);
  const row = await db.entitlement.findUnique({ where: { id }, select: { id: true, userId: true, feature: true, planCode: true, revokedAt: true } });
  if (!row) throw new AccessError("plans.entitlementNotFound", "NOT_FOUND");
  if (row.revokedAt) return { id, revokedAt: row.revokedAt, changed: false };
  const { count } = await db.entitlement.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: now, revokedByUserId: ctx.user.id } });
  if (count === 0) {
    const again = await db.entitlement.findUniqueOrThrow({ where: { id }, select: { revokedAt: true } });
    return { id, revokedAt: again.revokedAt ?? now, changed: false };
  }
  await audit({ schoolId: null, actorUserId: ctx.user.id, action: "operator.entitlement.revoke", targetType: "Entitlement", targetId: id, meta: { userId: row.userId, feature: row.feature, plan: row.planCode } });
  return { id, revokedAt: now, changed: true };
}

/* -------------------------------------------------------------------------- */
/* The job                                                                     */
/* -------------------------------------------------------------------------- */

/** The first instant of the day in India, where every school on the platform is. */
function dayStartIndia(now: Date): Date {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60_000);
}

/** How far back the job looks for a window it has not yet told anybody about: yesterday's, and a week of missed runs. */
export const EXPIRE_LOOKBACK_DAYS = 7;

/**
 * THE plans:expire JOB (04:20 daily): every window that ended before today began (India time) — yesterday's, and
 * any the job missed in the week before — and was not revoked is told once: an audit line "plans.entitlement.end"
 * per person and plan, and a notice in the app (in-app only; texts are not this job's). A person who holds the
 * plan again (a grant that started where this one ended) is not told; the row is marked either way, so a second
 * run tells nobody twice. `scope.userIds` narrows it to a test's own people.
 */
export async function expireEntitlements(now: Date = new Date(), scope: { userIds?: string[] } = {}): Promise<{ ended: number; told: number; renewed: number }> {
  const todayStart = dayStartIndia(now);
  const since = new Date(todayStart.getTime() - EXPIRE_LOOKBACK_DAYS * DAY_MS);
  const rows = await db.entitlement.findMany({
    where: { revokedAt: null, endNotedAt: null, validTo: { gte: since, lt: todayStart }, ...(scope.userIds ? { userId: { in: scope.userIds } } : {}) },
    select: { id: true, userId: true, feature: true, planCode: true, source: true, validTo: true },
  });
  // One notice per person and plan (a SEAT row is its own).
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = `${r.userId}|${r.planCode ?? `seat:${r.id}`}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  let told = 0;
  let renewed = 0;
  for (const group of groups.values()) {
    const first = group[0]!;
    const features = [...new Set(group.map((r) => r.feature))];
    // Held again now (a later window covers every feature that ended)? Then nothing ended for the person.
    const stillHeld = await db.entitlement.count({ where: { userId: first.userId, feature: { in: features }, revokedAt: null, validFrom: { lte: now }, validTo: { gt: now } } });
    const ids = group.map((r) => r.id);
    const { count } = await db.entitlement.updateMany({ where: { id: { in: ids }, endNotedAt: null }, data: { endNotedAt: now } });
    if (count === 0) continue; // another run took them
    if (stillHeld >= features.length) {
      renewed += 1;
      continue;
    }
    await audit({ schoolId: null, actorUserId: null, action: "plans.entitlement.end", targetType: "User", targetId: first.userId, meta: { plan: first.planCode, source: first.source, features, endedAt: first.validTo.toISOString() } });
    if (first.planCode && isPlan(first.planCode)) {
      const userId = first.userId;
      const titleKey = ENDED_KEY[first.planCode];
      await forUser(userId, () => notify({ userId, schoolId: null, kind: "SYSTEM", titleKey, url: "/account/plan" }))
        .then(() => (told += 1))
        .catch((error) => console.error("[person-plans] ended notice failed", error));
    }
  }
  return { ended: rows.length, told, renewed };
}

// plans-pay (17 Oct 2026)
/* -------------------------------------------------------------------------- */
/* Passes bought through the gateway: the ORDER rows (src/lib/pass-orders.ts)   */
/* -------------------------------------------------------------------------- */

/** The client a pass's writes go through: the transaction's own (pass-orders.ts marks a pass paid inside one), or db. */
type EntitlementClient = Pick<typeof db, "entitlement" | "personPlan" | "$queryRaw">;

/**
 * One holder's windows of one plan are placed and moved one after the other (TA-415): a transaction-scoped lock on the
 * person and the plan, taken before the current end is read, so two passes settled together — or a grant beside a
 * pass — stack end to end instead of both starting at the same end. It is taken by the operator's grant (grantWindow),
 * by a pass's settling (grantPassFromOrder), and by a refund's claim and its two put-backs (pass-orders.ts), which
 * move those windows; these pass the order's own plan code, which is why `plan` is a string.
 */
export async function lockHolderPlan(tx: Pick<typeof db, "$queryRaw">, userId: string, plan: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`plan-window:${userId}:${plan}`}))`;
}

/**
 * Where a person's latest unrevoked window of a plan ends (any source; running or still waiting), or null where none
 * is still to end.
 */
export async function planHeldUntil(userId: string, plan: PlanCode, now: Date = new Date(), client: EntitlementClient = db): Promise<Date | null> {
  const latest = await client.entitlement.aggregate({ where: { userId, planCode: plan, revokedAt: null, validTo: { gt: now } }, _max: { validTo: true } });
  return latest._max.validTo && latest._max.validTo > now ? latest._max.validTo : null;
}

/** planHeldUntil for many accounts in one read: where each one's latest unrevoked window of the plan ends, or null. */
export async function planHeldUntilMany(userIds: readonly string[], plan: PlanCode, now: Date = new Date()): Promise<Map<string, Date | null>> {
  const ends = new Map<string, Date | null>(userIds.map((id) => [id, null]));
  if (ends.size === 0) return ends;
  const rows = await db.entitlement.groupBy({ by: ["userId"], where: { userId: { in: [...ends.keys()] }, planCode: plan, revokedAt: null, validTo: { gt: now } }, _max: { validTo: true } });
  for (const row of rows) if (row._max.validTo && row._max.validTo > now) ends.set(row.userId, row._max.validTo);
  return ends;
}

export const PASS_MONTHS = { MONTH: 1, YEAR: 12 } as const;

/**
 * A PAID PASS'S ENTITLEMENTS (the second half's hook beside grantPlan; this file stays the one writer): one ORDER row
 * per feature of the plan, carrying the order's id, for a month or a year. A RENEWAL EXTENDS FROM THE CURRENT END,
 * not from today: a person holding the plan (a grant or an earlier pass) gets the new window from where theirs ends.
 * Idempotent on the order: a second call for an order that already has rows writes nothing and answers their window,
 * so the checkout's confirm and the webhook can both arrive. `client` is the caller's transaction when there is one.
 * No audit and no notice here: pass-orders.ts audits the payment and tells the people once.
 */
export async function grantPassFromOrder(
  order: { id: string; userId: string; planCode: string; period: "MONTH" | "YEAR" },
  now: Date = new Date(),
  client: EntitlementClient = db,
): Promise<{ validFrom: Date; validTo: Date; created: number }> {
  if (!isPlan(order.planCode)) throw new AccessError("plans.unknownPlan", "NOT_FOUND");
  // A lock held to a transaction's end needs one: a call with no transaction of its own is given one.
  if (client === db) return db.$tenantTransaction((raw) => grantPassFromOrder(order, now, raw as typeof db));
  const plan = order.planCode;
  await lockHolderPlan(client, order.userId, plan);
  const existing = await client.entitlement.findMany({ where: { orderId: order.id, source: "ORDER" }, select: { validFrom: true, validTo: true } });
  if (existing.length > 0) {
    const validFrom = new Date(Math.min(...existing.map((r) => r.validFrom.getTime())));
    const validTo = new Date(Math.max(...existing.map((r) => r.validTo.getTime())));
    return { validFrom, validTo, created: 0 };
  }
  const row = await client.personPlan.findUnique({ where: { code: plan }, select: { code: true, features: true } });
  const features = row ? featuresOfRow(row) : [...PLAN_FEATURES[plan]];
  const validFrom = (await planHeldUntil(order.userId, plan, now, client)) ?? now;
  const validTo = addMonths(validFrom, PASS_MONTHS[order.period]);
  const { count } = await client.entitlement.createMany({
    data: features.map((feature) => ({ userId: order.userId, feature, source: "ORDER", planCode: plan, validFrom, validTo, orderId: order.id })),
  });
  return { validFrom, validTo, created: count };
}

/** A refunded pass: every unrevoked row its order opened ends now. Returns how many. */
export async function revokePassEntitlements(orderId: string, actorUserId: string | null, now: Date = new Date(), client: EntitlementClient = db): Promise<number> {
  const { count } = await client.entitlement.updateMany({ where: { orderId, source: "ORDER", revokedAt: null }, data: { revokedAt: now, revokedByUserId: actorUserId } });
  return count;
}

/** A refund the gateway failed: the rows the refund ended at `revokedAt` are open again, since the money never left. */
export async function restorePassEntitlements(orderId: string, revokedAt: Date, client: EntitlementClient = db): Promise<number> {
  const { count } = await client.entitlement.updateMany({ where: { orderId, source: "ORDER", revokedAt }, data: { revokedAt: null, revokedByUserId: null } });
  return count;
}

/** The plans whose waiting windows a refund moves up (decision 0012 point 30); an Expert refund stays as it was (point 16). */
const MOVES_UP: readonly string[] = ["STUDENT", "TEACHER"] satisfies PlanCode[];

/** The window an order's rows share: the earliest start and the latest end, in milliseconds. */
function windowOf(rows: { validFrom: Date; validTo: Date }[]): { from: number; to: number } {
  return { from: Math.min(...rows.map((r) => r.validFrom.getTime())), to: Math.max(...rows.map((r) => r.validTo.getTime())) };
}

/**
 * A REFUND MOVES THE WAITING PLANS UP (decision 0012 point 30). Called in the refund's claim, under the holder's
 * lock: every unrevoked row of the holder's same plan that starts at or after the refunded purchase's end, bought or
 * given, moves earlier by the time the refunded purchase had left at `refundAt` (its whole length where it had not
 * started, what remained where it was running), its start and its end alike. The purchase's end and the time it had
 * left are read from its unrevoked rows, the ones the refund is about to end, which share one start and one end. A
 * row of it that was revoked on its own keeps the days it had then and is not read. A purchase none of whose rows
 * is unrevoked has no time for a refund to end, and moves nothing. So the first starts where the refunded
 * purchase was at the refund, or where it would have started, plans that stood end to end still do, nothing is laid
 * over a plan still running, and none is shortened or lengthened: a window is moved by a fixed length and never
 * reckoned again in months. A row revoked on its own stays where it was. A Student or Teacher plan only. Answers the
 * time moved by, how many rows moved and how many plans they made up (rows that share a start and an end are one).
 */
export async function moveUpAfterRefund(order: { id: string; userId: string; planCode: string }, refundAt: Date, client: EntitlementClient): Promise<{ leftMs: number; moved: number; plans: number }> {
  if (!MOVES_UP.includes(order.planCode)) return { leftMs: 0, moved: 0, plans: 0 };
  const own = await client.entitlement.findMany({ where: { orderId: order.id, source: "ORDER", revokedAt: null }, select: { validFrom: true, validTo: true } });
  if (own.length === 0) return { leftMs: 0, moved: 0, plans: 0 };
  const { from, to } = windowOf(own);
  const leftMs = to - Math.max(from, refundAt.getTime());
  if (leftMs <= 0) return { leftMs: 0, moved: 0, plans: 0 };
  // The refunded order's own rows start before its end, so "starts at or after its end" never takes them.
  const later = await client.entitlement.findMany({ where: { userId: order.userId, planCode: order.planCode, revokedAt: null, validFrom: { gte: new Date(to) } }, select: { id: true, validFrom: true, validTo: true } });
  // The rows of one plan share a start and an end: one write for each window.
  const windows = new Map<string, { from: Date; to: Date; ids: string[] }>();
  for (const r of later) {
    const key = `${r.validFrom.getTime()}:${r.validTo.getTime()}`;
    const w = windows.get(key) ?? { from: r.validFrom, to: r.validTo, ids: [] };
    w.ids.push(r.id);
    windows.set(key, w);
  }
  let moved = 0;
  let plans = 0;
  for (const w of windows.values()) {
    const { count } = await client.entitlement.updateMany({ where: { id: { in: w.ids }, revokedAt: null }, data: { validFrom: new Date(w.from.getTime() - leftMs), validTo: new Date(w.to.getTime() - leftMs) } });
    moved += count;
    if (count > 0) plans += 1;
  }
  return { leftMs, moved, plans };
}

/**
 * A REFUND THAT DID NOT HAPPEN (the gateway refused it, or reported later that it failed), under the holder's lock:
 * the order's rows the refund ended at `revokedAt` open again, found by that instant as restorePassEntitlements finds
 * them. A Student or Teacher purchase is put where the holder's latest unrevoked plan of that kind ends, running or
 * still waiting, or at `now` where none is still to end, for the time it had left at the refund (the time the plans
 * behind it moved up by), its start and its end written anew: clearing the revoke alone would lay it over what moved
 * up (decision 0012 point 30). That end comes from one read of the holder's unrevoked rows of the plan still to end,
 * the rows planHeldUntil reads, which also gives how many plans stand before the purchase. An Expert purchase opens
 * again as it was (point 16). Answers how many rows opened and `behind`, how many of the holder's plans of that kind
 * the purchase was put back behind (a running one counted; rows that share a start and an end are one plan), or null
 * where nothing was placed anew: an Expert purchase, no row of that instant, or no time left.
 */
export async function putBackPassEntitlements(order: { id: string; userId: string; planCode: string }, revokedAt: Date, now: Date, client: EntitlementClient): Promise<{ opened: number; behind: number | null }> {
  if (!MOVES_UP.includes(order.planCode)) return { opened: await restorePassEntitlements(order.id, revokedAt, client), behind: null };
  const own = await client.entitlement.findMany({ where: { orderId: order.id, source: "ORDER", revokedAt }, select: { validFrom: true, validTo: true } });
  if (own.length === 0) return { opened: 0, behind: null };
  const { from, to } = windowOf(own);
  const leftMs = to - Math.max(from, revokedAt.getTime());
  if (leftMs <= 0) return { opened: await restorePassEntitlements(order.id, revokedAt, client), behind: null };
  // One read for the start and the count: the holder's unrevoked rows of that plan still to end. The purchase's own
  // rows are revoked at this point, so none of them is among these.
  const ahead = await client.entitlement.findMany({ where: { userId: order.userId, planCode: order.planCode, revokedAt: null, validTo: { gt: now } }, select: { validFrom: true, validTo: true } });
  const start = ahead.length > 0 ? new Date(Math.max(...ahead.map((r) => r.validTo.getTime()))) : now;
  const behind = new Set(ahead.map((r) => `${r.validFrom.getTime()}:${r.validTo.getTime()}`)).size;
  const { count } = await client.entitlement.updateMany({ where: { orderId: order.id, source: "ORDER", revokedAt }, data: { revokedAt: null, revokedByUserId: null, validFrom: start, validTo: new Date(start.getTime() + leftMs) } });
  return { opened: count, behind };
}

/** The window each order opened, for the order lists: the earliest start and the latest end of its rows. */
export async function passWindows(orderIds: string[]): Promise<Map<string, { validFrom: Date; validTo: Date }>> {
  const out = new Map<string, { validFrom: Date; validTo: Date }>();
  if (orderIds.length === 0) return out;
  const rows = await db.entitlement.groupBy({ by: ["orderId"], where: { orderId: { in: orderIds }, source: "ORDER" }, _min: { validFrom: true }, _max: { validTo: true } });
  for (const r of rows) if (r.orderId && r._min.validFrom && r._max.validTo) out.set(r.orderId, { validFrom: r._min.validFrom, validTo: r._max.validTo });
  return out;
}

/** Each person's latest running window per plan that ends between `from` and `to` (the pass:expiring job's read). */
export async function windowsEndingBetween(from: Date, to: Date, scope: { userIds?: string[] } = {}): Promise<{ userId: string; plan: PlanCode; validTo: Date }[]> {
  const rows = await db.entitlement.groupBy({
    by: ["userId", "planCode"],
    where: { revokedAt: null, validTo: { gt: from }, planCode: { not: null }, ...(scope.userIds ? { userId: { in: scope.userIds } } : {}) },
    _max: { validTo: true },
  });
  return rows
    .filter((r): r is typeof r & { planCode: PlanCode } => Boolean(r.planCode && isPlan(r.planCode) && r._max.validTo && r._max.validTo <= to))
    .map((r) => ({ userId: r.userId, plan: r.planCode, validTo: r._max.validTo! }));
}
// end plans-pay
