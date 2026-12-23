/**
 * A SCHOOL RESTORED WHILE A PLAN SETTING OF ITS OWN NO LONGER STANDS AGAINST OUR PRICE (decision 0012, point 18 and
 * invariant 5; the owner's ruling of 5 December 2026, "Give it our price"): src/lib/school-terms.ts
 * takeOffPlanPricesAtRestore, which src/lib/superuser.ts restoreSchool calls, the restore door and the console's action.
 *
 * At a restore each of the school's settings, a college's Teacher columns among them, is judged against our prices,
 * and one that no longer stands is taken off whole, so that the school has our price for that plan, whatever it meets:
 * an own price above ours in one period or both, a discount that would leave under ₹1, or a setting held while a period
 * of ours is at ₹0. A setting that stands is left as it is, and so is every switch. One row in the operator's log holds
 * the settings taken off, and the restore's own row names their plans; the answer names them, at a college the Student
 * plan alone, and leaves the field out where none was. The plans' lock is held in tests/school-plans-open.test.ts.
 *
 * Our Student and Teacher prices are the suite's seam alone (setOurPlanPricesForTests): no suite saves them. As the
 * database's owner (tests/setup.ts), the operator signed in through a minted session. ZZ schools and an operator of the
 * suite's own, removed after, scoped to them.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies } from "../tests/stubs/next-headers";
import { readSchoolPlansOpen, setOurPlanPricesForTests, takeOffPlanPricesAtRestore } from "@/lib/school-terms";
import { AccessError } from "@/lib/access-error";
import { removeSchool, restoreSchool } from "@/lib/superuser";
import { restoreSchoolAction } from "@/app/root/actions";
import { POST as restorePost } from "@/app/api/v1/operator/schools/[schoolId]/restore/route";
import { translator } from "@/lib/i18n/dictionary";
import { OUR_PLAN_PRICE, type PlanPrice } from "@edulink/contracts";

// A suite has no request for Next to revalidate in; the house stub (as tests/subscription-correction-action.test.ts).
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const db = new PrismaClient();
const STAMP = Date.now();
const PREFIX = `ZZ RestorePrice ${STAMP}`;
const OURS = { STUDENT: { monthPaise: 9_900, yearPaise: 99_900 }, TEACHER: { monthPaise: 19_900, yearPaise: 199_900 } };
/** Ours lowered below the schools' own prices in both periods: ₹80 and ₹800 for the Student plan, ₹180 and ₹1,800 for the Teacher plan. */
const LOWERED = { STUDENT: { monthPaise: 8_000, yearPaise: 80_000 }, TEACHER: { monthPaise: 18_000, yearPaise: 180_000 } };
const t = translator("en");
const schools: string[] = [];
let operatorId = "";

const own = (monthPaise: number, yearPaise: number): PlanPrice => ({ discountBps: null, monthPaise, yearPaise });
const discount = (discountBps: number): PlanPrice => ({ discountBps, monthPaise: null, yearPaise: null });
const studentColumns = (p: PlanPrice) => ({ studentPlanDiscountBps: p.discountBps, studentPlanMonthPaise: p.monthPaise, studentPlanYearPaise: p.yearPaise });
const teacherColumns = (p: PlanPrice) => ({ teacherPlanDiscountBps: p.discountBps, teacherPlanMonthPaise: p.monthPaise, teacherPlanYearPaise: p.yearPaise });

async function asOperator(): Promise<ActiveContext> {
  __resetCookies();
  await createSession(operatorId);
  return (await getSession())!;
}

/** A ZZ school of the suite's own, its settings and switches written as a save would leave them. */
async function school(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const code = `ZR${String(STAMP).slice(-6)}${String(schools.length).padStart(2, "0")}`;
  const row = await db.school.create({ data: { name: `${PREFIX} ${tag}`, slug: `zz-rsprice-${tag.toLowerCase()}-${STAMP}`, code, contactEmail: `zz-rsprice-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, ...data }, select: { id: true } });
  schools.push(row.id);
  return row.id;
}

/** The school's two settings and two switches, and whether it is removed. */
async function standing(schoolId: string) {
  const s = await db.school.findUniqueOrThrow({
    where: { id: schoolId },
    select: { removedAt: true, studentPlanOpen: true, teacherPlanOpen: true, studentPlanDiscountBps: true, studentPlanMonthPaise: true, studentPlanYearPaise: true, teacherPlanDiscountBps: true, teacherPlanMonthPaise: true, teacherPlanYearPaise: true },
  });
  return {
    removed: s.removedAt !== null,
    students: s.studentPlanOpen,
    teachers: s.teacherPlanOpen,
    studentPrice: { discountBps: s.studentPlanDiscountBps, monthPaise: s.studentPlanMonthPaise, yearPaise: s.studentPlanYearPaise },
    teacherPrice: { discountBps: s.teacherPlanDiscountBps, monthPaise: s.teacherPlanMonthPaise, yearPaise: s.teacherPlanYearPaise },
  };
}

/** The operator's log rows of one action for a school, oldest first, each its meta as written. */
async function logged(schoolId: string, action: "superuser.school.planPrice" | "superuser.school.restore"): Promise<Record<string, unknown>[]> {
  const rows = await db.auditLog.findMany({ where: { schoolId: null, action, targetId: schoolId }, select: { meta: true }, orderBy: { createdAt: "asc" } });
  return rows.map((row) => JSON.parse(row.meta) as Record<string, unknown>);
}

/** The school removed, and our prices then moved as the case says. */
async function removedThenOursMoved(op: ActiveContext, schoolId: string, ours: Partial<typeof OURS>): Promise<void> {
  expect(await removeSchool(op, schoolId)).toEqual({ ok: true });
  setOurPlanPricesForTests({ ...OURS, ...ours });
}

beforeAll(async () => {
  operatorId = (await db.user.create({ data: { name: `${PREFIX} Operator`, email: `zz-rsprice-operator-${STAMP}@test.invalid`, isSuperuser: true, isTestFixture: true }, select: { id: true } })).id;
});

beforeEach(() => setOurPlanPricesForTests(OURS));

// The suite's rows are removed first, and the seam is put back whatever they meet, so that no fault in either leaves
// the other undone.
afterAll(async () => {
  try {
    __resetCookies();
    await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: operatorId }, { targetId: { in: schools } }, { schoolId: { in: schools } }] } });
    await db.session.deleteMany({ where: { userId: operatorId } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
    await db.user.deleteMany({ where: { id: operatorId } });
    await db.$disconnect();
  } finally {
    setOurPlanPricesForTests(null);
  }
});

describe("a restore judges the school's settings against our prices, and takes off one that no longer stands", () => {
  it("an own Student price above ours in both periods is taken off, so that the school has our Student price; its Teacher setting, which stands, and its two switches are as they were; the answer, the price row and the restore's row name the Student plan", async () => {
    const op = await asOperator();
    const id = await school("Above", { studentPlanOpen: true, teacherPlanOpen: true, ...studentColumns(own(9_000, 90_000)), ...teacherColumns(discount(1000)) });
    await removedThenOursMoved(op, id, { STUDENT: LOWERED.STUDENT });
    expect(await restoreSchool(op, id)).toEqual({ ok: true, planPricesReset: ["STUDENT"] });
    expect(await standing(id)).toEqual({ removed: false, students: true, teachers: true, studentPrice: OUR_PLAN_PRICE, teacherPrice: discount(1000) });
    expect(await logged(id, "superuser.school.planPrice")).toEqual([
      { schoolId: id, name: `${PREFIX} Above`, STUDENT: { before: own(9_000, 90_000), after: OUR_PLAN_PRICE, refusal: "ownAboveOurs" }, reason: null, atRestore: true },
    ]);
    expect(await logged(id, "superuser.school.restore")).toEqual([expect.objectContaining({ planPricesReset: ["STUDENT"] })]);
    // The operator's log alone: the school's own log holds nothing of its price.
    expect(await db.auditLog.count({ where: { schoolId: id, action: "superuser.school.planPrice" } })).toBe(0);
  });

  it("an own price above ours in one period only is taken off whole: both its prices are then ours, its year's among them, which rises; the price row holds the setting as it stood with the refusal ownAboveOurs", async () => {
    const op = await asOperator();
    // ₹95 a month and ₹900 a year; ours then ₹90 a month, below its month, and ₹999 a year, above its year.
    const id = await school("OnePeriod", studentColumns(own(9_500, 90_000)));
    await removedThenOursMoved(op, id, { STUDENT: { monthPaise: 9_000, yearPaise: 99_900 } });
    expect(await restoreSchool(op, id)).toEqual({ ok: true, planPricesReset: ["STUDENT"] });
    expect((await standing(id)).studentPrice).toEqual(OUR_PLAN_PRICE);
    expect(await readSchoolPlansOpen(op, id)).toMatchObject({ studentPrice: { setting: OUR_PLAN_PRICE, monthPaise: 9_000, yearPaise: 99_900 } });
    expect(await logged(id, "superuser.school.planPrice")).toEqual([expect.objectContaining({ STUDENT: { before: own(9_500, 90_000), after: OUR_PLAN_PRICE, refusal: "ownAboveOurs" } })]);
  });

  it("a discount that would leave under ₹1 is taken off the same way: its setting none, the answer naming the plan, and the price row holding the setting as it stood with the refusal underOneRupee", async () => {
    const op = await asOperator();
    // 99 % off ours; ours then ₹49 a month, of which 1 % is under ₹1.
    const id = await school("UnderOne", teacherColumns(discount(9900)));
    await removedThenOursMoved(op, id, { TEACHER: { monthPaise: 4_900, yearPaise: 49_900 } });
    expect(await restoreSchool(op, id)).toEqual({ ok: true, planPricesReset: ["TEACHER"] });
    expect((await standing(id)).teacherPrice).toEqual(OUR_PLAN_PRICE);
    expect(await logged(id, "superuser.school.planPrice")).toEqual([expect.objectContaining({ TEACHER: { before: discount(9900), after: OUR_PLAN_PRICE, refusal: "underOneRupee" } })]);
  });

  it("a setting held while a period of ours is at ₹0 is taken off the same way: its setting none, the answer naming the plan, and the price row holding the setting as it stood with the refusal oursHasNoPrice", async () => {
    const op = await asOperator();
    const id = await school("OursZero", studentColumns(discount(1000)));
    await removedThenOursMoved(op, id, { STUDENT: { monthPaise: 0, yearPaise: 99_900 } });
    expect(await restoreSchool(op, id)).toEqual({ ok: true, planPricesReset: ["STUDENT"] });
    expect((await standing(id)).studentPrice).toEqual(OUR_PLAN_PRICE);
    expect(await logged(id, "superuser.school.planPrice")).toEqual([expect.objectContaining({ STUDENT: { before: discount(1000), after: OUR_PLAN_PRICE, refusal: "oursHasNoPrice" } })]);
  });
});

describe("at a college", () => {
  it("a college's own Student price and its own Teacher columns, each above ours in both periods, are both taken off and both stand in the price row and the restore's row, and the answer names the Student plan alone", async () => {
    const op = await asOperator();
    // Teacher columns a college cannot have, put there as tests/school-plans-open.test.ts puts them.
    const id = await school("CollegeBoth", { kind: "COLLEGE", ...studentColumns(own(9_000, 90_000)), ...teacherColumns(own(19_000, 190_000)) });
    await removedThenOursMoved(op, id, LOWERED);
    expect(await restoreSchool(op, id)).toEqual({ ok: true, planPricesReset: ["STUDENT"] });
    expect(await standing(id)).toMatchObject({ studentPrice: OUR_PLAN_PRICE, teacherPrice: OUR_PLAN_PRICE });
    expect(await logged(id, "superuser.school.planPrice")).toEqual([
      expect.objectContaining({
        STUDENT: { before: own(9_000, 90_000), after: OUR_PLAN_PRICE, refusal: "ownAboveOurs" },
        TEACHER: { before: own(19_000, 190_000), after: OUR_PLAN_PRICE, refusal: "ownAboveOurs" },
      }),
    ]);
    expect(await logged(id, "superuser.school.restore")).toEqual([expect.objectContaining({ planPricesReset: ["STUDENT", "TEACHER"] })]);
  });

  it("a college whose Teacher columns hold a setting that stands keeps it", async () => {
    const op = await asOperator();
    const id = await school("CollegeKeeps", { kind: "COLLEGE", ...teacherColumns(discount(1000)) });
    await removedThenOursMoved(op, id, {});
    expect(await restoreSchool(op, id)).toEqual({ ok: true });
    expect((await standing(id)).teacherPrice).toEqual(discount(1000));
    expect(await logged(id, "superuser.school.planPrice")).toEqual([]);
  });

  it("a college whose only setting that no longer stands is its Teacher one: taken off and in the price row, and the answer as after a restore that took none off", async () => {
    const op = await asOperator();
    const id = await school("CollegeTeacher", { kind: "COLLEGE", ...teacherColumns(own(19_000, 190_000)) });
    await removedThenOursMoved(op, id, { TEACHER: LOWERED.TEACHER });
    expect(await restoreSchool(op, id)).toEqual({ ok: true });
    expect((await standing(id)).teacherPrice).toEqual(OUR_PLAN_PRICE);
    expect(await logged(id, "superuser.school.planPrice")).toEqual([expect.objectContaining({ TEACHER: { before: own(19_000, 190_000), after: OUR_PLAN_PRICE, refusal: "ownAboveOurs" } })]);
    expect(await logged(id, "superuser.school.restore")).toEqual([expect.objectContaining({ planPricesReset: ["TEACHER"] })]);
  });
});

describe("a restore that takes nothing off, and a restore met by another", () => {
  it("a school whose settings both stand, and a school that holds none, are restored as before: the answer names no plan, and no price row is written", async () => {
    const op = await asOperator();
    const stands = await school("Stands", { studentPlanOpen: true, ...studentColumns(own(9_000, 90_000)), ...teacherColumns(discount(1000)) });
    const none = await school("NoSetting");
    for (const id of [stands, none]) {
      expect(await removeSchool(op, id)).toEqual({ ok: true });
      expect(await restoreSchool(op, id)).toEqual({ ok: true });
      expect(await logged(id, "superuser.school.planPrice")).toEqual([]);
      expect(await logged(id, "superuser.school.restore")).toEqual([expect.not.objectContaining({ planPricesReset: expect.anything() })]);
    }
    expect(await standing(stands)).toEqual({ removed: false, students: true, teachers: false, studentPrice: own(9_000, 90_000), teacherPrice: discount(1000) });
    expect(await standing(none)).toEqual({ removed: false, students: false, teachers: false, studentPrice: OUR_PLAN_PRICE, teacherPrice: OUR_PLAN_PRICE });
  });

  it("a restore run a second time is refused, the school not being removed, and writes no second price row", async () => {
    const op = await asOperator();
    const id = await school("Again", studentColumns(own(9_000, 90_000)));
    await removedThenOursMoved(op, id, { STUDENT: LOWERED.STUDENT });
    expect((await restoreSchool(op, id)).ok).toBe(true);
    const priceRows = (await logged(id, "superuser.school.planPrice")).length;
    expect(await restoreSchool(op, id)).toEqual({ ok: false, errorKey: "root.schoolNotRemoved" });
    expect(await logged(id, "superuser.school.planPrice")).toHaveLength(priceRows);
    expect(await logged(id, "superuser.school.restore")).toHaveLength(1);
  });

  it("two restores of one school at once leave it restored once: one answer ok, the other that the school is not removed, and one restore row", async () => {
    const op = await asOperator();
    const id = await school("TwoAtOnce");
    expect(await removeSchool(op, id)).toEqual({ ok: true });
    const answers = await Promise.all([restoreSchool(op, id), restoreSchool(op, id)]);
    expect(answers).toEqual(expect.arrayContaining([{ ok: true }, { ok: false, errorKey: "root.schoolNotRemoved" }]));
    expect((await standing(id)).removed).toBe(false);
    expect(await logged(id, "superuser.school.restore")).toHaveLength(1);
  });
});

describe("the door and the console", () => {
  it("the restore door's answer names the plans whose setting was taken off, and leaves the field out where none was", async () => {
    const op = await asOperator();
    const priced = await school("DoorPriced", studentColumns(own(9_000, 90_000)));
    const plain = await school("DoorPlain");
    for (const id of [priced, plain]) expect(await removeSchool(op, id)).toEqual({ ok: true });
    setOurPlanPricesForTests({ ...OURS, STUDENT: LOWERED.STUDENT });
    const post = (id: string) => restorePost(new Request(`http://localhost/api/v1/operator/schools/${id}/restore`, { method: "POST" }), { params: Promise.resolve({ schoolId: id }) });
    const named = await post(priced);
    expect(named.status).toBe(200);
    expect(await named.json()).toEqual({ ok: true, planPricesReset: ["STUDENT"] });
    const none = await post(plain);
    expect(none.status).toBe(200);
    expect(await none.json()).toEqual({ ok: true });
  });

  it("the console's action answers, after a restore that took a setting off, the sentence naming the plan or plans, and after one that took none off, no sentence", async () => {
    const op = await asOperator();
    const student = await school("ActStudent", studentColumns(own(9_000, 90_000)));
    const teacher = await school("ActTeacher", teacherColumns(own(19_000, 190_000)));
    const both = await school("ActBoth", { ...studentColumns(own(9_000, 90_000)), ...teacherColumns(own(19_000, 190_000)) });
    const college = await school("ActCollege", { kind: "COLLEGE", ...teacherColumns(own(19_000, 190_000)) });
    const none = await school("ActNone", studentColumns(discount(1000)));
    for (const id of [student, teacher, both, college, none]) expect(await removeSchool(op, id)).toEqual({ ok: true });
    setOurPlanPricesForTests(LOWERED);
    expect(await restoreSchoolAction(student)).toEqual({ ok: true, notice: t("root.restoredPlanPriceStudent") });
    expect(await restoreSchoolAction(teacher)).toEqual({ ok: true, notice: t("root.restoredPlanPriceTeacher") });
    expect(await restoreSchoolAction(both)).toEqual({ ok: true, notice: t("root.restoredPlanPriceBoth") });
    // A college's Teacher setting taken off is in the operator's log alone: the console says what it says today.
    expect(await restoreSchoolAction(college)).toEqual({ ok: true });
    expect(await restoreSchoolAction(none)).toEqual({ ok: true });
  });
});

describe("the writer at a restore is the operator's alone (decision 0012, invariant 7)", () => {
  it("given a session that is not the operator's, it refuses before it reads or writes: the school's own Student price above ours stays, and no price row is written", async () => {
    const op = await asOperator();
    const id = await school("NotOperator", { studentPlanOpen: true, ...studentColumns(own(9_000, 90_000)) });
    await removedThenOursMoved(op, id, { STUDENT: LOWERED.STUDENT });
    const { removedAt } = await db.school.findUniqueOrThrow({ where: { id }, select: { removedAt: true } });
    // The operator's own session with its operator's mark taken off: the one field the check reads.
    const notOperator = { ...op, user: { ...op.user, isSuperuser: false } } as ActiveContext;
    await expect(takeOffPlanPricesAtRestore(db, notOperator, id, removedAt!)).rejects.toBeInstanceOf(AccessError);
    expect(await standing(id)).toMatchObject({ removed: true, studentPrice: own(9_000, 90_000) });
    expect(await logged(id, "superuser.school.planPrice")).toEqual([]);
  });
});
