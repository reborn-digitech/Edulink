/**
 * ONE MISSING MARK NO LONGER STOPS EVERYONE, AND A MISSED PAPER STAYS OPEN: the students set aside with a coded reason,
 * the papers of the term nobody was entered for by their student, and the days a result takes.
 *
 * Scratch ZZ colleges of this suite's own (tag "Result…"), removed afterwards. The day is fixed by hand.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { prerenderToNodeStream } from "react-dom/static";
(globalThis as { React?: typeof React }).React = React;
const session = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/exam-cell",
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
import { examCellHomeSchema, examMarksSheetSchema, examMissedPapersSchema, examResultsSchema, examWithheldSchema, examWithholdSchema, myExamsSchema } from "@edulink/contracts";
import ResultsPage from "@/app/(app)/exam-cell/sessions/[sessionId]/results/page";
import MarksPage from "@/app/(app)/exam-cell/sessions/[sessionId]/marks/page";
import { MyExamsView } from "@/components/exam-cell/mine";
import { ToastProvider } from "@/components/ui/toast";
import { addDaysToKey } from "@/lib/dates";
import { examCellHome, generateForms, setSessionStatus } from "@/lib/exam-cell";
import { registrationView } from "@/lib/academics-registration";
import { addBacklog, afterView, askRevaluation, myExams } from "@/lib/exam-cell-after";
import { enterMarks, marksSheet, publishRun, resultPartsCsv, resultsCsv, resultsView, runResults } from "@/lib/exam-cell-marks";
import { oldPapersOf } from "@/lib/exam-old-papers";
import { missedView, openMissedPapers, takeMissedBack } from "@/lib/exam-missed-papers";
import { remindResultDays, saveResultDelay } from "@/lib/exam-result-days";
import { holdResult, releaseResult, withheldView } from "@/lib/exam-withheld";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { JOBS, runJob } from "@/lib/jobs";
import { personExport, type Reader } from "@/lib/person-export";
import type { ActiveContext } from "@/lib/session";
import { db, makeCollege, refusalOf, type College, type Who } from "./ta-college-exam-cell-fixture";

const t = translator("en");
const made: College[] = [];
const on = (day: string) => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T06:00:00Z`) });
/** A run and what follows it are told apart by the clock, which stands still here. */
const later = () => vi.setSystemTime(Date.now() + 60_000);
/** A run worked out on the day fixed here: the database's own clock, which stamps the marks and the run, does not stand still. */
async function compute(ctx: ActiveContext, sessionId: string, reason?: string) {
  await db.examMark.updateMany({ where: { sessionId }, data: { createdAt: new Date(), updatedAt: new Date() } });
  const run = await runResults(ctx, sessionId, reason);
  await db.resultRun.update({ where: { id: run.id! }, data: { computedAt: new Date() } });
  return run;
}

const NAMES = ["sat", "unsent", "refused", "short", "held", "fails", "debarred", "barred", "case"] as const;
type Name = (typeof NAMES)[number];
type Mine = College & { s: Record<Name, string>; who: (n: Name) => Who; even: string };
/** A college with everybody registered for both courses of the first term, and a second term. */
async function college(tag: string): Promise<Mine> {
  const c = await makeCollege(`Result${tag}`, { students: NAMES.length });
  made.push(c);
  await db.school.update({ where: { id: c.id }, data: { name: `ZZ Gap result ${tag} ${c.stamp}` } });
  for (const st of c.students) for (const offeringId of [c.o1, c.o2]) await db.courseRegistration.create({ data: { schoolId: c.id, termId: c.term, offeringId, studentMembershipId: st, kind: "CORE" } });
  const even = (await db.academicTerm.create({ data: { schoolId: c.id, name: `ZZ Result Even ${c.stamp}`, academicYear: "2026-27", startsOn: "2027-01-01", endsOn: "2027-05-31", registrationOpensOn: "2027-01-01", registrationClosesOn: "2027-01-20" }, select: { id: true } })).id;
  await db.academicYear.create({ data: { schoolId: c.id, name: "ZZ 2026-27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true } });
  return { ...c, even, s: Object.fromEntries(NAMES.map((n, i) => [n, c.students[i]!])) as Record<Name, string>, who: (n) => `s${NAMES.indexOf(n) + 1}` as Who };
}
const oldPapers = async (c: Mine, n: Name) =>
  (await db.backlog.findMany({ where: { studentMembershipId: c.s[n] }, orderBy: { courseId: "asc" } })).map((b) => ({ courseId: b.courseId, status: b.status, attempts: b.attempts, missed: (JSON.parse(b.missedJson ?? "[]") as { sessionId: string; reason: string; percent: number | null; threshold: number | null; on: string }[]) }));
const heard = async (c: Mine, n: Name | "ctrl" | "principal") => (await db.notification.findMany({ where: { schoolId: c.id, userId: c.user[n === "ctrl" || n === "principal" ? n : c.who(n)]! }, orderBy: { createdAt: "asc" }, select: { title: true, body: true, titleKey: true } })).map((x) => x.titleKey);
const lastWords = (c: Mine, n: Name) => db.notification.findFirst({ where: { schoolId: c.id, userId: c.user[c.who(n)]! }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { title: true, body: true, titleKey: true } });
const drawn = async (view: React.ReactNode): Promise<string> => {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, view)));
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8").replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
};
const page = async (view: typeof ResultsPage, ctx: ActiveContext, sessionId: string, search: Record<string, string> = {}) => {
  session.ctx = ctx;
  return drawn(await view({ params: Promise.resolve({ sessionId }), searchParams: Promise.resolve(search) }));
};
const mine = async (c: Mine, n: Name) => myExamsSchema.parse(await myExams(c.ctx(c.who(n))));
const paper = (c: Mine, sessionId: string, courseId: string, at: string) => db.examSchedule.create({ data: { schoolId: c.id, sessionId, courseId, courseCode: "ZZ", courseName: "ZZ", at: new Date(at) }, select: { id: true } });

afterAll(async () => {
  vi.useRealTimers();
  for (const c of made) await c.drop();
  await db.$disconnect();
}, 120_000);

describe("one student set aside, and the papers nobody was entered for", () => {
  let c: Mine;
  let winter = "";
  const ctrl = () => c.ctx("ctrl");

  beforeAll(async () => {
    on("2026-11-01");
    c = await college("Main");
    // `short` attended six of ten lectures of the first course; its whole form was kept back, as most colleges do.
    for (const [offeringId, of10] of [[c.o1, 6], [c.o2, 9]] as const)
      for (let i = 0; i < 10; i += 1) {
        const l = await db.lecture.create({ data: { schoolId: c.id, offeringId, dateKey: addDaysToKey("2026-08-01", i), startMinute: offeringId === c.o1 ? 600 : 700, endMinute: offeringId === c.o1 ? 650 : 750, kind: "LECTURE" }, select: { id: true } });
        await db.lectureAttendance.create({ data: { schoolId: c.id, lectureId: l.id, studentMembershipId: c.s.short, status: i < of10 ? "PRESENT" : "ABSENT", markedByMembershipId: c.member["ctrl:EXAM_CONTROLLER"]! } });
      }
    // `debarred` is kept from the next session by a case of an earlier one.
    const before = await c.session("ZZ Summer repeat", { kind: "SUPPLEMENTARY", status: "CLOSED", students: [c.s.debarred], courses: [] });
    const old = await paper(c, before, c.c1, "2026-06-10T05:00:00Z");
    await db.malpractice.create({ data: { schoolId: c.id, sessionId: before, scheduleId: old.id, studentMembershipId: c.s.debarred, note: "ZZ", reportedByUserId: c.user.ctrl!, decision: "DEBAR_NEXT", decidedAt: new Date() } });
    later();
    winter = await c.session("ZZ Winter", { students: [c.s.sat, c.s.held, c.s.fails, c.s.case] });
    const one = await paper(c, winter, c.c1, "2026-11-05T05:00:00Z");
    // Half past one at night in the college's own zone is still the day before by Greenwich.
    await paper(c, winter, c.c2, "2026-11-09T20:00:00Z");
    const form = (n: Name, status: string, courses: object[]) => db.examForm.create({ data: { schoolId: c.id, sessionId: winter, studentMembershipId: c.s[n], coursesJson: JSON.stringify(courses), eligibilityJson: "{}", status, refusalReason: status === "REFUSED" ? "ZZ" : null } });
    const both = [c.c1, c.c2].map((courseId) => ({ courseId, kind: "REGULAR" }));
    await form("unsent", "DRAFT", both);
    await form("refused", "REFUSED", both);
    // The university left the first course off this one's form for attendance; publishRun reads it from the form.
    await form("barred", "APPROVED", [{ ...both[0], mark: "BARRED" }, both[1]!]);
    for (const n of ["sat", "fails", "case"] as const) for (const k of [c.c1, c.c2]) await c.mark(winter, k, c.s[n], n === "fails" && k === c.c2 ? 5000 : 50_000);
    await c.mark(winter, c.c2, c.s.barred, 50_000);
    await c.mark(winter, c.c1, c.s.held, 50_000);
    await db.malpractice.create({ data: { schoolId: c.id, sessionId: winter, scheduleId: one.id, studentMembershipId: c.s.case, note: "ZZ", reportedByUserId: c.user.ctrl! } });
    on("2026-12-01");
  }, 120_000);

  it("one missing mark and one open case stop the run until those two students are set aside with a reason", async () => {
    expect(await refusalOf(runResults(ctrl(), winter))).toMatchObject({ key: "examCell.refuseMalpracticeUndecided", status: 409 });
    await holdResult(ctrl(), winter, { studentMembershipId: c.s.case, reason: "UNFAIR_MEANS_OPEN" });
    expect(await refusalOf(runResults(ctrl(), winter))).toMatchObject({ key: "examCell.refuseMarksPending", vars: { count: 1 } });
    // The page puts whoever the run waits for first, with the course.
    const view = examWithheldSchema.parse(await withheldView(ctrl(), winter));
    expect(view.others[0]).toMatchObject({ studentMembershipId: c.s.held, waiting: [`ZCB${c.suffix}`] });
    expect(await page(ResultsPage, ctrl(), winter)).toContain(`(waits for marks: ZCB${c.suffix})`);
    await holdResult(ctrl(), winter, { studentMembershipId: c.s.held, reason: "MARK_MISSING", note: "ZZ bundle 4" });
    later();
    const run = await compute(ctrl(), winter);
    expect(run.count).toBe(3);
    const results = examResultsSchema.parse(await resultsView(ctrl(), winter));
    expect(results.rows.map((r) => r.studentMembershipId).sort()).toEqual([c.s.sat, c.s.fails, c.s.barred].sort());
    expect(results.heldBack).toMatchObject([{ studentMembershipId: c.s.held, reason: "MARK_MISSING", released: false }, { studentMembershipId: c.s.case, reason: "UNFAIR_MEANS_OPEN" }]);
    // The student not in it is a line of the university's file, not missing without a word.
    expect((await resultsCsv(ctrl(), winter)).csv.split("\n").filter((l) => l.includes(",WITHHELD,"))).toHaveLength(2);
    expect((await resultPartsCsv(ctrl(), winter)).csv.split("\n").filter((l) => l.endsWith(",WITHHELD"))).toHaveLength(2);
  });

  it("dues are no reason, only the controller sets aside, and a second press is the same holding", async () => {
    expect(examWithholdSchema.safeParse({ studentMembershipId: c.s.held, reason: "DUES" }).success).toBe(false);
    for (const who of ["principal", c.who("sat")] as Who[]) expect(await refusalOf(holdResult(c.ctx(who), winter, { studentMembershipId: c.s.held, reason: "BOOK_LOST" }))).toBeTruthy();
    expect(await refusalOf(holdResult(ctrl(), winter, { studentMembershipId: c.s.unsent, reason: "BOOK_LOST" }))).toMatchObject({ key: "examCell.refuseHoldNotEntered" });
    await Promise.all([1, 2].map(() => holdResult(ctrl(), winter, { studentMembershipId: c.s.held, reason: "MARK_MISSING", note: "ZZ bundle 4" })));
    expect(await db.examWithheld.count({ where: { sessionId: winter, studentMembershipId: c.s.held } })).toBe(1);
    const logged = await db.auditLog.findMany({ where: { schoolId: c.id, action: "exam.result.hold" } });
    expect(logged).toHaveLength(2);
    expect(JSON.stringify(logged)).not.toContain("bundle");
  });

  it("a draft worked out before somebody was released is not published", async () => {
    const draft = (await resultsView(ctrl(), winter)).run!;
    later();
    await releaseResult(ctrl(), winter, { studentMembershipId: c.s.held });
    expect(await refusalOf(publishRun(ctrl(), winter, draft.id))).toMatchObject({ key: "examCell.refuseRunStale" });
    await holdResult(ctrl(), winter, { studentMembershipId: c.s.held, reason: "MARK_MISSING", note: "ZZ bundle 4" });
    expect(await refusalOf(publishRun(ctrl(), winter, draft.id))).toMatchObject({ key: "examCell.refuseRunStale" });
  });

  it("the first publication opens each paper a student was not entered for, no attempt used, with why", async () => {
    expect(examMissedPapersSchema.parse(await missedView(ctrl(), winter))).toMatchObject({ published: false, waiting: { papers: 8, students: 4 }, total: 0 });
    expect(await refusalOf(openMissedPapers(ctrl(), winter))).toMatchObject({ key: "examCell.refuseMissedUnpublished" });
    // An old paper of an earlier failure keeps its attempts and its first day, and gains the entry.
    await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: c.s.unsent, courseId: c.c1, firstFailedSessionId: winter, firstFailedAt: new Date("2025-01-01T00:00:00Z"), attempts: 2, lastSessionId: null } });
    later();
    const run = await compute(ctrl(), winter);
    later();
    await publishRun(ctrl(), winter, run.id!);
    const entry = (reason: string, percent: number | null = null) => [{ sessionId: winter, reason, percent, threshold: percent === null ? null : 75, on: "2026-12-01" }];
    const by = (a: { courseId: string }, b: { courseId: string }) => a.courseId.localeCompare(b.courseId);
    const open = (courseId: string, missed: object[], attempts = 0) => ({ courseId, status: "OPEN", attempts, missed });
    expect(await oldPapers(c, "unsent")).toEqual([open(c.c1, entry("NOT_SENT"), 2), open(c.c2, entry("NOT_SENT"))].sort(by));
    expect(await oldPapers(c, "refused")).toEqual([open(c.c1, entry("REFUSED")), open(c.c2, entry("REFUSED"))].sort(by));
    expect(await oldPapers(c, "short")).toEqual([open(c.c1, entry("SHORT", 60)), open(c.c2, entry("NOT_SENT"))].sort(by));
    expect(await oldPapers(c, "debarred")).toEqual([open(c.c1, entry("DEBARRED")), open(c.c2, entry("DEBARRED"))].sort(by));
    expect(await oldPapers(c, "fails")).toEqual([open(c.c2, [], 1)]);
    // Opened from the form, as before; and nothing for whoever is held back.
    expect(await oldPapers(c, "barred")).toEqual([open(c.c1, [])]);
    for (const n of ["sat", "held", "case"] as const) expect(await oldPapers(c, n)).toEqual([]);
    expect((await db.backlog.findUnique({ where: { studentMembershipId_courseId: { studentMembershipId: c.s.unsent, courseId: c.c1 } } }))!.firstFailedAt.toISOString()).toBe("2025-01-01T00:00:00.000Z");
  });

  it("each is told once what is open and, for short attendance, that the classes come first", async () => {
    expect(await heard(c, "unsent")).toEqual(["examCell.notifyMissedOne"]);
    expect((await heard(c, "short")).sort()).toEqual(["examCell.notifyMissedOne", "examCell.notifyMissedShort"]);
    expect(await heard(c, "held")).toEqual(["examCell.notifyHeld"]);
    const told = await db.notification.findFirstOrThrow({ where: { schoolId: c.id, userId: c.user[c.who("held")]! } });
    expect(`${told.title} ${told.body}`).not.toContain("bundle");
    const again = await openMissedPapers(ctrl(), winter);
    expect(again.count).toBe(0);
    expect(await heard(c, "unsent")).toHaveLength(1);
  });

  it("the student reads why on their page, in the export too, and not the exam cell's note", async () => {
    const held = await mine(c, "held");
    expect(held.heldBack).toEqual([{ sessionId: winter, sessionName: expect.stringContaining("ZZ Winter"), reason: "MARK_MISSING", released: false }]);
    expect(held.results).toEqual([]);
    const html = await drawn(MyExamsView({ data: held, t, locale: "en", back: "/student/exams", title: "ZZ" }));
    expect(html).toContain("this result is held back. Reason: an examination mark is still to come.");
    expect(html).not.toContain("bundle");
    expect((await mine(c, "sat")).heldBack).toBeUndefined();
    const missed = (await mine(c, "unsent")).backlogs.find((b) => b.courseId === c.c2)!;
    expect(missed).toMatchObject({ attempts: 0, missed: { reason: "NOT_SENT" } });
    expect(await drawn(MyExamsView({ data: await mine(c, "unsent"), t, locale: "en", back: "/student/exams", title: "ZZ" }))).toMatch(/not entered in ZZ Winter \d+: exam form not sent/);
    const file = (await personExport(c.ctx(c.who("held")) as Reader)).document as unknown as { examsToCome?: { heldBack: unknown[] } };
    expect(file.examsToCome?.heldBack).toEqual(held.heldBack);
  });

  it("a guardian reads that the result is held back, without the reason, and attendance under its own grant alone", async () => {
    const u = await db.user.create({ data: { name: "ZZ Gap result parent", email: `zz-gap-result-parent-${c.stamp}@test.invalid` }, select: { id: true } });
    const parent = { ...c.ctx(c.who("held")), role: "PARENT", membershipId: null, schoolId: null, user: { ...c.ctx("ctrl").user, id: u.id } } as unknown as ActiveContext;
    for (const n of ["held", "short"] as const) {
      await db.user.update({ where: { id: c.user[c.who(n)]! }, data: { isMinor: false, birthdate: new Date("2004-01-01T00:00:00Z") } });
      const link = await db.guardianship.create({ data: { parentUserId: u.id, studentMembershipId: c.s[n], studentSchoolId: c.id, relation: "PARENT", status: "ACTIVE" }, select: { id: true } });
      await db.studentConsent.create({ data: { schoolId: c.id, studentMembershipId: c.s[n], guardianshipId: link.id, grant: "RESULTS" } });
    }
    expect((await myExams(parent, c.s.held)).heldBack).toMatchObject([{ sessionId: winter, reason: null, released: false }]);
    // That a paper is open, and since which examination: never why, so that no reason left out gives another away.
    const read = async (n: Name) => (await myExams(parent, c.s[n])).backlogs.map((b) => b.missed);
    const bare = { sessionName: expect.stringContaining("ZZ Winter") };
    expect(await read("short")).toEqual([bare, bare]);
    await db.studentConsent.create({ data: { schoolId: c.id, studentMembershipId: c.s.short, guardianshipId: (await db.guardianship.findFirstOrThrow({ where: { parentUserId: u.id, studentMembershipId: c.s.short } })).id, grant: "ATTENDANCE" } });
    expect(await read("short")).toEqual([bare, bare]);
    // A minor's guardian, whose child was debarred: the door, the page and the export.
    await db.user.update({ where: { id: c.user[c.who("debarred")]! }, data: { isMinor: true, birthdate: new Date("2010-01-01T00:00:00Z") } });
    await db.guardianship.create({ data: { parentUserId: u.id, studentMembershipId: c.s.debarred, studentSchoolId: c.id, relation: "PARENT", status: "ACTIVE" } });
    expect(await read("debarred")).toEqual([bare, bare]);
    const html = await drawn(MyExamsView({ data: myExamsSchema.parse(await myExams(parent, c.s.debarred)), t, locale: "en", back: "/parent/results", title: "ZZ" }));
    expect(html).toMatch(/not entered in ZZ Winter \d+</);
    expect(html).not.toContain("debarred for unfair means");
    const file = JSON.stringify(await personExport(parent as Reader, c.s.debarred));
    expect(file).toContain("examsToCome");
    expect(file).not.toContain("DEBARRED");
    // The student reads it as before.
    expect((await mine(c, "debarred")).backlogs.map((b) => b.missed!.reason)).toEqual(["DEBARRED", "DEBARRED"]);
  });

  it("a missed paper goes on a later form; one missed for attendance waits for its classes", async () => {
    const summer = (await db.examSession.create({ data: { schoolId: c.id, name: `ZZ Even repeat ${c.stamp}`, kind: "SUPPLEMENTARY", termId: c.even, status: "FORMS" }, select: { id: true } })).id;
    on("2027-02-01");
    await generateForms(ctrl(), summer);
    const on27 = async (n: Name) => (JSON.parse((await db.examForm.findUnique({ where: { sessionId_studentMembershipId: { sessionId: summer, studentMembershipId: c.s[n] } } }))?.coursesJson ?? "[]") as { courseId: string }[]).map((x) => x.courseId).sort();
    expect(await on27("unsent")).toEqual([c.c1, c.c2].sort());
    expect(await on27("short")).toEqual([c.c2]);
    expect(await refusalOf(addBacklog(c.ctx(c.who("short")), { sessionId: summer, courseId: c.c1 }))).toMatchObject({ key: "examCell.refuseAttendAgain" });
    expect((await mine(c, "short")).attendAgain).toMatchObject([{ courseId: c.c1, percent: 60, threshold: 75 }]);
    on("2026-12-02");
  });

  it("only the student held back is still typed after the publication, by two people", async () => {
    const sheet = examMarksSheetSchema.parse(await marksSheet(ctrl(), winter, c.c2));
    expect(sheet.canEnter).toBe(false);
    expect(sheet.rows.filter((r) => r.open).map((r) => r.studentMembershipId).sort()).toEqual([c.s.held, c.s.case].sort());
    const html = await page(MarksPage as never, ctrl(), winter, { course: c.c2 });
    expect(html).toContain(`name="marks_${c.s.held}"`);
    expect(html).not.toContain(`name="marks_${c.s.sat}"`);
    const type = (who: Who, student: string) => enterMarks(c.ctx(who), winter, { courseId: c.c2, entries: [{ studentMembershipId: student, marks: 41, absent: false }] });
    expect(await refusalOf(type("ctrl", c.s.sat))).toMatchObject({ key: "examCell.refusePublishedUseCorrection" });
    await type("ctrl", c.s.held);
    await type("ctrl2", c.s.held);
  });

  it("the result released follows in a corrected run that the principal publishes, and its own days begin then", async () => {
    expect(await refusalOf(holdResult(ctrl(), winter, { studentMembershipId: c.s.sat, reason: "RECORD_CHECK" }))).toMatchObject({ key: "examCell.refuseHoldOut" });
    on("2026-12-20");
    // Somebody whose paper of the term was missed as well: it opens with their result, not before.
    await db.examForm.update({ where: { sessionId_studentMembershipId: { sessionId: winter, studentMembershipId: c.s.held } }, data: { coursesJson: JSON.stringify([{ courseId: c.c2, kind: "REGULAR" }]) } });
    await releaseResult(c.ctx("dual", "EXAM_CONTROLLER"), winter, { studentMembershipId: c.s.held });
    expect((await mine(c, "held")).heldBack).toMatchObject([{ released: true, reason: null }]);
    later();
    const run = await compute(ctrl(), winter, "ZZ the mark came");
    later();
    expect(await refusalOf(publishRun(ctrl(), winter, run.id!))).toMatchObject({ key: "examCell.refuseRepublishPrincipal" });
    // Whoever released it is not the second signatory.
    expect(await refusalOf(publishRun(c.ctx("dual", "PRINCIPAL"), winter, run.id!))).toMatchObject({ key: "collegeDesks.refuseOwnAsk" });
    await publishRun(c.ctx("principal"), winter, run.id!);
    const now = await mine(c, "held");
    expect(now.heldBack).toBeUndefined();
    expect(now.results).toMatchObject([{ sessionId: winter, revaluationOpenUntil: expect.stringMatching(/^2027-01/) }]);
    // Its limit counts from the day the session's results first came out.
    expect(await oldPapers(c, "held")).toMatchObject([{ courseId: c.c1, attempts: 0, missed: [{ reason: "NOT_SENT", on: "2026-12-01" }] }]);
    // The others' window has not moved with the corrected run.
    expect((await mine(c, "sat")).results[0]!.revaluationOpenUntil).toBeNull();
    expect((await askRevaluation(c.ctx(c.who("held")), { sessionId: winter, courseId: c.c2, kind: "PHOTOCOPY" })).ok).toBe(true);
    // The other one stands, and is still left out.
    expect((await resultsView(ctrl(), winter)).heldBack).toMatchObject([{ studentMembershipId: c.s.case }]);
  });

  it("a paper opened by mistake is taken back, but not once a form sent carries it", async () => {
    expect(await page(ResultsPage, ctrl(), winter)).toMatch(/Take back ZCB\w+ of ZZ TACEC s3/);
    expect((await takeMissedBack(ctrl(), winter, { studentMembershipId: c.s.refused, courseId: c.c2 })).count).toBe(1);
    expect((await oldPapers(c, "refused")).map((b) => b.courseId)).toEqual([c.c1]);
    expect(await lastWords(c, "refused")).toMatchObject({ titleKey: "examCell.notifyMissedBack", body: expect.stringContaining("You need not enter for it.") });
    expect((await takeMissedBack(ctrl(), winter, { studentMembershipId: c.s.refused, courseId: c.c2 })).count).toBe(0);
    // One of an earlier failure stays, with its attempts.
    await takeMissedBack(ctrl(), winter, { studentMembershipId: c.s.unsent, courseId: c.c1 });
    expect((await oldPapers(c, "unsent")).find((b) => b.courseId === c.c1)).toMatchObject({ attempts: 2, missed: [] });
    expect(await lastWords(c, "unsent")).toMatchObject({ titleKey: "examCell.notifyMissedStands", body: expect.stringContaining("still stands from an earlier examination") });
    await db.examForm.updateMany({ where: { schoolId: c.id, studentMembershipId: c.s.debarred, session: { termId: c.even } }, data: { status: "SUBMITTED" } });
    expect(await refusalOf(takeMissedBack(ctrl(), winter, { studentMembershipId: c.s.debarred, courseId: c.c1 }))).toMatchObject({ key: "examCell.refuseMissedBack" });
  });
});

describe("the college's own marks missing for one student", () => {
  it("the page puts that student first, the others' results come out, and the held one follows once the class is locked", async () => {
    on("2026-12-01");
    const c = await college("Inside");
    const ctrl = c.ctx("ctrl");
    const winter = await c.session("ZZ Winter", { students: [c.s.sat, c.s.held] });
    for (const n of ["sat", "held"] as const) for (const k of [c.c1, c.c2]) await c.mark(winter, k, c.s[n], 50_000);
    const lock = await db.internalLock.findUniqueOrThrow({ where: { offeringId: c.o2 } });
    await db.internalLock.update({ where: { id: lock.id }, data: { totalsJson: JSON.stringify((JSON.parse(lock.totalsJson) as { studentMembershipId: string }[]).filter((x) => x.studentMembershipId !== c.s.held)) } });
    expect(await refusalOf(runResults(ctrl, winter))).toMatchObject({ key: "examCell.refuseInternalsMissing", vars: { count: 1 } });
    const { others } = await withheldView(ctrl, winter);
    expect(others.map((o) => [o.studentMembershipId, o.waiting])).toEqual([[c.s.held, [`ZCB${c.suffix}`]], [c.s.sat, []]]);
    await holdResult(ctrl, winter, { studentMembershipId: c.s.held, reason: "INTERNAL_MISSING" });
    later();
    const run = await compute(ctrl, winter);
    later();
    expect((await publishRun(ctrl, winter, run.id!)).count).toBe(1);
    on("2026-12-10");
    await db.internalLock.update({ where: { id: lock.id }, data: { totalsJson: lock.totalsJson, lockedAt: new Date() } });
    await releaseResult(ctrl, winter, { studentMembershipId: c.s.held });
    later();
    const second = await compute(ctrl, winter, "ZZ the class is locked");
    later();
    expect((await publishRun(c.ctx("principal"), winter, second.id!)).count).toBe(2);
    expect((await mine(c, "held")).results[0]!.result.courses.map((x) => x.internalMilli)).toEqual([20_000, 20_000]);
  }, 60_000);

  it("another college's controller reaches none of it, and nothing is called missed while the forms are taken", async () => {
    on("2026-12-01");
    const [c, other] = [await college("Mine"), await makeCollege("ResultOther", { students: 1 })];
    made.push(other);
    const winter = await c.session("ZZ Winter", { status: "FORMS", students: [c.s.sat] });
    const them = other.ctx("ctrl");
    const one = { studentMembershipId: c.s.sat, courseId: c.c1 };
    for (const call of [() => withheldView(them, winter), () => holdResult(them, winter, { ...one, reason: "BOOK_LOST" }), () => releaseResult(them, winter, one), () => missedView(them, winter), () => openMissedPapers(them, winter), () => takeMissedBack(them, winter, one), () => saveResultDelay(them, winter, "ZZ")])
      expect(await refusalOf(call())).toMatchObject({ key: "access.thatContentNoLongerExists" });
    expect(await page(ResultsPage, c.ctx("ctrl"), winter)).not.toContain(t("examCell.missedTitle"));
    await db.examSession.update({ where: { id: winter }, data: { status: "CONDUCT" } });
    expect(await page(ResultsPage, c.ctx("ctrl"), winter)).toContain(t("examCell.missedTitle"));
  }, 60_000);
});

describe("a case opened after the draft was worked out", () => {
  it("stops the publication until it is decided or its student is set aside", async () => {
    on("2026-12-01");
    const c = await college("Case");
    const at = await c.session("ZZ Case", { students: [c.s.sat, c.s.case] });
    const sheet = await paper(c, at, c.c1, "2026-11-05T05:00:00Z");
    for (const n of ["sat", "case"] as const) for (const k of [c.c1, c.c2]) await c.mark(at, k, c.s[n], 50_000);
    const draft = await compute(c.ctx("ctrl"), at);
    later();
    await db.malpractice.create({ data: { schoolId: c.id, sessionId: at, scheduleId: sheet.id, studentMembershipId: c.s.case, note: "ZZ", reportedByUserId: c.user.ctrl! } });
    expect(await refusalOf(publishRun(c.ctx("ctrl"), at, draft.id!))).toMatchObject({ key: "examCell.refuseMalpracticeUndecided", status: 409, vars: { count: 1 } });
    expect(await db.resultRun.count({ where: { sessionId: at, status: "PUBLISHED" } })).toBe(0);
    expect(await heard(c, "case")).toEqual([]);
    // Set aside, the student is in no run, and the other's result goes out while the case still waits.
    await holdResult(c.ctx("ctrl"), at, { studentMembershipId: c.s.case, reason: "UNFAIR_MEANS_OPEN" });
    later();
    const next = await compute(c.ctx("ctrl"), at);
    later();
    expect(await publishRun(c.ctx("ctrl"), at, next.id!)).toMatchObject({ ok: true, count: 1 });
  });
});

describe("which papers count as missed", () => {
  it("the button opens those of a session published before, and another year's session of the term opens nothing of them", async () => {
    on("2026-12-01");
    const c = await college("Before");
    const ctrl = c.ctx("ctrl");
    const first = await c.session("ZZ First year", { students: [c.s.sat], courses: [{ courseId: c.c1, kind: "REGULAR" }] });
    const second = await c.session("ZZ Second year", { students: [c.s.fails], courses: [{ courseId: c.c2, kind: "REGULAR" }] });
    await c.mark(first, c.c1, c.s.sat, 50_000);
    await db.studentProgramme.updateMany({ where: { studentMembershipId: c.s.debarred }, data: { status: "EXITED" } });
    // The paper on the other session's form is that session's, and one who left has none.
    const papers = await missedView(ctrl, first);
    expect(papers.waiting).toEqual({ papers: 7, students: 7 });
    later();
    const run = await compute(ctrl, first);
    later();
    await publishRun(ctrl, first, run.id!);
    expect(await db.backlog.count({ where: { schoolId: c.id, courseId: c.c2 } })).toBe(0);
    // As a session published before this was built stands: out, with nothing opened.
    await db.backlog.deleteMany({ where: { schoolId: c.id } });
    expect(await page(ResultsPage, ctrl, first)).toContain("Not opened yet: papers 7, students 7.");
    const pressed = await Promise.all([openMissedPapers(ctrl, first), openMissedPapers(ctrl, first)]);
    expect(pressed.map((p) => p.count).sort()).toEqual([0, 7]);
    expect(await db.backlog.count({ where: { schoolId: c.id, courseId: c.c1, attempts: 0 } })).toBe(7);
    expect(await refusalOf(openMissedPapers(c.ctx("principal"), first))).toBeTruthy();
    expect(second).toBeTruthy();
  }, 60_000);
});

describe("the last day of an old paper", () => {
  let c: Mine;
  it("is counted from the college's own day the result came out on, for the office, the student and the form", async () => {
    c = await college("Night");
    // Four minutes to four in the morning of 24 December in India, and still the 23rd by Greenwich.
    const night = new Date("2026-12-23T22:26:00.000Z");
    const session = await c.session("ZZ Night", { status: "PUBLISHED" });
    for (const n of ["unsent", "short"] as const) await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: c.s[n], courseId: c.c1, firstFailedSessionId: session, firstFailedAt: night } });
    const last = async (n: Name) => (await mine(c, n)).backlogs.map((b) => b.lastDay);
    expect(await last("unsent")).toEqual(["2033-12-24"]);
    expect((await afterView(c.ctx("ctrl"))).backlogs.map((b) => b.lastDay)).toEqual(["2033-12-24", "2033-12-24"]);
    // On that day the paper is still to be sat, on the next it is not.
    const paper = { studentMembershipId: c.s.unsent, courseId: c.c1, firstFailedAt: night };
    const lapsedOn = async (day: string) => [...(await oldPapersOf(c.id, [paper], day)).values()].map((p) => p.lapsed);
    expect([await lapsedOn("2033-12-24"), await lapsedOn("2033-12-25")]).toEqual([[false], [true]]);
    // West of Greenwich the same instant is of the day before.
    await db.school.update({ where: { id: c.id }, data: { timezone: "America/New_York" } });
    expect(await last("unsent")).toEqual(["2033-12-23"]);
  });

  it("holds for a course registered for again: on that last day its classes may still be taken", async () => {
    await db.school.update({ where: { id: c.id }, data: { timezone: "Asia/Kolkata" } });
    const old = await db.backlog.findFirstOrThrow({ where: { studentMembershipId: c.s.short, courseId: c.c1 } });
    await db.backlog.update({ where: { id: old.id }, data: { missedJson: JSON.stringify([{ sessionId: old.firstFailedSessionId, reason: "SHORT", percent: 60, threshold: 75, on: "2026-12-24" }]) } });
    const term = (await db.academicTerm.create({ data: { schoolId: c.id, name: `ZZ Result Far ${c.stamp}`, academicYear: "2033-34", startsOn: "2033-07-01", endsOn: "2034-05-31", registrationOpensOn: "2033-07-01", registrationClosesOn: "2034-05-01" }, select: { id: true } })).id;
    await db.studentProgramme.updateMany({ where: { studentMembershipId: c.s.short }, data: { semester: 5, yearOfStudy: 3 } });
    await db.courseOffering.create({ data: { schoolId: c.id, termId: term, courseId: c.c1 } });
    const offered = async (day: string) => {
      on(day);
      return (await registrationView(c.ctx(c.who("short")), {})).offerings.map((o) => o.again);
    };
    expect(await offered("2033-12-24")).toEqual([true]);
    expect(await offered("2033-12-25")).toEqual([]);
    on("2026-12-02");
  });
});

describe("the days a result takes", () => {
  it("counts from the last paper by the college's own day, tells at 25, 30 and 45 once, and keeps the reason for a delay", async () => {
    on("2026-12-01");
    const c = await college("Days");
    const ctrl = c.ctx("ctrl");
    const s = await c.session("ZZ Winter", { students: [c.s.sat] });
    await paper(c, s, c.c1, "2026-11-05T05:00:00Z");
    // 9 November in Greenwich, 10 November at the college.
    await paper(c, s, c.c2, "2026-11-09T20:00:00Z");
    const days = async () => examCellHomeSchema.parse(await examCellHome(ctrl)).sessions[0]!.resultDays;
    expect(await days()).toEqual({ lastPaperOn: "2026-11-10", days: 21, outOn: null, reason: null });
    const scope = { schoolIds: [c.id] };
    const morning = (day: string) => remindResultDays(new Date(`${day}T02:50:00Z`), scope);
    expect(await morning("2026-12-04")).toMatchObject({ sessions: 0 });
    expect(await morning("2026-12-05")).toMatchObject({ sessions: 1, people: 3 });
    expect(await morning("2026-12-05")).toMatchObject({ sessions: 0 });
    // The morning of the thirtieth day was missed: the next one makes it up.
    expect(await morning("2026-12-12")).toMatchObject({ sessions: 1 });
    expect(await heard(c, "principal")).toEqual([]);
    expect(await refusalOf(saveResultDelay(ctrl, s, "ZZ strike"))).toMatchObject({ key: "examCell.refuseDelayNotLate" });
    const run = await runJob("exams:result-days", new Date("2026-12-25T02:50:00Z"), scope);
    expect(run).toMatchObject({ status: "done", summary: { colleges: 1, sessions: 1, people: 4 } });
    expect(JOBS["exams:result-days"]).toMatchObject({ schedule: "20 8 * * *", narrows: ["schoolIds"], describeKey: "root.jobDescResultDays" });
    expect(await heard(c, "ctrl")).toHaveLength(3);
    expect(await heard(c, "principal")).toEqual(["examCell.notifyResultDays"]);
    on("2026-12-26");
    await saveResultDelay(ctrl, s, "ZZ strike");
    for (const k of [c.c1, c.c2]) await c.mark(s, k, c.s.sat, 50_000);
    later();
    const result = await compute(ctrl, s);
    later();
    await publishRun(ctrl, s, result.id!);
    on("2027-02-01");
    expect(await days()).toEqual({ lastPaperOn: "2026-11-10", days: 46, outOn: "2026-12-26", reason: "ZZ strike" });
    const html = await page(ResultsPage, ctrl, s);
    expect(html).toContain("Last paper on 10/11/2026. Days until the result: 46");
    await saveResultDelay(ctrl, s, "");
    expect((await days())!.reason).toBeNull();
    // Out, so the morning says nothing more.
    expect(await morning("2027-01-05")).toMatchObject({ sessions: 0 });
    await setSessionStatus(ctrl, s, "CLOSED");
  }, 60_000);
});
