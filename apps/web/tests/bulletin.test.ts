import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { AccessError } from "@/lib/tenancy";
import {
  createPost,
  getPost,
  listFeed,
  moderatePost,
  pendingCount,
  toggleReaction,
  togglePin,
} from "@/lib/bulletin";
import type { ActiveContext } from "@/lib/session";

/**
 * Bulletin safety model.
 *
 * The claim being tested is narrow and important: a child's post is invisible to
 * everyone except the child and the specific adult who can review it, until that
 * adult approves it. If that leaks, an unreviewed post from a nine-year-old is
 * readable by the whole school — which is the exact thing moderation exists to
 * prevent.
 *
 * On two ZZ schools of the suite's own, with its own ZZ people; everything it writes is at those schools or on those
 * people, and all of it is removed afterwards.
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

let author: ActiveContext; // student in the suite's class
let classmate: ActiveContext; // another student in the SAME class
let owningTeacher: ActiveContext; // teaches that class
let otherTeacher: ActiveContext; // same school, different class
let admin: ActiveContext;
let otherSchoolAdmin: ActiveContext;
let parent: ActiveContext;

let classId: string;

/** One stamp per run: every name, address, slug and code the suite makes carries it. */
const STAMP = Date.now();
const TAG = STAMP.toString(36);
const PREFIX = `ZZ Bulletin ${TAG}`;
/** Every school, person and place the suite makes, for its clean-up. */
const madeSchools: string[] = [];
const madePeople: string[] = [];
const madePlaces: string[] = [];

async function school(tag: string, timezone: string) {
  const id = (
    await db.school.create({
      data: {
        name: `${PREFIX} ${tag}`,
        slug: `zz-bulletin-${tag.toLowerCase()}-${TAG}`,
        code: `ZZBL${tag}${String(STAMP).slice(-6)}`,
        contactEmail: `zz-bulletin-${tag.toLowerCase()}-${STAMP}@test.invalid`,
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
      data: { name: `${PREFIX} ${tag}`, email: `zz-bulletin-${tag.toLowerCase().replace(/ /g, "-")}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true },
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
      data: { schoolId, name: `${PREFIX} ${tag}`, joinCode: `ZZBL${tag}${String(STAMP).slice(-6)}` },
      select: { id: true },
    })
  ).id;
  await db.classTeacher.create({ data: { classId: id, schoolId, teacherMembershipId, role: "LEAD" } });
  return id;
}

beforeAll(async () => {
  const aId = await school("A", "Europe/London");
  const bId = await school("B", "America/New_York");

  // On the first school: one person who is its admin and the teacher leading its class, two pupils in that class, a
  // second teacher leading a second class, and a parent who guards a third pupil of the first class. On the second:
  // an admin.
  const headUserId = await person("Head");
  const headTeacherMembershipId = await place(headUserId, aId, "TEACHER");
  const headAdminMembershipId = await place(headUserId, aId, "ADMIN");
  classId = await classLedBy(aId, headTeacherMembershipId, "CA");
  const classPupils: string[] = [];
  for (const tag of ["Author", "Classmate"]) {
    const pupilMembershipId = await place(await person(tag), aId, "STUDENT");
    await db.enrollment.create({ data: { classId, schoolId: aId, studentMembershipId: pupilMembershipId } });
    classPupils.push(pupilMembershipId);
  }
  const otherTeacherUserId = await person("Other Teacher");
  const otherTeacherMembershipId = await place(otherTeacherUserId, aId, "TEACHER");
  await classLedBy(aId, otherTeacherMembershipId, "CB");
  const parentUserId = await person("Parent");
  const thirdPupilMembershipId = await place(await person("Third Pupil"), aId, "STUDENT");
  // On the class's roll too, so that the parent reads that class's posts and a pending one is held from them for
  // being pending.
  await db.enrollment.create({ data: { classId, schoolId: aId, studentMembershipId: thirdPupilMembershipId } });
  await db.guardianship.create({
    data: { parentUserId, studentMembershipId: thirdPupilMembershipId, studentSchoolId: aId, status: "ACTIVE" },
  });
  const otherAdminUserId = await person("Other Admin");
  const otherAdminMembershipId = await place(otherAdminUserId, bId, "ADMIN");

  const enrolled = await db.enrollment.findMany({
    where: { classId, status: "ACTIVE", studentMembershipId: { in: classPupils } },
    include: { student: { select: { id: true, userId: true } } },
    take: 2,
  });
  expect(enrolled.length).toBe(2);

  author = ctx({
    userId: enrolled[0]!.student.userId,
    membershipId: enrolled[0]!.studentMembershipId,
    schoolId: aId,
    role: "STUDENT",
  });
  classmate = ctx({
    userId: enrolled[1]!.student.userId,
    membershipId: enrolled[1]!.studentMembershipId,
    schoolId: aId,
    role: "STUDENT",
  });
  owningTeacher = ctx({
    userId: headUserId,
    membershipId: headTeacherMembershipId,
    schoolId: aId,
    role: "TEACHER",
  });
  otherTeacher = ctx({
    userId: otherTeacherUserId,
    membershipId: otherTeacherMembershipId,
    schoolId: aId,
    role: "TEACHER",
  });
  admin = ctx({
    userId: headUserId,
    membershipId: headAdminMembershipId,
    schoolId: aId,
    role: "ADMIN",
  });
  otherSchoolAdmin = ctx({
    userId: otherAdminUserId,
    membershipId: otherAdminMembershipId,
    schoolId: bId,
    role: "ADMIN",
  });
  parent = ctx({ userId: parentUserId, role: "PARENT", schoolId: aId });

  await cleanup();
});

afterAll(async () => {
  await cleanup();
  // The suite's own alone, by its lists: its schools' log and the rows with no school written by its people, their
  // notices, the post buckets of its places by their names, the posts at its schools with their comments and
  // reactions, then the guardianships and what hangs on its places and classes, the places, the schools and the people.
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: madeSchools } }, { schoolId: null, actorUserId: { in: madePeople } }] } });
  await db.notification.deleteMany({ where: { userId: { in: madePeople } } });
  await db.rateLimit.deleteMany({ where: { bucket: { in: madePlaces.map((id) => `post:${id}`) } } });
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

/**
 * The posting ceiling (access.youArePostingALot) counts per membership per
 * hour, and this suite's one pupil posts far more than five times across its
 * tests — each of which is about MODERATION, not about the limiter. The bucket
 * is cleared before each test, by the names of this suite's own places alone.
 */
beforeEach(async () => {
  const ids = [author, classmate, owningTeacher, otherTeacher, admin, otherSchoolAdmin]
    .map((a) => a?.membershipId)
    .filter((x): x is string => Boolean(x));
  if (ids.length > 0) {
    await db.rateLimit.deleteMany({ where: { bucket: { in: ids.map((id) => `post:${id}`) } } });
  }
});

async function cleanup() {
  const schoolId = madeSchools[0];
  if (!schoolId) return;
  const doomed = await db.post.findMany({
    where: { schoolId, title: { startsWith: "TEST post" } },
    select: { id: true },
  });
  const ids = doomed.map((p) => p.id);
  if (ids.length === 0) return;
  await db.reaction.deleteMany({ where: { postId: { in: ids } } });
  await db.comment.deleteMany({ where: { postId: { in: ids } } });
  await db.post.deleteMany({ where: { id: { in: ids } } });
}

function newStudentPost(title: string) {
  return createPost(author, {
    scope: "CLASS",
    classId,
    title,
    body: "Body text.",
    tags: ["science"],
    media: [],
  });
}

async function expectNotFound(promise: Promise<unknown>) {
  await expect(promise).rejects.toBeInstanceOf(AccessError);
  await promise.catch((error: AccessError) => expect(error.code).toBe("NOT_FOUND"));
}

/* -------------------------------------------------------------------------- */

describe("who needs approval", () => {
  it("holds a STUDENT post as PENDING", async () => {
    const result = await newStudentPost("TEST post student");
    expect(result.status).toBe("PENDING");
  });

  it("publishes a TEACHER post immediately", async () => {
    const result = await createPost(owningTeacher, {
      scope: "CLASS",
      classId,
      title: "TEST post teacher",
      body: "",
      tags: [],
      media: [],
    });
    expect(result.status).toBe("APPROVED");
  });

  it("publishes an ADMIN school-wide post immediately", async () => {
    const result = await createPost(admin, {
      scope: "SCHOOL",
      title: "TEST post admin",
      body: "",
      tags: [],
      media: [],
    });
    expect(result.status).toBe("APPROVED");
  });

  it("refuses a student posting to a class they are not in", async () => {
    const otherClass = await db.class.findFirstOrThrow({
      where: { schoolId: author.schoolId!, id: { not: classId } },
    });
    await expectNotFound(
      createPost(author, {
        scope: "CLASS",
        classId: otherClass.id,
        title: "TEST post trespass",
        body: "",
        tags: [],
        media: [],
      }),
    );
  });

  it("refuses global-feed posting rather than silently downgrading it", async () => {
    // Quietly turning a GLOBAL post into a SCHOOL post would put a child's work
    // somewhere they did not choose.
    await expect(
      createPost(owningTeacher, {
        scope: "GLOBAL",
        title: "TEST post global",
        body: "",
        tags: [],
        media: [],
      }),
    ).rejects.toBeInstanceOf(AccessError);
  });
});

describe("a pending student post is hidden", () => {
  let postId: string;

  beforeAll(async () => {
    postId = (await newStudentPost("TEST post hidden")).postId;
  });

  it("is visible to its author", async () => {
    await expect(getPost(author, postId)).resolves.toBeTruthy();
    const feed = await listFeed(author);
    expect(feed.some((p) => p.id === postId)).toBe(true);
  });

  it("is visible to the teacher of that class", async () => {
    await expect(getPost(owningTeacher, postId)).resolves.toBeTruthy();
  });

  it("is visible to an admin of the school", async () => {
    await expect(getPost(admin, postId)).resolves.toBeTruthy();
  });

  it("⚠ is NOT visible to a classmate", async () => {
    // The single most important assertion in this file.
    await expectNotFound(getPost(classmate, postId));
    const feed = await listFeed(classmate);
    expect(feed.some((p) => p.id === postId)).toBe(false);
  });

  it("is NOT visible to a teacher of a different class", async () => {
    await expectNotFound(getPost(otherTeacher, postId));
    const feed = await listFeed(otherTeacher);
    expect(feed.some((p) => p.id === postId)).toBe(false);
  });

  it("is NOT visible to a parent", async () => {
    await expectNotFound(getPost(parent, postId));
  });

  it("is NOT visible to another school's admin", async () => {
    await expectNotFound(getPost(otherSchoolAdmin, postId));
    const feed = await listFeed(otherSchoolAdmin);
    expect(feed.some((p) => p.id === postId)).toBe(false);
  });

  it("cannot be reacted to while pending", async () => {
    await expectNotFound(toggleReaction(classmate, postId, "CLAP"));
  });
});

describe("moderation", () => {
  it("makes an approved post visible to the class", async () => {
    const { postId } = await newStudentPost("TEST post approve me");
    expect((await listFeed(classmate)).some((p) => p.id === postId)).toBe(false);

    await moderatePost(owningTeacher, postId, "APPROVE");

    expect((await listFeed(classmate)).some((p) => p.id === postId)).toBe(true);
  });

  it("requires a reason to reject", async () => {
    const { postId } = await newStudentPost("TEST post reject no reason");
    await expect(moderatePost(owningTeacher, postId, "REJECT")).rejects.toBeInstanceOf(AccessError);
    await expect(moderatePost(owningTeacher, postId, "REJECT", "   ")).rejects.toBeInstanceOf(
      AccessError,
    );
  });

  it("stores the reason and shows it to the author only", async () => {
    const { postId } = await newStudentPost("TEST post reject with reason");
    await moderatePost(owningTeacher, postId, "REJECT", "Please remove Ella's surname.");

    const mine = (await listFeed(author)).find((p) => p.id === postId)!;
    expect(mine.status).toBe("REJECTED");
    expect(mine.rejectionReason).toBe("Please remove Ella's surname.");

    // A rejected post stays invisible to everyone else.
    expect((await listFeed(classmate)).some((p) => p.id === postId)).toBe(false);
  });

  it("refuses a teacher who does not teach the class", async () => {
    const { postId } = await newStudentPost("TEST post wrong teacher");
    await expectNotFound(moderatePost(otherTeacher, postId, "APPROVE"));
  });

  it("⚠ refuses a TEACHER approving a school-wide student post", async () => {
    // A school-wide post reaches every family, so it needs an admin.
    const { postId } = await createPost(author, {
      scope: "SCHOOL",
      title: "TEST post school-wide student",
      body: "",
      tags: [],
      media: [],
    });
    await expect(moderatePost(owningTeacher, postId, "APPROVE")).rejects.toBeInstanceOf(AccessError);
    await expect(moderatePost(admin, postId, "APPROVE")).resolves.toBeUndefined();
  });

  it("refuses a student moderating anything, including their own post", async () => {
    const { postId } = await newStudentPost("TEST post self approve");
    await expect(moderatePost(author, postId, "APPROVE")).rejects.toBeInstanceOf(AccessError);
  });

  it("refuses to review the same post twice", async () => {
    const { postId } = await newStudentPost("TEST post double review");
    await moderatePost(owningTeacher, postId, "APPROVE");
    await expect(moderatePost(owningTeacher, postId, "APPROVE")).rejects.toBeInstanceOf(AccessError);
  });
});

describe("pendingCount", () => {
  it("counts only what the caller can actually review", async () => {
    await cleanup();
    await newStudentPost("TEST post queue one");
    await newStudentPost("TEST post queue two");

    expect(await pendingCount(owningTeacher)).toBe(2);
    expect(await pendingCount(admin)).toBe(2);
    // The other teacher teaches a different class.
    expect(await pendingCount(otherTeacher)).toBe(0);
    expect(await pendingCount(otherSchoolAdmin)).toBe(0);
    // Students and parents have no queue.
    expect(await pendingCount(author)).toBe(0);
    expect(await pendingCount(parent)).toBe(0);
  });
});

describe("pinning", () => {
  it("is admin-only", async () => {
    const { postId } = await createPost(owningTeacher, {
      scope: "CLASS",
      classId,
      title: "TEST post pin me",
      body: "",
      tags: [],
      media: [],
    });

    await expect(togglePin(owningTeacher, postId)).rejects.toBeInstanceOf(AccessError);
    await expect(togglePin(author, postId)).rejects.toBeInstanceOf(AccessError);

    expect(await togglePin(admin, postId)).toBe(true);
    expect(await togglePin(admin, postId)).toBe(false);
  });

  it("cannot pin another school's post", async () => {
    const { postId } = await createPost(owningTeacher, {
      scope: "CLASS",
      classId,
      title: "TEST post cross pin",
      body: "",
      tags: [],
      media: [],
    });
    await expectNotFound(togglePin(otherSchoolAdmin, postId));
  });
});

describe("reactions", () => {
  it("toggles and is idempotent per kind", async () => {
    const { postId } = await createPost(owningTeacher, {
      scope: "CLASS",
      classId,
      title: "TEST post reactions",
      body: "",
      tags: [],
      media: [],
    });

    expect(await toggleReaction(classmate, postId, "CLAP")).toEqual({ added: true });
    expect(await toggleReaction(classmate, postId, "CLAP")).toEqual({ added: false });
    expect(await toggleReaction(classmate, postId, "STAR")).toEqual({ added: true });

    const feed = await listFeed(classmate);
    const seen = feed.find((p) => p.id === postId)!;
    expect(seen.reactions.STAR).toBe(1);
    expect(seen.myReactions).toContain("STAR");
    expect(seen.myReactions).not.toContain("CLAP");
  });

  it("cannot react to another school's post", async () => {
    const { postId } = await createPost(owningTeacher, {
      scope: "CLASS",
      classId,
      title: "TEST post cross react",
      body: "",
      tags: [],
      media: [],
    });
    await expectNotFound(toggleReaction(otherSchoolAdmin, postId, "HEART"));
  });
});
