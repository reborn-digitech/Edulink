/**
 * WHAT A READER SAW ON THE EXAM CELL'S PAGES, THE PRINTED CARDS AND THE HEAD OF DEPARTMENT'S PAGES (23 December 2026).
 *
 *   STU-4   "Print the class" for a class with no card issued opened a tab of raw JSON
 *   STU-5   "Back" on a college's report card led to a page no college has, and "Not shared with you" led nowhere
 *   STU-7   three notices to two students read "3 told just now", and STU-21 an empty list "Everyone here has been told"
 *   STU-11  a form with every paper barred began with a stray dot; STU-14 the office's reason stood without a word
 *   STU-12  refusing a form without a reason said "That is not valid."
 *   STU-13  the no-dues line showed the desk's code
 *   STU-15  the printed card had a dash where the result was due; STU-25 the university was printed over the college's name
 *   STU-16  a course nobody sat read "0 of 0 · 0 %"; STU-20 "1 attempts"
 *   STU-24  the two default signature words stayed in English
 *
 * One scratch ZZ college of this suite's own (tag "GapWexam"), removed afterwards.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import type { MyExams } from "@edulink/contracts";
(globalThis as { React?: typeof React }).React = React;

const stand = vi.hoisted(() => ({ report: null as unknown, results: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/exam-cell/after",
  useSearchParams: () => new URLSearchParams(),
}));
// The two figures a page only words: who was short and told, and a department's results by course.
vi.mock("@/lib/academics-attendance", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/academics-attendance")>();
  return { ...real, attendanceReport: vi.fn(async () => stand.report) };
});
vi.mock("@/lib/academics-homes", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/academics-homes")>();
  return { ...real, hodHome: async (ctx: Parameters<typeof real.hodHome>[0]) => ({ ...(await real.hodHome(ctx)), results: stand.results }) };
});

import { ToastProvider } from "@/components/ui/toast";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider, loadDictionary } from "@/lib/i18n/provider";
import { dictionaryFor, translator } from "@/lib/i18n/dictionary";
import { DEFAULT_PREFS, createSession } from "@/lib/session";
import { FORM_IDLE } from "@/lib/form-state";
import { MyExamsView } from "@/components/exam-cell/mine";
import { decideFormAction } from "@/app/(app)/exam-cell/actions";
import AfterPage from "@/app/(app)/exam-cell/after/page";
import SessionFormsPage from "@/app/(app)/exam-cell/sessions/[sessionId]/page";
import HodPage from "@/app/(app)/hod/page";
import HodDefaultersPage from "@/app/(app)/hod/defaulters/page";
import ReportCardPage from "@/app/(app)/report-cards/[cardId]/page";
import { publishRun, runResults } from "@/lib/exam-cell-marks";
import { issueGradeCards, type ExamDocumentData } from "@/lib/exam-cell-after";
import { renderExamDocumentPdf } from "@/lib/exam-cell-pdf";
import { reportCardDefaultLabel } from "@/lib/certificate-names";
import { DEFAULT_REPORT_CARD_CONFIG } from "@/lib/report-card-rules";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { setUpDom } from "./ta-web-shell-ui-dom";
import { db, makeCollege, type College } from "./ta-college-exam-cell-fixture";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });
const t = translator("en");
const hi = translator("hi");
const mr = translator("mr");
let c: College;
const ids: Record<string, string> = {};

async function person(who: string, role: string | null, locale = "en"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap wexam ${who}`, email: `zz-gapwexam-${who}-${c.stamp}@test.invalid`, prefs: JSON.stringify({ ...DEFAULT_PREFS, locale }) }, select: { id: true } })).id;
  if (role) ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: c.id, role, status: "ACTIVE" }, select: { id: true } })).id;
}
async function signIn(userId: string, role: string, schoolId: string | null = c.id): Promise<void> {
  __resetCookies();
  __setHeaders({});
  await createSession(userId, { schoolId, role: role as never });
}
const inApp = (node: React.ReactNode, locale: "en" | "hi" = "en") => React.createElement(I18nProvider, { locale, href: dictionaryAsset(locale).href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node));
async function html(node: React.ReactNode, locale: "en" | "hi" = "en"): Promise<string> {
  const { prelude } = await prerenderToNodeStream(inApp(node, locale));
  const chunks: Buffer[] = [];
  for await (const chunk of prelude) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8").replace(/<!-- -->/g, "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
}
const words = (page: string) => page.replace(/<[^>]+>/g, "\n").replace(/\s*\n\s*/g, "\n");
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

beforeAll(async () => {
  c = await makeCollege("GapWexam", { autonomous: true });
  await person("hod", "HOD");
  await person("father", null, "hi");
  await db.department.updateMany({ where: { schoolId: c.id }, data: { hodMembershipId: ids.hodM! } });
  const klass = await db.class.create({ data: { schoolId: c.id, name: `ZZ Gap wexam class ${c.stamp}`, joinCode: `ZGX${c.suffix}` }, select: { id: true } });
  ids.class = klass.id;
  ids.division = (await db.division.create({ data: { schoolId: c.id, classId: klass.id, programmeId: c.programmeId, yearOfStudy: 1, academicYear: "2026-27" }, select: { id: true } })).id;
  await db.studentProgramme.updateMany({ where: { schoolId: c.id }, data: { divisionId: ids.division } });
  ids.winter = await c.session("ZZ Winter");
  for (const s of c.students) for (const k of [c.c1, c.c2]) await c.mark(ids.winter, k, s, 50_000);
  const run = await runResults(c.ctx("ctrl"), ids.winter);
  await publishRun(c.ctx("ctrl"), ids.winter, run.id!);
});
afterAll(async () => {
  if (c) await c.drop();
  await db.$disconnect();
});

describe("STU-4: printing a class whose cards are not issued", () => {
  it("says so beside the form and opens nothing; with a card issued it opens the file", async () => {
    await signIn(c.user.ctrl!, "EXAM_CONTROLLER");
    const tree = inApp(await AfterPage({ searchParams: Promise.resolve({}) }));
    // A browser reads its words from a file; here they are handed over.
    await loadDictionary(dictionaryAsset("en").href, async () => ({ ok: true, json: async () => dictionaryFor("en") }));
    const dom = await setUpDom("http://localhost/exam-cell/after");
    vi.stubGlobal("self", dom.window);
    const opened: string[] = [];
    dom.window.open = ((href: string) => (opened.push(href), {})) as never;
    try {
      const { host } = await dom.mount(tree);
      const press = async () => {
        const el = host.querySelector<HTMLFormElement>('form[action="/api/v1/exam-cell/grade-cards/pdf"]')!;
        const event = new dom.window.Event("submit", { bubbles: true, cancelable: true });
        await dom.act(async () => void el.dispatchEvent(event));
        await vi.waitFor(async () => {
          await dom.act(async () => {});
          expect(event.defaultPrevented && (el.querySelector('[role="alert"]') !== null || opened.length > 0)).toBe(true);
        }, 10_000);
        return el;
      };
      expect((await press()).querySelector('[role="alert"]')?.textContent).toBe(t("examCell.refuseNoCards"));
      expect(opened).toEqual([]);
      expect((await issueGradeCards(c.ctx("ctrl"), { sessionId: ids.winter!, divisionId: ids.division! })).count).toBe(3);
      await dom.act(async () => {});
      const el = host.querySelector<HTMLFormElement>('form[action="/api/v1/exam-cell/grade-cards/pdf"]')!;
      await dom.act(async () => void el.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
      await vi.waitFor(() => expect(opened).toEqual([`/api/v1/exam-cell/grade-cards/pdf?sessionId=${ids.winter}&divisionId=${ids.division}`]), 10_000);
      await dom.act(async () => {});
      expect(el.querySelector('[role="alert"]')).toBeNull();
      // A browser that opens no second window gets the file in this one.
      dom.window.open = (() => null) as never;
      const here = vi.fn();
      el.submit = here;
      await dom.act(async () => void el.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true })));
      await vi.waitFor(() => expect(here).toHaveBeenCalledTimes(1), 10_000);
      expect(el.target).toBe("_self");
    } finally {
      await dom.unmountAll();
      vi.unstubAllGlobals();
      (globalThis as { React?: typeof React }).React = React;
    }
  });
});

describe("STU-20: a paper tried once", () => {
  it("reads one attempt and two as a label and its number", async () => {
    for (const [i, attempts] of [[0, 1], [1, 2]] as const) await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: c.students[i]!, courseId: c.c1, firstFailedSessionId: ids.winter!, firstFailedAt: new Date("2026-12-01T06:00:00Z"), attempts } });
    await signIn(c.user.ctrl!, "EXAM_CONTROLLER");
    const page = words(await html(await AfterPage({ searchParams: Promise.resolve({}) })));
    expect(page).toContain("· Attempts: 1 ·");
    expect(page).toContain("· Attempts: 2 ·");
    await db.backlog.deleteMany({ where: { schoolId: c.id } });
  });
});

describe("the forms of a session (STU-11, STU-12, STU-14)", () => {
  beforeAll(async () => {
    ids.repeat = await c.session("ZZ Repeat", { status: "FORMS", students: c.students.slice(0, 2) });
    const barred = [c.c1, c.c2].map((courseId) => ({ courseId, kind: "REGULAR", mark: "BARRED" }));
    await db.examForm.updateMany({ where: { sessionId: ids.repeat, studentMembershipId: c.students[0]! }, data: { status: "DRAFT", submittedAt: null, lockedAt: null, coursesJson: JSON.stringify(barred) } });
    await db.examForm.updateMany({ where: { sessionId: ids.repeat, studentMembershipId: c.students[1]! }, data: { status: "SUBMITTED", lockedAt: null } });
    ids.form = (await db.examForm.findFirstOrThrow({ where: { sessionId: ids.repeat, studentMembershipId: c.students[1]! }, select: { id: true } })).id;
  });
  const page = async () => html(await SessionFormsPage({ params: Promise.resolve({ sessionId: ids.repeat! }), searchParams: Promise.resolve({}) }));

  it("STU-11: a form with every paper barred does not begin with a dot", async () => {
    await signIn(c.user.ctrl!, "EXAM_CONTROLLER");
    const shown = words(await page());
    expect(shown).toContain("Not entered, as attendance is short");
    expect(shown).not.toMatch(/^\s*·/m);
  });

  it("STU-12: refusing without a reason asks for the reason, and waiving without one asks for that, and neither decides", async () => {
    await signIn(c.user.ctrl!, "EXAM_CONTROLLER");
    const back = `/exam-cell/sessions/${ids.repeat}`;
    expect(await decideFormAction(FORM_IDLE, form({ formId: ids.form!, back, approve: "0", reason: " " }))).toMatchObject({ ok: false, field: "reason", message: "Write why it is refused." });
    expect(await decideFormAction(FORM_IDLE, form({ formId: ids.form!, back, approve: "1", waiveFee: "1" }))).toMatchObject({ ok: false, field: "reason", message: "Write why the fee is waived." });
    expect((await db.examForm.findUniqueOrThrow({ where: { id: ids.form! }, select: { status: true } })).status).toBe("SUBMITTED");
  });

  it("STU-14: the office's reason says that it is why the form was refused", async () => {
    await signIn(c.user.ctrl!, "EXAM_CONTROLLER");
    expect(await decideFormAction(FORM_IDLE, form({ formId: ids.form!, back: "/exam-cell", approve: "0", reason: "ZZ wrong paper" }))).toMatchObject({ ok: true });
    expect(words(await page())).toContain("Refused: ZZ wrong paper");
  });
});

describe("a student's own exam forms (STU-13, STU-14)", () => {
  const base = { id: "f", sessionId: "s", sessionName: "Winter 2026 (odd term 2026-27)", courses: [], eligible: true, eligibilityNote: null, noDues: false, feePaise: 0, lateFeePaise: 0, demandStatus: null, opensAt: null, closesAt: null, windowOpen: false, backlogsToAdd: [] };
  const data = {
    name: "ZZ",
    canAct: true,
    forms: [
      { ...base, status: "DRAFT", refusalReason: null, noDuesLines: [{ desk: "ACCOUNTS", cleared: false, owedPaise: 100, itemsOut: 0 }, { desk: "LAB", cleared: false, owedPaise: 0, itemsOut: 1 }, { desk: "LIBRARY", cleared: true, owedPaise: 0, itemsOut: 0 }] },
      { ...base, id: "g", status: "REFUSED", refusalReason: "ZZ wrong paper", noDuesLines: [] },
    ],
    tickets: [], seating: [], results: [], cgpa: null, creditsEarned: 0, documents: [], revaluations: [], backlogs: [],
    credits: [{ id: "k", studentMembershipId: "m", studentName: "ZZ", termName: "ZZ Odd", credits: 1, status: "PENDING", abcRef: null }],
  } as unknown as MyExams;
  const drawn = async (tr: typeof t) => words(await html(MyExamsView({ data, t: tr, locale: "en", back: "/student/exams", title: "ZZ" })));

  it("name the desk in the reader's words and say why a form was refused", async () => {
    const page = await drawn(t);
    expect(page).toContain(`No-dues not complete: ${t("collegeOffice.deskACCOUNTS")}, ${t("collegeOffice.deskLAB")}`);
    expect(page).toContain("Refused: ZZ wrong paper");
    expect(page).toContain("· 1 credit ·");
    for (const tr of [hi, mr]) expect(await drawn(tr)).not.toMatch(/ACCOUNTS|LAB\b/);
  });
});

describe("the head of department's pages (STU-7, STU-16, STU-21)", () => {
  const row = (student: string, course: string) => ({ studentMembershipId: student, name: `ZZ ${student}`, rollNumber: null, offeringId: course, courseCode: course, courseName: course, held: 10, attended: 5, percent: 50, threshold: 75, eligible: false, condoned: false, lastNoticeAt: null });
  const page = async () => words(await html(await HodDefaultersPage()));

  it("STU-7: counts the notices as notices, one by one where it is one", async () => {
    await signIn(ids.hod!, "HOD");
    stand.report = { termId: c.term, rows: [row("a", "ZZ1"), row("a", "ZZ2"), row("b", "ZZ1")], noticesSent: 3 };
    let shown = await page();
    expect(shown).toContain("2 below the rule");
    expect(shown).not.toContain("3 told");
    expect(shown).toContain("3 notices sent just now, one for each course a student is short in.");
    stand.report = { termId: c.term, rows: [row("a", "ZZ1")], noticesSent: 1 };
    shown = await page();
    expect(shown).toContain("1 notice sent just now.");
    stand.report = { termId: c.term, rows: [row("a", "ZZ1")], noticesSent: 0 };
    expect(await page()).toContain(t("academics.noticesNoneNew"));
  });

  it("STU-21: with nobody below the rule, nobody is said to have been told", async () => {
    await signIn(ids.hod!, "HOD");
    stand.report = { termId: c.term, rows: [], noticesSent: 0 };
    const shown = await page();
    expect(shown).toContain("0 below the rule");
    expect(shown).not.toContain(t("academics.noticesNoneNew"));
  });

  it("STU-16: a course nobody sat has no result yet, and one that was sat keeps its figures", async () => {
    await signIn(ids.hod!, "HOD");
    stand.results = { termName: "ZZ Odd", appeared: 4, passed: 3, passRatePercent: 75, byCourse: [{ key: "1", label: "ZZ101", appeared: 0, passed: 0, passRatePercent: 0 }, { key: "2", label: "ZZ201", appeared: 4, passed: 3, passRatePercent: 75 }], toppers: [], openBacklogs: 0, repeat: null };
    const shown = words(await html(await HodPage({ searchParams: Promise.resolve({}) })));
    expect(shown).not.toContain("0 of 0");
    expect(shown).toMatch(/ZZ101\nno result yet/);
    expect(shown).toMatch(/ZZ201\n3 of 4 · 75 %/);
  });
});

describe("a report card of a college (STU-5, STU-24)", () => {
  beforeAll(async () => {
    const year = (await db.academicYear.create({ data: { schoolId: c.id, name: `ZZ ${c.stamp}`, startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
    await db.user.update({ where: { id: c.user.s1! }, data: { birthdate: new Date("2005-01-01T00:00:00Z"), isMinor: false } });
    await db.user.update({ where: { id: c.user.s2! }, data: { birthdate: new Date("2012-01-01T00:00:00Z"), isMinor: true } });
    for (const n of [1, 2]) {
      ids[`card${n}`] = (await db.reportCard.create({ data: { schoolId: c.id, classId: ids.class!, studentMembershipId: c.students[n - 1]!, academicYearId: year, title: "ZZ Semester 1", fromDateKey: "2026-06-01", toDateKey: "2026-10-31", overallPercentMilli: 41_000, status: "PUBLISHED", publishedAt: new Date() }, select: { id: true } })).id;
      await db.guardianship.create({ data: { parentUserId: ids.father!, studentMembershipId: c.students[n - 1]!, studentSchoolId: c.id, status: "ACTIVE" } });
    }
  });
  const card = async (n: 1 | 2, from?: string, locale: "en" | "hi" = "en") => html(await ReportCardPage({ params: Promise.resolve({ cardId: ids[`card${n}`]! }), searchParams: Promise.resolve({ from }) }), locale);
  const backOf = (page: string, label: string) => new RegExp(`<a[^>]*href="([^"]*)"[^>]*>(?:<svg.*?</svg>)?${label}`).exec(page)?.[1];

  it("STU-5: a student goes back to their results, and to the page the address names where it names one", async () => {
    await signIn(c.user.s1!, "STUDENT");
    expect(backOf(await card(1), t("reportView.back"))).toBe("/student/exams");
    expect(backOf(await card(1, "/archive"), t("reportView.back"))).toBe("/archive");
    expect(backOf(await card(1, "//zz.example"), t("reportView.back"))).toBe("/student/exams");
  });

  it("STU-5: the college's head and a guardian go back to a page they have", async () => {
    await signIn(c.user.principal!, "PRINCIPAL");
    expect(backOf(await card(1), t("reportView.back"))).toBe("/principal/college");
    await signIn(ids.father!, "PARENT", null);
    expect(backOf(await card(2, undefined, "hi"), hi("reportView.back"))).toBe("/parent");
  });

  it("STU-5: a guardian the student shares nothing with is given the way home", async () => {
    await signIn(ids.father!, "PARENT", null);
    const page = await card(1, undefined, "hi");
    expect(page).toContain(hi("familyGaps.notSharedTitle"));
    expect(backOf(page, hi("collegeOffice.goHome"))).toBe("/parent");
  });

  it("STU-5: at a school the way back stays the report cards' tab", async () => {
    await db.school.update({ where: { id: c.id }, data: { kind: "SCHOOL" } });
    try {
      await signIn(c.user.s1!, "STUDENT");
      expect(backOf(await card(1), t("reportView.back"))).toBe("/exams?tab=cards");
    } finally {
      await db.school.update({ where: { id: c.id }, data: { kind: "AUTONOMOUS_COLLEGE" } });
    }
  });

  it("STU-24: the two default signature words are the reader's, and a word the office typed stays as typed", async () => {
    await signIn(ids.father!, "PARENT", null);
    const page = words(await card(2, undefined, "hi"));
    const { signatureLeft, signatureRight } = DEFAULT_REPORT_CARD_CONFIG.layout;
    for (const word of [signatureLeft, signatureRight]) {
      expect(page).not.toContain(word);
      for (const tr of [hi, mr]) expect(reportCardDefaultLabel(word, tr)).not.toMatch(/[A-Za-z]/);
    }
    // In a college's own words: its principal is no headteacher, and its class has a mentor.
    const college = translator("hi", "COLLEGE");
    expect(page).toContain(college("reportCardDefaults.classTeacher"));
    expect(page).toContain(college("reportCardDefaults.principal"));
    expect(reportCardDefaultLabel("Head of the college", hi)).toBe("Head of the college");
  });
});

describe("the printed grade card and transcript (STU-15, STU-25)", () => {
  type Line = { text: string; y: number; height: number };
  /** Every line of text of a paper's first page, with its baseline and the height of its letters. */
  async function printed(data: Partial<ExamDocumentData>, tr = t): Promise<Line[]> {
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const row = { id: "zz", schoolId: "zz", serial: "GC/ZZ/0001", code: "ZZCODE", issuedAt: new Date("2026-12-23T06:00:00Z"), sealPng: null, signaturePng: null };
    const paper = { row, zone: "Asia/Kolkata", data: { kind: "GRADE_CARD", college: { name: "ZZ Institute of Technology", university: "ZZ University", autonomous: true }, student: { name: "ZZ Student", code: "1", prn: "1", programme: "ZZ BE" }, terms: [], cgpa: 8, creditsEarned: 4, cls: null, yearOfPassing: null, ...data } } as unknown as Parameters<typeof renderExamDocumentPdf>[0];
    const doc = await getDocument({ data: new Uint8Array(await renderExamDocumentPdf(paper, tr, "http://localhost")), verbosity: 0 }).promise;
    const content = await (await doc.getPage(1)).getTextContent();
    return content.items.flatMap((i) => ("str" in i && i.str.trim() ? [{ text: i.str, y: i.transform[5] as number, height: i.height }] : []));
  }
  const term = (status: string, cls: string | null) => ({ sessionName: `ZZ ${status}`, publishedOn: null, sgpa: 8, credits: 4, status, cls, courses: [] });

  it("STU-15: a term without a class prints its result, and one with a class its class", async () => {
    const lines = (await printed({ kind: "TRANSCRIPT", terms: [term("ATKT", null), term("FAIL", null), term("PASS", null), term("PASS", "FIRST")] })).map((l) => l.text).join("\n");
    for (const word of ["examCell.resultATKT", "examCell.resultFAIL", "examCell.resultPASS", "examCell.classFIRST"] as const) expect(lines.split("\n")).toContain(t(word));
    expect(lines.split("\n")).not.toContain("—");
  });

  it("STU-25: the university's line stands clear of the college's name", async () => {
    const lines = await printed({ terms: [term("PASS", "FIRST")] });
    const name = lines.find((l) => l.text.includes("ZZ Institute"))!;
    const under = lines.find((l) => l.text.includes("autonomous"))!;
    // The two baselines stand apart by the smaller line's letters and the tails of the larger ones (a quarter of its size): closer, the lines ran into each other.
    expect(name.y - under.y).toBeGreaterThan(under.height + name.height / 4);
  });
});
