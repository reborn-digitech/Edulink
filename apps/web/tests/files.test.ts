import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { authorizeFileRead } from "@/lib/files";
import { createPost, moderatePost } from "@/lib/bulletin";
import type { ActiveContext } from "@/lib/session";

/**
 * Per-file read authorisation.
 *
 * Written before any upload UI existed, because the failure mode here is a
 * child's own submitted work becoming readable by their classmates — and that
 * would look completely fine in the app.
 *
 * The reverse lookup (fileId -> owning record) has no foreign key behind it, so
 * the risky cases are: an orphan file nobody claims, a file id that belongs to
 * another school, and a substring collision between two ids.
 */

const db = new PrismaClient();

function ctx(over: Partial<ActiveContext> & { userId: string }): ActiveContext {
  return {
    sessionId: "test",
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

/** One stamp per run: the name of every school and person the suite makes, and every address, slug, code and file id it gives, carry it. */
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Files ${TAG}`;
/**
 * The stamp as twelve hex digits, the last group of every file id the suite names. A file is found by the row that
 * names it, in whatever school that row is, so no row but this run's may name these.
 */
const HEX = STAMP.toString(16).padStart(12, "0");
const SUB_FILE = `aaaaaaaa-1111-2222-3333-${HEX}.pdf`;
const ASSIGN_FILE = `bbbbbbbb-1111-2222-3333-${HEX}.pdf`;
const DRAFT_FILE = `cccccccc-1111-2222-3333-${HEX}.pdf`;
const POST_FILE = `dddddddd-1111-2222-3333-${HEX}.png`;
const PENDING_POST_FILE = `eeeeeeee-1111-2222-3333-${HEX}.png`;
const ORPHAN_FILE = `ffffffff-1111-2222-3333-${HEX}.pdf`;
const OTHER_SCHOOL_FILE = `99999999-1111-2222-3333-${HEX}.pdf`;
/** Every school, person and place the suite makes, for its clean-up. */
const madeSchools: string[] = [];
const madePeople: string[] = [];
const madePlaces: string[] = [];

let owner: ActiveContext; // the student whose work it is
let guardian: ActiveContext; // their parent
let classmate: ActiveContext; // same class, NOT their work
let owningTeacher: ActiveContext; // teaches the class
let otherTeacher: ActiveContext; // same school, different class
let admin: ActiveContext;
let otherSchoolAdmin: ActiveContext;
let strangerParent: ActiveContext; // a parent with no child in that class

let ownerClassId: string;

async function school(tag: string, timezone: string) {
  const id = (
    await db.school.create({
      data: {
        name: `${PREFIX} ${tag}`,
        slug: `zz-files-${tag.toLowerCase()}-${TAG}`,
        code: `ZZFL${tag}${String(STAMP).slice(-6)}`,
        contactEmail: `zz-files-${tag.toLowerCase()}-${STAMP}@test.invalid`,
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
      data: { name: `${PREFIX} ${tag}`, email: `zz-files-${tag.toLowerCase().replace(/ /g, "-")}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true },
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

async function classLedBy(schoolId: string, teacherMembershipId: string, tag: string) {
  const id = (
    await db.class.create({
      data: { schoolId, name: `${PREFIX} ${tag}`, joinCode: `ZZFL${tag}${String(STAMP).slice(-6)}` },
      select: { id: true },
    })
  ).id;
  await db.classTeacher.create({ data: { classId: id, schoolId, teacherMembershipId, role: "LEAD" } });
  return id;
}

beforeAll(async () => {
  const aId = await school("A", "Europe/London");
  const bId = await school("B", "America/New_York");

  // On the first school: one person who is its admin and the teacher leading its first class; in that class the pupil
  // whose work it is and a classmate; a parent who guards that pupil; and a second teacher leading a second class.
  const headUserId = await person("Head");
  const headTeacherPlace = await place(headUserId, aId, "TEACHER");
  const headAdminPlace = await place(headUserId, aId, "ADMIN");
  const classId = await classLedBy(aId, headTeacherPlace, "CA");
  ownerClassId = classId;
  const ownerUserId = await person("Owner");
  const ownerPlace = await place(ownerUserId, aId, "STUDENT");
  const classmateUserId = await person("Classmate");
  const classmatePlace = await place(classmateUserId, aId, "STUDENT");
  for (const studentMembershipId of [ownerPlace, classmatePlace]) {
    await db.enrollment.create({ data: { classId, schoolId: aId, studentMembershipId } });
  }
  const parentUserId = await person("Parent");
  await db.guardianship.create({ data: { parentUserId, studentMembershipId: ownerPlace, studentSchoolId: aId } });
  const otherTeacherUserId = await person("Other Teacher");
  const otherTeacherPlace = await place(otherTeacherUserId, aId, "TEACHER");
  await classLedBy(aId, otherTeacherPlace, "CB");

  // On the second school: an admin, a teacher leading a class, and a pupil in that class whom the admin guards. So
  // the admin, asked as a parent, is a parent who guards a child, and not the pupil whose work it is.
  const otherAdminUserId = await person("Other Admin");
  const otherAdminPlace = await place(otherAdminUserId, bId, "ADMIN");
  const bTeacherUserId = await person("B Teacher");
  const bTeacherPlace = await place(bTeacherUserId, bId, "TEACHER");
  const bClassId = await classLedBy(bId, bTeacherPlace, "CC");
  const bPupilUserId = await person("B Pupil");
  const bPupilPlace = await place(bPupilUserId, bId, "STUDENT");
  await db.enrollment.create({ data: { classId: bClassId, schoolId: bId, studentMembershipId: bPupilPlace } });
  await db.guardianship.create({ data: { parentUserId: otherAdminUserId, studentMembershipId: bPupilPlace, studentSchoolId: bId } });

  owner = ctx({ userId: ownerUserId, membershipId: ownerPlace, schoolId: aId, role: "STUDENT" });
  classmate = ctx({ userId: classmateUserId, membershipId: classmatePlace, schoolId: aId, role: "STUDENT" });
  guardian = ctx({ userId: parentUserId, role: "PARENT" });
  strangerParent = ctx({ userId: otherAdminUserId, role: "PARENT" });
  owningTeacher = ctx({ userId: headUserId, membershipId: headTeacherPlace, schoolId: aId, role: "TEACHER" });
  otherTeacher = ctx({ userId: otherTeacherUserId, membershipId: otherTeacherPlace, schoolId: aId, role: "TEACHER" });
  admin = ctx({ userId: headUserId, membershipId: headAdminPlace, schoolId: aId, role: "ADMIN" });
  otherSchoolAdmin = ctx({ userId: otherAdminUserId, membershipId: otherAdminPlace, schoolId: bId, role: "ADMIN" });

  const attach = (fileId: string) =>
    JSON.stringify([{ fileId, name: "work.pdf", size: 1234, mime: "application/pdf" }]);
  const media = (fileId: string) =>
    JSON.stringify([{ fileId, kind: "image", alt: "A picture" }]);

  const published = await db.assignment.create({
    data: {
      schoolId: aId,
      classId,
      authorMembershipId: headTeacherPlace,
      title: "TEST files published",
      publishedAt: new Date(),
      attachments: attach(ASSIGN_FILE),
    },
  });

  await db.assignment.create({
    data: {
      schoolId: aId,
      classId,
      authorMembershipId: headTeacherPlace,
      title: "TEST files draft",
      publishedAt: null,
      attachments: attach(DRAFT_FILE),
    },
  });

  await db.submission.create({
    data: {
      schoolId: aId,
      assignmentId: published.id,
      studentMembershipId: ownerPlace,
      status: "SUBMITTED",
      submittedAt: new Date(),
      attachments: attach(SUB_FILE),
    },
  });

  await db.post.create({
    data: {
      schoolId: aId,
      classId,
      authorUserId: headUserId,
      authorMembershipId: headTeacherPlace,
      scope: "CLASS",
      title: "TEST files post",
      status: "APPROVED",
      reviewedAt: new Date(),
      media: media(POST_FILE),
    },
  });

  await db.post.create({
    data: {
      schoolId: aId,
      classId,
      authorUserId: ownerUserId,
      authorMembershipId: ownerPlace,
      scope: "CLASS",
      title: "TEST files pending post",
      status: "PENDING",
      media: media(PENDING_POST_FILE),
    },
  });

  await db.assignment.create({
    data: {
      schoolId: bId,
      classId: bClassId,
      authorMembershipId: bTeacherPlace,
      title: "TEST files other school",
      publishedAt: new Date(),
      attachments: attach(OTHER_SCHOOL_FILE),
    },
  });
});

afterAll(async () => {
  // The suite's own alone, by its lists: its schools' log and the rows with no school written by its people, their
  // notices, the post buckets of its places by their names, the work and the posts at its schools with what hangs on
  // them, then the guardianships, enrolments, class teachers, classes and places, the schools and the people.
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: madeSchools } }, { schoolId: null, actorUserId: { in: madePeople } }] } });
  await db.notification.deleteMany({ where: { userId: { in: madePeople } } });
  await db.rateLimit.deleteMany({ where: { bucket: { in: madePlaces.map((id) => `post:${id}`) } } });
  const assignments = (await db.assignment.findMany({ where: { schoolId: { in: madeSchools } }, select: { id: true } })).map((a) => a.id);
  await db.grade.deleteMany({ where: { assignmentId: { in: assignments } } });
  await db.submission.deleteMany({ where: { assignmentId: { in: assignments } } });
  await db.assignment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  const posts = (await db.post.findMany({ where: { schoolId: { in: madeSchools } }, select: { id: true } })).map((p) => p.id);
  await db.reaction.deleteMany({ where: { postId: { in: posts } } });
  await db.comment.deleteMany({ where: { postId: { in: posts } } });
  await db.post.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: madeSchools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.classTeacher.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.class.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.school.deleteMany({ where: { id: { in: madeSchools } } });
  await db.user.deleteMany({ where: { id: { in: madePeople } } });
  await db.$disconnect();
});

const allow = (r: Awaited<ReturnType<typeof authorizeFileRead>>) => r.allowed;

/* -------------------------------------------------------------------------- */

describe("default deny", () => {
  it("⚠ refuses a file referenced by nothing", async () => {
    // An orphan — from a failed write, or a row deleted since — must not become
    // a world-readable URL just because nobody claims it.
    expect(allow(await authorizeFileRead(ORPHAN_FILE, admin))).toBe(false);
    expect(allow(await authorizeFileRead(ORPHAN_FILE, owner))).toBe(false);
    expect(allow(await authorizeFileRead(ORPHAN_FILE, null))).toBe(false);
  });

  it("refuses everything non-logo when unauthenticated", async () => {
    for (const id of [SUB_FILE, ASSIGN_FILE, POST_FILE]) {
      const result = await authorizeFileRead(id, null);
      expect(result.allowed, id).toBe(false);
      if (!result.allowed) expect(result.reason).toBe("unauthenticated");
    }
  });

  it("refuses a garbage id", async () => {
    for (const id of ["", "../../.env", "not-a-uuid", "%2e%2e%2f.env"]) {
      expect(allow(await authorizeFileRead(id, admin)), id).toBe(false);
    }
  });
});

describe("submission attachment — a child's own work", () => {
  it("is readable by the student themselves", async () => {
    expect(allow(await authorizeFileRead(SUB_FILE, owner))).toBe(true);
  });

  it("is readable by their active guardian", async () => {
    expect(allow(await authorizeFileRead(SUB_FILE, guardian))).toBe(true);
  });

  it("is readable by a teacher of the class it was set for", async () => {
    expect(allow(await authorizeFileRead(SUB_FILE, owningTeacher))).toBe(true);
  });

  it("is readable by an admin of that school", async () => {
    expect(allow(await authorizeFileRead(SUB_FILE, admin))).toBe(true);
  });

  it("⚠ is NOT readable by a classmate", async () => {
    // The single most important assertion in this file.
    expect(allow(await authorizeFileRead(SUB_FILE, classmate))).toBe(false);
  });

  it("is NOT readable by a teacher of a different class", async () => {
    expect(allow(await authorizeFileRead(SUB_FILE, otherTeacher))).toBe(false);
  });

  it("is NOT readable by another school's admin", async () => {
    expect(allow(await authorizeFileRead(SUB_FILE, otherSchoolAdmin))).toBe(false);
  });

  it("is NOT readable by a parent who does not guard that child", async () => {
    expect(allow(await authorizeFileRead(SUB_FILE, strangerParent))).toBe(false);
  });

  it("stops being readable once the guardianship is revoked", async () => {
    const link = await db.guardianship.findFirstOrThrow({
      where: { parentUserId: guardian.user.id, studentMembershipId: owner.membershipId! },
    });
    await db.guardianship.update({ where: { id: link.id }, data: { status: "REVOKED" } });
    expect(allow(await authorizeFileRead(SUB_FILE, guardian))).toBe(false);
    await db.guardianship.update({ where: { id: link.id }, data: { status: "ACTIVE" } });
    expect(allow(await authorizeFileRead(SUB_FILE, guardian))).toBe(true);
  });
});

describe("assignment attachment", () => {
  it("is readable by enrolled students, their guardians, the teacher and admins", async () => {
    expect(allow(await authorizeFileRead(ASSIGN_FILE, owner))).toBe(true);
    expect(allow(await authorizeFileRead(ASSIGN_FILE, classmate))).toBe(true);
    expect(allow(await authorizeFileRead(ASSIGN_FILE, guardian))).toBe(true);
    expect(allow(await authorizeFileRead(ASSIGN_FILE, owningTeacher))).toBe(true);
    expect(allow(await authorizeFileRead(ASSIGN_FILE, admin))).toBe(true);
  });

  it("is NOT readable by a teacher of a different class", async () => {
    expect(allow(await authorizeFileRead(ASSIGN_FILE, otherTeacher))).toBe(false);
  });

  it("⚠ an UNPUBLISHED draft's attachment is hidden from students and parents", async () => {
    expect(allow(await authorizeFileRead(DRAFT_FILE, owner))).toBe(false);
    expect(allow(await authorizeFileRead(DRAFT_FILE, guardian))).toBe(false);
    // But the teacher who wrote it, and admins, can still see it.
    expect(allow(await authorizeFileRead(DRAFT_FILE, owningTeacher))).toBe(true);
    expect(allow(await authorizeFileRead(DRAFT_FILE, admin))).toBe(true);
  });

  it("⚠ is NOT readable across schools even with a valid id", async () => {
    expect(allow(await authorizeFileRead(OTHER_SCHOOL_FILE, admin))).toBe(false);
    expect(allow(await authorizeFileRead(OTHER_SCHOOL_FILE, owner))).toBe(false);
    expect(allow(await authorizeFileRead(OTHER_SCHOOL_FILE, owningTeacher))).toBe(false);
    // And is readable by that school's own admin.
    expect(allow(await authorizeFileRead(OTHER_SCHOOL_FILE, otherSchoolAdmin))).toBe(true);
  });
});

describe("bulletin post media", () => {
  it("follows the post's visibility for an approved class post", async () => {
    expect(allow(await authorizeFileRead(POST_FILE, owner))).toBe(true);
    expect(allow(await authorizeFileRead(POST_FILE, classmate))).toBe(true);
    expect(allow(await authorizeFileRead(POST_FILE, guardian))).toBe(true);
    expect(allow(await authorizeFileRead(POST_FILE, admin))).toBe(true);
    expect(allow(await authorizeFileRead(POST_FILE, otherSchoolAdmin))).toBe(false);
  });

  it("⚠ a PENDING student post's media is hidden from classmates", async () => {
    // Mirrors the post itself: unreviewed content from a child is not public.
    expect(allow(await authorizeFileRead(PENDING_POST_FILE, classmate))).toBe(false);
    // The author sees their own.
    expect(allow(await authorizeFileRead(PENDING_POST_FILE, owner))).toBe(true);
    // The reviewing teacher and admins see it.
    expect(allow(await authorizeFileRead(PENDING_POST_FILE, owningTeacher))).toBe(true);
    expect(allow(await authorizeFileRead(PENDING_POST_FILE, admin))).toBe(true);
    // A teacher of another class does not.
    expect(allow(await authorizeFileRead(PENDING_POST_FILE, otherTeacher))).toBe(false);
  });
});

describe("a picture becomes visible only when the post does", () => {
  /**
   * The lifecycle the upload feature actually depends on. The two ends were
   * already covered separately — a PENDING post's media is private, an APPROVED
   * post's media follows the post — but nothing asserted that APPROVING is what
   * moves a file from one to the other. If moderation ever stopped flipping
   * that, both existing tests would still pass and children's unreviewed
   * pictures would be readable by the class.
   */
  it("⚠ a classmate is refused while it waits, and served once a teacher approves", async () => {
    const fileId = `12345678-aaaa-bbbb-cccc-${HEX}.jpg`;

    const created = await createPost(owner, {
      scope: "CLASS",
      classId: ownerClassId,
      title: "TEST files media lifecycle",
      body: "",
      tags: [],
      media: [{ fileId, kind: "image", alt: "A model volcano erupting" }],
    });

    // A student's post is held for review — that is what makes the picture private.
    expect(created.status).toBe("PENDING");
    expect(allow(await authorizeFileRead(fileId, classmate))).toBe(false);
    expect(allow(await authorizeFileRead(fileId, owner))).toBe(true);
    expect(allow(await authorizeFileRead(fileId, owningTeacher))).toBe(true);

    await moderatePost(owningTeacher, created.postId, "APPROVE");

    expect(allow(await authorizeFileRead(fileId, classmate))).toBe(true);
    // Approval widens it to the class, not beyond it.
    expect(allow(await authorizeFileRead(fileId, otherSchoolAdmin))).toBe(false);
  });

  it("⚠ rejecting a post does not publish its picture", async () => {
    const fileId = `87654321-aaaa-bbbb-cccc-${HEX}.jpg`;

    const created = await createPost(owner, {
      scope: "CLASS",
      classId: ownerClassId,
      title: "TEST files media rejected",
      body: "",
      tags: [],
      media: [{ fileId, kind: "image", alt: "Something a teacher said no to" }],
    });

    await moderatePost(owningTeacher, created.postId, "REJECT", "Please do not share this one.");

    expect(allow(await authorizeFileRead(fileId, classmate))).toBe(false);
    // The child can still see their own, so they know what was turned down.
    expect(allow(await authorizeFileRead(fileId, owner))).toBe(true);
  });
});

describe("reference matching", () => {
  it("⚠ does not match a fileId that is a substring of another", async () => {
    // Without quoting the reference, id "a.png" would match a record holding
    // "aa.png" and authorise the wrong file.
    const shortId = `${HEX}.png`;
    const longId = `xx${HEX}.png`;
    await db.assignment.create({
      data: {
        schoolId: admin.schoolId!,
        classId: (await db.class.findFirstOrThrow({ where: { schoolId: admin.schoolId! } })).id,
        authorMembershipId: owningTeacher.membershipId!,
        title: "TEST files substring",
        publishedAt: new Date(),
        attachments: JSON.stringify([
          { fileId: longId, name: "a.pdf", size: 1, mime: "application/pdf" },
        ]),
      },
    });

    // The long id resolves; the short one must not piggy-back on it.
    expect(allow(await authorizeFileRead(longId, admin))).toBe(true);
    expect(allow(await authorizeFileRead(shortId, admin))).toBe(false);
  });
});
