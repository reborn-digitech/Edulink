/**
 * A DATE OF BIRTH BEFORE 1900 IS REFUSED (src/lib/birthdate-rules.ts) by the join by a school's or a class's code
 * (src/app/join/actions.ts joinAsStudent), by admitPupils for rows handed to it directly (src/lib/intake.ts) and by the
 * staff record (src/lib/staff-records.ts setStaffRecord), each with the one sentence and with nothing made for it; 1 January
 * 1900 is taken. The staff record answers a date of birth in the future with the date of birth's own sentence, and a
 * joining date in the future with the joining date's.
 *
 * As the database's owner (tests/setup.ts), the session and the per-caller limit stood in for as
 * tests/join-existing.test.ts stands them in. A ZZ school of this suite's own, marked as a test fixture, with its class, its
 * office and a member of staff, and the ZZ-named accounts the join and the intake make, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { ActiveContext } from "@/lib/session";
import type { IntakeRow } from "@/lib/csv";
import { admitPupils } from "@/lib/intake";
import { setStaffRecord } from "@/lib/staff-records";

vi.mock("@/lib/session", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/session")>();
  return { ...real, getSession: async () => null, createSession: async () => "test-session" };
});
vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/rate-limit")>();
  return { ...real, consumeByCaller: async () => ({ allowed: true, retryAfterSeconds: 0 }) };
});

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const PREFIX = `ZZ Floor ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-floor-${who}-${STAMP}@test.invalid`;
const PASSWORD = "Plum-Kettle-Orbit-42";
const ids: Record<string, string> = {};
let classCode = "";

const office = (): ActiveContext =>
  ({
    sessionId: "test-session", membershipId: ids.officeSeat!, schoolId: ids.school!, role: "ADMIN",
    user: { id: ids.office!, name: `${PREFIX} Office`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  }) as ActiveContext;
const row = (tag: string, birthdateKey: string): IntakeRow =>
  ({ line: 2, name: `${PREFIX} ${tag}`, birthdateKey, className: `${PREFIX} 7A`, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: null, pen: null, admissionDateKey: null }) as IntakeRow;
const join = async (tag: string, birthdate: string) =>
  (await import("@/app/join/actions")).joinAsStudent({ schoolCode: classCode, name: `${PREFIX} ${tag}`, avatarKey: "preset:fox-sunset", birthdate, password: PASSWORD });
const accounts = (tag: string) => db.user.count({ where: { name: `${PREFIX} ${tag}` } });
const record = () => db.staffRecord.findUnique({ where: { membershipId: ids.teacherSeat! } });

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} School`, slug: `zz-floor-${STAMP}`, code: `ZFL${TAIL}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata", verifiedAt: new Date() }, select: { id: true } })).id;
  ids.office = (await db.user.create({ data: { name: `${PREFIX} Office`, email: MAIL("office"), prefs: "{}" }, select: { id: true } })).id;
  ids.officeSeat = (await db.membership.create({ data: { userId: ids.office, schoolId: ids.school, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  ids.teacher = (await db.user.create({ data: { name: `${PREFIX} Teacher`, email: MAIL("teacher"), prefs: "{}" }, select: { id: true } })).id;
  ids.teacherSeat = (await db.membership.create({ data: { userId: ids.teacher, schoolId: ids.school, role: "TEACHER", status: "ACTIVE" }, select: { id: true } })).id;
  classCode = `ZFL-${TAIL}`;
  ids.class = (await db.class.create({ data: { schoolId: ids.school, name: `${PREFIX} 7A`, gradeLevel: "7", joinCode: classCode }, select: { id: true } })).id;
});

afterAll(async () => {
  const schools = [ids.school].filter((id): id is string => Boolean(id));
  const people = (await db.user.findMany({ where: { name: { startsWith: PREFIX } }, select: { id: true } })).map((u) => u.id);
  await db.rateLimit.deleteMany({ where: { OR: [{ bucket: { contains: `-${STAMP}@test.invalid` } }, ...schools.map((s) => ({ bucket: { contains: s } }))] } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.authToken.deleteMany({ where: { userId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.joinRequest.deleteMany({ where: { schoolId: { in: schools } } });
  await db.staffRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: schools } } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.class.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { userId: { in: people } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a date of birth before 1900 is refused by the join, by admitPupils and by the staff record", () => {
  it("the join by a class's code refuses a date of birth before 1900 with the sentence, and makes no account", async () => {
    expect(await join("Early", "1899-12-31")).toEqual({ ok: false, errors: { birthdate: "A date of birth cannot be before 1900." } });
    expect(await accounts("Early"), "accounts made").toBe(0);
  });

  it("the join by a class's code takes 1 January 1900 (a guard)", async () => {
    const joined = await join("First", "1900-01-01");
    expect(joined.ok, JSON.stringify(joined.errors)).toBe(true);
    expect(await accounts("First"), "accounts made").toBe(1);
  });

  it("admitPupils skips a row whose date of birth is before 1900, with the sentence, and makes nothing for it", async () => {
    const res = await admitPupils(office(), [row("Row Early", "1899-12-31")]);
    expect(res.outcomes.map((o) => [o.status, o.reasonKey])).toEqual([["skipped", "common.birthdateBefore1900"]]);
    expect(await accounts("Row Early"), "accounts made").toBe(0);
  });

  it("admitPupils admits a row born on 1 January 1900 (a guard)", async () => {
    const res = await admitPupils(office(), [row("Row First", "1900-01-01")]);
    expect(res.outcomes.map((o) => o.status)).toEqual(["admitted"]);
    expect(await accounts("Row First"), "accounts made").toBe(1);
  });

  it("the staff record refuses a date of birth before 1900 with the sentence, and no record is made", async () => {
    expect(await setStaffRecord(office(), ids.teacherSeat!, { birthdateKey: "1899-12-31" })).toEqual({ ok: false, field: "birthdateKey", errorKey: "common.birthdateBefore1900" });
    expect(await record(), "the staff record").toBeNull();
  });

  it("the staff record takes 1 January 1900 (a guard)", async () => {
    expect(await setStaffRecord(office(), ids.teacherSeat!, { birthdateKey: "1900-01-01" })).toEqual({ ok: true });
    expect((await record())?.birthdate?.toISOString().slice(0, 10)).toBe("1900-01-01");
  });

  it("the staff record answers a date of birth in the future with the date of birth's own sentence, and changes nothing", async () => {
    const before = await record();
    const answered = await setStaffRecord(office(), ids.teacherSeat!, { birthdateKey: "2099-01-01" });
    expect(answered.ok ? "taken" : answered.errorKey).toBe("admissions.refuseBirthdateFuture");
    expect(await record(), "the staff record").toEqual(before);
  });

  it("the staff record answers a joining date in the future with the joining date's sentence (a guard)", async () => {
    expect(await setStaffRecord(office(), ids.teacherSeat!, { joinedOnKey: "2099-01-01" })).toEqual({ ok: false, field: "joinedOnKey", errorKey: "staff.joinedInFuture" });
    expect(await setStaffRecord(office(), ids.teacherSeat!, { serviceJoinedOnKey: "2099-01-01" })).toEqual({ ok: false, field: "serviceJoinedOnKey", errorKey: "staff.joinedInFuture" });
  });
});
