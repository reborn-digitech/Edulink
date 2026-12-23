/**
 * WHAT A WALK THROUGH MARKS, RESULTS AND FORMS FOUND (23 December 2026, MRK-0 to MRK-17).
 *
 * A form that lost its only paper; a barred subject the result did not name; credits that were the term's own and did not
 * say so; a cleared paper that "may be sat"; a wrong mark refused without saying whose; a rate of nought of nobody.
 *
 * Scratch ZZ colleges of this suite's own (tag "GapXmarks…"), removed afterwards.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
(globalThis as { React?: typeof React }).React = React;

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
// The reader's language is read from their session, which no transaction of a school may read: with a real session it fails there.
vi.mock("@/lib/i18n/server", async (original) => {
  const real = await original<typeof import("@/lib/i18n/server")>();
  const { isInTenantTransaction } = await import("@/lib/tenant-context");
  return { ...real, getT: async (kind?: string | null) => (isInTenantTransaction() ? Promise.reject(new Error("the language was asked for inside a transaction")) : real.getT(kind)) };
});
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx, requireContext: async () => who.ctx }));

import { en } from "@edulink/i18n/en";
import { hi } from "@edulink/i18n/hi";
import { mr } from "@edulink/i18n/mr";
import { examResultsSchema, marksPlanSchema, myExamsSchema, schemeSaveSchema, type MarksPlan } from "@edulink/contracts";
import { saveSchemeAction } from "@/app/(app)/admin/academics/actions";
import { enterMarksAction } from "@/app/(app)/exam-cell/actions";
import { saveMarksAction } from "@/app/(app)/faculty/actions";
import { MyExamsView } from "@/components/exam-cell/mine";
import { fieldClass } from "@/components/ui/field-class";
import { ToastProvider } from "@/components/ui/toast";
import { saveScheme } from "@/lib/academics";
import { addLatePaper, documentForPdf, issueDocument, myExams, takeLatePaperBack } from "@/lib/exam-cell-after";
import { publishRun, resultsView, runResults } from "@/lib/exam-cell-marks";
import { renderExamDocumentPdf } from "@/lib/exam-cell-pdf";
import { FORM_IDLE, type FormState } from "@/lib/form-state";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import type { ActiveContext } from "@/lib/session";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";
import { setUpDom, type Dom } from "./ta-web-shell-ui-dom";

const t = translator("en");
const made: College[] = [];
let n = 0;
async function college(tag: string, opts: Parameters<typeof makeCollege>[1] = {}): Promise<College> {
  const c = await makeCollege(`GapXmarks${tag}`, opts);
  made.push(c);
  await db.academicYear.create({ data: { schoolId: c.id, name: "ZZ 2026-27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true } });
  return c;
}
afterAll(async () => {
  for (const c of made) await c.drop();
  await db.$disconnect();
}, 120_000);

async function settled(node: React.ReactNode): Promise<React.ReactNode> {
  if (Array.isArray(node)) return Promise.all(React.Children.toArray(node).map(settled));
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return node;
  if (typeof node.type === "function" && node.type.constructor.name === "AsyncFunction") return settled(await (node.type as (p: unknown) => Promise<React.ReactNode>)(node.props));
  return node.props.children === undefined ? node : { ...node, props: { ...node.props, children: await settled(node.props.children) } };
}
const html = async (page: React.ReactNode) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await settled(page))));
const text = (x: string) => x.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const minePage = async (ctx: ActiveContext) => text(await html(MyExamsView({ data: myExamsSchema.parse(await myExams(ctx)), t, locale: "en", back: "/student/exams", title: "ZZ" })));
const params = (p: Record<string, string> = {}) => ({ searchParams: Promise.resolve(p) });
const session = (sessionId: string, p: Record<string, string> = {}) => ({ params: Promise.resolve({ sessionId }), ...params(p) }) as never;
async function pdfWords(ctx: ActiveContext, documentId: string): Promise<string> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await getDocument({ data: new Uint8Array(await renderExamDocumentPdf(await documentForPdf(ctx, documentId), t, "http://localhost")), verbosity: 0 }).promise;
  return (await (await pdf.getPage(1)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" ").replace(/\s+/g, " ");
}
async function course(c: College, name: string, plan: MarksPlan | null = null): Promise<{ id: string; code: string; offering: string }> {
  const code = `ZGX${(n += 1)}${c.suffix}`.slice(0, 16);
  const { id } = await db.course.create({ data: { schoolId: c.id, schemeId: c.schemeId, code, name, semester: 1, creditsL: 4, marksPlan: plan ? JSON.stringify(plan) : null }, select: { id: true } });
  return { id, code, offering: (await db.courseOffering.create({ data: { schoolId: c.id, termId: c.term, courseId: id }, select: { id: true } })).id };
}
async function member(c: College, key: string, role: string): Promise<ActiveContext> {
  const { id } = await db.user.create({ data: { name: `ZZ Gap xmarks ${key}`, email: `zz-tacec-xmarks-${key}-${c.stamp}@test.invalid` }, select: { id: true } });
  const m = await db.membership.create({ data: { userId: id, schoolId: c.id, role, status: "ACTIVE" }, select: { id: true } });
  return { ...c.ctx("ctrl"), membershipId: m.id, role: role as never, user: { ...c.ctx("ctrl").user, id } };
}
const publish = async (c: College, sessionId: string) => publishRun(c.ctx("ctrl"), sessionId, (await runResults(c.ctx("ctrl"), sessionId)).id!);
const formData = (fields: Record<string, string>, many: [string, string][] = []) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  for (const [k, v] of many) f.append(k, v);
  return f;
};

describe("MRK-1: a form whose only paper was taken back", () => {
  let c: College;
  const ORDER = { number: "ZZ/Exam/7", day: "2026-09-01" };
  const taking = async (name: string, more: object = {}) => (await db.examSession.create({ data: { schoolId: c.id, name: `${name} ${c.stamp}`, kind: "SUPPLEMENTARY", termId: c.term, status: "FORMS", feePerCoursePaise: 20_000, feePerBacklogPaise: 50_000, ...more }, select: { id: true } })).id;
  async function owed(student: string): Promise<string> {
    const { id } = await course(c, "ZZ Old paper");
    await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: student, courseId: id, status: "OPEN", firstFailedAt: new Date("2015-01-10T06:00:00Z"), firstFailedSessionId: "zz-gap-xmarks-before", attempts: 1 } });
    return id;
  }
  beforeAll(async () => {
    c = await college("Form", { students: 3 });
    await db.programme.update({ where: { id: c.programmeId }, data: { maxYears: 12 } });
  }, 120_000);

  it("is gone with it, on the record, from the student's page and from the exam cell's list", async () => {
    const s = c.students[0]!;
    const paper = await owed(s);
    const at = await taking("ZZ Gone");
    await addLatePaper(c.ctx("ctrl"), at, { studentMembershipId: s, courseId: paper, order: ORDER });
    const form = await db.examForm.findFirstOrThrow({ where: { sessionId: at }, select: { id: true } });
    await takeLatePaperBack(c.ctx("ctrl"), at, { studentMembershipId: s, courseId: paper });
    expect(await db.examForm.count({ where: { sessionId: at } })).toBe(0);
    expect((await myExams(c.ctx("s1"))).forms).toEqual([]);
    expect(await minePage(c.ctx("s1"))).not.toContain("Submit my form");
    expect(await db.auditLog.count({ where: { schoolId: c.id, action: "exam.form.remove", targetId: form.id, actorUserId: c.user.ctrl! } })).toBe(1);
  }, 60_000);

  it("stays where a fee was charged and forgiven, says it holds no paper, and is not offered to be sent", async () => {
    const s = c.students[1]!;
    const paper = await owed(s);
    const at = await taking("ZZ Forgiven");
    await addLatePaper(c.ctx("ctrl"), at, { studentMembershipId: s, courseId: paper, order: ORDER });
    const year = await db.academicYear.findFirstOrThrow({ where: { schoolId: c.id }, select: { id: true } });
    const d = await db.feeDemand.create({ data: { schoolId: c.id, academicYearId: year.id, studentMembershipId: s, label: "ZZ Examination", dueDate: new Date("2026-12-31T00:00:00Z"), grossPaise: 50_000, netPaise: 50_000, linesJson: "[]", status: "WAIVED" }, select: { id: true } });
    await db.examForm.updateMany({ where: { sessionId: at }, data: { feeDemandId: d.id, feePaise: 50_000 } });
    await takeLatePaperBack(c.ctx("ctrl"), at, { studentMembershipId: s, courseId: paper });
    expect(await db.examForm.findMany({ where: { sessionId: at }, select: { status: true, coursesJson: true } })).toEqual([{ status: "DRAFT", coursesJson: "[]" }]);
    who.ctx = c.ctx("ctrl");
    const { default: SessionPage } = await import("@/app/(app)/exam-cell/sessions/[sessionId]/page");
    const desk = text(await html(await SessionPage(session(at))));
    expect(await minePage(c.ctx("s2"))).toContain("No paper is on this form.");
    // On the exam cell's line the ledger's words follow, so there is no full stop before the dot.
    expect(desk).toContain("No paper on the form · on the ledger: Waived");
    expect(await minePage(c.ctx("s2"))).not.toContain("Submit my form");
    expect(desk).not.toContain(t("examCell.submitFor"));
    // The session has no closing day.
    expect(await minePage(c.ctx("s2"))).not.toContain("until —");
  }, 60_000);

  it("a form whose only subject was barred may still be sent, to be judged again", async () => {
    const at = await taking("ZZ Barred alone", { kind: "REGULAR" });
    await db.examForm.create({ data: { schoolId: c.id, sessionId: at, studentMembershipId: c.students[2]!, coursesJson: JSON.stringify([{ courseId: c.c1, kind: "REGULAR", mark: "BARRED" }]) } });
    expect(await minePage(c.ctx("s3"))).toContain("Submit my form");
  });
});

describe("MRK-2, MRK-3: what a term's result leaves out is said beside it", () => {
  let c: College;
  let old: { id: string; code: string };
  let winter = "";
  const BARRED = () => `Not entered, as attendance was short: ZCA${c.suffix} ZZ Mechanics`;
  beforeAll(async () => {
    c = await college("Result", { students: 2 });
    const [s1, s2] = c.students as [string, string];
    const k = await course(c, "ZZ Old paper");
    old = k;
    await db.internalLock.create({ data: { schoolId: c.id, offeringId: k.offering, termId: c.term, outOf: 30, totalsJson: JSON.stringify([{ studentMembershipId: s2, totalHundredths: 2000 }]), lockedByUserId: c.user.ctrl! } });
    winter = await c.session("ZZ Winter");
    const papers = (student: string, rows: object[]) => db.examForm.updateMany({ where: { sessionId: winter, studentMembershipId: student }, data: { coursesJson: JSON.stringify(rows) } });
    await papers(s1, [{ courseId: c.c1, kind: "REGULAR", mark: "BARRED" }, { courseId: c.c2, kind: "REGULAR" }]);
    await papers(s2, [{ courseId: c.c1, kind: "REGULAR" }, { courseId: c.c2, kind: "REGULAR" }, { courseId: k.id, kind: "BACKLOG" }]);
    await c.mark(winter, c.c2, s1, 50_000);
    await c.mark(winter, c.c1, s2, 50_000);
    await c.mark(winter, c.c2, s2, 5_000);
    await c.mark(winter, k.id, s2, 50_000);
    await publish(c, winter);
  }, 120_000);

  it("a subject barred for attendance is named on the student's page, the exam cell's and the grade card", async () => {
    who.ctx = c.ctx("ctrl");
    const { default: ResultsPage } = await import("@/app/(app)/exam-cell/sessions/[sessionId]/results/page");
    expect(await minePage(c.ctx("s1"))).toContain(BARRED());
    expect(text(await html(await ResultsPage(session(winter))))).toContain(BARRED());
    const rows = examResultsSchema.parse(await resultsView(c.ctx("principal"), winter)).rows;
    expect(rows.map((r) => r.barred?.map((b) => b.name))).toEqual([["ZZ Mechanics"], undefined]);
    for (const kind of ["GRADE_CARD", "TRANSCRIPT"] as const) {
      const paper = (await issueDocument(c.ctx("ctrl"), { kind, studentMembershipId: c.students[0]! })).id!;
      expect(await pdfWords(c.ctx("s1"), paper), kind).toContain(BARRED());
    }
    const other = (await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: c.students[1]! })).id!;
    expect(await pdfWords(c.ctx("s2"), other)).not.toContain("attendance was short");
  }, 60_000);

  it("a guardian who may not read attendance is not told of it by the result or by the paper", async () => {
    const s = c.students[0]!;
    const { id } = await db.user.create({ data: { name: "ZZ Gap xmarks parent", email: `zz-tacec-xmarks-parent-${c.stamp}@test.invalid` }, select: { id: true } });
    await db.user.update({ where: { id: c.user.s1! }, data: { isMinor: false, birthdate: new Date("2004-01-01T00:00:00Z") } });
    const link = await db.guardianship.create({ data: { parentUserId: id, studentMembershipId: s, studentSchoolId: c.id, relation: "PARENT", status: "ACTIVE" }, select: { id: true } });
    const allow = (grant: string) => db.studentConsent.create({ data: { schoolId: c.id, studentMembershipId: s, guardianshipId: link.id, grant } });
    const parent = { ...c.ctx("s1"), role: "PARENT", membershipId: null, schoolId: null, user: { ...c.ctx("s1").user, id } } as unknown as ActiveContext;
    const paper = (await issueDocument(c.ctx("ctrl"), { kind: "GRADE_CARD", studentMembershipId: s })).id!;
    await allow("RESULTS");
    expect((await myExams(parent, s)).results[0]!.result.barred).toBeUndefined();
    expect(await pdfWords(parent, paper)).not.toContain("attendance was short");
    await allow("ATTENDANCE");
    expect((await myExams(parent, s)).results[0]!.result.barred).toHaveLength(1);
    expect(await pdfWords(parent, paper)).toContain(BARRED());
  }, 60_000);

  it("the credits are said to be of the term's own courses, and those of an old paper passed stand beside them", async () => {
    // 3 of its own two courses' 7, and the old paper's 4: the statement of credits says 7.
    const page = await minePage(c.ctx("s2"));
    expect(page).toContain("Credits of this term's own courses: 3 of 7 · credits of old papers passed: 4");
    expect(await minePage(c.ctx("s1"))).toContain("4 of 4 credits");
    const paper = (await issueDocument(c.ctx("ctrl"), { kind: "TRANSCRIPT", studentMembershipId: c.students[1]! })).id!;
    const words = await pdfWords(c.ctx("s2"), paper);
    expect(words).toContain(old.code);
    expect(words).toContain("Credits of this term's own courses: 3 · credits of old papers passed: 4");
  }, 60_000);
});

describe("MRK-4: the last day of an old paper", () => {
  it("is not said of a cleared one, and is over for one past the limit", async () => {
    const c = await college("Days", { students: 1 });
    const row = (status: string, courseId: string, year: number) => db.backlog.create({ data: { schoolId: c.id, studentMembershipId: c.students[0]!, courseId, status, firstFailedAt: new Date(`${year}-01-10T06:00:00Z`), firstFailedSessionId: "zz-gap-xmarks-before", attempts: 1 } });
    const [open, cleared, lapsed] = [await course(c, "ZZ Open"), await course(c, "ZZ Cleared"), await course(c, "ZZ Lapsed")];
    await row("OPEN", open.id, 2026);
    await row("CLEARED", cleared.id, 2026);
    await row("LAPSED", lapsed.id, 2015);
    who.ctx = c.ctx("ctrl");
    const { default: AfterPage } = await import("@/app/(app)/exam-cell/after/page");
    for (const page of [await minePage(c.ctx("s1")), text(await html(await AfterPage(params() as never)))]) {
      expect(page).toMatch(/ZZ Open[^·]* · [^Z]*may be sat until 10\/01\/2033/);
      expect(page).toMatch(/could be sat until 10\/01\/2022/);
      expect(page.match(/may be sat until/g)).toHaveLength(1);
      expect(page.match(/sat until/g)).toHaveLength(2);
    }
  }, 60_000);
});

describe("MRK-7, MRK-8: a wrong mark is refused by the student's name, at its own box", () => {
  let c: College;
  beforeAll(async () => {
    c = await college("Entry", { students: 2 });
  }, 120_000);
  const enter = (sessionId: string, courseId: string, boxes: Record<string, string>, parts: string[] = []): Promise<FormState> => {
    who.ctx = c.ctx("ctrl");
    return enterMarksAction(FORM_IDLE, formData({ sessionId, courseId, back: "/exam-cell", ...boxes }, [...c.students.map((s): [string, string] => ["studentMembershipId", s]), ...parts.map((p): [string, string] => ["partKey", p])]));
  };

  it("in the examination's marks, by the scheme and by part", async () => {
    const [s1, s2] = c.students as [string, string];
    const plan = marksPlanSchema.parse({ parts: [{ key: "TH", name: "Theory paper", short: "TH", kind: "WRITTEN", head: null, givenBy: "EXAMINATION", max: 70, minPercent: 40 }, { key: "PR", name: "Practical", short: "PR", kind: "PRACTICAL", head: null, givenBy: "EXAMINATION", max: 25, minPercent: 40 }], heads: [], minPercent: 40, resit: "PARTS" });
    const k = await course(c, "ZZ In parts", plan);
    const at = await c.session("ZZ Entry", { courses: [{ courseId: c.c1, kind: "REGULAR" }, { courseId: k.id, kind: "REGULAR" }] });
    expect(await enter(at, c.c1, { [`marks_${s1}`]: "40", [`marks_${s2}`]: "71" })).toMatchObject({ ok: false, message: "ZZ TACEC s2: marks must be between 0 and 70, to at most three places.", field: `marks_${s2}`, values: { [`marks_${s1}`]: "40" } });
    expect(await enter(at, k.id, { [`marks_${s1}_TH`]: "40", [`marks_${s2}_PR`]: "26" }, ["TH", "PR"])).toMatchObject({ ok: false, message: "ZZ TACEC s2, Practical: marks must be between 0 and 25, to at most three places.", field: `marks_${s2}_PR` });
    expect(await db.examMark.count({ where: { sessionId: at } })).toBe(0);
  }, 60_000);

  it("in the college's own marks", async () => {
    const [s1, s2] = c.students as [string, string];
    const teacher = await member(c, "teacher", "FACULTY");
    const k = await course(c, "ZZ Tests");
    await db.courseOffering.update({ where: { id: k.offering }, data: { facultyMembershipId: teacher.membershipId } });
    for (const s of [s1, s2]) await db.courseRegistration.create({ data: { schoolId: c.id, offeringId: k.offering, termId: c.term, studentMembershipId: s, kind: "CORE" } });
    const { id } = await db.internalComponent.create({ data: { schoolId: c.id, offeringId: k.offering, name: "Unit test 1", kind: "UNIT_TEST", maxMarks: 20, weight: 10 }, select: { id: true } });
    who.ctx = teacher;
    expect(await saveMarksAction(FORM_IDLE, formData({ offeringId: k.offering, componentId: id, [`mark:${s1}`]: "12", [`mark:${s2}`]: "21" }))).toMatchObject({ ok: false, message: "ZZ TACEC s2: marks cannot be more than 20.", field: `mark:${s2}` });
    // What is no mark at all names the student as well, and is never kept as an absence.
    expect(await saveMarksAction(FORM_IDLE, formData({ offeringId: k.offering, componentId: id, [`mark:${s1}`]: "12", [`mark:${s2}`]: "7,5" }))).toMatchObject({ ok: false, message: "ZZ TACEC s2: 7,5 is not a mark. Type a number with at most one decimal place, or AB for absent.", field: `mark:${s2}`, values: { [`mark:${s1}`]: "12" } });
    expect(await db.internalMark.count({ where: { componentId: id } })).toBe(0);
    expect(await saveMarksAction(FORM_IDLE, formData({ offeringId: k.offering, componentId: id, [`mark:${s1}`]: "12.5", [`mark:${s2}`]: "ab" }))).toMatchObject({ ok: true });
    expect(await db.internalMark.findMany({ where: { componentId: id }, select: { studentMembershipId: true, marksTenths: true }, orderBy: { marksTenths: "asc" } })).toEqual([{ studentMembershipId: s1, marksTenths: 125 }, { studentMembershipId: s2, marksTenths: null }]);
  }, 60_000);
});

describe("a wrong box stays marked", () => {
  it("whatever box it is, by the mark the form sets on it", () => {
    // ActionForm sets aria-invalid on the box a refusal names, after the page has drawn it.
    expect(fieldClass("w-24").split(" ")).toEqual(expect.arrayContaining(["aria-invalid:border-danger", "aria-invalid:ring-danger/25", "border-border"]));
  });
});

describe("MRK-9: the note beside Print the class", () => {
  let dom: Dom;
  beforeAll(async () => {
    dom = await setUpDom("http://localhost/exam-cell/after");
  });
  afterEach(() => dom.unmountAll());
  afterAll(() => vi.unstubAllGlobals());

  it("goes when another class is chosen, and when a card has been issued since", async () => {
    const { PrintClassCards } = await import("@/components/exam-cell/print-class-cards");
    const print = (issued: string) => React.createElement(PrintClassCards, { ready: async () => ({ ok: false, message: "No card is issued yet." }), issued } as never, React.createElement("select", { name: "divisionId" }, React.createElement("option", { value: "a" }, "A"), React.createElement("option", { value: "b" }, "B")), React.createElement("button", { type: "submit" }, "Print"));
    const { root, host } = await dom.mount(print("0"));
    const refuse = async () => {
      await dom.act(async () => {
        host.querySelector("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
      });
      expect(host.querySelector('[role="alert"]')?.textContent).toContain("No card is issued yet.");
    };
    await refuse();
    await dom.act(() => {
      const select = host.querySelector("select")!;
      select.value = "b";
      select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await refuse();
    await dom.act(() => root.render(print("1")));
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});

describe("MRK-10: rates of a term nobody has sat", () => {
  it("say that no result is published, and no nought", async () => {
    const c = await college("Rates", { students: 2 });
    const teacher = await member(c, "rates", "FACULTY");
    await db.courseOffering.updateMany({ where: { id: { in: [c.o1, c.o2] } }, data: { facultyMembershipId: teacher.membershipId } });
    who.ctx = c.ctx("ctrl");
    const { default: AnalyticsPage } = await import("@/app/(app)/exam-cell/analytics/page");
    const page = async () => text(await html(await AnalyticsPage(params({ term: c.term }))));
    const before = await page();
    expect(before).not.toMatch(/\d%|0 of 0| —/);
    // The year's figures, each of the three groups, and the sessions.
    expect(before.match(/No published results yet\./g)).toHaveLength(5);
    const at = await c.session("ZZ Rates", { courses: [{ courseId: c.c1, kind: "REGULAR" }] });
    await c.mark(at, c.c1, c.students[0]!, 50_000);
    await c.mark(at, c.c1, c.students[1]!, 5_000);
    await publish(c, at);
    const after = await page();
    expect(after).toContain("1 of 2 passed");
    expect(after).toContain("2 appeared");
    expect(after).not.toMatch(/went on —|—%|mean SGPA of those who went on —/);
    // The results are out and no class is on record for the course: said so, and not that no result is published.
    expect(after).toContain("By division No class is on record for the courses above.");
    await db.courseOffering.updateMany({ where: { id: { in: [c.o1, c.o2] } }, data: { facultyMembershipId: null } });
    expect(await page()).toContain("By faculty No teacher is on record for the courses above.");
  }, 60_000);
});

describe("MRK-0, MRK-12, MRK-14: the office's pages", () => {
  let c: College;
  let office: ActiveContext;
  beforeAll(async () => {
    c = await college("Office", { students: 1 });
    office = await member(c, "office", "ADMIN");
    who.ctx = office;
  }, 120_000);

  it("the link to a course's own marks goes to the fields it opens, and says what else it opens", async () => {
    who.ctx = office;
    const { default: ProgrammesPage } = await import("@/app/(app)/admin/academics/programmes/page");
    const shut = await html(await ProgrammesPage(params() as never));
    expect(shut).toContain('href="/admin/academics/programmes?marks=1#marks"');
    expect(text(shut)).toContain("the percentage of marks");
    const open = await html(await ProgrammesPage(params({ marks: "1" }) as never));
    expect(open).toMatch(/<div id="marks"[^>]*>(?:(?!<\/div><div id=).)*Marks for each course/s);
  }, 60_000);

  it("the last day of a late registration is written as every other day", async () => {
    who.ctx = office;
    await db.lateRegistration.create({ data: { schoolId: c.id, studentMembershipId: c.students[0]!, termId: c.term, reason: "ZZ illness", openUntil: "2026-12-31", askedByUserId: office.user.id } });
    const { default: RegistrationPage } = await import("@/app/(app)/admin/academics/registration/page");
    const page = text(await html(await RegistrationPage(params() as never)));
    expect(page).toContain("31/12/2026");
    expect(page).not.toContain("2026-12-31");
  }, 60_000);

  it("a class that does not start lower than the one above it is named, at its box", async () => {
    const rules = { minPercentPerCourse: 40, atktLimit: 2, totalCredits: 120, internalMax: 30, externalMax: 70, minTermCredits: 0, maxTermCredits: 30 };
    const input = (percentBands: { cls: string; minPercent: number }[]) => schemeSaveSchema.parse({ id: c.schemeId, programmeId: c.programmeId, name: "ZZ Scheme", effectiveYear: 2026, gradingTable: [{ grade: "A", points: 8, minPercent: 40 }, { grade: "F", points: 0, minPercent: 0 }], passingRules: { ...rules, classBy: "PERCENT", percentBands } });
    expect(await refusalOf(saveScheme(office, input([])))).toMatchObject({ key: "academics.refusePercentBands" });
    expect(await refusalOf(saveScheme(office, input([{ cls: "DISTINCTION", minPercent: 50 }, { cls: "FIRST", minPercent: 70 }])))).toMatchObject({ key: "academics.refusePercentOrder", vars: { lower: "First class", upper: "First class with distinction" } });
    who.ctx = office;
    const sent = { id: c.schemeId, programmeId: c.programmeId, name: "ZZ Scheme", effectiveYear: "2026", gradingTable: "A 8 40\nF 0 0", ...Object.fromEntries(Object.entries(rules).map(([k, v]) => [k, String(v)])), classBy: "PERCENT", finishBy: "CREDITS" };
    expect(await saveSchemeAction(FORM_IDLE, formData({ ...sent, percentDISTINCTION: "75", percentFIRST: "60", percentPASS: "60" }))).toMatchObject({ ok: false, message: "Pass class must start lower than First class.", field: "percentPASS", values: { percentFIRST: "60" } });
    expect(await saveSchemeAction(FORM_IDLE, formData(sent))).toMatchObject({ ok: false, field: "percentDISTINCTION" });
  }, 60_000);
});

describe("MRK-5: a list of parts reads as many as there are", () => {
  it("no ready-made part's name holds a comma, in any language", () => {
    for (const d of [en, hi, mr]) for (const k of ["planTheoryCollege", "planTheoryPaper", "planPracticalCollege", "planPracticalExam", "planTheory"] as const) expect(d.academics[k], k).not.toContain(",");
  });
});
