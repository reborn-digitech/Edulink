/**
 * A session's results by part, wherever they are read (24 December 2026): the exam cell's page with the figures to confirm
 * before a first publication, the second file, the department's and the college's figures, and the first-year index by
 * the students who went on. A course without its own table of marks reads as it did, and all of it is shut to colleges.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActiveContext } from "@/lib/session";

(globalThis as { React?: typeof React }).React = React;
const shut = vi.hoisted(() => ({ open: false }));
const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/lib/marks-plan", async (original) => {
  const real = await original<typeof import("@/lib/marks-plan")>();
  return { ...real, get MARKS_PLAN_OPEN() { return shut.open; } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.mock("@/lib/api-roles", async (original) => ({ ...(await original<object>()), requireApiRoles: async () => who.ctx }));

import { examResultsSchema, marksPlanSchema, nbaSetUpSchema, proceeded, type CourseResultView, type GivenBy, type MarksPlan, type PartKind, type Resit } from "@edulink/contracts";
import { hodHome } from "@/lib/academics-homes";
import { creditTenthsOf } from "@/lib/academics-rules";
import { examAnalytics, passRateByOffering, RESULT_EXPORT_COLUMNS, resultPartsCsv, resultsCsv, resultsForDepartment, resultsView, runResults } from "@/lib/exam-cell-marks";
import { gradingTableOf, rulesOf } from "@/lib/exam-cell-rules";
import type { Locale } from "@/lib/i18n/locales";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { judgeByPlan, type MarksByPart } from "@/lib/marks-plan";
import { nbaReportFacts } from "@/lib/nba-facts";
import { performance } from "@/lib/nba-rules";
import { ToastProvider } from "@/components/ui/toast";
import { CourseParts, missedLines, partLines } from "@/components/exam-cell/course-parts";
import { db, makeCollege, type College } from "./ta-college-exam-cell-fixture";

const t = translator("en");
type P = [key: string, name: string, givenBy: GivenBy, max: number, minPercent: number | null, head?: string | null, kind?: PartKind];
const IN = "COLLEGE" as const;
const EX = "EXAMINATION" as const;
const planOf = (parts: P[], heads: [string, string, number | null][], minPercent: number | null, resit: Resit = "PARTS"): MarksPlan =>
  marksPlanSchema.parse({ parts: parts.map(([key, name, givenBy, max, min, head = null, kind = "WRITTEN"]) => ({ key, name, short: key, kind, head, givenBy, max, minPercent: min })), heads: heads.map(([key, name, min]) => ({ key, name, minPercent: min })), minPercent, resit });
/** The Maharashtra board's diploma course: theory 30 + 70 with one pass mark of 40, class practical and self-learning of 25 with 10 each. */
const DIPLOMA = planOf([["FATH", "Theory tests", IN, 30, null, "T"], ["SATH", "Theory paper", EX, 70, null, "T"], ["FAPR", "Class practical", IN, 25, 40, null, "PRACTICAL"], ["SLA", "Self-learning", IN, 25, 40, null, "TERM_WORK"]], [["T", "Theory", 40]], null);
const VTU = planOf([["CIE", "College tests", IN, 50, 40], ["SEE", "Paper", EX, 50, 35]], [], 40);
const THREE = planOf([["IN", "Tests", IN, 30, 40], ["TH", "Written paper", EX, 70, 40], ["PR", "Practical", EX, 25, 40, null, "PRACTICAL"]], [], 40);
const GRADES = gradingTableOf(JSON.stringify([["A", 8, 75], ["B", 7, 60], ["C", 6, 50], ["D", 4, 40], ["F", 0, 0]].map(([grade, points, minPercent]) => ({ grade, points, minPercent }))));
const RULES = { minPercentPerCourse: 40, atktLimit: 2, totalCredits: 120, internalMax: 30, externalMax: 70 };
const MAY = { runId: "zzmay", sessionName: "ZZ May 2026" };
const got = (m: Record<string, number | null>, carried: Record<string, number> = {}, grace: Record<string, number> = {}): MarksByPart =>
  Object.fromEntries([...Object.entries(m).map(([k, v]) => [k, { milli: v === null ? null : v * 1000, absent: v === null, graceMilli: (grace[k] ?? 0) * 1000, carriedFrom: null }]), ...Object.entries(carried).map(([k, v]) => [k, { milli: v * 1000, absent: false, graceMilli: 0, carriedFrom: MAY }])]);
const judged = (plan: MarksPlan, m: MarksByPart) => judgeByPlan(plan, m, rulesOf(JSON.stringify(RULES)), GRADES);
/** A course as a result shows it. */
const shown = (plan: MarksPlan, m: MarksByPart): Pick<CourseResultView, "parts" | "heads" | "total" | "totalMilli" | "maxMilli"> => {
  const v = judged(plan, m);
  return { totalMilli: v.totalMilli, maxMilli: v.maxMilli, parts: v.parts!.parts, heads: v.parts!.heads, total: { minPercent: v.parts!.minPercent, met: v.parts!.met } };
};

async function settled(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(React.Children.toArray(node).map(settled));
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;
  if (typeof node.type === "function" && node.type.constructor.name === "AsyncFunction") return settled(await (node.type as (p: unknown) => Promise<React.ReactNode>)(node.props));
  return node.props.children === undefined ? node : { ...node, props: { ...node.props, children: await settled(node.props.children) } };
}
const html = async (page: React.ReactNode) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await settled(page))));
const text = (x: string) => x.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("a course by its parts, in words", () => {
  it("names the part missed with its pass mark, the head with its parts beneath, and the total when only the total fell short", () => {
    const nine = shown(DIPLOMA, got({ FATH: 12, SATH: 30, FAPR: 20, SLA: 9 }));
    expect(missedLines(t, nine)).toEqual(["Self-learning 9 of 25, needs 10"]);
    expect(partLines(t, nine)).toEqual([
      { key: "HEAD:T", line: "Theory 42 of 100, passed", under: [{ key: "FATH", line: "Theory tests 12 of 30" }, { key: "SATH", line: "Theory paper 30 of 70" }] },
      { key: "FAPR", line: "Class practical 20 of 25, passed", under: [] },
      { key: "SLA", line: "Self-learning 9 of 25, needs 10", under: [] },
    ]);
    // 20 and 17.5 meet both parts; the 37.5 does not meet the course's 40.
    expect(missedLines(t, shown(VTU, got({ CIE: 20, SEE: 17.5 })))).toEqual(["The course's total 37.5 of 100, needs 40"]);
    expect(missedLines(t, shown(VTU, got({ CIE: 23, SEE: 17 })))).toEqual(["Paper 17 of 50, needs 17.5"]);
    expect(missedLines(t, shown(VTU, got({ CIE: 30, SEE: 30 })))).toEqual([]);
  });

  it("says a carried mark's session, an absence and the grace in a mark, which stays inside the figure shown", () => {
    const again = shown(THREE, got({ IN: 14, PR: null }, { TH: 30 }));
    expect(missedLines(t, again)).toEqual(["Practical: absent, needs 10", "The course's total 44 of 125, needs 50"]);
    expect(partLines(t, again).map((x) => x.line)).toContain("Written paper 30 of 70, passed · carried from ZZ May 2026");
    const lifted = shown(DIPLOMA, got({ FATH: 12, SATH: 26, FAPR: 20, SLA: 10 }, {}, { SATH: 2 }));
    expect(partLines(t, lifted)[0]).toMatchObject({ line: "Theory 40 of 100, passed", under: [{}, { line: "Theory paper 28 of 70 · grace in it: 2" }] });
  });

  it("does not say that a head whose marks were enough fell short, when a paper under it was missed, and says one thing once", () => {
    // Two papers of 100 under one head with 40 on the 200: 90 in one and absent in the other is no pass, though 90 is over 80.
    const two = planOf([["P1", "Paper one", EX, 100, null, "T"], ["P2", "Paper two", EX, 100, null, "T"]], [["T", "Theory", 40]], null);
    const away = shown(two, got({ P1: 90, P2: null }));
    expect(away.heads![0]).toMatchObject({ milli: 90_000, met: false });
    expect(missedLines(t, away)).toEqual(["Paper two: absent"]);
    expect(partLines(t, away)[0]!.line).toBe("Theory 90 of 200");
    // A head and its only part with one name and one pass mark.
    const one = planOf([["TH", "Theory", EX, 50, 40], ["PR", "Practical", EX, 25, 40, "P", "PRACTICAL"]], [["P", "Practical", 40]], 0);
    expect(missedLines(t, shown(one, got({ TH: 40, PR: 9 })))).toEqual(["Practical 9 of 25, needs 10"]);
  });

  it("draws nothing for a course without a table, and speaks Hindi and Marathi", () => {
    const plain = { totalMilli: 60_000, maxMilli: 100_000 };
    expect(renderToStaticMarkup(React.createElement("div", null, React.createElement(CourseParts, { course: plain, t })))).toBe("<div></div>");
    const nine = shown(DIPLOMA, got({ FATH: 12, SATH: 30, FAPR: 20, SLA: 9 }));
    expect((["hi", "mr"] as Locale[]).map((l) => missedLines(translator(l), nine))).toEqual([["Self-learning: 25 में से 9, 10 चाहिए"], ["Self-learning: 25 पैकी 9, 10 हवेत"]]);
  });
});

describe("the exam cell's results", () => {
  let c: College;
  let other: College;
  let session: string;
  let run: string;
  type Row = { student: string; courseId: string; plan?: MarksPlan; marks?: MarksByPart; status?: string; kind?: string; total?: number };
  /** A run as the exam cell stores it, with the copy of the parts for a course that has its own table. */
  async function runOf(sessionId: string, status: string, rows: Row[], terms: { student: string; sgpa: number | null; status: string }[], termId = c.term): Promise<string> {
    const number = (await db.resultRun.count({ where: { sessionId } })) + 1;
    const made = await db.resultRun.create({ data: { schoolId: c.id, sessionId, number, status, computedAt: new Date(), computedByUserId: c.user.ctrl!, publishedAt: status === "DRAFT" ? null : new Date(), summaryJson: "{}" }, select: { id: true } });
    // With the course's own credits, as a run is worked out: other ones read as changed since, and it is not published.
    const credits = new Map((await db.course.findMany({ where: { schoolId: c.id, id: { in: rows.map((r) => r.courseId) } }, select: { id: true, creditsL: true, creditsT: true, creditsP: true, creditsTenths: true } })).map((x) => [x.id, creditTenthsOf(x)]));
    await db.courseResult.createMany({
      data: rows.map((r) => {
        const v = r.plan ? judged(r.plan, r.marks!) : null;
        const total = (r.total ?? 60) * 1000;
        const base = { schoolId: c.id, runId: made.id, studentMembershipId: r.student, courseId: r.courseId, creditsTenths: credits.get(r.courseId)!, kind: r.kind ?? "REGULAR" };
        return v
          ? { ...base, internalMilli: v.internalMilli, externalMilli: v.externalMilli, graceMilli: v.graceMilli, totalMilli: v.totalMilli, maxMilli: v.maxMilli, grade: v.grade, pointsTenths: v.pointsTenths, status: r.status ?? (v.passed ? "PASS" : v.absent ? "ABSENT" : "FAIL"), partsJson: JSON.stringify(v.parts) }
          : { ...base, internalMilli: 20_000, externalMilli: total - 20_000, totalMilli: total, maxMilli: 100_000, grade: total >= 40_000 ? "B" : "F", pointsTenths: total >= 40_000 ? 70 : 0, status: r.status ?? (total >= 40_000 ? "PASS" : "FAIL"), partsJson: null };
      }),
    });
    await db.termResult.createMany({ data: terms.map((x) => ({ schoolId: c.id, runId: made.id, termId, studentMembershipId: x.student, sgpaHundredths: x.sgpa === null ? null : Math.round(x.sgpa * 100), creditsAttemptedTenths: 60, creditsEarnedTenths: 30, status: x.status })) });
    return made.id;
  }
  const open = async <T>(work: () => Promise<T>): Promise<T> => {
    shut.open = true;
    try {
      return await work();
    } finally {
      shut.open = false;
    }
  };
  const page = async (ctx: ActiveContext, runId?: string, sessionId = session) => {
    who.ctx = ctx;
    const { default: ResultsPage } = await import("@/app/(app)/exam-cell/sessions/[sessionId]/results/page");
    return html(await ResultsPage({ params: Promise.resolve({ sessionId }), searchParams: Promise.resolve({ run: runId }) }));
  };
  const door = async (body: Record<string, unknown>, sessionId = session) => {
    who.ctx = c.ctx("ctrl");
    const { POST } = await import("@/app/api/v1/exam-cell/sessions/[sessionId]/results/publish/route");
    const res = await POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ sessionId }) });
    return { status: res.status, body: JSON.stringify(await res.json()) };
  };
  const press = async (fields: Record<string, string>) => {
    who.ctx = c.ctx("ctrl");
    const { publishRunAction } = await import("@/app/(app)/exam-cell/actions");
    const form = new FormData();
    for (const [k, v] of Object.entries({ sessionId: session, runId: run, back: `/exam-cell/sessions/${session}/results`, ...fields })) form.set(k, v);
    const { FORM_IDLE } = await import("@/lib/form-state");
    return JSON.stringify(await publishRunAction(FORM_IDLE, form));
  };
  const statusOf = async (id: string) => (await db.resultRun.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;

  beforeAll(async () => {
    [c, other] = await Promise.all([makeCollege("GapResultpages", { students: 10 }), makeCollege("GapResultpagesB", { students: 1 })]);
    await db.course.update({ where: { id: c.c1 }, data: { marksPlan: JSON.stringify(DIPLOMA) } });
    session = await c.session("ZZ December", { status: "ASSESSMENT", students: c.students.slice(0, 2) });
    const [s1, s2] = c.students as [string, string];
    run = await runOf(
      session,
      "DRAFT",
      [
        { student: s1, courseId: c.c1, plan: DIPLOMA, marks: got({ FATH: 12, FAPR: 20, SLA: 9 }, { SATH: 30 }), status: "ATKT" },
        { student: s2, courseId: c.c1, plan: DIPLOMA, marks: got({ FATH: 12, SATH: 26, FAPR: 20, SLA: 10 }, {}, { SATH: 2 }) },
        ...[s1, s2].map((student) => ({ student, courseId: c.c2 })),
      ],
      [{ student: s1, sgpa: 4, status: "ATKT" }, { student: s2, sgpa: 7, status: "PASS" }],
    );
  }, 120_000);
  afterAll(async () => {
    for (const x of [c, other]) if (x) await x.drop();
    await db.$disconnect();
  }, 120_000);

  it("give the parts of a course that has its own table and nothing more for the course beside it", async () => {
    const view = examResultsSchema.parse(await resultsView(c.ctx("ctrl"), session));
    const mine = view.rows.find((r) => r.studentMembershipId === c.students[0])!;
    const [own, plain] = [mine.courses.find((x) => x.courseId === c.c1)!, mine.courses.find((x) => x.courseId === c.c2)!];
    expect(own.parts!.map((p) => [p.key, p.milli, p.met, p.carriedFrom?.sessionName ?? null])).toEqual([["FATH", 12_000, null, null], ["SATH", 30_000, null, "ZZ May 2026"], ["FAPR", 20_000, true, null], ["SLA", 9_000, false, null]]);
    expect(own).toMatchObject({ totalMilli: 71_000, maxMilli: 150_000, total: { minPercent: 40, met: true } });
    expect(Object.keys(plain).sort()).toEqual(["code", "courseId", "credits", "externalMilli", "graceMilli", "grade", "internalMilli", "maxMilli", "name", "points", "status", "totalMilli"]);
    expect(Object.keys(mine).sort()).toEqual(["cls", "code", "courses", "creditsAttempted", "creditsEarned", "name", "sgpa", "status", "studentMembershipId"]);
    expect(view.toConfirm).toBeUndefined();
  });

  it("on the page name the part missed and the session a mark was carried from, and shut they publish as before", async () => {
    const drawn = await page(c.ctx("ctrl"));
    expect(text(drawn)).toContain("Self-learning 9 of 25, needs 10");
    expect(text(drawn)).toContain("Theory paper 30 of 70 · carried from ZZ May 2026");
    expect(text(drawn)).not.toContain(t("examCell.confirmTitle", { number: 1 }));
    expect(drawn).toMatch(new RegExp(`name="runId" value="${run}"`));
    expect(drawn).not.toContain('name="confirmed"');
  });

  it("before a first publication list every course with its maximum and pass marks, its own table's or the scheme's", async () => {
    const { toConfirm } = examResultsSchema.parse(await open(() => resultsView(c.ctx("ctrl"), session)));
    const by = new Map(toConfirm!.map((f) => [f.courseId, f]));
    expect(by.size).toBe(2);
    expect(by.get(c.c1)).toMatchObject({ ownTable: true, max: 150, minPercent: 40, heads: [{ name: "Theory", max: 100, minPercent: 40 }] });
    expect(by.get(c.c1)!.parts.map((p) => [p.name, p.max, p.minPercent])).toEqual([["Theory tests", 30, null], ["Theory paper", 70, null], ["Class practical", 25, 40], ["Self-learning", 25, 40]]);
    expect(by.get(c.c2)).toMatchObject({ ownTable: false, max: 100, minPercent: 40, heads: [] });
    const drawn = await open(() => page(c.ctx("ctrl")));
    const said = text(drawn);
    expect(said).toContain("Whole course: out of 150, passes at 60 Theory: out of 100, passes at 40 · Theory tests: out of 30 · Theory paper: out of 70 · Class practical: out of 25, passes at 10 · Self-learning: out of 25, passes at 10");
    expect(said).toContain("Whole course: out of 100, passes at 40");
    expect(drawn).toMatch(/<input[^>]*name="confirmed"/);
    // One form publishes, the one with the tick; who only reads the page is not asked for it.
    expect(drawn.split(`name="runId" value="${run}"`).length - 1).toBe(1);
    for (const reader of [c.ctx("principal"), { ...c.ctx("ctrl2"), role: "ADMIN" } as ActiveContext]) {
      const read = await open(() => page(reader));
      expect(read).toContain(t("examCell.runsTitle"));
      expect(read).not.toContain('name="confirmed"');
    }
  });

  it("worked out by the exam cell are not published without the tick, on the page or at the door, and are with it; nothing is asked a second time, and a part given again reads beside those carried", async () => {
    const [s1, s2] = c.students as [string, string];
    const at = "ZZ worked out";
    // A course and a term of their own, so that the figures of the results made by hand stay as they are.
    const term = (await db.academicTerm.create({ data: { schoolId: c.id, name: `${at} ${c.stamp}`, academicYear: "2027-28", startsOn: "2027-07-01", endsOn: "2027-11-30", registrationOpensOn: "2027-07-01", registrationClosesOn: "2027-07-15" }, select: { id: true } })).id;
    const course = (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `ZCW${c.suffix}`, name: at, semester: 1, creditsL: 3, marksPlan: JSON.stringify(DIPLOMA) }, select: { id: true } })).id;
    const lock = async (marks: Record<string, Record<string, number>>) => {
      const { id } = await db.courseOffering.create({ data: { schoolId: c.id, termId: term, courseId: course }, select: { id: true } });
      const totals = Object.entries(marks).map(([studentMembershipId, m]) => ({ studentMembershipId, totalHundredths: Object.values(m).reduce((x, y) => x + y * 100, 0), parts: Object.fromEntries(Object.entries(m).map(([k, x]) => [k, x * 100])) }));
      await db.internalLock.create({ data: { schoolId: c.id, offeringId: id, termId: term, outOf: 80, totalsJson: JSON.stringify(totals), lockedByUserId: c.user.ctrl! } });
    };
    const sit = async (name: string, kind: "REGULAR" | "SUPPLEMENTARY", students: string[]) => c.session(`${at} ${name}`, { kind, termId: term, students, courses: [{ courseId: course, kind: kind === "REGULAR" ? "REGULAR" : "BACKLOG" }] });
    const typed = async (sessionId: string, student: string, marks: number) => {
      const entry = (byUserId: string) => ({ milli: marks * 1000, absent: false, byUserId, at: new Date().toISOString() });
      const partsJson = JSON.stringify({ SATH: { entry1: entry(c.user.ctrl!), entry2: entry(c.user.ctrl2!), milli: marks * 1000, absent: false, matched: true, graceMilli: 0 } });
      await db.examMark.create({ data: { schoolId: c.id, sessionId, courseId: course, studentMembershipId: student, externalMilli: marks * 1000, absent: false, matched: true, partsJson, source: "DOUBLE_ENTRY", version: 1, enteredByUserId: c.user.ctrl! } });
    };
    const compute = async (sessionId: string, reason?: string) => (await runResults(c.ctx("ctrl"), sessionId, reason)).id!;
    await open(async () => {
      await lock({ [s1]: { FATH: 12, FAPR: 20, SLA: 9 }, [s2]: { FATH: 12, FAPR: 20, SLA: 10 } });
      const may = await sit("May", "REGULAR", [s1, s2]);
      await typed(may, s1, 30);
      await typed(may, s2, 28);
      const made = await compute(may);
      const back = `/exam-cell/sessions/${may}/results`;
      expect(await page(c.ctx("ctrl"), undefined, may)).toMatch(/<input[^>]*name="confirmed"/);
      expect(await press({ sessionId: may, runId: made, back })).toContain("tick that they are right");
      const refused = await door({ runId: made }, may);
      expect(refused.status).toBe(409);
      expect(refused.body).toContain("tick that they are right");
      expect(await statusOf(made)).toBe("DRAFT");
      await press({ sessionId: may, runId: made, back, confirmed: "1" });
      expect(await statusOf(made)).toBe("PUBLISHED");
      // Pressed again, as published it stands.
      expect((await door({ runId: made }, may)).status).toBe(200);
      const next = await compute(may, "ZZ worked again");
      expect((await resultsView(c.ctx("principal"), may, next)).toConfirm).toBeUndefined();
      expect(await page(c.ctx("principal"), undefined, may)).not.toContain('name="confirmed"');
      await db.resultRun.delete({ where: { id: next } });

      const said = text(await page(c.ctx("ctrl"), made, may));
      expect(said).toContain("Self-learning 9 of 25, needs 10");
      await lock({ [s1]: { FATH: 12, FAPR: 20, SLA: 10 } });
      const december = await sit("December", "SUPPLEMENTARY", [s1]);
      const again = await compute(december);
      const own = examResultsSchema.parse(await resultsView(c.ctx("ctrl"), december, again)).rows[0]!.courses[0]!;
      expect(own).toMatchObject({ status: "PASS", totalMilli: 72_000, maxMilli: 150_000 });
      expect(own.parts!.filter((p) => p.carriedFrom).map((p) => [p.key, p.carriedFrom!.runId])).toEqual([["SATH", made]]);
      expect(text(await page(c.ctx("ctrl"), again, december))).toMatch(/Theory paper 30 of 70 · carried from ZZ worked out May \d+ .*Self-learning 10 of 25, passed/);
    });
    // The results made by hand carry no stamp of what they were worked out by, so no press puts them out.
    await db.resultRun.update({ where: { id: run }, data: { status: "PUBLISHED", publishedAt: new Date() } });
  });

  it("an installed phone, which sends no tick, still publishes a session whose courses all go by the scheme", async () => {
    const plain = await c.session("ZZ Plain", { status: "ASSESSMENT", students: [c.students[2]!], courses: [{ courseId: c.c2, kind: "REGULAR" }] });
    const draft = await runOf(plain, "DRAFT", [{ student: c.students[2]!, courseId: c.c2 }], [{ student: c.students[2]!, sgpa: 7, status: "PASS" }]);
    // Nor does the page ask a tick of it: a college without a table of its own publishes as it did (23 December 2026).
    expect((await open(() => resultsView(c.ctx("ctrl"), plain))).toConfirm).toBeUndefined();
    expect(await open(() => page(c.ctx("ctrl"), undefined, plain))).not.toContain('name="confirmed"');
    expect((await open(() => door({ runId: draft }, plain))).status).toBe(200);
    expect(await statusOf(draft)).toBe("PUBLISHED");
    await db.examSession.delete({ where: { id: plain } });
  });

  it("the university's file keeps its columns; the second has one line for each part and none for a course without parts", async () => {
    const first = (await resultsCsv(c.ctx("ctrl"), session, run)).csv.trim().split("\n");
    expect(first[0]).toBe("PRN,SEAT_NO,NAME,COURSE_CODE,INTERNAL,EXTERNAL,GRACE,TOTAL,MAX,GRADE,GRADE_POINTS,CREDITS,COURSE_RESULT,SGPA,TERM_RESULT,CLASS");
    expect(first).toHaveLength(5);
    expect(first.every((l) => l.split(",").length === RESULT_EXPORT_COLUMNS.length)).toBe(true);
    const { name, csv } = await resultPartsCsv(c.ctx("ctrl"), session, run);
    expect(name).toMatch(/by-part/);
    const lines = csv.trim().split("\n");
    expect(lines).toHaveLength(9);
    expect(lines[0]).toBe("PRN,SEAT_NO,NAME,COURSE_CODE,HEAD,PART,PART_NAME,GIVEN_BY,MARKS,GRACE,MAX,PASS_MARK,PART_RESULT,HEAD_RESULT,CARRIED_FROM,COURSE_RESULT");
    const of = (student: string) => lines.filter((l) => l.startsWith(`ZC${student.slice(-8)}`.toUpperCase())).map((l) => l.split(",").slice(4).join(","));
    expect(of(c.students[0]!)).toEqual(["Theory,FATH,Theory tests,COLLEGE,12,0,30,,,PASS,,ATKT", "Theory,SATH,Theory paper,EXAMINATION,30,0,70,,,PASS,ZZ May 2026,ATKT", ",FAPR,Class practical,COLLEGE,20,0,25,10,PASS,,,ATKT", ",SLA,Self-learning,COLLEGE,9,0,25,10,FAIL,,,ATKT"]);
    expect(of(c.students[1]!)[1]).toBe("Theory,SATH,Theory paper,EXAMINATION,26,2,70,,,PASS,,PASS");
    who.ctx = c.ctx("ctrl");
    const { GET } = await import("@/app/api/v1/exam-cell/sessions/[sessionId]/results/export/route");
    const get = async (q: string) => (await GET(new Request(`http://localhost/x?runId=${run}${q}`), { params: Promise.resolve({ sessionId: session }) })).json() as Promise<{ data?: { rows: number }; rows?: number }>;
    expect(JSON.stringify([await get("&file=PARTS"), await get("")]).match(/"rows":\d+/g)).toEqual(['"rows":8', '"rows":4']);
    const { default: ExportPage } = await import("@/app/(app)/exam-cell/sessions/[sessionId]/export/page");
    expect(text(await html(await ExportPage({ params: Promise.resolve({ sessionId: session }), searchParams: Promise.resolve({ kind: "parts", runId: run }) })))).toContain("Self-learning,COLLEGE,9");
  });

  it("neither file nor page is for a student, a teacher, a head or another college", async () => {
    for (const role of ["STUDENT", "FACULTY", "HOD", "GUARDIAN"]) {
      const ctx = { ...c.ctx("ctrl"), role } as ActiveContext;
      for (const read of [resultPartsCsv, resultsCsv, resultsView]) await expect(read(ctx, session, run), role).rejects.toMatchObject({ key: expect.any(String) });
    }
    for (const read of [resultPartsCsv, resultsView]) await expect(read(other.ctx("ctrl"), session, run)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("a pass rate counts the course once and says beside it how many reached each pass mark; a head sees the department's own courses alone", async () => {
    // Another department's course, sat by the same students in the same session.
    const dept2 = (await db.department.create({ data: { schoolId: c.id, code: `ZC2${c.suffix}`, name: "ZZ Second department" }, select: { id: true } })).id;
    const p2 = (await db.programme.create({ data: { schoolId: c.id, departmentId: dept2, code: `ZP2${c.suffix}`, name: "ZZ Second", level: "UG", durationYears: 3, regulator: "UGC", attendanceThreshold: 75 }, select: { id: true } })).id;
    const sch2 = (await db.scheme.create({ data: { schoolId: c.id, programmeId: p2, name: "ZZ Second scheme", effectiveYear: 2024, passingRules: JSON.stringify(RULES) }, select: { id: true } })).id;
    const foreign = (await db.course.create({ data: { schoolId: c.id, schemeId: sch2, code: `ZCF${c.suffix}`, name: "ZZ Foreign", semester: 1, creditsL: 3, marksPlan: JSON.stringify(VTU) }, select: { id: true } })).id;
    const v = judged(VTU, got({ CIE: 23, SEE: 17 }));
    await db.courseResult.create({ data: { schoolId: c.id, runId: run, studentMembershipId: c.students[0]!, courseId: foreign, creditsTenths: 30, totalMilli: v.totalMilli, maxMilli: v.maxMilli, grade: "F", pointsTenths: 0, status: "ATKT", partsJson: JSON.stringify(v.parts) } });
    const dept1 = (await db.programme.findUniqueOrThrow({ where: { id: c.programmeId }, select: { departmentId: true } })).departmentId;
    const rates = [{ key: "HEAD:T", name: "Theory", appeared: 2, passed: 2 }, { key: "FAPR", name: "Class practical", appeared: 2, passed: 2 }, { key: "SLA", name: "Self-learning", appeared: 2, passed: 1 }];
    const own = await resultsForDepartment(c.id, dept1, c.term);
    expect(own).toMatchObject({ appeared: 4, passed: 3 });
    expect(own.byCourse.find((x) => x.key === c.c1)).toMatchObject({ appeared: 2, passed: 1, passRatePercent: 50, parts: rates });
    expect(own.byCourse.find((x) => x.key === c.c2)).not.toHaveProperty("parts");
    expect(own.byCourse.map((x) => x.key)).not.toContain(foreign);
    expect((await resultsForDepartment(c.id, dept2, c.term)).byCourse).toMatchObject([{ key: foreign, appeared: 1, passed: 0, parts: [{ name: "College tests", passed: 1 }, { name: "Paper", passed: 0 }] }]);
    await db.courseRegistration.createMany({ data: c.students.slice(0, 2).map((studentMembershipId) => ({ schoolId: c.id, termId: c.term, offeringId: c.o1, studentMembershipId, kind: "CORE", status: "REGISTERED" })) });
    expect((await passRateByOffering(c.id, c.term)).find((x) => x.offeringId === c.o1)).toMatchObject({ appeared: 2, passed: 1 });

    const all = await examAnalytics(c.ctx("principal"), c.term);
    expect(all.byCourse.find((x) => x.key === c.c1)).toMatchObject({ appeared: 2, passed: 1, parts: rates });
    who.ctx = c.ctx("principal");
    const { default: AnalyticsPage } = await import("@/app/(app)/exam-cell/analytics/page");
    expect(text(await html(await AnalyticsPage({ searchParams: Promise.resolve({ term: c.term }) })))).toContain("Reached the pass mark: Theory 2 of 2 · Class practical 2 of 2 · Self-learning 1 of 2");
    // The head's home carries the same lines, for this department alone.
    const head = await db.membership.create({ data: { userId: c.user.ctrl2!, schoolId: c.id, role: "HOD", status: "ACTIVE" }, select: { id: true } });
    await db.department.update({ where: { id: dept1 }, data: { hodMembershipId: head.id } });
    const home = await hodHome({ ...c.ctx("ctrl2"), role: "HOD", membershipId: head.id } as ActiveContext);
    expect(home.results!.byCourse.find((x) => x.key === c.c1)!.parts).toEqual(rates);
    expect(home.results!.byCourse.map((x) => x.key)).not.toContain(foreign);
  });

  it("a programme by percentage shows the marks got of the marks possible, and a distinction beside its own subject, at a first attempt alone", async () => {
    const [s1, s2] = c.students.slice(3) as [string, string];
    const before = (await db.scheme.findUniqueOrThrow({ where: { id: c.schemeId }, select: { passingRules: true } })).passingRules;
    await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: JSON.stringify({ ...RULES, classBy: "PERCENT", percentBands: [{ cls: "FIRST", minPercent: 60 }], subjectDistinctionPercent: 75 }) } });
    const at = await c.session("ZZ Percent", { status: "PUBLISHED", students: [], courses: [] });
    const out = await runOf(at, "PUBLISHED", [{ student: s1, courseId: c.c1, total: 75 }, { student: s1, courseId: c.c2, total: 69 }, { student: s2, courseId: c.c1, total: 80 }, { student: s2, courseId: c.c2, total: 30 }], [{ student: s1, sgpa: 7, status: "PASS" }, { student: s2, sgpa: 5, status: "ATKT" }]);
    const view = await open(() => resultsView(c.ctx("ctrl"), at, out));
    const of = (s: string) => view.rows.find((r) => r.studentMembershipId === s)!;
    expect([of(s1).percentMilli, of(s1).courses.filter((x) => x.distinction).map((x) => x.courseId)]).toEqual([72_000, [c.c1]]);
    expect([of(s2).percentMilli, of(s2).courses.some((x) => x.distinction)]).toEqual([55_000, false]);
    expect((await resultsView(c.ctx("ctrl"), at, out)).rows[0]).not.toHaveProperty("percentMilli");
    await db.scheme.update({ where: { id: c.schemeId }, data: { passingRules: before } });
    expect((await open(() => resultsView(c.ctx("ctrl"), at, out))).rows[0]).not.toHaveProperty("percentMilli");
    await db.examSession.delete({ where: { id: at } });
  });

  describe("the first-year index", () => {
    const ids = { odd: "", even: "", c1: "", c2: "" };
    const mkTerm = async (name: string, startsOn: string, endsOn: string, academicYear: string) => (await db.academicTerm.create({ data: { schoolId: c.id, name: `${name} ${c.stamp}`, academicYear, startsOn, endsOn, registrationOpensOn: startsOn, registrationClosesOn: startsOn }, select: { id: true } })).id;
    const mkCourse = async (code: string, semester: number) => (await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code: `${code}${c.suffix}`, name: `ZZ ${code}`, semester, creditsL: 3 }, select: { id: true } })).id;
    /** Ten sit a term's paper; the first six pass, two keep terms and two fail, with these grade points. */
    const sit = async (termId: string, courseId: string, sgpa: (n: number) => number, statuses = (n: number) => (n < 6 ? "PASS" : n < 8 ? "ATKT" : "FAIL")) => {
      const at = await c.session(`ZZ First year ${termId.slice(-6)}`, { status: "PUBLISHED", students: [], courses: [], termId });
      await runOf(at, "PUBLISHED", c.students.map((student, n) => ({ student, courseId, total: statuses(n) === "PASS" ? 60 : 30 })), c.students.map((student, n) => ({ student, sgpa: sgpa(n), status: statuses(n) })), termId);
    };
    const read = async (termId: string) => (await examAnalytics(c.ctx("principal"), termId)).firstYear;
    beforeAll(async () => {
      ids.odd = await mkTerm("ZZ Odd", "2024-07-01", "2024-11-30", "2024-25");
      ids.even = await mkTerm("ZZ Even", "2024-12-15", "2025-05-31", "2024-25");
      ids.c1 = await mkCourse("ZF1", 1);
      ids.c2 = await mkCourse("ZF2", 2);
      // As the accreditation report asks for them: an engineering programme and its own entrants.
      await db.programme.update({ where: { id: c.programmeId }, data: { stream: "ENGINEERING", regulator: "AICTE", durationYears: 4, intake: 60 } });
      await db.studentProgramme.updateMany({ where: { schoolId: c.id }, data: { entryYear: 2024, entryKind: "FIRST_YEAR" } });
      await db.programmeEnrolment.createMany({ data: c.students.map((studentMembershipId) => ({ schoolId: c.id, studentMembershipId, programmeId: c.programmeId, yearOfEntry: 2024, category: "OPEN", quota: "CAP", status: "ENROLLED" })) });
    }, 60_000);

    it("waits for the results of the year's last semester, and says so", async () => {
      await sit(ids.odd, ids.c1, () => 7);
      expect(await read(ids.odd)).toEqual({ appeared: 10, wentOn: null, meanSgpa: null, api: null, successRatePercent: null });
      who.ctx = c.ctx("principal");
      const { default: AnalyticsPage } = await import("@/app/(app)/exam-cell/analytics/page");
      expect(text(await html(await AnalyticsPage({ searchParams: Promise.resolve({ term: ids.odd }) })))).toContain(t("examCell.firstYearWaits"));
    });

    it("of ten, six passed and two kept terms: eight went on, 7.5 by 0.8 is 6.0, and the accreditation report's first year gives the same", async () => {
      // 7 in the first semester and 8 in the second: the year's mean is 7.5. The two who failed do not enter it.
      await sit(ids.even, ids.c2, (n) => (n < 8 ? 8 : 2));
      for (const termId of [ids.odd, ids.even]) expect(await read(termId)).toEqual({ appeared: 10, wentOn: 8, meanSgpa: 7.5, api: 6, successRatePercent: 60 });
      const facts = await nbaReportFacts(c.id, c.programmeId, { year: 2025, format: "TIER2_2025", setUp: nbaSetUpSchema.parse({ engineeringProgrammeIds: [c.programmeId], seatKindsAboveApproved: [] }), figures: [] }, "2025-12-15");
      const years = facts!.figures.performance["4.3"];
      expect(years[2024]).toEqual({ APPEARED: 10, WENT_ON: 8, MEAN_GRADE_POINT: 7.5 });
      expect(performance("TIER2_2025", "4.3", 2025, years).working.find((w) => w.year === 2024)!.result).toBeCloseTo(6, 10);
      expect(["PASS", "ATKT", "FAIL"].filter(proceeded)).toEqual(["PASS", "ATKT"]);
    });

    it("waits for every programme: one whose last semester is not out does not count as left behind", async () => {
      const [odd, even] = [await mkTerm("ZZ Odd two", "2021-07-01", "2021-11-30", "2021-22"), await mkTerm("ZZ Even two", "2021-12-15", "2022-05-31", "2021-22")];
      const programme = await db.programme.create({ data: { schoolId: c.id, departmentId: (await db.programme.findUniqueOrThrow({ where: { id: c.programmeId }, select: { departmentId: true } })).departmentId, code: `ZP3${c.suffix}`, name: "ZZ Third", level: "UG", durationYears: 3, regulator: "UGC", attendanceThreshold: 75, schemes: { create: { schoolId: c.id, name: "ZZ Third scheme", effectiveYear: 2021, passingRules: JSON.stringify(RULES) } } }, select: { schemes: { select: { id: true } } } });
      const theirs = async (code: string, semester: number) => (await db.course.create({ data: { schoolId: c.id, schemeId: programme.schemes[0]!.id, code: `${code}${c.suffix}`, name: `ZZ ${code}`, semester, creditsL: 3 }, select: { id: true } })).id;
      const [t1, t2] = [await theirs("ZT1", 1), await theirs("ZT2", 2)];
      const [ours, others] = [c.students.slice(0, 5), c.students.slice(5)];
      const out = async (termId: string, courseId: string, who: string[]) => runOf(await c.session(`ZZ ${courseId.slice(-6)}`, { status: "PUBLISHED", students: [], courses: [], termId }), "PUBLISHED", who.map((student) => ({ student, courseId })), who.map((student) => ({ student, sgpa: 8, status: "PASS" })), termId);
      await out(odd, ids.c1, ours);
      await out(odd, t1, others);
      await out(even, ids.c2, ours);
      // Five of ten have their last result; the other five have only not had theirs.
      expect(await read(even)).toEqual({ appeared: 10, wentOn: null, meanSgpa: null, api: null, successRatePercent: null });
      await out(even, t2, others);
      expect(await read(even)).toEqual({ appeared: 10, wentOn: 10, meanSgpa: 8, api: 8, successRatePercent: 100 });
    });

    it("gives no mean and no index of one to four students, says why, and gives nought where nobody went on", async () => {
      const at = await mkTerm("ZZ Few", "2022-12-15", "2023-05-31", "2022-23");
      await sit(at, ids.c2, () => 8, (n) => (n < 4 ? "PASS" : "FAIL"));
      expect(await read(at)).toEqual({ appeared: 10, wentOn: 4, meanSgpa: null, api: null, successRatePercent: 40 });
      who.ctx = c.ctx("principal");
      const { default: AnalyticsPage } = await import("@/app/(app)/exam-cell/analytics/page");
      expect(text(await html(await AnalyticsPage({ searchParams: Promise.resolve({ term: at }) })))).toContain(t("examCell.firstYearFew", { least: 5 }));
      // Enough went on, but a programme without credits gives no grade point: too few is not the reason.
      const { firstYearNote } = await import("@/components/exam-cell/parts");
      expect(firstYearNote(t, { appeared: 10, wentOn: 8, meanSgpa: null, api: null, successRatePercent: 80 })).toBeNull();
      const none = await mkTerm("ZZ None", "2020-12-15", "2021-05-31", "2020-21");
      await sit(none, ids.c2, () => 2, () => "FAIL");
      expect(await read(none)).toEqual({ appeared: 10, wentOn: 0, meanSgpa: null, api: 0, successRatePercent: 0 });
    });
  });
});
