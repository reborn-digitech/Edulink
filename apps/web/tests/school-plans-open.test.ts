/**
 * WHO MAY ENROLL AT A SCHOOL, AND ITS PRICE FOR EACH PLAN (decision 0012, decisions 2, 6 and 7 and points 13, 18 and 26;
 * src/lib/school-terms.ts setSchoolPlansOpen, bulkPlansOpen and takeOffPlanPricesAtRestore, src/lib/person-plans.ts
 * setPersonPlan, src/lib/superuser.ts restoreSchool).
 *
 * The switches are tied to nothing else; a college has no Teachers switch; every price refusal is named by the writer,
 * never answered by the database's CHECK; a save drawn before another is refused; a switch and a price go to the
 * operator's log alone, and nobody is told; what the read door answers is what a save is compared with, at a college
 * too; a school's price is judged again under the plan's lock (src/lib/plan-price-lock.ts), against our price as it
 * then stands, and the save's answer is drawn with that price; so is a removed school's at its restore (its other
 * cases are in tests/restore-plan-price.test.ts).
 * A school removed from the server is left out of the refusal of a change to our price, and is not named in it.
 * A save that sends back what its preview showed a person pays there is judged against it, for each plan open once
 * saved, under both plans' locks.
 * Our Student and Teacher prices are the platform's own rows: no suite saves them. The writer
 * reads ours from the suite's seam (setOurPlanPricesForTests), and setPersonPlan is asked through its preview alone,
 * which writes nothing, its schools limited to the suite's own by a scope.
 * A price setting sent as it stands is not judged again, and the refusal of a period of ours at ₹0 is worded for one
 * school and for more.
 *
 * As the database's owner (tests/setup.ts), signed in through minted sessions as the subscriptions suite does. ZZ
 * schools and people of the suite's own, removed after.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies } from "../tests/stubs/next-headers";
import { bulkPlansOpen, setOurPlanPricesForTests, setSchoolPlansOpen } from "@/lib/school-terms";
import { plansOpenAt, schoolForSale, setPersonPlan } from "@/lib/person-plans";
import { removeSchool, restoreSchool } from "@/lib/superuser";
import { changePersonPlan, type PlanAskRefusal } from "@/lib/plan-ask";
import { operatorRefused } from "@/lib/api-reads/operator-school";
import { GET as plansOpenGet, PUT as plansOpenPut } from "@/app/api/v1/operator/schools/[schoolId]/plans-open/route";
import { POST as bulkPost } from "@/app/api/v1/operator/plans-open/bulk/route";
import { OUR_PLAN_PRICE, type PlanPrice } from "@edulink/contracts";
import { formatPaise } from "@edulink/i18n";

const db = new PrismaClient();
const STAMP = Date.now();
const PREFIX = `ZZ PlansOpen ${STAMP}`;
const OURS = { STUDENT: { monthPaise: 9_900, yearPaise: 99_900 }, TEACHER: { monthPaise: 19_900, yearPaise: 199_900 } };
const ids: Record<string, string> = {};
const office: string[] = [];
const bulkOffice: string[] = [];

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

/**
 * How many sessions wait for a plan's price lock (lockPlanPrices takes pg_advisory_xact_lock on hashtext of
 * "plan-price:<plan>", one bigint key), read again every 50 ms until one does or five seconds pass. In this database
 * alone: pg_locks lists every database of the server, and a session waiting for the same key in another one would
 * be counted as this suite's.
 */
async function waitersOnPlanLock(plan: "STUDENT" | "TEACHER"): Promise<number> {
  for (let i = 0; i < 100; i += 1) {
    const [row] = await db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM pg_locks l
      WHERE l.locktype = 'advisory' AND NOT l.granted AND l.objsubid = 1
        AND ((l.classid::bigint << 32) | l.objid::bigint) = hashtext(${`plan-price:${plan}`})::bigint
        AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
    const n = Number(row?.n ?? 0);
    if (n > 0) return n;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return 0;
}

/**
 * A transaction of the case's own holding the Student plan's lock, as a save of our Student price holds it, until the
 * case lets it commit. `first` runs in that transaction before the lock is asked for. A holder that ends before it has
 * the lock fails the case at once, with its own error where it has one: waiting for it alone would stall the case to
 * its time limit. A case lets go and then waits with `settled()`, which never throws, so that a holder's failure
 * cannot hide the expectation that failed.
 */
async function holdStudentLock(first: () => Promise<void> = async () => undefined): Promise<{ release: () => void; settled: () => Promise<void> }> {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  let held: () => void = () => undefined;
  const holding = new Promise<void>((resolve) => (held = resolve));
  const done = db.$transaction(
    async (tx) => {
      await first();
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${"plan-price:STUDENT"}))`;
      held();
      await released;
    },
    { maxWait: 10_000, timeout: 30_000 },
  );
  await Promise.race([
    holding,
    done.then(() => {
      throw new Error("the holder ended before taking the lock");
    }),
  ]);
  return {
    release,
    settled: () =>
      done.then(
        () => undefined,
        () => undefined,
      ),
  };
}

/** What a person pays there for each plan, read from an enrolment as answered: what a switch's save sends back. */
function shownOf(view: { studentPrice: { monthPaise: number; yearPaise: number }; teacherPrice: { monthPaise: number; yearPaise: number } | null }) {
  const paid = (p: { monthPaise: number; yearPaise: number }) => ({ monthPaise: p.monthPaise, yearPaise: p.yearPaise });
  return { student: paid(view.studentPrice), teacher: view.teacherPrice ? paid(view.teacherPrice) : null };
}

/** A save's answer in a word: the refusal's key, or "written". */
const outcome = (answer: unknown): string => (answer !== null && typeof answer === "object" && "errorKey" in answer ? String(answer.errorKey) : "written");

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
  ids.sentence = await school("Sentence");
  ids.locked = await school("Locked");
  ids.waited = await school("Waited");
  ids.drawn = await school("Drawn");
  ids.restored = await school("Restored");
  ids.overtaken = await school("Overtaken");
  ids.shown = await school("Shown", { studentPlanDiscountBps: 5_000 });
  ids.kept = await school("Kept", { studentPlanMonthPaise: 9_000, studentPlanYearPaise: 90_000 });
  ids.queued = await school("Queued", { studentPlanDiscountBps: 5_000 });
  ids.closed = await school("Closed", { studentPlanOpen: true });
  ids.untouched = await school("Untouched");
  ids.single = await school("Single");
  ids.elm = await school("Elm");
  ids.fir = await school("Fir");
  // Suspended, its recording paused a day ago and its renewal day passed (the recording's CHECK asks a status that
  // closes it): the switches are tied to neither.
  ids.halted = await school("Halted", { subscriptionStatus: "SUSPENDED", recordingClosedAt: new Date(STAMP - 86_400_000), subscriptionDueAt: new Date(STAMP - 86_400_000) });
  ids.gone = await school("Gone");
  ids.stays = await school("Stays");
  ids.bulk = await school("Bulk");
  ids.teacher = (await db.user.create({ data: { name: `${PREFIX} Teacher`, email: `zz-plopen-teacher-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } })).id;
  await db.membership.create({ data: { userId: ids.teacher, schoolId: ids.plain, role: "TEACHER", status: "ACTIVE" } });
  for (const role of ["ADMIN", "PRINCIPAL"] as const) {
    const user = await db.user.create({ data: { name: `${PREFIX} Plain ${role}`, email: `zz-plopen-plain-${role.toLowerCase()}-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } });
    await db.membership.create({ data: { userId: user.id, schoolId: ids.plain, role, status: "ACTIVE" } });
    office.push(user.id);
  }
  for (const role of ["ADMIN", "PRINCIPAL"] as const) {
    const user = await db.user.create({ data: { name: `${PREFIX} Bulk ${role}`, email: `zz-plopen-bulk-${role.toLowerCase()}-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } });
    await db.membership.create({ data: { userId: user.id, schoolId: ids.bulk, role, status: "ACTIVE" } });
    bulkOffice.push(user.id);
  }
});

beforeEach(() => setOurPlanPricesForTests(OURS));

// The suite's rows are removed first, and the seam is put back whatever they meet, so that no fault in either leaves
// the other undone.
afterAll(async () => {
  try {
    __resetCookies();
    const schools = [ids.plain, ids.college, ids.priced, ids.another, ids.sentence, ids.locked, ids.waited, ids.drawn, ids.restored, ids.overtaken, ids.shown, ids.kept, ids.queued, ids.closed, ids.untouched, ids.single, ids.elm, ids.fir, ids.halted, ids.gone, ids.stays, ids.bulk].filter(Boolean) as string[];
    const people = [ids.operator, ids.teacher, ...office, ...bulkOffice].filter(Boolean) as string[];
    await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, { targetId: { in: schools } }, { schoolId: { in: schools } }] } });
    await db.notification.deleteMany({ where: { userId: { in: people } } });
    await db.session.deleteMany({ where: { userId: { in: people } } });
    await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
    await db.user.deleteMany({ where: { id: { in: people } } });
    await db.$disconnect();
  } finally {
    setOurPlanPricesForTests(null);
  }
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
    const op = await asOperator();
    // The school's own Student price first, 50 % off ours, so that the sentence's price is the school's: ₹50 and ₹500.
    expect(await setSchoolPlansOpen(op, ids.sentence!, { studentPrice: discount(5000), expect: await expectOf(ids.sentence!) })).toMatchObject({ changed: true });
    const before = await expectOf(ids.sentence!);
    const logRows = () => db.auditLog.count({ where: { targetId: ids.sentence, action: { startsWith: "superuser.school.plan" } } });
    const rowsBefore = await logRows();
    const res = await plansOpenPut(send("PUT", `/operator/schools/${ids.sentence}/plans-open`, { students: true, teachers: true, preview: true, expect: before }), params(ids.sentence!));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { preview: boolean; changed: boolean; plansOpen: { students: boolean; teachers: boolean }; sentence: string };
    expect(body).toMatchObject({ preview: true, changed: true, plansOpen: { students: true, teachers: true } });
    const money = (paise: number) => formatPaise(paise, "en");
    expect(body.sentence).toBe(
      `At ${PREFIX} Sentence, students and teachers may then enroll. ` +
        `The Student plan there costs ${money(5_000)} a month or ${money(50_000)} a year, before GST. ` +
        `The Teacher plan there costs ${money(19_900)} a month or ${money(199_900)} a year, before GST. ` +
        "Nobody is told.",
    );
    expect(await expectOf(ids.sentence!)).toEqual(before);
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

  it("Students is switched on and off at a school whose recording is paused and whose renewal day has passed, as at any school, and the sale and the lock read the switch there as anywhere", async () => {
    const op = await asOperator();
    const read = async () => `${(await plansOpenAt(ids.halted!)).students} ${(await schoolForSale(ids.halted!)).open.students}`;
    const on = outcome(await setSchoolPlansOpen(op, ids.halted!, { students: true, expect: await expectOf(ids.halted!) }));
    const whenOn = await read();
    const off = outcome(await setSchoolPlansOpen(op, ids.halted!, { students: false, expect: await expectOf(ids.halted!) }));
    const whenOff = await read();
    expect(on, "the writer, on").toBe("written");
    expect(off, "the writer, off").toBe("written");
    expect(`${whenOn} | ${whenOff}`, "the readers").toBe("true true | false false");
    const bulk = async (action: "STUDENTS_ON" | "STUDENTS_OFF") => (await bulkPlansOpen(op, { schoolIds: [ids.halted!], action, reason: "ZZ halted" })).changed;
    expect(`${await bulk("STUDENTS_ON")} ${await bulk("STUDENTS_OFF")}`, "the bulk switch").toBe("1 1");
  });

  it("the bulk switch over a school with an office and a head tells neither, and writes nothing to that school's own log: its one row is in the operator's", async () => {
    const op = await asOperator();
    const told = () => db.notification.count({ where: { userId: { in: bulkOffice } } });
    const before = await told();
    expect(await bulkPlansOpen(op, { schoolIds: [ids.bulk!], action: "STUDENTS_ON", reason: "ZZ bulk with an office" })).toMatchObject({ preview: false, changed: 1 });
    const own = await db.auditLog.count({ where: { schoolId: ids.bulk } });
    const operator = await db.auditLog.count({ where: { schoolId: null, action: "superuser.school.plansOpen", targetId: ids.bulk } });
    expect(`${(await told()) - before} ${own} ${operator}`, "told, its log, the operator's").toBe("0 0 1");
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

  it("a price setting sent as it stands is not judged again: where the school's own Student price no longer stands against ours, a Teacher price and a switch sent beside it are taken, and a Student price that changes is still refused", async () => {
    const op = await asOperator();
    // The school's own Student price, ₹90 a month and ₹900 a year, which stands against ours as read, ₹99 and ₹999.
    expect(await setSchoolPlansOpen(op, ids.untouched!, { studentPrice: own(9_000, 90_000), expect: await expectOf(ids.untouched!) })).toMatchObject({ changed: true });
    // Our Student price then ₹80 and ₹800, by the suite's seam: the school's own price no longer stands against it.
    setOurPlanPricesForTests({ ...OURS, STUDENT: { monthPaise: 8_000, yearPaise: 80_000 } });
    const drawn = await expectOf(ids.untouched!);
    const answerOf = (r: Awaited<ReturnType<typeof setSchoolPlansOpen>>) => ("ok" in r ? (r.errorKey === "root.planPriceOwnAboveOurs" ? "above ours" : r.errorKey) : r.preview ? "previewed" : "saved");
    // A save with both plans' settings, as the card's plan prices sheet sends one: the Teacher price changed, the
    // Student setting as the row holds it.
    const sheet = { studentPrice: drawn.studentPrice, teacherPrice: discount(1_000), expect: drawn };
    const previewed = answerOf(await setSchoolPlansOpen(op, ids.untouched!, { ...sheet, preview: true }));
    const priced = answerOf(await setSchoolPlansOpen(op, ids.untouched!, sheet));
    // Students switched on, the Student setting sent beside the switch as it stands.
    const switched = answerOf(await setSchoolPlansOpen(op, ids.untouched!, { students: true, studentPrice: drawn.studentPrice, expect: await expectOf(ids.untouched!) }));
    expect(`${previewed} ${priced} ${switched}`, "the preview, the price and the switch").toBe("previewed saved saved");
    expect(await expectOf(ids.untouched!)).toEqual({ ...drawn, students: true, teacherPrice: discount(1_000) });
    // The operator's log: the first save's price row names the Student plan, the sheet's the Teacher plan alone.
    const rows = await db.auditLog.findMany({ where: { schoolId: null, action: "superuser.school.planPrice", targetId: ids.untouched }, select: { meta: true } });
    expect(rows.map((r) => Object.keys(JSON.parse(r.meta) as Record<string, unknown>).filter((k) => k === "STUDENT" || k === "TEACHER").join(" ")).sort()).toEqual(["STUDENT", "TEACHER"]);
    // A Student price that changes is judged as before, in a preview too: ₹85 and ₹850 are above ours, ₹80 and ₹800.
    expect(answerOf(await setSchoolPlansOpen(op, ids.untouched!, { studentPrice: own(8_500, 85_000), expect: await expectOf(ids.untouched!), preview: true })), "a Student price that changes").toBe("above ours");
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
    expect(await refusal(setPersonPlan(op, { code: "TEACHER", pricePaise: 0, yearlyPricePaise: 199_900 }, { preview: true, scope }))).toBe(`plans.priceZeroWithSchoolSettingOne ${PREFIX} Another`);
  });

  it("the door's refusal carries the school's name in the caller's words (changePersonPlan, its schools limited to the suite's own, and operatorRefused)", async () => {
    const op = await asOperator();
    // The case's own setting: the Teacher plan at 99 % off ours at Another, whatever the cases before it left.
    expect(await setSchoolPlansOpen(op, ids.another!, { teacherPrice: discount(9900), expect: await expectOf(ids.another!) })).toMatchObject({ preview: false, plansOpen: { teacherPrice: { setting: discount(9900) } } });
    const refused = await changePersonPlan(op, { code: "TEACHER", pricePaise: 4_900, yearlyPricePaise: 49_900, preview: true }, { schoolIds: [ids.another!] });
    expect(refused).toMatchObject({ ok: false, errorKey: "plans.priceSchoolDiscountUnderOne" });
    const res = await operatorRefused(refused as PlanAskRefusal);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toContain(`${PREFIX} Another`);
  });

  it("a period of ours at ₹0 is refused in a sentence that agrees with how many schools it names: one school in the sentence for one, two in the sentence for more, each with the schools' names at its end", async () => {
    const op = await asOperator();
    // Each school's Teacher plan at 10 % off ours, which stands against ours as read, ₹199 and ₹1,999.
    for (const id of [ids.single!, ids.elm!, ids.fir!]) expect(await setSchoolPlansOpen(op, id, { teacherPrice: discount(1_000), expect: await expectOf(id) })).toMatchObject({ changed: true });
    const zero = { code: "TEACHER" as const, pricePaise: 0, yearlyPricePaise: 199_900, preview: true };
    const one = (await changePersonPlan(op, zero, { schoolIds: [ids.single!] })) as PlanAskRefusal;
    const more = (await changePersonPlan(op, zero, { schoolIds: [ids.elm!, ids.fir!] })) as PlanAskRefusal;
    const form = (r: PlanAskRefusal) => (r.errorKey === "plans.priceZeroWithSchoolSettingOne" ? "one" : r.errorKey === "plans.priceZeroWithSchoolSetting" ? "many" : String(r.errorKey));
    expect(`${form(one)} ${form(more)}`, "the forms").toBe("one many");
    // The door's sentence for each, in the operator's language, English (the suite's operator sets none), the suite's
    // prefix taken out of the names.
    const said = async (r: PlanAskRefusal) => ((await (await operatorRefused(r)).json()) as { error: string }).error.replaceAll(`${PREFIX} `, "");
    expect(await said(one)).toBe("This school has a price setting for this plan, so neither of its prices can be ₹0: Single.");
    expect(await said(more)).toBe("These schools have a price setting for this plan, so neither of its prices can be ₹0: Elm, Fir.");
  });

  it("a school removed from the server is left out of the refusal of a change to our price that its setting would break, and is not named in it, while the same setting at a school not removed refuses it, naming that school", async () => {
    const op = await asOperator();
    for (const id of [ids.gone!, ids.stays!]) {
      expect(await setSchoolPlansOpen(op, id, { teacherPrice: own(15_000, 150_000), expect: await expectOf(id) })).toMatchObject({ changed: true });
    }
    expect(await removeSchool(op, ids.gone!)).toEqual({ ok: true });
    const lower = { code: "TEACHER", pricePaise: 14_000, yearlyPricePaise: 140_000 } as const;
    const named = async (schoolIds: string[]) => (await refusal(setPersonPlan(op, lower, { preview: true, scope: { schoolIds } }))).replaceAll(`${PREFIX} `, "");
    expect(await named([ids.gone!, ids.stays!]), "the removed school beside one that stands").toBe("plans.priceBelowSchoolOwn Stays");
    expect(await named([ids.gone!]), "the removed school alone").toBe("taken");
  });
});

describe("our price and a school's price, judged under one lock for each plan", () => {
  it("a school's own price saved while our price is being lowered waits for the plan's lock, then is judged against our price as it then stands: refused by name, writing nothing", async () => {
    const op = await asOperator();
    const drawn = await expectOf(ids.locked!);
    // A second operator's save of our Student price, holding the plan's lock until the case lets it commit.
    const lock = await holdStudentLock();
    let saving: Promise<unknown> = Promise.resolve("not sent");
    try {
      // Judged first against ours as read, ₹99 a month and ₹999 a year: ₹90 and ₹900 are not above it.
      saving = setSchoolPlansOpen(op, ids.locked!, { studentPrice: own(9_000, 90_000), reason: "ZZ lock", expect: drawn });
      saving.catch(() => undefined);
      expect(await waitersOnPlanLock("STUDENT"), "the school's save waits for the plan's lock").toBeGreaterThan(0);
      // The second operator's save leaves our Student price at ₹80 a month and ₹800 a year, and commits.
      setOurPlanPricesForTests({ ...OURS, STUDENT: { monthPaise: 8_000, yearPaise: 80_000 } });
    } finally {
      lock.release();
      await lock.settled();
    }
    expect(await saving).toEqual({ ok: false, errorKey: "root.planPriceOwnAboveOurs" });
    expect(await expectOf(ids.locked!)).toEqual(drawn);
    expect(await db.auditLog.count({ where: { targetId: ids.locked, action: "superuser.school.planPrice" } })).toBe(0);
  }, 30_000);

  it("a discount saved while our price is being changed waits for the plan's lock, and its answer gives what a person then pays at our price as it then stands", async () => {
    const op = await asOperator();
    const drawn = await expectOf(ids.waited!);
    const lock = await holdStudentLock();
    let saving: Promise<unknown> = Promise.resolve("not sent");
    try {
      // Half of ours as read, ₹99 a month and ₹999 a year, is ₹50 and ₹500, each rounded to the whole rupee.
      saving = setSchoolPlansOpen(op, ids.waited!, { studentPrice: discount(5_000), reason: "ZZ lock", expect: drawn });
      saving.catch(() => undefined);
      expect(await waitersOnPlanLock("STUDENT"), "the school's save waits for the plan's lock").toBeGreaterThan(0);
      // The holder's save leaves our Student price at ₹80 a month and ₹800 a year, and commits: half is then ₹40 and ₹400.
      setOurPlanPricesForTests({ ...OURS, STUDENT: { monthPaise: 8_000, yearPaise: 80_000 } });
    } finally {
      lock.release();
      await lock.settled();
    }
    expect(await saving).toMatchObject({ preview: false, changed: true, plansOpen: { studentPrice: { setting: discount(5_000), monthPaise: 4_000, yearPaise: 40_000 } } });
  }, 30_000);

  it("a holder that fails before it has the lock fails its case at once, with its own error", async () => {
    const failing = holdStudentLock(async () => {
      throw new Error(`ZZ the holder fails ${STAMP}`);
    });
    await expect(failing).rejects.toThrow(`ZZ the holder fails ${STAMP}`);
  });
});

describe("a removed school's settings, judged at its restore under the plans' lock", () => {
  it("the restore's last step waits for the plans' lock, the school still removed while it waits, and then judges the school's setting against our price as it then stands: taken off, the answer naming the plan", async () => {
    const op = await asOperator();
    // ₹90 a month and ₹900 a year, which stand against ours as the restore begins, ₹99 and ₹999.
    await db.school.update({ where: { id: ids.restored! }, data: { studentPlanMonthPaise: 9_000, studentPlanYearPaise: 90_000 } });
    expect(await removeSchool(op, ids.restored!)).toEqual({ ok: true });
    const lock = await holdStudentLock();
    let restoring: Promise<unknown> = Promise.resolve("not sent");
    try {
      restoring = restoreSchool(op, ids.restored!);
      restoring.catch(() => undefined);
      expect(await waitersOnPlanLock("STUDENT"), "the restore's last step waits for the plan's lock").toBeGreaterThan(0);
      const flag = await db.school.findUniqueOrThrow({ where: { id: ids.restored! }, select: { removedAt: true } });
      expect(flag.removedAt, "the school is still removed while the restore waits").not.toBeNull();
      // The holder's save leaves our Student price at ₹80 a month and ₹800 a year, below the school's, and commits.
      setOurPlanPricesForTests({ ...OURS, STUDENT: { monthPaise: 8_000, yearPaise: 80_000 } });
    } finally {
      lock.release();
      await lock.settled();
    }
    expect(await restoring).toEqual({ ok: true, planPricesReset: ["STUDENT"] });
    expect(await expectOf(ids.restored!)).toMatchObject({ studentPrice: OUR_PLAN_PRICE });
  }, 30_000);

  it("a restore that finds at its last step the school removed under another stamp than the one it read writes nothing and answers that it did not work: the school stays removed, its setting as it was", async () => {
    const op = await asOperator();
    await db.school.update({ where: { id: ids.overtaken! }, data: { studentPlanMonthPaise: 9_000, studentPlanYearPaise: 90_000 } });
    expect(await removeSchool(op, ids.overtaken!)).toEqual({ ok: true });
    const { removedAt } = await db.school.findUniqueOrThrow({ where: { id: ids.overtaken! }, select: { removedAt: true } });
    const later = new Date(removedAt!.getTime() + 60_000);
    // Our Student price below the school's, so that a restore that went on would take its setting off.
    setOurPlanPricesForTests({ ...OURS, STUDENT: { monthPaise: 8_000, yearPaise: 80_000 } });
    const lock = await holdStudentLock();
    let restoring: Promise<unknown> = Promise.resolve("not sent");
    try {
      restoring = restoreSchool(op, ids.overtaken!);
      restoring.catch(() => undefined);
      expect(await waitersOnPlanLock("STUDENT"), "the restore's last step waits for the plan's lock").toBeGreaterThan(0);
      // Written by the case while the restore waits, as a restore and a removal made since the restore's first read
      // would leave it: removed again, under a later stamp.
      await db.school.update({ where: { id: ids.overtaken! }, data: { removedAt: later } });
    } finally {
      lock.release();
      await lock.settled();
    }
    expect(await restoring).toEqual({ ok: false, errorKey: "root.didNotWork" });
    expect(await db.school.findUniqueOrThrow({ where: { id: ids.overtaken! }, select: { removedAt: true, studentPlanMonthPaise: true, studentPlanYearPaise: true } })).toEqual({
      removedAt: later,
      studentPlanMonthPaise: 9_000,
      studentPlanYearPaise: 90_000,
    });
    expect(await db.auditLog.count({ where: { targetId: ids.overtaken, action: { in: ["superuser.school.restore", "superuser.school.planPrice"] } } })).toBe(0);
  }, 30_000);
});

describe("what the read door answers is what a save is compared with", () => {
  it("at a school and at a college, the form's expect built from the read door's answer is taken by the write door; at a college whose own Teacher columns hold a switch and a price, a save puts them back to none", async () => {
    await asOperator();
    // A college whose own Teacher columns hold what a college cannot have; the read door answers no switch and our price.
    await db.school.update({ where: { id: ids.college! }, data: { teacherPlanOpen: true, teacherPlanDiscountBps: 1000 } });
    const drawnFrom = async (schoolId: string) => {
      const res = await plansOpenGet(new Request(`${P}/operator/schools/${schoolId}/plans-open`), params(schoolId));
      expect(res.status).toBe(200);
      const read = (await res.json()) as { students: boolean; teachers: boolean; studentPrice: { setting: PlanPrice }; teacherPrice: { setting: PlanPrice } | null };
      return { students: read.students, teachers: read.teachers, studentPrice: read.studentPrice.setting, teacherPrice: read.teacherPrice?.setting ?? OUR_PLAN_PRICE };
    };
    for (const [label, schoolId] of [["the school", ids.drawn!], ["the college", ids.college!]] as const) {
      const drawn = await drawnFrom(schoolId);
      const res = await plansOpenPut(send("PUT", `/operator/schools/${schoolId}/plans-open`, { students: !drawn.students, expect: drawn }), params(schoolId));
      expect(res.status, label).toBe(200);
    }
    const res = await plansOpenPut(send("PUT", `/operator/schools/${ids.college}/plans-open`, { teachers: false, teacherPrice: OUR_PLAN_PRICE, expect: await drawnFrom(ids.college!) }), params(ids.college!));
    expect(res.status).toBe(200);
    expect(await db.school.findUniqueOrThrow({ where: { id: ids.college! }, select: { teacherPlanOpen: true, teacherPlanDiscountBps: true, teacherPlanMonthPaise: true, teacherPlanYearPaise: true } })).toEqual({
      teacherPlanOpen: false,
      teacherPlanDiscountBps: null,
      teacherPlanMonthPaise: null,
      teacherPlanYearPaise: null,
    });
  });
});

describe("a switch's save, against what its preview showed a person pays there", () => {
  it("a switch's save that sends back what its preview showed a person pays there is refused as changed meanwhile once our price for the plan has moved it, and writes nothing", async () => {
    const op = await asOperator();
    const drawn = await expectOf(ids.shown!);
    // Half of ours, ₹99 a month and ₹999 a year: ₹50 and ₹500, each rounded to the whole rupee.
    const preview = await setSchoolPlansOpen(op, ids.shown!, { students: true, expect: drawn, preview: true });
    if ("ok" in preview) throw new Error(`the preview was refused: ${preview.errorKey}`);
    // Another operator's save leaves our Student price at ₹199 a month and ₹1,999 a year: half is then ₹100 and ₹1,000.
    setOurPlanPricesForTests({ ...OURS, STUDENT: { monthPaise: 19_900, yearPaise: 199_900 } });
    const saved = await setSchoolPlansOpen(op, ids.shown!, { students: true, expect: drawn, shown: shownOf(preview.plansOpen) });
    expect(outcome(saved), "the save sent with what its preview showed").toBe("root.plansOpenChangedMeanwhile");
    expect(await expectOf(ids.shown!)).toEqual(drawn);
    expect(await db.auditLog.count({ where: { targetId: ids.shown, action: "superuser.school.plansOpen" } })).toBe(0);
  });

  it("the door takes back what a preview showed a person pays there, and a save whose figures still stand is written though our price moved: a school's own prices do not follow ours", async () => {
    await asOperator();
    const drawn = await expectOf(ids.kept!);
    const asked = await plansOpenPut(send("PUT", `/operator/schools/${ids.kept}/plans-open`, { students: true, expect: drawn, preview: true }), params(ids.kept!));
    const { plansOpen } = (await asked.json()) as { plansOpen: Parameters<typeof shownOf>[0] };
    // Our Student price moves to ₹120 a month and ₹1,200 a year; the school's own ₹90 and ₹900 do not follow it.
    setOurPlanPricesForTests({ ...OURS, STUDENT: { monthPaise: 12_000, yearPaise: 120_000 } });
    const res = await plansOpenPut(send("PUT", `/operator/schools/${ids.kept}/plans-open`, { students: true, expect: drawn, shown: shownOf(plansOpen) }), params(ids.kept!));
    expect(res.status, "the door, sent what its preview showed").toBe(200);
    expect((await expectOf(ids.kept!)).students).toBe(true);
  });

  it("a switch's save that sends back what its preview showed waits for the plan's lock, then is judged against our price as it then stands: refused, writing nothing", async () => {
    const op = await asOperator();
    const drawn = await expectOf(ids.queued!);
    const preview = await setSchoolPlansOpen(op, ids.queued!, { students: true, expect: drawn, preview: true });
    if ("ok" in preview) throw new Error(`the preview was refused: ${preview.errorKey}`);
    // A second operator's save of our Student price, holding the plan's lock until the case lets it commit.
    const lock = await holdStudentLock();
    let saving: Promise<unknown> = Promise.resolve("not sent");
    try {
      saving = setSchoolPlansOpen(op, ids.queued!, { students: true, expect: drawn, shown: shownOf(preview.plansOpen) });
      saving.catch(() => undefined);
      expect((await waitersOnPlanLock("STUDENT")) > 0 ? "waits" : "goes on", "the switch's save at the plan's lock").toBe("waits");
      // The holder's save leaves our Student price at ₹199 a month and ₹1,999 a year, and commits: half is then
      // ₹100 and ₹1,000.
      setOurPlanPricesForTests({ ...OURS, STUDENT: { monthPaise: 19_900, yearPaise: 199_900 } });
    } finally {
      lock.release();
      await lock.settled();
      // The save is settled whatever it answers, so that no write of it outlives the case.
      await saving.then(
        () => undefined,
        () => undefined,
      );
    }
    expect(outcome(await saving), "the switch's save once our price moved").toBe("root.plansOpenChangedMeanwhile");
    expect(await expectOf(ids.queued!)).toEqual(drawn);
  }, 30_000);

  it("a switch's save that leaves no plan open is written though our price moved since its preview: its sentence named no price", async () => {
    const op = await asOperator();
    const drawn = await expectOf(ids.closed!);
    const preview = await setSchoolPlansOpen(op, ids.closed!, { students: false, expect: drawn, preview: true });
    if ("ok" in preview) throw new Error(`the preview was refused: ${preview.errorKey}`);
    setOurPlanPricesForTests({ ...OURS, STUDENT: { monthPaise: 19_900, yearPaise: 199_900 } });
    const saved = await setSchoolPlansOpen(op, ids.closed!, { students: false, expect: drawn, shown: shownOf(preview.plansOpen) });
    expect(outcome(saved), "the off save after our price moved").toBe("written");
    expect((await expectOf(ids.closed!)).students).toBe(false);
    expect(await db.auditLog.count({ where: { targetId: ids.closed, action: "superuser.school.plansOpen" } })).toBe(1);
  });
});
