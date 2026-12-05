/**
 * THE INTAKE WRITES A FIRST PEN ON THE ACCOUNT IT LINKS WITH THE ROW, OR NOT AT ALL, AND THE SCHOOL'S LOG SAYS SO
 * (src/lib/intake.ts admitPupils, its link branch): the number goes onto the account in the row's own transaction, with
 * a pen.set row in the school's log as the record's save writes, a row that carries no PEN; a row whose transaction
 * fails leaves no number on the account; a number another account is found to hold is left off, the row admitted and
 * saying so, as before, with no pen.set row; and any other refusal at the PEN's write fails the row, and the number with
 * it.
 *
 * The row's transaction is made to fail by the step that brings the pupil's grade in line with the class
 * (src/lib/grade-level.ts syncGradeLevel), which it runs after the PEN's write: stood in for by this suite, to throw for
 * the one row that asks it to. The PEN's write (src/lib/pen.ts assignPen) is stood in for too, to write the number and
 * then refuse with a refusal of another kind, for the one row that asks it to.
 *
 * As the database's owner (tests/setup.ts). A ZZ school, its office person, a class and ZZ pupils of the suite's own,
 * removed after.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const FAIL = vi.hoisted(() => ({ next: false }));
const PEN_REFUSES = vi.hoisted(() => ({ next: false }));
vi.mock("@/lib/pen", async (importOriginal) => {
  const original = (await importOriginal()) as typeof import("@/lib/pen");
  const { RuleRefusal } = await import("@/lib/rule-refusal");
  return {
    ...original,
    assignPen: async (...args: Parameters<typeof original.assignPen>) => {
      await original.assignPen(...args);
      if (PEN_REFUSES.next) {
        PEN_REFUSES.next = false;
        throw new RuleRefusal("pupilRecord.penFormat", 422, undefined, "penNumber");
      }
    },
  };
});
vi.mock("@/lib/grade-level", async (importOriginal) => {
  const original = (await importOriginal()) as typeof import("@/lib/grade-level");
  return {
    ...original,
    syncGradeLevel: async (...args: Parameters<typeof original.syncGradeLevel>) => {
      if (FAIL.next) {
        FAIL.next = false;
        throw new Error("ZZ the row's transaction fails here");
      }
      return original.syncGradeLevel(...args);
    },
  };
});

import { PrismaClient } from "@prisma/client";
import { admitPupils } from "@/lib/intake";
import type { IntakeRow } from "@/lib/csv";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Intake PEN ${STAMP}`;
const BORN = "2014-07-07";
const PEN = { failed: `94${TAIL}`, admitted: `95${TAIL}`, taken: `96${TAIL}`, refused: `97${TAIL}` };
const ids: Record<string, string> = {};
const people: string[] = [];
const codes: Record<string, string> = {};
let office: ActiveContext;
let className = "";

/** A pupil who left the suite's school, coming back by the code the school gave them and their date of birth. */
async function leaver(tag: string): Promise<void> {
  const user = await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-intake-pen-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isMinor: true, birthdate: new Date(`${BORN}T00:00:00.000Z`), isTestFixture: true }, select: { id: true } });
  people.push(user.id);
  ids[tag] = user.id;
  codes[tag] = `STU-ZIP${tag.slice(0, 2).toUpperCase()}${TAIL.slice(-5)}`;
  await db.membership.create({ data: { userId: user.id, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE", studentCode: codes[tag], leftAt: new Date("2026-04-30T00:00:00.000Z") } });
}

const row = (tag: string, pen: string): IntakeRow =>
  ({ line: 2, name: `${PREFIX} ${tag}`, birthdateKey: BORN, className, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: codes[tag]!, pen, admissionDateKey: null }) as IntakeRow;
const accountPen = (tag: string) => db.user.findUniqueOrThrow({ where: { id: ids[tag]! }, select: { penNumber: true } }).then((u) => u.penNumber);
/** The pen.set rows in the school's log for the pupil's place at the school. */
async function penRows(tag: string): Promise<number> {
  const seats = (await db.membership.findMany({ where: { userId: ids[tag]!, schoolId: ids.school! }, select: { id: true } })).map((m) => m.id);
  return db.auditLog.count({ where: { action: "pen.set", schoolId: ids.school!, targetId: { in: seats } } });
}

beforeAll(async () => {
  // A school the operator has checked, so that nothing here waits on that check.
  ids.school = (await db.school.create({ data: { name: `${PREFIX} School`, slug: `zz-intake-pen-${STAMP}`, code: `ZIP${TAIL}`, contactEmail: `zz-intake-pen-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, verifiedAt: new Date() }, select: { id: true } })).id;
  const admin = await db.user.create({ data: { name: `${PREFIX} Office`, email: `zz-intake-pen-office-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true }, select: { id: true } });
  people.push(admin.id);
  const seat = await db.membership.create({ data: { userId: admin.id, schoolId: ids.school, role: "ADMIN", status: "ACTIVE" }, select: { id: true } });
  office = {
    sessionId: "test", membershipId: seat.id, schoolId: ids.school, role: "ADMIN",
    user: { id: admin.id, name: "ZZ Office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  };
  className = `${PREFIX} 5A`;
  await db.class.create({ data: { schoolId: ids.school, name: className, gradeLevel: "5", joinCode: `ZIP-${TAIL.slice(-6)}` } });
  await leaver("Failed");
  await leaver("Admitted");
  await leaver("Taken");
  await leaver("Refused");
  // Another account already holds the third row's number.
  const holder = await db.user.create({ data: { name: `${PREFIX} Holder`, email: `zz-intake-pen-holder-${STAMP}@test.invalid`, prefs: "{}", penNumber: PEN.taken, isTestFixture: true }, select: { id: true } });
  people.push(holder.id);
});

afterAll(async () => {
  FAIL.next = false;
  PEN_REFUSES.next = false;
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
  await db.rateLimit.deleteMany({ where: { bucket: { in: [`intake:links:${school}`, `intake:lists:${school}`] } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("the intake writes a first PEN on the account it links with the row, or not at all", () => {
  it("a row whose transaction fails leaves no PEN on the account it would have linked, and no row in the school's log", async () => {
    FAIL.next = true;
    const res = await admitPupils(office, [row("Failed", PEN.failed)]);
    expect(res.outcomes[0]).toMatchObject({ status: "failed", reasonKey: "intake.couldNotAdmit" });
    expect(await accountPen("Failed")).toBeNull();
    expect(await penRows("Failed")).toBe(0);
  });

  it("a row admitted writes its first PEN with the row, and the school's log holds one pen.set row for it, which carries no PEN", async () => {
    const res = await admitPupils(office, [row("Admitted", PEN.admitted)]);
    expect(res.outcomes[0]).toMatchObject({ status: "admitted" });
    expect(await accountPen("Admitted")).toBe(PEN.admitted);
    expect(await penRows("Admitted")).toBe(1);
    const seats = (await db.membership.findMany({ where: { userId: ids.Admitted!, schoolId: ids.school! }, select: { id: true } })).map((m) => m.id);
    const logged = await db.auditLog.findMany({ where: { action: "pen.set", schoolId: ids.school!, targetId: { in: seats } }, select: { meta: true } });
    expect(JSON.stringify(logged)).not.toContain(PEN.admitted);
  });

  it("a number another account holds is left off, the row admitted and saying so, and the school's log holds no pen.set row for it (a guard)", async () => {
    const res = await admitPupils(office, [row("Taken", PEN.taken)]);
    expect(res.outcomes[0]).toMatchObject({ status: "admitted", warnKey: "intake.penTaken" });
    expect(await accountPen("Taken")).toBeNull();
    expect(await penRows("Taken")).toBe(0);
  });

  it("a refusal at the PEN's write other than a number another account holds fails the row, and the number with it", async () => {
    PEN_REFUSES.next = true;
    const res = await admitPupils(office, [row("Refused", PEN.refused)]);
    expect(res.outcomes[0]).toMatchObject({ status: "failed", reasonKey: "intake.couldNotAdmit" });
    expect(await accountPen("Refused")).toBeNull();
    expect(await penRows("Refused")).toBe(0);
  });
});
