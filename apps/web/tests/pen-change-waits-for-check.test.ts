/**
 * AT A SCHOOL THE OPERATOR HAS NOT CHECKED, NO PEN ALREADY ON A PUPIL'S ACCOUNT IS CHANGED OR REMOVED, FOR ANY PUPIL,
 * UNTIL THE CHECK (decision 0013, rule 1; src/lib/pen-changes.ts, src/lib/unchecked-school.ts notCheckedRefusal). Such a
 * school does not ask for the change or the removal, and does not decide such an ask: the ask, the head's yes and no, the
 * school's own stand-in's no and any yes, a guardian's included, are refused before anything is written, in the sentence
 * that the school, or the college, has not been checked yet. That refusal comes before the number asked for is read
 * against the accounts, and before the answer for a pupil who has left since an ask was made. An ask already open waits:
 * it is not applied before the check, whoever gives the last yes, and once the operator checks the school it is decided
 * and applied. A guardian's no still settles an ask there, and the office may still take one back.
 *
 * As the database's owner (tests/setup.ts). Every pupil here has a place at this suite's school, or college, alone. The
 * school's check is given and withdrawn by writing its mark, as the operator's check writes it. A ZZ school and a ZZ
 * college marked as test fixtures and ZZ-named @test.invalid accounts of this suite's own, removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { decidePenChange, proposePenChange, withdrawPenChange } from "@/lib/pen-changes";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Change Waits ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-change-waits-${who}-${STAMP}@test.invalid`;
/** An eleven-digit number of this run's own, in the form of a PEN. */
const PEN = (n: number) => `${TAIL}${String(n).padStart(2, "0")}`;
const ids: Record<string, string> = {};
const seat: Record<string, string> = {};
const ask: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];

const prefs = { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null };
const ctx = (tag: string, at: string | null, role: string): ActiveContext =>
  ({ sessionId: "test-session", membershipId: at ? seat[tag]! : null, schoolId: at ? ids[at]! : null, role, user: { id: ids[tag]!, name: `${PREFIX} ${tag}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs } }) as ActiveContext;
const office = () => ctx("Office", "U", "ADMIN");
const head = () => ctx("Head", "U", "PRINCIPAL");
const guardian = (tag: string) => ctx(tag, null, "PARENT");

async function person(tag: string, data: Record<string, unknown> = {}): Promise<void> {
  ids[tag] = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, ...data }, select: { id: true } })).id;
  people.push(ids[tag]!);
}
async function staff(tag: string, at: string, role: string): Promise<void> {
  await person(tag);
  seat[tag] = (await db.membership.create({ data: { userId: ids[tag]!, schoolId: ids[at]!, role, status: "ACTIVE" }, select: { id: true } })).id;
}
/** A pupil of `at`, and of nowhere else, whose account holds PEN(n); `by` is a guardian of theirs, a parent or the school's own stand-in. */
async function pupil(tag: string, at: string, n: number, by?: { tag: string; relation: "PARENT" | "SCHOOL" }): Promise<void> {
  await person(tag, { penNumber: PEN(n) });
  seat[tag] = (await db.membership.create({ data: { userId: ids[tag]!, schoolId: ids[at]!, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).id;
  if (!by) return;
  await person(by.tag);
  await db.guardianship.create({ data: { parentUserId: ids[by.tag]!, studentMembershipId: seat[tag]!, studentSchoolId: ids[at]!, relation: by.relation, status: "ACTIVE" } });
}
/** The school's mark, written as the operator's check writes it. */
const mark = (at: string, checked: boolean) => db.school.update({ where: { id: ids[at]! }, data: { verifiedAt: checked ? new Date() : null } });
const accountPen = async (tag: string) => (await db.user.findUniqueOrThrow({ where: { id: ids[tag]! }, select: { penNumber: true } })).penNumber;
const standing = (tag: string) => db.penChangeRequest.findUniqueOrThrow({ where: { id: ask[tag]! }, select: { status: true, principalDecidedAt: true, guardianDecidedAt: true } }).then((r) => ({ status: r.status, head: r.principalDecidedAt !== null, guardian: r.guardianDecidedAt !== null }));
const NOT_CHECKED = { key: "refusal.schoolNotCheckedYet", status: 409 };

beforeAll(async () => {
  for (const [tag, data] of [["U", {}], ["K", { kind: "COLLEGE" }]] as const) {
    ids[tag] = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} ${tag}`, slug: `zz-change-waits-${tag.toLowerCase()}-${STAMP}`, code: `ZCA${TAIL.slice(-6)}${tag}`, contactEmail: MAIL(`school-${tag.toLowerCase()}`), timezone: "Asia/Kolkata", ...data }, select: { id: true } })).id;
    schools.push(ids[tag]!);
  }
  await staff("Office", "U", "ADMIN");
  await staff("Head", "U", "PRINCIPAL");
  await staff("OfficeK", "K", "ADMIN");
  await pupil("Plain", "U", 81);
  await pupil("AtCollege", "K", 82);
  await pupil("Asked", "U", 83, { tag: "Guardian", relation: "PARENT" });
  await pupil("AskedLast", "U", 84, { tag: "GuardianLast", relation: "PARENT" });
  await pupil("AskedStandIn", "U", 85, { tag: "StandIn", relation: "SCHOOL" });
  await pupil("AskedNo", "U", 86, { tag: "GuardianNo", relation: "PARENT" });
  await pupil("AskedBack", "U", 87);
  await pupil("AskedLeft", "U", 88);
});

afterAll(async () => {
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: people } }, { schoolId: { in: schools } }] } });
  await db.penChangeRequest.deleteMany({ where: { schoolId: { in: schools } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.$disconnect();
});

describe("a school the operator has not checked does not ask for a PEN already on a pupil's account to be changed or removed, for any pupil", () => {
  it("the office's ask to change the number, and its ask to remove it, are refused in the sentence, at the field, and no ask is made", async () => {
    await expect(proposePenChange(office(), seat.Plain!, { toPen: PEN(91), reason: "ZZ a typing slip" })).rejects.toMatchObject({ ...NOT_CHECKED, field: "toPen" });
    await expect(proposePenChange(office(), seat.Plain!, { toPen: null, reason: "ZZ remove it" })).rejects.toMatchObject({ ...NOT_CHECKED, field: "toPen" });
    expect({ asks: await db.penChangeRequest.count({ where: { studentMembershipId: seat.Plain! } }), logged: await db.auditLog.count({ where: { action: "pen.propose", targetId: seat.Plain! } }), pen: await accountPen("Plain") }).toEqual({ asks: 0, logged: 0, pen: PEN(81) });
  });

  it("an ask for a number another account holds is refused in the sentence that the school has not been checked yet, and no ask is made", async () => {
    await expect(proposePenChange(office(), seat.Plain!, { toPen: PEN(82), reason: "ZZ a typing slip" })).rejects.toMatchObject({ ...NOT_CHECKED, field: "toPen" });
    expect({ asks: await db.penChangeRequest.count({ where: { studentMembershipId: seat.Plain! } }), logged: await db.auditLog.count({ where: { action: "pen.propose", targetId: seat.Plain! } }), pen: await accountPen("Plain") }).toEqual({ asks: 0, logged: 0, pen: PEN(81) });
  });

  it("an ask for the number the account already holds is answered as the same number, and no ask is made (a guard)", async () => {
    await expect(proposePenChange(office(), seat.Plain!, { toPen: PEN(81), reason: "ZZ the same" })).rejects.toMatchObject({ key: "pupilRecord.penChangeSame", status: 422, field: "toPen" });
    expect(await db.penChangeRequest.count({ where: { studentMembershipId: seat.Plain! } })).toBe(0);
  });

  it("a college not checked answers in the college's own sentence", async () => {
    await expect(proposePenChange(ctx("OfficeK", "K", "ADMIN"), seat.AtCollege!, { toPen: PEN(92), reason: "ZZ a typing slip" })).rejects.toMatchObject({ key: "refusal.collegeNotCheckedYet", status: 409, field: "toPen" });
    expect(await db.penChangeRequest.count({ where: { studentMembershipId: seat.AtCollege! } })).toBe(0);
  });
});

describe("an ask opened while the school was checked waits once the check is withdrawn, and is decided and applied once the school is checked again", () => {
  beforeAll(async () => {
    await mark("U", true);
    for (const [tag, n] of [["Asked", 93], ["AskedLast", 94], ["AskedStandIn", 95], ["AskedNo", 96], ["AskedBack", 97], ["AskedLeft", 98]] as const) ask[tag] = (await proposePenChange(office(), seat[tag]!, { toPen: PEN(n), reason: "ZZ a typing slip" })).id;
    await decidePenChange(head(), ask.AskedLast!, { approve: true });
    // One pupil leaves after the ask was made: the place is given its leaving day, as a leaving writes it.
    await db.membership.update({ where: { id: seat.AskedLeft! }, data: { leftAt: new Date() } });
    await mark("U", false);
  });

  it("the head's yes and the head's no are refused in the sentence, and so is a guardian's yes: the ask stays pending and the PEN as it was", async () => {
    await expect(decidePenChange(head(), ask.Asked!, { approve: true })).rejects.toMatchObject(NOT_CHECKED);
    await expect(decidePenChange(head(), ask.Asked!, { approve: false, reason: "ZZ no" })).rejects.toMatchObject(NOT_CHECKED);
    await expect(decidePenChange(guardian("Guardian"), ask.Asked!, { approve: true })).rejects.toMatchObject(NOT_CHECKED);
    expect({ ...(await standing("Asked")), pen: await accountPen("Asked") }).toEqual({ status: "PENDING", head: false, guardian: false, pen: PEN(83) });
  });

  it("with the head's yes given while the school was checked, a guardian's yes that would be the last is refused: the ask stays pending and the PEN as it was", async () => {
    await expect(decidePenChange(guardian("GuardianLast"), ask.AskedLast!, { approve: true })).rejects.toMatchObject(NOT_CHECKED);
    expect({ ...(await standing("AskedLast")), pen: await accountPen("AskedLast") }).toEqual({ status: "PENDING", head: true, guardian: false, pen: PEN(84) });
  });

  it("the school's own stand-in's no is refused as the head's is, and the ask stays pending", async () => {
    await expect(decidePenChange(guardian("StandIn"), ask.AskedStandIn!, { approve: false, reason: "ZZ no" })).rejects.toMatchObject(NOT_CHECKED);
    expect(await standing("AskedStandIn")).toEqual({ status: "PENDING", head: false, guardian: false });
  });

  it("the head's yes for a pupil who has left since the ask was made is refused in the sentence too, and the ask stays pending", async () => {
    await expect(decidePenChange(head(), ask.AskedLeft!, { approve: true })).rejects.toMatchObject(NOT_CHECKED);
    expect({ ...(await standing("AskedLeft")), pen: await accountPen("AskedLeft") }).toEqual({ status: "PENDING", head: false, guardian: false, pen: PEN(88) });
  });

  it("a guardian's no still settles an ask there, and the office may still take one back (guards)", async () => {
    expect((await decidePenChange(guardian("GuardianNo"), ask.AskedNo!, { approve: false, reason: "ZZ no" })).status).toBe("REJECTED");
    expect((await withdrawPenChange(office(), ask.AskedBack!)).status).toBe("WITHDRAWN");
    expect([await accountPen("AskedNo"), await accountPen("AskedBack")]).toEqual([PEN(86), PEN(87)]);
  });

  it("once the operator checks the school, the asks that waited are decided and applied, and the PEN changes (a guard)", async () => {
    await mark("U", true);
    await decidePenChange(head(), ask.Asked!, { approve: true });
    expect((await decidePenChange(guardian("Guardian"), ask.Asked!, { approve: true })).status).toBe("APPLIED");
    expect((await decidePenChange(guardian("GuardianLast"), ask.AskedLast!, { approve: true })).status).toBe("APPLIED");
    expect([await accountPen("Asked"), await accountPen("AskedLast")]).toEqual([PEN(93), PEN(94)]);
  });
});
