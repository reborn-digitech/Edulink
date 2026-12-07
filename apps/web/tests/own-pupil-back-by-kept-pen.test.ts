/**
 * A SCHOOL TAKES BACK A PUPIL OF ITS OWN BY THE PEN ON ITS OWN RECORD (decision 0013; src/lib/pen.ts matchPen, handed the
 * school's mark by src/lib/intake.ts admitPupils and src/lib/admissions.ts admit). Where a PEN stands on a school's own
 * record of a pupil and on no account, as a first PEN does at a school the operator has not checked, the match by PEN and
 * date of birth reads that school's own records too: an intake row or an application that carries the number with the
 * date of birth on the pupil's account names that pupil, and a pupil who has left comes back on the place they had, with
 * no new account and no second record. A date of birth that is not the one on the account is refused, as a pupil on
 * another school's roll is; a pupil on this school's roll is answered as already on the roll; a record whose pupil's
 * account is closed is not read; where two records hold the number the date of birth names the pupil it fits; and the
 * match reads the records only of the school that asks, checked or not. At a school not checked the number stays on the record and
 * on no account, and once the pupil is back the operator's check puts it on the pupil's account. At a school the operator
 * has checked the intake's row puts the number on the pupil's account as it takes the pupil back, with its log row, where
 * the account holds none, and the record is no longer among the PENs not on pupils' accounts; an admission writes no
 * number on an account that exists, so that its record still stands among them; and where the account holds another
 * number no number on an account is changed, the row saying that the numbers differ.
 *
 * As the database's owner (tests/setup.ts). ZZ schools marked as test fixtures, ZZ-named @test.invalid accounts and a ZZ
 * operator of this suite's own, removed afterwards with the accounts its rows make.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { admit } from "@/lib/admissions";
import type { IntakeRow } from "@/lib/csv";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { admitPupils } from "@/lib/intake";
import { matchPen } from "@/lib/pen";
import { keptBackPupils } from "@/lib/pupil-records";
import type { ActiveContext } from "@/lib/session";
import { setSchoolVerified } from "@/lib/superuser";
import { schoolMark } from "@/lib/unchecked-school";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Own Pupil Back ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-own-pupil-back-${who}-${STAMP}@test.invalid`;
const TZ = "Asia/Kolkata";
const TODAY = todayKey(TZ);
const BORN = "2012-02-12";
const OTHER_DAY = "2012-03-13";
const day = (key: string) => new Date(`${key}T00:00:00.000Z`);
/** An eleven-digit number of this run's own, in the form of a PEN. */
const PEN = (n: number) => `${TAIL}${String(n).padStart(2, "0")}`;
const ids: Record<string, string> = {};
const seat: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
let className = "";

const prefs = { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null };
/** The office of the school `at`: its admin, as the intake and the admission ask. */
const office = (at: string): ActiveContext =>
  ({ sessionId: "test-session", membershipId: seat[`Office${at}`]!, schoolId: ids[at]!, role: "ADMIN", user: { id: ids[`Office${at}`]!, name: `${PREFIX} Office ${at}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs } }) as ActiveContext;
const operator = (): ActiveContext =>
  ({ sessionId: "test-session", membershipId: null, schoolId: null, role: null, user: { id: ids.Operator!, name: `${PREFIX} Operator`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: true, isAppAdmin: false, prefs } }) as ActiveContext;

async function school(tag: string, data: Record<string, unknown> = {}): Promise<void> {
  ids[tag] = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} ${tag}`, slug: `zz-own-pupil-back-${tag.toLowerCase()}-${STAMP}`, code: `ZOP${TAIL.slice(-6)}${tag}`, contactEmail: MAIL(`school-${tag.toLowerCase()}`), timezone: TZ, ...data }, select: { id: true } })).id;
  schools.push(ids[tag]!);
}
async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  ids[tag] = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, ...data }, select: { id: true } })).id;
  people.push(ids[tag]!);
  return ids[tag]!;
}
async function officeOf(at: string): Promise<void> {
  await person(`Office${at}`);
  seat[`Office${at}`] = (await db.membership.create({ data: { userId: ids[`Office${at}`]!, schoolId: ids[at]!, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
}
/**
 * A pupil of the school `at` whose record there holds PEN(n), the account holding none: one who has left, unless `onRoll`.
 * `born` is the date of birth on the account (null for none); `account` is whatever else the account's row carries.
 */
async function pupil(tag: string, at: string, n: number, opts: { born?: string | null; onRoll?: boolean; account?: Record<string, unknown> } = {}): Promise<void> {
  const born = opts.born === undefined ? BORN : opts.born;
  await person(tag, { birthdate: born ? day(born) : null, ...(opts.account ?? {}) });
  seat[tag] = (await db.membership.create({ data: { userId: ids[tag]!, schoolId: ids[at]!, role: "STUDENT", status: "ACTIVE", studentCode: `ZOP-${tag.toUpperCase()}-${TAIL}`, ...(opts.onRoll ? {} : { leftAt: day(addDaysToKey(TODAY, -60)) }) }, select: { id: true } })).id;
  await db.pupilRecord.create({ data: { schoolId: ids[at]!, studentMembershipId: seat[tag]!, penNumber: PEN(n) } });
}
/** A row of an intake list carrying PEN(n) and a date of birth, under a name of its own; at U it names U's class. */
const row = (name: string, n: number, opts: { born?: string; inClass?: boolean; line?: number } = {}): IntakeRow =>
  ({ line: opts.line ?? 2, name: `${PREFIX} ${name}`, birthdateKey: opts.born ?? BORN, className: opts.inClass === false ? null : className, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: null, pen: PEN(n), admissionDateKey: null }) as IntakeRow;
/** An ACCEPTED application at U, or at `at`, that carries PEN(n) and a date of birth, as the office's admit step finds one. */
let applications = 0;
const accepted = async (name: string, n: number, born = BORN, at = "U") =>
  (await db.application.create({ data: { schoolId: ids[at]!, cycleId: ids[at === "U" ? "cycle" : `cycle${at}`]!, number: (applications += 1), serial: `ZOP-${TAIL}-${applications}`, applicantUserId: null, applicantName: `${PREFIX} Family`, childName: `${PREFIX} ${name}`, childBirthdate: day(born), gradeApplied: "7", penNumber: PEN(n), status: "ACCEPTED", relation: "PARENT" }, select: { id: true } })).id;
/** How many accounts hold a place at the suite's schools, how many places there are, and how many pupil records. */
async function census() {
  const at = { schoolId: { in: schools } };
  return { accounts: await db.user.count({ where: { memberships: { some: at } } }), places: await db.membership.count({ where: at }), records: await db.pupilRecord.count({ where: at }) };
}
async function madeSince(before: Awaited<ReturnType<typeof census>>) {
  const now = await census();
  return { accounts: now.accounts - before.accounts, places: now.places - before.places, records: now.records - before.records };
}
/** The rows of the schools' logs that an admission, a link or a PEN's writing leaves: a refusal leaves none of them. */
const admitRows = () => db.auditLog.count({ where: { schoolId: { in: schools }, action: { in: ["student.admit", "admissions.admit", "pen.set"] } } });
/** A pupil's place as it stands: on the roll or not, and the code it carries. */
async function placeOf(tag: string) {
  const m = await db.membership.findUniqueOrThrow({ where: { id: seat[tag]! }, select: { status: true, leftAt: true, studentCode: true } });
  return { onRoll: m.status === "ACTIVE" && m.leftAt === null, code: m.studentCode };
}
/** Where PEN(n) stands: on how many accounts, and on how many of the school's records. */
const standsOf = async (n: number, at = "U") => ({ accounts: await db.user.count({ where: { penNumber: PEN(n) } }), records: await db.pupilRecord.count({ where: { schoolId: ids[at]!, penNumber: PEN(n) } }) });

beforeAll(async () => {
  // U, N and V are not checked; C and K are; O is the school a pupil has gone on to.
  for (const tag of ["U", "O", "N", "V"]) await school(tag);
  for (const tag of ["C", "K"]) await school(tag, { verifiedAt: new Date() });
  await person("Operator", { isSuperuser: true });
  for (const at of ["U", "V", "N", "C"]) await officeOf(at);
  className = `${PREFIX} 7A`;
  ids.class = (await db.class.create({ data: { schoolId: ids.U!, name: className, gradeLevel: "7", joinCode: `ZOP-${TAIL.slice(-6)}` }, select: { id: true } })).id;
  ids.year = (await db.academicYear.create({ data: { schoolId: ids.U!, name: `${PREFIX} year`, startDate: day(addDaysToKey(TODAY, -120)), endDate: day(addDaysToKey(TODAY, 210)), isCurrent: true }, select: { id: true } })).id;
  ids.cycle = (await db.admissionCycle.create({ data: { schoolId: ids.U!, academicYearId: ids.year!, name: `${PREFIX} cycle`, gradesJson: JSON.stringify([{ grade: "7", seats: 20 }]), testRequired: false, status: "OPEN" }, select: { id: true } })).id;
  // The checked school's class, year and cycle, for its admissions.
  ids.classC = (await db.class.create({ data: { schoolId: ids.C!, name: `${PREFIX} C 7A`, gradeLevel: "7", joinCode: `ZOC-${TAIL.slice(-6)}` }, select: { id: true } })).id;
  ids.yearC = (await db.academicYear.create({ data: { schoolId: ids.C!, name: `${PREFIX} year C`, startDate: day(addDaysToKey(TODAY, -120)), endDate: day(addDaysToKey(TODAY, 210)), isCurrent: true }, select: { id: true } })).id;
  ids.cycleC = (await db.admissionCycle.create({ data: { schoolId: ids.C!, academicYearId: ids.yearC!, name: `${PREFIX} cycle C`, gradesJson: JSON.stringify([{ grade: "7", seats: 20 }]), testRequired: false, status: "OPEN" }, select: { id: true } })).id;
  // U's own pupils who have left, each with a PEN on U's record of them and none on the account.
  await pupil("ByRow", "U", 31);
  await pupil("BySeat", "U", 32);
  await pupil("WrongDate", "U", 33);
  await pupil("NoDate", "U", 34, { born: null });
  // One who has gone on to O and is on its roll now.
  await pupil("Elsewhere", "U", 35);
  await db.membership.create({ data: { userId: ids.Elsewhere!, schoolId: ids.O!, role: "STUDENT", status: "ACTIVE" } });
  // One still on U's roll.
  await pupil("OnRoll", "U", 36, { onRoll: true });
  // Two whose accounts are closed: one disabled, one marked as joined into another account.
  await person("Kept");
  await pupil("Disabled", "U", 37, { account: { disabledAt: new Date() } });
  await pupil("Joined", "U", 38, { account: { mergedIntoUserId: ids.Kept! } });
  // Two records that hold one number, their pupils born on different days; and two whose pupils were born on the same day.
  await pupil("TwinA", "U", 39);
  await pupil("TwinB", "U", 39, { born: OTHER_DAY });
  await pupil("PairA", "U", 40);
  await pupil("PairB", "U", 40);
  // Two whom other schools ask for; and one of V's, for the check.
  await pupil("ForOther", "U", 41);
  await pupil("ForChecked", "U", 44);
  await pupil("AtCheck", "V", 43);
  // The checked school's own pupils who have left, each with a PEN on its record of them: two whose accounts hold none,
  // two whose accounts hold another number, one for a wrong date of birth, and one who is on O's roll now.
  await pupil("AtChecked", "C", 42);
  await pupil("SeatChecked", "C", 45);
  await pupil("OtherNumber", "C", 46, { account: { penNumber: PEN(47) } });
  await pupil("OtherSeat", "C", 48, { account: { penNumber: PEN(49) } });
  await pupil("WrongDateC", "C", 50);
  await pupil("ElsewhereC", "C", 51);
  // And two pairs whose records hold one number, the pupils of each pair born on different days.
  await pupil("PairRowA", "C", 53);
  await pupil("PairRowB", "C", 53, { born: OTHER_DAY });
  await pupil("PairSeatA", "C", 54);
  await pupil("PairSeatB", "C", 54, { born: OTHER_DAY });
  await db.membership.create({ data: { userId: ids.ElsewhereC!, schoolId: ids.O!, role: "STUDENT", status: "ACTIVE" } });
});

afterAll(async () => {
  await db.rateLimit.deleteMany({ where: { bucket: { in: schools.flatMap((s) => [`intake:links:${s}`, `intake:lists:${s}`]) } } });
  // The accounts the rows made: every account with a place at the suite's schools that the suite did not make itself.
  const made = (await db.membership.findMany({ where: { schoolId: { in: schools } }, select: { userId: true } })).map((m) => m.userId).filter((id) => !people.includes(id));
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: [...people, ...schools] } }] } });
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: [...people, ...made] } }, { schoolId: { in: schools } }] } });
  await db.authToken.deleteMany({ where: { userId: { in: [...people, ...made] } } });
  await db.operatorAccess.deleteMany({ where: { OR: [{ userId: { in: people } }, { schoolId: { in: schools } }] } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  // The schools' own rows go with them: places, class, year, cycle, applications and pupil records.
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.updateMany({ where: { id: { in: people } }, data: { mergedIntoUserId: null } });
  await db.user.deleteMany({ where: { id: { in: [...people, ...made] } } });
  await db.$disconnect();
});

describe("a school the operator has not checked takes back a pupil of its own by the PEN on its own record", () => {
  it("an intake row that carries the number on the school's record of a pupil who has left, with that pupil's date of birth, takes the pupil back on the place they had: no new account, no second record, the number on no account, and the row says where the number is kept", async () => {
    const before = await census();
    const outcome = (await admitPupils(office("U"), [row("ByRow as typed", 31)])).outcomes[0]!;
    expect({ status: outcome.status, linked: outcome.linked, note: outcome.penNoteKey }).toEqual({ status: "admitted", linked: true, note: "intake.penKeptOnRecord" });
    expect(await placeOf("ByRow")).toEqual({ onRoll: true, code: outcome.studentCode });
    expect(await madeSince(before)).toEqual({ accounts: 0, places: 0, records: 0 });
    expect(await standsOf(31)).toEqual({ accounts: 0, records: 1 });
  });

  it("an admission from an application that carries such a number and date of birth gives the seat to that pupil on the place they had: no new account, no second record, no first sign-in slip, the number on no account", async () => {
    const before = await census();
    const admitted = await admit(office("U"), await accepted("BySeat as applied", 32), { classId: ids.class! });
    expect({ onThePlaceTheyHad: admitted.studentMembershipId === seat.BySeat, slip: admitted.firstSignInCode }).toEqual({ onThePlaceTheyHad: true, slip: null });
    expect(await placeOf("BySeat")).toEqual({ onRoll: true, code: admitted.studentCode });
    expect(await madeSince(before)).toEqual({ accounts: 0, places: 0, records: 0 });
    expect(await standsOf(32)).toEqual({ accounts: 0, records: 1 });
  });

  it("a date of birth that is not the one on the pupil's account is refused, by a row and by an application, and so is a row for a pupil whose account holds no date of birth: nothing is made, nothing is logged for an admission, and nobody comes back", async () => {
    const [before, rows] = [await census(), await admitRows()];
    const outcomes = (await admitPupils(office("U"), [row("WrongDate as typed", 33, { born: OTHER_DAY }), row("NoDate as typed", 34, { line: 3 })])).outcomes;
    expect(outcomes.map((o) => [o.status, o.reasonKey])).toEqual([["skipped", "intake.identityRefused"], ["skipped", "intake.identityRefused"]]);
    await expect(admit(office("U"), await accepted("WrongDate as applied", 33, OTHER_DAY), { classId: ids.class! })).rejects.toMatchObject({ key: "intake.identityRefused" });
    expect(await madeSince(before)).toEqual({ accounts: 0, places: 0, records: 0 });
    expect([(await placeOf("WrongDate")).onRoll, (await placeOf("NoDate")).onRoll, (await admitRows()) - rows]).toEqual([false, false, 0]);
  });

  it("a pupil who is on another school's roll now is refused, by a row and by an application, with the answer a wrong date of birth gets", async () => {
    const [before, rows] = [await census(), await admitRows()];
    const outcome = (await admitPupils(office("U"), [row("Elsewhere as typed", 35)])).outcomes[0]!;
    expect([outcome.status, outcome.reasonKey]).toEqual(["skipped", "intake.identityRefused"]);
    await expect(admit(office("U"), await accepted("Elsewhere as applied", 35), { classId: ids.class! })).rejects.toMatchObject({ key: "intake.identityRefused" });
    expect(await madeSince(before)).toEqual({ accounts: 0, places: 0, records: 0 });
    expect([(await placeOf("Elsewhere")).onRoll, (await admitRows()) - rows]).toEqual([false, 0]);
  });

  it("a pupil who is on the school's roll is answered as already on the roll, by a row under another spelling of the name and by an application, and nothing is made", async () => {
    const before = await census();
    const outcome = (await admitPupils(office("U"), [row("OnRoll as typed", 36)])).outcomes[0]!;
    expect([outcome.status, outcome.reasonKey]).toEqual(["skipped", "intake.alreadyOnRoll"]);
    await expect(admit(office("U"), await accepted("OnRoll as applied", 36), { classId: ids.class! })).rejects.toMatchObject({ key: "admissions.refuseAlreadyOnRoll" });
    expect(await madeSince(before)).toEqual({ accounts: 0, places: 0, records: 0 });
  });

  it("a record whose pupil's account is disabled, or has been joined into another, is not read: each row admits a new pupil, and the closed account's place stays as it was (a guard)", async () => {
    const before = await census();
    const outcomes = (await admitPupils(office("U"), [row("Disabled as typed", 37), row("Joined as typed", 38, { line: 3 })])).outcomes;
    expect(outcomes.map((o) => [o.status, o.linked ?? false, o.penNoteKey])).toEqual([["admitted", false, "intake.penKeptOnRecord"], ["admitted", false, "intake.penKeptOnRecord"]]);
    expect(await madeSince(before)).toEqual({ accounts: 2, places: 2, records: 2 });
    expect([(await placeOf("Disabled")).onRoll, (await placeOf("Joined")).onRoll]).toEqual([false, false]);
  });

  it("where two of the school's records hold the number, the date of birth names the pupil it fits, and a date of birth that fits both names neither", async () => {
    const before = await census();
    const twin = (await admitPupils(office("U"), [row("TwinB as typed", 39, { born: OTHER_DAY })])).outcomes[0]!;
    expect([twin.status, twin.linked]).toEqual(["admitted", true]);
    expect([(await placeOf("TwinA")).onRoll, (await placeOf("TwinB")).onRoll]).toEqual([false, true]);
    const pair = (await admitPupils(office("U"), [row("Pair as typed", 40)])).outcomes[0]!;
    expect([pair.status, pair.reasonKey]).toEqual(["skipped", "intake.identityRefused"]);
    expect([(await placeOf("PairA")).onRoll, (await placeOf("PairB")).onRoll]).toEqual([false, false]);
    expect(await madeSince(before)).toEqual({ accounts: 0, places: 0, records: 0 });
  });

  it("the match by PEN and date of birth reads the records of the school whose mark it is handed, and of no other, at a school the operator has not checked and at one it has", async () => {
    expect([await matchPen(PEN(41), day(BORN), await schoolMark(ids.N!)), await matchPen(PEN(41), day(BORN), await schoolMark(ids.C!))]).toEqual([null, null]);
    expect(await matchPen(PEN(41), day(BORN), await schoolMark(ids.U!))).toEqual({ userId: ids.ForOther });
    // And a checked school's own pupil, by the number on its record: named to that school alone.
    expect([await matchPen(PEN(50), day(BORN), await schoolMark(ids.U!)), await matchPen(PEN(50), day(BORN), await schoolMark(ids.K!))]).toEqual([null, null]);
    expect(await matchPen(PEN(50), day(BORN), await schoolMark(ids.C!))).toEqual({ userId: ids.WrongDateC });
  });

  it("a row at a school whose own records do not hold its number is answered as before, at a school not checked and at a checked one (a guard)", async () => {
    const before = await census();
    const atN = (await admitPupils(office("N"), [row("ForOther at N", 41, { inClass: false })])).outcomes[0]!;
    const atC = (await admitPupils(office("C"), [row("ForChecked at C", 44, { inClass: false })])).outcomes[0]!;
    expect([atN, atC].map((o) => [o.status, o.linked ?? false, o.penNoteKey])).toEqual([["admitted", false, "intake.penKeptOnRecord"], ["admitted", false, undefined]]);
    expect(await madeSince(before)).toEqual({ accounts: 2, places: 2, records: 2 });
    expect([(await placeOf("ForOther")).onRoll, (await placeOf("ForChecked")).onRoll, await db.membership.count({ where: { userId: { in: [ids.ForOther!, ids.ForChecked!] } } })]).toEqual([false, false, 2]);
  });

  it("once the pupil is back, the operator's check puts the one record's number on the pupil's account", async () => {
    const outcome = (await admitPupils(office("V"), [row("AtCheck as typed", 43, { inClass: false })])).outcomes[0]!;
    expect([outcome.status, outcome.linked]).toEqual(["admitted", true]);
    const answer = await setSchoolVerified(operator(), ids.V!, true);
    expect({ ok: answer.ok, moved: answer.moved, leftOut: answer.leftOut?.length }).toEqual({ ok: true, moved: 1, leftOut: 0 });
    expect({ onTheAccount: (await db.user.findUniqueOrThrow({ where: { id: ids.AtCheck! }, select: { penNumber: true } })).penNumber, ...(await standsOf(43, "V")) }).toEqual({ onTheAccount: PEN(43), accounts: 1, records: 1 });
  });
});

describe("a school the operator has checked takes back a pupil of its own by the PEN on its own record too", () => {
  const penSet = (tag: string) => db.auditLog.count({ where: { action: "pen.set", targetId: seat[tag]! } });
  const accountPen = async (tag: string) => (await db.user.findUniqueOrThrow({ where: { id: ids[tag]! }, select: { penNumber: true } })).penNumber;
  const onTheList = async (tag: string) => (await keptBackPupils(office("C"), ids.C!)).some((p) => p.studentMembershipId === seat[tag]);

  it("an intake row takes the pupil back on the place they had, with no new account and no second record, and puts the number on the pupil's account with its log row: the record is no longer among the PENs not on pupils' accounts", async () => {
    const before = await census();
    expect(await onTheList("AtChecked"), "among the PENs not on pupils' accounts before").toBe(true);
    const outcome = (await admitPupils(office("C"), [row("AtChecked as typed", 42, { inClass: false })])).outcomes[0]!;
    expect({ status: outcome.status, linked: outcome.linked, note: outcome.penNoteKey }).toEqual({ status: "admitted", linked: true, note: undefined });
    expect(await placeOf("AtChecked")).toEqual({ onRoll: true, code: outcome.studentCode });
    expect(await madeSince(before)).toEqual({ accounts: 0, places: 0, records: 0 });
    expect({ onTheAccount: await accountPen("AtChecked"), logged: await penSet("AtChecked"), ...(await standsOf(42, "C")), onTheList: await onTheList("AtChecked") }).toEqual({ onTheAccount: PEN(42), logged: 1, accounts: 1, records: 1, onTheList: false });
  });

  it("an admission gives the seat to the pupil on the place they had, with no new account, no second record and no first sign-in slip, and writes no number on the account: the record still stands among the PENs not on pupils' accounts", async () => {
    const before = await census();
    const admitted = await admit(office("C"), await accepted("SeatChecked as applied", 45, BORN, "C"), { classId: ids.classC! });
    expect({ onThePlaceTheyHad: admitted.studentMembershipId === seat.SeatChecked, slip: admitted.firstSignInCode }).toEqual({ onThePlaceTheyHad: true, slip: null });
    expect(await placeOf("SeatChecked")).toEqual({ onRoll: true, code: admitted.studentCode });
    expect(await madeSince(before)).toEqual({ accounts: 0, places: 0, records: 0 });
    expect({ onTheAccount: await accountPen("SeatChecked"), logged: await penSet("SeatChecked"), ...(await standsOf(45, "C")), onTheList: await onTheList("SeatChecked") }).toEqual({ onTheAccount: null, logged: 0, accounts: 0, records: 1, onTheList: true });
  });

  it("where two of the school's records hold the number, the date of birth names the pupil it fits: an intake row takes that pupil back and puts the number on that pupil's account, the other record as it was and still among the PENs not on pupils' accounts; an admission takes that pupil back and writes no number", async () => {
    const before = await census();
    const outcome = (await admitPupils(office("C"), [row("PairRowB as typed", 53, { born: OTHER_DAY, inClass: false })])).outcomes[0]!;
    expect([outcome.status, outcome.linked]).toEqual(["admitted", true]);
    expect({ back: [(await placeOf("PairRowA")).onRoll, (await placeOf("PairRowB")).onRoll], onAccounts: [await accountPen("PairRowA"), await accountPen("PairRowB")], logged: [await penSet("PairRowA"), await penSet("PairRowB")], ...(await standsOf(53, "C")), onTheList: [await onTheList("PairRowA"), await onTheList("PairRowB")] }).toEqual({ back: [false, true], onAccounts: [null, PEN(53)], logged: [0, 1], accounts: 1, records: 2, onTheList: [true, false] });
    const admitted = await admit(office("C"), await accepted("PairSeatB as applied", 54, OTHER_DAY, "C"), { classId: ids.classC! });
    expect(admitted.studentMembershipId === seat.PairSeatB, "the seat on the place of the pupil the date of birth fits").toBe(true);
    expect({ back: [(await placeOf("PairSeatA")).onRoll, (await placeOf("PairSeatB")).onRoll], onAccounts: [await accountPen("PairSeatA"), await accountPen("PairSeatB")], logged: [await penSet("PairSeatA"), await penSet("PairSeatB")], ...(await standsOf(54, "C")), onTheList: [await onTheList("PairSeatA"), await onTheList("PairSeatB")] }).toEqual({ back: [false, true], onAccounts: [null, null], logged: [0, 0], accounts: 0, records: 2, onTheList: [true, true] });
    expect(await madeSince(before)).toEqual({ accounts: 0, places: 0, records: 0 });
  });

  it("where the pupil's account holds another number, the pupil comes back and no number on an account is changed: the row says that the numbers differ, and an admission says nothing of them", async () => {
    const before = await census();
    const outcome = (await admitPupils(office("C"), [row("OtherNumber as typed", 46, { inClass: false })])).outcomes[0]!;
    expect({ status: outcome.status, linked: outcome.linked, note: outcome.penNoteKey }).toEqual({ status: "admitted", linked: true, note: "intake.penDiffers" });
    const admitted = await admit(office("C"), await accepted("OtherSeat as applied", 48, BORN, "C"), { classId: ids.classC! });
    expect(admitted.studentMembershipId === seat.OtherSeat, "the seat on the place they had").toBe(true);
    expect(await madeSince(before)).toEqual({ accounts: 0, places: 0, records: 0 });
    expect({ row: [await accountPen("OtherNumber"), (await standsOf(46, "C")).records, await penSet("OtherNumber")], seat: [await accountPen("OtherSeat"), (await standsOf(48, "C")).records, await penSet("OtherSeat")] }).toEqual({ row: [PEN(47), 1, 0], seat: [PEN(49), 1, 0] });
  });

  it("a date of birth that is not the one on the pupil's account, and a pupil who is on another school's roll now, are refused there as at a school not checked, by a row and by an application, and nothing is made", async () => {
    const [before, rows] = [await census(), await admitRows()];
    const outcomes = (await admitPupils(office("C"), [row("WrongDateC as typed", 50, { born: OTHER_DAY, inClass: false }), row("ElsewhereC as typed", 51, { inClass: false, line: 3 })])).outcomes;
    expect(outcomes.map((o) => [o.status, o.reasonKey])).toEqual([["skipped", "intake.identityRefused"], ["skipped", "intake.identityRefused"]]);
    await expect(admit(office("C"), await accepted("WrongDateC as applied", 50, OTHER_DAY, "C"), { classId: ids.classC! })).rejects.toMatchObject({ key: "intake.identityRefused" });
    await expect(admit(office("C"), await accepted("ElsewhereC as applied", 51, BORN, "C"), { classId: ids.classC! })).rejects.toMatchObject({ key: "intake.identityRefused" });
    expect(await madeSince(before)).toEqual({ accounts: 0, places: 0, records: 0 });
    expect([(await placeOf("WrongDateC")).onRoll, (await placeOf("ElsewhereC")).onRoll, await standsOf(50, "C"), await standsOf(51, "C"), (await admitRows()) - rows]).toEqual([false, false, { accounts: 0, records: 1 }, { accounts: 0, records: 1 }, 0]);
  });
});
