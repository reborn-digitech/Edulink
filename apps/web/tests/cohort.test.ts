import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { AccessError } from "@/lib/tenancy";
import {
  assignTeacher,
  candidatesFor,
  enrolStudents,
  listCohort,
  removeFromCohort,
  unassignTeacher,
} from "@/lib/cohort";
import type { ActiveContext } from "@/lib/session";

/**
 * The children in a class, and the staff responsible for it.
 *
 * THE ONE THAT MATTERS is that taking a child off a roll does not erase what
 * they did in it. An Enrollment row is what every attendance record and every
 * mark in that class hangs off, so a `delete` here would tidy a list by removing
 * a term of somebody's history — and would do it silently, because nothing else
 * would fail. That has its own describe block below.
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
const PREFIX = `ZZ Cohort ${TAG}`;
const SPARE_CLASS = `${PREFIX} Test Class`;
/** Every school and person the suite makes, for its clean-up. */
const madeSchools: string[] = [];
const madePeople: string[] = [];

let aId: string;
let bId: string;
let classId: string;
let admin: ActiveContext;
let teacher: ActiveContext;
let otherSchoolAdmin: ActiveContext;
let teacherMembershipId: string;
let otherSchoolPupilId: string;

/** The suite's own pupils, for the roll. */
const pupilIds: string[] = [];

async function school(tag: string, timezone: string) {
  const id = (
    await db.school.create({
      data: {
        name: `${PREFIX} ${tag}`,
        slug: `zz-cohort-${tag.toLowerCase()}-${TAG}`,
        code: `ZZCH${tag}${String(STAMP).slice(-6)}`,
        contactEmail: `zz-cohort-${tag.toLowerCase()}-${STAMP}@test.invalid`,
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
      data: { name: `${PREFIX} ${tag}`, email: `zz-cohort-${tag.toLowerCase().replace(/ /g, "-")}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true },
      select: { id: true },
    })
  ).id;
  madePeople.push(id);
  return id;
}

async function place(userId: string, schoolId: string, role: string) {
  return (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
}

beforeAll(async () => {
  aId = await school("A", "Europe/London");
  bId = await school("B", "America/New_York");

  const adminUserId = await person("Admin");
  const teacherUserId = await person("Teacher");
  const otherAdminUserId = await person("Other Admin");
  const adminMembershipId = await place(adminUserId, aId, "ADMIN");
  teacherMembershipId = await place(teacherUserId, aId, "TEACHER");
  const otherAdminMembershipId = await place(otherAdminUserId, bId, "ADMIN");

  admin = ctx({ userId: adminUserId, membershipId: adminMembershipId, schoolId: aId, role: "ADMIN" });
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

  // A class of the suite's OWN, so nothing here touches a roll it did not make.
  classId = (
    await db.class.create({
      data: { schoolId: aId, name: SPARE_CLASS, gradeLevel: "5", section: "Z", joinCode: `ZZCH${String(STAMP).slice(-6)}` },
      select: { id: true },
    })
  ).id;

  // Three pupils who already sit in another class of the school, so that the candidates name the classes they are in.
  const otherClassId = (
    await db.class.create({
      data: { schoolId: aId, name: `${PREFIX} Other Class`, gradeLevel: "4", section: "Y", joinCode: `ZZCHO${String(STAMP).slice(-6)}` },
      select: { id: true },
    })
  ).id;
  for (const n of [1, 2, 3]) {
    const pupil = await place(await person(`Pupil ${n}`), aId, "STUDENT");
    await db.enrollment.create({ data: { classId: otherClassId, schoolId: aId, studentMembershipId: pupil } });
    pupilIds.push(pupil);
  }
  // A fourth pupil, of grade 4 and in the grade-4 class alone, whose name sorts first: the class is grade 5, so the
  // offer must still list this pupil, which the count of grades holds, and an order by name alone would offer it
  // first, where the grade-first order puts a grade-5 pupil first.
  const fourth = await place(await person("A Pupil"), aId, "STUDENT");
  await db.membership.update({ where: { id: fourth }, data: { gradeLevel: "4" } });
  await db.enrollment.create({ data: { classId: otherClassId, schoolId: aId, studentMembershipId: fourth } });

  otherSchoolPupilId = await place(await person("Other Pupil"), bId, "STUDENT");
  await place(await person("Other Teacher"), bId, "TEACHER");
});

afterEach(async () => {
  if (classId) {
    await db.enrollment.deleteMany({ where: { classId } });
    await db.classTeacher.deleteMany({ where: { classId } });
  }
});

afterAll(async () => {
  // The suite's own alone, by its lists: its schools' log and the rows with no school written by its people, their
  // notices, then what hangs on its places and classes, the places, the schools and the people.
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: madeSchools } }, { schoolId: null, actorUserId: { in: madePeople } }] } });
  await db.notification.deleteMany({ where: { userId: { in: madePeople } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: madeSchools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.classTeacher.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.class.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.school.deleteMany({ where: { id: { in: madeSchools } } });
  await db.user.deleteMany({ where: { id: { in: madePeople } } });
  await db.$disconnect();
});

describe("building a class roll", () => {
  it("adds several at once", async () => {
    const result = await enrolStudents(admin, classId, pupilIds);
    expect(result.ok).toBe(true);
    expect(result.added).toBe(pupilIds.length);
    expect(await listCohort(admin, classId)).toHaveLength(pupilIds.length);
  });

  it("is idempotent — adding the same child twice does not duplicate them", async () => {
    await enrolStudents(admin, classId, pupilIds);
    await enrolStudents(admin, classId, pupilIds);
    expect(await listCohort(admin, classId)).toHaveLength(pupilIds.length);
  });

  it("⚠ refuses a pupil from another school", async () => {
    const result = await enrolStudents(admin, classId, [otherSchoolPupilId]);
    expect(result.ok).toBe(false);
    expect(await listCohort(admin, classId)).toHaveLength(0);
  });

  it("⚠ refuses a teacher's membership id, however it arrived", async () => {
    // The id comes from the client. The role filter does not.
    const result = await enrolStudents(admin, classId, [teacherMembershipId]);
    expect(result.ok).toBe(false);
  });

  it("adds the valid ones and ignores the rest of a mixed list", async () => {
    const result = await enrolStudents(admin, classId, [...pupilIds, otherSchoolPupilId]);
    expect(result.ok).toBe(true);
    expect(result.added).toBe(pupilIds.length);
  });

  it("refuses an empty selection", async () => {
    expect((await enrolStudents(admin, classId, [])).ok).toBe(false);
  });

  it("⚠ is an admin's job — a teacher cannot re-roll their own class", async () => {
    await expect(enrolStudents(teacher, classId, pupilIds)).rejects.toBeInstanceOf(AccessError);
  });

  it("⚠ refuses a class in another school", async () => {
    await expect(enrolStudents(otherSchoolAdmin, classId, pupilIds)).rejects.toBeInstanceOf(
      AccessError,
    );
  });
});

describe("⚠ taking somebody off the roll keeps what they did", () => {
  it("marks the enrolment REMOVED rather than deleting it", async () => {
    await enrolStudents(admin, classId, pupilIds);
    const result = await removeFromCohort(admin, classId, pupilIds[0]!);
    expect(result.ok).toBe(true);

    // ⚠ The row survives. It is what every attendance record and mark in this
    // class hangs off — deleting it would take a term of history with it, and
    // nothing else in the app would fail loudly enough to notice.
    const row = await db.enrollment.findFirstOrThrow({
      where: { classId, studentMembershipId: pupilIds[0]! },
    });
    expect(row.status).toBe("REMOVED");
    expect(row.removedAt).not.toBeNull();
  });

  it("drops them out of the roll everybody reads", async () => {
    await enrolStudents(admin, classId, pupilIds);
    await removeFromCohort(admin, classId, pupilIds[0]!);
    const roll = await listCohort(admin, classId);
    expect(roll.map((m) => m.membershipId)).not.toContain(pupilIds[0]!);
    expect(roll).toHaveLength(pupilIds.length - 1);
  });

  it("⚠ re-adding revives the same row instead of colliding on the index", async () => {
    // (classId, studentMembershipId) is unique. A plain `create` on the way back
    // in would throw, and a child returning after half a term is ordinary.
    await enrolStudents(admin, classId, pupilIds);
    await removeFromCohort(admin, classId, pupilIds[0]!);

    const again = await enrolStudents(admin, classId, [pupilIds[0]!]);
    expect(again.ok).toBe(true);

    const rows = await db.enrollment.findMany({
      where: { classId, studentMembershipId: pupilIds[0]! },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe("ACTIVE");
    expect(rows[0]!.removedAt).toBeNull();
  });

  it("refuses to remove somebody who is not on the roll", async () => {
    expect((await removeFromCohort(admin, classId, pupilIds[0]!)).ok).toBe(false);
  });

  it("⚠ is an admin's job", async () => {
    await enrolStudents(admin, classId, pupilIds);
    await expect(removeFromCohort(teacher, classId, pupilIds[0]!)).rejects.toBeInstanceOf(
      AccessError,
    );
  });
});

describe("who is offered", () => {
  it("leaves out the children already in the class", async () => {
    const before = await candidatesFor(admin, classId);
    await enrolStudents(admin, classId, pupilIds);
    const after = await candidatesFor(admin, classId);

    expect(after.length).toBe(before.length - pupilIds.length);
    expect(after.map((c) => c.membershipId)).not.toContain(pupilIds[0]!);
  });

  it("⚠ suggests by grade rather than filtering by it", async () => {
    // A child repeating a year, or taking a subject a year up, must still be
    // addable. Ordering is a hint; a filter would be a rule.
    const candidates = await candidatesFor(admin, classId);
    const grades = new Set(candidates.map((c) => c.gradeLevel));
    expect(candidates.length).toBeGreaterThan(0);
    // The class is Grade 5, and pupils of other grades are still on the list.
    expect(grades.size).toBeGreaterThanOrEqual(2);
    if (candidates.some((c) => c.gradeLevel === "5")) {
      expect(candidates[0]!.gradeLevel).toBe("5");
    }
  });

  it("names the classes somebody is already in, rather than hiding them", async () => {
    const candidates = await candidatesFor(admin, classId);
    const withClasses = candidates.filter((c) => c.alreadyIn.length > 0);
    expect(withClasses.length).toBeGreaterThan(0);
  });

  it("narrows on a search", async () => {
    const all = await candidatesFor(admin, classId);
    const first = all[0]!;
    const found = await candidatesFor(admin, classId, first.name.split(" ")[0]!);
    expect(found.map((c) => c.membershipId)).toContain(first.membershipId);
  });

  it("⚠ never offers a pupil from another school", async () => {
    const candidates = await candidatesFor(admin, classId);
    expect(candidates.map((c) => c.membershipId)).not.toContain(otherSchoolPupilId);
  });
});

describe("assigning staff to a class", () => {
  it("makes somebody the class teacher, with register duty", async () => {
    const result = await assignTeacher(admin, classId, teacherMembershipId, { role: "LEAD" });
    expect(result.ok).toBe(true);

    const row = await db.classTeacher.findFirstOrThrow({
      where: { classId, teacherMembershipId },
    });
    expect(row.role).toBe("LEAD");
    // A class teacher takes the register unless told otherwise.
    expect(row.canTakeAttendance).toBe(true);
  });

  it("⚠ adds a co-teacher WITHOUT register duty by default", async () => {
    // The visiting-subject-teacher case. Six classes, no registers.
    await assignTeacher(admin, classId, teacherMembershipId, { role: "CO" });
    const row = await db.classTeacher.findFirstOrThrow({
      where: { classId, teacherMembershipId },
    });
    expect(row.role).toBe("CO");
    expect(row.canTakeAttendance).toBe(false);
  });

  it("changes an existing assignment rather than duplicating it", async () => {
    await assignTeacher(admin, classId, teacherMembershipId, { role: "CO" });
    await assignTeacher(admin, classId, teacherMembershipId, { role: "LEAD" });
    const rows = await db.classTeacher.findMany({ where: { classId, teacherMembershipId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.role).toBe("LEAD");
  });

  it("⚠ refuses somebody who is not teaching staff here", async () => {
    const pupil = pupilIds[0]!;
    expect((await assignTeacher(admin, classId, pupil)).ok).toBe(false);

    const otherTeacher = await db.membership.findFirstOrThrow({
      where: { schoolId: bId, role: "TEACHER" },
    });
    expect((await assignTeacher(admin, classId, otherTeacher.id)).ok).toBe(false);
  });

  it("takes somebody off the class", async () => {
    await assignTeacher(admin, classId, teacherMembershipId);
    expect((await unassignTeacher(admin, classId, teacherMembershipId)).ok).toBe(true);
    expect(await db.classTeacher.count({ where: { classId } })).toBe(0);
  });

  it("refuses to unassign somebody who is not on it", async () => {
    expect((await unassignTeacher(admin, classId, teacherMembershipId)).ok).toBe(false);
  });

  it("⚠ is an admin's job, not a teacher's", async () => {
    await expect(assignTeacher(teacher, classId, teacherMembershipId)).rejects.toBeInstanceOf(
      AccessError,
    );
  });
});
