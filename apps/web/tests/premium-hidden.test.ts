/**
 * HIDDEN AT A SCHOOL THAT IS NOT ENABLED (decision 0012, decision 3 and point 22). A STUDENT or TEACHER without the plan,
 * at a school not enabled for their role's plan, is answered as if the feature were not there: its doors 404 FEATURE_OFF
 * as a feature switched off for everyone, its pages not found, its menu entry, its search hits and the Vidura button
 * gone, /api/v1/me naming it hidden and never locked, the marketplace's platform rows and lock gone. A plan held works
 * anywhere; the hidden step comes after every step of the lock, so nothing is hidden while the plan is not asked for, and
 * the Expert plan, which has no school, is never hidden. A school enabled for Students meets the card whatever its
 * status: the enrolment is tied to nothing else.
 *
 * On ZZ schools, people and competitions of this suite's own, removed after. The plans asked for are named per case
 * (setActivePlansForTests); the features are all on unless a case says otherwise (tests/setup.ts).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { PrismaClient } from "@prisma/client";
import { PERSON_PLANS, PLAN_FEATURES, PLATFORM_FEATURES, apiErrorSchema, meSchema, type FeatureCode, type PlanCode } from "@edulink/contracts";
import { ENDPOINTS } from "@/lib/api-catalog";
import { featuresOf, type Endpoint } from "@/lib/api-catalog/types";
import { gateRequest } from "@/lib/role-gate";
import { FeatureHiddenError, FeatureOffError, PAGE_NOT_FOUND_DIGEST, PlanRequiredError } from "@/lib/access-error";
import { apiFailure } from "@/lib/api-v1";
import { accessTo, assertChildMayUse, featuresShown, hiddenFor, lockedFor, mayUse, setFeaturesForTests } from "@/lib/platform-features";
import { setActivePlansForTests } from "@/lib/person-plans";
import { assertQuestionGigOpen } from "@/lib/question-gig";
import { listCompetitions } from "@/lib/competitions";
import { searchEverything } from "@/lib/search";
import { hiddenByFeature, NAV } from "@/lib/nav";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { translator } from "@/lib/i18n/dictionary";
import { doorGate, type GateState } from "../scripts/sweep-features";
import { GET as meGet } from "@/app/api/v1/me/route";
import { GET as competitionGet } from "@/app/api/v1/shared/competitions/[competitionId]/route";
import { POST as enterPost } from "@/app/api/v1/shared/competitions/[competitionId]/enter/route";

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");
const db = new PrismaClient();
const STAMP = Date.now();
const DAY = 86_400_000;
const ALL = [...PLATFORM_FEATURES];
const email = (who: string) => `zz-hidden-${who}-${STAMP}@test.invalid`;
const ids = { shut: "", suspended: "", ended: "", enabled: "", college: "", pupil: "", pupilMembership: "", teacher: "", head: "", guardian: "", pupilSuspended: "", pupilEnded: "", pupilEnabled: "", platform: "", own: "" };
const people: string[] = [];
const schools: string[] = [];

const post = (path: string, body: string) => new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json" }, body });
const get = (path: string) => new Request(`http://localhost${path}`);
const p = (competitionId: string) => ({ params: Promise.resolve({ competitionId }) });

async function as(userId: string, opts: { schoolId?: string | null; role: "STUDENT" | "TEACHER" | "PRINCIPAL" | "PARENT" }): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(userId, opts);
  return (await getSession()) as ActiveContext;
}

/** The first catalogued door of a feature that this role reaches, asks the plan (not planFree) and leaves the decision to the gate. */
function doorFor(feature: FeatureCode, role: string, method = "GET"): Endpoint {
  const door = ENDPOINTS.find((e) => e.method === method && e.path.startsWith("/api/v1/") && featuresOf(e).includes(feature) && !e.planFree && !e.featureInHandler && Array.isArray(e.access) && (e.access as readonly string[]).includes(role));
  if (!door) throw new Error(`no ${method} door of ${feature} for ${role}`);
  return door;
}
const routeOf = (e: Endpoint) => `${e.method} ${e.path.replace(/\{[^}]+\}/g, "zz")}`;

/** What the session's gate makes of a door for this person: through, or its refusal. */
async function gate(e: Endpoint, who: { role: string; schoolId: string | null; userId: string | null }): Promise<"pass" | Error> {
  try {
    return (await gateRequest(routeOf(e), who as never)) as "pass";
  } catch (error) {
    return error as Error;
  }
}

async function school(key: keyof typeof ids, data: Record<string, unknown>) {
  const id = (await db.school.create({
    data: { name: `ZZ Hidden ${key} ${STAMP}`, slug: `zz-hidden-${key.toLowerCase()}-${STAMP}`, code: `ZH${schools.length}${String(STAMP).slice(-5)}`, contactEmail: email(`school-${key.toLowerCase()}`), timezone: "Asia/Kolkata", isTestFixture: true, ...data },
    select: { id: true },
  })).id;
  ids[key] = id;
  schools.push(id);
  return id;
}
async function person(key: keyof typeof ids, name: string) {
  ids[key] = (await db.user.create({ data: { name, email: email(key.toLowerCase()), isTestFixture: true }, select: { id: true } })).id;
  people.push(ids[key]);
  return ids[key];
}

beforeAll(async () => {
  // Not enabled: both enrolment switches off, as every school is until the operator says otherwise.
  await school("shut", {});
  // Enabled for Students, Suspended and Ended, its terms not set: the enrolment is tied to nothing else (decision 7).
  await school("suspended", { studentPlanOpen: true, subscriptionStatus: "SUSPENDED", termsSetAt: null });
  await school("ended", { studentPlanOpen: true, subscriptionStatus: "ENDED", termsSetAt: null });
  // Enabled for both; and a college whose Teachers switch is on in the row, which a college's teachers never read.
  await school("enabled", { studentPlanOpen: true, teacherPlanOpen: true });
  await school("college", { kind: "COLLEGE", studentPlanOpen: true, teacherPlanOpen: true });
  await person("pupil", "ZZ Hidden Pupil");
  await person("teacher", "ZZ Hidden Teacher");
  await person("head", "ZZ Hidden Head");
  await person("guardian", "ZZ Hidden Guardian");
  await person("pupilSuspended", "ZZ Hidden Pupil Suspended");
  await person("pupilEnded", "ZZ Hidden Pupil Ended");
  await person("pupilEnabled", "ZZ Hidden Pupil Enabled");
  ids.pupilMembership = (await db.membership.create({ data: { userId: ids.pupil, schoolId: ids.shut, role: "STUDENT", status: "ACTIVE", studentCode: `ZH1${STAMP}`, gradeLevel: "7" }, select: { id: true } })).id;
  await db.membership.create({ data: { userId: ids.teacher, schoolId: ids.shut, role: "TEACHER", status: "ACTIVE" } });
  await db.membership.create({ data: { userId: ids.head, schoolId: ids.shut, role: "PRINCIPAL", status: "ACTIVE" } });
  await db.membership.create({ data: { userId: ids.guardian, schoolId: ids.shut, role: "PARENT", status: "ACTIVE" } });
  await db.guardianship.create({ data: { parentUserId: ids.guardian, studentMembershipId: ids.pupilMembership, studentSchoolId: ids.shut, status: "ACTIVE" } });
  await db.membership.create({ data: { userId: ids.pupilSuspended, schoolId: ids.suspended, role: "STUDENT", status: "ACTIVE", studentCode: `ZH2${STAMP}`, gradeLevel: "7" } });
  await db.membership.create({ data: { userId: ids.pupilEnded, schoolId: ids.ended, role: "STUDENT", status: "ACTIVE", studentCode: `ZH3${STAMP}`, gradeLevel: "7" } });
  await db.membership.create({ data: { userId: ids.pupilEnabled, schoolId: ids.enabled, role: "STUDENT", status: "ACTIVE", studentCode: `ZH4${STAMP}`, gradeLevel: "7" } });
  ids.platform = (await db.competition.create({ data: { organizerSchoolId: null, organizerName: "ZZ Hidden Trust", title: `ZZ Hidden platform ${STAMP}`, summary: "ZZ", status: "PUBLISHED", requiresParentConsent: false, enrolmentOpen: true }, select: { id: true } })).id;
  ids.own = (await db.competition.create({ data: { organizerSchoolId: ids.shut, organizerName: "ZZ Hidden", title: `ZZ Hidden own ${STAMP}`, summary: "ZZ", status: "PUBLISHED", requiresParentConsent: false, enrolmentOpen: true }, select: { id: true } })).id;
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
  await db.competitionEntry.deleteMany({ where: { competitionId: { in: [ids.platform, ids.own] } } });
  await db.competition.deleteMany({ where: { id: { in: [ids.platform, ids.own] } } });
  await db.entitlement.deleteMany({ where: { userId: { in: people } } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }] } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
}, 60_000);

const pupilAtShut = () => ({ role: "STUDENT" as const, schoolId: ids.shut, userId: ids.pupil });
const teacherAtShut = () => ({ role: "TEACHER" as const, schoolId: ids.shut, userId: ids.teacher });

describe("hidden at a school that is not enabled (decision 0012, decision 3)", () => {
  it("a pupil without the plan: a practice door answers 404 FEATURE_OFF in off's own words; /api/v1/me names practice hidden and never locked; given the plan free, the door lets them through", async () => {
    setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
    const practice = doorFor("QUESTION_BANK", "STUDENT");
    const refused = await gate(practice, pupilAtShut());
    const res = await apiFailure(refused, "test");
    expect(res.status).toBe(404);
    expect(res.headers.get("x-edulink-code")).toBe("FEATURE_OFF");
    expect(apiErrorSchema.parse(await res.json())).toMatchObject({ code: "FEATURE_OFF", error: t("platformFeatures.refuseOff") });
    expect(refused).not.toBeInstanceOf(PlanRequiredError);
    expect(refused).toBeInstanceOf(FeatureHiddenError);

    await as(ids.pupil, { schoolId: ids.shut, role: "STUDENT" });
    const me = meSchema.parse(await (await meGet()).json());
    const studentPlan = PLAN_FEATURES.STUDENT.filter((f) => ALL.includes(f));
    expect(me.features).toEqual(expect.arrayContaining(studentPlan));
    expect(me.locked?.filter((f) => studentPlan.includes(f))).toEqual([]);
    expect([...(me.hidden?.features ?? [])].sort()).toEqual([...studentPlan].sort());
    expect(me.hidden?.onceSets).toBe(false);

    const given = await db.entitlement.create({ data: { userId: ids.pupil, feature: "QUESTION_BANK", source: "GRANT", planCode: "STUDENT", validFrom: new Date(Date.now() - DAY), validTo: new Date(Date.now() + DAY) }, select: { id: true } });
    try {
      expect(await gate(practice, pupilAtShut())).toBe("pass");
      expect(await hiddenFor({ userId: ids.pupil, schoolId: ids.shut, role: "STUDENT" })).toEqual([]);
    } finally {
      await db.entitlement.delete({ where: { id: given.id } });
    }
  });

  it("a pupil without the plan: the Practice layout is not found, never the card", async () => {
    setActivePlansForTests(["STUDENT"]);
    vi.resetModules();
    vi.doMock("@/lib/session", async (importOriginal) => ({
      ...(await importOriginal<typeof import("@/lib/session")>()),
      getSession: async () => ({ user: { id: ids.pupil, isSuperuser: false }, schoolId: ids.shut, role: "STUDENT", membershipId: ids.pupilMembership, sessionId: "zz" }),
    }));
    try {
      const { default: Layout } = await import("@/app/(app)/student/practice/layout");
      await expect(Layout({ children: React.createElement("p", null, "ZZ the page") })).rejects.toMatchObject({ digest: PAGE_NOT_FOUND_DIGEST });
    } finally {
      vi.doUnmock("@/lib/session");
      vi.resetModules();
    }
  });

  it("a teacher without the plan likewise, for the job board and the question gig; the head of the same school as for anyone", async () => {
    setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
    for (const feature of ["JOB_BOARD", "QUESTION_GIG"] as const) {
      const refused = await gate(doorFor(feature, "TEACHER"), teacherAtShut());
      expect((await apiFailure(refused, "test")).status, feature).toBe(404);
      expect(refused, feature).toBeInstanceOf(FeatureHiddenError);
    }
    await expect(assertQuestionGigOpen(teacherAtShut())).rejects.toBeInstanceOf(FeatureHiddenError);
    await expect(assertQuestionGigOpen(teacherAtShut())).rejects.toMatchObject({ key: "quizReview.gigClosed" });
    // The head needs no plan: the office's job board as for anyone.
    expect(await gate(doorFor("JOB_BOARD", "PRINCIPAL"), { role: "PRINCIPAL", schoolId: ids.shut, userId: ids.head })).toBe("pass");
  });

  it("guards: that hidden teacher still reads the marketplace's list and a platform competition's page, and that hidden pupil still sees a school's open vacancies", async () => {
    setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
    const teacher = await as(ids.teacher, { schoolId: ids.shut, role: "TEACHER" });
    const list = await listCompetitions(teacher);
    expect(list.platform.map((c) => c.id)).toContain(ids.platform);
    expect(list.platformLock).toBeNull();
    expect((await competitionGet(get(`/api/v1/shared/competitions/${ids.platform}`), p(ids.platform))).status).toBe(200);
    // A school's public profile draws its open vacancies where the reader may use the job board (explore/[schoolId]).
    expect(await mayUse("JOB_BOARD", { userId: ids.pupil, schoolId: ids.shut, role: "STUDENT" })).toBe(true);
  });

  it("the expert without the Expert plan: 402, as before (a guard)", async () => {
    setActivePlansForTests(["STUDENT", "TEACHER", "EXPERT"]);
    const refused = await gate(doorFor("EXPERT_SESSIONS", "EXPERT"), { role: "EXPERT", schoolId: null, userId: null });
    expect(refused).toBeInstanceOf(PlanRequiredError);
    expect((await apiFailure(refused, "test")).status).toBe(402);
  });

  it("a pupil without the plan at a school enabled for Students and Suspended, and at one Ended, its terms not set: the card's 402, never the hiding", async () => {
    setActivePlansForTests(["STUDENT"]);
    for (const [schoolId, userId] of [[ids.suspended, ids.pupilSuspended], [ids.ended, ids.pupilEnded]] as const) {
      const refused = await gate(doorFor("QUESTION_BANK", "STUDENT"), { role: "STUDENT", schoolId, userId });
      expect(refused).toBeInstanceOf(PlanRequiredError);
      expect((await apiFailure(refused, "test")).status).toBe(402);
      expect(await accessTo(["QUESTION_BANK"], { role: "STUDENT", schoolId, userId })).toEqual({ state: "plan", feature: "QUESTION_BANK", plan: "STUDENT" });
    }
  });

  it("the marketplace for a hidden pupil: no platform competition and no lock in its list, the school's own still there; a platform competition's page and its entry not found; a guardian's entry of that child not found", async () => {
    setActivePlansForTests(["STUDENT"]);
    const pupil = await as(ids.pupil, { schoolId: ids.shut, role: "STUDENT" });
    const list = await listCompetitions(pupil);
    expect(list.platform).toEqual([]);
    expect(list.platformLock).toBeNull();
    expect(list.school.map((c) => c.id)).toContain(ids.own);
    const detail = await competitionGet(get(`/api/v1/shared/competitions/${ids.platform}`), p(ids.platform));
    expect(detail.status).toBe(404);
    expect(await detail.json()).toMatchObject({ code: "FEATURE_OFF" });
    const entered = await enterPost(post(`/api/v1/shared/competitions/${ids.platform}/enter`, ""), p(ids.platform));
    expect(entered.status).toBe(404);
    await as(ids.guardian, { role: "PARENT" });
    const byGuardian = await enterPost(post(`/api/v1/shared/competitions/${ids.platform}/enter`, JSON.stringify({ studentMembershipId: ids.pupilMembership })), p(ids.platform));
    expect(byGuardian.status).toBe(404);
    expect(await byGuardian.json()).toMatchObject({ code: "FEATURE_OFF" });
    // The guardian's reading of the child's practice (the family door): 404 FEATURE_OFF, never 402.
    await expect(assertChildMayUse("QUESTION_BANK", ids.pupilMembership)).rejects.toBeInstanceOf(FeatureHiddenError);
    expect(await db.competitionEntry.count({ where: { competitionId: ids.platform } })).toBe(0);
  });

  it("the search offers no hidden page, the menu keeps no entry of a hidden feature, and the Vidura button has nothing to draw; an enabled school's pupil without the plan keeps both, behind the card", async () => {
    setActivePlansForTests(["STUDENT"]);
    const hidden = await as(ids.pupil, { schoolId: ids.shut, role: "STUDENT" });
    expect((await searchEverything(hidden, { q: "/student/practice", limit: 50 })).pages.map((h) => h.href)).toEqual([]);
    expect(hiddenByFeature(NAV.STUDENT, await featuresShown(hidden))).toContain("/student/practice");
    expect((await accessTo(["ASSISTANT"], hidden)).state).toBe("hidden");
    const locked = await as(ids.pupilEnabled, { schoolId: ids.enabled, role: "STUDENT" });
    expect((await searchEverything(locked, { q: "/student/practice", limit: 50 })).pages.map((h) => h.href)).toContain("/student/practice");
    expect(hiddenByFeature(NAV.STUDENT, await featuresShown(locked))).not.toContain("/student/practice");
    expect((await accessTo(["ASSISTANT"], locked)).state).toBe("plan");
    expect(await lockedFor(locked)).toEqual(expect.arrayContaining(["QUESTION_BANK", "ASSISTANT"]));
  });

  it("the sweeps' model and the session's gate agree on every feature door, for each role at a school not enabled, one enabled for both, one for Students alone, a college, and none", async () => {
    setActivePlansForTests([...PERSON_PLANS]);
    const s: GateState = {
      on: new Set(ALL),
      activePlans: new Set<PlanCode>(PERSON_PLANS),
      entitled: new Map(),
      plansOpen: new Map([
        [ids.enabled, new Set<PlanCode>(["STUDENT", "TEACHER"])],
        [ids.suspended, new Set<PlanCode>(["STUDENT"])],
        [ids.college, new Set<PlanCode>(["STUDENT"])],
      ]),
    };
    const doors = ENDPOINTS.filter((e) => featuresOf(e).length > 0 && e.path.startsWith("/api/v1/"));
    const seen = new Set<string>();
    for (const schoolId of [ids.shut, ids.enabled, ids.suspended, ids.college, null]) {
      for (const role of ["STUDENT", "TEACHER", "PRINCIPAL", "EXPERT"]) {
        for (const e of doors) {
          const got = await gate(e, { role, schoolId, userId: null });
          // By name: the hidden refusal is a FeatureOffError of its own name.
          const state = got === "pass" ? "open" : got.name === "FeatureHiddenError" ? "hidden" : got instanceof FeatureOffError ? "off" : got instanceof PlanRequiredError ? "plan" : "open";
          expect(doorGate(e, { role, userId: null, schoolId }, s).state, `${e.method} ${e.path} as ${role} at ${schoolId ?? "no school"}`).toBe(state);
          seen.add(state);
        }
      }
    }
    expect([...seen].sort()).toEqual(["hidden", "open", "plan"]);
  }, 30_000);

  it("guards: with the plan not asked for the door lets the pupil through, and with the feature switched off for everyone it answers off's FEATURE_OFF, as before", async () => {
    setActivePlansForTests([]);
    expect(await gate(doorFor("QUESTION_BANK", "STUDENT"), pupilAtShut())).toBe("pass");
    setActivePlansForTests(["STUDENT"]);
    setFeaturesForTests(ALL.filter((f) => f !== "QUESTION_BANK"));
    const off = await gate(doorFor("QUESTION_BANK", "STUDENT"), pupilAtShut());
    expect(off).toBeInstanceOf(FeatureOffError);
    expect((await apiFailure(off, "test")).status).toBe(404);
  });

  it("neither of those is the hidden state: nothing is named hidden while the plan is not asked for, and a feature off for everyone is off's own refusal", async () => {
    setActivePlansForTests([]);
    expect(await hiddenFor({ userId: ids.pupil, schoolId: ids.shut, role: "STUDENT" })).toEqual([]);
    setActivePlansForTests(["STUDENT"]);
    setFeaturesForTests(ALL.filter((f) => f !== "QUESTION_BANK"));
    expect(await gate(doorFor("QUESTION_BANK", "STUDENT"), pupilAtShut())).not.toBeInstanceOf(FeatureHiddenError);
  });
});
