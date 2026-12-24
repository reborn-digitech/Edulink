/**
 * AN ENTRY TAKEN OFF AS THE WEB SERVER DOES IT (December 2026). What uses an entry is counted first, and what it misses the
 * database would delete with it; the other suites count as the tables' owner, who sees every row. Here the app's own client
 * is the application role, under row security, as in a web process. Skipped where the configuration has one role.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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

import { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { forTenant } from "@/lib/tenant-context";
import { closeProgramme, removeUnused } from "@/lib/academics-remove";
import type { ActiveContext } from "@/lib/session";

const owner = new PrismaClient(ENV.admin ? { datasourceUrl: ENV.admin } : undefined);
const STAMP = Date.now();
const ids: Record<string, string> = {};
const bound = <T,>(work: () => Promise<T>) => forTenant({ schoolIds: [ids.school!], userId: ids.user!, joinCode: null, isSuperuser: false }, work);

beforeAll(async () => {
  if (!ENV.appUser) return;
  ids.school = (await owner.school.create({ data: { name: `ZZ Gap course row ${STAMP}`, slug: `zz-gap-course-row-${STAMP}`, code: `ZW${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-course-row-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
  const schoolId = ids.school;
  await owner.schoolModule.create({ data: { schoolId, module: "ACADEMICS" } });
  ids.user = (await owner.user.create({ data: { name: "ZZ Course row office", email: `zz-gap-course-row-office-${STAMP}@test.invalid`, prefs: "{}", isMinor: false }, select: { id: true } })).id;
  ids.member = (await owner.membership.create({ data: { userId: ids.user, schoolId, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  const dept = await owner.department.create({ data: { schoolId, code: "ROW", name: "ZZ Row" }, select: { id: true } });
  ids.PROGRAMME = (await owner.programme.create({ data: { schoolId, departmentId: dept.id, code: "ROW", name: "ZZ Row", level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } })).id;
  ids.SCHEME = (await owner.scheme.create({ data: { schoolId, programmeId: ids.PROGRAMME, name: "ZZ Row", effectiveYear: 2026 }, select: { id: true } })).id;
  ids.COURSE = (await owner.course.create({ data: { schoolId, schemeId: ids.SCHEME, code: "ROW1", name: "ZZ Row", semester: 1 }, select: { id: true } })).id;
  ids.TERM = (await owner.academicTerm.create({ data: { schoolId, name: "ZZ Row", academicYear: "2026–27", startsOn: "2026-07-01", endsOn: "2026-11-30", registrationOpensOn: "2026-06-20", registrationClosesOn: "2026-07-15" }, select: { id: true } })).id;
  ids.ROOM = (await owner.room.create({ data: { schoolId, name: "ZZ Row", capacity: 5 }, select: { id: true } })).id;
  const klass = await owner.class.create({ data: { schoolId, name: "ZZ Row", gradeLevel: "1", joinCode: `ZW${String(STAMP).slice(-6)}` }, select: { id: true } });
  ids.DIVISION = (await owner.division.create({ data: { schoolId, classId: klass.id, programmeId: ids.PROGRAMME, yearOfStudy: 1, academicYear: "2026–27" }, select: { id: true } })).id;
  ids.OFFERING = (await owner.courseOffering.create({ data: { schoolId, termId: ids.TERM, courseId: ids.COURSE, divisionId: ids.DIVISION, roomId: ids.ROOM }, select: { id: true } })).id;
  await owner.courseFile.create({ data: { schoolId, offeringId: ids.OFFERING } });
});

afterAll(async () => {
  if (ids.school) {
    await owner.auditLog.deleteMany({ where: { schoolId: ids.school } });
    await owner.school.deleteMany({ where: { id: ids.school } });
  }
  if (ids.user) await owner.user.deleteMany({ where: { id: ids.user } });
  await owner.$disconnect();
});

describe.skipIf(!ENV.appUser)("an entry is taken off as the application role", () => {
  it("is refused while anything names it, goes from the last one up once nothing does, and a programme is closed", async () => {
    const [who] = await db.$queryRaw<{ name: string; bypass: boolean }[]>`SELECT current_user::text AS name, r.rolbypassrls AS bypass FROM pg_roles r WHERE r.rolname = current_user`;
    expect(who).toEqual({ name: ENV.appUser, bypass: false });
    const office = { sessionId: "test", membershipId: ids.member, schoolId: ids.school, role: "ADMIN", user: { id: ids.user, name: "ZZ Course row office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false } } as unknown as ActiveContext;
    const kinds = ["OFFERING", "COURSE", "SCHEME", "DIVISION", "TERM", "ROOM", "PROGRAMME"] as const;
    for (const kind of kinds) await expect(bound(() => removeUnused(office, { kind, id: ids[kind]! })), kind).rejects.toMatchObject({ key: `academics.refuseUsed${kind}` });
    await owner.courseFile.deleteMany({ where: { offeringId: ids.OFFERING! } });
    expect(await bound(() => closeProgramme(office, ids.PROGRAMME!, true))).toEqual({ changed: true });
    for (const kind of kinds) expect(await bound(() => removeUnused(office, { kind, id: ids[kind]! })), kind).toEqual({ changed: true });
    expect(await owner.class.count({ where: { schoolId: ids.school! } })).toBe(0);
  });
});
