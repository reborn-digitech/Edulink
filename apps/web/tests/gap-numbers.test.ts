/**
 * A COLLEGE STUDENT'S NATIONAL NUMBERS, THE UNIVERSITY'S REGISTRATION AND A SECOND PROGRAMME (RANK-07, ADMIT-15,
 * ADMIT-17; 24 December 2026): the numbers were asked at admission alone, so the credits of everybody who was here
 * before the platform failed; nothing followed the university's check of a student; and a second degree elsewhere had no
 * place. And a final-year result held back is said beside the figures that leave it out.
 *
 * ZZ colleges and one ZZ school of this suite's own, removed by id in afterAll. The day is fixed: 24 December 2026.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { FILING_TEXT, pupilRecordViewSchema, studentNumbersSaveSchema, universitySaveSchema, universityStepSchema, type CollegeNumbers } from "@edulink/contracts";
import { AccessError } from "@/lib/access-error";
import { ENDPOINTS } from "@/lib/api-catalog";
import { neverReadWhy } from "@/lib/assistant/doors";
import { translator } from "@/lib/i18n/dictionary";
import { personExport } from "@/lib/person-export";
import { pupilRecordFor } from "@/lib/pupil-records";
import { RuleRefusal } from "@/lib/rule-refusal";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { saveSeat } from "@/lib/academics";
import { lockNumbers, numbersList, pasteStudentNumbers, saveStudentNumbers } from "@/lib/student-numbers";
import { pasteUniversity, saveUniversity, stepUniversity, universityList } from "@/lib/university-registration";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { db, makeCollege, type College } from "./ta-college-exam-cell-fixture";

(globalThis as { React?: typeof React }).React = React;
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("@/lib/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/" }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/components/ui/toast")>()), useToast: () => ({ toast() {} }) }));
vi.mock("@/lib/i18n", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));

const t = translator("en");
const NOW = new Date("2026-12-24T06:00:00Z");
const TODAY = "2026-12-24";
const STAMP = Date.now();
/** Twelve digits of this run's own, the last three the caller's. */
const N = (n: number) => `9${String(STAMP).slice(-8)}${String(n).padStart(3, "0")}`;
const MAIL = (who: string) => `zz-gapnumbers-${who}-${STAMP}@test.invalid`;
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];
let division = "";
const roll: string[] = [];

type Page = (p: { searchParams: Promise<Record<string, string>>; params: Promise<Record<string, string>> }) => Promise<React.ReactElement>;
async function drawn(path: string, searchParams: Record<string, string> = {}, params: Record<string, string> = {}): Promise<string> {
  const page = (await import(/* @vite-ignore */ path)) as { default: Page };
  const { prelude } = await prerenderToNodeStream(await page.default({ searchParams: Promise.resolve(searchParams), params: Promise.resolve(params) }));
  const parts: Buffer[] = [];
  for await (const part of prelude) parts.push(Buffer.from(part));
  return Buffer.concat(parts).toString("utf8").replaceAll("&#x27;", "'").replaceAll("<!-- -->", "");
}
async function as(who: string, at: string, role: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[at]!, role: role as "ADMIN" });
  return (await getSession()) as ActiveContext;
}
const office = () => as("office", "college", "ADMIN");
const head = () => as("head", "college", "PRINCIPAL");
async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "went through";
  } catch (e) {
    return e instanceof AccessError || e instanceof RuleRefusal ? e.key : String(e);
  }
}
const recordOf = (studentMembershipId: string) => db.pupilRecord.findUnique({ where: { studentMembershipId }, select: { prn: true, apaarId: true, abcId: true, otherProgrammeJson: true } });
const seatPrn = async (studentMembershipId: string) => (await db.studentProgramme.findUnique({ where: { studentMembershipId }, select: { prn: true } }))?.prn ?? null;
const code = (n: number) => `ZZGN${n}X${STAMP}`;
const person = async (who: string, name: string, minor = false) => {
  ids[who] = (await db.user.create({ data: { name: `ZZ ${name}`, email: MAIL(who), prefs: "{}", isMinor: minor, birthdate: new Date(minor ? "2010-01-01T00:00:00Z" : "2005-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(ids[who]!);
};
const push = (studentMembershipId: string, termId: string, data: Record<string, unknown>) => db.creditPush.create({ data: { schoolId: ids.college!, studentMembershipId, termId, runId: "zz-run", creditsTenths: 200, ...data } });
const pushes = (studentMembershipId: string) => db.creditPush.findMany({ where: { studentMembershipId }, orderBy: { termId: "asc" }, select: { termId: true, status: true, apaarId: true, error: true } });
const step = (body: Record<string, unknown>) => async () => stepUniversity(await office(), universityStepSchema.parse(body));
const numbersOf = async (id: string): Promise<CollegeNumbers> => (await pupilRecordFor(await office(), id)).collegeNumbers!;

beforeAll(async () => {
  for (const [tag, kind] of [["college", "COLLEGE"], ["elsewhere", "COLLEGE"], ["school", "SCHOOL"]] as const) {
    ids[tag] = (await db.school.create({ data: { name: `ZZ Gap numbers ${tag} ${STAMP}`, slug: `zz-gap-numbers-${tag}-${STAMP}`, code: `ZZGN${tag[0]!.toUpperCase()}${STAMP}`, contactEmail: MAIL(tag), timezone: "Asia/Kolkata", isTestFixture: true, kind, region: "Maharashtra" }, select: { id: true } })).id;
    schools.push(ids[tag]!);
  }
  await db.schoolModule.createMany({ data: ["college", "elsewhere"].map((at) => ({ schoolId: ids[at]!, module: "ACADEMICS" })) });
  await person("office", "Gap numbers office");
  await person("head", "Gap numbers head");
  await person("parent", "Gap numbers guardian");
  for (const at of ["college", "elsewhere", "school"]) await db.membership.create({ data: { userId: ids.office!, schoolId: ids[at]!, role: "ADMIN", status: "ACTIVE" } });
  await db.membership.create({ data: { userId: ids.head!, schoolId: ids.college!, role: "PRINCIPAL", status: "ACTIVE" } });
  const dept = await db.department.create({ data: { schoolId: ids.college!, code: "ZZ", name: "ZZ Gap numbers department" }, select: { id: true } });
  const programme = await db.programme.create({ data: { schoolId: ids.college!, departmentId: dept.id, code: "ZZBSC", name: "ZZ BSc", level: "UG", durationYears: 3, regulator: "UGC" }, select: { id: true } });
  const scheme = await db.scheme.create({ data: { schoolId: ids.college!, programmeId: programme.id, name: "ZZ scheme", effectiveYear: 2025 }, select: { id: true } });
  const klass = await db.class.create({ data: { schoolId: ids.college!, name: "ZZ BSc FY A", joinCode: `ZGN${String(STAMP).slice(-8)}` }, select: { id: true } });
  division = (await db.division.create({ data: { schoolId: ids.college!, classId: klass.id, programmeId: programme.id, yearOfStudy: 1, academicYear: "2026–27" }, select: { id: true } })).id;
  // Seven of a class by roll number; the seventh is under eighteen.
  for (const [i, name] of ["Asha", "Bala", "Chitra", "Dev", "Esha", "Farid", "Gauri"].entries()) {
    await person(name, name, name === "Gauri");
    const m = await db.membership.create({ data: { userId: ids[name]!, schoolId: ids.college!, role: "STUDENT", status: "ACTIVE", studentCode: code(i + 1) }, select: { id: true } });
    roll.push(m.id);
    await db.enrollment.create({ data: { schoolId: ids.college!, classId: klass.id, studentMembershipId: m.id, rollNumber: i + 1 } });
    await db.studentProgramme.create({ data: { schoolId: ids.college!, studentMembershipId: m.id, programmeId: programme.id, schemeId: scheme.id, entryYear: 2026, divisionId: division } });
  }
  // One who has left with a term's credits unsent, one of another college and a school's pupil.
  await person("Left", "Hari");
  ids.left = (await db.membership.create({ data: { userId: ids.Left!, schoolId: ids.college!, role: "STUDENT", status: "ACTIVE", leftAt: new Date("2026-06-30T00:00:00Z"), studentCode: code(8) }, select: { id: true } })).id;
  await push(ids.left, "zz-t1", { status: "FAILED", error: "NO_APAAR" });
  for (const [tag, at] of [["Other", "elsewhere"], ["Pupil", "school"]] as const) {
    await person(tag, tag);
    ids[`${tag}Member`] = (await db.membership.create({ data: { userId: ids[tag]!, schoolId: ids[at]!, role: "STUDENT", status: "ACTIVE", studentCode: `${code(9)}${tag}` }, select: { id: true } })).id;
  }
  for (const child of [roll[0]!, roll[6]!]) await db.guardianship.create({ data: { parentUserId: ids.parent!, studentMembershipId: child, studentSchoolId: ids.college!, relation: "PARENT", status: "ACTIVE" } });
}, 120_000);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
}, 120_000);

describe("RANK-07: the APAAR and credit bank numbers of students who are already here", () => {
  it("lists who has none, and whose credits failed, one who has left among them", async () => {
    const all = await numbersList(await head(), {});
    expect(all).toMatchObject({ counts: { students: 7, noApaar: 7, noAbc: 7, creditsFailed: 1 }, total: 7, canEdit: false });
    expect((await numbersList(await head(), { divisionId: division })).rows.map((r) => r.rollNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect((await numbersList(await head(), { show: "FAILED" })).rows).toMatchObject([{ studentMembershipId: ids.left, left: true, creditsFailed: 1 }]);
  });

  it("a number added sends the failed credits back to wait under it; sent ones stay as they went", async () => {
    await push(roll[0]!, "zz-t1", { status: "FAILED", error: "NO_APAAR" });
    await push(roll[0]!, "zz-t2", { status: "SENT", apaarId: "old", abcRef: "zz" });
    const after = await saveStudentNumbers(await office(), roll[0]!, studentNumbersSaveSchema.parse({ apaarId: `${N(1).slice(0, 4)} ${N(1).slice(4, 8)}-${N(1).slice(8)}` }));
    expect(after).toMatchObject({ apaarId: N(1), abcId: null, canEdit: true });
    expect(await pushes(roll[0]!)).toEqual([{ termId: "zz-t1", status: "PENDING", apaarId: N(1), error: null }, { termId: "zz-t2", status: "SENT", apaarId: "old", error: null }]);
    // Corrected before it is sent: it goes under the number as it now stands.
    await saveStudentNumbers(await office(), roll[0]!, { apaarId: N(11), abcId: N(2) });
    expect((await pushes(roll[0]!))[0]).toMatchObject({ status: "PENDING", apaarId: N(11) });
    await saveStudentNumbers(await office(), ids.left!, { apaarId: N(8) });
    expect(await pushes(ids.left!)).toMatchObject([{ status: "PENDING", apaarId: N(8) }]);
  });

  it("refuses another student's number by that student's name, and what has not twelve digits; the log holds no number", async () => {
    const e = await saveStudentNumbers(await office(), roll[1]!, { apaarId: N(11) }).catch((x: RuleRefusal) => x);
    expect(e).toMatchObject({ key: "collegeOffice.numbersApaarTaken", status: 409, vars: { name: "ZZ Asha" }, field: "apaarId" });
    expect(await refusal(saveStudentNumbers(await office(), roll[1]!, { abcId: N(2) }))).toBe("collegeOffice.numbersAbcTaken");
    for (const bad of ["12345", `${N(3)}4`, "12345678901a"]) expect(await refusal(saveStudentNumbers(await office(), roll[1]!, { apaarId: bad }))).toBe("collegeOffice.numbersApaarShape");
    expect(await recordOf(roll[1]!)).toBeNull();
    const log = await db.auditLog.findMany({ where: { schoolId: ids.college!, action: "pupilRecord.numbers" }, select: { meta: true } });
    expect(log).toHaveLength(3);
    expect(JSON.stringify(log)).not.toMatch(/\d{12}/);
  });

  it("two of the office give one number to two students at once: one of them is refused", async () => {
    const ctx = await office();
    const got = await Promise.all([roll[4]!, roll[5]!].map((id) => refusal(saveStudentNumbers(ctx, id, { apaarId: N(50) }))));
    expect(got.sort()).toEqual(["collegeOffice.numbersApaarTaken", "went through"]);
    for (const id of [roll[4]!, roll[5]!]) await saveStudentNumbers(ctx, id, { apaarId: "" });
    expect((await recordOf(roll[4]!))?.apaarId ?? null).toBeNull();
  });

  it("a PRN given on the seat's own form waits for a number being written, and is refused where another student has just got it", async () => {
    const ctx = await office();
    const seat = await db.studentProgramme.findUniqueOrThrow({ where: { studentMembershipId: roll[5]! }, select: { studentMembershipId: true, programmeId: true, schemeId: true, entryYear: true, yearOfStudy: true, semester: true, divisionId: true } });
    const prn = `ZZGNP${STAMP}`;
    let asked: Promise<string> = Promise.resolve("");
    await db.$transaction(async (tx) => {
      await lockNumbers(tx as never, ids.college!);
      asked = refusal(saveSeat(ctx, { ...seat, rollNumber: null, prn: prn.toLowerCase() } as never));
      // Long enough for a check made before the lock, which would find nobody with it yet.
      await new Promise((r) => setTimeout(r, 1500));
      await tx.studentProgramme.update({ where: { studentMembershipId: roll[4]! }, data: { prn } });
    }, { timeout: 20_000 });
    expect(await asked).toBe("academics.refusePrnTaken");
    expect([await seatPrn(roll[4]!), await seatPrn(roll[5]!)]).toEqual([prn, null]);
    await db.studentProgramme.update({ where: { studentMembershipId: roll[4]! }, data: { prn: null } });
  }, 30_000);

  it("a class is pasted by roll number, PRN or code: every clash is shown before anything is saved, and the rest is saved", async () => {
    await db.pupilRecord.create({ data: { schoolId: ids.college!, studentMembershipId: roll[2]!, prn: "ZZPRN-003" } });
    await push(roll[1]!, "zz-t1", { status: "FAILED", error: "NO_APAAR" });
    const text = ["Roll\tAPAAR\tABC", `1\t${N(99)}`, `02\t'${N(20)}\t${N(21)}`, `zzprn-003\t${N(30)}`, `${code(4)}\t${N(11)}`, `5\t${N(55)}`, `6\t${N(55)}`, `7\t123`, "41\t1", `7\t${N(70)}`].join("\n");
    const ctx = await office();
    const shown = await pasteStudentNumbers(ctx, { text, divisionId: division, preview: true });
    expect(shown.lines).toEqual([
      { line: 3, studentMembershipId: roll[1], name: "ZZ Bala", studentCode: code(2), apaarId: N(20), abcId: N(21), creditsBack: 1 },
      { line: 4, studentMembershipId: roll[2], name: "ZZ Chitra", studentCode: code(3), apaarId: N(30), abcId: null, creditsBack: 0 },
    ]);
    const why = (line: number) => shown.refused.find((r) => r.line === line)?.reason;
    expect(shown.refused.map((r) => r.line)).toEqual([2, 5, 6, 7, 8, 9, 10]);
    expect(why(2)).toBe(t("collegeOffice.numbersOtherOnRecord"));
    expect(why(5)).toBe(t("collegeOffice.numbersApaarTaken", { name: "ZZ Asha" }));
    expect([why(6), why(7)]).toEqual([t("collegeOffice.numbersShared", { lines: "6, 7" }), t("collegeOffice.numbersShared", { lines: "6, 7" })]);
    expect([why(8), why(10)]).toEqual([t("collegeOffice.numbersTwice", { lines: "8, 10" }), t("collegeOffice.numbersTwice", { lines: "8, 10" })]);
    expect(why(9)).toBe(t("collegeOffice.numbersNobody", { key: "41" }));
    expect(await recordOf(roll[1]!)).toBeNull();
    const saved = await pasteStudentNumbers(ctx, { text, divisionId: division });
    expect([saved.changed, saved.refused.length]).toEqual([2, 7]);
    expect(await recordOf(roll[1]!)).toMatchObject({ apaarId: N(20), abcId: N(21) });
    expect(await pushes(roll[1]!)).toMatchObject([{ status: "PENDING", apaarId: N(20) }]);
    // The same sheet again changes nothing; a roll number needs its division.
    expect(await pasteStudentNumbers(ctx, { text, divisionId: division })).toMatchObject({ changed: 0, unchanged: 2 });
    expect((await pasteStudentNumbers(ctx, { text: `2,${N(20)}`, preview: true })).refused[0]!.reason).toBe(t("collegeOffice.numbersPickDivision", { key: "2" }));
    // Typed with spaces, a line is one part and names nobody: it says what is missing, not that nobody has the number.
    expect((await pasteStudentNumbers(ctx, { text: `2 ${N(20)}`, divisionId: division, preview: true })).refused[0]!.reason).toBe(t("collegeOffice.numbersNotParted", { key: `2 ${N(20)}` }));
    expect(await refusal(pasteStudentNumbers(ctx, { text: " \n" }))).toBe("collegeOffice.sheetEmpty");
  });
});

describe("ADMIT-15: a student's registration with the university", () => {
  it("one step for a class: sent, one objection, its reply, the decision and the numbers", async () => {
    expect((await universityList(await office(), {})).counts).toMatchObject({ students: 7, notSent: 6, waiting: 0 });
    const four = roll.slice(3);
    expect(await step({ step: "SENT", studentMembershipIds: four, on: "2026-08-10", reference: "ZZ/12" })()).toMatchObject({ changed: 4, refused: [] });
    expect(await step({ step: "SENT", studentMembershipIds: four, on: "2026-08-10", reference: "ZZ/12" })()).toMatchObject({ changed: 0, unchanged: 4 });
    // Another day is a correction, and is made on the student's own record.
    expect((await step({ step: "SENT", studentMembershipIds: [four[0], roll[1]], on: "2026-08-11" })()).refused).toMatchObject([{ name: "ZZ Dev", reason: t("collegeOffice.uniSentAlready") }]);
    const words = "The marksheet of class 12 is not certified";
    expect(await step({ step: "OBJECTION", studentMembershipIds: [four[0], roll[2]], on: "2026-09-01", text: words })()).toMatchObject({ changed: 1, refused: [{ name: "ZZ Chitra", reason: t("collegeOffice.uniSentFirst") }] });
    expect((await universityList(await head(), { show: "OBJECTION" })).rows).toMatchObject([{ name: "ZZ Dev", state: "OBJECTION", objection: { on: "2026-09-01", text: words, repliedOn: null } }]);
    expect((await step({ step: "OBJECTION", studentMembershipIds: [four[0]], on: "2026-09-02", text: "Another one" })()).refused[0]!.reason).toBe(t("collegeOffice.uniReplyFirst"));
    expect((await step({ step: "REPLY", studentMembershipIds: [four[0]], on: "2026-08-20", text: "Sent again" })()).refused[0]!.reason).toBe(t("collegeOffice.uniDayOrder"));
    await step({ step: "REPLY", studentMembershipIds: [four[0]], on: "2026-09-05", text: "A certified copy was sent" })();
    expect((await numbersOf(four[0]!)).university).toMatchObject({ state: "WAITING", objections: [{ repliedOn: "2026-09-05", reply: "A certified copy was sent" }] });
    expect(await step({ step: "RESULT", studentMembershipIds: four.slice(0, 2), on: "2026-10-01", result: "ELIGIBLE" })()).toMatchObject({ changed: 2 });
    expect((await step({ step: "RESULT", studentMembershipIds: [four[0]], on: "2026-10-02", result: "NOT_ELIGIBLE" })()).refused[0]!.reason).toBe(t("collegeOffice.uniAnsweredAlready"));
    expect((await universityList(await office(), { show: "NO_NUMBER" })).rows.map((r) => [r.name, r.result, r.resultOn])).toEqual([["ZZ Dev", "ELIGIBLE", "2026-10-01"], ["ZZ Esha", "ELIGIBLE", "2026-10-01"]]);
  });

  it("the student is told once of an objection and once of the decision, with neither in the notice", async () => {
    const told = await db.notification.findMany({ where: { userId: ids.Dev! }, select: { titleKey: true, bodyKey: true, title: true, body: true, url: true } });
    expect(told).toHaveLength(2);
    for (const n of told) expect(n).toMatchObject({ url: "/student/record" });
    expect(JSON.stringify(told)).not.toMatch(/marksheet|ligible/);
    expect(await db.notification.count({ where: { userId: ids.Farid! } })).toBe(0);
  });

  it("the university's numbers are pasted with its decision in the office's language, onto the record and the seat together", async () => {
    const ctx = await office();
    const text = `4,ZZU-4\n5,zzprn-003\n6,ZZU-6,${translator("mr", "COLLEGE")("collegeOffice.uniStatePROVISIONAL")}\n7,ZZU-7,perhaps`;
    expect(await refusal(pasteUniversity(ctx, { text, divisionId: division, preview: true }))).toBe("collegeOffice.uniSheetDay");
    const shown = await pasteUniversity(ctx, { text, divisionId: division, on: "2026-10-03", preview: true });
    expect(shown.lines).toMatchObject([{ line: 1, prn: "ZZU-4", result: "ELIGIBLE" }, { line: 3, prn: "ZZU-6", result: "PROVISIONAL" }]);
    expect(shown.refused.map((r) => r.reason)).toEqual([t("collegeOffice.uniNumberTaken", { name: "ZZ Chitra" }), t("collegeOffice.uniAnswerWord", { word: "perhaps" })]);
    expect(await seatPrn(roll[3]!)).toBeNull();
    await pasteUniversity(ctx, { text, divisionId: division, on: "2026-10-03" });
    for (const [n, prn] of [[3, "ZZU-4"], [5, "ZZU-6"]] as const) expect([(await recordOf(roll[n]!))?.prn, await seatPrn(roll[n]!)]).toEqual([prn, prn]);
    expect((await pasteUniversity(ctx, { text: "4,2.02602E+15", divisionId: division, preview: true })).refused[0]!.reason).toBe(t("collegeOffice.uniNumberShape"));
  });

  it("one student's registration is corrected or taken back, never over a change nobody has seen", async () => {
    const id = roll[3]!;
    const was = (await numbersOf(id)).university;
    const body = (over: Record<string, unknown>) => universitySaveSchema.parse({ sentOn: was.sentOn, reference: was.reference, objections: was.objections, result: was.result, resultOn: was.resultOn, updatedAt: was.updatedAt, ...over });
    for (const [over, key] of [
      [{ sentOn: "2027-01-01" }, "uniFuture"],
      [{ sentOn: null }, "uniSentFirst"],
      [{ resultOn: null }, "uniResultDay"],
      [{ objections: [{ on: "2026-09-01", text: "ZZ 2345 6789 0123", repliedOn: null, reply: "" }] }, "uniNoIdentity"],
      [{ prn: "zzprn-003" }, "uniNumberTaken"],
    ] as const) expect(await refusal(saveUniversity(await office(), id, body(over)))).toBe(`collegeOffice.${key}`);
    const back = await saveUniversity(await office(), id, body({ result: null, resultOn: null, prn: "ZZU-44" }));
    expect(back).toMatchObject({ prn: "ZZU-44", university: { state: "WAITING", result: null } });
    expect([(await recordOf(id))?.prn, await seatPrn(id)]).toEqual(["ZZU-44", "ZZU-44"]);
    expect(await refusal(saveUniversity(await office(), id, body({ sentOn: "2026-08-01" })))).toBe("collegeOffice.uniChangedSince");
    // A correction is no news: still the two notices.
    expect(await db.notification.count({ where: { userId: ids.Dev! } })).toBe(2);
    const log = await db.auditLog.findMany({ where: { schoolId: ids.college!, action: "university.registration" }, select: { meta: true } });
    expect(JSON.stringify(log)).not.toMatch(/marksheet|ZZU|ELIGIBLE/);
  });
});

describe("ADMIT-15: a student who goes into another programme", () => {
  it("is not sent there: what the university said for the old one stays readable under its name, and stands again on the way back", async () => {
    const id = roll[5]!;
    const seat = await db.studentProgramme.findUniqueOrThrow({ where: { studentMembershipId: id }, select: { programmeId: true, schemeId: true, programme: { select: { departmentId: true } } } });
    const next = await db.programme.create({ data: { schoolId: ids.college!, departmentId: seat.programme.departmentId, code: "ZZBCA", name: "ZZ BCA", level: "UG", durationYears: 3, regulator: "UGC", schemes: { create: { schoolId: ids.college!, name: "ZZ BCA scheme", effectiveYear: 2025 } } }, select: { id: true, schemes: { select: { id: true } } } });
    const move = async (programmeId: string, schemeId: string, divisionId: string | null = null) => saveSeat(await office(), { studentMembershipId: id, programmeId, schemeId, entryYear: 2026, yearOfStudy: 1, semester: 1, divisionId, rollNumber: null, prn: "" } as never);
    const listed = async () => (await universityList(await office(), { show: "NOT_SENT" })).rows.some((r) => r.studentMembershipId === id);
    const prn = (await numbersOf(id)).prn;
    const was = (await numbersOf(id)).university;
    await saveUniversity(await office(), id, universitySaveSchema.parse({ sentOn: "2026-08-01", reference: "ZZ1", objections: [{ on: "2026-08-10", text: "ZZ no certificate", repliedOn: "2026-08-12", reply: "ZZ sent" }], result: "NOT_ELIGIBLE", resultOn: "2026-09-01", updatedAt: was.updatedAt }));
    const old = { programmeCode: "ZZBSC", sentOn: "2026-08-01", reference: "ZZ1", objections: [{ on: "2026-08-10", text: "ZZ no certificate", repliedOn: "2026-08-12", reply: "ZZ sent" }], result: "NOT_ELIGIBLE", resultOn: "2026-09-01" };
    // Another division of the same programme changes nothing.
    await move(seat.programmeId, seat.schemeId);
    expect((await numbersOf(id)).university).toMatchObject({ state: "NOT_ELIGIBLE", sentOn: "2026-08-01" });
    expect(await listed()).toBe(false);

    await move(next.id, next.schemes[0]!.id);
    const now = await numbersOf(id);
    expect(now.university).toMatchObject({ state: "NOT_SENT", sentOn: null, reference: null, objections: [], result: null, resultOn: null, earlier: [old] });
    expect(now.prn).toBe(prn);
    expect(await listed()).toBe(true);
    // A page of before the change does not write the old answer onto the new programme.
    expect(await refusal(saveUniversity(await office(), id, universitySaveSchema.parse({ ...old, programmeCode: undefined, resultOn: "2026-09-02", updatedAt: was.updatedAt })))).toBe("collegeOffice.uniChangedSince");
    expect(await (await step({ step: "SENT", studentMembershipIds: [id], on: "2026-12-01", reference: "ZZ2" }))()).toMatchObject({ changed: 1, refused: [] });
    expect((await numbersOf(id)).university).toMatchObject({ state: "WAITING", sentOn: "2026-12-01", reference: "ZZ2", earlier: [old] });
    // The office and the student read it on the record; the number stays.
    vi.useRealTimers();
    for (const html of [await drawn("@/app/(app)/admin/records/[membershipId]/page", {}, { membershipId: id }), (await as("Farid", "college", "STUDENT"), await drawn("@/app/(app)/student/record/page"))]) {
      expect(html).toContain("What the university said for ZZBSC, the programme before");
      expect(html).toContain("ZZ no certificate");
    }

    // Moved by mistake: back in the first programme its answer stands, and the other's is kept.
    await move(seat.programmeId, seat.schemeId, division);
    expect((await numbersOf(id)).university).toMatchObject({ state: "NOT_ELIGIBLE", sentOn: "2026-08-01", reference: "ZZ1", earlier: [{ programmeCode: "ZZBCA", sentOn: "2026-12-01", result: null }] });
  });
});

describe("ADMIT-17: a second programme at another institution", () => {
  it("is kept with the day its hours were seen, asked again when the programme changes, and taken back", async () => {
    const other = { name: "BA by distance", institution: "ZZ Open University", mode: "DISTANCE" as const };
    const save = async (o: Record<string, unknown> | null) => (await saveStudentNumbers(await office(), roll[0]!, studentNumbersSaveSchema.parse({ otherProgramme: o }))).otherProgramme;
    expect(await save({ ...other, hoursClear: false })).toEqual({ ...other, hoursClearOn: null });
    expect(await save({ ...other, hoursClear: true })).toEqual({ ...other, hoursClearOn: TODAY });
    vi.setSystemTime(new Date("2027-01-10T06:00:00Z"));
    expect(await save({ ...other, hoursClear: true })).toEqual({ ...other, hoursClearOn: TODAY });
    expect(await save({ ...other, name: "MA", hoursClear: true })).toMatchObject({ name: "MA", hoursClearOn: "2027-01-10" });
    // The numbers beside it are as they were.
    expect(await recordOf(roll[0]!)).toMatchObject({ apaarId: N(11), abcId: N(2) });
    expect(await save(null)).toBeNull();
    await save({ ...other, hoursClear: true });
  });
});

describe("who reads and who writes", () => {
  it("the student reads all of it on the page and in the export; a minor's guardian through the record; an adult's guardian not", async () => {
    const mine = pupilRecordViewSchema.parse(await pupilRecordFor(await as("Dev", "college", "STUDENT"), roll[3]!));
    expect(mine.collegeNumbers).toMatchObject({ prn: "ZZU-44", canEdit: false, university: { sentOn: "2026-08-10", reference: "ZZ/12" } });
    const page = await drawn("@/app/(app)/student/record/page");
    for (const said of ["ZZU-44", "The marksheet of class 12 is not certified", "A certified copy was sent", "10/08/2026"]) expect(page).toContain(said);
    expect(JSON.stringify((await personExport(await as("Dev", "college", "STUDENT") as Parameters<typeof personExport>[0])).document)).toContain("The marksheet of class 12 is not certified");
    const parent = await as("parent", "college", "PARENT");
    expect((await pupilRecordFor(parent, roll[6]!)).collegeNumbers).toMatchObject({ canEdit: false, university: { state: "WAITING" } });
    expect(await refusal(pupilRecordFor(parent, roll[0]!))).toBe("consent.refuseNotGranted");
  });

  it("the head reads and does not write; another college reaches nobody; a school has none of it", async () => {
    const h = await head();
    expect((await pupilRecordFor(h, roll[3]!)).collegeNumbers).toMatchObject({ prn: "ZZU-44", canEdit: false });
    const save = universitySaveSchema.parse({ sentOn: null, reference: null, objections: [], result: null, resultOn: null, updatedAt: null });
    const writes = (c: ActiveContext, id: string) => [() => saveStudentNumbers(c, id, { apaarId: "" }), () => saveUniversity(c, id, save), () => stepUniversity(c, { step: "SENT", studentMembershipIds: [id], on: "2026-08-10" })];
    for (const w of writes(h, roll[3]!)) expect(await refusal(w())).toMatch(/^access\.|^academics\./);
    const them = await as("office", "elsewhere", "ADMIN");
    for (const w of writes(them, roll[3]!)) expect(await refusal(w())).toBe("collegeOffice.notFound");
    expect((await universityList(them, {})).rows.map((r) => r.name)).toEqual(["ZZ Other"]);
    const school = await as("office", "school", "ADMIN");
    expect((await pupilRecordFor(school, ids.PupilMember!)).collegeNumbers).toBeUndefined();
    expect(await refusal(numbersList(school, {}))).toMatch(/odule/);
    expect(await drawn("@/app/(app)/admin/records/page")).not.toContain("/admin/records/university");
  });

  it("the assistant reads none of its doors", () => {
    const doors = ENDPOINTS.filter((e) => e.path.startsWith("/api/v1/admin/records/"));
    expect(doors).toHaveLength(7);
    const reads = doors.filter((e) => e.method === "GET");
    expect(reads).toHaveLength(2);
    for (const e of reads) expect(neverReadWhy(e), e.path).toMatch(/national numbers/);
  });
});

describe("a page left open, and the doors", () => {
  it("what an old page did not touch stays as it stands now, and what somebody changed since is not written over", async () => {
    const blank = { apaarId: null, abcId: null };
    // Chitra's APAAR number came by the sheet after this page was opened with both boxes empty.
    expect(await saveStudentNumbers(await office(), roll[2]!, studentNumbersSaveSchema.parse({ apaarId: "", abcId: N(31), was: blank }))).toMatchObject({ apaarId: N(30), abcId: N(31) });
    const e = await saveStudentNumbers(await office(), roll[2]!, { apaarId: "", abcId: N(32), was: blank }).catch((x: RuleRefusal) => x);
    expect(e).toMatchObject({ key: "collegeOffice.uniChangedSince", status: 409, field: "abcId" });
    const old = { ...(await numbersOf(roll[1]!)).university, prnWas: null };
    await pasteUniversity(await office(), { text: "2,ZZU-2", divisionId: division });
    expect(await saveUniversity(await office(), roll[1]!, universitySaveSchema.parse({ ...old, reference: "ZZ/13", prn: "" }))).toMatchObject({ prn: "ZZU-2", university: { state: "WAITING", reference: "ZZ/13" } });
    expect(await seatPrn(roll[1]!)).toBe("ZZU-2");
    const now = (await numbersOf(roll[1]!)).university;
    expect(await refusal(saveUniversity(await office(), roll[1]!, universitySaveSchema.parse({ ...now, prnWas: null, prn: "ZZU-9" })))).toBe("collegeOffice.uniChangedSince");
  });

  it("a student whose access is paused has not left", async () => {
    await push(roll[5]!, "zz-t9", { status: "FAILED", error: "NO_APAAR" });
    await db.membership.update({ where: { id: roll[5]! }, data: { status: "SUSPENDED" } });
    const list = await numbersList(await head(), { show: "FAILED" });
    await db.membership.update({ where: { id: roll[5]! }, data: { status: "ACTIVE" } });
    expect(list.counts.students).toBe(6);
    expect(list.rows).toMatchObject([{ studentMembershipId: roll[5], left: false, creditsFailed: 1 }]);
  });

  it("the class's own teacher opens the record and is not sent the numbers", async () => {
    await person("teacher", "Gap numbers teacher");
    const m = await db.membership.create({ data: { userId: ids.teacher!, schoolId: ids.college!, role: "TEACHER", status: "ACTIVE" }, select: { id: true } });
    const { classId } = await db.division.findUniqueOrThrow({ where: { id: division }, select: { classId: true } });
    await db.classTeacher.create({ data: { schoolId: ids.college!, classId, teacherMembershipId: m.id, role: "LEAD" } });
    const view = await pupilRecordFor(await as("teacher", "college", "TEACHER"), roll[3]!);
    expect(view.studentName).toBe("ZZ Dev");
    expect(view.collegeNumbers).toBeUndefined();
    expect(JSON.stringify(view)).not.toMatch(/ZZU-44|marksheet/);
  });

  it("each door answers the office and refuses everybody else", async () => {
    const [list, one, uni, sheet, uniOne] = await Promise.all([import("@/app/api/v1/admin/records/numbers/route"), import("@/app/api/v1/admin/records/numbers/[membershipId]/route"), import("@/app/api/v1/admin/records/university/route"), import("@/app/api/v1/admin/records/university/sheet/route"), import("@/app/api/v1/admin/records/university/[membershipId]/route")]);
    const get = () => new Request("http://localhost/x?show=ALL");
    const post = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const at = { params: Promise.resolve({ membershipId: roll[3]! }) };
    const whole = { sentOn: null, reference: null, objections: [], result: null, resultOn: null, updatedAt: null };
    const reads = [() => list.GET(get()), () => uni.GET(get())];
    const writes = [() => list.POST(post({ text: `1,${N(77)}` })), () => one.POST(post({ apaarId: "" }), at), () => uni.POST(post({ step: "SENT", studentMembershipIds: [roll[0]], on: "2026-08-10" })), () => sheet.POST(post({ text: "1,ZZ" })), () => uniOne.POST(post(whole), at)];
    const codes = async (calls: (() => Promise<Response>)[]) => {
      const got: number[] = [];
      for (const call of calls) got.push((await call()).status);
      return got;
    };
    for (const [who, role] of [["Dev", "STUDENT"], ["teacher", "TEACHER"], ["parent", "PARENT"]] as const) {
      if (role !== "PARENT") await as(who, "college", role);
      else await as(who, "college", role).catch(() => null);
      expect(await codes([...reads, ...writes]), role).toEqual(Array(7).fill(403));
    }
    await head();
    expect(await codes([...reads, ...writes])).toEqual([200, 200, 403, 403, 403, 403, 403]);
    await as("office", "elsewhere", "ADMIN");
    expect(await codes([writes[1]!, writes[2]!, writes[4]!])).toEqual([404, 404, 404]);
    await office();
    expect(await codes([() => list.POST(post({})), () => uni.POST(post({})), () => sheet.POST(post({})), () => uniOne.POST(post({}), at)])).toEqual([422, 422, 422, 422]);
    const taken = await one.POST(post({ apaarId: N(20) }), at);
    expect([taken.status, ((await taken.json()) as { error: string }).error]).toEqual([409, t("collegeOffice.numbersApaarTaken", { name: "ZZ Bala" })]);
    expect((await one.POST(post({ apaarId: N(78) }), at)).status).toBe(200);
  });
});

describe("the pages", () => {
  it("the office finds both lists from the records, ticks, writes and pastes; the head sees the list alone", async () => {
    await office();
    const records = await drawn("@/app/(app)/admin/records/page");
    expect(records).toContain('href="/admin/records/numbers"');
    expect(records).toContain('href="/admin/records/university"');
    const numbers = await drawn("@/app/(app)/admin/records/numbers/page", { divisionId: division, show: "ALL" });
    expect(numbers).toContain(N(20));
    expect(numbers).toContain(t("collegeOffice.numbersRollsOf", { name: "ZZ BSc FY A" }));
    const uni = await drawn("@/app/(app)/admin/records/university/page", { show: "ALL" });
    expect(uni).toContain('data-testid="university-step"');
    expect(uni).toContain('data-testid="university-sheet"');
    const one = await drawn("@/app/(app)/admin/records/[membershipId]/page", {}, { membershipId: roll[3]! });
    for (const said of ["ZZU-44", "The marksheet of class 12 is not certified", t("collegeOffice.otherSave"), t("collegeOffice.numbersNotAadhaar")]) expect(one).toContain(said);
    await head();
    const read = await drawn("@/app/(app)/admin/records/university/page", { show: "ALL" });
    expect(read).toContain("ZZU-44");
    expect(read).not.toContain('type="checkbox"');
    expect(read).not.toContain('data-testid="university-sheet"');
  });
});

describe("a final-year result held back is said beside the figures that leave it out", () => {
  let c: College;
  const papers: { sessionId: string; last: string }[] = [];
  beforeAll(async () => {
    vi.useRealTimers();
    c = await makeCollege("GapNumbersHeld", { students: 0 });
    const last = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ZF6${c.suffix}`, name: "ZZ paper of semester 6", semester: 6, creditsL: 4 }, select: { id: true } })).id;
    const termId = (await db.academicTerm.create({ data: { schoolId: c.id, name: `ZZ Even ${c.stamp}`, academicYear: "2025-26", startsOn: "2026-01-01", endsOn: "2026-05-31", registrationOpensOn: "2025-07-01", registrationClosesOn: "2025-07-15" }, select: { id: true } })).id;
    const sessionId = (await db.examSession.create({ data: { schoolId: c.id, name: `ZZ May ${c.stamp}`, kind: "REGULAR", termId, status: "PUBLISHED" }, select: { id: true } })).id;
    papers.push({ sessionId, last });
    const members: string[] = [];
    for (let n = 0; n < 5; n += 1) {
      const u = await db.user.create({ data: { name: `ZZ Held ${n}`, email: `zz-tacec-gapnumbersheld-h${n}-${c.stamp}@test.invalid` }, select: { id: true } });
      users.push(u.id);
      const m = (await db.membership.create({ data: { userId: u.id, schoolId: c.id, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).id;
      await db.studentProgramme.create({ data: { schoolId: c.id, studentMembershipId: m, programmeId: c.programmeId, schemeId: c.schemeId, entryYear: 2023 } });
      await db.examForm.create({ data: { schoolId: c.id, sessionId, studentMembershipId: m, status: "APPROVED", coursesJson: JSON.stringify([{ courseId: last, kind: "REGULAR" }]) } });
      members.push(m);
    }
    ids.heldOne = members[3]!;
    // Three results out, 2 passed; the fourth held back before the run, the fifth held back and away from the paper.
    for (const m of members.slice(3)) await db.examWithheld.create({ data: { schoolId: c.id, sessionId, studentMembershipId: m, reasonCode: "RECORD_CHECK", byUserId: c.user.ctrl!, createdAt: new Date("2026-06-01T00:00:00Z") } });
    await db.examMark.create({ data: { schoolId: c.id, sessionId, studentMembershipId: members[4]!, courseId: last, absent: true, source: "DOUBLE_ENTRY", enteredByUserId: c.user.ctrl! } });
    const run = await db.resultRun.create({ data: { schoolId: c.id, sessionId, number: 1, status: "PUBLISHED", computedByUserId: c.user.ctrl!, computedAt: new Date("2026-06-10T00:00:00Z"), publishedAt: new Date("2026-06-11T00:00:00Z"), summaryJson: "{}" }, select: { id: true } });
    await db.courseResult.createMany({ data: members.slice(0, 3).map((studentMembershipId, n) => ({ schoolId: c.id, runId: run.id, studentMembershipId, courseId: last, creditsTenths: 40, totalMilli: 50_000, maxMilli: 100_000, grade: "X", pointsTenths: 50, status: n < 2 ? "PASS" : "ATKT", kind: "REGULAR" })) });
    await db.termResult.createMany({ data: members.slice(0, 3).map((studentMembershipId, n) => ({ schoolId: c.id, runId: run.id, termId, studentMembershipId, sgpaHundredths: 500, creditsAttemptedTenths: 40, creditsEarnedTenths: 40, status: n < 2 ? "PASS" : "ATKT" })) });
  }, 120_000);
  afterAll(async () => {
    await c.drop();
  }, 120_000);

  it("the figures stand, and the yearly report, the return, the disclosure and the survey say how many", async () => {
    vi.useRealTimers();
    const [{ resultsOfYears }, { gatherFacts }, { buildFiling, disclosureDocument }, { finishedInTime }] = await Promise.all([import("@/lib/final-year-results"), import("@/lib/iqac-facts"), import("@/lib/iqac-filings"), import("@/lib/final-year-results")]);
    expect(await resultsOfYears(c.id, [2025, 2026])).toMatchObject([{ appeared: 3, passed: 2, heldBack: 1 }, { appeared: 0, heldBack: 0 }]);
    expect((await resultsOfYears(c.id, [2025], ["another"]))[0]!.heldBack).toBe(0);
    const got = await gatherFacts(c.id, "2025-06-01", "2026-05-31", {});
    expect(got).toMatchObject({ facts: { appeared: 3, passed: 2 }, reasons: { appeared: "held:1", passed: "held:1" } });
    const filed = await buildFiling(c.id, "AFFILIATION_RETURN", 2025, null);
    expect(filed.body).toContain(FILING_TEXT.resultsHeldBack);
    expect(filed.figures).toMatchObject({ appeared: 3, passed: 2 });
    expect(JSON.stringify(filed.figures)).not.toContain("held");
    expect((await buildFiling(c.id, "AFFILIATION_RETURN", 2026, null)).body).not.toContain(FILING_TEXT.resultsHeldBack);
    await db.programme.update({ where: { id: c.programmeId }, data: { regulator: "AICTE" } });
    const section = (await disclosureDocument(c.id, 2025)).document.sections.find((s) => s.heading === FILING_TEXT.results)!;
    expect(section.paragraphs?.join()).toContain("Results held back, not counted: 1");
    // The ranking's figure is of all who were admitted: the one held back stands among those not finished, and is named.
    expect((await finishedInTime(c.id, [2026], "Asia/Kolkata"))[0]).toMatchObject({ admitted: 5, finished: 2, heldBack: 1 });
    expect((await buildFiling(c.id, "NIRF", 2025, null)).body).toContain(`"${FILING_TEXT.finishHeldBack}",1`);
    expect((await buildFiling(c.id, "AQAR", 2025, null)).body).toContain("Results held back, not counted: 1");
    // The survey asks for the results of the session before.
    const survey = (await buildFiling(c.id, "AISHE", 2026, null)).body;
    expect(survey).toContain("Results held back, not counted: 1");
  });

  it("one released since is counted among them until the corrected run is out", async () => {
    vi.useRealTimers();
    const { heldFinalists } = await import("@/lib/final-year-results");
    await db.examWithheld.updateMany({ where: { sessionId: papers[0]!.sessionId, studentMembershipId: ids.heldOne! }, data: { releasedAt: new Date("2026-06-20T00:00:00Z") } });
    expect(await heldFinalists(c.id)).toHaveLength(1);
    await db.resultRun.updateMany({ where: { sessionId: papers[0]!.sessionId }, data: { computedAt: new Date("2026-06-25T00:00:00Z") } });
    expect(await heldFinalists(c.id)).toHaveLength(0);
  });
});
