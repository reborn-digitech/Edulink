/**
 * WHAT READERS FOUND IN THE PAPERS NOBODY WAS ENTERED FOR AND THE RESULTS HELD BACK: which papers a session opens, in
 * which order and for how long, what a result with one says, the day on a held student's card, and who is told what.
 *
 * Scratch ZZ colleges of this suite's own (tag "Mend…"), removed afterwards. The day is fixed by hand.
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
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<object>()), revalidatePath: () => undefined }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/tenancy")>()), requireRole: async () => session.ctx, requireApiUser: async () => session.ctx }));
vi.mock("@/lib/api-roles", async (importOriginal) => ({ ...(await importOriginal<object>()), requireApiRoles: async () => session.ctx }));
import { certificateVerifySchema, examDocumentCheckSchema, examMissedPapersSchema, myExamsSchema } from "@edulink/contracts";
import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { missedAgainAction, missedBackAction, missedDropAction } from "@/app/(app)/exam-cell/actions";
import ResultsPage from "@/app/(app)/exam-cell/sessions/[sessionId]/results/page";
import { POST } from "@/app/api/v1/exam-cell/sessions/[sessionId]/missed-papers/route";
import { MyExamsView } from "@/components/exam-cell/mine";
import { docKey } from "@/components/exam-cell/parts";
import { ToastProvider } from "@/components/ui/toast";
import { verifyByCode } from "@/lib/certificates";
import { buildConvocation, checkExamDocument, documentForPdf, issueDocument, myExams, programmeCompletion } from "@/lib/exam-cell-after";
import { publishRun, resultsView, runResults } from "@/lib/exam-cell-marks";
import { renderExamDocumentPdf } from "@/lib/exam-cell-pdf";
import { missedView, openMissedPapers, takeMissedBack, tellMissed } from "@/lib/exam-missed-papers";
import { remindResultDays, saveResultDelay } from "@/lib/exam-result-days";
import { holdResult, releaseResult } from "@/lib/exam-withheld";
import { resultsOfYears } from "@/lib/final-year-results";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import type { ActiveContext } from "@/lib/session";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

const t = translator("en");
const made: College[] = [];
const on = (day: string) => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T06:00:00Z`) });
const later = () => vi.setSystemTime(Date.now() + 60_000);
/** A run worked out on the day fixed here: the database's own clock, which stamps the marks and the run, does not stand still. */
async function compute(ctx: ActiveContext, sessionId: string, reason?: string) {
  await db.examMark.updateMany({ where: { sessionId }, data: { createdAt: new Date(), updatedAt: new Date() } });
  const run = await runResults(ctx, sessionId, reason);
  await db.resultRun.update({ where: { id: run.id! }, data: { computedAt: new Date() } });
  return run.id!;
}
/** Worked out and published, first by the controller and then, as a corrected run, by the principal. */
async function publish(c: College, sessionId: string, reason?: string) {
  later();
  const run = await compute(c.ctx("ctrl"), sessionId, reason);
  later();
  await publishRun(c.ctx(reason ? "principal" : "ctrl"), sessionId, run);
  return run;
}
type Mine = College & { next: string; reg: (termId: string, student: number, ...courses: string[]) => Promise<void> };
async function college(tag: string, students: number): Promise<Mine> {
  const c = await makeCollege(`Mend${tag}`, { students, autonomous: true });
  made.push(c);
  await db.school.update({ where: { id: c.id }, data: { name: `ZZ Gap mendexam ${tag} ${c.stamp}` } });
  const next = (await db.academicTerm.create({ data: { schoolId: c.id, name: `ZZ Mend next ${c.stamp}`, academicYear: "2027-28", startsOn: "2027-07-01", endsOn: "2027-11-30", registrationOpensOn: "2027-07-01", registrationClosesOn: "2027-07-20" }, select: { id: true } })).id;
  const offered = new Map([[`${c.term}|${c.c1}`, c.o1], [`${c.term}|${c.c2}`, c.o2]]);
  for (const courseId of [c.c1, c.c2]) offered.set(`${next}|${courseId}`, (await db.courseOffering.create({ data: { schoolId: c.id, termId: next, courseId }, select: { id: true } })).id);
  const reg = async (termId: string, student: number, ...courses: string[]) => {
    for (const courseId of courses) await db.courseRegistration.create({ data: { schoolId: c.id, termId, offeringId: offered.get(`${termId}|${courseId}`)!, studentMembershipId: c.students[student]!, kind: "CORE" } });
  };
  return { ...c, next, reg };
}
const paper = (c: College, student: number, courseId: string) => db.backlog.findUnique({ where: { studentMembershipId_courseId: { studentMembershipId: c.students[student]!, courseId } } });
const entries = (b: { missedJson: string | null } | null) => (JSON.parse(b?.missedJson ?? "[]") as { sessionId: string; on: string }[]).map((x) => x.sessionId);
const heard = async (c: College, who: string) => db.notification.findMany({ where: { schoolId: c.id, userId: c.user[who]! }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { titleKey: true, bodyKey: true, body: true, title: true } });
const drawn = async (view: React.ReactNode): Promise<string> => {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, view)));
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8").replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
};
const page = async (ctx: ActiveContext, sessionId: string) => {
  session.ctx = ctx;
  return drawn(await ResultsPage({ params: Promise.resolve({ sessionId }), searchParams: Promise.resolve({}) }));
};
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};
const words = async (c: College, id: string) => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(await renderExamDocumentPdf(await documentForPdf(c.ctx("ctrl"), id), t, "http://localhost")), verbosity: 0 }).promise;
  return (await (await pdf.getPage(1)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" ").replace(/\s+/g, " ");
};
const REG = (...ids: string[]) => ids.map((courseId) => ({ courseId, kind: "REGULAR" as const }));

afterAll(async () => {
  vi.useRealTimers();
  for (const c of made) await c.drop();
  await db.$disconnect();
}, 120_000);

describe("which papers a session opens", () => {
  it("another year's session, made after this one's result is out, has its papers left alone, and the page counts them", async () => {
    on("2026-12-01");
    const c = await college("Years", 4);
    await c.reg(c.term, 0, c.c1);
    await c.reg(c.term, 1, c.c1);
    // The first student of the second year; the next one also owes the second paper from an earlier year.
    await c.reg(c.term, 2, c.c2);
    await c.reg(c.term, 3, c.c2);
    // Before a date sheet or an approved form says whose examination it is, no paper is called another's.
    expect(await missedView(c.ctx("ctrl"), await c.session("ZZ Not begun", { students: [] }))).not.toHaveProperty("elsewhere");
    const first = await c.session("ZZ First year", { students: [c.students[0]!], courses: REG(c.c1) });
    // A senior sits the second year's paper here as an old one, and it is on the date sheet for that.
    await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: c.students[0]!, courseId: c.c2, firstFailedSessionId: "zz-before", firstFailedAt: new Date("2025-12-01T00:00:00Z"), attempts: 1 } });
    await db.examForm.updateMany({ where: { sessionId: first }, data: { coursesJson: JSON.stringify([...REG(c.c1), { courseId: c.c2, kind: "BACKLOG" }]) } });
    for (const courseId of [c.c1, c.c2]) await db.examSchedule.create({ data: { schoolId: c.id, sessionId: first, courseId, courseCode: "ZZ", courseName: "ZZ", at: new Date("2026-11-20T05:00:00Z") } });
    for (const k of [c.c1, c.c2]) await c.mark(first, k, c.students[0]!, 50_000);
    await publish(c, first);
    expect(await db.backlog.findMany({ where: { schoolId: c.id, studentMembershipId: { in: c.students.slice(2) } } }), "papers of an examination not held yet").toEqual([]);
    for (const who of ["s3", "s4"]) expect(await heard(c, who)).toEqual([]);
    // The one of this year who was not entered has theirs.
    expect(entries(await paper(c, 1, c.c1))).toEqual([first]);
    expect(examMissedPapersSchema.parse(await missedView(c.ctx("ctrl"), first)).elsewhere).toEqual({ papers: 2, students: 2 });
    expect(await page(c.ctx("ctrl"), first)).toContain("Of another examination: papers 2, students 2.");
    // The second year's own session is made on the third, and opens its own.
    on("2026-12-03");
    const second = await c.session("ZZ Second year", { students: [c.students[2]!], courses: REG(c.c2) });
    expect((await openMissedPapers(c.ctx("ctrl"), first)).count).toBe(0);
    await c.mark(second, c.c2, c.students[2]!, 50_000);
    await publish(c, second);
    expect(entries(await paper(c, 3, c.c2))).toEqual([second]);
    expect(await paper(c, 2, c.c2)).toBeNull();
  }, 60_000);

  it("the button on an old session leaves a paper sat since, keeps the entries in their order, and tells nobody of a paper that stood open", async () => {
    on("2026-12-01");
    const c = await college("Order", 5);
    const [sat, , , failed] = c.students as [string, string, string, string, string];
    for (const n of [0, 1, 2, 3, 4]) await c.reg(c.term, n, c.c1);
    for (const n of [1, 2]) await c.reg(c.next, n, c.c1);
    const old = await c.session("ZZ Winter 2026", { students: [sat], courses: REG(c.c1) });
    await c.mark(old, c.c1, sat, 50_000);
    await publish(c, old);
    // As a session published before the papers were opened with it stands.
    await db.backlog.deleteMany({ where: { schoolId: c.id } });
    await db.notification.deleteMany({ where: { schoolId: c.id } });
    // The fourth owed the paper before and was told of it then. The fifth has left.
    await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: failed, courseId: c.c1, firstFailedSessionId: "zz-before", firstFailedAt: new Date("2025-12-01T00:00:00Z"), attempts: 1 } });
    await db.membership.update({ where: { id: c.students[4]! }, data: { leftAt: new Date() } });
    on("2027-12-05");
    const now = await c.session("ZZ Winter 2027", { termId: c.next, students: [c.students[1]!], courses: REG(c.c1) });
    await db.internalLock.create({ data: { schoolId: c.id, offeringId: (await db.courseOffering.findFirstOrThrow({ where: { termId: c.next, courseId: c.c1 } })).id, termId: c.next, outOf: 30, totalsJson: JSON.stringify([{ studentMembershipId: c.students[1]!, totalHundredths: 2000 }]), lockedByUserId: c.user.ctrl! } });
    await c.mark(now, c.c1, c.students[1]!, 5000);
    await publish(c, now);
    expect(entries(await paper(c, 2, c.c1))).toEqual([now]);
    const before = await paper(c, 1, c.c1);
    expect(before).toMatchObject({ attempts: 1, missedJson: null });
    // One paper is told as one.
    expect((await heard(c, "s3")).at(-1)).toMatchObject({ title: `Old paper opened for you: ZCA${c.suffix}`, body: expect.stringContaining("add it to your exam form") });
    await db.notification.deleteMany({ where: { schoolId: c.id } });
    later();
    // Whose papers the button would open is read above it by whoever may press it, and by nobody else.
    const asked = examMissedPapersSchema.parse(await missedView(c.ctx("ctrl"), old));
    expect(asked.waitingList).toHaveLength(asked.waiting.papers);
    expect(asked.waitingList).toContainEqual({ name: "ZZ TACEC s3", code: expect.any(String), courseCode: `ZCA${c.suffix}`, reason: "NOT_SENT", percent: null, threshold: null });
    expect(await missedView(c.ctx("principal"), old)).not.toHaveProperty("waitingList");
    const shown = await page(c.ctx("ctrl"), old);
    expect(shown.indexOf(`ZZ TACEC s3 · `)).toBeGreaterThan(-1);
    expect(shown.indexOf(`ZZ TACEC s3 · `)).toBeLessThan(shown.indexOf("Open them as old papers"));
    await openMissedPapers(c.ctx("ctrl"), old);
    expect(await missedView(c.ctx("ctrl"), old)).not.toHaveProperty("waitingList");
    // Failed in a later examination: an ordinary old paper, and nothing of an earlier one is added to it or told.
    expect(await paper(c, 1, c.c1)).toMatchObject({ attempts: 1, missedJson: null });
    expect(await heard(c, "s2")).toEqual([]);
    // Missed twice: the newest stays the last, and the years count from the first.
    const twice = await paper(c, 2, c.c1);
    expect(entries(twice)).toEqual([old, now]);
    expect(twice).toMatchObject({ firstFailedSessionId: old, firstFailedAt: new Date("2026-12-01T06:02:00Z") });
    expect((await myExams(c.ctx("s3"))).backlogs[0]!.missed!.sessionName).toContain("ZZ Winter 2027");
    // Stood open already: the entry is written, and the student hears nothing new. Nor does one who has left.
    expect(entries(await paper(c, 3, c.c1))).toEqual([old]);
    expect(await heard(c, "s4")).toEqual([]);
    expect(await heard(c, "s5")).toEqual([]);
    // Unless the classes come first now: until today that paper could go on the next form as it was.
    const stands = { studentMembershipId: failed, courseId: c.c1, percent: 60, threshold: 75, stood: true };
    await tellMissed(c.id, { name: "ZZ Winter 2027" }, [{ ...stands, reason: "NOT_SENT" }]);
    expect(await heard(c, "s4")).toEqual([]);
    await tellMissed(c.id, { name: "ZZ Winter 2027" }, [{ ...stands, reason: "SHORT" }]);
    expect((await heard(c, "s4")).map((n) => n.titleKey)).toEqual(["examCell.notifyMissedShort"]);
    // The older entry taken back: it counts from the later examination again.
    await takeMissedBack(c.ctx("ctrl"), old, { studentMembershipId: c.students[2]!, courseId: c.c1 });
    expect(await paper(c, 2, c.c1)).toMatchObject({ firstFailedSessionId: now });
  }, 60_000);

  it("a paper taken back stays back, is opened again only by name, and the office drops the registration after the term", async () => {
    on("2026-12-01");
    const c = await college("Back", 3);
    for (const n of [0, 1, 2]) await c.reg(c.term, n, c.c1);
    const s = await c.session("ZZ Winter", { students: [c.students[0]!], courses: REG(c.c1) });
    await c.mark(s, c.c1, c.students[0]!, 50_000);
    await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: c.students[2]!, courseId: c.c1, firstFailedSessionId: "zz-before", firstFailedAt: new Date("2025-12-01T00:00:00Z"), attempts: 1 } });
    await publish(c, s);
    on("2027-01-20");
    const ctrl = c.ctx("ctrl");
    const one = { sessionId: s, studentMembershipId: c.students[1]!, courseId: c.c1, back: "/exam-cell" };
    session.ctx = ctrl;
    expect(JSON.stringify(await missedBackAction({} as never, form(one)))).toContain("Taken back: it is no old paper now.");
    // The other still owes it from an earlier year, and both are told so in those words.
    expect(JSON.stringify(await missedBackAction({} as never, form({ ...one, studentMembershipId: c.students[2]! })))).toContain("The paper still stands from an earlier examination.");
    expect((await heard(c, "s3")).at(-1)).toMatchObject({ title: `Old paper still stands: ZCA${c.suffix}` });
    const view = examMissedPapersSchema.parse(await missedView(ctrl, s));
    expect(view).toMatchObject({ waiting: { papers: 0, students: 0 }, takenBack: [{ studentMembershipId: c.students[1] }, { studentMembershipId: c.students[2] }], mayDrop: false });
    expect((await openMissedPapers(ctrl, s)).count).toBe(0);
    expect(await paper(c, 1, c.c1)).toBeNull();
    // Again on purpose, by the page and by the door.
    session.ctx = ctrl;
    expect(JSON.stringify(await missedAgainAction({} as never, form(one)))).toContain("Old papers opened: 1.");
    expect(entries(await paper(c, 1, c.c1))).toEqual([s]);
    await takeMissedBack(ctrl, s, one);
    const post = (body?: string) => POST(new Request("http://localhost/x", { method: "POST", body }), { params: Promise.resolve({ sessionId: s }) }).then(async (r) => (r.ok ? ((await r.json()) as { count: number }).count : r.status));
    expect(await post(JSON.stringify({ paper: { studentMembershipId: one.studentMembershipId, courseId: one.courseId } }))).toBe(1);
    await takeMissedBack(ctrl, s, one);
    expect(await post()).toBe(0);
    expect(await post("{ \"paper\"")).toBe(422);
    // The registration itself was the mistake: the term is over, and the office drops that one course and no other.
    const admin = (await db.membership.create({ data: { userId: c.user.dual!, schoolId: c.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
    const office = { ...c.ctx("dual", "EXAM_CONTROLLER"), role: "ADMIN", membershipId: admin } as ActiveContext;
    expect(await page(ctrl, s)).not.toContain("Drop the registration of");
    expect(await page(office, s)).toContain(`Drop the registration of ZZ TACEC s2 for ZCA${c.suffix}`);
    session.ctx = ctrl;
    await missedDropAction({} as never, form(one));
    const kept = () => db.courseRegistration.count({ where: { termId: c.term, studentMembershipId: c.students[1]!, status: "REGISTERED" } });
    expect(await kept()).toBe(1);
    session.ctx = office;
    expect(JSON.stringify(await missedDropAction({} as never, form(one)))).toContain("The registration is dropped.");
    expect(await kept()).toBe(0);
    // One whose paper was not taken back is no business of this button.
    expect(JSON.stringify(await missedDropAction({} as never, form({ ...one, studentMembershipId: c.students[0]! })))).toContain("No such paper is open or waiting.");
    expect(await db.courseRegistration.count({ where: { termId: c.term, status: "REGISTERED" } })).toBe(2);
    expect((await missedView(ctrl, s)).takenBack).toHaveLength(1);
  }, 60_000);
});

describe("a result with a paper nobody entered the student for", () => {
  let c: Mine;
  let s = "";
  beforeAll(async () => {
    on("2026-12-01");
    c = await college("Final", 4);
    // Both are papers of the last semester.
    await db.course.updateMany({ where: { id: { in: [c.c1, c.c2] } }, data: { semester: 5 } });
    for (const n of [0, 1, 2]) await c.reg(c.term, n, c.c1, c.c2);
    s = await c.session("ZZ Last", { students: c.students.slice(0, 3) });
    // Registered after the form was approved; and barred from it for attendance.
    await db.examForm.updateMany({ where: { sessionId: s, studentMembershipId: c.students[1]! }, data: { coursesJson: JSON.stringify(REG(c.c1)) } });
    await db.examForm.updateMany({ where: { sessionId: s, studentMembershipId: c.students[2]! }, data: { coursesJson: JSON.stringify([...REG(c.c1), { courseId: c.c2, kind: "REGULAR", mark: "BARRED" }]) } });
    for (const n of [0, 1, 2]) await c.mark(s, c.c1, c.students[n]!, 60_000);
    await c.mark(s, c.c2, c.students[0]!, 60_000);
  }, 120_000);

  it("is no pass and has no class, says which paper, and is worked out again where the registration went meanwhile", async () => {
    later();
    const run = await compute(c.ctx("ctrl"), s);
    const rowOf = async (n: number) => (await resultsView(c.ctx("ctrl"), s)).rows.find((r) => r.studentMembershipId === c.students[n])!;
    expect(await rowOf(0)).toMatchObject({ status: "PASS", cls: expect.any(String) });
    expect(await rowOf(1)).toMatchObject({ status: "ATKT", cls: null, notEntered: [{ name: "ZZ Optics" }] });
    expect(await rowOf(2)).toMatchObject({ status: "ATKT", cls: null, barred: [{ name: "ZZ Optics" }] });
    expect(await page(c.ctx("ctrl"), s)).toContain(`Not entered: ZCB${c.suffix}`);
    const reg = { termId: c.term, studentMembershipId: c.students[1]!, offeringId: c.o2 };
    await db.courseRegistration.updateMany({ where: reg, data: { status: "DROPPED" } });
    later();
    expect(await refusalOf(publishRun(c.ctx("ctrl"), s, run))).toMatchObject({ key: "examCell.refuseRunStale" });
    await db.courseRegistration.updateMany({ where: reg, data: { status: "REGISTERED" } });
    await publish(c, s);
    expect(entries(await paper(c, 1, c.c2))).toEqual([s]);
    expect((await myExams(c.ctx("s2"))).results[0]!.result).toMatchObject({ status: "ATKT", cls: null, notEntered: [{ name: "ZZ Optics" }] });
    expect(await drawn(MyExamsView({ data: myExamsSchema.parse(await myExams(c.ctx("s2"))), t, locale: "en", back: "/student/exams", title: "ZZ" }))).toContain(`Not entered: ZCB${c.suffix}`);
    // Nobody but the first passed at the first sitting.
    expect(await resultsOfYears(c.id, [2026])).toMatchObject([{ appeared: 3, passed: 1 }]);
  }, 60_000);

  it("is on the card once it is passed, and the year's figure stays that of the first sitting", async () => {
    const card = async (n: number) => {
      const id = (await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: c.students[n]!, sessionId: s })).id!;
      return { id, term: (await documentForPdf(c.ctx("ctrl"), id)).data.terms[0]! };
    };
    const before = await card(1);
    expect(before.term).toMatchObject({ status: "ATKT", cls: null, notEntered: [{ name: "ZZ Optics" }] });
    expect(await words(c, before.id)).toContain(`Not entered: ZCB${c.suffix}`);
    on("2027-02-10");
    const repeat = await c.session("ZZ Repeat", { kind: "SUPPLEMENTARY", students: c.students.slice(1, 3), courses: [{ courseId: c.c2, kind: "BACKLOG" }] });
    for (const n of [1, 2]) await c.mark(repeat, c.c2, c.students[n]!, 60_000);
    await publish(c, repeat);
    for (const n of [1, 2]) {
      const { term } = await card(n);
      expect(term.courses.map((x) => x.name), `student ${n}`).toEqual(["ZZ Mechanics", "ZZ Optics"]);
      expect(term).toMatchObject({ status: "PASS", credits: 7 });
      expect(term.notEntered ?? term.barred).toBeUndefined();
    }
    expect(await paper(c, 1, c.c2)).toMatchObject({ status: "CLEARED" });
    expect(await resultsOfYears(c.id, [2026])).toMatchObject([{ appeared: 3, passed: 1 }]);
    // A corrected run says the same of the first sitting.
    await publish(c, s, "ZZ checked again");
    expect((await resultsView(c.ctx("ctrl"), s)).rows.find((r) => r.studentMembershipId === c.students[1])).toMatchObject({ status: "ATKT", cls: null });
  }, 60_000);

  it("one opened by the button on a result already out takes the class off the card and the year's figure", async () => {
    on("2026-12-01");
    const d = await college("Button", 1);
    await db.course.updateMany({ where: { id: { in: [d.c1, d.c2] } }, data: { semester: 5 } });
    await d.reg(d.term, 0, d.c1);
    const old = await d.session("ZZ Before", { courses: REG(d.c1) });
    await d.mark(old, d.c1, d.students[0]!, 60_000);
    await publish(d, old);
    expect((await myExams(d.ctx("s1"))).results[0]!.result).toMatchObject({ status: "PASS", cls: expect.any(String) });
    expect(await resultsOfYears(d.id, [2026])).toMatchObject([{ appeared: 1, passed: 1 }]);
    // Its second paper was on the date sheet, and this student's registration for it was put right afterwards.
    await db.examSchedule.create({ data: { schoolId: d.id, sessionId: old, courseId: d.c2, courseCode: "ZZ", courseName: "ZZ", at: new Date("2026-11-20T05:00:00Z") } });
    await d.reg(d.term, 0, d.c2);
    expect((await openMissedPapers(d.ctx("ctrl"), old)).count).toBe(1);
    expect((await myExams(d.ctx("s1"))).results[0]!.result).toMatchObject({ status: "ATKT", cls: null });
    // The published run was worked out before and still counts the term as passed: the page says so until a corrected one is out.
    expect(await page(d.ctx("ctrl"), old)).toContain("Students whose published result still says that the term is passed: 1.");
    const id = (await issueDocument(d.ctx("ctrl"), { kind: "TRANSCRIPT", studentMembershipId: d.students[0]! })).id!;
    expect((await documentForPdf(d.ctx("ctrl"), id)).data.terms[0]).toMatchObject({ status: "ATKT", cls: null, notEntered: [{ name: "ZZ Optics" }] });
    expect(await resultsOfYears(d.id, [2026])).toMatchObject([{ appeared: 1, passed: 0 }]);
    await publish(d, old, "ZZ A paper was opened since.");
    expect(await missedView(d.ctx("ctrl"), old)).not.toHaveProperty("stillPassed");
  }, 60_000);

  it("a paper failed in an earlier examination and not entered for in this one is named, not printed with the earlier grade", async () => {
    on("2026-12-01");
    const e = await college("Earlier", 1);
    const [st] = e.students as [string];
    await e.reg(e.term, 0, e.c2);
    const first = await e.session("ZZ Failed", { courses: REG(e.c2) });
    await e.mark(first, e.c2, st, 5000);
    await publish(e, first);
    on("2027-12-05");
    await e.reg(e.next, 0, e.c1, e.c2);
    for (const courseId of [e.c1, e.c2]) await db.internalLock.create({ data: { schoolId: e.id, offeringId: (await db.courseOffering.findFirstOrThrow({ where: { termId: e.next, courseId } })).id, termId: e.next, outOf: 30, totalsJson: JSON.stringify([{ studentMembershipId: st, totalHundredths: 2000 }]), lockedByUserId: e.user.ctrl! } });
    const second = await e.session("ZZ Again", { termId: e.next, courses: REG(e.c1) });
    await db.examSchedule.create({ data: { schoolId: e.id, sessionId: second, courseId: e.c2, courseCode: "ZZ", courseName: "ZZ", at: new Date("2027-11-20T05:00:00Z") } });
    await e.mark(second, e.c1, st, 50_000);
    await publish(e, second);
    expect(entries(await paper(e, 0, e.c2))).toEqual([second]);
    for (const kind of ["GRADE_CARD", "TRANSCRIPT"] as const) {
      const id = (await issueDocument(e.ctx("ctrl"), { kind, studentMembershipId: st, ...(kind === "GRADE_CARD" ? { sessionId: second } : {}) })).id!;
      const last = (await documentForPdf(e.ctx("ctrl"), id)).data.terms.at(-1)!;
      expect(last.courses.map((x) => x.name), kind).toEqual(["ZZ Mechanics"]);
      expect(last, kind).toMatchObject({ status: "ATKT", cls: null, notEntered: [{ name: "ZZ Optics" }] });
    }
  }, 60_000);
});

describe("a result held back", () => {
  it("prints the student's own first day on the card and counts the year of passing by it, and one who has left is told nothing", async () => {
    on("2026-12-01");
    const c = await college("Held", 3);
    await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify({ minPercentPerCourse: 40, atktLimit: 2, totalCredits: 7, internalMax: 30, externalMax: 70, minTermCredits: 0, maxTermCredits: 30 }) } });
    const s = await c.session("ZZ Winter");
    for (const st of c.students) for (const k of [c.c1, c.c2]) await c.mark(s, k, st, 50_000);
    for (const n of [1, 2]) await holdResult(c.ctx("ctrl"), s, { studentMembershipId: c.students[n]!, reason: "RECORD_CHECK" });
    await db.membership.update({ where: { id: c.students[2]! }, data: { leftAt: new Date() } });
    await publish(c, s);
    expect((await heard(c, "s2")).map((x) => x.titleKey)).toEqual(["examCell.notifyHeld"]);
    expect(await heard(c, "s3")).toEqual([]);
    on("2027-01-20");
    await releaseResult(c.ctx("ctrl"), s, { studentMembershipId: c.students[1]! });
    await publish(c, s, "ZZ the record is checked");
    const on27 = async (n: number) => {
      const id = (await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: c.students[n]!, sessionId: s })).id!;
      return (await documentForPdf(c.ctx("ctrl"), id)).data.terms[0]!.publishedOn;
    };
    expect(await on27(1)).toBe("2027-01-20");
    expect(await on27(0)).toBe("2026-12-01");
    expect((await programmeCompletion(c.id, c.students[1]!)).yearOfPassing).toBe(2027);
    expect((await programmeCompletion(c.id, c.students[0]!)).yearOfPassing).toBe(2026);
    // And stands on that year's list of graduates, not on none: the session's own first day is of the year before.
    const graduates = async (year: number) => {
      await buildConvocation(c.ctx("ctrl"), { year, finalize: false });
      return (JSON.parse((await db.convocation.findUniqueOrThrow({ where: { schoolId_year: { schoolId: c.id, year } } })).listJson) as { studentMembershipId: string }[]).map((g) => g.studentMembershipId);
    };
    expect(await graduates(2026)).toEqual([c.students[0]]);
    expect(await graduates(2027)).toEqual([c.students[1]]);
    // A diploma is no degree, and its paper does not call it one.
    const award = async () => words(c, (await issueDocument(c.ctx("ctrl"), { kind: "DEGREE", studentMembershipId: c.students[0]! })).id!);
    expect(await award()).toContain("has been awarded the degree of");
    for (const level of ["DIPLOMA", "CERTIFICATE", "PG_DIPLOMA"]) {
      await db.programme.update({ where: { id: c.programmeId }, data: { level } });
      const said = await award();
      expect(said).toContain("has passed the programme ZZ TACEC BSc MendHeld in 2026");
      expect(said).not.toMatch(/degree/i);
    }
    // Nor does the student's list, or the public check that its code leads to. The degree issued before it stays one.
    const papers = myExamsSchema.parse(await myExams(c.ctx("s1"))).documents.filter((d) => d.kind === "DEGREE");
    expect(papers.map((d) => t(docKey(d)))).toEqual(["Certificate", "Certificate", "Certificate", "Degree certificate"]);
    for (const [paper, name] of [[papers[0]!, "Certificate"], [papers[3]!, "Degree certificate"]] as const) {
      expect(t(docKey(examDocumentCheckSchema.parse(await checkExamDocument(null, paper.code)) as { kind: string }))).toBe(name);
      const typed = certificateVerifySchema.parse(await verifyByCode(paper.code));
      expect(t(docKey({ kind: typed.examKind!, noDegree: typed.noDegree }))).toBe(name);
    }
  }, 60_000);
});

describe("the words", () => {
  it("at 45 days the principal reads that the controller writes the reason, and nobody is asked for one that is written", async () => {
    on("2026-12-26");
    const c = await college("Days", 1);
    const made = async (name: string) => {
      const s = await c.session(name);
      await db.examSchedule.create({ data: { schoolId: c.id, sessionId: s, courseId: c.c1, courseCode: "ZZ", courseName: "ZZ", at: new Date("2026-11-10T05:00:00Z") } });
      return s;
    };
    await made("ZZ One");
    await remindResultDays(new Date(), { schoolIds: [c.id] });
    const bodies = async (who: string) => (await heard(c, who)).map((x) => x.bodyKey);
    expect(await bodies("principal")).toEqual(["examCell.notifyResultDaysHead"]);
    expect((await heard(c, "principal"))[0]!.body).toContain("the exam controller writes the reason for the delay");
    // Whoever is both may write it.
    for (const who of ["ctrl", "dual"]) expect(await bodies(who)).toEqual(["examCell.notifyResultDaysOver"]);
    await saveResultDelay(c.ctx("ctrl"), await made("ZZ Two"), "ZZ strike");
    await remindResultDays(new Date(), { schoolIds: [c.id] });
    for (const who of ["ctrl", "principal"]) expect((await bodies(who)).at(-1)).toBe("examCell.notifyResultDaysGiven");
  }, 60_000);

  it("the card says only that nothing is open or waiting, and a student's old papers are all listed", async () => {
    on("2026-12-01");
    const c = await college("None", 1);
    const s = await c.session("ZZ Winter", { courses: REG(c.c1) });
    const html = await page(c.ctx("ctrl"), s);
    expect(html).toContain("No such paper is open or waiting.");
    expect(html).not.toContain("Every student was entered");
    await db.backlog.createMany({ data: Array.from({ length: 302 }, (_, i) => ({ schoolId: c.id, studentMembershipId: c.students[0]!, courseId: `zz-${c.stamp}-${i}`, firstFailedSessionId: s, firstFailedAt: new Date() })) });
    expect((await myExams(c.ctx("s1"))).backlogs).toHaveLength(302);
  }, 60_000);

  it("Hindi calls a paper, the exam form and 'not entered' by the exam cell's own words, and a count of one reads right", () => {
    const said = Object.entries(hi.examCell).filter(([k, v]) => /^(missed|notifyMissed|refuseMissed|refuseHold|days|notifyResultDays)/.test(k) && typeof v === "string") as [string, string][];
    expect(said.length).toBeGreaterThan(40);
    expect(said.filter(([, v]) => /पेपर|आवेदन|शामिल/.test(v))).toEqual([]);
    for (const v of [hi.audit.examMissedOpen, hi.audit.examMissedBack, hi.root.jobDescResultDays]) expect(v).not.toMatch(/पेपर|शामिल/);
    expect(hi.examCell.notifyMissedShort).toBe("ये कक्षाएँ फिर करनी हैं: {courses}");
    for (const d of [en, hi, mr]) expect(d.examCell.refuseMalpracticeUndecided).toMatch(/: \{count\}/);
    expect(t("examCell.refuseMalpracticeUndecided", { count: 1 })).toBe("Unfair-means cases of this session still undecided: 1. Before a result is computed the committee decides each of them, or that student's result is held back.");
  });
});
