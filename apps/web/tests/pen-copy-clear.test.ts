/**
 * A SCHOOL'S ADMIN MAY CLEAR THE SCHOOL'S OWN COPY OF A PEN WHERE THE PUPIL'S ACCOUNT HOLDS ANOTHER NUMBER
 * (src/lib/pupil-records.ts savePupilRecord, pupilRecordFor, keptBackPupils). At a school the operator has checked, where
 * the school's record of a pupil holds another PEN than the one on the pupil's account, the admin's save of a blank PEN
 * clears the school's copy: the account is not written, the school's log holds one row for it with no number, and the
 * pupil leaves the list of PENs not on pupils' accounts, a pupil who has left as one on the roll. The record's view says
 * to the admin, and to nobody else, where the copy may be cleared. Nothing else of the PEN is opened by it: a head's
 * blank and an admin's other number are refused as before, and so is a blank where the copy holds the account's number,
 * where there is none, and at a school the operator has not checked.
 *
 * As the database's owner (tests/setup.ts). Two ZZ schools marked as test fixtures, one checked by the operator and one
 * not, and ZZ-named @test.invalid accounts of this suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { keptBackPupils, pupilRecordFor, savePupilRecord } from "@/lib/pupil-records";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Copy Clear ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-copy-clear-${who}-${STAMP}@test.invalid`;
/** An eleven-digit number of this run's own, in the form of a PEN. */
const PEN = (n: number) => `${TAIL}${String(n).padStart(2, "0")}`;
const ids: Record<string, string> = {};
const seat: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];

const prefs = { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null };
const ctx = (tag: string, at: string, role: string): ActiveContext =>
  ({ sessionId: "test-session", membershipId: seat[tag]!, schoolId: ids[at]!, role, user: { id: ids[tag]!, name: `${PREFIX} ${tag}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs } }) as ActiveContext;
const admin = () => ctx("Office", "C", "ADMIN");

/** A person of the suite's own with a place at `at`; a pupil's account holds `onAccount` and the school's record `onRecord`. */
async function person(tag: string, at: string, role: string, pens: { onAccount?: string; onRecord?: string; left?: boolean } = {}): Promise<void> {
  ids[tag] = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, penNumber: pens.onAccount ?? null }, select: { id: true } })).id;
  people.push(ids[tag]!);
  seat[tag] = (await db.membership.create({ data: { userId: ids[tag]!, schoolId: ids[at]!, role, status: "ACTIVE", ...(pens.left ? { leftAt: new Date("2026-04-30T00:00:00.000Z") } : {}) }, select: { id: true } })).id;
  if (role === "STUDENT") await db.pupilRecord.create({ data: { schoolId: ids[at]!, studentMembershipId: seat[tag]!, penNumber: pens.onRecord ?? null } });
}
/** What stands where for a pupil: the account's PEN, the record's copy, and the rows of the school's log for a copy cleared, whose meta holds nothing. */
async function standsFor(tag: string) {
  const account = (await db.user.findUniqueOrThrow({ where: { id: ids[tag]! }, select: { penNumber: true } })).penNumber;
  const copy = (await db.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId: seat[tag]! }, select: { penNumber: true } })).penNumber;
  const logged = await db.auditLog.findMany({ where: { action: "pen.copyCleared", targetId: seat[tag]! }, select: { schoolId: true, actorUserId: true, meta: true } });
  return { account, copy, logged };
}
const onTheList = async (tag: string) => (await keptBackPupils(admin(), ids.C!)).some((p) => p.studentMembershipId === seat[tag]);
const clearable = async (who: ActiveContext, tag: string) => (await pupilRecordFor(who, seat[tag]!)).penCopyClearable ?? false;

beforeAll(async () => {
  for (const [tag, data] of [["C", { verifiedAt: new Date() }], ["U", {}]] as const) {
    ids[tag] = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} ${tag}`, slug: `zz-copy-clear-${tag.toLowerCase()}-${STAMP}`, code: `ZCC${TAIL.slice(-6)}${tag}`, contactEmail: MAIL(`school-${tag.toLowerCase()}`), timezone: "Asia/Kolkata", ...data }, select: { id: true } })).id;
    schools.push(ids[tag]!);
  }
  await person("Office", "C", "ADMIN");
  await person("Head", "C", "PRINCIPAL");
  await person("OfficeU", "U", "ADMIN");
  // At the checked school: a pupil whose record holds another number than the account's, and one such who has left; one
  // whose record holds the account's number; and one whose record holds none.
  await person("Differs", "C", "STUDENT", { onAccount: PEN(71), onRecord: PEN(72) });
  await person("DiffersLeft", "C", "STUDENT", { onAccount: PEN(73), onRecord: PEN(74), left: true });
  await person("Same", "C", "STUDENT", { onAccount: PEN(75), onRecord: PEN(75) });
  await person("NoCopy", "C", "STUDENT", { onAccount: PEN(76) });
  // At the school not checked: a pupil whose record holds another number than the account's.
  await person("AtU", "U", "STUDENT", { onAccount: PEN(77), onRecord: PEN(78) });
});

afterAll(async () => {
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: people } }, { schoolId: { in: schools } }] } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a school's admin may clear the school's own copy of a PEN where the pupil's account holds another number", () => {
  it("the record's view says to the admin, and to nobody else, where the copy may be cleared: where the record holds another number than the account's, at a school the operator has checked", async () => {
    expect({ differs: await clearable(admin(), "Differs"), left: await clearable(admin(), "DiffersLeft"), same: await clearable(admin(), "Same"), none: await clearable(admin(), "NoCopy") }).toEqual({ differs: true, left: true, same: false, none: false });
    expect({ toTheHead: await clearable(ctx("Head", "C", "PRINCIPAL"), "Differs"), notChecked: await clearable(ctx("OfficeU", "U", "ADMIN"), "AtU") }).toEqual({ toTheHead: false, notChecked: false });
  });

  it("a head's blank and an admin's other number are refused as before, and nothing of the PEN is written (guards)", async () => {
    await expect(savePupilRecord(ctx("Head", "C", "PRINCIPAL"), seat.Differs!, { penNumber: "" })).rejects.toMatchObject({ key: "pupilRecord.penOnlyAdmin" });
    await expect(savePupilRecord(admin(), seat.Differs!, { penNumber: PEN(79) })).rejects.toMatchObject({ key: "pupilRecord.penChangeNeedsApproval", field: "penNumber" });
    expect(await standsFor("Differs")).toEqual({ account: PEN(71), copy: PEN(72), logged: [] });
  });

  it("a blank is refused where the copy holds the account's number, where the record holds none, and at a school the operator has not checked; nothing is written and nothing logged (guards)", async () => {
    await expect(savePupilRecord(admin(), seat.Same!, { penNumber: "" })).rejects.toMatchObject({ key: "pupilRecord.penChangeNeedsApproval", field: "penNumber" });
    await expect(savePupilRecord(admin(), seat.NoCopy!, { penNumber: "" })).rejects.toMatchObject({ key: "pupilRecord.penChangeNeedsApproval", field: "penNumber" });
    await expect(savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.AtU!, { penNumber: "" })).rejects.toMatchObject({ key: "pupilRecord.penChangeNeedsApproval", field: "penNumber" });
    expect([await standsFor("Same"), await standsFor("NoCopy"), await standsFor("AtU")]).toEqual([
      { account: PEN(75), copy: PEN(75), logged: [] },
      { account: PEN(76), copy: null, logged: [] },
      { account: PEN(77), copy: PEN(78), logged: [] },
    ]);
  });

  it("the admin's blank PEN clears the school's copy: the account keeps its number, the school's log holds one row with no number, the pupil leaves the list of PENs not on pupils' accounts, and the rest of the save is written", async () => {
    expect(await onTheList("Differs"), "on the list before").toBe(true);
    await savePupilRecord(admin(), seat.Differs!, { penNumber: "", fatherName: "ZZ Mohan" });
    expect(await standsFor("Differs")).toEqual({ account: PEN(71), copy: null, logged: [{ schoolId: ids.C, actorUserId: ids.Office, meta: "{}" }] });
    expect({ onTheList: await onTheList("Differs"), clearable: await clearable(admin(), "Differs"), father: (await db.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId: seat.Differs! }, select: { fatherName: true } })).fatherName }).toEqual({ onTheList: false, clearable: false, father: "ZZ Mohan" });
  });

  it("the same for a pupil who has left: the copy is cleared, logged once, and the pupil leaves the list", async () => {
    expect(await onTheList("DiffersLeft"), "on the list before").toBe(true);
    await savePupilRecord(admin(), seat.DiffersLeft!, { penNumber: "" });
    expect(await standsFor("DiffersLeft")).toEqual({ account: PEN(73), copy: null, logged: [{ schoolId: ids.C, actorUserId: ids.Office, meta: "{}" }] });
    expect(await onTheList("DiffersLeft")).toBe(false);
  });
});
