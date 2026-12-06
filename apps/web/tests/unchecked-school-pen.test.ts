/**
 * A SCHOOL THE OPERATOR HAS NOT CHECKED DOES NOT ENTER A FIRST PEN, ASK FOR A PEN TO BE CHANGED OR REMOVED, OR DECIDE
 * SUCH AN ASK, FOR A PERSON WHO IS OR WAS AT ANOTHER SCHOOL OR COLLEGE HERE, OR WHO HAS A CHILD AT ONE; AND A CHANGE OF
 * PEN ALREADY ASKED IS NOT APPLIED THERE, WHOEVER GIVES THE LAST YES (decision 0013, rule 1; src/lib/pupil-records.ts,
 * src/lib/intake.ts, src/lib/pen-changes.ts). The record's save is refused at the PEN with nothing written; the intake
 * leaves a row's PEN off, takes the pupil in and says so in a note of its own; the ask is refused and none is made; the
 * head's yes and no, the school's own stand-in's no and any yes are refused, the ask staying pending, while a guardian's
 * no settles it, whatever else the guardian is at the school, and the office takes an ask back as before. A checked
 * school is as before.
 *
 * As the database's owner (tests/setup.ts), signed in through minted sessions as tests/pen-changes.test.ts does: the
 * reads under the application's role are held by tests/unchecked-school-pen-app-role.test.ts. ZZ schools and people of
 * the suite's own, removed after.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, type ActiveContext } from "@/lib/session";
import { __resetCookies } from "../tests/stubs/next-headers";
import { savePupilRecord } from "@/lib/pupil-records";
import { admitPupils } from "@/lib/intake";
import { decidePenChange, proposePenChange, withdrawPenChange } from "@/lib/pen-changes";
import { setSchoolVerified } from "@/lib/superuser";
import type { IntakeRow } from "@/lib/csv";
import { POST as recordPost } from "@/app/api/v1/office/pupil-records/[membershipId]/route";
import { POST as proposePost } from "@/app/api/v1/office/pupil-records/[membershipId]/pen-change/route";
import { POST as headDecide } from "@/app/api/v1/office/pen-changes/[requestId]/decide/route";
import { POST as guardianDecide } from "@/app/api/v1/family/pen-changes/[requestId]/decide/route";
import { GET as meGet } from "@/app/api/v1/me/route";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Unchecked PEN ${STAMP}`;
const SCHOOL_SENTENCE = "Shalaghar has not checked this school yet, and this cannot be done here until it has.";
const BORN = "2013-03-03";
let n = 0;
/** A fresh eleven-digit PEN of the suite's own: 8, two digits of a counter, and the stamp's last eight. */
const pen = () => `8${String(n++ % 100).padStart(2, "0")}${TAIL.slice(-8)}`;
const ids: Record<string, string> = {};
const seat: Record<string, string> = {};
const people: string[] = [];
const codes: Record<string, string> = {};

async function school(tag: string, data: Record<string, unknown> = {}): Promise<void> {
  ids[tag] = (await db.school.create({ data: { name: `${PREFIX} ${tag}`, slug: `zz-unchecked-pen-${tag.toLowerCase()}-${STAMP}`, code: `ZUP${TAIL.slice(-6)}${tag}`, contactEmail: `zz-unchecked-pen-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", isTestFixture: true, ...data }, select: { id: true } })).id;
}

async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  const user = await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: `zz-unchecked-pen-${tag.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, ...data }, select: { id: true } });
  people.push(user.id);
  ids[tag] = user.id;
  return user.id;
}

/** A place: `seat[tag]` is the person's place at the first school they are given. */
async function place(tag: string, schoolTag: string, role = "STUDENT", data: Record<string, unknown> = {}): Promise<string> {
  const m = await db.membership.create({ data: { userId: ids[tag]!, schoolId: ids[schoolTag]!, role, status: "ACTIVE", ...data }, select: { id: true } });
  seat[tag] ??= m.id;
  return m.id;
}

function ctx(tag: string, schoolTag: string | null, role: string): ActiveContext {
  return {
    sessionId: "test", membershipId: schoolTag ? (seat[tag] ?? null) : null, schoolId: schoolTag ? ids[schoolTag]! : null, role: role as ActiveContext["role"],
    user: { id: ids[tag]!, name: tag, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: tag === "Operator", isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  };
}

async function signIn(tag: string, schoolTag: string | null, role: string): Promise<void> {
  __resetCookies();
  await createSession(ids[tag]!, { schoolId: schoolTag ? ids[schoolTag]! : null, role: role as never });
}

const accountPen = (tag: string) => db.user.findUniqueOrThrow({ where: { id: ids[tag]! }, select: { penNumber: true } }).then((u) => u.penNumber);
const penRows = (tag: string) => db.auditLog.count({ where: { action: { in: ["pen.set", "pen.apply"] }, targetId: seat[tag]! } });
const json = (body: unknown) => new Request("http://localhost/api/v1/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) });
const check = (on: boolean) => setSchoolVerified(ctx("Operator", null, "ADMIN"), ids.U!, on);

beforeAll(async () => {
  await school("U");
  await school("C", { verifiedAt: new Date() });
  await school("O", { verifiedAt: new Date() });
  await school("K", { kind: "COLLEGE" });
  await person("Operator", { isSuperuser: true });
  for (const [tag, at, role] of [["OfficeU", "U", "ADMIN"], ["HeadU", "U", "PRINCIPAL"], ["OfficeC", "C", "ADMIN"], ["HeadC", "C", "PRINCIPAL"], ["OfficeK", "K", "ADMIN"], ["StandIn", "U", "TEACHER"]] as const) {
    await person(tag);
    await place(tag, at, role);
  }
  // Pupils of U, each with a place at O, and none, at C, at K.
  for (const [tag, at, elsewhere, data] of [
    ["Placed", "U", true, {}],
    ["Placed2", "U", true, {}],
    ["Plain", "U", false, {}],
    ["PlacedC", "C", true, {}],
    ["PlacedK", "K", true, {}],
    ["WithPen", "U", true, { penNumber: pen() }],
    ["Asked", "U", true, { penNumber: pen() }],
    ["AskedLast", "U", true, { penNumber: pen() }],
    ["AskedC", "C", true, { penNumber: pen() }],
  ] as const) {
    await person(tag, data);
    await place(tag, at);
    if (elsewhere) await place(tag, "O", "STUDENT", { leftAt: new Date() });
  }
  // A guardian of Asked, and the school's stand-in for a second pupil with an ask.
  await person("Guardian");
  await db.guardianship.create({ data: { parentUserId: ids.Guardian!, studentMembershipId: seat.Asked!, studentSchoolId: ids.U!, relation: "PARENT", status: "ACTIVE" } });
  // A guardian of AskedLast, and one of AskedC at the checked school.
  await person("GuardianLast");
  await db.guardianship.create({ data: { parentUserId: ids.GuardianLast!, studentMembershipId: seat.AskedLast!, studentSchoolId: ids.U!, relation: "PARENT", status: "ACTIVE" } });
  await person("GuardianC");
  await db.guardianship.create({ data: { parentUserId: ids.GuardianC!, studentMembershipId: seat.AskedC!, studentSchoolId: ids.C!, relation: "PARENT", status: "ACTIVE" } });
  await person("AskedStandIn", { penNumber: pen() });
  await place("AskedStandIn", "U");
  await place("AskedStandIn", "O", "STUDENT", { leftAt: new Date() });
  await db.guardianship.create({ data: { parentUserId: ids.StandIn!, studentMembershipId: seat.AskedStandIn!, studentSchoolId: ids.U!, relation: "SCHOOL", status: "ACTIVE" } });
  // A pupil whose guardian is also on U's staff.
  await person("GuardianStaff");
  await place("GuardianStaff", "U", "TEACHER");
  await person("AskedStaff", { penNumber: pen() });
  await place("AskedStaff", "U");
  await place("AskedStaff", "O", "STUDENT", { leftAt: new Date() });
  await db.guardianship.create({ data: { parentUserId: ids.GuardianStaff!, studentMembershipId: seat.AskedStaff!, studentSchoolId: ids.U!, relation: "PARENT", status: "ACTIVE" } });
  // Pupils coming back by the code their school gave them.
  ids.classU = (await db.class.create({ data: { schoolId: ids.U!, name: `${PREFIX} U 6A`, gradeLevel: "6", joinCode: `ZUP-U${TAIL.slice(-5)}` }, select: { id: true } })).id;
  await db.class.create({ data: { schoolId: ids.U!, name: `${PREFIX} U 6B moved up`, gradeLevel: "6", joinCode: `ZUP-P${TAIL.slice(-5)}`, promotedAt: new Date() } });
  await db.class.create({ data: { schoolId: ids.K!, name: `${PREFIX} K FY`, gradeLevel: "FY", joinCode: `ZUP-K${TAIL.slice(-5)}` } });
  await db.class.create({ data: { schoolId: ids.C!, name: `${PREFIX} C 6A`, gradeLevel: "6", joinCode: `ZUP-C${TAIL.slice(-5)}` } });
  for (const [tag, at, elsewhere] of [["Back", "U", true], ["BackPromoted", "U", true], ["BackK", "K", true], ["BackC", "C", true], ["BackPlain", "U", false]] as const) {
    await person(tag, { birthdate: new Date(`${BORN}T00:00:00.000Z`), isMinor: true });
    codes[tag] = `STU-ZUP${tag.toUpperCase()}${TAIL.slice(-5)}`;
    await place(tag, at, "STUDENT", { studentCode: codes[tag], leftAt: new Date("2026-04-30T00:00:00.000Z") });
    if (elsewhere) await place(tag, "O", "STUDENT", { leftAt: new Date("2026-05-31T00:00:00.000Z") });
  }
});

afterAll(async () => {
  __resetCookies();
  const schools = ["U", "C", "O", "K"].map((k) => ids[k]).filter(Boolean) as string[];
  await db.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: people } }, { schoolId: { in: schools } }, { targetId: { in: schools } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.session.deleteMany({ where: { userId: { in: people } } });
  await db.penChangeRequest.deleteMany({ where: { schoolId: { in: schools } } });
  await db.guardianship.deleteMany({ where: { OR: [{ parentUserId: { in: people } }, { studentSchoolId: { in: schools } }] } });
  await db.enrollment.deleteMany({ where: { schoolId: { in: schools } } });
  await db.pupilRecord.deleteMany({ where: { schoolId: { in: schools } } });
  await db.class.deleteMany({ where: { schoolId: { in: schools } } });
  await db.membership.deleteMany({ where: { schoolId: { in: schools } } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.rateLimit.deleteMany({ where: { bucket: { in: schools.flatMap((s) => [`intake:links:${s}`, `intake:lists:${s}`]) } } });
  await db.$disconnect();
});

describe("a school the operator has not checked does not enter a first PEN for a person with a life at another school", () => {
  it("the record's save is refused at the PEN, at the door and by the library, in the sentence, and nothing of the record is saved", async () => {
    await signIn("OfficeU", "U", "ADMIN");
    const res = await recordPost(json({ penNumber: pen(), city: "ZZ Pune" }), params({ membershipId: seat.Placed! }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe(SCHOOL_SENTENCE);
    await expect(savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.Placed!, { penNumber: pen(), city: "ZZ Pune" })).rejects.toMatchObject({ key: "refusal.schoolNotCheckedYet", status: 409, field: "penNumber" });
    expect(await accountPen("Placed")).toBeNull();
    expect(await db.pupilRecord.findUnique({ where: { studentMembershipId: seat.Placed! } })).toBeNull();
    expect(await penRows("Placed")).toBe(0);
  });

  it("a college not checked answers in the college's own sentence", async () => {
    await expect(savePupilRecord(ctx("OfficeK", "K", "ADMIN"), seat.PlacedK!, { penNumber: pen() })).rejects.toMatchObject({ key: "refusal.collegeNotCheckedYet", status: 409, field: "penNumber" });
  });

  it("at a school not checked, a pupil with no life elsewhere has a first PEN kept on the school's record, and at a checked school a pupil with a place at another school is given it on the account", async () => {
    const plainPen = pen();
    await savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.Plain!, { penNumber: plainPen });
    // At a school the operator has not checked, a first PEN stands on the school's record alone until the check.
    expect(await accountPen("Plain")).toBeNull();
    expect((await db.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId: seat.Plain! }, select: { penNumber: true } })).penNumber).toBe(plainPen);
    expect(await db.auditLog.count({ where: { action: "pen.set", targetId: seat.Plain! } })).toBe(0);
    // So does one an intake row brings for the school's own returning pupil, and the row says so.
    const backPen = pen();
    const back = (await admitPupils(ctx("OfficeU", "U", "ADMIN"), [{ line: 2, name: `${PREFIX} BackPlain`, birthdateKey: BORN, className: `${PREFIX} U 6A`, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: codes.BackPlain!, pen: backPen, admissionDateKey: null } as IntakeRow])).outcomes[0];
    expect(back).toMatchObject({ status: "admitted", penNoteKey: "intake.penKeptOnRecord" });
    expect(await accountPen("BackPlain")).toBeNull();
    const backSeats = (await db.membership.findMany({ where: { userId: ids.BackPlain!, schoolId: ids.U! }, select: { id: true } })).map((m) => m.id);
    expect((await db.pupilRecord.findMany({ where: { studentMembershipId: { in: backSeats } }, select: { penNumber: true } })).map((r) => r.penNumber)).toEqual([backPen]);
    const atC = pen();
    await savePupilRecord(ctx("OfficeC", "C", "ADMIN"), seat.PlacedC!, { penNumber: atC });
    expect(await accountPen("PlacedC")).toBe(atC);
  });

  it("once the operator checks the school its office enters the first PEN, and from the moment the check is withdrawn it is refused again", async () => {
    expect(await check(true)).toEqual({ ok: true, moved: 2, leftOut: [] });
    const taken = pen();
    await savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.Placed!, { penNumber: taken });
    expect(await accountPen("Placed")).toBe(taken);
    expect(await check(false)).toEqual({ ok: true });
    await expect(savePupilRecord(ctx("OfficeU", "U", "ADMIN"), seat.Placed2!, { penNumber: pen() })).rejects.toMatchObject({ key: "refusal.schoolNotCheckedYet" });
    expect(await accountPen("Placed2")).toBeNull();
  });
});

describe("at a school the operator has not checked, the intake leaves a row's PEN off for a returning pupil with a life elsewhere", () => {
  const row = (tag: string, className: string): IntakeRow =>
    ({ line: 2, name: `${PREFIX} ${tag}`, birthdateKey: BORN, className, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: codes[tag]!, pen: pen(), admissionDateKey: null }) as IntakeRow;

  it("the pupil is taken in without the PEN, and the row says so in a note of its own", async () => {
    const res = await admitPupils(ctx("OfficeU", "U", "ADMIN"), [row("Back", `${PREFIX} U 6A`)]);
    expect(res.outcomes[0]).toMatchObject({ status: "admitted", penNoteKey: "intake.penNotChecked", warnKey: "intake.penNotChecked" });
    expect(await accountPen("Back")).toBeNull();
  });

  it("where the class's note also applies, the row carries both: the class's and the PEN's", async () => {
    const res = await admitPupils(ctx("OfficeU", "U", "ADMIN"), [row("BackPromoted", `${PREFIX} U 6B moved up`)]);
    expect(res.outcomes[0]).toMatchObject({ status: "admitted", warnKey: "intake.classWasPromoted", penNoteKey: "intake.penNotChecked" });
    expect(await accountPen("BackPromoted")).toBeNull();
  });

  it("a college not checked says so in the college's own note", async () => {
    const res = await admitPupils(ctx("OfficeK", "K", "ADMIN"), [row("BackK", `${PREFIX} K FY`)]);
    expect(res.outcomes[0]).toMatchObject({ status: "admitted", penNoteKey: "intake.penNotCheckedCollege" });
    expect(await accountPen("BackK")).toBeNull();
  });
});

describe("a school the operator has not checked does not ask for a PEN to be changed or removed for a person with a life elsewhere", () => {
  it("refused at the door and by the library, in the sentence, and no ask is made", async () => {
    await signIn("OfficeU", "U", "ADMIN");
    const res = await proposePost(json({ toPen: pen(), reason: "ZZ a typing slip" }), params({ membershipId: seat.WithPen! }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe(SCHOOL_SENTENCE);
    await expect(proposePenChange(ctx("OfficeU", "U", "ADMIN"), seat.WithPen!, { toPen: null, reason: "ZZ remove it" })).rejects.toMatchObject({ key: "refusal.schoolNotCheckedYet", status: 409, field: "toPen" });
    expect(await db.penChangeRequest.count({ where: { studentMembershipId: seat.WithPen! } })).toBe(0);
  });
});

describe("a change of PEN asked while the school was checked is neither decided nor applied there once the check is withdrawn", () => {
  let request = "";
  let standInRequest = "";
  let lastRequest = "";
  let staffRequest = "";
  let fromPen: string | null = null;
  let lastFrom: string | null = null;

  beforeAll(async () => {
    expect(await check(true)).toEqual({ ok: true, moved: 0, leftOut: [] });
    fromPen = await accountPen("Asked");
    request = (await proposePenChange(ctx("OfficeU", "U", "ADMIN"), seat.Asked!, { toPen: pen(), reason: "ZZ a typing slip" })).id;
    standInRequest = (await proposePenChange(ctx("OfficeU", "U", "ADMIN"), seat.AskedStandIn!, { toPen: pen(), reason: "ZZ a typing slip" })).id;
    staffRequest = (await proposePenChange(ctx("OfficeU", "U", "ADMIN"), seat.AskedStaff!, { toPen: pen(), reason: "ZZ a typing slip" })).id;
    lastFrom = await accountPen("AskedLast");
    lastRequest = (await proposePenChange(ctx("OfficeU", "U", "ADMIN"), seat.AskedLast!, { toPen: pen(), reason: "ZZ a typing slip" })).id;
    await decidePenChange(ctx("HeadU", "U", "PRINCIPAL"), lastRequest, { approve: true });
    expect(await check(false)).toEqual({ ok: true });
  });

  it("the head's yes and the head's no are refused, at the door and by the library, and so is a guardian's yes; the ask stays pending and the PEN as it was", async () => {
    await signIn("HeadU", "U", "PRINCIPAL");
    const res = await headDecide(json({ approve: true }), params({ requestId: request }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe(SCHOOL_SENTENCE);
    await expect(decidePenChange(ctx("HeadU", "U", "PRINCIPAL"), request, { approve: false, reason: "ZZ no" })).rejects.toMatchObject({ key: "refusal.schoolNotCheckedYet", status: 409 });
    await signIn("Guardian", null, "PARENT");
    expect((await guardianDecide(json({ approve: true }), params({ requestId: request }))).status).toBe(409);
    await expect(decidePenChange(ctx("Guardian", null, "PARENT"), request, { approve: true })).rejects.toMatchObject({ key: "refusal.schoolNotCheckedYet" });
    expect(await db.penChangeRequest.findUniqueOrThrow({ where: { id: request }, select: { status: true, principalDecidedAt: true, guardianDecidedAt: true } })).toEqual({ status: "PENDING", principalDecidedAt: null, guardianDecidedAt: null });
    expect(await accountPen("Asked")).toBe(fromPen);
  });

  it("with the head's yes given while the school was checked and the check then withdrawn, a guardian's yes that would be the last is refused, the ask stays pending and the PEN as it was", async () => {
    await signIn("GuardianLast", null, "PARENT");
    const res = await guardianDecide(json({ approve: true }), params({ requestId: lastRequest }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe(SCHOOL_SENTENCE);
    await expect(decidePenChange(ctx("GuardianLast", null, "PARENT"), lastRequest, { approve: true })).rejects.toMatchObject({ key: "refusal.schoolNotCheckedYet", status: 409 });
    expect(await db.penChangeRequest.findUniqueOrThrow({ where: { id: lastRequest }, select: { status: true, principalApproved: true, guardianDecidedAt: true } })).toEqual({ status: "PENDING", principalApproved: true, guardianDecidedAt: null });
    expect(await accountPen("AskedLast")).toBe(lastFrom);
  });

  it("the school's own stand-in's no is refused as the head's is, and the ask stays pending", async () => {
    await expect(decidePenChange(ctx("StandIn", null, "PARENT"), standInRequest, { approve: false, reason: "ZZ no" })).rejects.toMatchObject({ key: "refusal.schoolNotCheckedYet", status: 409 });
    expect(await db.penChangeRequest.findUniqueOrThrow({ where: { id: standInRequest }, select: { status: true, guardianDecidedAt: true } })).toEqual({ status: "PENDING", guardianDecidedAt: null });
  });

  it("a guardian who is also on the school's staff decides as a guardian: their no settles the ask (a guard)", async () => {
    const view = await decidePenChange(ctx("GuardianStaff", null, "PARENT"), staffRequest, { approve: false, reason: "ZZ no" });
    expect(view.status).toBe("REJECTED");
  });

  it("with the school checked again, the head's and the guardian's yes are taken and the PEN changes (a guard)", async () => {
    expect(await check(true)).toEqual({ ok: true, moved: 0, leftOut: [] });
    await decidePenChange(ctx("HeadU", "U", "PRINCIPAL"), request, { approve: true });
    const view = await decidePenChange(ctx("Guardian", null, "PARENT"), request, { approve: true });
    expect(view.status).toBe("APPLIED");
    expect(await accountPen("Asked")).not.toBe(fromPen);
    expect(await check(false)).toEqual({ ok: true });
  });

  it("a guardian's no settles an ask, and the office takes an ask back, as before (guards)", async () => {
    const one = (await (async () => {
      await check(true);
      const made = await proposePenChange(ctx("OfficeU", "U", "ADMIN"), seat.Asked!, { toPen: pen(), reason: "ZZ another slip" });
      await check(false);
      return made;
    })()).id;
    expect((await decidePenChange(ctx("Guardian", null, "PARENT"), one, { approve: false, reason: "ZZ no" })).status).toBe("REJECTED");
    await check(true);
    const two = (await proposePenChange(ctx("OfficeU", "U", "ADMIN"), seat.Asked!, { toPen: pen(), reason: "ZZ a third slip" })).id;
    await check(false);
    expect((await withdrawPenChange(ctx("OfficeU", "U", "ADMIN"), two)).status).toBe("WITHDRAWN");
  });
});

describe("a checked school takes each act as before", () => {
  it("at a checked school, the intake writes, the ask is made and the head's and guardian's yes apply, for a pupil with a place at another school (a guard)", async () => {
    const backPen = pen();
    const res = await admitPupils(ctx("OfficeC", "C", "ADMIN"), [{ line: 2, name: `${PREFIX} BackC`, birthdateKey: BORN, className: `${PREFIX} C 6A`, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: codes.BackC!, pen: backPen, admissionDateKey: null } as IntakeRow]);
    expect(res.outcomes[0]).toMatchObject({ status: "admitted" });
    expect(res.outcomes[0]?.penNoteKey).toBeUndefined();
    expect(await accountPen("BackC")).toBe(backPen);
    const toPen = pen();
    const asked = await proposePenChange(ctx("OfficeC", "C", "ADMIN"), seat.AskedC!, { toPen, reason: "ZZ a typing slip" });
    expect(asked.status).toBe("PENDING");
    await decidePenChange(ctx("HeadC", "C", "PRINCIPAL"), asked.id, { approve: true });
    expect((await decidePenChange(ctx("GuardianC", null, "PARENT"), asked.id, { approve: true })).status).toBe("APPLIED");
    expect(await accountPen("AskedC")).toBe(toPen);
  });
});

describe("the notice when the operator checks a school", () => {
  it("a college's office is told what the check opens in the college's own words", async () => {
    expect(await setSchoolVerified(ctx("Operator", null, "ADMIN"), ids.K!, true)).toEqual({ ok: true, moved: 0, leftOut: [], atCollege: true });
    const told = await db.notification.findMany({ where: { userId: ids.OfficeK!, titleKey: "notifTitle.schoolVerified" }, select: { bodyKey: true, title: true, body: true } });
    expect(told).toEqual([
      {
        bodyKey: "notifBody.collegeVerified",
        title: `Shalaghar has checked ${PREFIX} K`,
        body: `Shalaghar has checked ${PREFIX} K. It may now bring over a student who has an account from another school or college, by PEN and date of birth, and set, change or remove the date of birth, the legal name or the PEN of a person who is or was at another school or college here, or who has a child at one. Any PEN your office kept on the college’s own records has been put on its student’s account where the student is still on the roll and no other account and no other student of the college holds the same number; the college’s records show any that were not.`,
      },
    ]);
  });
});

describe("whether the active school has been checked, as /api/v1/me says it", () => {
  it("an office of a school not checked reads false, and of a checked school true", async () => {
    await signIn("OfficeU", "U", "ADMIN");
    expect(((await (await meGet()).json()) as { schoolChecked?: boolean | null }).schoolChecked).toBe(false);
    await signIn("OfficeC", "C", "ADMIN");
    expect(((await (await meGet()).json()) as { schoolChecked?: boolean | null }).schoolChecked).toBe(true);
  });
});
