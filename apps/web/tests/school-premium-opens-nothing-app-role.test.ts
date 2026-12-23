/**
 * NO SCHOOL'S PREMIUM OPENS A FEATURE, AS THE APPLICATION ROLE (decision 0012, decision 1). A pupil and a teacher at a
 * school whose premium columns say on, for its students and its teachers, with the Student and Teacher plans asked for in
 * the suite's own scope (setActivePlansForTests). At a school enabled for its students and its teachers, each meets the
 * plan's lock, the card, as anyone without the plan does there; at the same school enabled for nobody, each meets the
 * hiding of decision 3 (point 22), answered as if the feature were not there. Either way the lock is what it is at that
 * school with its premium off: nothing of a school opens a feature.
 *
 * src/lib/db.ts connects as the app role (DATABASE_URL put back to it before anything imports db.ts). The lock is asked
 * under the person's own session cookie, as that person's request would ask it, so every read it makes is bound to that
 * person and that school. Set-up, clean-up and every read-back go through a second, owner client. Skipped where the
 * configuration has one role.
 *
 * One ZZ school marked as a test fixture and two ZZ-named accounts of this suite's own, removed afterwards by the lists
 * of their ids.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const ENV = await vi.hoisted(async () => {
  const app = process.env.DATABASE_APP_URL;
  const admin = process.env.DATABASE_ADMIN_URL;
  let appUser: string | null = null;
  try {
    if (app && admin && new URL(app).username !== new URL(admin).username) appUser = new URL(app).username;
  } catch {
    appUser = null;
  }
  if (appUser) process.env.DATABASE_URL = app;
  return { appUser, admin };
});

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { PrismaClient } from "@prisma/client";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { db } from "@/lib/db";
import { createSession, getSession } from "@/lib/session";
import { planLockStateFor, setActivePlansForTests } from "@/lib/person-plans";
import { plansPageView } from "@/lib/pass-orders";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Premium Opens Nothing ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-premium-opens-nothing-${who}-${STAMP}@test.invalid`;
const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];

/** An account of this suite: its address proved and no date of birth. */
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const id = (await owner.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, emailVerifiedAt: new Date(), birthdate: null, isMinor: false, ...data }, select: { id: true } })).id;
  people.push(id);
  return id;
}

/** Work done as a person in their role at the suite's school: under that person's session cookie, the session removed again by its id. */
async function signedIn<T>(userId: string, role: "STUDENT" | "TEACHER", work: () => Promise<T>): Promise<T> {
  __resetCookies();
  __setHeaders({});
  const own = await createSession(userId, { schoolId: ids.school!, role });
  try {
    return await work();
  } finally {
    __resetCookies();
    await owner.session.deleteMany({ where: { id: own } });
  }
}

/** What the pupil meets at the Student plan's question bank, and the teacher at the Teacher plan's job board, each under their own session. */
const met = async () => ({
  pupil: await signedIn(ids.pupil!, "STUDENT", () => planLockStateFor("QUESTION_BANK", { userId: ids.pupil!, role: "STUDENT", schoolId: ids.school! })),
  teacher: await signedIn(ids.teacher!, "TEACHER", () => planLockStateFor("JOB_BOARD", { userId: ids.teacher!, role: "TEACHER", schoolId: ids.school! })),
});
/** The school's two enrolment switches and its two premium switches, set through the owner client. */
const setSchool = (data: { studentPlanOpen?: boolean; teacherPlanOpen?: boolean; premiumStudents?: boolean; premiumTeachers?: boolean }) => owner.school.update({ where: { id: ids.school! }, data, select: { id: true } });

beforeAll(async () => {
  if (!ENV.appUser) return;
  ids.school = (
    await owner.school.create({
      data: { isTestFixture: true, name: `${PREFIX} School`, slug: `zz-premium-opens-nothing-${STAMP}`, code: `ZPN0${TAIL}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata", premiumStudents: true, premiumTeachers: true },
      select: { id: true },
    })
  ).id;
  schools.push(ids.school);
  ids.pupil = await person("Pupil", { isMinor: true });
  await owner.membership.create({ data: { userId: ids.pupil, schoolId: ids.school, role: "STUDENT", status: "ACTIVE", studentCode: `ZPN${TAIL.slice(-6)}-1` } });
  ids.teacher = await person("Teacher");
  await owner.membership.create({ data: { userId: ids.teacher, schoolId: ids.school, role: "TEACHER", status: "ACTIVE" } });
}, 60_000);

afterEach(() => {
  setActivePlansForTests([]);
});

afterAll(async () => {
  setActivePlansForTests([]);
  __resetCookies();
  __setHeaders({});
  if (schools.length > 0 || people.length > 0) {
    await owner.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
    await owner.notification.deleteMany({ where: { userId: { in: people } } });
    await owner.session.deleteMany({ where: { userId: { in: people } } });
    // The school's own rows go with it: each place on its roll.
    await owner.school.deleteMany({ where: { id: { in: schools } } });
    await owner.user.deleteMany({ where: { id: { in: people } } });
  }
  await owner.$disconnect();
}, 60_000);

describe.skipIf(!ENV.appUser)("no school's premium opens a feature, at a school enabled for its students and teachers or for nobody, as the application role", () => {
  it("arrange: the app's own client is the app role, which neither owns the tables nor bypasses row security", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean; superuser: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass, r.rolsuper AS superuser FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false, superuser: false });
  });

  it("at a school enabled for its students and its teachers, with its premium on for both, a pupil and a teacher without the plan each meet the plan's card, as with its premium off", async () => {
    setActivePlansForTests(["STUDENT", "TEACHER"]);
    await setSchool({ studentPlanOpen: true, teacherPlanOpen: true, premiumStudents: true, premiumTeachers: true });
    const on = await met();
    await setSchool({ premiumStudents: false, premiumTeachers: false });
    const off = await met();
    await setSchool({ premiumStudents: true, premiumTeachers: true });
    expect(on, "with the school's premium on: each the card").toEqual({ pupil: { plan: "STUDENT", hidden: false }, teacher: { plan: "TEACHER", hidden: false } });
    expect(on, "as with its premium off").toEqual(off);
  });

  it("at a school enabled for nobody, with its premium on for both, a pupil and a teacher without the plan each meet the hiding, as with its premium off", async () => {
    setActivePlansForTests(["STUDENT", "TEACHER"]);
    await setSchool({ studentPlanOpen: false, teacherPlanOpen: false, premiumStudents: true, premiumTeachers: true });
    const on = await met();
    await setSchool({ premiumStudents: false, premiumTeachers: false });
    const off = await met();
    await setSchool({ premiumStudents: true, premiumTeachers: true });
    expect(on, "with the school's premium on: each hidden").toEqual({ pupil: { plan: "STUDENT", hidden: true }, teacher: { plan: "TEACHER", hidden: true } });
    expect(on, "as with its premium off").toEqual(off);
  });

  it("the Plans page at a school enabled for nobody, with its premium on for both: a pupil and a teacher each have the Student and Teacher plans' cards left out, and no plan of their own priced there", async () => {
    setActivePlansForTests(["STUDENT", "TEACHER"]);
    await setSchool({ studentPlanOpen: false, teacherPlanOpen: false, premiumStudents: true, premiumTeachers: true });
    const page = (userId: string, role: "STUDENT" | "TEACHER") =>
      signedIn(userId, role, async () => {
        const view = await plansPageView((await getSession())!, {});
        return { hideSchoolPlans: view.hideSchoolPlans, own: view.own };
      });
    expect({ pupil: await page(ids.pupil!, "STUDENT"), teacher: await page(ids.teacher!, "TEACHER") }).toEqual({ pupil: { hideSchoolPlans: true, own: null }, teacher: { hideSchoolPlans: true, own: null } });
  });
});
