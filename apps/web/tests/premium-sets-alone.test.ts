/**
 * THE ASSIGNED SETS ON THEIR OWN (decision 0012, decision 8 and points 14, 21 and 22). Where practice is hidden from a
 * pupil at their school, the sets a teacher assigned are what is left of it: the Practice layout draws them alone, worded
 * with nothing of a plan, and the pages under it draw nothing; with no set assigned the page is not found and the entry
 * gone; the pupil opens a set once, through its own doors, which ask the platform's switch alone. A guardian of that child
 * sees the sets and how each went, with no card, on the web and, through the family's sets door, on the phone: that door is
 * the guardian's own child's alone, and plan-free.
 *
 * On ZZ schools, people, a class, a chapter and assignments of this suite's own, removed after. The plans asked for are
 * named per case (setActivePlansForTests). A second ZZ school, enabled for its students, holds one more child of the
 * guardian's, without the plan and with a set of the same chapter: the family's door is asked for that child too.
 * The search follows the menu: it offers a hidden pupil the Practice page while a set is assigned, and not otherwise.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { PrismaClient } from "@prisma/client";
import { PLATFORM_FEATURES, practiceOnceListSchema, practiceOnceSchema } from "@edulink/contracts";
import { PAGE_NOT_FOUND_DIGEST } from "@/lib/access-error";
import { gateRequest } from "@/lib/role-gate";
import { setFeaturesForTests } from "@/lib/platform-features";
import { planLockStateFor, setActivePlansForTests } from "@/lib/person-plans";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { searchEverything } from "@/lib/search";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { GET as meGet } from "@/app/api/v1/me/route";
import { POST as oncePost } from "@/app/api/v1/practice/once/route";

(globalThis as { React?: typeof React }).React = React;
const db = new PrismaClient();
const STAMP = Date.now();
const ALL = [...PLATFORM_FEATURES];
const email = (who: string) => `zz-sets-${who}-${STAMP}@test.invalid`;
const ids = { shut: "", pupil: "", pupilMembership: "", bare: "", bareMembership: "", teacherMembership: "", guardian: "", stranger: "", strangerChild: "", strangerChildMembership: "", classId: "", topicId: "", assignmentId: "", opener: "", openerMembership: "", open: "", openChild: "", openChildMembership: "", openAssignmentId: "" };
const people: string[] = [];
/** The suite's own served questions, by id: an empty list until one is made, and what their removal goes by. */
const questions: string[] = [];
/** The family's sets door, loaded before any case resets the modules (so it shares this file's session and cookies); null where there is none. */
let setsGet: ((request: Request) => Promise<Response>) | null = null;

const get = (path: string) => new Request(`http://localhost${path}`);
const post = (path: string, body: unknown) => new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function as(userId: string, opts: { schoolId?: string | null; role: "STUDENT" | "PARENT" }): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(userId, opts);
  return (await getSession()) as ActiveContext;
}

/** The session the page modules read, stood in for: as person-plans.test.ts draws a layout. */
function mockSession(ctx: { userId: string; schoolId: string | null; role: string; membershipId: string | null }) {
  vi.resetModules();
  vi.doMock("@/lib/session", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/session")>()),
    getSession: async () => ({ user: { id: ctx.userId, isSuperuser: false, prefs: { locale: "en" } }, schoolId: ctx.schoolId, role: ctx.role, membershipId: ctx.membershipId, sessionId: "zz" }),
  }));
}
function unmockSession() {
  vi.doUnmock("@/lib/session");
  vi.resetModules();
}

beforeAll(async () => {
  setsGet = (await import("@/app/api/v1/family/practice/once/route").catch(() => null))?.GET ?? null;
  // Not enabled: practice is hidden from a pupil there without the plan.
  ids.shut = (await db.school.create({ data: { name: `ZZ Sets ${STAMP}`, slug: `zz-sets-${STAMP}`, code: `ZST${String(STAMP).slice(-6)}`, contactEmail: email("school"), timezone: "Asia/Kolkata", isTestFixture: true }, select: { id: true } })).id;
  const user = async (who: string) => {
    const id = (await db.user.create({ data: { name: `ZZ Sets ${who}`, email: email(who), isTestFixture: true }, select: { id: true } })).id;
    people.push(id);
    return id;
  };
  ids.pupil = await user("pupil");
  ids.bare = await user("bare");
  ids.guardian = await user("guardian");
  ids.stranger = await user("stranger");
  ids.strangerChild = await user("stranger-child");
  const teacher = await user("teacher");
  ids.pupilMembership = (await db.membership.create({ data: { userId: ids.pupil, schoolId: ids.shut, role: "STUDENT", status: "ACTIVE", studentCode: `ZST1${STAMP}`, gradeLevel: "5" }, select: { id: true } })).id;
  ids.bareMembership = (await db.membership.create({ data: { userId: ids.bare, schoolId: ids.shut, role: "STUDENT", status: "ACTIVE", studentCode: `ZST2${STAMP}`, gradeLevel: "5" }, select: { id: true } })).id;
  ids.strangerChildMembership = (await db.membership.create({ data: { userId: ids.strangerChild, schoolId: ids.shut, role: "STUDENT", status: "ACTIVE", studentCode: `ZST3${STAMP}`, gradeLevel: "5" }, select: { id: true } })).id;
  ids.teacherMembership = (await db.membership.create({ data: { userId: teacher, schoolId: ids.shut, role: "TEACHER", status: "ACTIVE" }, select: { id: true } })).id;
  for (const [parent, child] of [[ids.guardian, ids.pupilMembership], [ids.stranger, ids.strangerChildMembership]] as const) {
    await db.membership.create({ data: { userId: parent, schoolId: ids.shut, role: "PARENT", status: "ACTIVE" } });
    await db.guardianship.create({ data: { parentUserId: parent, studentMembershipId: child, studentSchoolId: ids.shut, status: "ACTIVE" } });
  }
  // One class with the pupil in it and a set assigned to it; the bare pupil is in no class.
  ids.classId = (await db.class.create({ data: { schoolId: ids.shut, name: `ZZ Sets Class ${STAMP}`, gradeLevel: "5", joinCode: `ZST${String(STAMP).slice(-6)}` }, select: { id: true } })).id;
  await db.classTeacher.create({ data: { classId: ids.classId, schoolId: ids.shut, teacherMembershipId: ids.teacherMembership, role: "LEAD" } });
  await db.enrollment.create({ data: { classId: ids.classId, schoolId: ids.shut, studentMembershipId: ids.pupilMembership, status: "ACTIVE" } });
  ids.topicId = (await db.quizTopic.create({ data: { subject: "MATHS", classLevel: 5, chapter: "ZZ Sets", name: `ZZ Sets Fractions ${STAMP}`, slug: `zz-sets-fractions-${STAMP}`, summary: "ZZ halves." }, select: { id: true } })).id;
  ids.assignmentId = (await db.practiceAssignment.create({ data: { schoolId: ids.shut, classId: ids.classId, topicId: ids.topicId, targetLevel: 2, createdById: ids.teacherMembership }, select: { id: true } })).id;
  // One served question on the chapter, so that a set has something to draw; and a second pupil of the class, whose own the open is.
  questions.push((await db.quizQuestion.create({ data: { topicId: ids.topicId, difficulty: 2, stem: "ZZ Sets question?", choices: JSON.stringify(["right", "wrong", "also wrong"]), answerIndex: 0, solution: "ZZ working.", source: "test", licence: "test" }, select: { id: true } })).id);
  ids.opener = await user("opener");
  ids.openerMembership = (await db.membership.create({ data: { userId: ids.opener, schoolId: ids.shut, role: "STUDENT", status: "ACTIVE", studentCode: `ZST4${STAMP}`, gradeLevel: "5" }, select: { id: true } })).id;
  await db.enrollment.create({ data: { classId: ids.classId, schoolId: ids.shut, studentMembershipId: ids.openerMembership, status: "ACTIVE" } });
  // A second school, enabled for its students: one more child of the guardian's, without the plan, in a class with a set of the same chapter.
  ids.open = (await db.school.create({ data: { name: `ZZ Sets Open ${STAMP}`, slug: `zz-sets-open-${STAMP}`, code: `ZSU${String(STAMP).slice(-6)}`, contactEmail: email("open-school"), timezone: "Asia/Kolkata", isTestFixture: true, studentPlanOpen: true }, select: { id: true } })).id;
  ids.openChild = await user("open-child");
  const openTeacher = await user("open-teacher");
  ids.openChildMembership = (await db.membership.create({ data: { userId: ids.openChild, schoolId: ids.open, role: "STUDENT", status: "ACTIVE", studentCode: `ZST5${STAMP}`, gradeLevel: "5" }, select: { id: true } })).id;
  const openTeacherMembership = (await db.membership.create({ data: { userId: openTeacher, schoolId: ids.open, role: "TEACHER", status: "ACTIVE" }, select: { id: true } })).id;
  await db.membership.create({ data: { userId: ids.guardian, schoolId: ids.open, role: "PARENT", status: "ACTIVE" } });
  await db.guardianship.create({ data: { parentUserId: ids.guardian, studentMembershipId: ids.openChildMembership, studentSchoolId: ids.open, status: "ACTIVE" } });
  const openClass = (await db.class.create({ data: { schoolId: ids.open, name: `ZZ Sets Open Class ${STAMP}`, gradeLevel: "5", joinCode: `ZSU${String(STAMP).slice(-6)}` }, select: { id: true } })).id;
  await db.classTeacher.create({ data: { classId: openClass, schoolId: ids.open, teacherMembershipId: openTeacherMembership, role: "LEAD" } });
  await db.enrollment.create({ data: { classId: openClass, schoolId: ids.open, studentMembershipId: ids.openChildMembership, status: "ACTIVE" } });
  ids.openAssignmentId = (await db.practiceAssignment.create({ data: { schoolId: ids.open, classId: openClass, topicId: ids.topicId, targetLevel: 2, createdById: openTeacherMembership }, select: { id: true } })).id;
}, 60_000);

afterEach(() => {
  setFeaturesForTests(ALL);
  setActivePlansForTests([]);
});

afterAll(async () => {
  setFeaturesForTests(ALL);
  setActivePlansForTests([]);
  __resetCookies();
  __setHeaders({});
  // Each school's id is the empty text until that school is made, and the questions' list is empty until one is: every
  // removal here names what it removes, whatever the set-up reached.
  const schools = [ids.shut, ids.open];
  await db.practiceOnce.deleteMany({ where: { schoolId: { in: schools } } });
  await db.practiceAssignment.deleteMany({ where: { schoolId: { in: schools } } });
  await db.quizQuestion.deleteMany({ where: { id: { in: questions } } });
  await db.quizTopic.deleteMany({ where: { id: ids.topicId } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: schools } } });
  await db.classTeacher.deleteMany({ where: { schoolId: { in: schools } } });
  await db.class.deleteMany({ where: { schoolId: { in: schools } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }] } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
}, 60_000);

describe("the assigned sets on their own (decision 0012, decision 8)", () => {
  it("a hidden pupil with a set: the Practice layout draws the sets alone, worded with nothing of a plan, the pages under it draw nothing, the entry stays, and /api/v1/me says a set is assigned", async () => {
    setActivePlansForTests(["STUDENT"]);
    mockSession({ userId: ids.pupil, schoolId: ids.shut, role: "STUDENT", membershipId: ids.pupilMembership });
    try {
      const { default: Layout } = await import("@/app/(app)/student/practice/layout");
      const { OnceSetsCard } = await import("@/components/practice/once-sets");
      const { PlanCard } = await import("@/components/plan-card");
      const drawn = (await Layout({ children: React.createElement("p", null, "ZZ the page") })) as React.ReactElement<{ hidden?: boolean }>;
      expect(drawn.type).toBe(OnceSetsCard);
      expect(drawn.type).not.toBe(PlanCard);
      expect(drawn.props.hidden).toBe(true);
      const { default: Practice } = await import("@/app/(app)/student/practice/page");
      const { default: Journey } = await import("@/app/(app)/student/practice/journey/page");
      const { default: Revision } = await import("@/app/(app)/student/practice/revision/page");
      const { default: Topic } = await import("@/app/(app)/student/practice/[slug]/page");
      expect(await Practice({ searchParams: Promise.resolve({}) })).toBeNull();
      expect(await Journey()).toBeNull();
      expect(await Revision()).toBeNull();
      expect(await Topic({ params: Promise.resolve({ slug: `zz-sets-fractions-${STAMP}` }) })).toBeNull();
      const { menuFeaturesFor } = await import("@/lib/practice-once");
      expect(await menuFeaturesFor((await (await import("@/lib/session")).getSession()) as never)).toContain("QUESTION_BANK");
    } finally {
      unmockSession();
    }
    await as(ids.pupil, { schoolId: ids.shut, role: "STUDENT" });
    const me = await (await meGet()).json();
    expect(me.hidden).toMatchObject({ onceSets: true });
    expect(me.hidden.features).toContain("QUESTION_BANK");
  });

  it("a hidden pupil with no set: the Practice layout is not found and the entry is gone; the gate passes the set's own open door for a pupil with a set on the platform's switch alone", async () => {
    setActivePlansForTests(["STUDENT"]);
    mockSession({ userId: ids.bare, schoolId: ids.shut, role: "STUDENT", membershipId: ids.bareMembership });
    try {
      const { default: Layout } = await import("@/app/(app)/student/practice/layout");
      await expect(Layout({ children: React.createElement("p", null, "ZZ the page") })).rejects.toMatchObject({ digest: PAGE_NOT_FOUND_DIGEST });
      const { menuFeaturesFor } = await import("@/lib/practice-once");
      expect(await menuFeaturesFor((await (await import("@/lib/session")).getSession()) as never)).not.toContain("QUESTION_BANK");
    } finally {
      unmockSession();
    }
    expect(await gateRequest("POST /api/v1/practice/once", { role: "STUDENT", schoolId: ids.shut, userId: ids.pupil })).toBe("pass");
  });

  it("a guardian of a hidden child: the web's practice page draws the child's sets alone, worded with nothing of a plan, and no card", async () => {
    setActivePlansForTests(["STUDENT"]);
    mockSession({ userId: ids.guardian, schoolId: null, role: "PARENT", membershipId: null });
    try {
      const { default: Page } = await import("@/app/(app)/parent/practice/page");
      const { ChildOnceSetsCard } = await import("@/components/practice/child-once-sets");
      const { PlanCard } = await import("@/components/plan-card");
      const drawn = (await Page({ searchParams: Promise.resolve({ child: ids.pupilMembership }) } as never)) as React.ReactElement<{ children: React.ReactElement<{ hidden?: boolean; studentMembershipId?: string }>[] }>;
      const parts = React.Children.toArray(drawn.props.children) as React.ReactElement<{ hidden?: boolean; studentMembershipId?: string }>[];
      expect(parts.some((p) => p.type === PlanCard)).toBe(false);
      const sets = parts.find((p) => p.type === ChildOnceSetsCard);
      expect(sets?.props).toMatchObject({ hidden: true, studentMembershipId: ids.pupilMembership });
    } finally {
      unmockSession();
    }
  });

  it("the family's sets door answers a guardian for their own child without the plan, hidden or not, refuses another family's child, and is closed while the feature is off for everyone", async () => {
    setActivePlansForTests(["STUDENT"]);
    expect(setsGet, "the family's sets door").not.toBeNull();
    await as(ids.guardian, { role: "PARENT" });
    const own = await setsGet!(get(`/api/v1/family/practice/once?childId=${ids.pupilMembership}`));
    expect(own.status).toBe(200);
    const body = practiceOnceListSchema.parse(await own.json());
    expect(body.sets.map((s) => s.assignmentId)).toEqual([ids.assignmentId]);
    expect(body.sets[0]).toMatchObject({ state: "NOT_OPENED", answered: 0 });
    // The guardian's other child, without the plan at the school enabled for its students: the same door, that child's one set.
    const enabled = await setsGet!(get(`/api/v1/family/practice/once?childId=${ids.openChildMembership}`));
    expect(enabled.status).toBe(200);
    const theirs = practiceOnceListSchema.parse(await enabled.json()).sets;
    expect([theirs.map((s) => s.assignmentId), theirs[0]?.state, theirs[0]?.answered]).toEqual([[ids.openAssignmentId], "NOT_OPENED", 0]);
    // Practice is hidden from the child at the school not enabled, and not from the child at the enabled one.
    const hiddenFrom = async (userId: string, schoolId: string) =>
      (await planLockStateFor("QUESTION_BANK", { userId, role: "STUDENT", schoolId }))?.hidden;
    const where = [await hiddenFrom(ids.pupil, ids.shut), await hiddenFrom(ids.openChild, ids.open)];
    expect(where, "hidden, not hidden").toEqual([true, false]);
    expect((await setsGet!(get(`/api/v1/family/practice/once?childId=${ids.strangerChildMembership}`))).status).toBe(404);
    // Plan-free: the gate, which is not told the child, asks the switch alone; off for everyone, it is closed.
    expect(await gateRequest("GET /api/v1/family/practice/once", { role: "PARENT", schoolId: null, userId: ids.guardian })).toBe("pass");
    setFeaturesForTests(ALL.filter((code) => code !== "QUESTION_BANK"));
    await expect(gateRequest("GET /api/v1/family/practice/once", { role: "PARENT", schoolId: null, userId: ids.guardian })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a pupil from whom practice is hidden opens an assigned set once through the set's own door: 200 with the one question drawn, one row of the attempt, and a second open reads the same row back", async () => {
    setActivePlansForTests(["STUDENT"]);
    await as(ids.opener, { schoolId: ids.shut, role: "STUDENT" });
    const me = await (await meGet()).json();
    expect(me.hidden.features).toContain("QUESTION_BANK");
    const rows = () => db.practiceOnce.count({ where: { studentMembershipId: ids.openerMembership, assignmentId: ids.assignmentId } });
    expect(await rows()).toBe(0);
    const first = await oncePost(post("/api/v1/practice/once", { assignmentId: ids.assignmentId }));
    expect(first.status).toBe(200);
    const opened = practiceOnceSchema.parse(await first.json());
    expect([opened.set.state, opened.set.total, opened.set.answered], "the open").toEqual(["OPEN", 1, 0]);
    expect(opened.question?.questionId).toBe(questions[0]);
    expect(await rows()).toBe(1);
    const second = await oncePost(post("/api/v1/practice/once", { assignmentId: ids.assignmentId }));
    expect(second.status).toBe(200);
    expect(practiceOnceSchema.parse(await second.json()).onceId).toBe(opened.onceId);
    expect(await rows()).toBe(1);
  });

  it("the search follows the menu for a pupil from whom practice is hidden: with a set assigned it offers /student/practice, and with none it does not", async () => {
    setActivePlansForTests(["STUDENT"]);
    const pagesFor = async (userId: string) => {
      const ctx = await as(userId, { schoolId: ids.shut, role: "STUDENT" });
      return (await searchEverything(ctx, { q: "/student/practice", limit: 50 })).pages.map((h) => h.href);
    };
    const withSet = await pagesFor(ids.pupil);
    const withNone = await pagesFor(ids.bare);
    const word = (pages: string[]) => (pages.includes("/student/practice") ? "found" : "none");
    expect([word(withSet), word(withNone)], "with a set, with none").toEqual(["found", "none"]);
    expect(withNone).toEqual([]);
  });
});
