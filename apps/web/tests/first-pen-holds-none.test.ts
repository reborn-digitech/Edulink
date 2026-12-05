/**
 * A FIRST PEN IS WRITTEN ONLY WHERE THE ACCOUNT STILL HOLDS NONE (src/lib/pen.ts assignPen, asked with `holds: null` by
 * src/lib/intake.ts admitPupils for a row that brings a pupil back and by src/lib/pupil-records.ts savePupilRecord where
 * it enters a first number): an account that comes to hold a number while its row is taken in keeps it, the row taken in
 * and saying that the numbers differ, with no pen.set row; and an account that comes to hold a number while its record is
 * saved keeps it, the save refused as changed meanwhile, nothing of it written.
 *
 * The account is given its number through the suite's own connection, for the one call that asks it to: for the record's
 * save at the moment the PEN's write is reached (src/lib/pen.ts assignPen is stood in for), and for the intake's row as the
 * row's PEN is weighed (src/lib/unchecked-school.ts uncheckedSchoolRefusal is stood in for).
 *
 * As the database's owner (tests/setup.ts). A ZZ school, its office person, a class and ZZ pupils of the suite's own,
 * removed after.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const MEANWHILE = vi.hoisted(() => ({ write: null as null | (() => Promise<void>), beforeRow: null as null | (() => Promise<void>) }));
vi.mock("@/lib/unchecked-school", async (importOriginal) => {
  const original = (await importOriginal()) as typeof import("@/lib/unchecked-school");
  return {
    ...original,
    uncheckedSchoolRefusal: async (...args: Parameters<typeof original.uncheckedSchoolRefusal>) => {
      const write = MEANWHILE.beforeRow;
      MEANWHILE.beforeRow = null;
      if (write) await write();
      return original.uncheckedSchoolRefusal(...args);
    },
  };
});
vi.mock("@/lib/pen", async (importOriginal) => {
  const original = (await importOriginal()) as typeof import("@/lib/pen");
  return {
    ...original,
    assignPen: async (...args: Parameters<typeof original.assignPen>) => {
      const write = MEANWHILE.write;
      MEANWHILE.write = null;
      if (write) await write();
      return original.assignPen(...args);
    },
  };
});

import { PrismaClient } from "@prisma/client";
import { admitPupils } from "@/lib/intake";
import { savePupilRecord } from "@/lib/pupil-records";
import type { IntakeRow } from "@/lib/csv";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ PEN Holds None ${STAMP}`;
const BORN = "2014-07-07";
/** Each pupil's number as the office enters it, and the number the account comes to hold meanwhile. */
const PEN = { intake: `81${TAIL}`, intakeMeanwhile: `82${TAIL}`, record: `83${TAIL}`, recordMeanwhile: `84${TAIL}` };
const ids: Record<string, string> = {};
const people: string[] = [];
let office: ActiveContext;
let className = "";

const accountPen = (userId: string) => db.user.findUniqueOrThrow({ where: { id: userId }, select: { penNumber: true } }).then((u) => u.penNumber);
/** The pen.set rows in the school's log for a person's places at the school. */
async function penRows(userId: string): Promise<number> {
  const seats = (await db.membership.findMany({ where: { userId, schoolId: ids.school! }, select: { id: true } })).map((m) => m.id);
  return db.auditLog.count({ where: { action: "pen.set", schoolId: ids.school!, targetId: { in: seats } } });
}
/** The account given a number through the suite's own connection when the PEN's write is next reached. */
function meanwhile(userId: string, pen: string): void {
  MEANWHILE.write = async () => {
    await db.user.update({ where: { id: userId }, data: { penNumber: pen } });
  };
}
/** The account given a number through the suite's own connection as the intake weighs the row's PEN. */
function meanwhileBeforeRow(userId: string, pen: string): void {
  MEANWHILE.beforeRow = async () => {
    await db.user.update({ where: { id: userId }, data: { penNumber: pen } });
  };
}

beforeAll(async () => {
  // A school the operator has checked, so that nothing here waits on that check.
  ids.school = (await db.school.create({ data: { name: `${PREFIX} School`, slug: `zz-pen-holds-none-${STAMP}`, code: `ZPH${TAIL}`, contactEmail: `zz-pen-holds-none-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, verifiedAt: new Date() }, select: { id: true } })).id;
  const admin = await db.user.create({ data: { name: `${PREFIX} Office`, email: `zz-pen-holds-none-office-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true }, select: { id: true } });
  people.push(admin.id);
  const seat = await db.membership.create({ data: { userId: admin.id, schoolId: ids.school, role: "ADMIN", status: "ACTIVE" }, select: { id: true } });
  office = {
    sessionId: "test", membershipId: seat.id, schoolId: ids.school, role: "ADMIN",
    user: { id: admin.id, name: "ZZ Office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  };
  className = `${PREFIX} 5A`;
  await db.class.create({ data: { schoolId: ids.school, name: className, gradeLevel: "5", joinCode: `ZPH-${TAIL.slice(-6)}` } });
  // A pupil who left the school, coming back by the code the school gave them and their date of birth.
  const returning = await db.user.create({ data: { name: `${PREFIX} Returning`, email: `zz-pen-holds-none-returning-${STAMP}@test.invalid`, prefs: "{}", isMinor: true, birthdate: new Date(`${BORN}T00:00:00.000Z`), isTestFixture: true }, select: { id: true } });
  people.push(returning.id);
  ids.returning = returning.id;
  ids.returningCode = `STU-ZPHRE${TAIL.slice(-5)}`;
  await db.membership.create({ data: { userId: returning.id, schoolId: ids.school, role: "STUDENT", status: "ACTIVE", studentCode: ids.returningCode, leftAt: new Date("2026-04-30T00:00:00.000Z") } });
  // A pupil on the roll whose record the office saves.
  const onRoll = await db.user.create({ data: { name: `${PREFIX} On Roll`, email: `zz-pen-holds-none-onroll-${STAMP}@test.invalid`, prefs: "{}", isMinor: true, isTestFixture: true }, select: { id: true } });
  people.push(onRoll.id);
  ids.onRoll = onRoll.id;
  ids.onRollSeat = (await db.membership.create({ data: { userId: onRoll.id, schoolId: ids.school, role: "STUDENT", status: "ACTIVE", studentCode: `STU-ZPHON${TAIL.slice(-5)}` }, select: { id: true } })).id;
});

afterAll(async () => {
  MEANWHILE.write = null;
  MEANWHILE.beforeRow = null;
  const school = ids.school ?? "none";
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: school }, { actorUserId: { in: people } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.authToken.deleteMany({ where: { userId: { in: people } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: school } });
  await db.enrollment.deleteMany({ where: { schoolId: school } });
  await db.pupilRecord.deleteMany({ where: { schoolId: school } });
  await db.class.deleteMany({ where: { schoolId: school } });
  await db.membership.deleteMany({ where: { schoolId: school } });
  await db.school.deleteMany({ where: { id: school } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a first PEN is written only where the account still holds none", () => {
  it("a first PEN from an intake row is written only where the account still holds none when the row is taken in: an account that comes to hold a number meanwhile keeps it, the row taken in and saying that the numbers differ, with no pen.set row", async () => {
    meanwhileBeforeRow(ids.returning!, PEN.intakeMeanwhile);
    const row = { line: 2, name: `${PREFIX} Returning`, birthdateKey: BORN, className, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: ids.returningCode!, pen: PEN.intake, admissionDateKey: null } as IntakeRow;
    const res = await admitPupils(office, [row]);
    MEANWHILE.beforeRow = null;
    expect(res.outcomes[0]).toMatchObject({ status: "admitted", warnKey: "intake.penDiffers" });
    expect(await accountPen(ids.returning!)).toBe(PEN.intakeMeanwhile);
    expect(await penRows(ids.returning!)).toBe(0);
  });

  it("a first PEN from the record's save is written only where the account still holds none when it is saved: an account that comes to hold a number meanwhile keeps it, the save refused as changed meanwhile, nothing of it written", async () => {
    meanwhile(ids.onRoll!, PEN.recordMeanwhile);
    await expect(savePupilRecord(office, ids.onRollSeat!, { penNumber: PEN.record, fatherName: "ZZ Father" })).rejects.toMatchObject({ key: "pupilRecord.penChangedMeanwhile", status: 409 });
    expect(await accountPen(ids.onRoll!)).toBe(PEN.recordMeanwhile);
    expect(await penRows(ids.onRoll!)).toBe(0);
    expect(await db.pupilRecord.findUnique({ where: { studentMembershipId: ids.onRollSeat! }, select: { fatherName: true } })).toBeNull();
  });
});
