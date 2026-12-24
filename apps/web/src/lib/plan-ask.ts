import "server-only";
import { isCollegeKind, PLAN_FEATURES, PREMIUM_PLANS, type OperatorPersonPlanAnswer, type OperatorPersonPlanBody, type PlanCode, type PlanMove, type PremiumPlan } from "@edulink/contracts";
import { formatPaise, type Locale } from "@edulink/i18n";
import type { Translate } from "@/lib/i18n/dictionary";
import { db } from "./db";
import { FEATURE_META } from "./feature-meta";
import { AccessError } from "./access-error";
import { PlanChangedMeanwhile, SCHOOL_PRICE_REFUSALS, setPersonPlan, type PlanChange } from "./person-plans";
import { featuresOn } from "./platform-features";
import { planSale } from "./pass-orders";
import type { ActiveContext } from "./session";

/**
 * ASKING FOR A PLAN (the coordinating session's C4 point 4 and C4c point 1 of 21 November 2026, read with decision 0012).
 *
 * A plan's "Asked for" switch decides whether its features need the plan: from the moment the Student or Teacher plan is
 * asked for, its features are shut for everyone in that role who holds no plan of their own, at every school, since no
 * school's premium covers anyone (decision 0012, decision 1); ceasing to ask opens them to everyone again. So the switch
 * answers, before it moves (`preview`), what its confirmation must say, at how many schools the plan can lock someone
 * among it, and the console words that in the operator's language (askConfirmation). Moving it tells no office and words
 * nothing of a school's bill: no school pays for premium (decision 0012, decision 1), and the bill is the school's
 * subscription alone (point 27). The plan's row is still written by person-plans.ts alone, compared and set in one transaction with
 * its audit row. `scope` is for the suites, which never move the Student or Teacher switch (C4c point 1).
 */
const isPremiumPlan = (code: string): code is PremiumPlan => (PREMIUM_PLANS as readonly string[]).includes(code);

/** Refused by name: the row moved meanwhile, or our new price would break a school's setting for the plan, naming the schools (decision 0012, point 18). */
export type PlanAskRefusal = { ok: false; errorKey: "plans.changedMeanwhile" | (typeof SCHOOL_PRICE_REFUSALS)[number]; errorVars?: Record<string, string | number> };

/**
 * How many live schools, test fixtures included, the Student or the Teacher plan can lock someone at once it is asked
 * for: every kind for the Student plan; for the Teacher plan never a college, whose staff no plan locks. Read before the
 * switch moves, for its confirmation; no school is left out for its premium (decision 0012, decision 1).
 */
async function schoolsItLocks(plan: PremiumPlan, scope?: { schoolIds: string[] }): Promise<number> {
  const schools = await db.school.findMany({ where: { removedAt: null, ...(scope ? { id: { in: scope.schoolIds } } : {}) }, select: { kind: true } });
  return schools.filter((s) => plan === "STUDENT" || !isCollegeKind(s.kind)).length;
}

export async function changePersonPlan(ctx: ActiveContext, body: OperatorPersonPlanBody, scope?: { schoolIds: string[] }): Promise<OperatorPersonPlanAnswer | PlanAskRefusal> {
  const { preview = false, ...change } = body;
  try {
    const before = await setPersonPlan(ctx, change as PlanChange, { preview: true, scope });
    const moves = change.active !== undefined && change.active !== before.plan.active;
    const schools = moves && isPremiumPlan(change.code) ? await schoolsItLocks(change.code, scope) : null;
    const move: PlanMove | null = moves ? { holders: before.plan.entitledNow, ...(await planSale(change.code)), schools } : null;
    if (preview) return { preview: true, plan: before.plan, changed: before.changed, move };
    // The save carries the switch as the preview read it (the body's own `expect` where it sent one), so a row another operator
    // moved between the two reads is refused by name and never written untold, in either direction (the check, point 3). A
    // body with no switch sends none.
    const save = (change.active !== undefined ? { ...change, expect: change.expect ?? { active: before.plan.active } } : change) as PlanChange;
    const set = await setPersonPlan(ctx, save, { scope });
    return { preview: false, plan: set.plan, changed: set.changed, move };
  } catch (error) {
    if (error instanceof PlanChangedMeanwhile) return { ok: false, errorKey: "plans.changedMeanwhile" };
    // Our price breaking a school's setting: the schools named carried through to the console and the phone (decision 0012, point 18).
    if (error instanceof AccessError && (SCHOOL_PRICE_REFUSALS as readonly string[]).includes(error.key)) return { ok: false, errorKey: error.key as (typeof SCHOOL_PRICE_REFUSALS)[number], errorVars: error.vars };
    throw error;
  }
}

/**
 * The confirmation the console shows before a plan's switch moves (C4 point 4; rule 12: the server's sentence), in the
 * operator's language. Set to "Asked for": who loses the features (named, those switched on) and at how many schools,
 * how many hold the plan, and whether the plan can be bought ("Nobody can buy this plan yet: payment is not set up.", or
 * where it is sold and at what price: the Student and the Teacher plans each in a sentence of its own, sold only at a
 * school where its holders may enroll, with that school's discount or at its own price where it has one, else at ours,
 * and for the Student plan a pupil under eighteen asking a guardian once the sale to pupils under eighteen is opened; the
 * Expert plan at ours). Set back: the features open to everyone in that role, and the plan off sale with a plan held
 * running to its end. The Expert plan: the lock and the sale alone.
 */
export async function askConfirmation(t: Translate, plan: PlanCode, active: boolean, answer: { move: PlanMove | null }, locale: Locale): Promise<string> {
  const on = await featuresOn();
  const named = PLAN_FEATURES[plan].filter((f) => on.includes(f)).map((f) => t(FEATURE_META[f].nameKey));
  const features = named.join(", ");
  // None of the plan's features switched on yet: said plainly, nobody losing anything today (the coordinating session's walk
  // of 22 November 2026; "each student loses no feature switched on yet" did not parse). Where some are on, they are named.
  const none = named.length === 0;
  const lines: string[] = [];
  const schools = answer.move?.schools ?? null;
  if (active) {
    if (plan === "EXPERT") lines.push(none ? t("plans.askOthersExpertNone") : t("plans.askOthersExpert", { features }));
    else if (schools !== null) {
      if (none) lines.push(t(plan === "STUDENT" ? "plans.askOthersStudentNone" : "plans.askOthersTeacherNone", { count: schools }));
      else lines.push(t(plan === "STUDENT" ? "plans.askOthersStudent" : "plans.askOthersTeacher", { count: schools, features }));
    }
    if (answer.move) lines.push(t("plans.askHolders", { count: answer.move.holders }));
    const sale = answer.move;
    if (!sale?.onSale || !sale.price) lines.push(t("plans.askNotOnSale"));
    else {
      const prices = { monthly: formatPaise(sale.price.monthlyPaise, locale), yearly: formatPaise(sale.price.yearlyPaise, locale) };
      lines.push(t(plan === "STUDENT" ? "plans.askOnSaleStudent" : plan === "TEACHER" ? "plans.askOnSaleTeacher" : "plans.askOnSale", prices));
    }
  } else {
    lines.push(none ? t("plans.ceaseOpenNone") : t(plan === "STUDENT" ? "plans.ceaseOpenStudent" : plan === "TEACHER" ? "plans.ceaseOpenTeacher" : "plans.ceaseOpenExpert", { features }));
    lines.push(t("plans.ceaseOffSale"));
  }
  return lines.join(" ");
}
