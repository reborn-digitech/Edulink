/**
 * A FIRST PEN GOES ONTO A PUPIL'S ACCOUNT ONLY FROM A SCHOOL WHERE THE PUPIL'S PLACE HAS NOT BEEN LEFT
 * (src/lib/pupil-records.ts savePupilRecord), as the office's writers of a date of birth and a legal name, and a change of
 * PEN, already ask. The office's save that enters a first PEN for a pupil who has left is refused at the PEN, before
 * anything is written; the rest of that pupil's record is saved as before; and, for a pupil who has left, a save that
 * sends back the number the school's own record already holds enters nothing and leaves it as it stands, since the
 * office's form sends the PEN back on every save.
 *
 * As the database's owner (tests/setup.ts). A ZZ school, its office person and ZZ pupils of the suite's own, removed after.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { savePupilRecord } from "@/lib/pupil-records";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ First PEN ${STAMP}`;
const PEN = { left: `91${TAIL}`, onRoll: `92${TAIL}`, onRecord: `93${TAIL}` };
const ids: Record<string, string> = {};
const people: string[] = [];
let office: ActiveContext;

async function pupil(tag: string, left: boolean): Promise<{ userId: string; membershipId: string }> {
  const user = await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-first-pen-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isMinor: true, isTestFixture: true }, select: { id: true } });
  people.push(user.id);
  const seat = await db.membership.create({ data: { userId: user.id, schoolId: ids.school!, role: "STUDENT", status: "ACTIVE", studentCode: `STU-ZFP${tag.slice(0, 2).toUpperCase()}${TAIL.slice(-5)}`, ...(left ? { leftAt: new Date() } : {}) }, select: { id: true } });
  ids[tag] = seat.id;
  ids[`${tag}User`] = user.id;
  return { userId: user.id, membershipId: seat.id };
}

const accountPen = (tag: string) => db.user.findUniqueOrThrow({ where: { id: ids[`${tag}User`]! }, select: { penNumber: true } }).then((u) => u.penNumber);
const record = (tag: string) => db.pupilRecord.findUnique({ where: { studentMembershipId: ids[tag]! }, select: { penNumber: true, fatherName: true } });
const penRows = (tag: string) => db.auditLog.count({ where: { action: "pen.set", targetId: ids[tag]! } });
const logRows = (tag: string) => db.auditLog.count({ where: { targetId: ids[tag]! } });

beforeAll(async () => {
  // A school the operator has checked, so that nothing here waits on that check.
  ids.school = (await db.school.create({ data: { name: `${PREFIX} School`, slug: `zz-first-pen-${STAMP}`, code: `ZFP${TAIL}`, contactEmail: `zz-first-pen-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, verifiedAt: new Date() }, select: { id: true } })).id;
  const admin = await db.user.create({ data: { name: `${PREFIX} Office`, email: `zz-first-pen-office-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true }, select: { id: true } });
  people.push(admin.id);
  const seat = await db.membership.create({ data: { userId: admin.id, schoolId: ids.school, role: "ADMIN", status: "ACTIVE" }, select: { id: true } });
  office = {
    sessionId: "test", membershipId: seat.id, schoolId: ids.school, role: "ADMIN",
    user: { id: admin.id, name: "ZZ Office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  };
  await pupil("Left", true);
  await pupil("OnRoll", false);
  await pupil("Kept", true);
  // The school's own record of a pupil who has left holds a number the account does not.
  await db.pupilRecord.create({ data: { schoolId: ids.school, studentMembershipId: ids.Kept!, penNumber: PEN.onRecord } });
});

afterAll(async () => {
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: ids.school ?? "none" }, { actorUserId: { in: people } }] } });
  await db.pupilRecord.deleteMany({ where: { schoolId: ids.school ?? "none" } });
  await db.membership.deleteMany({ where: { schoolId: ids.school ?? "none" } });
  if (ids.school) await db.school.deleteMany({ where: { id: ids.school } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a first PEN goes onto a pupil's account only from a school where the pupil's place has not been left", () => {
  it("for a pupil who has left, the office's save that enters a first PEN is refused at the PEN, and nothing is written: not the account's PEN, the record, or a row in the school's log", async () => {
    await expect(savePupilRecord(office, ids.Left!, { penNumber: PEN.left, fatherName: "ZZ Father" })).rejects.toMatchObject({ key: "pupilRecord.penPupilLeft", status: 409, field: "penNumber" });
    expect(await accountPen("Left")).toBeNull();
    expect(await record("Left")).toBeNull();
    expect(await logRows("Left")).toBe(0);
  });

  it("the rest of a pupil's record is saved as before after the pupil has left (a guard)", async () => {
    // The PEN as it stands when the case runs, so that the guard leans on no case before it.
    const before = { record: (await record("Left"))?.penNumber ?? null, account: await accountPen("Left") };
    await savePupilRecord(office, ids.Left!, { fatherName: "ZZ Father Again" });
    expect(await record("Left")).toMatchObject({ fatherName: "ZZ Father Again", penNumber: before.record });
    expect(await accountPen("Left")).toBe(before.account);
  });

  it("for a pupil who has left, a save that sends back the number the school's own record already holds enters nothing, and leaves that number as it stands", async () => {
    await savePupilRecord(office, ids.Kept!, { penNumber: PEN.onRecord, fatherName: "ZZ Father Kept" });
    expect(await record("Kept")).toMatchObject({ penNumber: PEN.onRecord, fatherName: "ZZ Father Kept" });
    expect(await accountPen("Kept")).toBeNull();
    expect(await penRows("Kept")).toBe(0);
  });

  it("a pupil whose place has not been left is given a first PEN as before (a guard)", async () => {
    await savePupilRecord(office, ids.OnRoll!, { penNumber: PEN.onRoll });
    expect(await accountPen("OnRoll")).toBe(PEN.onRoll);
    expect(await penRows("OnRoll")).toBe(1);
  });
});
