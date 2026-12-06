import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { ActiveContext } from "@/lib/session";
import { schoolCode } from "@/lib/codes";
import { SCHOOL_CODE_JOINS } from "@/lib/rate-limit";

/**
 * Joining with a code ON THE ACCOUNT YOU ALREADY HAVE. The sign-up wizard
 * mints a user; this must not. What holds: the signed-in user ASKS, and once
 * the office has let them in gains a pupil membership (and the class) on
 * their own id; asking and being let in twice makes no second membership; a
 * parent's account and a staff account at that school are refused with a
 * sentence.
 *
 * On a ZZ school of the suite's own, with its own ZZ people; everything it writes is at that school, on those people or
 * on the account its sign-up wizard case makes, which it finds by the stamped name it gives, and all of it is removed
 * afterwards.
 */

const db = new PrismaClient();

let current: ActiveContext | null = null;
vi.mock("@/lib/session", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/session")>();
  return {
    ...real,
    getSession: async () => current,
    createSession: async () => "test-session",
  };
});
vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/rate-limit")>();
  return { ...real, consumeByCaller: async () => ({ allowed: true, retryAfterSeconds: 0 }) };
});

function ctx(over: Partial<ActiveContext> & { userId: string; name: string }): ActiveContext {
  return {
    sessionId: "test-session",
    membershipId: over.membershipId ?? null,
    schoolId: over.schoolId ?? null,
    role: over.role ?? null,
    user: {
      id: over.userId, name: over.name, preferredName: null, email: null, avatarKey: null,
      isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null },
    },
  };
}

/** One stamp per run: the name of every school and person the suite makes, and every address, slug and code, carry it. */
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Join Existing ${TAG}`;
/** The name the wizard's case gives its child: "ZZ Wizard Pupil", whose first twelve letters make the handle the case expects, then the run's tag. */
const WIZARD_NAME = `ZZ Wizard Pupil ${TAG}`;
/** Every school and person the suite makes, for its clean-up. */
const madeSchools: string[] = [];
const madePeople: string[] = [];

let aId: string;
let classId: string;
let classCode: string;
let pupilUserId: string;
let parentUserId: string;
let teacherUserId: string;
let office: ActiveContext;

async function person(tag: string, extra: { birthdate?: Date } = {}) {
  const id = (
    await db.user.create({
      data: { name: `${PREFIX} ${tag}`, email: `zz-join-existing-${tag.toLowerCase().replace(/ /g, "-")}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, ...extra },
      select: { id: true },
    })
  ).id;
  madePeople.push(id);
  return id;
}

async function place(userId: string, schoolId: string, role: string) {
  return (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
}

/** Asks with the code, as the pupil, and has the office let them in. */
async function joinAndBeLetIn(): Promise<void> {
  const { joinWithMyAccount } = await import("@/app/join/actions");
  const { decideJoin } = await import("@/lib/join-requests");
  current = ctx({ userId: pupilUserId, name: "ZZ Join Pupil" });
  expect(await joinWithMyAccount(classCode)).toMatchObject({ ok: true, redirectTo: "/join/waiting" });
  const request = await db.joinRequest.findFirstOrThrow({ where: { userId: pupilUserId, status: "PENDING" } });
  await decideJoin(office, request.id, "APPROVE");
}

beforeAll(async () => {
  aId = (
    await db.school.create({
      data: {
        name: `${PREFIX} A`,
        slug: `zz-join-existing-a-${TAG}`,
        code: `ZZJXA${String(STAMP).slice(-6)}`,
        contactEmail: `zz-join-existing-a-${STAMP}@test.invalid`,
        timezone: "Europe/London",
        isTestFixture: true,
        verifiedAt: new Date(),
      },
      select: { id: true },
    })
  ).id;
  madeSchools.push(aId);
  const klass = await db.class.create({
    data: { schoolId: aId, name: "ZZ Join Test Class", gradeLevel: "5", joinCode: `ZZJXC${String(STAMP).slice(-6)}` },
  });
  classId = klass.id;
  classCode = klass.joinCode;

  // The pupil, on an account of their own with no place anywhere.
  pupilUserId = await person("Pupil", { birthdate: new Date("2014-02-02T00:00:00Z") });

  // A parent's account: it guards a pupil of the school.
  parentUserId = await person("Parent");
  const guardedPupilId = await place(await person("Guarded Pupil"), aId, "STUDENT");
  await db.guardianship.create({
    data: { parentUserId, studentMembershipId: guardedPupilId, studentSchoolId: aId, status: "ACTIVE" },
  });

  // A teacher of the school, and the office: its admin.
  teacherUserId = await person("Teacher");
  await place(teacherUserId, aId, "TEACHER");
  const officeUserId = await person("Office");
  const officeMembershipId = await place(officeUserId, aId, "ADMIN");
  office = ctx({ userId: officeUserId, name: `${PREFIX} Office`, membershipId: officeMembershipId, schoolId: aId, role: "ADMIN" });
});

afterAll(async () => {
  // The suite's own alone, by its lists, with the accounts its wizard case made, found by the stamped name it gave them:
  // its school's log and the rows with no school whose actor is one of those people, their notices, the pupil's join
  // bucket, then the join requests, records, guardianships, enrolments, class and places at its school, the school and
  // the people.
  const wizard = (await db.user.findMany({ where: { name: WIZARD_NAME }, select: { id: true } })).map((u) => u.id);
  const everyone = [...madePeople, ...wizard];
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: madeSchools } }, { schoolId: null, actorUserId: { in: everyone } }] } });
  await db.notification.deleteMany({ where: { userId: { in: everyone } } });
  if (pupilUserId) await db.rateLimit.deleteMany({ where: { bucket: `join-school:${pupilUserId}` } });
  await db.joinRequest.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.schoolRecord.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: madeSchools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.class.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.school.deleteMany({ where: { id: { in: madeSchools } } });
  await db.user.deleteMany({ where: { id: { in: everyone } } });
  await db.$disconnect();
});

describe("joining with a code on an existing account", () => {
  it("⚠ asking makes a request and nothing else: no membership, no enrolment, no stand-in guardian", async () => {
    const { joinWithMyAccount } = await import("@/app/join/actions");
    current = ctx({ userId: pupilUserId, name: "ZZ Join Pupil" });
    expect(await joinWithMyAccount(classCode)).toMatchObject({ ok: true, redirectTo: "/join/waiting" });
    expect(await db.joinRequest.count({ where: { userId: pupilUserId, classId, status: "PENDING" } })).toBe(1);
    expect(await db.membership.count({ where: { userId: pupilUserId } })).toBe(0);
    expect(await db.enrollment.count({ where: { classId } })).toBe(0);
    await db.joinRequest.deleteMany({ where: { userId: pupilUserId } });
  });

  it("let in, it adds a pupil membership and the class to THIS user — no new account", async () => {
    const before = await db.user.count();
    await joinAndBeLetIn();
    expect(await db.user.count()).toBe(before);

    const m = await db.membership.findFirstOrThrow({ where: { userId: pupilUserId, schoolId: aId, role: "STUDENT" } });
    expect(m.status).toBe("ACTIVE");
    expect(m.studentCode).toMatch(/^STU-/);
    expect(await db.enrollment.count({ where: { classId, studentMembershipId: m.id, status: "ACTIVE" } })).toBe(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: pupilUserId } })).isMinor).toBe(true);
  });

  it("asking and being let in again enrols again without a second membership", async () => {
    await joinAndBeLetIn();
    expect(await db.membership.count({ where: { userId: pupilUserId, schoolId: aId, role: "STUDENT" } })).toBe(1);
  });

  it("⚠ coming back after leaving withdraws the old certificate, so a later departure can be recorded", async () => {
    const { recordDeparture } = await import("@/lib/school-record");
    const admin = office;
    const m = await db.membership.findFirstOrThrow({ where: { userId: pupilUserId, schoolId: aId, role: "STUDENT" } });

    expect((await recordDeparture(admin, m.id, { reason: "LEFT" })).ok).toBe(true);
    expect(await db.schoolRecord.count({ where: { studentMembershipId: m.id } })).toBe(1);

    await joinAndBeLetIn();
    expect((await db.membership.findUniqueOrThrow({ where: { id: m.id } })).leftAt).toBeNull();
    expect(await db.schoolRecord.count({ where: { studentMembershipId: m.id } })).toBe(0);
    // Withdrawn by closing, not deleting: its serial stays on the TC register (LIFECYCLE-7).
    expect(await db.schoolRecord.count({ where: { formerMembershipId: m.id, supersededReason: "READMITTED" } })).toBe(1);

    // And leaving again writes one fresh certificate, not a unique-index error.
    expect((await recordDeparture(admin, m.id, { reason: "TRANSFERRED" })).ok).toBe(true);
    expect(await db.schoolRecord.count({ where: { studentMembershipId: m.id } })).toBe(1);
    await db.schoolRecord.deleteMany({ where: { OR: [{ studentMembershipId: m.id }, { formerMembershipId: m.id }] } });
    await db.membership.update({ where: { id: m.id }, data: { leftAt: null } });
  });

  it("⚠ coming back after a suspension clears the stamp and the reason with the status", async () => {
    const m = await db.membership.findFirstOrThrow({ where: { userId: pupilUserId, schoolId: aId, role: "STUDENT" } });
    await db.membership.update({ where: { id: m.id }, data: { status: "SUSPENDED", suspendedAt: new Date(), suspendedReason: "test" } });

    // A paused pupil can no longer ask (TA-178): the request was filed before the pause, and the office lets them in.
    const { decideJoin } = await import("@/lib/join-requests");
    const request = await db.joinRequest.create({ data: { schoolId: aId, userId: pupilUserId, classId, via: "CLASS" } });
    await decideJoin(office, request.id, "APPROVE");
    const after = await db.membership.findUniqueOrThrow({ where: { id: m.id } });
    expect(after.status).toBe("ACTIVE");
    expect(after.suspendedAt).toBeNull();
    expect(after.suspendedReason).toBeNull();
  });

  it("⚠ refuses a parent's account", async () => {
    const { joinWithMyAccount } = await import("@/app/join/actions");
    current = ctx({ userId: parentUserId, name: "ZZ Join Parent" });
    const result = await joinWithMyAccount(classCode);
    expect(result.ok).toBe(false);
    expect(result.errors._form).toMatch(/parent/i);
    expect(await db.membership.count({ where: { userId: parentUserId } })).toBe(0);
  });

  it("⚠ refuses a member of staff at that school", async () => {
    const { joinWithMyAccount } = await import("@/app/join/actions");
    // A teacher of the school is refused; then the office, whose sentence
    // names the parent rule if they guard a child and the staff rule if not.
    current = ctx({ userId: teacherUserId, name: `${PREFIX} Teacher` });
    expect((await joinWithMyAccount(classCode)).ok).toBe(false);

    const officeUser = await db.user.findUniqueOrThrow({ where: { id: office.user.id } });
    const officeGuards = await db.guardianship.count({ where: { parentUserId: officeUser.id, status: "ACTIVE" } });
    current = ctx({ userId: officeUser.id, name: office.user.name });
    const result = await joinWithMyAccount(classCode);
    expect(result.ok).toBe(false);
    expect(result.errors._form).toMatch(officeGuards > 0 ? /parent/i : /staff post/i);
    expect(await db.membership.count({ where: { userId: officeUser.id, schoolId: aId, role: "STUDENT" } })).toBe(0);
  });

  it("⚠ refuses when nobody is signed in", async () => {
    const { joinWithMyAccount } = await import("@/app/join/actions");
    current = null;
    expect((await joinWithMyAccount(classCode)).ok).toBe(false);
  });
});

describe("⚠ the sign-up wizard, for a child with no account", () => {
  it("makes the account and a request — and no membership, no enrolment, nothing of the school", async () => {
    const { joinAsStudent } = await import("@/app/join/actions");
    current = null;
    const result = await joinAsStudent({ schoolCode: classCode, name: WIZARD_NAME, avatarKey: "preset:fox-sunset", birthdate: "2015-06-01", password: "Plum-Kettle-Orbit-42" });
    expect(result.ok, JSON.stringify(result.errors)).toBe(true);
    expect(result.redirectTo).toMatch(/^\/join\/waiting\?handle=zzwizardpupi\./);

    const made = await db.user.findFirstOrThrow({ where: { name: WIZARD_NAME }, orderBy: { createdAt: "desc" } });
    try {
      expect(made.isMinor).toBe(true);
      expect(await db.membership.count({ where: { userId: made.id } })).toBe(0);
      expect(await db.joinRequest.findFirst({ where: { userId: made.id }, select: { status: true, via: true, classId: true, schoolId: true } })).toEqual({
        status: "PENDING",
        via: "CLASS",
        classId,
        schoolId: aId,
      });
    } finally {
      await db.notification.deleteMany({ where: { userId: { in: madePeople }, titleVars: { contains: "ZZ Wizard" } } });
      await db.auditLog.deleteMany({ where: { actorUserId: made.id, OR: [{ schoolId: aId }, { schoolId: null }] } });
      await db.user.deleteMany({ where: { id: made.id } });
    }
  });
});

describe("⚠ a school code", () => {
  it("is minted with eight random characters after the name's prefix; class and pupil codes are unchanged", () => {
    const code = schoolCode("Riverside Primary");
    expect(code).toMatch(/^RIVER-[CDFGHJKMNPQRTVWXY3467]{4}-[CDFGHJKMNPQRTVWXY3467]{4}$/);
    expect(new Set(Array.from({ length: 20 }, () => schoolCode("Riverside Primary"))).size).toBe(20);
  });

  it("is limited per ACCOUNT, not only per address: the fifth join in a day is the last", async () => {
    const { joinWithMyAccount } = await import("@/app/join/actions");
    const ownSchool = await db.school.findFirstOrThrow({ where: { id: aId }, select: { code: true } });
    const bucket = `join-school:${pupilUserId}`;
    await db.rateLimit.deleteMany({ where: { bucket } });
    // Not on the roll: a pupil already there is told so, and asks for nothing.
    await db.enrollment.deleteMany({ where: { classId } });
    await db.guardianship.deleteMany({ where: { studentMembershipId: { in: (await db.membership.findMany({ where: { userId: pupilUserId }, select: { id: true } })).map((m) => m.id) } } });
    await db.membership.deleteMany({ where: { userId: pupilUserId } });
    current = ctx({ userId: pupilUserId, name: "ZZ Join Pupil" });
    try {
      for (let i = 0; i < SCHOOL_CODE_JOINS.limit; i += 1) {
        expect(await joinWithMyAccount(ownSchool.code)).toMatchObject({ ok: true });
      }
      const refused = await joinWithMyAccount(ownSchool.code);
      expect(refused.ok).toBe(false);
      expect(refused.errors.code).toMatch(/too many/i);
    } finally {
      await db.rateLimit.deleteMany({ where: { bucket } });
    }
  });
});
