import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { AccessError } from "@/lib/tenancy";
import { createPost, pendingByAuthor, moderateAuthorPending } from "@/lib/bulletin";
import { inviteExpert, acceptExpertInvite } from "@/lib/experts";
import { admitPupils } from "@/lib/intake";
import type { ActiveContext } from "@/lib/session";

/**
 * The fixes the three-school simulation forced, pinned:
 *
 *   - an expert invitation accepted ATOMICALLY (user + profile + consumed
 *     invite in one transaction), and its emailed link actually emailed;
 *   - a ceiling on posting, so one child cannot bury a review queue;
 *   - a bulk decision over one author's queue that is exactly many single
 *     decisions;
 *   - intake naming a malformed birthdate as what it is, and warning when a
 *     class's cohort has already been promoted away.
 *
 * On a ZZ school of the suite's own, with its own ZZ people; everything it writes is at that school, on those people,
 * on the accounts its expert and intake cases have product code make, or in the mails to its stamped addresses, and all
 * of it is removed afterwards.
 */

const db = new PrismaClient();
const TAG = "ZZ SimFix";
/** One stamp per run: every address, slug and code the suite makes carries it; `TAG`, above, begins every name. */
const STAMP = Date.now();
const RUN = STAMP.toString(36);
/** The two experts' addresses: their invitations, mails and accounts are found by them. */
const KEDAR_EMAIL = `zz-sim-fixes-kedar-${STAMP}@test.invalid`;
const ASHA_EMAIL = `zz-sim-fixes-asha-${STAMP}@test.invalid`;
/** Every school and person the suite makes, for its clean-up. */
const madeSchools: string[] = [];
const madePeople: string[] = [];

function ctx(over: { userId: string; membershipId?: string | null; schoolId?: string | null; role?: ActiveContext["role"]; isMinor?: boolean }): ActiveContext {
  return {
    sessionId: "test", membershipId: over.membershipId ?? null, schoolId: over.schoolId ?? null, role: over.role ?? null,
    user: { id: over.userId, name: `${TAG} actor`, preferredName: null, email: null, avatarKey: null, isMinor: over.isMinor ?? false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  };
}

let schoolId: string;
let admin: ActiveContext;
let pupil: ActiveContext;
let pupilUserId: string;
let teacherUserId: string;
let adminUserId: string;
let pupilMembershipId: string;

/**
 * The suite's own alone: the people product code made in this run, the expert who accepted by the stamped address
 * the invitation carried and the pupils intake admitted by their places at its school, with its own people; its
 * school's log and the rows with no school whose actor is one of them, their notices, the buckets of its people and
 * school by their names, the mails and invitations to its stamped addresses, the expert's profile, then the posts,
 * records, enrolments, classes and places at its school, the school and the people.
 */
async function cleanup() {
  const experts = (await db.user.findMany({ where: { email: { in: [KEDAR_EMAIL, ASHA_EMAIL] } }, select: { id: true } })).map((u) => u.id);
  const admitted = schoolId
    ? (await db.membership.findMany({ where: { schoolId, userId: { notIn: madePeople } }, select: { userId: true } })).map((m) => m.userId)
    : [];
  const everyone = [...new Set([...madePeople, ...experts, ...admitted])];
  const buckets = [
    ...(pupilMembershipId ? [`post:${pupilMembershipId}`] : []),
    ...(adminUserId ? [`expert-invite:${adminUserId}`] : []),
    ...(schoolId ? [`intake:lists:${schoolId}`, `intake:links:${schoolId}`] : []),
  ];
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: madeSchools } }, { schoolId: null, actorUserId: { in: everyone } }] } });
  await db.notification.deleteMany({ where: { userId: { in: everyone } } });
  await db.rateLimit.deleteMany({ where: { bucket: { in: buckets } } });
  await db.outboundEmail.deleteMany({ where: { to: { in: [KEDAR_EMAIL, ASHA_EMAIL] } } });
  await db.expertInvite.deleteMany({ where: { email: { in: [KEDAR_EMAIL, ASHA_EMAIL] } } });
  await db.expertProfile.deleteMany({ where: { userId: { in: experts } } });
  await db.post.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.class.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: madeSchools } } });
  await db.school.deleteMany({ where: { id: { in: madeSchools } } });
  await db.user.deleteMany({ where: { id: { in: everyone } } });
}

async function person(tag: string, extra: { isMinor?: boolean; email?: boolean } = {}) {
  const id = (
    await db.user.create({
      data: {
        name: `${TAG} ${tag}`,
        ...(extra.email === false ? {} : { email: `zz-sim-fixes-${tag.toLowerCase()}-${STAMP}@test.invalid` }),
        ...(extra.isMinor ? { isMinor: true } : {}),
        prefs: "{}",
        isTestFixture: true,
      },
      select: { id: true },
    })
  ).id;
  madePeople.push(id);
  return id;
}

beforeAll(async () => {
  schoolId = (
    await db.school.create({
      data: {
        name: `${TAG} ${RUN} A`,
        slug: `zz-sim-fixes-a-${RUN}`,
        code: `ZZSFA${String(STAMP).slice(-6)}`,
        contactEmail: `zz-sim-fixes-a-${STAMP}@test.invalid`,
        timezone: "Europe/London",
        isTestFixture: true,
        verifiedAt: new Date(),
      },
      select: { id: true },
    })
  ).id;
  madeSchools.push(schoolId);
  adminUserId = await person("Admin");
  const adminM = await db.membership.create({ data: { userId: adminUserId, schoolId, role: "ADMIN", status: "ACTIVE" } });
  admin = ctx({ userId: adminUserId, membershipId: adminM.id, schoolId, role: "ADMIN" });
  teacherUserId = await person("Teacher");
  await db.membership.create({ data: { userId: teacherUserId, schoolId, role: "TEACHER", status: "ACTIVE" } });

  const childId = await person("Pupil", { isMinor: true, email: false });
  const childM = await db.membership.create({ data: { userId: childId, schoolId, role: "STUDENT", status: "ACTIVE" } });
  pupil = ctx({ userId: childId, membershipId: childM.id, schoolId, role: "STUDENT", isMinor: true });
  pupilUserId = childId;
  pupilMembershipId = childM.id;
  // An earlier post of the pupil's, already approved, so that the admin's queue of that author holds pending posts alone.
  await db.post.create({
    data: { schoolId, authorUserId: childId, authorMembershipId: childM.id, scope: "SCHOOL", title: `${TAG} earlier`, status: "APPROVED", category: "CAMPUS" },
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("⚠ a ceiling on enthusiasm, and a broom for the queue", () => {
  it("lets a pupil post five times and names the sixth for what it is", async () => {
    for (let i = 0; i < 5; i++) {
      const r = await createPost(pupil, { scope: "SCHOOL", title: `${TAG} flood ${i}`, body: "spam", tags: [], media: [], category: "CAMPUS" });
      expect(r.status).toBe("PENDING");
    }
    await expect(
      createPost(pupil, { scope: "SCHOOL", title: `${TAG} flood 6`, body: "spam", tags: [], media: [], category: "CAMPUS" }),
    ).rejects.toMatchObject({ key: "access.youArePostingALot" });
  });

  it("shows the admin the flood as ONE row, and one decision clears it", async () => {
    const authors = await pendingByAuthor(admin);
    const row = authors.find((a) => a.authorUserId === pupilUserId);
    expect(row?.count).toBe(5);

    const { decided } = await moderateAuthorPending(admin, pupilUserId, "REJECT", "One thought per post, please.");
    expect(decided).toBe(5);
    const still = await db.post.count({ where: { authorUserId: pupilUserId, status: "PENDING" } });
    expect(still).toBe(0);
    // The ordinary reviewer wrote every status — same path, not a second one.
    const rejected = await db.post.findFirst({ where: { authorUserId: pupilUserId, status: "REJECTED" }, select: { rejectionReason: true } });
    expect(rejected?.rejectionReason).toContain("One thought");
  });

  it("keeps the broom out of a teacher's hands", async () => {
    const teacherUser = await db.user.findUniqueOrThrow({ where: { id: teacherUserId } });
    const teacherM = await db.membership.findFirstOrThrow({ where: { userId: teacherUser.id, schoolId, role: "TEACHER" } });
    await expect(
      moderateAuthorPending(ctx({ userId: teacherUser.id, membershipId: teacherM.id, schoolId, role: "TEACHER" }), pupilUserId, "APPROVE"),
    ).rejects.toThrow(AccessError);
  });
});

describe("⚠ an expert invitation that finishes what it starts", () => {
  it("emails the link when an address was given", async () => {
    await inviteExpert(admin, { email: KEDAR_EMAIL, name: `${TAG} Expert` });
    const mail = await db.outboundEmail.findFirst({ where: { to: KEDAR_EMAIL }, orderBy: { createdAt: "desc" } });
    expect(mail?.subject).toContain("expert");
    expect(mail?.text).toMatch(/\/expert\/invite\//);
  });

  it("accepts atomically: user, profile and consumed invite in one call — and only once", async () => {
    const invited = await inviteExpert(admin, { email: ASHA_EMAIL, name: `${TAG} Second` });
    // QA-01 (24 Oct 2026): the token is never returned to the inviter; the mailbox holds it.
    expect(invited).not.toHaveProperty("token");
    const mailed = await db.outboundEmail.findFirstOrThrow({ where: { to: ASHA_EMAIL }, orderBy: { createdAt: "desc" } });
    const token = /\/expert\/invite\/([A-Za-z0-9_-]+)/.exec(mailed.text)![1]!;

    const accepted = await acceptExpertInvite(token, {
      create: { email: ASHA_EMAIL, name: `${TAG} Second`, passwordHash: "x", prefs: "{}" },
    }, { headline: "Astronomy nights for schools" });

    const user = await db.user.findUnique({ where: { email: ASHA_EMAIL } });
    const profile = await db.expertProfile.findUnique({ where: { userId: accepted.userId } });
    expect(user?.id).toBe(accepted.userId);
    expect(profile?.headline).toContain("Astronomy");
    const invite = await db.expertInvite.findFirst({ where: { email: ASHA_EMAIL }, orderBy: { createdAt: "desc" } });
    expect(invite?.acceptedUserId).toBe(accepted.userId);

    // The same link a second time buys nothing.
    await expect(
      acceptExpertInvite(token, { userId: accepted.userId }, { headline: "again" }),
    ).rejects.toThrow(AccessError);
  });
});

describe("⚠ intake says what it means", () => {
  it("names a malformed birthdate instead of blaming the transfer code", async () => {
    const res = await admitPupils(admin, [
      { line: 2, name: `${TAG} Malformed`, birthdateKey: "31/02/2015", className: null, guardianEmail: null, guardianName: null, relation: null, pupilEmail: null, studentCode: "STU-ZZZZ-0000" },
    ] as never);
    expect(res.outcomes[0]).toMatchObject({ status: "skipped", reasonKey: "intake.badBirthdate" });
  });

  it("warns when the target class's cohort has already moved up", async () => {
    const ghost = await db.class.create({ data: { schoolId, name: `${TAG} Ghost 4A`, gradeLevel: "4", joinCode: `ZZSFG${String(STAMP).slice(-6)}`, promotedAt: new Date() } });
    const res = await admitPupils(admin, [
      { line: 2, name: `${TAG} Newcomer`, birthdateKey: "2015-03-14", className: ghost.name, guardianEmail: null, guardianName: null, relation: null, pupilEmail: null, studentCode: null },
    ] as never);
    expect(res.outcomes[0]).toMatchObject({ status: "admitted", warnKey: "intake.classWasPromoted" });
  });
});
