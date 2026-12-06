import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { AccessError } from "@/lib/tenancy";
import {
  suspendMembership,
  reinstateMembership,
  suspendedSchoolsFor,
} from "@/lib/membership";
import type { ActiveContext } from "@/lib/session";

/**
 * Pausing somebody's access to a school.
 *
 * WHAT THESE TESTS CAN AND CANNOT SHOW. The suite connects as the database
 * OWNER, so row-level security is not in force: nothing here proves that a
 * paused person's queries come back empty. That is a fact about Postgres, it
 * lives in `npm run rls:verify` and in the route sweep, and it is the half that
 * actually does the revoking.
 *
 * What this file proves is the half a refactor breaks silently — the guards. A
 * suspension that works but lets a school pause its own last admin produces a
 * green test suite and a school nobody can get back into.
 *
 * The three that matter, and each has its own describe block below:
 *   * a school can never end up with no admin;
 *   * a suspension is school-scoped and touches nothing else;
 *   * nothing is deleted.
 *
 * On two ZZ schools of the suite's own, with its own ZZ people; everything it writes is at those schools or on those
 * people, and all of it is removed afterwards.
 */

const db = new PrismaClient();

function ctx(over: Partial<ActiveContext> & { userId: string }): ActiveContext {
  return {
    sessionId: "test-session",
    membershipId: over.membershipId ?? null,
    schoolId: over.schoolId ?? null,
    role: over.role ?? null,
    user: {
      id: over.userId,
      name: "Test",
      preferredName: null,
      email: null,
      avatarKey: null,
      isMinor: false,
      isSuperuser: false,
      isAppAdmin: false,
      prefs: {
        theme: "system",
        contrast: "normal",
        font: "default",
        motion: "full",
        locale: "en",
        channels: { push: false, email: false },
        quietHours: null,
      },
    },
  };
}

/** One stamp per run: every name, address, slug and code the suite makes carries it. */
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Membership ${TAG}`;
/** Every school, person and place the suite makes, for its clean-up. */
const madeSchools: string[] = [];
const madePeople: string[] = [];
const madePlaces: string[] = [];

let aId: string;
let bId: string;
let admin: ActiveContext;
let otherSchoolAdmin: ActiveContext;
let teacher: ActiveContext;
let teacherMembershipId: string;
let studentMembershipId: string;
let studentUserId: string;
let adminMembershipId: string;
let otherAdminMembershipId: string;

/** A second admin, so the last-admin guard is not tripping on the first one alone. */
let secondAdminMembershipId: string;

/** Somebody with a membership in BOTH schools, for the blast-radius tests. */
let bothSchoolsUserId: string;
let bothAtA: string;
let bothAtB: string;

async function school(tag: string, timezone: string) {
  const id = (
    await db.school.create({
      data: {
        name: `${PREFIX} ${tag}`,
        slug: `zz-membership-${tag.toLowerCase()}-${TAG}`,
        code: `ZZMB${tag}${String(STAMP).slice(-6)}`,
        contactEmail: `zz-membership-${tag.toLowerCase()}-${STAMP}@test.invalid`,
        timezone,
        isTestFixture: true,
        verifiedAt: new Date(),
      },
      select: { id: true },
    })
  ).id;
  madeSchools.push(id);
  return id;
}

async function person(tag: string) {
  const id = (
    await db.user.create({
      data: { name: `${PREFIX} ${tag}`, email: `zz-membership-${tag.toLowerCase().replace(/ /g, "-")}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true },
      select: { id: true },
    })
  ).id;
  madePeople.push(id);
  return id;
}

async function place(userId: string, schoolId: string, role: string) {
  const id = (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
  madePlaces.push(id);
  return id;
}

beforeAll(async () => {
  aId = await school("A", "Europe/London");
  bId = await school("B", "America/New_York");

  const adminUserId = await person("Admin");
  const teacherUserId = await person("Teacher");
  const otherAdminUserId = await person("Other Admin");
  studentUserId = await person("Pupil");

  adminMembershipId = await place(adminUserId, aId, "ADMIN");
  teacherMembershipId = await place(teacherUserId, aId, "TEACHER");
  otherAdminMembershipId = await place(otherAdminUserId, bId, "ADMIN");
  studentMembershipId = await place(studentUserId, aId, "STUDENT");

  // The pupil's enrolment, one attendance mark and one mark, so that what "nothing is deleted" counts is there to count.
  const classId = (await db.class.create({ data: { schoolId: aId, name: `${PREFIX} 5A`, joinCode: `ZZMB${String(STAMP).slice(-6)}` }, select: { id: true } })).id;
  await db.enrollment.create({ data: { classId, schoolId: aId, studentMembershipId } });
  const sessionId = (await db.attendanceSession.create({ data: { schoolId: aId, classId, dateKey: "2026-11-02" }, select: { id: true } })).id;
  await db.attendanceRecord.create({ data: { sessionId, schoolId: aId, studentMembershipId, status: "PRESENT" } });
  const assignmentId = (await db.assignment.create({ data: { schoolId: aId, classId, authorMembershipId: teacherMembershipId, title: `${PREFIX} paper` }, select: { id: true } })).id;
  await db.grade.create({ data: { schoolId: aId, assignmentId, studentMembershipId } });

  admin = ctx({
    userId: adminUserId,
    membershipId: adminMembershipId,
    schoolId: aId,
    role: "ADMIN",
  });
  teacher = ctx({
    userId: teacherUserId,
    membershipId: teacherMembershipId,
    schoolId: aId,
    role: "TEACHER",
  });
  otherSchoolAdmin = ctx({
    userId: otherAdminUserId,
    membershipId: otherAdminMembershipId,
    schoolId: bId,
    role: "ADMIN",
  });

  // A second admin at the first school. Without one, every admin-suspension test would be
  // testing the last-admin guard rather than the thing it meant to test.
  secondAdminMembershipId = await place(await person("Second Admin"), aId, "ADMIN");

  // One person, two schools. This is the case the whole design turns on.
  bothSchoolsUserId = await person("Works At Both");
  bothAtA = await place(bothSchoolsUserId, aId, "TEACHER");
  bothAtB = await place(bothSchoolsUserId, bId, "TEACHER");
});

/** Everything back to ACTIVE, so no test can depend on another's leftovers: the suite's own places alone. */
afterEach(async () => {
  await db.membership.updateMany({
    where: { id: { in: madePlaces } },
    data: { status: "ACTIVE", suspendedAt: null, suspendedReason: null },
  });
});

afterAll(async () => {
  // The suite's own alone, by its lists: its schools' log and the rows with no school written by its people, their
  // notices, then what hangs on its places and classes, the places, the schools and the people.
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: madeSchools } }, { schoolId: null, actorUserId: { in: madePeople } }] } });
  await db.notification.deleteMany({ where: { userId: { in: madePeople } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: madeSchools } } });
  await db.grade.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.attendanceRecord.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.attendanceSession.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.assignment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.class.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.school.deleteMany({ where: { id: { in: madeSchools } } });
  await db.user.deleteMany({ where: { id: { in: madePeople } } });
  await db.$disconnect();
});

const REASON = "Repeated abusive messages to another pupil";

describe("pausing somebody", () => {
  it("flips them to SUSPENDED and records when and why", async () => {
    const result = await suspendMembership(admin, teacherMembershipId, REASON);
    expect(result.ok).toBe(true);

    const row = await db.membership.findUniqueOrThrow({ where: { id: teacherMembershipId } });
    expect(row.status).toBe("SUSPENDED");
    expect(row.suspendedAt).not.toBeNull();
    expect(row.suspendedReason).toBe(REASON);
  });

  it("writes an audit entry naming who did it", async () => {
    await suspendMembership(admin, teacherMembershipId, REASON);
    const entry = await db.auditLog.findFirst({
      where: { action: "membership.suspend", targetId: teacherMembershipId },
      orderBy: { createdAt: "desc" },
    });
    expect(entry).not.toBeNull();
    expect(entry!.actorUserId).toBe(admin.user.id);
  });

  it("⚠ will not proceed without a stated reason", async () => {
    // A suspension nobody wrote a reason for is one nobody can review or appeal.
    for (const reason of ["", "   ", "x"]) {
      const result = await suspendMembership(admin, teacherMembershipId, reason);
      expect(result.ok).toBe(false);
    }
    const row = await db.membership.findUniqueOrThrow({ where: { id: teacherMembershipId } });
    expect(row.status).toBe("ACTIVE");
  });

  it("refuses to pause somebody already paused", async () => {
    await suspendMembership(admin, teacherMembershipId, REASON);
    const again = await suspendMembership(admin, teacherMembershipId, "Second thoughts");
    expect(again.ok).toBe(false);

    // The original reason must survive — the second call must not overwrite it.
    const row = await db.membership.findUniqueOrThrow({ where: { id: teacherMembershipId } });
    expect(row.suspendedReason).toBe(REASON);
  });

  it("truncates a very long reason rather than rejecting it", async () => {
    await suspendMembership(admin, teacherMembershipId, "n".repeat(900));
    const row = await db.membership.findUniqueOrThrow({ where: { id: teacherMembershipId } });
    expect(row.suspendedReason!.length).toBe(500);
  });
});

describe("⚠ a school can never end up with no admin", () => {
  it("refuses to let an admin pause themselves", async () => {
    // The single most likely way to lock a school out, and always a mistake
    // rather than a decision.
    const result = await suspendMembership(admin, adminMembershipId, REASON);
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ errorKey: "refusal.pauseSelf" });

    const row = await db.membership.findUniqueOrThrow({ where: { id: adminMembershipId } });
    expect(row.status).toBe("ACTIVE");
  });

  it("⚠ refuses to pause the last remaining admin", async () => {
    // Take the second admin out first, so the first admin is genuinely alone.
    await db.membership.update({
      where: { id: secondAdminMembershipId },
      data: { status: "SUSPENDED", suspendedAt: new Date() },
    });

    const secondAdminCtx = ctx({
      userId: (await db.membership.findUniqueOrThrow({ where: { id: secondAdminMembershipId } }))
        .userId,
      membershipId: secondAdminMembershipId,
      schoolId: aId,
      role: "ADMIN",
    });

    const result = await suspendMembership(secondAdminCtx, adminMembershipId, REASON);
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ errorKey: "refusal.onlyAdminLeft" });

    const row = await db.membership.findUniqueOrThrow({ where: { id: adminMembershipId } });
    expect(row.status).toBe("ACTIVE");
  });

  it("allows pausing an admin while another active one remains", async () => {
    const result = await suspendMembership(admin, secondAdminMembershipId, REASON);
    expect(result.ok).toBe(true);
  });

  it("⚠ serialises behind a lock on the school, so two at once cannot race", async () => {
    // THE OBVIOUS VERSION OF THIS TEST DOES NOT WORK. Firing two suspensions
    // through Promise.all and asserting that only one succeeds passes whether
    // or not the lock is there, because nothing forces the two transactions to
    // actually overlap — they usually serialise on their own and the second one
    // reads the first one's committed result. Removing the lock left it green.
    //
    // So this asserts the lock's observable behaviour instead: while another
    // transaction holds the school row, a suspension WAITS. That is the
    // property the race depends on, and it fails the moment the lock goes.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    // FOR NO KEY UPDATE, not FOR UPDATE, and the difference is the whole test.
    // Writing rows that reference School — an AuditLog entry, for instance —
    // makes Postgres take a FOR KEY SHARE lock on the parent to check the
    // foreign key. FOR KEY SHARE conflicts with FOR UPDATE, so a holder using
    // FOR UPDATE blocks the suspension whether or not this file locks anything,
    // and the first version of this test passed with the lock deleted.
    //
    // FOR NO KEY UPDATE conflicts with FOR UPDATE but NOT with FOR KEY SHARE.
    // So it blocks exactly one thing: the explicit lock in `suspendMembership`.
    const holder = db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "School" WHERE id = ${aId} FOR NO KEY UPDATE`;
        await gate;
      },
      { timeout: 10_000 },
    );

    // Let the holder actually take the lock before racing anything against it.
    await new Promise((resolve) => setTimeout(resolve, 150));

    let settled = false;
    const attempt = suspendMembership(admin, secondAdminMembershipId, REASON).then((result) => {
      settled = true;
      return result;
    });

    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(settled, "the suspension ran straight through a held lock").toBe(false);

    release();
    await holder;

    // ...and once the lock is free it completes normally rather than erroring.
    expect((await attempt).ok).toBe(true);
  });

  it("⚠ leaves at least one admin standing when two are attempted together", async () => {
    // Weaker than the lock test above and kept for the outcome it names: however
    // the interleaving falls out, the school still has a way back in.
    const secondUserId = (
      await db.membership.findUniqueOrThrow({ where: { id: secondAdminMembershipId } })
    ).userId;
    const secondAdminCtx = ctx({
      userId: secondUserId,
      membershipId: secondAdminMembershipId,
      schoolId: aId,
      role: "ADMIN",
    });

    const [a, b] = await Promise.all([
      suspendMembership(admin, secondAdminMembershipId, REASON),
      suspendMembership(secondAdminCtx, adminMembershipId, REASON),
    ]);

    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);

    const remaining = await db.membership.count({
      where: { schoolId: aId, role: "ADMIN", status: "ACTIVE", leftAt: null },
    });
    expect(remaining).toBeGreaterThanOrEqual(1);
  });
});

describe("⚠ it is school-scoped, and nothing wider", () => {
  it("refuses a membership belonging to another school", async () => {
    // The id is real; it is simply not this admin's to touch. It must read as
    // "not in this school", never as somebody else's teacher.
    const result = await suspendMembership(admin, otherAdminMembershipId, REASON);
    expect(result.ok).toBe(false);

    const row = await db.membership.findUniqueOrThrow({ where: { id: otherAdminMembershipId } });
    expect(row.status).toBe("ACTIVE");
  });

  it("⚠ pausing at one school leaves the same person's other school untouched", async () => {
    // The reason `User.disabledAt` is not reachable from here. One school must
    // not be able to lock somebody out of another.
    await suspendMembership(admin, bothAtA, REASON);

    const atA = await db.membership.findUniqueOrThrow({ where: { id: bothAtA } });
    const atB = await db.membership.findUniqueOrThrow({ where: { id: bothAtB } });
    expect(atA.status).toBe("SUSPENDED");
    expect(atB.status).toBe("ACTIVE");
  });

  it("⚠ never touches the user account itself", async () => {
    await suspendMembership(admin, bothAtA, REASON);
    const user = await db.user.findUniqueOrThrow({ where: { id: bothSchoolsUserId } });
    // disabledAt is the global kill switch and belongs to whoever runs the
    // server. A school admin reaching it would be a privilege escalation.
    expect(user.disabledAt).toBeNull();
  });

  it("refuses a teacher, however senior", async () => {
    await expect(suspendMembership(teacher, studentMembershipId, REASON)).rejects.toBeInstanceOf(
      AccessError,
    );
  });

  it("refuses an admin with no active school on the session", async () => {
    const roleless = ctx({ userId: admin.user.id, role: "ADMIN", schoolId: null });
    await expect(
      suspendMembership(roleless, teacherMembershipId, REASON),
    ).rejects.toBeInstanceOf(AccessError);
  });

  it("refuses an admin of the OTHER school reaching in", async () => {
    const result = await suspendMembership(otherSchoolAdmin, teacherMembershipId, REASON);
    expect(result.ok).toBe(false);
    const row = await db.membership.findUniqueOrThrow({ where: { id: teacherMembershipId } });
    expect(row.status).toBe("ACTIVE");
  });
});

describe("⚠ nothing is deleted", () => {
  it("leaves marks, attendance and enrolments exactly where they were", async () => {
    const before = await Promise.all([
      db.grade.count({ where: { studentMembershipId } }),
      db.attendanceRecord.count({ where: { studentMembershipId } }),
      db.enrollment.count({ where: { studentMembershipId } }),
    ]);

    await suspendMembership(admin, studentMembershipId, "Under investigation");

    const after = await Promise.all([
      db.grade.count({ where: { studentMembershipId } }),
      db.attendanceRecord.count({ where: { studentMembershipId } }),
      db.enrollment.count({ where: { studentMembershipId } }),
    ]);
    expect(after).toEqual(before);
  });

  it("leaves the membership row itself, so restoring is one write", async () => {
    await suspendMembership(admin, studentMembershipId, "Under investigation");
    const row = await db.membership.findUnique({ where: { id: studentMembershipId } });
    expect(row).not.toBeNull();
    expect(row!.leftAt).toBeNull();
  });
});

describe("restoring", () => {
  it("puts them back and clears the reason with it", async () => {
    await suspendMembership(admin, teacherMembershipId, REASON);
    const result = await reinstateMembership(admin, teacherMembershipId);
    expect(result.ok).toBe(true);

    const row = await db.membership.findUniqueOrThrow({ where: { id: teacherMembershipId } });
    expect(row.status).toBe("ACTIVE");
    // A lifted suspension is not a note left on the file.
    expect(row.suspendedAt).toBeNull();
    expect(row.suspendedReason).toBeNull();
  });

  it("is audited too", async () => {
    await suspendMembership(admin, teacherMembershipId, REASON);
    await reinstateMembership(admin, teacherMembershipId);
    const entry = await db.auditLog.findFirst({
      where: { action: "membership.reinstate", targetId: teacherMembershipId },
      orderBy: { createdAt: "desc" },
    });
    expect(entry).not.toBeNull();
  });

  it("refuses somebody who is not paused", async () => {
    const result = await reinstateMembership(admin, teacherMembershipId);
    expect(result.ok).toBe(false);
  });

  it("⚠ refuses across a school boundary, same as pausing", async () => {
    await db.membership.update({
      where: { id: otherAdminMembershipId },
      data: { status: "SUSPENDED", suspendedAt: new Date() },
    });
    const result = await reinstateMembership(admin, otherAdminMembershipId);
    expect(result.ok).toBe(false);

    const row = await db.membership.findUniqueOrThrow({ where: { id: otherAdminMembershipId } });
    expect(row.status).toBe("SUSPENDED");
  });

  it("refuses a teacher", async () => {
    await suspendMembership(admin, studentMembershipId, REASON);
    await expect(reinstateMembership(teacher, studentMembershipId)).rejects.toBeInstanceOf(
      AccessError,
    );
  });
});

describe("what the paused person is told", () => {
  it("names the school that paused them", async () => {
    await suspendMembership(admin, bothAtA, REASON);
    const schools = await suspendedSchoolsFor(bothSchoolsUserId);

    expect(schools).toHaveLength(1);
    expect(schools[0]!.schoolName).toBe(`${PREFIX} A`);
    expect(schools[0]!.at).not.toBeNull();
  });

  it("⚠ lists only the schools that paused them, not the ones that did not", async () => {
    await suspendMembership(admin, bothAtA, REASON);
    const schools = await suspendedSchoolsFor(bothSchoolsUserId);
    expect(schools.map((s) => s.schoolId)).not.toContain(bId);
  });

  it("says nothing at all for somebody who was never paused", async () => {
    expect(await suspendedSchoolsFor(studentUserId)).toEqual([]);
  });

  it("goes quiet again once access is restored", async () => {
    await suspendMembership(admin, bothAtA, REASON);
    await reinstateMembership(admin, bothAtA);
    expect(await suspendedSchoolsFor(bothSchoolsUserId)).toEqual([]);
  });
});
