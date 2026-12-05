/**
 * WHO MAY ENROLL AT A SCHOOL, AND ITS PRICE FOR EACH PLAN (decision 0012, decisions 2, 6 and 7 and points 13, 18 and 26;
 * R1.2; src/lib/school-terms.ts setSchoolPlansOpen and bulkPlansOpen, src/lib/person-plans.ts setPersonPlan).
 *
 * The switches are tied to nothing else; a college has no Teachers switch; every price refusal is named by the writer,
 * never answered by the database's CHECK; a save drawn before another is refused; a switch and a price go to the
 * operator's log alone, and nobody is told. Our plan prices are the platform's rows on the database the owner tests by
 * hand: no suite saves them. The writer reads ours from the suite's seam (setOurPlanPricesForTests), and setPersonPlan
 * is asked through its preview alone, which writes nothing, its schools limited to the suite's own by a scope.
 *
 * As the database's owner (tests/setup.ts), signed in through minted sessions as the subscriptions suite does. ZZ
 * schools and people of the suite's own, removed after.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies } from "../tests/stubs/next-headers";
import { bulkPlansOpen, setOurPlanPricesForTests, setSchoolPlansOpen } from "@/lib/school-terms";
import { setPersonPlan } from "@/lib/person-plans";
import { GET as plansOpenGet, PUT as plansOpenPut } from "@/app/api/v1/operator/schools/[schoolId]/plans-open/route";
import { POST as bulkPost } from "@/app/api/v1/operator/plans-open/bulk/route";
import { PUT as personPlansPut } from "@/app/api/v1/operator/person-plans/route";
import { OUR_PLAN_PRICE, type PlanPrice } from "@edulink/contracts";

const db = new PrismaClient();
const STAMP = Date.now();
const PREFIX = `ZZ PlansOpen ${STAMP}`;
const OURS = { STUDENT: { monthPaise: 9_900, yearPaise: 99_900 }, TEACHER: { monthPaise: 19_900, yearPaise: 199_900 } };
const ids: Record<string, string> = {};
const office: string[] = [];

const P = "http://localhost/api/v1";
const send = (method: "POST" | "PUT", path: string, body: unknown) => new Request(`${P}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = (schoolId: string) => ({ params: Promise.resolve({ schoolId }) });
const own = (monthPaise: number | null, yearPaise: number | null): PlanPrice => ({ discountBps: null, monthPaise, yearPaise });
const discount = (discountBps: number): PlanPrice => ({ discountBps, monthPaise: null, yearPaise: null });

async function asOperator(): Promise<ActiveContext> {
  __resetCookies();
  await createSession(ids.operator!);
  return (await getSession())!;
}

/** What the form reads before a save: the school's enrolment as it stands. */
async function expectOf(schoolId: string) {
  const s = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { studentPlanOpen: true, teacherPlanOpen: true, studentPlanDiscountBps: true, studentPlanMonthPaise: true, studentPlanYearPaise: true, teacherPlanDiscountBps: true, teacherPlanMonthPaise: true, teacherPlanYearPaise: true } });
  return {
    students: s.studentPlanOpen,
    teachers: s.teacherPlanOpen,
    studentPrice: { discountBps: s.studentPlanDiscountBps, monthPaise: s.studentPlanMonthPaise, yearPaise: s.studentPlanYearPaise },
    teacherPrice: { discountBps: s.teacherPlanDiscountBps, monthPaise: s.teacherPlanMonthPaise, yearPaise: s.teacherPlanYearPaise },
  };
}

async function school(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const suffix = `${STAMP}`.slice(-6) + tag.slice(0, 2).toUpperCase();
  const row = await db.school.create({ data: { name: `${PREFIX} ${tag}`, slug: `zz-plopen-${tag.toLowerCase()}-${STAMP}`, code: `ZE${suffix}`, contactEmail: `zz-plopen-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, ...data }, select: { id: true } });
  return row.id;
}

beforeAll(async () => {
  ids.operator = (await db.user.create({ data: { name: `${PREFIX} Operator`, email: `zz-plopen-operator-${STAMP}@test.invalid`, isSuperuser: true, isTestFixture: true }, select: { id: true } })).id;
  // Suspended, its terms not set: the switches are tied to neither.
  ids.plain = await school("Plain", { subscriptionStatus: "SUSPENDED", termsSetAt: null });
  ids.college = await school("College", { kind: "COLLEGE" });
  ids.priced = await school("Priced");
  ids.another = await school("Another");
  ids.teacher = (await db.user.create({ data: { name: `${PREFIX} Teacher`, email: `zz-plopen-teacher-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } })).id;
  await db.membership.create({ data: { userId: ids.teacher, schoolId: ids.plain, role: "TEACHER", status: "ACTIVE" } });
  for (const role of ["ADMIN", "PRINCIPAL"] as const) {
    const user = await db.user.create({ data: { name: `${PREFIX} Plain ${role}`, email: `zz-plopen-plain-${role.toLowerCase()}-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } });
    await db.membership.create({ data: { userId: user.id, schoolId: ids.plain, role, status: "ACTIVE" } });
    office.push(user.id);
  }
});

beforeEach(() => setOurPlanPricesForTests(OURS));

afterAll(async () => {
  setOurPlanPricesForTests(null);
  __resetCookies();
  const schools = [ids.plain, ids.college, ids.priced, ids.another].filter(Boolean) as string[];
  const people = [ids.operator, ids.teacher, ...office].filter(Boolean) as string[];
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, { targetId: { in: schools } }, { schoolId: { in: schools } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("the switches", () => {
  it("Students is switched on at a school that is Suspended and whose terms are not set: the operator's log gains one row with the reason, the school's log none, and nobody is told", async () => {
    await asOperator();
    const noticesBefore = await db.notification.count({ where: { userId: { in: office } } });
    const res = await plansOpenPut(send("PUT", `/operator/schools/${ids.plain}/plans-open`, { students: true, reason: "ZZ pilot", expect: await expectOf(ids.plain!) }), params(ids.plain!));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { plansOpen: { students: boolean } }).plansOpen.students).toBe(true);
    const operatorRows = await db.auditLog.findMany({ where: { schoolId: null, action: "superuser.school.plansOpen", targetId: ids.plain }, select: { meta: true } });
    expect(operatorRows).toHaveLength(1);
    expect(JSON.stringify(operatorRows[0]!.meta)).toContain("ZZ pilot");
    expect(await db.auditLog.count({ where: { schoolId: ids.plain } })).toBe(0);
    expect(await db.notification.count({ where: { userId: { in: office } } })).toBe(noticesBefore);
    const read = await plansOpenGet(new Request(`${P}/operator/schools/${ids.plain}/plans-open`), params(ids.plain!));
    expect(((await read.json()) as { students: boolean }).students).toBe(true);
  });

  it("Teachers at a college is refused by name; a bulk act over a school and a college changes the school and skips the college", async () => {
    const op = await asOperator();
    expect(await setSchoolPlansOpen(op, ids.college!, { teachers: true, expect: await expectOf(ids.college!) })).toEqual({ ok: false, errorKey: "root.teacherPlanOpenAtCollege" });
    expect(await setSchoolPlansOpen(op, ids.college!, { teacherPrice: discount(1000), expect: await expectOf(ids.college!) })).toEqual({ ok: false, errorKey: "root.planPriceTeacherAtCollege" });
    const res = await bulkPost(send("POST", "/operator/plans-open/bulk", { schoolIds: [ids.another, ids.college], action: "TEACHERS_ON", reason: "ZZ bulk" }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { changed: number; skipped: { schoolId: string }[] };
    expect(body.changed).toBe(1);
    expect(body.skipped.map((s) => s.schoolId)).toEqual([ids.college]);
    expect((await expectOf(ids.another!)).teachers).toBe(true);
    expect((await expectOf(ids.college!)).teachers).toBe(false);
    expect(await bulkPlansOpen(op, { schoolIds: [ids.another!], action: "TEACHERS_OFF", preview: true })).toEqual({ preview: true, changed: 1, skipped: [] });
    expect((await expectOf(ids.another!)).teachers).toBe(true);
  });

  it("a preview writes nothing and says, in plain words, who may then enroll, what the plan costs there and that nobody is told", async () => {
    await asOperator();
    const before = await expectOf(ids.another!);
    const logRows = () => db.auditLog.count({ where: { targetId: ids.another, action: { startsWith: "superuser.school.plan" } } });
    const rowsBefore = await logRows();
    const res = await plansOpenPut(send("PUT", `/operator/schools/${ids.another}/plans-open`, { students: true, preview: true, expect: before }), params(ids.another!));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { preview: boolean; changed: boolean; plansOpen: { students: boolean }; sentence: string };
    expect(body).toMatchObject({ preview: true, changed: true, plansOpen: { students: true } });
    expect(body.sentence).toContain(`${PREFIX} Another`);
    expect(body.sentence).toContain("Nobody is told.");
    expect(await expectOf(ids.another!)).toEqual(before);
    expect(await logRows()).toBe(rowsBefore);
  });

  it("is the operator's alone: a teacher is refused at the door and by the writer", async () => {
    __resetCookies();
    await createSession(ids.teacher!, { schoolId: ids.plain!, role: "TEACHER" });
    const teacher = (await getSession())!;
    expect((await plansOpenPut(send("PUT", `/operator/schools/${ids.plain}/plans-open`, { students: false, expect: await expectOf(ids.plain!) }), params(ids.plain!))).status).toBe(403);
    await expect(setSchoolPlansOpen(teacher, ids.plain!, { students: false, expect: await expectOf(ids.plain!) })).rejects.toBeTruthy();
    expect((await expectOf(ids.plain!)).students).toBe(true);
  });

  it("a save drawn before another save is refused as changed meanwhile, and writes nothing", async () => {
    const op = await asOperator();
    const drawn = await expectOf(ids.priced!);
    expect(await setSchoolPlansOpen(op, ids.priced!, { students: true, expect: drawn })).toMatchObject({ changed: true });
    const after = await expectOf(ids.priced!);
    expect(await setSchoolPlansOpen(op, ids.priced!, { studentPrice: discount(1000), expect: drawn })).toEqual({ ok: false, errorKey: "root.plansOpenChangedMeanwhile" });
    expect(await expectOf(ids.priced!)).toEqual(after);
  });
});

describe("a school's price for each plan, each refusal by name", () => {
  it("refuses a discount with own prices, 12.5 %, 0, 100 %, a monthly price alone and an own price above ours, writing nothing", async () => {
    const op = await asOperator();
    const before = await expectOf(ids.priced!);
    const refusals: string[] = [];
    for (const studentPrice of [{ discountBps: 1000, monthPaise: 5_000, yearPaise: 50_000 }, discount(1250), discount(0), discount(10_000), own(5_000, null), own(10_000, 99_900)]) {
      const r = await setSchoolPlansOpen(op, ids.priced!, { studentPrice, expect: before });
      refusals.push("ok" in r ? r.errorKey : "taken");
    }
    expect(refusals).toEqual(["root.planPriceDiscountWithOwn", "root.planPriceDiscountWholePercent", "root.planPriceDiscountWholePercent", "root.planPriceDiscountWholePercent", "root.planPriceOwnNeedsBoth", "root.planPriceOwnAboveOurs"]);
    expect(await expectOf(ids.priced!)).toEqual(before);
  });

  it("refuses a discount that leaves under ₹1 (ours ₹1 at 51 %), and takes ours ₹99 at 99 %", async () => {
    const op = await asOperator();
    setOurPlanPricesForTests({ ...OURS, STUDENT: { monthPaise: 100, yearPaise: 1_000 } });
    expect(await setSchoolPlansOpen(op, ids.priced!, { studentPrice: discount(5100), expect: await expectOf(ids.priced!) })).toEqual({ ok: false, errorKey: "root.planPriceUnderOneRupee" });
    setOurPlanPricesForTests(OURS);
    const rowsBefore = await db.auditLog.count({ where: { schoolId: null, action: "superuser.school.planPrice", targetId: ids.priced } });
    const taken = await setSchoolPlansOpen(op, ids.priced!, { studentPrice: discount(9900), reason: "ZZ price", expect: await expectOf(ids.priced!) });
    expect(taken).toMatchObject({ changed: true, plansOpen: { studentPrice: { setting: discount(9900), monthPaise: 100, yearPaise: 1_000 } } });
    // A price setting goes to the operator's log alone, with its reason.
    const priceRows = await db.auditLog.findMany({ where: { schoolId: null, action: "superuser.school.planPrice", targetId: ids.priced }, select: { meta: true } });
    expect(priceRows).toHaveLength(rowsBefore + 1);
    expect(JSON.stringify(priceRows.at(-1)!.meta)).toContain("ZZ price");
    expect(await db.auditLog.count({ where: { schoolId: ids.priced } })).toBe(0);
    expect(await setSchoolPlansOpen(op, ids.priced!, { studentPrice: OUR_PLAN_PRICE, expect: await expectOf(ids.priced!) })).toMatchObject({ changed: true });
  });
});

describe("our price may not break a school's setting (setPersonPlan, through its preview)", () => {
  const refusal = async (p: Promise<unknown>) => {
    try {
      await p;
      return "taken";
    } catch (e) {
      const err = e as { key?: string; vars?: Record<string, unknown> };
      return `${err.key ?? String(e)} ${String(err.vars?.schools ?? "")}`.trim();
    }
  };

  it("our price lowered below a school's own price is refused, naming the school; with that school's price lowered first, the preview takes it", async () => {
    const op = await asOperator();
    expect(await setSchoolPlansOpen(op, ids.another!, { studentPrice: own(9_000, 90_000), expect: await expectOf(ids.another!) })).toMatchObject({ changed: true });
    const scope = { schoolIds: [ids.plain!, ids.college!, ids.priced!, ids.another!] };
    expect(await refusal(setPersonPlan(op, { code: "STUDENT", pricePaise: 8_000, yearlyPricePaise: 80_000 }, { preview: true, scope }))).toBe(`plans.priceBelowSchoolOwn ${PREFIX} Another`);
    expect(await setSchoolPlansOpen(op, ids.another!, { studentPrice: own(7_000, 70_000), expect: await expectOf(ids.another!) })).toMatchObject({ changed: true });
    expect(await refusal(setPersonPlan(op, { code: "STUDENT", pricePaise: 8_000, yearlyPricePaise: 80_000 }, { preview: true, scope }))).toBe("taken");
  });

  it("our price lowered so that a school's 99 % leaves under ₹1 is refused, naming the school, and so is a period of ours at ₹0", async () => {
    const op = await asOperator();
    expect(await setSchoolPlansOpen(op, ids.another!, { teacherPrice: discount(9900), expect: await expectOf(ids.another!) })).toMatchObject({ changed: true });
    const scope = { schoolIds: [ids.another!] };
    expect(await refusal(setPersonPlan(op, { code: "TEACHER", pricePaise: 4_900, yearlyPricePaise: 49_900 }, { preview: true, scope }))).toBe(`plans.priceSchoolDiscountUnderOne ${PREFIX} Another`);
    expect(await refusal(setPersonPlan(op, { code: "TEACHER", pricePaise: 0, yearlyPricePaise: 199_900 }, { preview: true, scope }))).toBe(`plans.priceZeroWithSchoolSetting ${PREFIX} Another`);
  });

  it("at the door, the refusal carries the school's name in the caller's words", async () => {
    await asOperator();
    const res = await personPlansPut(send("PUT", "/operator/person-plans", { code: "TEACHER", pricePaise: 4_900, yearlyPricePaise: 49_900, preview: true }));
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toContain(`${PREFIX} Another`);
  });
});
