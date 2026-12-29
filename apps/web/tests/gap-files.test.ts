/**
 * THE UNIVERSITY'S FILES CHECKED, AND RESULTS BY PROGRAMME, GENDER AND CATEGORY: the university's seat number in the
 * place of the college's own, its total and grade kept and compared, and the analysis with its rank list and its files.
 *
 * Scratch ZZ colleges of this suite's own (tag "Files…"), removed afterwards. The day is fixed by hand.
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
vi.mock("@/lib/api-roles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-roles")>()),
  requireApiRoles: async (...roles: string[]) => {
    const { AccessError } = await import("@/lib/access-error");
    const ctx = session.ctx as { role: string };
    if (!roles.includes(ctx.role)) throw new AccessError("access.wrongRoleForThisAction");
    return ctx;
  },
}));
import { examAnalyticsSchema, examDifferencesSchema, examMarksImportResultSchema, examSessionViewSchema, marksPlanSchema, myExamsSchema, type ResultGroupRow } from "@edulink/contracts";
import AnalyticsPage from "@/app/(app)/exam-cell/analytics/page";
import AnalysisExportPage from "@/app/(app)/exam-cell/analytics/export/page";
import LogisticsPage from "@/app/(app)/exam-cell/sessions/[sessionId]/logistics/page";
import ResultsPage from "@/app/(app)/exam-cell/sessions/[sessionId]/results/page";
import { GET as analyticsDoor } from "@/app/api/v1/exam-cell/analytics/route";
import { GET as fileDoor } from "@/app/api/v1/exam-cell/analytics/file/route";
import { GET as differencesDoor } from "@/app/api/v1/exam-cell/sessions/[sessionId]/results/differences/route";
import { POST as seatDoor } from "@/app/api/v1/exam-cell/sessions/[sessionId]/seat-numbers/route";
import { MyExamsView } from "@/components/exam-cell/mine";
import { ToastProvider } from "@/components/ui/toast";
import { formsCsv, issueHallTickets, sessionView } from "@/lib/exam-cell";
import { hallTicketForPdf, myExams } from "@/lib/exam-cell-after";
import { renderHallTicketPdf } from "@/lib/exam-cell-pdf";
import { examAnalytics, importMarks, importReport, publishRun, resultPartsCsv, resultsCsv, runResults } from "@/lib/exam-cell-marks";
import { parseResultFile } from "@/lib/exam-cell-rules";
import { analysisCsv, hideSmall, resultGroups } from "@/lib/exam-result-groups";
import { parseSeatNumbers, saveSeatNumbers, seatNumbersReport } from "@/lib/exam-seat-numbers";
import { universityDifferences, universityOf } from "@/lib/exam-university-marks";
import { holdResult } from "@/lib/exam-withheld";
import { resultsOfYears } from "@/lib/final-year-results";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import type { ActiveContext } from "@/lib/session";
import { db, makeCollege, refusalOf, type College, type Who } from "./ta-college-exam-cell-fixture";

const t = translator("en");
const made: College[] = [];
const on = (day: string) => vi.useRealTimers().useFakeTimers({ toFake: ["Date"], now: new Date(`${day}T06:00:00Z`) });
const later = () => vi.setSystemTime(Date.now() + 60_000);
async function college(tag: string, opts: Parameters<typeof makeCollege>[1] = {}): Promise<College> {
  const c = await makeCollege(`Files${tag}`, opts);
  made.push(c);
  await db.school.update({ where: { id: c.id }, data: { name: `ZZ Gap files ${tag} ${c.stamp}` } });
  return c;
}
/** The same person at another desk of the college. */
const as = (c: College, role: string, who: Who = "ctrl"): ActiveContext => ({ ...c.ctx(who), role }) as ActiveContext;
const drawn = async (view: React.ReactNode): Promise<string> => {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, view)));
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8").replace(/<!-- -->/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
};
const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const page = async (view: (p: { params: Promise<{ sessionId: string }>; searchParams: Promise<Record<string, string>> }) => Promise<React.ReactNode>, ctx: ActiveContext, sessionId: string, search: Record<string, string> = {}) => {
  session.ctx = ctx;
  return drawn(await view({ params: Promise.resolve({ sessionId }), searchParams: Promise.resolve(search) }));
};
const lines = (csv: string) => csv.trim().split("\n").map((l) => l.split(","));

afterAll(async () => {
  vi.useRealTimers();
  for (const c of made) await c.drop();
  await db.$disconnect();
}, 120_000);

describe("the university's seat numbers", () => {
  let c: College;
  let winter = "";
  let prn: string[] = [];
  const ctrl = () => c.ctx("ctrl");
  const seats = async () => Object.fromEntries((await db.hallTicket.findMany({ where: { sessionId: winter } })).map((k) => [`s${c.students.indexOf(k.studentMembershipId) + 1}`, k.universitySeatNo]));
  const save = (body: string, ctx = ctrl()) => saveSeatNumbers(ctx, winter, body);

  beforeAll(async () => {
    on("2026-11-01");
    c = await college("Seat", { students: 5 });
    winter = await c.session("ZZ Winter", { students: c.students.slice(0, 4) });
    prn = (await Promise.all(c.students.map((s) => db.studentProgramme.findUniqueOrThrow({ where: { studentMembershipId: s }, select: { prn: true } })))).map((x) => x.prn!);
  }, 60_000);

  it("reads a paste with or without a header, out of a spreadsheet too, and never takes a number off by mistake", () => {
    expect(parseSeatNumbers("P1,a101\n\nP2, A102 ")).toEqual([{ line: 1, prn: "P1", seat: "A101" }, { line: 3, prn: "P2", seat: "A102" }]);
    expect(parseSeatNumbers("Seat No\tName\tPRN\nA101\tZZ\tP1")).toEqual([{ line: 2, prn: "P1", seat: "A101" }]);
    expect(parseSeatNumbers("P1,\nP2")).toEqual([{ line: 1, prn: "P1", seat: "" }, { line: 2, prn: "P2", seat: "?" }]);
    expect(parseSeatNumbers("PRN,NAME\nP1,ZZ")[0]!.seat).toBe("?");
  });

  it("a comma in a name, or a column too many, never stores a name as the seat number", () => {
    expect(parseSeatNumbers("PRN No\tName\tSeat No\nP1\tRao, Asha\tA101")).toEqual([{ line: 2, prn: "P1", seat: "A101" }]);
    expect(parseSeatNumbers("PRN,NAME,SEAT_NO\nP1,Rao, Asha,A101\nP2,\"Rao, Asha\",A102").map((l) => l.seat)).toEqual(["?", "A102"]);
    expect(parseSeatNumbers("P1,ASHA,A101\nP2,A102,,").map((l) => l.seat)).toEqual(["?", "A102"]);
  });

  it("with none pasted the college's own number goes out and the forms file keeps its ten columns", async () => {
    expect((await save(`${prn[0]},A101`)).refused).toEqual([{ line: 1, key: `${prn[0]}/A101`, reason: t("examCell.seatNoTicket") }]);
    await issueHallTickets(ctrl(), winter);
    await db.notification.deleteMany({ where: { schoolId: c.id } });
    const forms = lines((await formsCsv(ctrl(), winter)).csv);
    expect(forms[0]).toEqual(["PRN", "ROLL", "NAME", "PROGRAMME", "SEMESTER", "REGULAR_COURSES", "BACKLOG_COURSES", "FEE", "LATE_FEE", "STATUS"]);
    expect(await page(LogisticsPage, ctrl(), winter)).toContain("Hall tickets with the university's number: 0 of 4.");
  });

  it("each line is used or answered with why; the numbers stand in both files, on the ticket and on the student's page", async () => {
    const got = await save([`PRN,SEAT_NO`, `${prn[0]!.toLowerCase()},a101`, `${prn[1]},A102`, `${prn[4]},A105`, `ZZNOBODY,A106`, `${prn[2]},1.2E+10`, `${prn[3]},HT0001`].join("\n"));
    expect(got).toMatchObject({ saved: 2, cleared: 0, unchanged: 0 });
    expect(got.refused.map((r) => [r.line, r.reason])).toEqual([[4, t("examCell.seatNoStudent")], [5, t("examCell.seatNoStudent")], [6, t("examCell.seatNoShape")], [7, t("examCell.seatNoTaken")]]);
    expect(seatNumbersReport(t, got)).toContain("Seat numbers saved: 2. Taken off: 0. Unchanged: 0. Lines not used: 4.\nLine 4");
    expect(await seats()).toEqual({ s1: "A101", s2: "A102", s3: null, s4: null });
    const forms = lines((await formsCsv(ctrl(), winter)).csv);
    expect(forms[0]!.at(-1)).toBe("SEAT_NO");
    expect(forms.slice(1).map((r) => r.at(-1))).toEqual(["A101", "A102", "", ""]);
    const view = examSessionViewSchema.parse(await sessionView(ctrl(), winter));
    const ticket = view.forms.find((f) => f.studentMembershipId === c.students[0])!.hallTicket!;
    expect(ticket).toMatchObject({ number: "HT0001", universitySeatNo: "A101" });
    const pdf = await renderHallTicketPdf(await hallTicketForPdf(c.ctx("s1"), ticket.id), t, "https://zz.test");
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const words = (await (await (await getDocument({ data: new Uint8Array(pdf) }).promise).getPage(1)).getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ");
    expect(words).toMatch(/Seat number\s+A101\s+Hall ticket number\s+HT0001/);
    const mine = myExamsSchema.parse(await myExams(c.ctx("s1")));
    expect(mine.tickets[0]!.universitySeatNo).toBe("A101");
    expect(await drawn(MyExamsView({ data: mine, t, locale: "en", back: "/student/exams", title: "ZZ" }))).toContain("University seat number A101");
    expect(myExamsSchema.parse(await myExams(c.ctx("s3"))).tickets[0]).not.toHaveProperty("universitySeatNo");
  });

  it("the student is told once, and pasting the same again does and says nothing", async () => {
    const heard = () => db.notification.findMany({ where: { schoolId: c.id }, select: { userId: true, titleKey: true } });
    expect((await heard()).map((n) => [n.userId, n.titleKey]).sort()).toEqual([[c.user.s1, "examCell.notifySeatNo"], [c.user.s2, "examCell.notifySeatNo"]].sort());
    expect(await save(`${prn[0]},A101\n${prn[1]},A102`)).toMatchObject({ saved: 0, unchanged: 2, refused: [] });
    expect(await heard()).toHaveLength(2);
    const logged = await db.auditLog.findMany({ where: { schoolId: c.id, action: "exam.seatNumbers.save" } });
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toContain("A101");
  });

  it("two students' numbers are swapped, one number for two is refused for both, a number kept by another is refused, and one is taken off", async () => {
    expect(await save(`${prn[0]},A102\n${prn[1]},A101`)).toMatchObject({ saved: 2, refused: [] });
    expect(await seats()).toMatchObject({ s1: "A102", s2: "A101" });
    expect((await save(`${prn[2]},A103\n${prn[3]},A103`)).refused.map((r) => r.reason)).toEqual([t("examCell.seatNoShared"), t("examCell.seatNoShared")]);
    expect((await save(`${prn[2]},A103\n${prn[2]},A104`)).refused.map((r) => r.reason)).toEqual([t("examCell.seatNoTwice"), t("examCell.seatNoTwice")]);
    // The first line would free A102 but is refused itself, so the second cannot have it either.
    expect((await save(`${prn[0]},A101\n${prn[2]},A102`)).refused).toHaveLength(2);
    expect(await seats()).toEqual({ s1: "A102", s2: "A101", s3: null, s4: null });
    expect(await save(`${prn[1]},`)).toMatchObject({ saved: 0, cleared: 1 });
    expect(await seats()).toMatchObject({ s2: null });
  });

  it("six hundred numbers pasted one line off are judged in a moment, each line answered", async () => {
    const N = 600;
    const d = await college("Off", { students: 0 });
    const sitting = await d.session("ZZ Off", { students: [] });
    const users = await db.user.createManyAndReturn({ data: Array.from({ length: N }, (_, i) => ({ name: `ZZ Off ${i}`, email: `zz-off-${i}-${d.stamp}@test.invalid` })), select: { id: true } });
    const people = await db.membership.createManyAndReturn({ data: users.map((u) => ({ userId: u.id, schoolId: d.id, role: "STUDENT", status: "ACTIVE" })), select: { id: true } });
    const forms = await db.examForm.createManyAndReturn({ data: people.map((p) => ({ schoolId: d.id, sessionId: sitting, studentMembershipId: p.id, coursesJson: "[]", eligibilityJson: "{}", status: "APPROVED" })), select: { id: true, studentMembershipId: true } });
    const formOf = new Map(forms.map((f) => [f.studentMembershipId, f.id]));
    const no = (i: number) => `UNI${String(i).padStart(4, "0")}`;
    await db.studentProgramme.createMany({ data: people.map((p, i) => ({ schoolId: d.id, studentMembershipId: p.id, programmeId: d.programmeId, schemeId: d.schemeId, entryYear: 2026, prn: `ZZOFF${i}` })) });
    // Each holds the number of the student before.
    await db.hallTicket.createMany({ data: people.map((p, i) => ({ schoolId: d.id, sessionId: sitting, formId: formOf.get(p.id)!, studentMembershipId: p.id, number: `ZZHT${i}`, code: `zz-off-${d.stamp}-${i}`, universitySeatNo: no(i), issuedByUserId: d.user.ctrl! })) });
    const right = people.map((_, i) => `${i === N - 1 ? "ZZNOBODY" : `ZZOFF${i}`},${no(i + 1)}`);
    const before = process.cpuUsage();
    const r = await saveSeatNumbers(d.ctx("ctrl"), sitting, right.join("\n"));
    const spent = process.cpuUsage(before);
    expect(r).toMatchObject({ saved: 0, cleared: 0, unchanged: 0 });
    expect(r.refused).toHaveLength(N);
    expect(r.refused.map((x) => x.line)).toEqual(people.map((_, i) => i + 1));
    expect([r.refused[0]!.reason, r.refused[N - 1]!.reason]).toEqual([t("examCell.seatNoTaken"), t("examCell.seatNoStudent")]);
    expect((spent.user + spent.system) / 1000).toBeLessThan(3000);
    // With the last line right as well, every number moves by one.
    const all = await saveSeatNumbers(d.ctx("ctrl"), sitting, people.map((_, i) => `ZZOFF${i},${no(i + 1)}`).join("\n"));
    expect(all).toMatchObject({ saved: N, refused: [] });
  }, 120_000);

  it("two people pasting at once leave one number to one student", async () => {
    const both = await Promise.all([save(`${prn[2]},A900`), saveSeatNumbers(c.ctx("ctrl2"), winter, `${prn[3]},A900`)]);
    expect(both.map((r) => r.saved).sort()).toEqual([0, 1]);
    expect(both.flatMap((r) => r.refused.map((x) => x.reason))).toEqual([t("examCell.seatNoTaken")]);
    await save(`${prn[2]},\n${prn[3]},`);
  });

  it("the controller alone, not at an autonomous college, not once the session is closed", async () => {
    for (const ctx of [c.ctx("principal"), as(c, "ADMIN"), as(c, "IQAC"), c.ctx("s1")]) expect(await refusalOf(save(`${prn[0]},A1`, ctx))).toMatchObject({ key: "access.wrongRoleForThisAction" });
    session.ctx = c.ctx("principal");
    const post = (body: unknown) => seatDoor(new Request("https://zz.test/x", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ sessionId: winter }) });
    expect((await post({ text: `${prn[0]},A1` })).status).toBe(403);
    session.ctx = ctrl();
    expect((await post({})).status).toBe(422);
    const other = await college("Auto", { autonomous: true, students: 1 });
    const theirs = await other.session("ZZ Own");
    expect(await refusalOf(saveSeatNumbers(other.ctx("ctrl"), theirs, "P1,A1"))).toMatchObject({ key: "examCell.refuseSeatNosAutonomous" });
    // Another college's session is not found.
    expect(await refusalOf(saveSeatNumbers(ctrl(), theirs, "P1,A1"))).toMatchObject({ key: "access.thatContentNoLongerExists" });
    await db.examSession.update({ where: { id: winter }, data: { status: "CLOSED" } });
    expect(await refusalOf(save(`${prn[0]},A1`))).toMatchObject({ key: "examCell.refuseSessionLocked", status: 409 });
    await db.examSession.update({ where: { id: winter }, data: { status: "CONDUCT" } });
  });

  it("the result file that comes back names its student by that number, even where it is another student's roll, and the results go out under it", async () => {
    // The university gave the first student what is the second one's roll number here.
    const roll = (await db.membership.findUniqueOrThrow({ where: { id: c.students[1] }, select: { studentCode: true } })).studentCode!;
    expect(await save(`${prn[0]},${roll}`)).toMatchObject({ saved: 1, refused: [] });
    const done = await importMarks(ctrl(), winter, `SEAT_NO,COURSE_CODE,EXTERNAL\n${roll},ZCA${c.suffix},51\nHT0003,ZCA${c.suffix},53`);
    expect(done).toMatchObject({ created: 2, unmatched: [] });
    expect(done).not.toHaveProperty("universityKept");
    expect(await db.examMark.findMany({ where: { sessionId: winter }, orderBy: { externalMilli: "asc" }, select: { studentMembershipId: true, externalMilli: true } })).toEqual([{ studentMembershipId: c.students[0], externalMilli: 51_000 }, { studentMembershipId: c.students[2], externalMilli: 53_000 }]);
    for (const [i, s] of c.students.slice(0, 4).entries()) for (const k of [c.c1, c.c2]) if (!(k === c.c1 && (i === 0 || i === 2))) await c.mark(winter, k, s, 50_000);
    await runResults(ctrl(), winter);
    const out = lines((await resultsCsv(ctrl(), winter)).csv);
    expect(out[0]![1]).toBe("SEAT_NO");
    expect(Object.fromEntries(out.slice(1).map((r) => [r[0], r[1]]))).toEqual({ [prn[0]!]: roll, [prn[1]!]: "HT0002", [prn[2]!]: "HT0003", [prn[3]!]: "HT0004" });
    expect((await resultPartsCsv(ctrl(), winter)).csv.split("\n")[0]).toContain("SEAT_NO");
  });
});

describe("the university's total and grade", () => {
  let c: College;
  let winter = "";
  const ctrl = () => c.ctx("ctrl");
  const kept = async (n: number, courseId: string) => (await db.examMark.findMany({ where: { sessionId: winter, courseId, studentMembershipId: c.students[n - 1] }, orderBy: { version: "asc" } })).map((m) => [m.version, m.externalMilli, m.universityTotalMilli, m.universityGrade]);
  const file = (rows: [number, "A" | "B", ...(string | number)[]][], head = "PRN,COURSE_CODE,EXTERNAL,TOTAL,GRADE") => [head, ...rows.map(([n, k, ...rest]) => [`ZC${c.students[n - 1]!.slice(-8)}`.toUpperCase(), `ZC${k}${c.suffix}`, ...rest].join(","))].join("\n");
  const differ = async (q = {}) => examDifferencesSchema.parse(await universityDifferences(ctrl(), winter, q));

  beforeAll(async () => {
    on("2026-11-01");
    c = await college("Total", { students: 5 });
    winter = await c.session("ZZ Winter");
  }, 60_000);

  it("reads the two columns where the file has them, and leaves an older file's rows as they were", () => {
    expect(parseResultFile("PRN,COURSE_CODE,EXTERNAL,TOTAL,GRADE\nP1,C1,50,70.5,b+\nP2,C1,AB,AB,").rows.map((r) => r.university)).toEqual([{ totalMilli: 70_500, grade: "b+" }, { totalMilli: null, grade: null }]);
    expect(parseResultFile("PRN,COURSE_CODE,EXTERNAL\nP1,C1,50").rows[0]).not.toHaveProperty("university");
    // One line a part: the course's total repeated is kept, each part's own is not.
    const of = (...totals: (number | null)[]) => universityOf(totals.map((totalMilli) => ({ university: { totalMilli, grade: "B" } })));
    expect(of(70_000, null, 70_000)).toEqual({ universityTotalMilli: 70_000, universityGrade: "B" });
    expect(of(40_000, 30_000)).toEqual({ universityTotalMilli: null, universityGrade: "B" });
    expect(universityOf([{}])).toBeNull();
  });

  it("are kept beside marks imported, typed twice by hand and already there, and change none of them", async () => {
    await c.mark(winter, c.c1, c.students[1]!, 50_000);
    await c.mark(winter, c.c1, c.students[2]!, 50_000);
    // 20 of the college and 50 of the university are 70 here. The file says 70, 71 and, over marks typed as 50, 52 and 72.
    const done = examMarksImportResultSchema.parse(await importMarks(ctrl(), winter, file([[1, "A", 50, 70, "B+"], [2, "A", 50, 71, "B+"], [3, "A", 52, 72, "A"], [4, "A", "AB", "AB", "ABS"], [5, "A", 50, 70, "B+"]])));
    expect(done).toMatchObject({ created: 3, unchanged: 1, universityKept: 5, unmatched: [{ line: 4, reason: t("examCell.importAlreadyEntered") }].map((u) => expect.objectContaining(u)) });
    expect(importReport(t, done)).toContain("The university's own total or grade is kept, results: 5.");
    expect(await kept(2, c.c1)).toEqual([[1, 50_000, 71_000, "B+"]]);
    expect(await kept(3, c.c1)).toEqual([[1, 50_000, 72_000, "A"]]);
    const waiting = await differ();
    expect(waiting).toMatchObject({ run: null, kept: 5, total: 0 });
    expect(text(await page(ResultsPage, ctrl(), winter))).toContain("Totals or grades kept: 5. They are compared once the results are worked out.");
    // The same marks with another total: the total is kept anew and the mark's own time stands, so a run worked out in between is still up to date.
    const times = () => db.examMark.findMany({ where: { sessionId: winter }, orderBy: { id: "asc" }, select: { updatedAt: true } });
    const before = await times();
    later();
    for (const total of [79, 71]) {
      expect(await importMarks(ctrl(), winter, file([[1, "A", 50, 70, "B+"], [2, "A", 50, total, "B+"]]))).toMatchObject({ unchanged: 2, universityKept: 2 });
      expect(await kept(2, c.c1)).toEqual([[1, 50_000, total * 1000, "B+"]]);
    }
    expect(await times()).toEqual(before);
  });

  it("a total that is no number is not kept, and the answer names its lines; AB, a dash and an empty box say there is none", async () => {
    expect(parseResultFile("PRN,COURSE_CODE,EXTERNAL,TOTAL\nP1,C1,50,70/100\nP2,C1,AB,ab\nP3,C1,50,-\nP4,C1,50,\nP5,C1,50,70\nP6,C1,50,-5").unread).toEqual([2, 7]);
    expect(parseResultFile("PRN,COURSE_CODE,EXTERNAL\nP1,C1,50").unread).toEqual([]);
    const at = await c.session("ZZ Unread");
    // The third line is refused whole, for its marks, and the fourth, as nobody has its number: each is named once, there.
    const done = examMarksImportResultSchema.parse(await importMarks(ctrl(), at, `${file([[1, "A", 50, "70/100", "B+"], [2, "A", 50, 70, "B+"], [3, "A", "fifty", "70/100", "B+"]])}\nZZNOBODY,ZCA${c.suffix},50,70/100,B+`));
    expect(done).toMatchObject({ created: 2, unmatched: [{ line: 4 }, { line: 5 }], totalsUnread: [2] });
    expect(importReport(t, done)).toContain(t("examCell.importTotalsUnread", { count: 1, lines: "2" }));
    expect(await db.examMark.findFirstOrThrow({ where: { sessionId: at, studentMembershipId: c.students[0] } })).toMatchObject({ externalMilli: 50_000, universityTotalMilli: null, universityGrade: "B+" });
    const clean = await importMarks(ctrl(), at, file([[2, "A", 50, 70, "B+"]]));
    expect(clean).not.toHaveProperty("totalsUnread");
    expect(importReport(t, { ...done, totalsUnread: Array.from({ length: 21 }, (_, i) => i + 2) })).toContain("20, 21 …");
  });

  it("what differs from the run is listed, nothing is changed by it, and a result held back is counted and not named", async () => {
    for (const s of c.students) await c.mark(winter, c.c2, s, 50_000);
    await holdResult(ctrl(), winter, { studentMembershipId: c.students[4]!, reason: "UNFAIR_MEANS_OPEN" });
    await runResults(ctrl(), winter);
    const ours = await db.courseResult.findFirstOrThrow({ where: { studentMembershipId: c.students[0], courseId: c.c1 }, select: { totalMilli: true, grade: true } });
    expect(ours.totalMilli).toBe(70_000);
    // The university's letters are the scheme's own here, so that the totals alone differ.
    await db.examMark.updateMany({ where: { sessionId: winter, universityGrade: "B+" }, data: { universityGrade: ` ${ours.grade.toLowerCase()}` } });
    const found = await differ();
    expect(found).toMatchObject({ run: { number: 1 }, kept: 5, compared: 4, notInRun: 1, total: 2 });
    expect(found.rows.map((r) => [r.studentMembershipId, r.universityTotalMilli, r.totalMilli, r.totalDiffers, r.gradeDiffers])).toEqual([[c.students[1], 71_000, 70_000, true, false], [c.students[2], 72_000, 70_000, true, ours.grade !== "A"]]);
    expect(JSON.stringify(found)).not.toMatch(new RegExp(`${c.students[4]}|UNFAIR|held`));
    const html = text(await page(ResultsPage, ctrl(), winter));
    expect(html).toContain("Different: 2, of 4 compared with run 1.");
    expect(html).toContain("Results of the file that this run does not have: 1. They are not compared.");
    expect((await db.courseResult.findFirstOrThrow({ where: { studentMembershipId: c.students[1], courseId: c.c1 } })).totalMilli).toBe(70_000);
    session.ctx = as(c, "ADMIN");
    const answer = await differencesDoor(new Request("https://zz.test/x?page=9"), { params: Promise.resolve({ sessionId: winter }) });
    expect((await answer.json()) as object).toMatchObject({ total: 2, page: 1 });
    session.ctx = as(c, "IQAC");
    expect((await differencesDoor(new Request("https://zz.test/x"), { params: Promise.resolve({ sessionId: winter }) })).status).toBe(403);
  });

  it("of a course marked by parts are read from its lines together", async () => {
    const parts = ["TH", "PR"].map((key) => ({ key, name: `ZZ ${key}`, short: key, kind: "WRITTEN", head: null, givenBy: "EXAMINATION", max: 50, minPercent: 40 }));
    const code = `ZCP${c.suffix}`;
    const byParts = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code, name: "ZZ Parts", semester: 1, creditsL: 3, marksPlan: JSON.stringify(marksPlanSchema.parse({ parts, heads: [], minPercent: 40, resit: "PARTS" })) }, select: { id: true } })).id;
    const at = await c.session("ZZ Parts", { courses: [{ courseId: byParts, kind: "REGULAR" }], students: c.students.slice(0, 1) });
    const send = (th: number, total: number | string) => importMarks(ctrl(), at, ["PRN,COURSE_CODE,PART,MARKS,TOTAL,GRADE", ...[["TH", th], ["PR", 25]].map(([part, mark]) => [`ZC${c.students[0]!.slice(-8)}`.toUpperCase(), code, part, mark, total, "B"].join(","))].join("\n"));
    const held = async () => db.examMark.findMany({ where: { sessionId: at }, select: { version: true, universityTotalMilli: true, universityGrade: true } });
    expect(await send(30, 55)).toMatchObject({ created: 1, universityKept: 1 });
    expect(await held()).toEqual([{ version: 1, universityTotalMilli: 55_000, universityGrade: "B" }]);
    expect(await send(30, 56)).toMatchObject({ unchanged: 1, universityKept: 1 });
    expect(await send(31, "")).toMatchObject({ updated: 1, universityKept: 1 });
    expect(await held()).toEqual([{ version: 1, universityTotalMilli: null, universityGrade: "B" }]);
  });

  it("outlive a later version of the mark, which carries neither, and give way to a file whose marks replaced theirs", async () => {
    await db.examMark.create({ data: { schoolId: c.id, sessionId: winter, courseId: c.c1, studentMembershipId: c.students[1]!, externalMilli: 51_000, matched: true, source: "GRACE", version: 2, enteredByUserId: c.user.ctrl! } });
    later();
    await runResults(ctrl(), winter);
    expect((await differ()).rows.map((r) => r.studentMembershipId)).toEqual([c.students[2]]);
    // The first student's marks come again without the two columns: the total was of the marks before.
    await importMarks(ctrl(), winter, file([[1, "A", 45]], "PRN,COURSE_CODE,EXTERNAL"));
    expect(await kept(1, c.c1)).toEqual([[1, 45_000, null, null]]);
  });

  it("after the publication a newer file without totals leaves nothing to compare: the old total was of the old marks", async () => {
    const at = await c.session("ZZ Newer");
    for (const s of c.students) await c.mark(at, c.c2, s, 50_000);
    // 20 of the college with 50 and with 55: the file's totals are right.
    await importMarks(ctrl(), at, file(c.students.map((_, i) => [i + 1, "A", 50, 70]), "PRN,COURSE_CODE,EXTERNAL,TOTAL"));
    await publishRun(ctrl(), at, (await runResults(ctrl(), at)).id!);
    const compared = async () => universityDifferences(ctrl(), at);
    expect(await compared()).toMatchObject({ kept: 5, total: 0 });
    // Two marks revised: one line without a total, one with it.
    await importMarks(ctrl(), at, file([[1, "A", 55]], "PRN,COURSE_CODE,EXTERNAL"));
    await importMarks(ctrl(), at, file([[2, "A", 55, 76]], "PRN,COURSE_CODE,EXTERNAL,TOTAL"));
    later();
    await runResults(ctrl(), at, "ZZ revised");
    const now = await compared();
    expect(now.rows.map((r) => [r.studentMembershipId, r.universityTotalMilli, r.totalMilli])).toEqual([[c.students[1], 76_000, 75_000]]);
    expect(now).toMatchObject({ kept: 4, compared: 4, total: 1 });
    // A grace or a correction over the newest file's mark passes its total on, as before.
    await db.examMark.create({ data: { schoolId: c.id, sessionId: at, courseId: c.c1, studentMembershipId: c.students[1]!, externalMilli: 55_000, matched: true, source: "GRACE", version: 3, enteredByUserId: c.user.ctrl! } });
    expect(await compared()).toMatchObject({ kept: 4, total: 1 });
  });
});

describe("a small group's result", () => {
  const rows = (...of: [string, number, number][]) => hideSmall(of.map(([key, appeared, passed]) => ({ key, label: key, appeared, passed })));
  const hidden = (r: ResultGroupRow[]) => r.filter((x) => x.passed === null && x.passRatePercent === null).map((x) => x.key);

  it("is hidden under five, and shown at five", () => {
    expect(rows(["F", 5, 4], ["M", 20, 10])).toEqual([{ key: "F", label: "F", appeared: 5, passed: 4, passRatePercent: 80 }, { key: "M", label: "M", appeared: 20, passed: 10, passRatePercent: 50 }]);
    expect(rows(["F", 4, 3], ["M", 20, 10])[0]).toEqual({ key: "F", label: "F", appeared: 4, passed: null, passRatePercent: null });
  });

  it("cannot be worked out from the total and the others", () => {
    // Alone: the total less the rest is its own, so the next smallest goes with it.
    expect(hidden(rows(["SC", 3, 2], ["OBC", 12, 9], ["GENERAL", 40, 30]))).toEqual(["SC", "OBC"]);
    // Two of two each are four students together: still too few.
    expect(hidden(rows(["SC", 2, 1], ["ST", 2, 1], ["OBC", 12, 9], ["GENERAL", 40, 30]))).toEqual(["SC", "ST", "OBC"]);
    expect(hidden(rows(["SC", 3, 1], ["ST", 4, 2], ["OBC", 12, 9]))).toEqual(["SC", "ST"]);
    // Seven who all passed say that each of the two groups did.
    expect(hidden(rows(["SC", 3, 3], ["ST", 4, 4], ["OBC", 12, 9], ["GENERAL", 40, 30]))).toEqual(["SC", "ST", "OBC"]);
    expect(hidden(rows(["F", 5, 5], ["M", 9, 9]))).toEqual([]);
    expect(rows()).toEqual([]);
  });
});

describe("results by programme, gender and category, and the rank list", () => {
  let c: College;
  let second = "";
  let winter = "";
  const N = 14;
  const read = async (ctx: ActiveContext, q: Record<string, string> = {}) => {
    session.ctx = ctx;
    const res = await analyticsDoor(new Request(`https://zz.test/x?${new URLSearchParams({ termId: c.term, ...q })}`));
    return { status: res.status, data: res.status === 200 ? examAnalyticsSchema.parse(await res.json()) : null };
  };
  const brief = (rows: ResultGroupRow[] | undefined) => rows?.map((r) => [r.label, r.appeared, r.passed, r.passRatePercent]);

  /** s1–s8 sit the first programme's fifth semester, s9–s14 the second's first. */
  beforeAll(async () => {
    on("2026-12-20");
    c = await college("Groups", { students: N });
    const dept = (await db.programme.findUniqueOrThrow({ where: { id: c.programmeId }, select: { departmentId: true } })).departmentId;
    const made2 = await db.programme.create({ data: { schoolId: c.id, departmentId: dept, code: `ZCQ${c.suffix}`, name: "ZZ Second", level: "UG", durationYears: 4, regulator: "AICTE", attendanceThreshold: 75, schemes: { create: { schoolId: c.id, name: "ZZ Second scheme", effectiveYear: 2024, passingRules: "{}" } } }, select: { id: true, schemes: { select: { id: true } } } });
    second = made2.id;
    // The first programme runs three years, so its fifth semester's own papers are of its final year.
    await db.course.updateMany({ where: { id: { in: [c.c1, c.c2] } }, data: { semester: 5 } });
    const c3 = (await db.course.create({ data: { schoolId: c.id, schemeId: made2.schemes[0]!.id, code: `ZCC${c.suffix}`, name: "ZZ Third", semester: 1, creditsL: 3 }, select: { id: true } })).id;
    await db.studentProgramme.updateMany({ where: { studentMembershipId: { in: c.students.slice(8) } }, data: { programmeId: second, schemeId: made2.schemes[0]!.id } });
    // Three women, one with no gender on record; three of SC, the rest OBC and general.
    for (const [i, s] of c.students.entries()) await db.pupilRecord.create({ data: { schoolId: c.id, studentMembershipId: s, gender: i < 3 ? "F" : i === 13 ? null : "M", category: i < 3 ? "SC" : i < 8 ? "OBC" : i < 13 ? "GENERAL" : null } });
    winter = await c.session("ZZ Winter", { status: "PUBLISHED", students: [], courses: [] });
    const run = await db.resultRun.create({ data: { schoolId: c.id, sessionId: winter, number: 1, status: "PUBLISHED", computedAt: new Date(), publishedAt: new Date(), computedByUserId: c.user.ctrl!, summaryJson: "{}" }, select: { id: true } });
    const paper = (n: number, courseId: string, status = "PASS", kind = "REGULAR") => ({ schoolId: c.id, runId: run.id, studentMembershipId: c.students[n - 1]!, courseId, kind, creditsTenths: 30, internalMilli: 20_000, externalMilli: 50_000, totalMilli: 70_000, maxMilli: 100_000, grade: status === "PASS" ? "A" : status === "ABSENT" ? "AB" : "F", pointsTenths: status === "PASS" ? 80 : 0, status });
    const old = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ZCO${c.suffix}`, name: "ZZ Old", semester: 1, creditsL: 3 }, select: { id: true } })).id;
    await db.courseResult.createMany({
      data: [
        // 1 to 4 pass both; 5 fails one; 6 was barred from the second; 7 missed it, no form sent; 8 passes both and fails an old paper.
        ...[1, 2, 3, 4, 8].flatMap((n) => [paper(n, c.c1), paper(n, c.c2)]),
        paper(5, c.c1), paper(5, c.c2, "FAIL"), paper(6, c.c1), paper(7, c.c1), paper(8, old, "FAIL", "BACKLOG"),
        // 9 to 12 pass, 13 fails, 14 never sat.
        ...[9, 10, 11, 12].map((n) => paper(n, c3)), paper(13, c3, "FAIL"), paper(14, c3, "ABSENT"),
      ],
    });
    const sgpa = [9.1, 8.5, 9.1, 7, 5, 6, 8, 9.9, 7.2, 7.2, 7.2, 8, 3, 0];
    await db.termResult.createMany({ data: c.students.map((s, i) => ({ schoolId: c.id, runId: run.id, termId: c.term, studentMembershipId: s, sgpaHundredths: Math.round(sgpa[i]! * 100), creditsAttemptedTenths: 60, creditsEarnedTenths: 60, status: [5, 6, 8].includes(i + 1) ? "ATKT" : i >= 12 ? "FAIL" : "PASS" })) });
    await db.examForm.create({ data: { schoolId: c.id, sessionId: winter, studentMembershipId: c.students[5]!, coursesJson: JSON.stringify([{ courseId: c.c1, kind: "REGULAR" }, { courseId: c.c2, kind: "REGULAR", mark: "BARRED" }]), eligibilityJson: "{}", status: "APPROVED" } });
    await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: c.students[6]!, courseId: c.c2, firstFailedSessionId: winter, firstFailedAt: new Date(), attempts: 0, missedJson: JSON.stringify([{ sessionId: winter, reason: "NOT_SENT", percent: null, threshold: null, on: "2026-12-20" }]) } });
  }, 60_000);

  it("counts each student once, by programme and in the final year, as the accreditation report does", async () => {
    const { data } = await read(c.ctx("ctrl"));
    const first = data!.groups!.byProgramme.find((p) => p.key === c.programmeId)!;
    // Of eight, 1 to 4 and 8: the old paper that 8 failed is no paper of this term's own; the two not entered did not pass all.
    expect([first.appeared, first.passed, first.passRatePercent]).toEqual([8, 5, 62.5]);
    // The one who was absent did not appear.
    expect(brief(data!.groups!.byProgramme.filter((p) => p.key === second))).toEqual([[`ZCQ${c.suffix} · ZZ Second`, 5, 4, 80]]);
    expect(brief([data!.groups!.all])).toEqual([["All students", 13, 9, 69.2]]);
    const [year] = await resultsOfYears(c.id, [2026]);
    expect(year!.appeared).toBe(8);
    expect(data!.groups!.finalYear).toMatchObject({ year: "2026-27", all: { appeared: 8, passed: year!.passed }, byProgramme: [{ key: c.programmeId, appeared: 8, passed: year!.passed }] });
  });

  it("three women's result is not shown, nor what would give it away, on the page, at the door or in the file", async () => {
    const { data } = await read(c.ctx("principal"));
    expect(brief(data!.groups!.byGender)).toEqual([["Women", 3, null, null], ["Men", 10, null, null]]);
    // SC, three who all passed; OBC, five; the general, five. All of the hidden ones would still say it of SC until everybody is in.
    expect(data!.groups!.byCategory!.find((r) => r.key === "SC")).toMatchObject({ appeared: 3, passed: null });
    expect(data!.groups!.byCategory!.filter((r) => r.passed === null).length).toBeGreaterThan(1);
    session.ctx = c.ctx("principal");
    const html = text(await drawn(await AnalyticsPage({ searchParams: Promise.resolve({ term: c.term }) })));
    expect(html).toContain("|Women|3|Not shown|");
    expect(html).toContain("A result held back is in no figure on this page.");
    const csv = lines((await analysisCsv(c.ctx("principal"), { termId: c.term })).csv);
    expect(csv.find((r) => r[2] === "Women")!.slice(3)).toEqual(["3", "HIDDEN", "HIDDEN", ""]);
    expect(csv.some((r) => r[1] === "FINAL_YEAR 2026-27")).toBe(true);
    // 1 to 4 and 8 two each, 5 to 7 one each, 9 to 12 one each.
    expect(csv.find((r) => r[1] === "GRADE" && r[2] === "A")!.at(-1)).toBe("17");
  });

  it("gender and category are the exam cell's, the quality cell's and the principal's to read; names of students are not the quality cell's", async () => {
    for (const ctx of [c.ctx("ctrl"), c.ctx("principal"), as(c, "IQAC")]) expect((await read(ctx)).data!.groups).toHaveProperty("byGender");
    const office = (await read(as(c, "ADMIN"), { programmeId: second })).data!;
    expect(office.groups).not.toHaveProperty("byGender");
    expect(office.groups).not.toHaveProperty("byCategory");
    expect(office.rankList!.total).toBe(4);
    expect((await analysisCsv(as(c, "ADMIN"), { termId: c.term })).csv).not.toMatch(/GENDER|CATEGORY/);
    expect((await read(as(c, "IQAC"), { programmeId: second })).data).not.toHaveProperty("rankList");
    session.ctx = as(c, "IQAC");
    expect((await fileDoor(new Request(`https://zz.test/x?file=RANKS&termId=${c.term}`))).status).toBe(403);
    const desk = await drawn(await AnalyticsPage({ searchParams: Promise.resolve({ term: c.term, programme: second }) }));
    expect(desk).not.toContain('id="ranks"');
    expect(desk).not.toContain('href="/exam-cell"');
    for (const role of ["FACULTY", "HOD", "STUDENT", "TPO"]) {
      expect((await read(as(c, role))).status).toBe(403);
      expect(await refusalOf(resultGroups(as(c, role), { termId: c.term }))).toMatchObject({ key: "access.wrongRoleForThisAction" });
    }
  });

  it("a programme's rank list: the best first, equal averages share a place, and nobody who failed, was barred or missed a paper", async () => {
    const list = (await read(c.ctx("ctrl"), { programmeId: c.programmeId })).data!.rankList!;
    expect(list).toMatchObject({ semester: 5, semesters: [5], by: "SGPA", total: 4, notRanked: 4 });
    expect(list.rows.map((r) => [r.rank, r.studentMembershipId, r.value])).toEqual([[1, c.students[0], 9.1], [1, c.students[2], 9.1], [3, c.students[1], 8.5], [4, c.students[3], 7]]);
    session.ctx = c.ctx("ctrl");
    const html = text(await drawn(await AnalyticsPage({ searchParams: Promise.resolve({ term: c.term, programme: second }) })));
    expect(html).toContain("Semester 1. In the list: 4. Sat and not in the list: 1.");
    expect(html).toContain("A: 4 (80%) · F: 1 (20%)");
    const file = await drawn(await AnalysisExportPage({ searchParams: Promise.resolve({ term: c.term, kind: "ranks", programme: c.programmeId }) }));
    expect(file).toContain("TERM,PROGRAMME,SEMESTER,RANK,PRN,ROLL,NAME,AVERAGE,AVERAGE_OF");
    const all = lines((await analysisCsv(c.ctx("ctrl"), { termId: c.term, file: "RANKS" })).csv).slice(1);
    expect(all.map((r) => r[3])).toEqual(["1", "1", "3", "4", "1", "2", "2", "2"]);
  });

  it("a programme that classes by the percentage of marks is ranked by it", async () => {
    const before = (await db.scheme.findUniqueOrThrow({ where: { id: c.schemeId }, select: { passingRules: true } })).passingRules;
    await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify({ ...JSON.parse(before!), classBy: "PERCENT", percentBands: [{ cls: "FIRST", minPercent: 60 }] }) } });
    await db.courseResult.updateMany({ where: { studentMembershipId: c.students[3], courseId: c.c1 }, data: { totalMilli: 90_000 } });
    // 70.003 is printed 70.00, as the two beside it.
    await db.courseResult.updateMany({ where: { studentMembershipId: c.students[0], courseId: c.c1 }, data: { totalMilli: 70_006 } });
    const list = (await read(c.ctx("ctrl"), { programmeId: c.programmeId })).data!.rankList!;
    await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: before } });
    expect(list.by).toBe("PERCENT");
    expect(list.rows.map((r) => [r.rank, r.value])).toEqual([[1, 80], [2, 70], [2, 70], [2, 70]]);
    expect(list.rows[0]!.studentMembershipId).toBe(c.students[3]);
  });

  it("a term without a result has empty tables, another college's term too, and a school has no such page", async () => {
    const empty = await db.academicTerm.create({ data: { schoolId: c.id, name: `ZZ Next ${c.stamp}`, academicYear: "2027-28", startsOn: "2027-07-01", endsOn: "2027-11-30", registrationOpensOn: "2027-07-01", registrationClosesOn: "2027-07-15" }, select: { id: true } });
    const none = await resultGroups(c.ctx("ctrl"), { termId: empty.id, programmeId: second });
    expect(none).toMatchObject({ groups: { all: { appeared: 0, passed: null }, byProgramme: [], byGender: [], finalYear: null, grades: [] } });
    expect(none).not.toHaveProperty("rankList");
    session.ctx = c.ctx("ctrl");
    expect(await drawn(await AnalyticsPage({ searchParams: Promise.resolve({ term: empty.id }) }))).toContain("No published results yet.");
    const other = await college("Other", { students: 1 });
    expect((await resultGroups(other.ctx("ctrl"), { termId: c.term })).groups!.all.appeared).toBe(0);
    await db.schoolModule.deleteMany({ where: { schoolId: other.id, module: "EXAMS" } });
    expect(await refusalOf(resultGroups(other.ctx("ctrl"), { termId: other.term }))).toBeTruthy();
  });

  it("a student whose result is held back is in no table and no list, and comes in with the corrected run", async () => {
    const d = await college("Held", { students: 6 });
    const s = await d.session("ZZ Winter");
    for (const k of [d.c1, d.c2]) for (const st of d.students) await d.mark(s, k, st, 50_000);
    await holdResult(d.ctx("ctrl"), s, { studentMembershipId: d.students[5]!, reason: "UNFAIR_MEANS_OPEN" });
    const run = await runResults(d.ctx("ctrl"), s);
    await publishRun(d.ctx("ctrl"), s, run.id!);
    const got = await resultGroups(d.ctx("ctrl"), { termId: d.term, programmeId: d.programmeId });
    expect(got.groups!.all).toMatchObject({ appeared: 5, passed: 5 });
    expect(got.rankList).toMatchObject({ total: 5, notRanked: 0 });
    expect(JSON.stringify(got)).not.toMatch(new RegExp(`${d.students[5]}|UNFAIR`));
    expect(got.groups!.grades).toEqual([expect.objectContaining({ papers: 10, percent: 100 })]);
    // Of four students the grades would tell what the tables hide.
    for (const table of ["courseResult", "termResult"] as const) await (db[table] as { deleteMany(a: object): Promise<unknown> }).deleteMany({ where: { runId: run.id!, studentMembershipId: d.students[0]! } });
    expect((await resultGroups(d.ctx("ctrl"), { termId: d.term, programmeId: d.programmeId })).groups).toMatchObject({ all: { appeared: 4, passed: null }, byProgramme: [{ appeared: 4, passed: null }], grades: [] });
    // Nor does the quality cell read it from the tables of papers beside them; the exam cell's own figures stay whole.
    const own = await examAnalytics(d.ctx("ctrl"), d.term);
    expect([own.byCourse.map((x) => [x.appeared, x.passed]), own.trend.length]).toEqual([[[4, 4], [4, 4]], 1]);
    expect(own).not.toHaveProperty("smallLeftOut");
    expect(await examAnalytics(as(d, "IQAC"), d.term)).toMatchObject({ byCourse: [], byFaculty: [], byDivision: [], trend: [], smallLeftOut: 3 });
    session.ctx = as(d, "IQAC");
    const html = text(await drawn(await AnalyticsPage({ searchParams: Promise.resolve({ term: d.term }) })));
    expect(html).toContain("as their results are fewer than 5, or would tell such a result: 3.");
    expect(html).not.toMatch(/4 of 4|100%/);
    const cut = (await analysisCsv(as(d, "IQAC"), { termId: d.term })).csv;
    expect(cut).toContain("NOT_LISTED,3 UNDER 5,,HIDDEN,HIDDEN,");
    expect(cut).not.toContain("COURSE,");
  });
});

describe("one student's result, worked out from the figures the quality cell is given", () => {
  /** Sixteen students of one teacher: seven sat the first course and all passed, the eighth sat the second alone and failed. */
  const made8 = async (tag: string, sat: { c1: boolean[]; c2: Record<number, boolean> }) => {
    on("2026-12-20");
    const d = await college(tag, { students: 16 });
    const teacher = await db.user.create({ data: { name: `ZZ Teacher ${tag}`, email: `zz-teacher-${tag}-${d.stamp}@test.invalid` }, select: { id: true } });
    const m = await db.membership.create({ data: { userId: teacher.id, schoolId: d.id, role: "FACULTY", status: "ACTIVE" }, select: { id: true } });
    const divisions: string[] = [];
    for (const name of ["A", "B"]) {
      const k = await db.class.create({ data: { schoolId: d.id, name: `ZZ ${tag} ${name}`, joinCode: `Z${name}${d.suffix}` }, select: { id: true } });
      divisions.push((await db.division.create({ data: { schoolId: d.id, classId: k.id, programmeId: d.programmeId, yearOfStudy: 1, academicYear: "2026-27" }, select: { id: true } })).id);
    }
    await db.courseOffering.updateMany({ where: { id: { in: [d.o1, d.o2] } }, data: { facultyMembershipId: m.id, divisionId: divisions[0]! } });
    const winter = await d.session("ZZ Winter", { status: "PUBLISHED", students: [], courses: [] });
    const run = await db.resultRun.create({ data: { schoolId: d.id, sessionId: winter, number: 1, status: "PUBLISHED", computedAt: new Date(), publishedAt: new Date(), computedByUserId: d.user.ctrl!, summaryJson: "{}" }, select: { id: true } });
    const paper = (n: number, courseId: string, pass: boolean) => ({ schoolId: d.id, runId: run.id, studentMembershipId: d.students[n]!, courseId, kind: "REGULAR", creditsTenths: 30, internalMilli: 20_000, externalMilli: 50_000, totalMilli: 70_000, maxMilli: 100_000, grade: pass ? "A" : "F", pointsTenths: pass ? 90 : 0, status: pass ? "PASS" : "FAIL" });
    const rows = [...sat.c1.map((pass, n) => paper(n, d.c1, pass)), ...Object.entries(sat.c2).map(([n, pass]) => paper(Number(n), d.c2, pass))];
    await db.courseResult.createMany({ data: rows as never });
    const sitters = [...new Set(rows.map((r) => r.studentMembershipId))];
    await db.termResult.createMany({ data: sitters.map((s) => ({ schoolId: d.id, runId: run.id, termId: d.term, studentMembershipId: s, sgpaHundredths: 800, creditsAttemptedTenths: 30, creditsEarnedTenths: 30, status: rows.some((r) => r.studentMembershipId === s && r.status === "FAIL") ? "FAIL" : "PASS" })) });
    const register = (n: number, offeringId: string) => db.courseRegistration.create({ data: { schoolId: d.id, studentMembershipId: d.students[n]!, offeringId, termId: d.term, kind: "CORE" } });
    return { d, divisions, m, register };
  };
  const figures = (rows: { appeared: number; passed: number | null }[]) => rows.map((r) => [r.appeared, r.passed]);

  it("a course left out is in no other figure from which it could be told, on the page, at the door and in the file", async () => {
    const { d, register } = await made8("Alone", { c1: [true, true, true, true, true, true, true], c2: { 7: false } });
    for (let n = 0; n < 7; n += 1) await register(n, d.o1);
    await register(7, d.o2);
    const cell = await examAnalytics(d.ctx("ctrl"), d.term);
    expect([figures(cell.byFaculty), figures(cell.byDivision), cell.trend.map((x) => x.appeared)]).toEqual([[[8, 7]], [[8, 7]], [8]]);
    expect((await resultGroups(d.ctx("ctrl"), { termId: d.term })).groups!.all).toMatchObject({ appeared: 8, passed: 7 });

    const a = await examAnalytics(as(d, "IQAC"), d.term);
    expect(figures(a.byCourse)).toEqual([[7, 7]]);
    expect([figures(a.byFaculty), figures(a.byDivision)]).toEqual([[[7, 7]], [[7, 7]]]);
    // Eight sat the examination and seven passed everything: with the course of seven, that is the eighth.
    expect(a.trend).toEqual([]);
    expect(a).toMatchObject({ smallLeftOut: 2, papersNotCounted: 1 });
    const { groups } = await resultGroups(as(d, "IQAC"), { termId: d.term });
    expect([groups!.all.passed, groups!.byProgramme.map((x) => x.passed), groups!.byGender!.map((x) => x.passed)]).toEqual([null, [null], [null]]);
    expect(groups!.grades).toEqual([expect.objectContaining({ grade: "A", papers: 7, percent: 100 })]);
    const file = (await analysisCsv(as(d, "IQAC"), { termId: d.term })).csv;
    expect(file).toContain("NOT_COUNTED,FACULTY AND DIVISION,1,HIDDEN,HIDDEN,");
    expect(file).not.toMatch(/,8,7,|,F,/);
    session.ctx = as(d, "IQAC");
    const html = text(await drawn(await AnalyticsPage({ searchParams: Promise.resolve({ term: d.term }) })));
    expect(html).toContain("or would tell such a result: 2. Papers not counted for a teacher or a division, for the same reason: 1.");
    expect(html).not.toMatch(/7 of 8|87\.5/);
  }, 60_000);

  it("a course is shown whole, and of its two divisions neither where one has a single student; a session with other failures stays", async () => {
    // The first course: ten sat, nine in one division and one in the other, who failed; two more failed beside them.
    const { d, divisions, register } = await made8("Split", { c1: [true, true, true, true, true, true, true, false, false, false], c2: { 10: true, 11: true, 12: true, 13: true, 14: true, 15: false } });
    const other = await db.courseOffering.create({ data: { schoolId: d.id, termId: d.term, courseId: d.c1, divisionId: divisions[1]! }, select: { id: true } });
    for (let n = 0; n < 9; n += 1) await register(n, d.o1);
    await register(9, other.id);
    for (let n = 10; n < 16; n += 1) await register(n, d.o2);
    const a = await examAnalytics(as(d, "IQAC"), d.term);
    expect(figures(a.byCourse).sort((x, y) => x[0]! - y[0]!)).toEqual([[6, 5], [10, 7]]);
    // The first division keeps its other course alone; the second has nothing left to show.
    expect(figures(a.byDivision)).toEqual([[6, 5]]);
    expect(figures(a.byFaculty)).toEqual([[6, 5]]);
    expect(a).toMatchObject({ smallLeftOut: 1, papersNotCounted: 10 });
    expect(a.trend.map((x) => x.appeared)).toEqual([16]);
    expect((await resultGroups(as(d, "IQAC"), { termId: d.term })).groups!.all).toMatchObject({ appeared: 16, passed: 12 });
    expect(figures((await examAnalytics(d.ctx("ctrl"), d.term)).byDivision).sort((x, y) => x[0]! - y[0]!)).toEqual([[1, 0], [15, 12]]);
  }, 60_000);
});
