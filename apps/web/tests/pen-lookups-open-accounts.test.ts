/**
 * A LOOK-UP BY PEN FINDS ONLY AN ACCOUNT THAT IS OPEN (src/lib/pen.ts holderOf, and through it lookupPen and matchPen;
 * src/lib/intake.ts admitPupils; src/lib/admissions.ts admit). An account that has been joined into another, or is
 * disabled, is not found by its PEN: the office's look-up answers as for a number nobody holds, the match by PEN and date
 * of birth names nobody, and at a school the operator has checked an intake row or an admission that carries the number
 * admits the pupil on a new account. A number another account holds does not go onto that new account: it stays on the
 * school's own record, and the row says so. At a school the operator has not checked (decision 0013, rule 1), an intake
 * row with no code of the school's, or an admission, that carries a number an account holds, open or not, and names no
 * pupil the school may take back, is refused before anything is written; a pupil of that school's own who has left is
 * still taken back by the number their open account holds, or by the number on the school's own record of them, with
 * their date of birth.
 *
 * As the database's owner (tests/setup.ts). A ZZ school marked as a test fixture and checked by the operator, with a class,
 * a year and an admission cycle of its own; a second ZZ school, where the open pupil once was; a third, not checked,
 * with a class, a year and a cycle of its own; and ZZ-named @test.invalid accounts of this suite's own, removed
 * afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { admit } from "@/lib/admissions";
import type { IntakeRow } from "@/lib/csv";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { admitPupils } from "@/lib/intake";
import { lookupPen, matchPen } from "@/lib/pen";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-9);
const PREFIX = `ZZ Open Holder ${STAMP.toString(36)}`;
const MAIL = (who: string) => `zz-open-holder-${who}-${STAMP}@test.invalid`;
const TZ = "Asia/Kolkata";
const TODAY = todayKey(TZ);
const BORN = "2012-02-12";
const day = (key: string) => new Date(`${key}T00:00:00.000Z`);
/** An eleven-digit number of this run's own, in the form of a PEN. */
const PEN = (n: number) => `${TAIL}${String(n).padStart(2, "0")}`;
const ids: Record<string, string> = {};
const people: string[] = [];
const schools: string[] = [];
let className = "";

const office = (): ActiveContext =>
  ({
    sessionId: "test-session", membershipId: ids.officeSeat!, schoolId: ids.school!, role: "ADMIN",
    user: { id: ids.Office!, name: `${PREFIX} Office`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
      prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  }) as ActiveContext;

async function person(tag: string, data: Record<string, unknown> = {}): Promise<string> {
  ids[tag] = (await db.user.create({ data: { name: `${PREFIX} ${tag}`, email: MAIL(tag.toLowerCase()), prefs: "{}", isTestFixture: true, ...data }, select: { id: true } })).id;
  people.push(ids[tag]!);
  return ids[tag]!;
}
const row = (tag: string, n: number): IntakeRow =>
  ({ line: 2, name: `${PREFIX} ${tag}`, birthdateKey: BORN, className, pupilEmail: null, guardianEmail: null, guardianName: null, relation: "PARENT", studentCode: null, pen: PEN(n), admissionDateKey: null }) as IntakeRow;
/** An ACCEPTED application that carries the PEN and the date of birth, as the office's admit step finds one. */
const accepted = async (tag: string, n: number) =>
  (await db.application.create({ data: { schoolId: ids.school!, cycleId: ids.cycle!, number: n, serial: `ZOH-${TAIL}-${n}`, applicantUserId: null, applicantName: `${PREFIX} Family`, childName: `${PREFIX} ${tag}`, childBirthdate: day(BORN), gradeApplied: "7", penNumber: PEN(n), status: "ACCEPTED", relation: "PARENT" }, select: { id: true } })).id;
/** The pupil whose place at the school carries a student code, and what stands where: the account's PEN, and the PEN on the school's record of that place. */
async function placed(studentCode: string) {
  const m = await db.membership.findFirstOrThrow({ where: { schoolId: ids.school!, role: "STUDENT", studentCode }, select: { userId: true, user: { select: { penNumber: true } }, pupilRecord: { select: { penNumber: true } } } });
  return { userId: m.userId, onAccount: m.user.penNumber, onRecord: m.pupilRecord?.penNumber ?? null };
}
const placesOf = (userId: string) => db.membership.count({ where: { userId } });

beforeAll(async () => {
  for (const tag of ["school", "other"]) {
    ids[tag] = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} ${tag}`, slug: `zz-open-holder-${tag}-${STAMP}`, code: `ZOH${TAIL.slice(-6)}${tag[0]}`, contactEmail: MAIL(`school-${tag}`), timezone: TZ, verifiedAt: new Date() }, select: { id: true } })).id;
    schools.push(ids[tag]!);
  }
  await person("Office");
  ids.officeSeat = (await db.membership.create({ data: { userId: ids.Office!, schoolId: ids.school!, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  className = `${PREFIX} 7A`;
  ids.class = (await db.class.create({ data: { schoolId: ids.school!, name: className, gradeLevel: "7", joinCode: `ZOH-${TAIL.slice(-6)}` }, select: { id: true } })).id;
  ids.year = (await db.academicYear.create({ data: { schoolId: ids.school!, name: `${PREFIX} year`, startDate: day(addDaysToKey(TODAY, -120)), endDate: day(addDaysToKey(TODAY, 210)), isCurrent: true }, select: { id: true } })).id;
  ids.cycle = (await db.admissionCycle.create({ data: { schoolId: ids.school!, academicYearId: ids.year!, name: `${PREFIX} cycle`, gradesJson: JSON.stringify([{ grade: "7", seats: 20 }]), testRequired: false, status: "OPEN" }, select: { id: true } })).id;
  // Four accounts that hold a PEN, with the same date of birth: one marked as joined into another account and disabled;
  // one marked as joined alone; one disabled alone; and one open.
  await person("Kept");
  await person("JoinedRow", { birthdate: day(BORN), penNumber: PEN(61), mergedIntoUserId: ids.Kept!, disabledAt: new Date() });
  await person("JoinedSeat", { birthdate: day(BORN), penNumber: PEN(62), mergedIntoUserId: ids.Kept! });
  await person("Disabled", { birthdate: day(BORN), penNumber: PEN(63), disabledAt: new Date() });
  await person("Open", { birthdate: day(BORN), penNumber: PEN(64) });
  // The open pupil once was at the other school, and has left it.
  await db.membership.create({ data: { userId: ids.Open!, schoolId: ids.other!, role: "STUDENT", status: "ACTIVE", leftAt: day(addDaysToKey(TODAY, -40)) } });
});

afterAll(async () => {
  await db.rateLimit.deleteMany({ where: { bucket: { in: schools.flatMap((s) => [`intake:links:${s}`, `intake:lists:${s}`]) } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: people } }, { targetId: { in: people } }] } });
  const made = (await db.membership.findMany({ where: { schoolId: { in: schools } }, select: { userId: true } })).map((m) => m.userId).filter((id) => !people.includes(id));
  await db.notification.deleteMany({ where: { OR: [{ userId: { in: [...people, ...made] } }, { schoolId: { in: schools } }] } });
  await db.authToken.deleteMany({ where: { userId: { in: [...people, ...made] } } });
  await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
  // The schools' own rows go with them: places, class, year, cycle, applications and pupil records.
  await db.school.deleteMany({ where: { id: { in: schools } } });
  // The accounts the intake row and the admission made are removed by the ids read above, at the suite's own schools alone.
  await db.user.updateMany({ where: { id: { in: people } }, data: { mergedIntoUserId: null } });
  await db.user.deleteMany({ where: { id: { in: [...people, ...made] } } });
  await db.$disconnect();
});

describe("a look-up by PEN finds only an account that is open", () => {
  it("the office's look-up answers as for a number nobody holds where the account that holds it has been joined into another or is disabled, and finds an open account's pupil", async () => {
    expect([(await lookupPen(office(), PEN(61))).found, (await lookupPen(office(), PEN(62))).found, (await lookupPen(office(), PEN(63))).found, (await lookupPen(office(), PEN(64))).found]).toEqual(["NONE", "NONE", "NONE", "ELSEWHERE_LEFT"]);
  });

  it("the match by PEN and date of birth names an open account alone", async () => {
    expect([await matchPen(PEN(61), day(BORN)), await matchPen(PEN(62), day(BORN)), await matchPen(PEN(63), day(BORN)), await matchPen(PEN(64), day(BORN))]).toEqual([null, null, null, { userId: ids.Open }]);
  });

  it("an intake row that carries such a number admits the pupil on a new account without it: the number stays on the school's record, the row says so, and the account that holds it gains no place", async () => {
    const before = await placesOf(ids.JoinedRow!);
    const outcome = (await admitPupils(office(), [row("By Row", 61)])).outcomes[0]!;
    expect({ status: outcome.status, warnKey: outcome.warnKey, penNoteKey: outcome.penNoteKey }).toEqual({ status: "admitted", warnKey: "intake.penTakenAdmitted", penNoteKey: "intake.penTakenAdmitted" });
    const made = await placed(outcome.studentCode!);
    expect({ onAnotherAccount: made.userId !== ids.JoinedRow, onAccount: made.onAccount, onRecord: made.onRecord }).toEqual({ onAnotherAccount: true, onAccount: null, onRecord: PEN(61) });
    expect((await placesOf(ids.JoinedRow!)) - before, "places gained by the account that holds the number").toBe(0);
  });

  it("an admission that carries such a number makes a new account without it, the number staying on the school's record, for an account joined into another and for one disabled", async () => {
    const seen = [];
    for (const [tag, n, holder] of [["By Seat", 62, "JoinedSeat"], ["By Seat Two", 63, "Disabled"]] as const) {
      const before = await placesOf(ids[holder]!);
      const admitted = await admit(office(), await accepted(tag, n), { classId: ids.class! });
      const made = await placed(admitted.studentCode);
      seen.push({ onAnotherAccount: made.userId !== ids[holder], onAccount: made.onAccount, onRecord: made.onRecord === PEN(n), gained: (await placesOf(ids[holder]!)) - before });
    }
    expect(seen).toEqual([
      { onAnotherAccount: true, onAccount: null, onRecord: true, gained: 0 },
      { onAnotherAccount: true, onAccount: null, onRecord: true, gained: 0 },
    ]);
  });

  it("guard: an intake row that carries an open account's number and date of birth takes that pupil in, as before", async () => {
    const outcome = (await admitPupils(office(), [row("Open", 64)])).outcomes[0]!;
    expect(outcome.status).toBe("admitted");
    expect((await placed(outcome.studentCode!)).userId).toBe(ids.Open);
  });
});

/**
 * The school not checked: its office, a class, a year and an open cycle; two accounts joined into another and two
 * disabled, each holding a number of this run; and two open accounts holding a number, each with a place there that has
 * ended. Its rows go with the suite's afterAll (the school is pushed onto `schools`, the people onto `people`).
 */
describe("at a school the operator has not checked, a number that an account holds, open or not", () => {
  const at: Record<string, string> = {};
  const officeHere = (): ActiveContext =>
    ({
      sessionId: "test-session", membershipId: at.officeSeat!, schoolId: at.school!, role: "ADMIN",
      user: { id: ids.OfficeHere!, name: `${PREFIX} OfficeHere`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
        prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
    }) as ActiveContext;
  const rowHere = (tag: string, n: number, line = 2): IntakeRow => ({ ...row(tag, n), line, className: `${PREFIX} 8B` });
  const acceptedHere = async (tag: string, n: number) =>
    (await db.application.create({ data: { schoolId: at.school!, cycleId: at.cycle!, number: n, serial: `ZOH-${TAIL}-U${n}`, applicantUserId: null, applicantName: `${PREFIX} Family`, childName: `${PREFIX} ${tag}`, childBirthdate: day(BORN), gradeApplied: "8", penNumber: PEN(n), status: "ACCEPTED", relation: "PARENT" }, select: { id: true } })).id;
  /** What stands: the suite's accounts by name, and the places and the records of the school not checked. */
  const census = async () => [await db.user.count({ where: { name: { startsWith: `${PREFIX} ` } } }), await db.membership.count({ where: { schoolId: at.school! } }), await db.pupilRecord.count({ where: { schoolId: at.school! } })];
  const madeSince = async (before: number[]) => (await census()).map((n, k) => n - before[k]!).join(" ");
  /** A row's answer in a word: "refused" for the refusal that names no pupil the school may bring over. */
  const said = (o: { status: string; reasonKey?: string }) => (o.status === "skipped" && o.reasonKey === "intake.identityRefused" ? "refused" : o.status);
  /** An admission's answer in a word, the same way. */
  const admitted = (p: Promise<unknown>) => p.then(() => "admitted", (e: { key?: string }) => (e.key === "intake.identityRefused" ? "refused" : String(e.key ?? e)));
  /** Whether the place a code names at the school not checked is that account's. */
  const backOn = async (code: string | undefined, who: string) => (code && (await db.membership.findFirst({ where: { schoolId: at.school!, role: "STUDENT", studentCode: code }, select: { userId: true } }))?.userId === who ? "back" : "not back");

  beforeAll(async () => {
    at.school = (await db.school.create({ data: { isTestFixture: true, name: `${PREFIX} unchecked`, slug: `zz-open-holder-unchecked-${STAMP}`, code: `ZOH${TAIL.slice(-6)}u`, contactEmail: MAIL("school-unchecked"), timezone: TZ, verifiedAt: null }, select: { id: true } })).id;
    schools.push(at.school);
    await person("OfficeHere");
    at.officeSeat = (await db.membership.create({ data: { userId: ids.OfficeHere!, schoolId: at.school, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
    at.class = (await db.class.create({ data: { schoolId: at.school, name: `${PREFIX} 8B`, gradeLevel: "8", joinCode: `ZOU-${TAIL.slice(-6)}` }, select: { id: true } })).id;
    at.year = (await db.academicYear.create({ data: { schoolId: at.school, name: `${PREFIX} year here`, startDate: day(addDaysToKey(TODAY, -120)), endDate: day(addDaysToKey(TODAY, 210)), isCurrent: true }, select: { id: true } })).id;
    at.cycle = (await db.admissionCycle.create({ data: { schoolId: at.school, academicYearId: at.year, name: `${PREFIX} cycle here`, gradesJson: JSON.stringify([{ grade: "8", seats: 20 }]), testRequired: false, status: "OPEN" }, select: { id: true } })).id;
    await person("JoinedHere", { birthdate: day(BORN), penNumber: PEN(65), mergedIntoUserId: ids.Kept! });
    await person("DisabledHere", { birthdate: day(BORN), penNumber: PEN(66), disabledAt: new Date() });
    await person("JoinedHereSeat", { birthdate: day(BORN), penNumber: PEN(67), mergedIntoUserId: ids.Kept! });
    await person("DisabledHereSeat", { birthdate: day(BORN), penNumber: PEN(68), disabledAt: new Date() });
    for (const [tag, n] of [["Back", 69], ["BackSeat", 70]] as const) {
      await person(tag, { birthdate: day(BORN), penNumber: PEN(n) });
      await db.membership.create({ data: { userId: ids[tag]!, schoolId: at.school, role: "STUDENT", status: "ACTIVE", studentCode: `ZOU-${tag.toUpperCase()}-${TAIL}`, leftAt: day(addDaysToKey(TODAY, -40)) } });
    }
  });

  it("an intake row that carries a number an account joined into another holds, or one a disabled account holds, is refused, and nothing is written: no account, no place, no record", async () => {
    const before = await census();
    const outcomes = (await admitPupils(officeHere(), [rowHere("Row Joined", 65), rowHere("Row Disabled", 66, 3)])).outcomes;
    expect(outcomes.map(said).join(" "), "the rows").toBe("refused refused");
    expect(await madeSince(before), "made by the rows").toBe("0 0 0");
  });

  it("an admission that carries a number an account joined into another holds, or one a disabled account holds, is refused, and nothing is written: the application stays accepted, and there is no account, no place and no record", async () => {
    const before = await census();
    const applications = [await acceptedHere("Seat Joined", 67), await acceptedHere("Seat Disabled", 68)];
    const answers: string[] = [];
    for (const id of applications) answers.push(await admitted(admit(officeHere(), id, { classId: at.class! })));
    expect(answers.join(" "), "the admissions").toBe("refused refused");
    expect(await madeSince(before), "made by the admissions").toBe("0 0 0");
    expect((await db.application.findMany({ where: { id: { in: applications } }, select: { status: true } })).map((a) => a.status).join(" "), "the applications").toBe("ACCEPTED ACCEPTED");
  });

  it("guard: a pupil of the school's own who has left, named by the number their open account holds and their date of birth, is taken back, by a row and by an admission, as before", async () => {
    const byRow = (await admitPupils(officeHere(), [rowHere("Back", 69)])).outcomes[0]!;
    const bySeat = await admit(officeHere(), await acceptedHere("BackSeat", 70), { classId: at.class! }).then((a) => a.studentCode, (e: { key?: string }) => e.key ?? "thrown");
    expect(`${byRow.status} ${await backOn(byRow.studentCode, ids.Back!)} | ${await backOn(bySeat, ids.BackSeat!)}`, "taken back").toBe("admitted back | back");
  });
});
