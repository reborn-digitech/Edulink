/**
 * Asking for the Student or Teacher plan, or ceasing to (the coordinating session's C4 point 4, C4a point 5 and C4c point
 * 1 of 21 November 2026, read with decision 0012).
 *
 * The operator's switch on /root/features answers, before anything is written (`preview: true`), what its confirmation says
 * in the server's words: at how many live schools the plan can lock someone (fixtures counted; every kind for the Student
 * plan, never a college for the Teacher plan), a count that no school's premium changes, since none covers anyone
 * (decision 0012, decision 1); how many hold the plan; and whether it can be bought. Saved, it tells no office, whoever the
 * operator is, and its answer carries nothing of premium.
 *
 * No case here moves the Student or Teacher plan's switch on the database (C4c point 1): the plans asked for are named
 * (setActivePlansForTests), previews write nothing, and the saved path runs with the plan row's writer stubbed. The row's
 * own write, its compare-and-set and its audit row are proven on the Expert plan in tests/person-plans.test.ts. ZZ schools
 * and people of this suite's own, removed after.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { operatorPersonPlanAnswerSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { setActivePlansForTests, setPersonPlan } from "@/lib/person-plans";
import { setPassSaleForTests } from "@/lib/pass-orders";
import { askConfirmation, changePersonPlan } from "@/lib/plan-ask";
import { setFeaturesForTests } from "@/lib/platform-features";
import { previewPlanAction, setPlanAction } from "@/app/root/features/actions";
import { PUT as personPlansPut } from "@/app/api/v1/operator/person-plans/route";
import { translator } from "@/lib/i18n/dictionary";

// The plan row's writer, stubbed for a save: no case may move the Student or Teacher switch on the developer's database.
vi.mock("@/lib/person-plans", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/person-plans")>();
  return {
    ...actual,
    // A preview writes nothing, so it is the real one; only a save is stubbed.
    setPersonPlan: vi.fn(async (ctx: ActiveContext, change: Parameters<typeof actual.setPersonPlan>[1], opts: { preview?: boolean } = {}) => {
      if (opts.preview) return actual.setPersonPlan(ctx, change, opts);
      const plan = (await actual.listPersonPlans(ctx)).find((p) => p.code === change.code)!;
      const moved = change.active !== undefined && change.active !== plan.active;
      return { plan: { ...plan, active: change.active ?? plan.active }, changed: moved, activeMoved: moved };
    }),
  };
});

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

const db = new PrismaClient();
const STAMP = Date.now();
const DAY = 86_400_000;
const MONTH = new Date().toISOString().slice(0, 7);
const t = translator("en");
const email = (who: string) => `zz-ask-${who}-${STAMP}@test.invalid`;
const school: Record<string, string> = {};
const people: string[] = [];
let fixtureOperator = "";
let realOperator = "";
/** The Student plan's row as the suite found it: the cases move it the other way (in a preview, or through the stubbed save) and it must never change. */
let student: { active: boolean; updatedAt: Date } = { active: false, updatedAt: new Date(0) };
/** The plans asked for as the row stands, so the effect reckons the same move the switch would make. */
const askedAsItStands = () => setActivePlansForTests(student.active ? ["STUDENT"] : []);

async function makeSchool(key: string, data: Record<string, unknown>, opts: { pupils?: number; office?: boolean } = {}) {
  const n = Object.keys(school).length;
  school[key] = (await db.school.create({
    data: {
      name: `ZZ Ask ${key} ${STAMP}`,
      slug: `zz-ask-${key.toLowerCase()}-${STAMP}`,
      code: `ZAK${n}${String(STAMP).slice(-5)}`,
      contactEmail: email(key.toLowerCase()),
      timezone: "Asia/Kolkata",
      // Fixtures, counted and told alike (C4a point 3), so a killed run leaves nothing in the money totals (the review's D2).
      isTestFixture: true,
      subscriptionStatus: "ACTIVE",
      subscriptionStartsAt: new Date(Date.now() - 30 * DAY),
      subscriptionDueAt: new Date(Date.now() + 100 * DAY),
      ...data,
    },
    select: { id: true },
  })).id;
  if (opts.pupils !== undefined) await db.usageSample.create({ data: { schoolId: school[key]!, month: MONTH, pupils: opts.pupils, messages: 0, storageMb: 0, activeUsers: 0 } });
  if (opts.office) {
    const admin = (await db.user.create({ data: { name: `ZZ Ask Office ${key}`, email: email(`office-${key.toLowerCase()}`), isTestFixture: true }, select: { id: true } })).id;
    people.push(admin);
    await db.membership.create({ data: { userId: admin, schoolId: school[key]!, role: "ADMIN", status: "ACTIVE" } });
  }
}

const SET = { termsSetAt: new Date(Date.now() - 10 * DAY), subscriptionPricePaise: 10_000 };

beforeAll(async () => {
  // What a run of this suite killed before its clean-up left, of its own naming, is removed first: only rows old enough to
  // be leftovers (an hour), never those of another run in flight (the review's D2).
  const stale = new Date(Date.now() - 60 * 60_000);
  const leftSchools = (await db.school.findMany({ where: { slug: { startsWith: "zz-ask-" }, name: { startsWith: "ZZ Ask " }, createdAt: { lt: stale } }, select: { id: true } })).map((s) => s.id);
  const leftPeople = (await db.user.findMany({ where: { email: { startsWith: "zz-ask-", endsWith: "@test.invalid" }, createdAt: { lt: stale } }, select: { id: true } })).map((u) => u.id);
  if (leftSchools.length || leftPeople.length) {
    await db.notification.deleteMany({ where: { userId: { in: leftPeople } } });
    await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: leftSchools } }, { actorUserId: { in: leftPeople } }] } });
    await db.session.deleteMany({ where: { userId: { in: leftPeople } } });
    await db.membership.deleteMany({ where: { OR: [{ schoolId: { in: leftSchools } }, { userId: { in: leftPeople } }] } });
    await db.usageSample.deleteMany({ where: { schoolId: { in: leftSchools } } });
    await db.school.deleteMany({ where: { id: { in: leftSchools } } });
    await db.user.deleteMany({ where: { id: { in: leftPeople } } });
  }
  // The sale closed by the suite, whatever the machine's gateway and invoice details: "Nobody can buy this plan yet".
  setPassSaleForTests({
    company: { legalName: null, gstin: null, address: null, stateCode: null, sacCode: "998431", invoicePrefix: "ZZ", gstPercent: 18, missing: ["legalName", "gstin", "stateCode"] },
    prices: { STUDENT: { monthly: 9_900, yearly: 99_900 }, TEACHER: { monthly: 19_900, yearly: 199_900 }, EXPERT: { monthly: 49_900, yearly: 499_000 } },
  });
  student = await db.personPlan.findUniqueOrThrow({ where: { code: "STUDENT" }, select: { active: true, updatedAt: true } });
  // The features sweep acts as a test-fixture operator, so one; and one that is not, ZZ-named, to prove nobody is told.
  fixtureOperator = (await db.user.create({ data: { name: "ZZ Ask Fixture Operator", email: email("fixture-operator"), isSuperuser: true, isTestFixture: true }, select: { id: true } })).id;
  realOperator = (await db.user.create({ data: { name: "ZZ Ask Operator", email: email("operator"), isSuperuser: true, isTestFixture: false }, select: { id: true } })).id;
  people.push(fixtureOperator, realOperator);
  // Schools with premium on in each way its bill once read it, and one with it off, two of them with an office: none changes
  // what asking answers, since no school's premium covers anyone (decision 0012, decision 1), and no office is told. A
  // college counts for the Student plan and not for the Teacher plan; an ended school counts as any live school.
  await makeSchool("Billed", { ...SET, premiumStudents: true, premiumPricePaise: 5_000 }, { pupils: 40, office: true });
  await makeSchool("Off", { ...SET }, { pupils: 40 });
  await makeSchool("NotSet", { premiumStudents: true }, { pupils: 40 });
  await makeSchool("Free", { ...SET, premiumStudents: true, premiumDiscountBps: 10_000 }, { pupils: 40 });
  await makeSchool("NoTier", { ...SET, subscriptionPricePaise: null, kind: "COLLEGE", premiumStudents: true, premiumPricePaise: 5_000 }, { pupils: 40 });
  await makeSchool("Ended", { ...SET, premiumStudents: true, subscriptionStatus: "ENDED", premiumPricePaise: 5_000 }, { pupils: 40, office: true });
  await makeSchool("Teachers", { ...SET, premiumTeachers: true, premiumPricePaise: 5_000 }, { pupils: 40 });
  await makeSchool("Fixture", { ...SET, premiumStudents: true, isTestFixture: true, premiumPricePaise: 5_000 }, { pupils: 40, office: true });
  // Removed, its premium on and its terms set: in the scope, yet no live school, so that no count of schools the plan can lock someone at takes it in.
  await makeSchool("Removed", { ...SET, premiumStudents: true, premiumTeachers: true, removedAt: new Date(Date.now() - DAY) }, { pupils: 40 });
});

afterEach(() => setActivePlansForTests([]));

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  setPassSaleForTests(null);
  const schools = Object.values(school);
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }] } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.usageSample.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

async function as(userId: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(userId, {});
  return (await getSession()) as ActiveContext;
}
const scope = () => ({ schoolIds: Object.values(school) });

const plansRow = (code: "STUDENT" | "TEACHER" | "EXPERT") => db.personPlan.findUniqueOrThrow({ where: { code }, select: { active: true, updatedAt: true } });

describe("the switch through the door's library (C4 point 4; C4c point 1; decision 0012, decision 1)", () => {
  it("a preview counts every live school the Student plan can lock someone at, premium on or off, and writes nothing; saved by an operator who is not a fixture, it tells no office and carries nothing of premium", async () => {
    const ctx = await as(realOperator);
    // The move the switch would make from where the row stands: asking where it is not asked for, ceasing where it is.
    askedAsItStands();
    const move = { code: "STUDENT" as const, active: !student.active, expect: { active: student.active } };
    const preview = operatorPersonPlanAnswerSchema.parse(await changePersonPlan(ctx, { ...move, preview: true }, scope()));
    expect(preview).toMatchObject({ preview: true, changed: true, plan: { code: "STUDENT", active: student.active }, move: { onSale: false, price: null, schools: 8 } });
    expect(preview, "the preview's answer").not.toHaveProperty("premium");
    expect(await plansRow("STUDENT")).toEqual(student);
    expect(await db.notification.count({ where: { userId: { in: people } } })).toBe(0);

    const saved = operatorPersonPlanAnswerSchema.parse(await changePersonPlan(ctx, move, scope()));
    expect(saved).toMatchObject({ preview: false, changed: true, move: { schools: 8 } });
    expect(saved, "the save's answer").not.toHaveProperty("premium");
    // The save is stubbed: the Student row is as it was found (C4c point 1).
    expect(await plansRow("STUDENT")).toEqual(student);
    expect(await db.notification.count({ where: { userId: { in: people } } }), "the offices told").toBe(0);
  });

  it("the Teacher plan counts every live school but a college; the Expert plan counts none, and a price alone moves nothing", async () => {
    const ctx = await as(realOperator);
    const teacher = await plansRow("TEACHER");
    expect(await changePersonPlan(ctx, { code: "TEACHER", active: !teacher.active, expect: { active: teacher.active }, preview: true }, scope())).toMatchObject({ preview: true, move: { schools: 7 } });
    // The Expert row as it stands, moved the other way, with the row as read sent as `expect` and one retry should it flip
    // between the read and the preview (the check, point 5).
    const previewExpert = async () => {
      const expertRow = await plansRow("EXPERT");
      return changePersonPlan(ctx, { code: "EXPERT", active: !expertRow.active, expect: { active: expertRow.active }, preview: true }, scope());
    };
    let expert = await previewExpert();
    if ("ok" in expert) expert = await previewExpert();
    expect(expert).toMatchObject({ preview: true, move: { onSale: false, schools: null } });
    expect(await changePersonPlan(ctx, { code: "STUDENT", pricePaise: 9_900, preview: true }, scope())).toMatchObject({ move: null });
    expect(await plansRow("TEACHER")).toEqual(teacher);
  });

  it("a switch no longer as `expect` read it is refused by name", async () => {
    const ctx = await as(realOperator);
    // A form that read the switch the other way from how it stands.
    expect(await changePersonPlan(ctx, { code: "STUDENT", active: student.active, expect: { active: !student.active }, preview: true }, scope())).toEqual({ ok: false, errorKey: "plans.changedMeanwhile" });
    expect(await changePersonPlan(ctx, { code: "STUDENT", active: !student.active, expect: { active: !student.active } }, scope())).toEqual({ ok: false, errorKey: "plans.changedMeanwhile" });
  });

  it("the save carries the switch as the preview read it, so a row moved between the two is refused, never written untold; a body with no switch sends none (the check, point 3)", async () => {
    const ctx = await as(fixtureOperator);
    askedAsItStands();
    const writer = vi.mocked(setPersonPlan);
    const saveOf = () => writer.mock.calls.find(([, , opts]) => !opts?.preview)?.[1];
    writer.mockClear();
    await changePersonPlan(ctx, { code: "STUDENT", active: !student.active }, scope());
    expect(saveOf()).toMatchObject({ code: "STUDENT", active: !student.active, expect: { active: student.active } });
    writer.mockClear();
    await changePersonPlan(ctx, { code: "STUDENT", pricePaise: 12_300 }, scope());
    expect(saveOf()).not.toHaveProperty("expect");
  });

  it("the console's action refuses a switch sent without the switch as read, and the door answers a stale one by name (the review's D5; C4a point 5)", async () => {
    // These three calls take no scope: were a guard they prove ever lost, the count of schools would be read over every
    // school on the database, a read alone.
    await as(fixtureOperator);
    const refused = { ok: false, error: t("plans.changedMeanwhile") };
    // The page's action requires `expect` for a move of the switch; the door and the library do not (C4a point 5).
    expect(await setPlanAction({ code: "STUDENT", active: !student.active })).toEqual(refused);
    expect(await previewPlanAction({ code: "STUDENT", active: !student.active } as Parameters<typeof previewPlanAction>[0])).toEqual(refused);
    const stale = await personPlansPut(new Request("http://localhost/api/v1/operator/person-plans", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: "STUDENT", active: !student.active, expect: { active: !student.active } }) }));
    expect(stale.status).toBe(422);
    expect(await stale.json()).toMatchObject({ error: t("plans.changedMeanwhile") });
    expect(await plansRow("STUDENT")).toEqual(student);
    expect(await db.notification.count({ where: { userId: { in: people } } })).toBe(0);
  });
});

describe("the confirmation, in the operator's words (C4 point 4)", () => {
  // Each case names the features it reads as switched on, so the sentence does not follow this database's switches.
  afterEach(() => setFeaturesForTests(null));
  it("asking: at how many schools each student loses the features, who holds it, and that nobody can buy it yet; nothing of premium, of a bill or of anyone told", async () => {
    setFeaturesForTests(["QUESTION_BANK"]);
    const sentence = await askConfirmation(t, "STUDENT", true, { move: { holders: 0, onSale: false, price: null, schools: 8 } }, "en");
    expect(sentence).toContain("At every school (8), terms set or not, each student loses");
    expect(sentence).toContain("People holding this plan now: 0.");
    expect(sentence).toContain("Nobody can buy this plan yet: payment is not set up.");
    expect(sentence).not.toMatch(/premium|billed|told/i);
  });

  it("no feature of the plan switched on yet: said plainly, nobody losing anything today, and once one is on it is named (the coordinating session's walk of 22 November 2026)", async () => {
    const asking = (holders: number) => ({ move: { holders, onSale: false, price: null, schools: 27 } });
    try {
      setFeaturesForTests([]);
      const none = await askConfirmation(t, "STUDENT", true, asking(1), "en");
      expect(none).toContain("None of this plan's features is switched on yet, so nobody loses anything today. Once one is switched on, students at every school (27) will need a plan of their own to use it.");
      expect(none).not.toContain("loses no feature");
      const teachers = await askConfirmation(t, "TEACHER", true, asking(0), "en");
      expect(teachers).toContain("Once one is switched on, teachers at every school (27) will need a plan of their own to use it.");
      const cease = await askConfirmation(t, "STUDENT", false, asking(0), "en");
      expect(cease).toContain("None of this plan's features is switched on yet, so nothing opens today.");
      const expert = await askConfirmation(t, "EXPERT", true, { move: { holders: 0, onSale: false, price: null, schools: null } }, "en");
      expect(expert).toContain("None of this plan's features is switched on yet, so nobody loses anything today. Once one is switched on, an expert will need this plan to use it.");
      setFeaturesForTests(["QUESTION_BANK"]);
      const one = await askConfirmation(t, "STUDENT", true, asking(1), "en");
      expect(one).toMatch(/At every school \(27\), terms set or not, each student loses [^.]+ unless they hold a plan of their own\./);
      expect(one).not.toContain("None of this plan's features");
    } finally {
      setFeaturesForTests(null);
    }
  });

  it("ceasing: the features open to every student, off sale with a plan held running on, and nothing of a bill; the Expert plan: the lock and the sale alone", async () => {
    setActivePlansForTests(["STUDENT"]);
    setFeaturesForTests(["QUESTION_BANK", "EXPERT_SESSIONS"]);
    const cease = await askConfirmation(t, "STUDENT", false, { move: { holders: 0, onSale: false, price: null, schools: 8 } }, "en");
    expect(cease).toContain("Its features open to every student wherever they are switched on:");
    expect(cease).toContain("The plan comes off sale; a plan already held runs to its end.");
    expect(cease).not.toMatch(/premium|billed/i);
    const expert = await askConfirmation(t, "EXPERT", true, { move: { holders: 2, onSale: true, price: { monthlyPaise: 49_900, yearlyPaise: 499_000 }, schools: null } }, "en");
    expect(expert).toContain("Every expert loses");
    expect(expert).toContain("People holding this plan now: 2.");
    expect(expert).toContain("A person can buy it here for ₹499 a month or ₹4,990 a year.");
    expect(expert).not.toMatch(/premium/);
  });
});
