import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { AccessError } from "@/lib/tenancy";
import { refreshMinority, setMemberBirthdate, setOwnBirthdate } from "@/lib/birthdate";
import type { ActiveContext } from "@/lib/session";

/**
 * Who may write a date of birth: the office, for a member of its school,
 * audited and told. A person's own date of birth, but for the floor of
 * 1900, is held by tests/own-date-of-birth-app-role.test.ts.
 */

const db = new PrismaClient();

function ctx(over: Partial<ActiveContext> & { userId: string }): ActiveContext {
  return {
    sessionId: "test-session",
    membershipId: over.membershipId ?? null,
    schoolId: over.schoolId ?? null,
    role: over.role ?? null,
    user: {
      id: over.userId, name: "Test", preferredName: null, email: null, avatarKey: null,
      isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null },
    },
  };
}

const PUPIL_EMAIL = "pupil.dob.unit@riverside.test";
const PARENT_EMAIL = "parent.dob.unit@riverside.test";
const STAFF_EMAIL = "staff.dob.unit@riverside.test";
let riversideId: string;
let admin: ActiveContext;
let teacher: ActiveContext;
let pupilUserId: string;
let pupilMembershipId: string;
let parentUserId: string;
/** A member of staff of the suite's own, for the case of a person's own date before 1900. */
let staff: ActiveContext;
let staffMembershipId: string;

beforeAll(async () => {
  const riverside = await db.school.findFirstOrThrow({ where: { name: "Riverside Primary School" } });
  riversideId = riverside.id;
  const priya = await db.user.findUniqueOrThrow({ where: { email: "priya@riverside.school" } });
  const tom = await db.user.findUniqueOrThrow({ where: { email: "tom@riverside.school" } });
  const priyaAdmin = await db.membership.findFirstOrThrow({ where: { userId: priya.id, schoolId: riversideId, role: "ADMIN" } });
  const tomTeacher = await db.membership.findFirstOrThrow({ where: { userId: tom.id, schoolId: riversideId, role: "TEACHER" } });
  admin = ctx({ userId: priya.id, membershipId: priyaAdmin.id, schoolId: riversideId, role: "ADMIN" });
  teacher = ctx({ userId: tom.id, membershipId: tomTeacher.id, schoolId: riversideId, role: "TEACHER" });

  const user =
    (await db.user.findUnique({ where: { email: PUPIL_EMAIL } })) ??
    (await db.user.create({ data: { email: PUPIL_EMAIL, name: "ZZ Dob Pupil", prefs: "{}" } }));
  pupilUserId = user.id;
  // The date of birth and the guardian that the office's cases below start from, written here on the suite's own pupil.
  await db.user.update({ where: { id: user.id }, data: { birthdate: new Date("2015-05-12T00:00:00.000Z"), isMinor: true } });
  const m = await db.membership.upsert({
    where: { userId_schoolId_role: { userId: user.id, schoolId: riversideId, role: "STUDENT" } },
    create: { userId: user.id, schoolId: riversideId, role: "STUDENT", status: "ACTIVE" },
    update: { status: "ACTIVE", leftAt: null },
  });
  pupilMembershipId = m.id;

  const parent =
    (await db.user.findUnique({ where: { email: PARENT_EMAIL } })) ??
    (await db.user.create({ data: { email: PARENT_EMAIL, name: "ZZ Dob Parent", prefs: "{}" } }));
  parentUserId = parent.id;
  await db.guardianship.deleteMany({ where: { studentMembershipId: pupilMembershipId } });
  await db.guardianship.create({ data: { parentUserId, studentMembershipId: pupilMembershipId, studentSchoolId: riversideId, status: "ACTIVE" } });

  const staffUser =
    (await db.user.findUnique({ where: { email: STAFF_EMAIL } })) ??
    (await db.user.create({ data: { email: STAFF_EMAIL, name: "ZZ Dob Staff", prefs: "{}" } }));
  await db.user.update({ where: { id: staffUser.id }, data: { birthdate: null } });
  const sm = await db.membership.upsert({
    where: { userId_schoolId_role: { userId: staffUser.id, schoolId: riversideId, role: "TEACHER" } },
    create: { userId: staffUser.id, schoolId: riversideId, role: "TEACHER", status: "ACTIVE" },
    update: { status: "ACTIVE", leftAt: null },
  });
  staffMembershipId = sm.id;
  staff = ctx({ userId: staffUser.id, membershipId: sm.id, schoolId: riversideId, role: "TEACHER" });
});

afterAll(async () => {
  if (pupilMembershipId) await db.guardianship.deleteMany({ where: { studentMembershipId: pupilMembershipId } });
  await db.notification.deleteMany({ where: { userId: { in: [pupilUserId, staff?.user.id].filter((id): id is string => Boolean(id)) } } });
  await db.membership.deleteMany({ where: { id: { in: [pupilMembershipId, staffMembershipId].filter(Boolean) } } });
  await db.user.deleteMany({ where: { email: { in: [PUPIL_EMAIL, PARENT_EMAIL, STAFF_EMAIL] } } });
  await db.$disconnect();
});

describe("the pupil's own date", () => {
  it("a person's own date before 1900 is refused", async () => {
    expect(await setOwnBirthdate(staff, "1899-12-31")).toMatchObject({ ok: false, errorKey: "common.birthdateBefore1900" });
  });
});

describe("the office", () => {
  it("⚠ is the admin's alone", async () => {
    await expect(setMemberBirthdate(teacher, pupilMembershipId, "2015-05-13")).rejects.toBeInstanceOf(AccessError);
  });

  it("refuses a future date, a date before 1900 and a nonsense one", async () => {
    expect(await setMemberBirthdate(admin, pupilMembershipId, "2099-01-01")).toMatchObject({ ok: false, errorKey: "invite.dateInFuture" });
    expect(await setMemberBirthdate(admin, pupilMembershipId, "1899-12-31")).toMatchObject({ ok: false, errorKey: "common.birthdateBefore1900" });
    expect(await setMemberBirthdate(admin, pupilMembershipId, "12/05/2015")).toMatchObject({ ok: false, errorKey: "invite.useRealDate" });
  });

  it("corrects the date even after a guardian is linked, audits it, and tells the pupil", async () => {
    expect(await setMemberBirthdate(admin, pupilMembershipId, "2015-05-13")).toEqual({ ok: true });
    const u = await db.user.findUniqueOrThrow({ where: { id: pupilUserId } });
    expect(u.birthdate?.toISOString().slice(0, 10)).toBe("2015-05-13");

    const entry = await db.auditLog.findFirst({
      where: { action: "user.birthdate.set", targetId: pupilMembershipId },
      orderBy: { createdAt: "desc" },
    });
    expect(entry).not.toBeNull();
    expect(JSON.parse(entry!.meta as string)).toMatchObject({ from: "2015-05-12", to: "2015-05-13" });

    const told = await db.notification.findFirst({ where: { userId: pupilUserId }, orderBy: { createdAt: "desc" } });
    expect(told?.title).toBe("Your date of birth was updated");
  });

  it("may clear it, and says so", async () => {
    expect(await setMemberBirthdate(admin, pupilMembershipId, null)).toEqual({ ok: true });
    const u = await db.user.findUniqueOrThrow({ where: { id: pupilUserId } });
    expect(u.birthdate).toBeNull();
    expect(u.isMinor).toBe(true);
  });
});

describe("the nightly recompute of who is a minor", () => {
  const ADULT = "zz.minor.adult.unit@riverside.test";
  const CHILD = "zz.minor.child.unit@riverside.test";
  const UNDATED = "zz.minor.undated.unit@riverside.test";
  const YOUNG = "zz.minor.young.unit@riverside.test";
  afterAll(async () => {
    await db.user.deleteMany({ where: { email: { in: [ADULT, CHILD, UNDATED, YOUNG] } } });
  });

  it("⚠ a pupil who has turned eighteen stops being a minor; one who has not, and one with no date, keep the flag; a dated seventeen-year-old stamped adult becomes a minor", async () => {
    const now = new Date("2026-09-26T06:00:00Z");
    const eighteenToday = new Date(Date.UTC(2008, 8, 26));
    const seventeen = new Date(Date.UTC(2008, 8, 27));
    await db.user.deleteMany({ where: { email: { in: [ADULT, CHILD, UNDATED, YOUNG] } } });
    const [adult, child, undated, young] = await Promise.all([
      db.user.create({ data: { email: ADULT, name: "ZZ Minor Adult", prefs: "{}", birthdate: eighteenToday, isMinor: true }, select: { id: true } }),
      db.user.create({ data: { email: CHILD, name: "ZZ Minor Child", prefs: "{}", birthdate: seventeen, isMinor: true }, select: { id: true } }),
      db.user.create({ data: { email: UNDATED, name: "ZZ Minor Undated", prefs: "{}", birthdate: null, isMinor: true }, select: { id: true } }),
      // Dated seventeen but stamped adult: the date wins here too.
      db.user.create({ data: { email: YOUNG, name: "ZZ Minor Young", prefs: "{}", birthdate: seventeen, isMinor: false }, select: { id: true } }),
    ]);
    // Scoped to these four: the cron fixes the whole server, a test only its own accounts.
    const scope = { userIds: [adult.id, child.id, undated.id, young.id] };

    const out = await refreshMinority(now, scope);
    expect(out).toEqual({ adults: 1, minors: 1 });
    expect((await db.user.findUniqueOrThrow({ where: { id: adult.id } })).isMinor).toBe(false);
    expect((await db.user.findUniqueOrThrow({ where: { id: child.id } })).isMinor).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: undated.id } })).isMinor).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: young.id } })).isMinor).toBe(true);

    // Idempotent: the same day again moves nobody planted here.
    expect(await refreshMinority(now, scope)).toEqual({ adults: 0, minors: 0 });
    expect((await db.user.findUniqueOrThrow({ where: { id: child.id } })).isMinor).toBe(true);
  });
});
