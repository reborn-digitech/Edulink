/**
 * CLASSES AGAIN (the owner, 23 December 2026): a student barred from one subject for attendance attends its classes
 * again with the next batch, reaches the limit, and then sits its examination. One college that bars by the subject,
 * its sixteen students barred from Mechanics in the winter of 2026 but for the last two, and what becomes of each.
 *
 * Scratch ZZ colleges of this suite's own (tag "Again…"), removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { prerenderToNodeStream } from "react-dom/static";
(globalThis as { React?: typeof React }).React = React;
const session = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/student/exams",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/tenancy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tenancy")>()),
  requireRole: async (...roles: string[]) => {
    const ctx = session.ctx as { role: string };
    if (!roles.includes(ctx.role)) throw new Error(`not for ${ctx.role}`);
    return ctx;
  },
}));
import { ToastProvider } from "@/components/ui/toast";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import { MyExamsView } from "@/components/exam-cell/mine";
import { RegistrationForm } from "@/components/academics/registration-form";
import RegistrationAdminPage from "@/app/(app)/admin/academics/registration/page";
import { saveSeat, timetableFor } from "@/lib/academics";
import { attendanceRows, lectureSheet } from "@/lib/academics-attendance";
import { internalSheet } from "@/lib/academics-assessment";
import { attendAgainList, registrationView, saveRegistration } from "@/lib/academics-registration";
import { addDaysToKey, weekdayOfKey } from "@/lib/dates";
import { decideForm, generateForms, setSessionStatus, submitForm } from "@/lib/exam-cell";
import { addBacklog, addLatePaper, latePapers, myExams } from "@/lib/exam-cell-after";
import { marksSheet, publishRun, runResults, yearsOfStudy } from "@/lib/exam-cell-marks";
import { labBatches, moveToLabBatch, splitLabBatches } from "@/lib/stream-records";
import { attendAgainListSchema, myExamsSchema, registrationViewSchema } from "@edulink/contracts";
import { translator } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import { gateRequest, modulePagePermitted } from "@/lib/role-gate";
import { db, makeCollege, refusalOf, type College, type Who } from "./ta-college-exam-cell-fixture";

const RS = 100;
const t = translator("en");
const made: College[] = [];
const on = (day: string) => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T06:00:00Z`) });
type Again = College & { office: ActiveContext; head: string; teacher: ActiveContext; even: string; next: string; later: string; periods: string[] };

async function person(c: College, name: string, role: string): Promise<ActiveContext> {
  const u = await db.user.create({ data: { name: `ZZ Gap again ${name}`, email: `zz-gap-again-${name.toLowerCase()}-${c.stamp}@test.invalid` }, select: { id: true } });
  const m = await db.membership.create({ data: { userId: u.id, schoolId: c.id, role, status: "ACTIVE" }, select: { id: true } });
  return { ...c.ctx("ctrl"), role, membershipId: m.id, user: { ...c.ctx("ctrl").user, id: u.id } } as ActiveContext;
}

/** A college with the terms after its first: the even one, and the odd ones of 2027 and 2028. */
async function college(tag: string, students: number, bars: "SUBJECT" | "FORM" = "SUBJECT"): Promise<Again> {
  const c = await makeCollege(`Again${tag}`, { students });
  made.push(c);
  await db.school.update({ where: { id: c.id }, data: { name: `ZZ Gap again ${tag} ${c.stamp}` } });
  const office = await person(c, "Office", "ADMIN");
  const teacher = await person(c, "Teacher", "FACULTY");
  await db.academicsSettings.create({ data: { schoolId: c.id, shortageBars: bars } });
  await db.academicYear.create({ data: { schoolId: c.id, name: "ZZ 2026-27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true } });
  const head = (await db.feeHead.create({ data: { schoolId: c.id, name: "ZZ Examination", code: "EXM", kind: "EXAM" }, select: { id: true } })).id;
  const term = async (name: string, startsOn: string, endsOn: string) => (await db.academicTerm.create({ data: { schoolId: c.id, name: `ZZ Again ${name}`, academicYear: "2026-27", startsOn, endsOn, registrationOpensOn: startsOn, registrationClosesOn: addDaysToKey(startsOn, 20) }, select: { id: true } })).id;
  const [even, next, later] = [await term("Even 2027", "2026-12-15", "2027-05-31"), await term("Odd 2027", "2027-07-01", "2027-11-30"), await term("Odd 2028", "2028-07-01", "2028-11-30")];
  const periods: string[] = [];
  for (let i = 0; i < 3; i += 1) periods.push((await db.timetablePeriod.create({ data: { schoolId: c.id, name: `ZZ ${i}`, startMinute: 540 + i * 60, endMinute: 595 + i * 60, kind: "LESSON", position: i + 1 }, select: { id: true } })).id);
  await db.courseOffering.updateMany({ where: { schoolId: c.id }, data: { facultyMembershipId: teacher.membershipId } });
  for (const s of c.students) for (const offeringId of [c.o1, c.o2]) await db.courseRegistration.create({ data: { schoolId: c.id, termId: c.term, offeringId, studentMembershipId: s, kind: "CORE" } });
  return { ...c, office, teacher, head, even, next, later, periods };
}

const course = async (c: College, code: string, name: string, semester: number, more: Record<string, unknown> = {}) => (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `${code}${c.suffix}`, name, semester, creditsL: 4, ...more }, select: { id: true } })).id;
async function division(c: Again, name: string, yearOfStudy: number): Promise<string> {
  const klass = await db.class.create({ data: { schoolId: c.id, name: `ZZ ${name}`, joinCode: `ZG${name}${c.suffix}` }, select: { id: true } });
  return (await db.division.create({ data: { schoolId: c.id, classId: klass.id, programmeId: c.programmeId, yearOfStudy, academicYear: "2027-28" }, select: { id: true } })).id;
}
/** A class of a course in a term, taught by the college's teacher, with its weekly hours. */
async function offer(c: Again, termId: string, courseId: string, o: { divisionId?: string; capacity?: number; at?: [weekday: number, period: number][]; practicalHours?: number } = {}): Promise<string> {
  const id = (await db.courseOffering.create({ data: { schoolId: c.id, termId, courseId, divisionId: o.divisionId ?? null, capacity: o.capacity ?? null, practicalHours: o.practicalHours ?? 0, facultyMembershipId: c.teacher.membershipId! }, select: { id: true } })).id;
  for (const [weekday, p] of o.at ?? []) await db.offeringSlot.create({ data: { schoolId: c.id, offeringId: id, weekday, periodId: c.periods[p]!, kind: "LECTURE" } });
  return id;
}
/** Ten lectures of a class from a day, each student present at the number given. */
async function taught(c: Again, offeringId: string, from: string, present: Record<string, number>): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const l = await db.lecture.create({ data: { schoolId: c.id, offeringId, dateKey: addDaysToKey(from, i), startMinute: 1000, endMinute: 1050, kind: "LECTURE" }, select: { id: true } });
    ids.push(l.id);
    for (const [s, n] of Object.entries(present)) await db.lectureAttendance.create({ data: { schoolId: c.id, lectureId: l.id, studentMembershipId: s, status: i < n ? "PRESENT" : "ABSENT", markedByMembershipId: c.teacher.membershipId! } });
  }
  return ids;
}
const lock = (c: Again, termId: string, offeringId: string, of30: number, students: readonly string[]) => db.internalLock.create({ data: { schoolId: c.id, offeringId, termId, outOf: 30, totalsJson: JSON.stringify(students.map((studentMembershipId) => ({ studentMembershipId, totalHundredths: of30 * 100 }))), lockedByUserId: c.user.ctrl! } });
async function taking(c: Again, name: string, termId: string, kind = "REGULAR"): Promise<string> {
  return (await db.examSession.create({ data: { schoolId: c.id, name: `${name} ${c.stamp}`, kind, termId, status: "FORMS", feePerCoursePaise: 200 * RS, feePerBacklogPaise: 500 * RS, feeHeadId: c.head }, select: { id: true } })).id;
}
const formOf = (sessionId: string, studentMembershipId: string) => db.examForm.findUnique({ where: { sessionId_studentMembershipId: { sessionId, studentMembershipId } } });
const papers = async (sessionId: string, student: string) => (JSON.parse((await formOf(sessionId, student))?.coursesJson ?? "[]") as { courseId: string; kind: string; mark?: string }[]).map((p) => [p.courseId, p.kind, ...(p.mark ? [p.mark] : [])]);
const oldPaper = (studentMembershipId: string, courseId: string) => db.backlog.findUnique({ where: { studentMembershipId_courseId: { studentMembershipId, courseId } }, select: { status: true, attempts: true, firstFailedAt: true } });
async function sendAll(c: Again, sessionId: string, who: Who[]): Promise<void> {
  await db.feeDemand.updateMany({ where: { schoolId: c.id }, data: { status: "PAID" } });
  for (const w of who) {
    const f = (await formOf(sessionId, c.member[`${w}:STUDENT`]!))!;
    await submitForm(c.ctx(w), f.id);
    await decideForm(c.ctx("ctrl"), f.id, { approve: true, waiveFee: false });
  }
  await db.feeDemand.updateMany({ where: { schoolId: c.id }, data: { status: "PAID" } });
}
/** The examination held and its result out on a day: each student's external marks out of 70, by course. */
async function held(c: Again, sessionId: string, day: string, marks: [student: string, courseId: string, external: number | null][]): Promise<void> {
  on(day);
  await setSessionStatus(c.ctx("ctrl"), sessionId, "CONDUCT");
  for (const [student, courseId, external] of marks) await c.mark(sessionId, courseId, student, external === null ? null : external * 1000);
  const run = await runResults(c.ctx("ctrl"), sessionId);
  await publishRun(c.ctx("ctrl"), sessionId, run.id!);
}
const seat = (c: College, student: string, data: Record<string, unknown>) => db.studentProgramme.update({ where: { studentMembershipId: student }, data });
const condone = (c: College, student: string, termId: string, offeringId: string | null, status = "PRINCIPAL_APPROVED") => db.attendanceCondonation.create({ data: { schoolId: c.id, termId, offeringId, studentMembershipId: student, ground: "MEDICAL", note: "ZZ fever", status } });
const drawn = async (view: React.ReactNode): Promise<string> => {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, view)));
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8").replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
};
const examsPage = async (data: Awaited<ReturnType<typeof myExams>>) => drawn(MyExamsView({ data: myExamsSchema.parse(data), t, locale: "en", back: "/student/exams", title: "ZZ" }));
const chosen = (v: Awaited<ReturnType<typeof registrationView>>) => v.offerings.filter((o) => o.chosen).map((o) => o.offeringId).sort();

afterAll(async () => {
  vi.useRealTimers();
  for (const c of made) await c.drop();
  await db.$disconnect();
}, 120_000);

describe("a subject barred for attendance is attended again before it is sat", () => {
  let c: Again;
  const s = {} as Record<"asha" | "low" | "fails" | "excused" | "last" | "gone" | "late" | "sent" | "ill" | "order" | "mover" | "hall" | "clear", string>;
  const names = ["asha", "low", "fails", "excused", "last", "gone", "late", "sent", "ill", "order", "mover", "hall", "clear"] as const;
  const who = (name: (typeof names)[number]) => `s${names.indexOf(name) + 1}` as Who;
  let th = "", optics = "", fluids = "", design = "";
  let winter = "", own = "", divA = "", divB = "";
  let thA = "", thB = "", fluidsClass = "", designClass = "";
  let summer27 = "";
  const firstDay = new Date("2027-01-20T06:00:00Z").toISOString().slice(0, 10);

  beforeAll(async () => {
    c = await college("Main", names.length);
    names.forEach((n, i) => (s[n] = c.students[i]!));
    [th, optics] = [c.c1, c.c2];
    await db.course.update({ where: { id: th }, data: { name: "ZZ Thermodynamics", creditsL: 3, creditsP: 1 } });
    fluids = await course(c, "ZCF", "ZZ Fluids", 3);
    design = await course(c, "ZCG", "ZZ Design", 3, { creditsL: 18 });
    own = await division(c, "OWN", 2);
    [divA, divB] = [await division(c, "DA", 1), await division(c, "DB", 1)];
    // Everyone is barred from Thermodynamics at 60 per cent but the last two; `hall` sits it and fails.
    await taught(c, c.o1, "2026-08-01", Object.fromEntries(names.map((n) => [s[n], n === "hall" || n === "clear" ? 9 : 6])));
    await taught(c, c.o2, "2026-08-11", Object.fromEntries(names.map((n) => [s[n], 9])));
    on("2026-12-01");
    winter = await taking(c, "ZZ Winter 2026", c.term);
    await generateForms(c.ctx("ctrl"), winter);
    await sendAll(c, winter, names.map(who));
    await held(c, winter, "2027-01-20", names.flatMap((n) => [[s[n], optics, 50] as [string, string, number], ...(n === "hall" ? [[s[n], th, 5] as [string, string, number]] : n === "clear" ? [[s[n], th, 50] as [string, string, number]] : [])]));
    await db.studentProgramme.updateMany({ where: { schoolId: c.id }, data: { semester: 2, yearOfStudy: 1 } });
  }, 240_000);

  describe("in the term after the bar, which does not teach it", () => {
    it("the forms of the next regular and supplementary sessions do not carry it, and a paper failed in the hall is on both", async () => {
      on("2027-02-10");
      const regular = await taking(c, "ZZ Even", c.even);
      const extra = await taking(c, "ZZ Even repeat", c.even, "SUPPLEMENTARY");
      for (const id of [regular, extra]) {
        await generateForms(c.ctx("ctrl"), id);
        expect(await papers(id, s.asha)).toEqual([]);
        expect(await papers(id, s.hall)).toEqual([[th, "BACKLOG"]]);
        const refusal = await refusalOf(addBacklog(c.ctx(who("asha")), { sessionId: id, courseId: th }));
        expect(refusal).toMatchObject({ key: "examCell.refuseAttendAgain", status: 409, vars: { course: `ZCA${c.suffix}` } });
      }
      expect(t("examCell.refuseAttendAgain", { course: "TH" })).toMatch(/you attend its classes again .* Choose its class in your course registration/);
      expect((await oldPaper(s.asha, th))!).toMatchObject({ status: "OPEN", attempts: 0 });
      expect(await db.examForm.count({ where: { schoolId: c.id, sessionId: { in: [regular, extra] }, studentMembershipId: s.clear } })).toBe(0);
      summer27 = extra;
    }, 60_000);

    it("the student's pages say which classes, at what figure, and that they are not taught this term", async () => {
      const mine = await myExams(c.ctx(who("asha")));
      expect(mine.attendAgain).toEqual([{ courseId: th, courseCode: `ZCA${c.suffix}`, courseName: "ZZ Thermodynamics", barredTerm: expect.stringContaining("Odd"), percent: 60, threshold: 75, lastDay: expect.stringMatching(/^2034-01-20$/), thisTerm: "NOT_TAUGHT" }]);
      const html = await examsPage(mine);
      expect(html).toContain("Classes to attend again");
      expect(html).toMatch(/ZZ Thermodynamics: 60% in ZZ TACEC Odd \d+, 75% needed · may be sat until 20\/01\/2034/);
      expect(html).toContain("Not taught this term.");
      // The first bar's own notice and its line on the form say what comes next.
      expect(html).toContain("Its classes are attended again with the next batch, and then its examination is sat.");
      expect((await registrationView(c.ctx(who("asha")), {})).attendAgain).toMatchObject([{ courseId: th, thisTerm: "NOT_TAUGHT" }]);
      for (const n of ["hall", "clear"] as const) expect(await myExams(c.ctx(who(n)))).not.toHaveProperty("attendAgain");
      expect(await examsPage(await myExams(c.ctx(who("hall"))))).not.toContain("again with");
    });

    it("a guardian reads it under the attendance grant alone", async () => {
      const u = await db.user.create({ data: { name: "ZZ Gap again parent", email: `zz-gap-again-parent-${c.stamp}@test.invalid` }, select: { id: true } });
      await db.user.update({ where: { id: c.user[who("asha")]! }, data: { isMinor: false, birthdate: new Date("2004-01-01T00:00:00Z") } });
      const link = await db.guardianship.create({ data: { parentUserId: u.id, studentMembershipId: s.asha, studentSchoolId: c.id, relation: "PARENT", status: "ACTIVE" }, select: { id: true } });
      const allow = (grant: string) => db.studentConsent.create({ data: { schoolId: c.id, studentMembershipId: s.asha, guardianshipId: link.id, grant } });
      const parent = { ...c.ctx(who("asha")), role: "PARENT", membershipId: null, schoolId: null, user: { ...c.ctx(who("asha")).user, id: u.id } } as unknown as ActiveContext;
      await allow("RESULTS");
      expect(await myExams(parent, s.asha)).not.toHaveProperty("attendAgain");
      await allow("ATTENDANCE");
      expect((await myExams(parent, s.asha)).attendAgain).toMatchObject([{ courseId: th }]);
    });

    it("the controller cannot put it on by the university's order, and is not offered it", async () => {
      // Past the seven years, when an order is what lets an old paper in.
      await db.backlog.update({ where: { studentMembershipId_courseId: { studentMembershipId: s.order, courseId: th } }, data: { firstFailedAt: new Date("2018-01-10T06:00:00Z") } });
      const add = () => addLatePaper(c.ctx("ctrl"), summer27, { studentMembershipId: s.order, courseId: th, order: { number: "ZZ 9", day: "2027-02-01" } });
      // A programme with its own most years is what offers the order at all.
      await db.programme.update({ where: { id: c.programmeId }, data: { maxYears: 7 } });
      try {
        expect(await latePapers(c.ctx("ctrl"), summer27)).toEqual({ rows: [], total: 0 });
        expect(await refusalOf(add())).toMatchObject({ key: "examCell.refuseLateAttendAgain", status: 409 });
      } finally {
        await db.programme.update({ where: { id: c.programmeId }, data: { maxYears: null } });
      }
      // Past its last day there is nothing to attend it for.
      expect(await myExams(c.ctx(who("order")))).not.toHaveProperty("attendAgain");
    });

    it("a draft form that holds it cannot be sent and loses it when prepared again; one already sent is decided as it was", async () => {
      const row = (studentMembershipId: string, status: string) => db.examForm.create({ data: { schoolId: c.id, sessionId: summer27, studentMembershipId, coursesJson: JSON.stringify([{ courseId: th, kind: "BACKLOG" }]), eligibilityJson: "{}", eligible: true, noDues: true, status, ...(status === "SUBMITTED" ? { submittedAt: new Date() } : {}) }, select: { id: true } });
      const draft = await row(s.asha, "DRAFT");
      const sent = await row(s.sent, "SUBMITTED");
      expect(await refusalOf(submitForm(c.ctx(who("asha")), draft.id))).toMatchObject({ key: "examCell.refuseFormAttendAgain", status: 409, vars: { courses: `ZCA${c.suffix}` } });
      await generateForms(c.ctx("ctrl"), summer27);
      expect(await papers(summer27, s.asha)).toEqual([]);
      expect(await papers(summer27, s.sent)).toEqual([[th, "BACKLOG"]]);
      expect(await decideForm(c.ctx("ctrl"), sent.id, { approve: true, waiveFee: false })).toMatchObject({ ok: true });
      await db.examForm.delete({ where: { id: sent.id } });
    });

    it("condoned afterwards, for the subject or the whole term, it is sat as an ordinary old paper; asked or below the floor it is not", async () => {
      const row = await condone(c, s.excused, c.term, c.o1, "ASKED");
      await generateForms(c.ctx("ctrl"), summer27);
      expect(await papers(summer27, s.excused)).toEqual([]);
      await db.attendanceCondonation.update({ where: { id: row.id }, data: { status: "PRINCIPAL_APPROVED" } });
      await generateForms(c.ctx("ctrl"), summer27);
      expect(await papers(summer27, s.excused)).toEqual([[th, "BACKLOG"]]);
      expect(await myExams(c.ctx(who("excused")))).not.toHaveProperty("attendAgain");
      // The whole term's.
      await condone(c, s.ill, c.term, null);
      expect(await addBacklog(c.ctx(who("ill")), { sessionId: summer27, courseId: th })).toMatchObject({ ok: true });
      // Excused in another subject alone: nothing lifted.
      await condone(c, s.gone, c.term, c.o2);
      expect(await refusalOf(addBacklog(c.ctx(who("gone")), { sessionId: summer27, courseId: th }))).toMatchObject({ key: "examCell.refuseAttendAgain" });
      await db.attendanceCondonation.deleteMany({ where: { schoolId: c.id, studentMembershipId: s.ill } });
      await db.examForm.deleteMany({ where: { sessionId: summer27 } });
    });

    it("a law student below the council's floor is excused by nobody, so the bar stands whatever was granted", async () => {
      await db.programme.update({ where: { id: c.programmeId }, data: { regulator: "BCI" } });
      try {
        await condone(c, s.late, c.term, c.o1);
        expect((await attendanceRows(c.id, c.term, { studentMembershipId: s.late })).find((r) => r.courseId === th)!.condoned).toBe(false);
        expect((await myExams(c.ctx(who("late")))).attendAgain).toMatchObject([{ courseId: th }]);
      } finally {
        await db.attendanceCondonation.deleteMany({ where: { schoolId: c.id, studentMembershipId: s.late } });
        await db.programme.update({ where: { id: c.programmeId }, data: { regulator: "UGC" } });
      }
    });

    it("a college that goes back to barring the whole form changes nothing for who is already barred", async () => {
      await db.academicsSettings.update({ where: { schoolId: c.id }, data: { shortageBars: "FORM" } });
      try {
        expect((await myExams(c.ctx(who("asha")))).attendAgain).toHaveLength(1);
        expect((await attendAgainList(c.office)).total).toBeGreaterThan(5);
      } finally {
        await db.academicsSettings.update({ where: { schoolId: c.id }, data: { shortageBars: "SUBJECT" } });
      }
    });

    it("the office, the principal and the exam cell read who has classes to attend again, and nobody else", async () => {
      const list = attendAgainListSchema.parse(await attendAgainList(c.office));
      expect(list.items.map((i) => i.studentMembershipId)).toContain(s.asha);
      expect(list.items.map((i) => i.studentMembershipId)).not.toEqual(expect.arrayContaining([s.hall]));
      for (const n of ["hall", "clear", "excused", "order"] as const) expect(list.items.some((i) => i.studentMembershipId === s[n])).toBe(false);
      expect(list.total).toBe(list.items.length);
      for (const ctx of [c.ctx("principal"), c.ctx("ctrl")]) expect((await attendAgainList(ctx)).total).toBe(list.total);
      for (const ctx of [c.teacher, c.ctx(who("asha"))]) await expect(attendAgainList(ctx)).rejects.toMatchObject({ name: "AccessError" });
      // Left the college, or completed: listed no more, and nothing breaks.
      await db.membership.update({ where: { id: s.gone }, data: { leftAt: new Date(), status: "INACTIVE" } });
      await seat(c, s.late, { status: "COMPLETED" });
      expect((await attendAgainList(c.office)).total).toBe(list.total - 2);
      expect((await registrationView(c.ctx(who("late")), {})).offerings).toEqual([]);
      await seat(c, s.late, { status: "ACTIVE" });
      // A page past the end answers the last.
      expect((await attendAgainList(c.office, { page: 9 })).page).toBe(1);
    });

    it("the page: the office sees where to open a class, the exam cell the list alone", async () => {
      const show = async (ctx: ActiveContext) => {
        session.ctx = ctx;
        return drawn(await RegistrationAdminPage({ searchParams: Promise.resolve({}) }));
      };
      const office = await show(c.office);
      expect(office).toContain("To attend again");
      expect(office).toContain("Not taught this term. To teach it, open a class under Offerings and load.");
      expect(office).toContain("Late registrations");
      const cell = await show(c.ctx("ctrl"));
      expect(cell).toContain("To attend again");
      expect(cell).not.toContain("Late registrations");
      expect(cell).not.toContain("Register on a student");
      await expect(show(c.teacher)).rejects.toThrow("not for FACULTY");
    }, 30_000);

    it("the exam cell's session is let through to that page, and to no other of the office's; a teacher's is not", async () => {
      const on = ["EXAMS", "ACADEMICS"];
      const page = "/admin/academics/registration";
      expect(modulePagePermitted("EXAM_CONTROLLER", page, on)).toBe(true);
      for (const other of ["/admin/academics", "/admin/academics/students", "/admin/people"]) expect(modulePagePermitted("EXAM_CONTROLLER", other, on)).toBe(false);
      for (const role of ["FACULTY", "HOD", "ACCOUNTS"] as const) expect(modulePagePermitted(role, page, [...on])).toBe(false);
      expect(await gateRequest(`GET ${page}`, { role: "EXAM_CONTROLLER", schoolId: c.id, membershipId: c.ctx("ctrl").membershipId })).toBe("pass");
    });
  });

  describe("in the next odd term, which teaches it to two divisions", () => {
    beforeAll(async () => {
      on("2027-07-05");
      for (const n of names) await seat(c, s[n], { semester: 3, yearOfStudy: 2, divisionId: own });
      // Division A's hour is free for her; division B's meets Fluids.
      thA = await offer(c, c.next, th, { divisionId: divA, at: [[1, 0]], practicalHours: 2 });
      thB = await offer(c, c.next, th, { divisionId: divB, at: [[2, 1]], capacity: 3 });
      fluidsClass = await offer(c, c.next, fluids, { divisionId: own, at: [[2, 1]] });
      designClass = await offer(c, c.next, design, { divisionId: own, at: [[3, 1]] });
      await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify({ ...JSON.parse((await db.scheme.findUniqueOrThrow({ where: { id: c.schemeId }, select: { passingRules: true } })).passingRules), minTermCredits: 16, maxTermCredits: 22 }) } });
    });

    it("both divisions' classes are offered under their own heading, core or not, and none is chosen for her", async () => {
      const view = registrationViewSchema.parse(await registrationView(c.ctx(who("asha")), {}));
      expect(view.offerings.filter((o) => o.again).map((o) => [o.offeringId, o.required, o.chosen, o.semester])).toEqual(expect.arrayContaining([[thA, false, false, 1], [thB, false, false, 1]]));
      expect(view.offerings.filter((o) => !o.again).map((o) => [o.offeringId, o.required])).toEqual(expect.arrayContaining([[fluidsClass, true], [designClass, true]]));
      expect(view.offerings).toHaveLength(4);
      expect(view.attendAgain).toMatchObject([{ courseId: th, thisTerm: "TAUGHT" }]);
      const html = await drawn(RegistrationForm({ t, view, action: async (before) => before }));
      expect(html).toContain("Classes to attend again");
      expect(html).toContain("Semester 1");
      // Who owes no class sees neither, nor a word of them.
      for (const n of ["hall", "clear", "excused"] as const) {
        const other = await registrationView(c.ctx(who(n)), {});
        expect(other.offerings.map((o) => o.offeringId).sort()).toEqual([fluidsClass, designClass].sort());
        expect(Object.keys(other)).not.toEqual(expect.arrayContaining(["againCredits"]));
        expect(await drawn(RegistrationForm({ t, view: other, action: async (before) => before }))).not.toContain("attend again");
      }
      expect(await refusalOf(saveRegistration(c.ctx(who("clear")), { termId: c.next, offeringIds: [thA] }))).toMatchObject({ key: "academics.refuseNotYourOffering" });
    });

    it("the same code in a newer scheme is another course, and is not offered to her", async () => {
      const scheme = await db.scheme.create({ data: { schoolId: c.id, programmeId: c.programmeId, name: "ZZ Again newer scheme", effectiveYear: 2027 }, select: { id: true } });
      const twin = await course(c, "ZCA", "ZZ Thermodynamics", 1, { schemeId: scheme.id });
      const id = await offer(c, c.next, twin, { divisionId: divA });
      expect((await registrationView(c.ctx(who("asha")), {})).offerings.map((o) => o.offeringId)).not.toContain(id);
      await db.courseOffering.delete({ where: { id } });
    });

    it("registered with nothing named, she has her own core courses alone", async () => {
      const view = await saveRegistration(c.ctx(who("asha")), { termId: c.next, offeringIds: [] });
      expect(chosen(view)).toEqual([fluidsClass, designClass].sort());
      expect(view.chosenCredits).toBe(22);
    });

    it("a class that meets one of her hours is refused, naming both", async () => {
      expect(await refusalOf(saveRegistration(c.ctx(who("asha")), { termId: c.next, offeringIds: [thB] }))).toMatchObject({ key: "academics.refuseClash", status: 409, vars: { a: expect.stringMatching(/^ZC[AF]/), b: expect.stringMatching(/^ZC[AF]/) } });
      expect(await refusalOf(saveRegistration(c.ctx(who("asha")), { termId: c.next, offeringIds: [thA, thB] }))).toMatchObject({ key: "academics.refuseSameCourseTwice" });
    });

    it("the other class is taken with a full term's credits, its own not counted among them", async () => {
      const view = await saveRegistration(c.ctx(who("asha")), { termId: c.next, offeringIds: [thA] });
      expect(chosen(view)).toEqual([thA, fluidsClass, designClass].sort());
      expect(view).toMatchObject({ chosenCredits: 22, againCredits: 4, maxCredits: 22, attendAgain: [{ thisTerm: "REGISTERED" }] });
      expect(await drawn(RegistrationForm({ t, view, action: async (before) => before }))).toContain("22 credits chosen; 16 to 22 allowed · 4 more for classes attended again");
      // Pressed twice: nothing more, and nothing lost.
      expect(chosen(await saveRegistration(c.ctx(who("asha")), { termId: c.next, offeringIds: [thA] }))).toEqual(chosen(view));
    });

    it("a full class is refused as any other", async () => {
      await db.courseOffering.update({ where: { id: thA }, data: { capacity: 1 } });
      expect(await refusalOf(saveRegistration(c.office, { termId: c.next, offeringIds: [thA], studentMembershipId: s.low }))).toMatchObject({ key: "academics.refuseFull", status: 409 });
      await db.courseOffering.update({ where: { id: thA }, data: { capacity: null } });
    });

    it("the office registers on the student's behalf from the list", async () => {
      expect((await attendAgainList(c.office)).items.find((i) => i.studentMembershipId === s.low)).toMatchObject({ thisTerm: "TAUGHT" });
      for (const n of ["low", "fails", "mover", "ill"] as const) await saveRegistration(c.office, { termId: c.next, offeringIds: [thA], studentMembershipId: s[n] });
      expect((await attendAgainList(c.office)).items.find((i) => i.studentMembershipId === s.low)).toMatchObject({ thisTerm: "REGISTERED" });
    });

    it("a term in which nothing of the student's own semester is taught asks no minimum of the class attended again", async () => {
      await seat(c, s.last, { semester: 5, yearOfStudy: 3, divisionId: null });
      const view = await registrationView(c.ctx(who("last")), {});
      expect(view.offerings.map((o) => [o.offeringId, o.again])).toEqual(expect.arrayContaining([[thA, true], [thB, true]]));
      expect(view.offerings).toHaveLength(2);
      expect(await saveRegistration(c.ctx(who("last")), { termId: c.next, offeringIds: [thB] })).toMatchObject({ chosenCredits: 0, againCredits: 4 });
    });

    it("division A's teacher has her on the roll, the lists and the college marks, and her week shows the class", async () => {
      const ids = await taught(c, thA, "2027-08-01", { [s.asha]: 8, [s.low]: 6, [s.fails]: 8, [s.ill]: 8 });
      expect((await lectureSheet(c.teacher, ids[0]!)).entries.map((e) => e.studentMembershipId)).toEqual(expect.arrayContaining([s.asha, s.low, s.fails]));
      expect((await internalSheet(c.teacher, thA)).students.map((r) => r.studentMembershipId)).toContain(s.asha);
      const week = await timetableFor({ schoolId: c.id, userId: c.user[who("asha")]!, membershipId: s.asha, role: "STUDENT", timeZone: "Asia/Kolkata" }, { termId: c.next });
      expect(week.cells.filter((x) => x.courseCode === `ZCA${c.suffix}`).map((x) => x.weekday)).toEqual([1]);
      // This class alone: last year's 60 per cent plays no part.
      expect((await attendanceRows(c.id, c.next, { studentMembershipId: s.asha })).find((r) => r.courseId === th)).toMatchObject({ held: 10, attended: 8, percent: 80 });
    });

    it("the office puts her in a lab batch of that division, unless the batch meets another of her hours; a re-split keeps her", async () => {
      await db.school.update({ where: { id: c.id }, data: { streamsJson: JSON.stringify(["ENGINEERING"]) } });
      const [y, z] = [await db.labBatch.create({ data: { schoolId: c.id, divisionId: divA, name: "A" }, select: { id: true } }), await db.labBatch.create({ data: { schoolId: c.id, divisionId: divA, name: "B" }, select: { id: true } })];
      for (const [labBatchId, weekday, p] of [[y.id, 4, 2], [z.id, 3, 1]] as const) await db.offeringSlot.create({ data: { schoolId: c.id, offeringId: thA, weekday, periodId: c.periods[p]!, kind: "LAB", labBatchId } });
      const before = (await labBatches(c.office, { divisionId: divA })).divisions[0]!;
      expect(before.students).toBe(0);
      expect(before.unbatched).toEqual(expect.arrayContaining([expect.objectContaining({ studentMembershipId: s.asha, again: true, rollNumber: null })]));
      // Batch B's practical is at the hour of Design.
      expect(await refusalOf(moveToLabBatch(c.office, z.id, [s.asha]))).toMatchObject({ key: "academics.refuseClash", status: 409 });
      await moveToLabBatch(c.office, y.id, [s.asha, s.mover]);
      expect(await refusalOf(moveToLabBatch(c.office, y.id, [s.clear]))).toMatchObject({ key: "streamRecords.refuseNotInDivision" });
      // One batch from now on: the hour of the batch that goes would fall to the whole division.
      await db.offeringSlot.deleteMany({ where: { offeringId: thA, labBatchId: z.id } });
      const after = await splitLabBatches(c.office, { divisionId: divA, size: 40 });
      expect(after.divisions[0]!.batches.find((b) => b.name === "A")!.members.map((m) => m.studentMembershipId)).toEqual(expect.arrayContaining([s.asha, s.mover]));
    });

    it("a change of division moves her own courses, and leaves the class attended again and its batch alone, unsaid", async () => {
      const other = await division(c, "OW2", 2);
      const fluids2 = await offer(c, c.next, fluids, { divisionId: other, at: [[2, 1]] });
      const design2 = await offer(c, c.next, design, { divisionId: other, at: [[3, 1]] });
      const saved = await saveSeat(c.office, { studentMembershipId: s.mover, programmeId: c.programmeId, schemeId: c.schemeId, entryYear: 2026, yearOfStudy: 2, semester: 3, divisionId: other, rollNumber: null, prn: null } as Parameters<typeof saveSeat>[1]);
      expect(saved.registrations!.carried.map((r) => r.courseCode).sort()).toEqual([`ZCF${c.suffix}`, `ZCG${c.suffix}`]);
      expect(saved.registrations).toMatchObject({ left: [], marksLeft: [] });
      const regs = await db.courseRegistration.findMany({ where: { studentMembershipId: s.mover, termId: c.next, status: "REGISTERED" }, select: { offeringId: true } });
      expect(regs.map((r) => r.offeringId).sort()).toEqual([thA, fluids2, design2].sort());
      expect(await db.labBatchMember.count({ where: { studentMembershipId: s.mover, untilKey: null, divisionId: divA } })).toBe(1);
    });
  });

  describe("at the examination of that term", () => {
    let session27 = "", materials = "";
    beforeAll(async () => {
      on("2027-12-01");
      // `last` went on to the second semester meanwhile, and sits this one paper alone.
      materials = await course(c, "ZCM", "ZZ Materials", 2);
      await db.courseRegistration.create({ data: { schoolId: c.id, termId: c.even, offeringId: await offer(c, c.even, materials), studentMembershipId: s.last, kind: "CORE" } });
      await taught(c, thB, "2027-08-01", { [s.last]: 9 });
      await taught(c, fluidsClass, "2027-09-01", Object.fromEntries([s.asha, s.low, s.fails, s.ill].map((x) => [x, 9])));
      await taught(c, designClass, "2027-09-15", Object.fromEntries([s.asha, s.low, s.fails, s.ill].map((x) => [x, 9])));
      for (const o of [fluidsClass, designClass]) await lock(c, c.next, o, 20, c.students);
      session27 = await taking(c, "ZZ Winter 2027", c.next);
      await generateForms(c.ctx("ctrl"), session27);
    }, 60_000);

    it("the form carries it once, as one of the term's own, at the term's rate and held to attendance", async () => {
      expect((await papers(session27, s.asha)).sort()).toEqual([[th, "REGULAR"], [fluids, "REGULAR"], [design, "REGULAR"]].sort());
      expect(await papers(session27, s.last)).toEqual([[th, "REGULAR"]]);
      await sendAll(c, session27, [who("asha"), who("low"), who("fails"), who("last")]);
      expect(await formOf(session27, s.asha)).toMatchObject({ status: "APPROVED", feePaise: 600 * RS });
      expect(await papers(session27, s.low)).toContainEqual([th, "REGULAR", "BARRED"]);
      expect(await formOf(session27, s.low)).toMatchObject({ feePaise: 400 * RS });
    });

    it("the college marks are the new class's: until it locks them there are none, whatever last year's were", async () => {
      await setSessionStatus(c.ctx("ctrl"), session27, "CONDUCT");
      expect((await marksSheet(c.ctx("ctrl"), session27, th)).rows.find((r) => r.studentMembershipId === s.asha)).toMatchObject({ internalMilli: null, internalLocked: false });
      for (const [x, m] of [[s.asha, 50], [s.fails, 5], [s.last, 50]] as const) await c.mark(session27, th, x, m * 1000);
      for (const x of [s.asha, s.low, s.fails]) for (const id of [fluids, design]) await c.mark(session27, id, x, 50_000);
      expect(await refusalOf(runResults(c.ctx("ctrl"), session27))).toMatchObject({ key: "examCell.refuseInternalsMissing" });
      await lock(c, c.next, thA, 25, [s.asha, s.low, s.fails, s.ill, s.mover]);
      await lock(c, c.next, thB, 25, [s.last]);
      expect((await marksSheet(c.ctx("ctrl"), session27, th)).rows.find((r) => r.studentMembershipId === s.asha)).toMatchObject({ internalMilli: 25_000, internalLocked: true });
      on("2028-01-20");
      const run = await runResults(c.ctx("ctrl"), session27);
      await publishRun(c.ctx("ctrl"), session27, run.id!);
      expect(await db.courseResult.findFirstOrThrow({ where: { runId: run.id!, studentMembershipId: s.asha, courseId: th }, select: { internalMilli: true, status: true } })).toEqual({ internalMilli: 25_000, status: "PASS" });
    });

    it("passed, the old paper closes; barred again, it stays open from its first day and is attended again a year later", async () => {
      expect(await oldPaper(s.asha, th)).toMatchObject({ status: "CLEARED" });
      expect(await myExams(c.ctx(who("asha")))).not.toHaveProperty("attendAgain");
      const low = (await oldPaper(s.low, th))!;
      expect(low).toMatchObject({ status: "OPEN", attempts: 0 });
      expect(low.firstFailedAt.toISOString().slice(0, 10)).toBe(firstDay);
      expect((await myExams(c.ctx(who("low")))).attendAgain).toMatchObject([{ courseId: th, barredTerm: "ZZ Again Odd 2027", percent: 60, thisTerm: "NOT_TAUGHT" }]);
    });

    it("the year's figures take nobody by it: she is of the second year, and one who sat nothing else is of none", async () => {
      const semesters = new Map([[th, 1], [optics, 1], [materials, 2], [fluids, 3], [design, 3]]);
      const years = await yearsOfStudy(c.id, [{ id: c.next, academicYear: "2027-28" }], semesters);
      expect([...years].map(([key, y]) => [key, y.appeared])).toEqual([["2027|2", 3]]);
      // The winter of the bar was their own first year, and is counted as it was.
      expect((await yearsOfStudy(c.id, [{ id: c.term, academicYear: "2026-27" }], semesters)).get("2026|1")).toMatchObject({ appeared: names.length });
    });

    it("the classes attended up to the limit and the form never sent: she sits it later as an old paper, and is not asked for the classes a third time", async () => {
      const card = async (n: "ill" | "mover") => (await myExams(c.ctx(who(n)))).attendAgain?.map((r) => [r.courseId, r.thisTerm]);
      // While the term runs she is still in the class, whatever the figure of the day.
      on("2027-11-30");
      expect(await card("ill")).toEqual([[th, "REGISTERED"]]);
      on("2028-01-20");
      expect(await formOf(session27, s.ill)).toMatchObject({ status: "DRAFT" });
      expect((await papers(session27, s.ill)).filter(([id]) => id === th)).toEqual([[th, "REGULAR"]]);
      expect(await card("ill")).toBeUndefined();
      // Registered on the class with no lecture marked for him, nothing says that he attended it.
      expect((await card("mover"))?.map(([id]) => id)).toEqual([th]);
      const repeat = await taking(c, "ZZ Repeat of the ill", c.next, "SUPPLEMENTARY");
      await generateForms(c.ctx("ctrl"), repeat);
      expect(await papers(repeat, s.ill)).toContainEqual([th, "BACKLOG"]);
      expect(await papers(repeat, s.mover)).not.toContainEqual([th, "BACKLOG"]);
      await db.examSession.delete({ where: { id: repeat } });
    });

    it("sat after its classes and failed in the hall, it is an ordinary old paper from then on", async () => {
      expect(await oldPaper(s.fails, th)).toMatchObject({ status: "OPEN", attempts: 1 });
      const repeat = await taking(c, "ZZ Repeat 2028", c.next, "SUPPLEMENTARY");
      await generateForms(c.ctx("ctrl"), repeat);
      expect(await papers(repeat, s.fails)).toEqual([[th, "BACKLOG"]]);
      expect(await papers(repeat, s.low)).toEqual([]);
      expect(await myExams(c.ctx(who("fails")))).not.toHaveProperty("attendAgain");
      on("2028-07-05");
      await offer(c, c.later, th, { divisionId: divA });
      for (const [n, again] of [["low", true], ["fails", false], ["ill", false]] as const) {
        const view = await registrationView(c.ctx(who(n)), { termId: c.later });
        expect(view.offerings.some((o) => o.again)).toBe(again);
      }
    });
  });
});

describe("who is not touched by it", () => {
  it("a college that bars the whole form sees no new word and no new field", async () => {
    on("2027-02-10");
    const c = await college("Whole", 1, "FORM");
    const html = await examsPage(await myExams(c.ctx("s1")));
    expect(html).not.toMatch(/attend again|attended again/i);
    const view = await registrationView(c.ctx("s1"), {});
    expect(view).not.toHaveProperty("attendAgain");
    expect(view).not.toHaveProperty("againCredits");
    session.ctx = c.office;
    const page = await drawn(await RegistrationAdminPage({ searchParams: Promise.resolve({}) }));
    expect(page).not.toMatch(/attend again/i);
    expect(page).toContain("Late registrations");
  }, 60_000);

  it("the day of the week the suite's hours stand on is a real one", () => {
    expect(weekdayOfKey("2027-08-02")).toBe(1);
  });
});
