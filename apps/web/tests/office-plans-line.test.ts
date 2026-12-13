/**
 * THE OFFICE'S LINE ON WHO MAY ENROLL (decision 0012, point 25). Once the first day people could buy is on record, every
 * office's subscription card names who may enroll in a plan at its school, enabled or not: students and teachers, students
 * alone (a college's card never names teachers), teachers alone, or nobody yet; while the sale for a child under eighteen
 * is shut, the students of a school enabled for them are named as those aged eighteen or over, and guardians as not yet
 * able to buy for a younger pupil. The line carries no price and nothing of who has enrolled. Before that day, the card is
 * as it was. A school that is not a college and is enabled for its students alone names them alone, as a college does,
 * and its answer says that its teachers may not enroll, where a college's says nothing of its teachers.
 *
 * The two days are read through the suite's seam (setPlanSaleDaysForTests); no suite writes the platform's settings row.
 * On ZZ schools and an office person of this suite's own, removed after.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { officeSubscriptionSchema, type OfficeSubscription } from "@edulink/contracts";
import { formatPaise } from "@edulink/i18n";
import { officeSubscription } from "@/lib/school-terms";
import { subscriptionCardLines } from "@/app/(app)/admin/subscription-card";
import { translator } from "@/lib/i18n/dictionary";
import { createSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { GET as officeGet } from "@/app/api/v1/office/subscription/route";

const t = translator("en");
const db = new PrismaClient();
const STAMP = Date.now();
const money = (paise: number) => formatPaise(paise, "en");
const day = (key: string) => key;
const school: Record<string, string> = {};
let admin = "";
const OPENED = new Date("2027-01-01T00:00:00.000Z");
type Seam = (value: { firstOnSale: Date | null; minorSaleOpened: Date | null } | null) => void;
/** The suite's seam for the two days, loaded once; absent where the code has none (then the days read as not on record). */
let setDays: Seam | undefined;

async function make(key: string, data: Record<string, unknown>) {
  school[key] = (await db.school.create({
    data: { name: `ZZ Office Line ${key} ${STAMP}`, slug: `zz-office-line-${key.toLowerCase()}-${STAMP}`, code: `ZOL${Object.keys(school).length}${String(STAMP).slice(-5)}`, contactEmail: `zz-office-line-${key.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, ...data },
    select: { id: true },
  })).id;
}
const cardOf = (key: string) => officeSubscription({ schoolId: school[key]! } as never);
const linesOf = async (key: string) => subscriptionCardLines(await cardOf(key), t, money, day);

beforeAll(async () => {
  setDays = (await import("@/lib/plan-sale-days").catch(() => null))?.setPlanSaleDaysForTests;
  await make("Both", { studentPlanOpen: true, teacherPlanOpen: true });
  await make("College", { kind: "COLLEGE", studentPlanOpen: true, teacherPlanOpen: true });
  await make("Neither", {});
  await make("Teachers", { teacherPlanOpen: true });
  await make("Students", { studentPlanOpen: true });
  admin = (await db.user.create({ data: { name: "ZZ Office Line Admin", email: `zz-office-line-admin-${STAMP}@test.invalid`, isTestFixture: true }, select: { id: true } })).id;
  await db.membership.create({ data: { userId: admin, schoolId: school.Both!, role: "ADMIN", status: "ACTIVE" } });
});

afterEach(() => setDays?.(null));

afterAll(async () => {
  setDays?.(null);
  __resetCookies();
  __setHeaders({});
  const schools = Object.values(school);
  await db.session.deleteMany({ where: { userId: admin } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: admin } });
  await db.$disconnect();
});

const PLAN_LINE_KEYS = ["settings.plansOpenBoth", "settings.plansOpenStudents", "settings.plansOpenTeachers", "settings.plansOpenNobody", "settings.plansOpenStudentsAdults", "settings.plansOpenBothAdults"] as const;
const planLines = (lines: string[]) => lines.filter((line) => PLAN_LINE_KEYS.some((key) => line === t(key)));
/** Which of the six sentences a card's lines hold, each by its key's end: short, so a failing line prints whole. */
const which = (lines: string[]) => PLAN_LINE_KEYS.filter((key) => lines.includes(t(key))).map((key) => key.slice("settings.plansOpen".length));
/** An answer's three facts, in the order students, teachers, the younger pupils' sale shut: short, for the same end. */
const facts = (card: OfficeSubscription) => (card.plansOpen ? [card.plansOpen.students, card.plansOpen.teachers, card.plansOpen.minorSaleShut] : null);

describe("the office's line on who may enroll (decision 0012, point 25)", () => {
  it("with the first day of the sale not on record, the answer names nothing and the card's lines are as before (a guard)", async () => {
    setDays?.({ firstOnSale: null, minorSaleOpened: null });
    for (const key of Object.keys(school)) {
      const card = await cardOf(key);
      expect(card.plansOpen ?? null, key).toBeNull();
      const { plansOpen: _plansOpen, ...before } = card;
      void _plansOpen;
      expect(subscriptionCardLines(card, t, money, day), key).toEqual(subscriptionCardLines(before as OfficeSubscription, t, money, day));
      expect(planLines(subscriptionCardLines(card, t, money, day)), key).toEqual([]);
    }
  });

  it("once it is on record, with the younger pupils' sale open: a school enabled for both names both, a college its students alone, one for teachers alone its teachers, and one enabled for neither says so", async () => {
    setDays?.({ firstOnSale: OPENED, minorSaleOpened: OPENED });
    expect(planLines(await linesOf("Both"))).toEqual(["Students and teachers may enroll in a plan here."]);
    expect(planLines(await linesOf("College"))).toEqual(["Students may enroll in a plan here."]);
    expect(planLines(await linesOf("Teachers"))).toEqual(["Teachers may enroll in a plan here."]);
    expect(planLines(await linesOf("Neither"))).toEqual(["Nobody may enroll in a plan here yet."]);
    expect((await cardOf("College")).plansOpen).toEqual({ students: true, teachers: null, minorSaleShut: false });
  });

  it("while the sale for a child under eighteen is shut, the students are named as those aged eighteen or over, and guardians as not yet able to buy for a younger pupil", async () => {
    setDays?.({ firstOnSale: OPENED, minorSaleOpened: null });
    expect(planLines(await linesOf("Both"))).toEqual(["Teachers, and students aged eighteen or over, may enroll in a plan here; guardians cannot yet buy one for a younger pupil."]);
    expect(planLines(await linesOf("College"))).toEqual(["Students aged eighteen or over may enroll in a plan here; guardians cannot yet buy one for a younger pupil."]);
    expect(planLines(await linesOf("Teachers"))).toEqual(["Teachers may enroll in a plan here."]);
    expect(planLines(await linesOf("Neither"))).toEqual(["Nobody may enroll in a plan here yet."]);
  });

  it("a school that is not a college, enabled for its students alone, names them alone in both wordings, and its answer says of its teachers that they may not enroll, where a college's says nothing of them (a guard)", async () => {
    setDays?.({ firstOnSale: OPENED, minorSaleOpened: OPENED });
    expect(which(await linesOf("Students")), "its line, the younger pupils' sale open").toEqual(["Students"]);
    expect(planLines(await linesOf("Students"))).toEqual(["Students may enroll in a plan here."]);
    expect(facts(await cardOf("Students")), "its answer, the younger pupils' sale open").toEqual([true, false, false]);
    expect((await cardOf("Students")).plansOpen).toEqual({ students: true, teachers: false, minorSaleShut: false });
    expect(facts(await cardOf("College")), "a college's answer").toEqual([true, null, false]);
    setDays?.({ firstOnSale: OPENED, minorSaleOpened: null });
    expect(which(await linesOf("Students")), "its line, the younger pupils' sale shut").toEqual(["StudentsAdults"]);
    expect(planLines(await linesOf("Students"))).toEqual(["Students aged eighteen or over may enroll in a plan here; guardians cannot yet buy one for a younger pupil."]);
    expect(facts(await cardOf("Students")), "its answer, the younger pupils' sale shut").toEqual([true, false, true]);
    expect((await cardOf("Students")).plansOpen).toEqual({ students: true, teachers: false, minorSaleShut: true });
  });

  it("the office's door answers the line's facts and nothing more: no price, no count, no name", async () => {
    setDays?.({ firstOnSale: OPENED, minorSaleOpened: null });
    __resetCookies();
    __setHeaders({});
    await createSession(admin, { schoolId: school.Both!, role: "ADMIN" });
    const res = await officeGet();
    expect(res.status).toBe(200);
    const body = officeSubscriptionSchema.parse(await res.json());
    expect(body.plansOpen).toEqual({ students: true, teachers: true, minorSaleShut: true });
    expect(Object.keys(body.plansOpen ?? {}).sort()).toEqual(["minorSaleShut", "students", "teachers"]);
  });
});
