/**
 * THE EXAMINATION FORM, ITS PAPERS AND ITS CHARGES (gaps of the college side, 22 December 2026):
 *
 *   EXTRA-X05  a shortage in one subject kept a student out of every paper, and an old paper could not be left for later
 *   EXAM-08    papers added to a refused form whose fee was already paid were never charged
 *   FORMS-1    the first course on a form, an old paper of another scheme among them, decided the student's class and ATKT
 *   FORMS-4    the list of old papers stopped at 300 without saying so
 *   FORMS-5    who finished by a correction after the year's convocation list was final was on no list
 *
 * Scratch ZZ colleges of this suite's own (tag "GapForms…"), removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { prerenderToNodeStream } from "react-dom/static";
(globalThis as { React?: typeof React }).React = React;
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/student/exams",
  useSearchParams: () => new URLSearchParams(),
}));
import { ToastProvider } from "@/components/ui/toast";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import { MyExamsView } from "@/components/exam-cell/mine";
import { academicsSettings, saveAcademicsSettings } from "@/lib/academics";
import { buildSeating, decideForm, formsCsv, generateForms, issueHallTickets, sessionView, setSessionStatus, submitForm } from "@/lib/exam-cell";
import { addBacklog, afterView, buildConvocation, hallTicketForPdf, issueDocument, myExams, type ExamDocumentData } from "@/lib/exam-cell-after";
import { correctMark, marksSheet, publishRun, runResults } from "@/lib/exam-cell-marks";
import { noDuesFor } from "@/lib/no-dues";
import { translator } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

const RS = 100;
const t = translator("en");
const made: College[] = [];
type Forms = College & { office: ActiveContext; head: string; year: string };

/** A college with an office, a current year and an examination fee head; its term's courses each registered by every student. */
async function college(tag: string, opts: Parameters<typeof makeCollege>[1] = {}): Promise<Forms> {
  const c = await makeCollege(`GapForms${tag}`, opts);
  made.push(c);
  const u = await db.user.create({ data: { name: "ZZ Gap forms office", email: `zz-gap-forms-office-${tag.toLowerCase()}-${c.stamp}@test.invalid` }, select: { id: true } });
  const m = await db.membership.create({ data: { userId: u.id, schoolId: c.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } });
  const office = { ...c.ctx("ctrl"), role: "ADMIN", membershipId: m.id, user: { ...c.ctx("ctrl").user, id: u.id } } as ActiveContext;
  const year = (await db.academicYear.create({ data: { schoolId: c.id, name: "ZZ 2026-27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  const head = (await db.feeHead.create({ data: { schoolId: c.id, name: "ZZ Examination", code: "EXM", kind: "EXAM" }, select: { id: true } })).id;
  for (const s of c.students) for (const offeringId of [c.o1, c.o2]) await db.courseRegistration.create({ data: { schoolId: c.id, termId: c.term, offeringId, studentMembershipId: s, kind: "CORE", status: "REGISTERED" } });
  return { ...c, office, head, year };
}

afterAll(async () => {
  for (const c of made) await c.drop();
  await db.$disconnect();
}, 120_000);

/** A session taking forms: ₹200 a paper of the term, ₹500 an old one. */
async function taking(c: Forms, name: string, o: { kind?: string; slab?: number } = {}): Promise<string> {
  return (await db.examSession.create({ data: { schoolId: c.id, name: `${name} ${c.stamp}`, kind: o.kind ?? "REGULAR", termId: c.term, status: "FORMS", feePerCoursePaise: 200 * RS, feePerBacklogPaise: 500 * RS, feeHeadId: c.head, ...(o.slab ? { lateFeeSlabsJson: JSON.stringify([{ fromDateKey: "2026-01-01", paise: o.slab * RS }]) } : {}) }, select: { id: true } })).id;
}

let lectureNo = 0;
/** Ten lectures of a course; the student came to `present` of them. */
async function attended(c: Forms, offeringId: string, student: string, present: number): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    lectureNo += 1;
    const l = await db.lecture.create({ data: { schoolId: c.id, offeringId, dateKey: `2026-08-${String(1 + i).padStart(2, "0")}`, startMinute: 540 + lectureNo, endMinute: 600 + lectureNo, kind: "LECTURE" }, select: { id: true } });
    await db.lectureAttendance.create({ data: { schoolId: c.id, lectureId: l.id, studentMembershipId: student, status: i < present ? "PRESENT" : "ABSENT", markedByMembershipId: c.member["ctrl:EXAM_CONTROLLER"]! } });
  }
}

/** Old papers of a student's, failed on the day given. */
async function oldPapers(c: Forms, student: string, codes: string[], failedOn = "2026-01-10"): Promise<string[]> {
  const ids: string[] = [];
  for (const code of codes) {
    const id = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `${code}${c.suffix}`, name: `ZZ ${code}`, semester: 1, creditsL: 4 }, select: { id: true } })).id;
    await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: student, courseId: id, status: "OPEN", firstFailedAt: new Date(`${failedOn}T06:00:00Z`), firstFailedSessionId: "zz-gap-forms-before", attempts: 1 } });
    ids.push(id);
  }
  return ids;
}

const formOf = (sessionId: string, student: string) => db.examForm.findUniqueOrThrow({ where: { sessionId_studentMembershipId: { sessionId, studentMembershipId: student } } });
const demandsOf = (student: string) => db.feeDemand.findMany({ where: { studentMembershipId: student }, orderBy: { createdAt: "asc" }, select: { id: true, status: true, netPaise: true, raisedKey: true, label: true } });
const pay = (id: string, netPaise: number) => db.feeDemand.update({ where: { id }, data: { status: "PAID", paidPaise: netPaise } });
async function mark(c: College, sessionId: string, courseId: string, student: string, internal: number, external: number): Promise<void> {
  await db.examMark.create({ data: { schoolId: c.id, sessionId, courseId, studentMembershipId: student, internalMilli: internal * 1000, externalMilli: external * 1000, absent: false, matched: true, source: "IMPORT", version: 1, enteredByUserId: c.user.ctrl! } });
}
async function publish(c: College, sessionId: string, on?: string, corrected?: string): Promise<void> {
  const run = await runResults(c.ctx("ctrl"), sessionId, corrected);
  await publishRun(c.ctx(corrected ? "principal" : "ctrl"), sessionId, run.id!);
  if (on) await db.resultRun.update({ where: { id: run.id! }, data: { publishedAt: new Date(`${on}T06:00:00Z`) } });
}
/** The student's page, drawn whole. */
async function page(data: Awaited<ReturnType<typeof myExams>>): Promise<string> {
  const view = MyExamsView({ data, t, locale: "en", back: "/student/exams", title: "ZZ" });
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, view)));
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8").replace(/<!-- -->/g, "");
}

describe("EXTRA-X05: what a shortage of attendance bars is the college's choice", () => {
  let c: Forms;
  let winter = "";
  const who = { short: "", clear: "", allShort: "", never: "" };
  beforeAll(async () => {
    c = await college("Bars", { students: 4 });
    [who.short, who.clear, who.allShort, who.never] = c.students as [string, string, string, string];
    // s1 is at 60 per cent in the first subject and 90 in the second, against 75; s2 at 90 in both; s3 and s4 at 60 in both.
    for (const [s, a, b] of [[who.short, 6, 9], [who.clear, 9, 9], [who.allShort, 6, 6], [who.never, 6, 6]] as const) {
      await attended(c, c.o1, s, a);
      await attended(c, c.o2, s, b);
    }
    winter = await taking(c, "ZZ Winter");
    await generateForms(c.ctx("ctrl"), winter);
  }, 60_000);

  it("a college that has not chosen keeps the whole form refused", async () => {
    expect((await academicsSettings(c.id)).shortageBars).toBe("FORM");
    expect(await refusalOf(submitForm(c.ctx("s1"), (await formOf(winter, who.short)).id))).toMatchObject({ key: "examCell.refuseNotEligible", status: 409 });
    expect(await formOf(winter, who.short)).toMatchObject({ status: "DRAFT", eligible: false });
  });

  it("the office chooses, and a save that does not name the choice keeps it", async () => {
    const dials = { loadMinHours: 14, loadMaxHours: 18, studentsPerFaculty: 20, menteesPerMentor: 20 };
    expect((await saveAcademicsSettings(c.office, { ...dials, shortageBars: "SUBJECT" })).shortageBars).toBe("SUBJECT");
    expect(await saveAcademicsSettings(c.office, { ...dials, menteesPerMentor: 25 })).toMatchObject({ menteesPerMentor: 25, shortageBars: "SUBJECT" });
  });

  it("the form goes in without the short subject alone: not charged, not seated, not on the ticket, the list or the marks sheet", async () => {
    const code = async (id: string) => (await db.course.findUniqueOrThrow({ where: { id }, select: { code: true } })).code;
    const [a, b] = [await code(c.c1), await code(c.c2)];
    const f = await formOf(winter, who.short);
    expect(await submitForm(c.ctx("s1"), f.id)).toMatchObject({ ok: true, count: 1 });
    expect(await formOf(winter, who.short)).toMatchObject({ status: "SUBMITTED", eligible: true, feePaise: 200 * RS });
    expect((await demandsOf(who.short)).map((d) => d.netPaise)).toEqual([200 * RS]);
    const mine = await myExams(c.ctx("s1"));
    expect(mine.forms[0]).toMatchObject({ courses: [{ code: b }], paperMarks: [{ mark: "BARRED", code: a }] });
    expect(await page(mine)).toContain(`Not entered, as attendance is short: ${a}. Its classes are attended again with the next batch, and then its examination is sat.`);
    expect(await db.notification.count({ where: { userId: c.user.s1!, titleKey: "examCell.notifyBarred" } })).toBe(1);
    await submitForm(c.ctx("s2"), (await formOf(winter, who.clear)).id);
    for (const s of [who.short, who.clear]) await decideForm(c.ctx("ctrl"), (await formOf(winter, s)).id, { approve: true, waiveFee: false });
    const line = (await formsCsv(c.ctx("ctrl"), winter)).csv.split("\n").find((l) => l.includes("ZZ TACEC s1"))!;
    expect(line).toContain(b);
    expect(line).not.toContain(a);

    for (const [courseId, at] of [[c.c1, "2026-12-01T05:00:00Z"], [c.c2, "2026-12-03T05:00:00Z"]] as const) {
      const row = await db.course.findUniqueOrThrow({ where: { id: courseId }, select: { code: true, name: true } });
      const sch = await db.examSchedule.create({ data: { schoolId: c.id, sessionId: winter, courseId, courseCode: row.code, courseName: row.name, at: new Date(at), durationMin: 180 }, select: { id: true } });
      await db.examRoom.create({ data: { schoolId: c.id, sessionId: winter, scheduleId: sch.id, name: `ZZ Hall ${row.code}`, capacity: 20 } });
    }
    await buildSeating(c.ctx("ctrl"), winter);
    const seated = await db.seating.findMany({ where: { schedule: { sessionId: winter } }, select: { studentMembershipId: true, schedule: { select: { courseId: true } } } });
    expect(seated.map((x) => `${x.studentMembershipId === who.short ? "short" : "clear"} ${x.schedule.courseId === c.c1 ? "a" : "b"}`).sort()).toEqual(["clear a", "clear b", "short b"]);
    const view = await sessionView(c.ctx("ctrl"), winter);
    expect(view.forms.find((x) => x.studentMembershipId === who.short)).toMatchObject({ courses: [{ code: b }], paperMarks: [{ mark: "BARRED", code: a }] });
    await issueHallTickets(c.ctx("ctrl"), winter);
    const ticket = await db.hallTicket.findFirstOrThrow({ where: { sessionId: winter, studentMembershipId: who.short }, select: { id: true } });
    expect((await hallTicketForPdf(c.ctx("ctrl"), ticket.id)).papers.map((p) => p.code)).toEqual([b]);
    expect((await marksSheet(c.ctx("ctrl"), winter, c.c1)).rows.map((r) => r.studentMembershipId)).toEqual([who.clear]);
  });

  it("a guardian without the attendance grant is not told that attendance barred a subject; with it they are", async () => {
    const u = await db.user.create({ data: { name: "ZZ Gap forms parent", email: `zz-gap-forms-parent-${c.stamp}@test.invalid` }, select: { id: true } });
    await db.user.update({ where: { id: c.user.s1! }, data: { isMinor: false, birthdate: new Date("2004-01-01T00:00:00Z") } });
    const link = await db.guardianship.create({ data: { parentUserId: u.id, studentMembershipId: who.short, studentSchoolId: c.id, relation: "PARENT", status: "ACTIVE" }, select: { id: true } });
    const allow = (grant: string) => db.studentConsent.create({ data: { schoolId: c.id, studentMembershipId: who.short, guardianshipId: link.id, grant } });
    const parent = { ...c.ctx("s1"), role: "PARENT", membershipId: null, schoolId: null, user: { ...c.ctx("s1").user, id: u.id } } as unknown as ActiveContext;
    await allow("RESULTS");
    expect((await myExams(parent, who.short)).forms[0]).toMatchObject({ eligibilityNote: null, paperMarks: [] });
    await allow("ATTENDANCE");
    expect((await myExams(parent, who.short)).forms[0]!.paperMarks).toMatchObject([{ courseId: c.c1, mark: "BARRED" }]);
  });

  it("a student short in every subject is still refused, and is judged afresh when the form is sent again", async () => {
    const id = (await formOf(winter, who.allShort)).id;
    for (const [n, form] of [["s3", id], ["s4", (await formOf(winter, who.never)).id]] as const) expect(await refusalOf(submitForm(c.ctx(n), form))).toMatchObject({ key: "examCell.refuseNotEligible" });
    // The second subject's marks are put right by its teacher: 9 of 10.
    const absences = await db.lectureAttendance.findMany({ where: { studentMembershipId: who.allShort, status: "ABSENT", lecture: { offeringId: c.o2 } }, take: 3, select: { id: true } });
    await db.lectureAttendance.updateMany({ where: { id: { in: absences.map((x) => x.id) } }, data: { status: "PRESENT" } });
    expect(await submitForm(c.ctx("s3"), id)).toMatchObject({ count: 1 });
    expect((await formOf(winter, who.allShort)).feePaise).toBe(200 * RS);
    await decideForm(c.ctx("ctrl"), id, { approve: true, waiveFee: false });
  });

  it("the term is not passed without the barred subject, which becomes an old paper with no attempt used", async () => {
    await setSessionStatus(c.ctx("ctrl"), winter, "CONDUCT");
    for (const [courseId, s] of [[c.c2, who.short], [c.c1, who.clear], [c.c2, who.clear], [c.c2, who.allShort]] as const) await c.mark(winter, courseId, s, 50_000);
    await publish(c, winter);
    const term = async (s: string) => db.termResult.findFirstOrThrow({ where: { studentMembershipId: s, run: { sessionId: winter, status: "PUBLISHED" } }, select: { status: true, cls: true } });
    expect((await term(who.clear)).status).toBe("PASS");
    expect(await term(who.short)).toEqual({ status: "ATKT", cls: null });
    expect(await db.backlog.count({ where: { schoolId: c.id } })).toBe(4);
    // The last student, barred from both, never sent a form: both are old papers.
    for (const [student, courseId] of [[who.short, c.c1], [who.allShort, c.c1], [who.never, c.c1], [who.never, c.c2]] as const) expect(await db.backlog.findUniqueOrThrow({ where: { studentMembershipId_courseId: { studentMembershipId: student, courseId } }, select: { status: true, attempts: true } })).toEqual({ status: "OPEN", attempts: 0 });
  });

  it("its classes are attended again before it is sat, unless the shortage is condoned since; sat then, it counts one attempt and completes the term's grade card", async () => {
    const repeat = await taking(c, "ZZ Repeat", { kind: "SUPPLEMENTARY" });
    await generateForms(c.ctx("ctrl"), repeat);
    // Until 23 December 2026 it was on this form with no more classes (gap-again.test.ts holds what is attended again).
    expect(await db.examForm.count({ where: { sessionId: repeat, studentMembershipId: who.short } })).toBe(0);
    await db.attendanceCondonation.create({ data: { schoolId: c.id, termId: c.term, offeringId: c.o1, studentMembershipId: who.short, ground: "MEDICAL", note: "ZZ fever", status: "PRINCIPAL_APPROVED" } });
    await generateForms(c.ctx("ctrl"), repeat);
    const f = await formOf(repeat, who.short);
    for (const d of await demandsOf(who.short)) await pay(d.id, d.netPaise);
    await submitForm(c.ctx("s1"), f.id);
    expect(await formOf(repeat, who.short)).toMatchObject({ status: "SUBMITTED", feePaise: 500 * RS });
    await decideForm(c.ctx("ctrl"), f.id, { approve: true, waiveFee: false });
    const card = async () => JSON.parse((await db.examDocument.findUniqueOrThrow({ where: { id: (await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: who.short, sessionId: winter })).id! }, select: { dataJson: true } })).dataJson) as ExamDocumentData;
    expect((await card()).terms[0]).toMatchObject({ status: "ATKT", credits: 4 });
    await db.examForm.deleteMany({ where: { sessionId: repeat, status: "DRAFT" } });
    await setSessionStatus(c.ctx("ctrl"), repeat, "CONDUCT");
    await c.mark(repeat, c.c1, who.short, 50_000);
    await publish(c, repeat);
    expect(await db.backlog.findFirstOrThrow({ where: { studentMembershipId: who.short }, select: { status: true, attempts: true } })).toEqual({ status: "CLEARED", attempts: 1 });
    const after = (await card()).terms[0]!;
    expect(after).toMatchObject({ status: "PASS", credits: 7 });
    expect(after.courses.map((x) => x.fromSession ?? "own")).toEqual([expect.stringContaining("ZZ Repeat"), "own"]);
  });
});

describe("EXTRA-X05: a form approved without a subject, and a shortage excused afterwards", () => {
  it("is sent back by the exam cell and goes in with the subject; an approved form with nothing barred is not sent back", async () => {
    const c = await college("Back", { students: 2 });
    const [short, clear] = c.students as [string, string];
    for (const [s, a, b] of [[short, 6, 9], [clear, 9, 9]] as const) {
      await attended(c, c.o1, s, a);
      await attended(c, c.o2, s, b);
    }
    await saveAcademicsSettings(c.office, { loadMinHours: 14, loadMaxHours: 18, studentsPerFaculty: 20, menteesPerMentor: 20, shortageBars: "SUBJECT" });
    const winter = await taking(c, "ZZ Winter");
    await generateForms(c.ctx("ctrl"), winter);
    const id = (await formOf(winter, short)).id;
    const approve = { approve: true, waiveFee: false };
    const back = { approve: false, waiveFee: false, reason: "The shortage was condoned" };
    const barred = async () => (await myExams(c.ctx("s1"))).forms.find((f) => f.id === id)!.paperMarks?.map((p) => p.courseId);
    await submitForm(c.ctx("s1"), id);
    await submitForm(c.ctx("s2"), (await formOf(winter, clear)).id);
    for (const s of [short, clear]) await decideForm(c.ctx("ctrl"), (await formOf(winter, s)).id, approve);
    const [first] = await demandsOf(short);
    await pay(first!.id, first!.netPaise);

    expect(await refusalOf(decideForm(c.ctx("ctrl"), (await formOf(winter, clear)).id, back))).toMatchObject({ key: "examCell.refuseFormNotSubmitted" });
    expect(await refusalOf(decideForm(c.ctx("ctrl"), id, approve))).toMatchObject({ key: "examCell.refuseFormNotSubmitted" });
    await decideForm(c.ctx("ctrl"), id, back);
    expect(await formOf(winter, short)).toMatchObject({ status: "REFUSED", refusalReason: "The shortage was condoned" });
    // Sent again with nothing excused, the subject is still barred and nothing more is asked.
    await submitForm(c.ctx("s1"), id);
    expect(await barred()).toEqual([c.c1]);
    expect((await demandsOf(short)).map((d) => [d.status, d.netPaise])).toEqual([["PAID", 200 * RS]]);
    await decideForm(c.ctx("ctrl"), id, approve);
    await decideForm(c.ctx("ctrl"), id, back);
    await db.attendanceCondonation.create({ data: { schoolId: c.id, termId: c.term, offeringId: c.o1, studentMembershipId: short, ground: "MEDICAL", note: "ZZ fever", status: "PRINCIPAL_APPROVED" } });
    await submitForm(c.ctx("s1"), id);
    expect(await barred()).toEqual([]);
    expect(await formOf(winter, short)).toMatchObject({ status: "SUBMITTED", feePaise: 400 * RS });
    // The paper paid for stays paid; the subject let in is charged by itself.
    expect((await demandsOf(short)).map((d) => [d.status, d.netPaise])).toEqual([["PAID", 200 * RS], ["OPEN", 200 * RS]]);
    // With the hall tickets out the form is locked, and nothing is sent back.
    await decideForm(c.ctx("ctrl"), id, approve);
    await db.examForm.update({ where: { id }, data: { lockedAt: new Date() } });
    expect(await refusalOf(decideForm(c.ctx("ctrl"), id, back))).toMatchObject({ key: "examCell.refuseFormLocked" });
  }, 60_000);
});

describe("EXTRA-X05: an old paper may be left for a later examination", () => {
  let c: Forms;
  let session = "";
  let five: string[] = [];
  let s = "";
  beforeAll(async () => {
    c = await college("Leave", { students: 2 });
    s = c.students[0]!;
    five = await oldPapers(c, s, ["ZFA", "ZFB", "ZFC", "ZFD", "ZFE"]);
    session = await taking(c, "ZZ Repeat", { kind: "SUPPLEMENTARY" });
    await generateForms(c.ctx("ctrl"), session);
  }, 60_000);

  it("a student clearing two of five old papers enters and pays for two", async () => {
    for (const courseId of five.slice(2)) await addBacklog(c.ctx("s1"), { sessionId: session, courseId, leave: true });
    // Preparing the forms again puts none of them back.
    await generateForms(c.ctx("ctrl"), session);
    const mine = await myExams(c.ctx("s1"));
    expect(mine.forms[0]!.courses.map((x) => x.courseId)).toEqual(five.slice(0, 2));
    expect(mine.forms[0]!.backlogsToAdd.map((x) => x.courseId).sort()).toEqual([...five.slice(2)].sort());
    expect(mine.forms[0]!.oldPapers!.find((o) => o.courseId === five[0])).toEqual({ courseId: five[0], onForm: true, lastDay: "2033-01-10", mayLapse: false });
    expect(await page(mine)).toContain(`may be sat until 10/01/2033`);
    await submitForm(c.ctx("s1"), mine.forms[0]!.id);
    expect(await formOf(session, s)).toMatchObject({ feePaise: 1000 * RS });
    expect((await demandsOf(s)).map((d) => d.netPaise)).toEqual([1000 * RS]);
  });

  it("a left paper is put back by the student, and stays an old paper with its attempts as they were", async () => {
    await decideForm(c.ctx("ctrl"), (await formOf(session, s)).id, { approve: false, waiveFee: false, reason: "ZZ slip" });
    await addBacklog(c.ctx("s1"), { sessionId: session, courseId: five[2]! });
    expect((await myExams(c.ctx("s1"))).forms[0]!.courses.map((x) => x.courseId)).toEqual(five.slice(0, 3));
    await submitForm(c.ctx("s1"), (await formOf(session, s)).id);
    await decideForm(c.ctx("ctrl"), (await formOf(session, s)).id, { approve: true, waiveFee: false });
    await setSessionStatus(c.ctx("ctrl"), session, "CONDUCT");
    for (const courseId of five.slice(0, 3)) await mark(c, session, courseId, s, 20, 50);
    await publish(c, session);
    const rows = await db.backlog.findMany({ where: { studentMembershipId: s }, select: { courseId: true, status: true, attempts: true } });
    expect(five.map((id) => rows.find((r) => r.courseId === id)).map((r) => `${r!.status} ${r!.attempts}`)).toEqual(["CLEARED 2", "CLEARED 2", "CLEARED 2", "OPEN 1", "OPEN 1"]);
  });

  it("a paper left while the forms are being prepared stays left", async () => {
    const d = await college("Race", { students: 6 });
    const at = await taking(d, "ZZ Race", { kind: "SUPPLEMENTARY" });
    const olds: string[] = [];
    for (const [i, x] of d.students.entries()) olds.push((await oldPapers(d, x, [`ZR${i}`]))[0]!);
    await generateForms(d.ctx("ctrl"), at);
    // A second old paper each, so that every form is written again. The first form, empty, is held at its writing, after
    // all of them were read (a form with old papers is held a step earlier, by takePassedPapersOff).
    for (const [i, x] of d.students.entries()) await oldPapers(d, x, [`ZQ${i}`]);
    await db.examForm.update({ where: { id: (await formOf(at, d.students[0]!)).id }, data: { coursesJson: "[]" } });
    let preparing: Promise<unknown> = Promise.resolve();
    await db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "ExamForm" WHERE "id" = ${(await formOf(at, d.students[0]!)).id} FOR UPDATE`;
        preparing = generateForms(d.ctx("ctrl"), at);
        await new Promise((r) => setTimeout(r, 1500));
        for (let i = 1; i < 6; i += 1) await addBacklog(d.ctx(`s${i + 1}`), { sessionId: at, courseId: olds[i]!, leave: true });
      },
      { timeout: 20_000 },
    );
    await preparing;
    for (let i = 1; i < 6; i += 1) expect(JSON.parse((await formOf(at, d.students[i]!)).coursesJson)).toContainEqual({ courseId: olds[i], kind: "BACKLOG", mark: "LEFT" });
    expect(JSON.parse((await formOf(at, d.students[5]!)).coursesJson)).toHaveLength(2);
  }, 60_000);

  it("an old paper taken again this term is the term's paper: neither offered nor left as an old one", async () => {
    const d = await college("Again", { students: 1 });
    await db.backlog.create({ data: { schoolId: d.id, studentMembershipId: d.students[0]!, courseId: d.c1, status: "OPEN", firstFailedAt: new Date("2026-01-10T06:00:00Z"), firstFailedSessionId: "zz-gap-forms-before", attempts: 1 } });
    const at = await taking(d, "ZZ Winter");
    await generateForms(d.ctx("ctrl"), at);
    expect((await myExams(d.ctx("s1"))).forms[0]).toMatchObject({ oldPapers: [], backlogsToAdd: [] });
    expect(await refusalOf(addBacklog(d.ctx("s1"), { sessionId: at, courseId: d.c1, leave: true }))).toMatchObject({ key: "examCell.refuseNoBacklog", status: 409 });
  });

  it("a paper whose last day may pass before another examination is left only once the student confirms it", async () => {
    const late = c.students[1]!;
    const soon = new Date();
    soon.setUTCFullYear(soon.getUTCFullYear() - 7);
    soon.setUTCDate(soon.getUTCDate() + 60);
    const key = soon.toISOString().slice(0, 10);
    const [paper] = await oldPapers(c, late, ["ZFL"], key);
    const next = await taking(c, "ZZ Next", { kind: "SUPPLEMENTARY" });
    await generateForms(c.ctx("ctrl"), next);
    const row = (await myExams(c.ctx("s2"))).forms[0]!.oldPapers![0]!;
    expect(row).toMatchObject({ mayLapse: true });
    const day = row.lastDay.split("-").reverse().join("/");
    expect(await refusalOf(addBacklog(c.ctx("s2"), { sessionId: next, courseId: paper!, leave: true }))).toMatchObject({ key: "examCell.refuseLeaveUnconfirmed", status: 409, vars: { day } });
    expect((await myExams(c.ctx("s2"))).forms[0]!.courses).toHaveLength(1);
    expect(await page(await myExams(c.ctx("s2")))).toContain("I know that there may be no other examination in");
    await addBacklog(c.ctx("s2"), { sessionId: next, courseId: paper!, leave: true, confirm: true });
    expect((await myExams(c.ctx("s2"))).forms[0]!.courses).toHaveLength(0);
    expect(await refusalOf(submitForm(c.ctx("s2"), (await formOf(next, late)).id))).toMatchObject({ key: "examCell.refuseFormEmpty" });
  });
});

describe("EXAM-08: papers added to a refused form already paid", () => {
  let c: Forms;
  beforeAll(async () => {
    c = await college("Paid", { students: 6 });
  }, 60_000);

  /** One old paper sent, ₹500 and a late fee of ₹100, paid, and the form refused by mistake; the other old papers left at first. */
  async function paidAndRefused(n: 1 | 2 | 3 | 4 | 5 | 6, codes: string[]) {
    const s = c.students[n - 1]!;
    const papers = await oldPapers(c, s, codes);
    const session = await taking(c, `ZZ Repeat ${n}`, { kind: "SUPPLEMENTARY", slab: 100 });
    const ctx = c.ctx(`s${n}`);
    await addBacklog(ctx, { sessionId: session, courseId: papers[0]! });
    const id = (await formOf(session, s)).id;
    await submitForm(ctx, id);
    const [first] = await demandsOf(s);
    expect(first!.netPaise).toBe(600 * RS);
    await pay(first!.id, first!.netPaise);
    await decideForm(c.ctx("ctrl"), id, { approve: false, waiveFee: false, reason: "ZZ meant the one next to it" });
    return { s, papers, session, ctx, id, first: first! };
  }

  it("two papers added are charged by themselves at the session's rate, with no second late fee", async () => {
    const { s, papers, session, ctx, id, first } = await paidAndRefused(1, ["ZPA", "ZPB", "ZPC"]);
    for (const courseId of papers.slice(1)) await addBacklog(ctx, { sessionId: session, courseId });
    await submitForm(ctx, id);
    const demands = await demandsOf(s);
    expect(demands.map((d) => [d.netPaise, d.status])).toEqual([[600 * RS, "PAID"], [1000 * RS, "OPEN"]]);
    expect(demands[1]!.label).toContain("Exam fee, papers added: ZZ Repeat 1");
    expect(await formOf(session, s)).toMatchObject({ status: "SUBMITTED", feeDemandId: first.id, feePaise: 1500 * RS, lateFeePaise: 100 * RS });
    // Paid only when every charge is.
    const mine = await myExams(ctx);
    expect(mine.forms[0]).toMatchObject({ demandStatus: "PART", moreCharges: [{ demandId: demands[1]!.id, feePaise: 1000 * RS, demandStatus: "OPEN" }] });
    expect(await page(mine)).toContain("Papers added after the fee was paid: ₹1,000");
    expect((await sessionView(c.ctx("ctrl"), session)).forms[0]).toMatchObject({ demandStatus: "PART", moreCharges: [{ feePaise: 1000 * RS }] });
    await pay(demands[1]!.id, demands[1]!.netPaise);
    expect((await myExams(ctx)).forms[0]!.demandStatus).toBe("PAID");
  });

  it("one paper changed for another at the same rate costs nothing, a rate raised since asks nothing for a paper already charged", async () => {
    const { s, papers, session, ctx, id } = await paidAndRefused(2, ["ZSA", "ZSB"]);
    await addBacklog(ctx, { sessionId: session, courseId: papers[0]!, leave: true });
    await addBacklog(ctx, { sessionId: session, courseId: papers[1]! });
    await submitForm(ctx, id);
    expect(await demandsOf(s)).toHaveLength(1);
    await decideForm(c.ctx("ctrl"), id, { approve: false, waiveFee: false, reason: "ZZ again" });
    await db.examSession.update({ where: { id: session }, data: { feePerBacklogPaise: 700 * RS } });
    await submitForm(ctx, id);
    expect(await demandsOf(s)).toHaveLength(1);
  });

  it("refused again, the unpaid charge goes and the paid one stays; the added paper's own charge does not hold up the next sending", async () => {
    const { s, papers, session, ctx, id, first } = await paidAndRefused(3, ["ZRA", "ZRB"]);
    await addBacklog(ctx, { sessionId: session, courseId: papers[1]! });
    await submitForm(ctx, id);
    await decideForm(c.ctx("ctrl"), id, { approve: false, waiveFee: false, reason: "ZZ again" });
    expect((await demandsOf(s)).map((d) => d.status)).toEqual(["PAID", "CANCELLED"]);
    await submitForm(ctx, id);
    const [, , third] = await demandsOf(s);
    expect(third).toMatchObject({ status: "OPEN", netPaise: 500 * RS });
    expect((await noDuesFor(s, "EXAM_FORM")).completed).toBe(false);
    // Paid in part and refused once more: the rest of the form's own second charge is not a due of another desk's.
    await db.feeDemand.update({ where: { id: third!.id }, data: { status: "PART", paidPaise: 200 * RS } });
    await decideForm(c.ctx("ctrl"), id, { approve: false, waiveFee: false, reason: "ZZ and again" });
    await submitForm(ctx, id);
    expect(await formOf(session, s)).toMatchObject({ status: "SUBMITTED", feeDemandId: first.id });
    expect((await demandsOf(s)).filter((d) => d.status !== "CANCELLED")).toHaveLength(2);
  });

  it("waived, the charge nobody has paid is waived and the paid one stays paid", async () => {
    const { s, papers, session, ctx, id } = await paidAndRefused(4, ["ZWA", "ZWB"]);
    await addBacklog(ctx, { sessionId: session, courseId: papers[1]! });
    await submitForm(ctx, id);
    await decideForm(c.ctx("ctrl"), id, { approve: true, waiveFee: true, reason: "ZZ hardship" });
    expect((await demandsOf(s)).map((d) => d.status)).toEqual(["PAID", "WAIVED"]);
    expect((await myExams(ctx)).forms[0]!.demandStatus).toBe("PAID");
  });

  it("an added paper passed meanwhile takes its own unpaid charge off", async () => {
    const { s, papers, session, ctx, id } = await paidAndRefused(5, ["ZTA", "ZTB", "ZTC"]);
    for (const courseId of papers.slice(1)) await addBacklog(ctx, { sessionId: session, courseId });
    await submitForm(ctx, id);
    await db.backlog.update({ where: { studentMembershipId_courseId: { studentMembershipId: s, courseId: papers[2]! } }, data: { status: "CLEARED" } });
    await generateForms(c.ctx("ctrl"), session);
    expect((await demandsOf(s)).map((d) => [d.status, d.netPaise])).toEqual([["PAID", 600 * RS], ["OPEN", 500 * RS]]);
    expect(await formOf(session, s)).toMatchObject({ feePaise: 1000 * RS, lateFeePaise: 100 * RS });
  });

  it("with the fee head gone the added papers are not entered for nothing: the sending is refused", async () => {
    const { s, papers, session, ctx, id } = await paidAndRefused(6, ["ZHA", "ZHB"]);
    await addBacklog(ctx, { sessionId: session, courseId: papers[1]! });
    await db.examSession.update({ where: { id: session }, data: { feeHeadId: null } });
    expect(await refusalOf(submitForm(ctx, id))).toMatchObject({ key: "examCell.refuseFeeNotRaised" });
    expect((await formOf(session, s)).status).toBe("REFUSED");
  });
});

describe("FORMS-1: a term is judged by the student's own scheme", () => {
  it("an old paper of another scheme listed first decides neither the class nor how many failures go up", async () => {
    const c = await college("Scheme");
    // The student's own scheme lets two failures go up and gives a first class from 6; the old one lets none and gives distinction from 5.
    const rules = JSON.parse((await db.scheme.findUniqueOrThrow({ where: { id: c.schemeId } })).passingRules) as Record<string, unknown>;
    await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify({ ...rules, classBands: [{ cls: "FIRST", minSgpa: 6 }] }) } });
    const older = await db.scheme.create({ data: { schoolId: c.id, programmeId: c.programmeId, name: "ZZ older scheme", effectiveYear: 2019, passingRules: JSON.stringify({ ...rules, atktLimit: 0, classBands: [{ cls: "DISTINCTION", minSgpa: 5 }] }) }, select: { id: true } });
    const old = (await db.course.create({ data: { schoolId: c.id, schemeId: older.id, code: `ZOL${c.suffix}`, name: "ZZ Old paper", semester: 1, creditsL: 4 }, select: { id: true } })).id;
    const courses = [{ courseId: old, kind: "BACKLOG" as const }, { courseId: c.c1, kind: "REGULAR" as const }, { courseId: c.c2, kind: "REGULAR" as const }];
    const [passes, fails] = c.students as [string, string];
    const session = await c.session("ZZ Winter", { students: [passes, fails], courses });
    for (const s of [passes, fails]) for (const courseId of [old, c.c1, c.c2]) await mark(c, session, courseId, s, 25, s === fails && courseId === c.c2 ? 10 : 50);
    await publish(c, session);
    const terms = await db.termResult.findMany({ where: { run: { sessionId: session } }, select: { studentMembershipId: true, status: true, cls: true } });
    expect(terms.find((x) => x.studentMembershipId === passes)).toMatchObject({ status: "PASS", cls: "FIRST" });
    expect(terms.find((x) => x.studentMembershipId === fails)).toMatchObject({ status: "ATKT", cls: null });
    // The transcript's class of the whole programme, too.
    const doc = await issueDocument(c.ctx("ctrl"), { kind: "TRANSCRIPT", studentMembershipId: passes });
    expect((JSON.parse((await db.examDocument.findUniqueOrThrow({ where: { id: doc.id! } })).dataJson) as ExamDocumentData).cls).toBe("FIRST");
  });
});

describe("FORMS-4: the list of old papers says how many there are", () => {
  it("301 old papers, 300 listed", async () => {
    const c = await college("Many");
    await db.course.createMany({ data: Array.from({ length: 101 }, (_, i) => ({ schoolId: c.id, schemeId: c.schemeId, code: `ZM${i}-${c.suffix}`, name: `ZZ Many ${i}`, semester: 1, creditsL: 1 })) });
    const courses = await db.course.findMany({ where: { schoolId: c.id, code: { startsWith: "ZM" } }, select: { id: true } });
    const rows = c.students.flatMap((s) => courses.map((k) => ({ schoolId: c.id, studentMembershipId: s, courseId: k.id, status: "OPEN", firstFailedAt: new Date("2026-01-10T06:00:00Z"), firstFailedSessionId: "zz-gap-forms-before" })));
    await db.backlog.createMany({ data: rows.slice(0, 301) });
    const view = await afterView(c.ctx("ctrl"));
    expect(view.backlogs).toHaveLength(300);
    expect(view.backlogsTotal).toBe(301);
    expect(t("examCell.backlogsShown", { shown: view.backlogs.length, total: view.backlogsTotal! })).toBe("300 of 301 are listed, those still open first.");
  });
});

describe("FORMS-5: who finished by a correction after the list was final is on the next one", () => {
  it("passed by a correction of January, for the year 2026: on the list of 2027 with the year beside the name, once", async () => {
    const c = await college("Late", { autonomous: true, totalCredits: 7 });
    const [first, corrected, waiting] = c.students as [string, string, string];
    const session = await c.session("ZZ Final");
    for (const s of c.students) for (const k of [c.c1, c.c2]) await c.mark(session, k, s, k === c.c2 && s !== first ? 5_000 : 50_000);
    await publish(c, session, "2026-12-20");
    const list = async (year: number) => (JSON.parse((await db.convocation.findUniqueOrThrow({ where: { schoolId_year: { schoolId: c.id, year } }, select: { listJson: true } })).listJson) as { studentMembershipId: string; finishedYear?: number }[]).map((g) => [g.studentMembershipId, g.finishedYear]);
    await buildConvocation(c.ctx("ctrl"), { year: 2026, finalize: true });
    await db.convocation.update({ where: { schoolId_year: { schoolId: c.id, year: 2026 } }, data: { finalizedAt: new Date("2026-12-28T06:00:00Z") } });
    expect(await list(2026)).toEqual([[first, undefined]]);
    await buildConvocation(c.ctx("ctrl"), { year: 2027, finalize: false });
    expect(await list(2027)).toEqual([]);

    await correctMark(c.ctx("ctrl"), session, { courseId: c.c2, studentMembershipId: corrected, marks: 50, absent: false, reason: "ZZ re-totalled" });
    await publish(c, session, "2027-01-10", "ZZ a correction");
    expect(await refusalOf(buildConvocation(c.ctx("ctrl"), { year: 2026, finalize: false }))).toMatchObject({ key: "examCell.refuseConvocationFinal" });
    await buildConvocation(c.ctx("ctrl"), { year: 2027, finalize: true });
    // The classmate who was on the list of 2026 and the one still failing are not taken.
    expect(await list(2027)).toEqual([[corrected, 2026]]);
    expect(waiting).toBeTruthy();
    expect((await afterView(c.ctx("ctrl"))).convocations.find((x) => x.year === 2027)).toMatchObject({ graduates: 1, late: [{ name: "ZZ TACEC s2", finishedYear: 2026 }] });
    await buildConvocation(c.ctx("ctrl"), { year: 2028, finalize: false });
    expect(await list(2028)).toEqual([]);
  });
});
