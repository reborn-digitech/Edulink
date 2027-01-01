/**
 * Mends of the second wave as walked by a teacher and a head of department: the printed register and marks that fit the
 * paper, whom a missing entry is told to, a day whose class was not held, whom a yearly appraisal waits for, one course
 * in two divisions, counts of one, and lists that stay in sight.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/" }));

import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prerenderToNodeStream } from "react-dom/static";
import { db } from "@/lib/db";
import { createSession, getSession } from "@/lib/session";
import { translator } from "@/lib/i18n/dictionary";
import { ToastProvider } from "@/components/ui/toast";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { yearRecords } from "@/lib/appraisal-records";
import { facultyHome } from "@/lib/academics-homes";
import * as sheets from "@/components/academics/print-sheets";
import { TableScroll } from "@/components/ui/table-scroll";
import { TeacherCredentialList } from "@/components/iqac/teacher-credentials";
import { TeacherHistoryPanel } from "@/components/iqac/teacher-history";
import { AppraisalSheet } from "@/components/appraisal/sheet";
import { CourseFeedbackList } from "@/components/iqac/survey-desk";
import { ActivityRegister, ResearchRegister } from "@/components/iqac/registers";
import { ClaimsToDecide } from "@/components/academics/activity-points";
import OfferingPage from "@/app/(app)/faculty/offerings/[offeringId]/page";
import LecturePage from "@/app/(app)/faculty/lectures/[lectureId]/page";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

(globalThis as { React?: typeof React }).React = React;

const STAMP = Date.now();
const TODAY = "2026-12-24";
const t = translator("en", "COLLEGE");
const id: Record<string, string> = {};
const u: Record<string, string> = {};
const m: Record<string, string> = {};
const users: string[] = [];
const inWords = (el: React.ReactNode) => React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, el));
const plain = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&").replaceAll("<!-- -->", "");
const drawn = (el: React.ReactNode) => plain(renderToStaticMarkup(inWords(el)));
/** A page whose parts are read as it is drawn. */
async function page(of: Promise<React.ReactElement>) {
  let out = "";
  for await (const chunk of (await prerenderToNodeStream(inWords(await of))).prelude) out += String(chunk);
  return plain(out);
}
const el = (part: unknown, props: Record<string, unknown>) => React.createElement(part as React.FC<Record<string, unknown>>, props);
const parsed = (html: string) => {
  const at = html.matchAll(/<table[^>]*data-testid="(?:register|marks)-block"[^>]*>(.*?)<\/table>/g);
  return [...at].map(([, table]) => ({ heads: [...table!.split("</thead>")[0]!.matchAll(/<th [^>]*>(.*?)<\/th>/g)].slice(2).map(([, h]) => h!.replace(/<[^>]*>/g, " ").trim()), widths: [...table!.matchAll(/<col style="width:(\d+)px"/g)].map(([, w]) => Number(w)) }));
};
/** What is left of 697 px, A4 between margins of 12.7 mm, for the names. */
const forNames = (widths: number[]) => 697 - widths.reduce((sum, w) => sum + w, 0);

async function person(who: string, role: string) {
  u[who] = (await db.user.create({ data: { name: `ZZ Mend4 ${who}`, email: `zz-gap-mend4-teacher-${who}-${STAMP}@test.invalid`, isMinor: false, isTestFixture: true }, select: { id: true } })).id;
  users.push(u[who]!);
  m[who] = (await db.membership.create({ data: { userId: u[who]!, schoolId: id.college!, role, status: "ACTIVE", joinedAt: new Date("2025-07-01T06:00:00Z"), studentCode: role === "STUDENT" ? `ZM4${who}` : null }, select: { id: true } })).id;
}
const as = async (who: string, role: string) => {
  __resetCookies();
  __setHeaders({});
  await createSession(u[who]!, { schoolId: id.college!, role: role as never });
  return (await getSession())!;
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T10:00:00+05:30`) });
  id.college = (await db.school.create({ data: { name: `ZZ Gap mend4 teacher ${STAMP}`, slug: `zz-gap-mend4-teacher-${STAMP}`, code: `ZM4T${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-mend4-teacher-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(["ENGINEERING"]) }, select: { id: true } })).id;
  const schoolId = id.college;
  await db.schoolModule.create({ data: { schoolId, module: "ACADEMICS" } });
  await person("teacher", "FACULTY");
  await person("asha", "STUDENT");
  const departmentId = (await db.department.create({ data: { schoolId, code: "ZZA", name: "ZZ Computing" }, select: { id: true } })).id;
  const programmeId = (await db.programme.create({ data: { schoolId, departmentId, code: "ZZBT", name: "ZZ B.Tech.", level: "UG", durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
  const schemeId = (await db.scheme.create({ data: { schoolId, programmeId, name: "ZZ 2026", effectiveYear: 2026, passingRules: "{}" }, select: { id: true } })).id;
  const termId = (await db.academicTerm.create({ data: { schoolId, name: "ZZ Term", academicYear: "2026-27", startsOn: "2026-07-01", endsOn: "2027-01-31", registrationOpensOn: "2026-06-01", registrationClosesOn: "2026-07-10" }, select: { id: true } })).id;
  const courseId = (await db.course.create({ data: { schoolId, schemeId, code: "ZZ302", name: "ZZ Discrete Mathematics", semester: 1, creditsL: 3, kind: "CORE" }, select: { id: true } })).id;
  for (const key of ["A", "B"]) {
    const classId = (await db.class.create({ data: { schoolId, name: `ZZ SE ${key}`, joinCode: `ZM4T${key}${STAMP}` }, select: { id: true } })).id;
    id[`division${key}`] = (await db.division.create({ data: { schoolId, classId, programmeId, yearOfStudy: 2, academicYear: "2026-27" }, select: { id: true } })).id;
    id[key] = (await db.courseOffering.create({ data: { schoolId, termId, courseId, divisionId: id[`division${key}`]!, facultyMembershipId: m.teacher!, lectureHours: 3 }, select: { id: true } })).id;
  }
  const batchId = (await db.labBatch.create({ data: { schoolId, divisionId: id.divisionA!, name: "Q" }, select: { id: true } })).id;
  await db.labBatchMember.create({ data: { schoolId, batchId, divisionId: id.divisionA!, studentMembershipId: m.asha! } });
  await db.courseRegistration.create({ data: { schoolId, studentMembershipId: m.asha!, offeringId: id.A!, termId, kind: "CORE", registeredAt: new Date("2026-07-01T06:00:00Z") } });
  const lecture = async (offeringId: string, dateKey: string, startMinute: number, more: Record<string, unknown> = {}) => (await db.lecture.create({ data: { schoolId, offeringId, dateKey, startMinute, endMinute: startMinute + 50, kind: "LECTURE", ...more }, select: { id: true } })).id;
  const off = { cancelledAt: new Date("2026-12-20T06:00:00Z"), cancelReason: "ZZ Hall not free" };
  await lecture(id.A!, "2026-12-21", 600, off);
  await lecture(id.A!, "2026-12-22", 600, off);
  await lecture(id.A!, "2026-12-22", 700, { ...off, kind: "LAB", labBatchId: batchId });
  id.lab = await lecture(id.A!, "2026-12-23", 600, { kind: "LAB", labBatchId: batchId });
  await lecture(id.B!, "2026-12-23", 700);
}, 120_000);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T10:00:00+05:30`) }));
afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    await db.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
  }
  if (id.college) await db.school.delete({ where: { id: id.college } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
});

describe("the papers fit the paper (vteacher1)", () => {
  const students = [{ id: "s", name: "Venkatanarasimharajuvaripeta Krishnamurti", rollNumber: 202600120000, studentCode: "ZZ1", standing: "HERE", course: null, marks: {} }];

  it("ten classes stand in one block of the register, twenty-three in three with none left out, and the name has its width", () => {
    const classes = Array.from({ length: 23 }, (_, i) => ({ id: `k${i}`, dateKey: `2026-11-${String(i + 1).padStart(2, "0")}`, startMinute: 660, endMinute: 710, kind: "LECTURE", batch: null, topic: null, takenBy: "ZZ", attended: 0, marked: 1 }));
    const html = drawn(el(sheets.RegisterSheet, { t, streams: [], register: { threshold: 75, unmarked: 0, classes, notHeld: [], students } }));
    const blocks = parsed(html);
    // The least width is for the screen: with a browser's larger letters it would be wider than the paper.
    expect(html).toMatch(/<table class="[^"]*print:min-w-0[^"]*" data-testid="register-block"/);
    expect(blocks.map((b) => b.heads.length)).toEqual([sheets.CLASSES_PER_TABLE, sheets.CLASSES_PER_TABLE, 3]);
    expect(sheets.CLASSES_PER_TABLE).toBe(10);
    expect(blocks.flatMap((b) => b.heads.map((h) => h.slice(0, 5)))).toEqual(classes.map((k) => `${k.dateKey.slice(8)}/11`));
    for (const b of blocks) expect(forNames(b.widths)).toBeGreaterThanOrEqual(150);
  });

  it("twelve heads of internal marks are cut the same way, each head once and the total last", () => {
    const names = ["Internal Assessment 1", "Internal Assessment 2", "Assignment 1", "Assignment 2", "Presentation", "Attendance", "Practical record", "Mini project demonstration", "Quiz 1", "Quiz 2", "Tutorials", "Viva"];
    const components = names.map((name, i) => ({ id: `c${i}`, name, kind: "TEST", maxMarks: 20, moderated: true }));
    const blocks = parsed(drawn(el(sheets.MarksSheet, { t, sheet: { offeringId: "o", courseCode: "ZZ", courseName: "ZZ", internalMax: 100, weightTotal: 100, components, parts: [], locked: null, students: [{ studentMembershipId: "s", name: students[0]!.name, rollNumber: 202600120000, marks: {}, total: null, parts: {} }] } })));
    const heads = blocks.flatMap((b) => b.heads);
    expect(blocks.length).toBeGreaterThan(1);
    expect(heads.slice(0, 12).map((h, i) => h.startsWith(names[i]!))).toEqual(names.map(() => true));
    expect(heads.length).toBe(13);
    for (const b of blocks) expect(forNames(b.widths)).toBeGreaterThanOrEqual(150);
  });

  it("a table that scrolls on the screen is not cut on paper", () => {
    expect(drawn(el(TableScroll, { children: null }))).toContain("print:overflow-visible");
  });
});

describe("what is still to be written (vteacher2, vteacher9)", () => {
  const row = { id: "r", version: "1", kind: "AICTE_FACULTY_ID", body: "AICTE", subject: "", number: "1-23", approvalType: null, issuedOn: null, validUntil: null, proposalSentOn: null, portalJoinedOn: null, portalLeftOn: null, fileId: null, state: "HOLDS", endedReason: null, endedOn: null, replaced: false };
  const list = (canWrite: boolean, over: Record<string, unknown> = {}, leftOn: string | null = null) => drawn(el(TeacherCredentialList, { t, locale: "en", canWrite, university: null, p: { membershipId: "m", name: "ZZ", leftOn, approved: true, rows: [{ ...row, ...over }] } }));

  it("the office is told to enter the joining and the leaving; the teacher reads how it stands", () => {
    const own = list(false);
    expect(own).toContain('<p class="text-fg-muted">The office has not yet noted the joining as entered on AICTE\'s site.</p>');
    expect(own).not.toContain("Enter it there");
    expect(list(true)).toContain("Enter it there, then write the day here.");
    const gone = list(false, { portalJoinedOn: "2026-07-01" }, "2026-12-01");
    expect(gone).toContain("The office has not yet noted the leaving as entered on the council's site.");
    expect(gone).not.toContain("Enter it there");
    expect(list(true, { portalJoinedOn: "2026-07-01" }, "2026-12-01")).toContain("The leaving is not marked as entered");
  });

  it("on one's own page the sentence under the subjects speaks to the reader, on the office's of the teacher", () => {
    const panel = (mayWrite: boolean) => drawn(el(TeacherHistoryPanel, { t, locale: "en", h: { membershipId: "m", mayWrite, mayDecide: !mayWrite, mayWriteTeaches: true, hasRecord: true, waiting: 0, record: {}, degrees: [], posts: [], subjects: ["ZZ Algorithms"], eligibility: [], teachesVersion: "1" } }));
    expect(panel(true)).toContain("You and the office can both write these.");
    expect(panel(true)).not.toContain("The teacher and the office");
    expect(panel(false)).not.toContain("You and the office");
  });
});

describe("a class that was not held, and a batch's (vteacher3, vteacher8)", () => {
  const onDay = async (day: string) => {
    await as("teacher", "FACULTY");
    return page(OfferingPage({ params: Promise.resolve({ offeringId: id.A! }), searchParams: Promise.resolve({ tab: "attendance", day }) }));
  };
  const NONE = "This course has no class on that day.";

  it("the day of one class not held, of two and of none each say their own", async () => {
    const [one, two, none] = [await onDay("2026-12-21"), await onDay("2026-12-22"), await onDay("2026-12-20")];
    expect(one).toContain("The class of that day is already recorded as not held.");
    expect(two).toContain("The classes of that day are already recorded as not held.");
    expect(none).toContain(NONE);
    expect(one + two).not.toContain(NONE);
    expect(two).toMatch(/22\/12\/2026[^<]*Batch Q[^<]*ZZ Hall not free/);
  });

  it("the register of a lab names its batch, and of one student says so", async () => {
    await as("teacher", "FACULTY");
    const html = await page(LecturePage({ params: Promise.resolve({ lectureId: id.lab! }), searchParams: Promise.resolve({}) }));
    expect(html).toMatch(/ZZ SE A · Batch Q/);
    expect(html).toContain("Register: 1 student");
    expect(html).not.toContain("1 students");
  });
});

describe("the yearly appraisal (vteacher4, vteacher5)", () => {
  const v = { id: "x", version: "1", yearLabel: "2026-27", name: "ZZ Neha", form: "UGC_TEACHER", stage: "SELF", departmentName: "ZZ Computing", opensOn: "2026-06-01", closesOn: "2027-07-31", roundClosed: false, left: false, returned: false, returnedReason: null, partsHidden: false, can: [], live: false, sentAt: null, countedTo: null, teaching: [], leaveHalfDays: 0, papers: [], feedback: null, score: { parts: [], total: null, outOf: null, grade: null }, activities: [], figures: null, words: "", head: null, reviewer: null, marksFrom: {} };
  const badge = (stage: string, reader: "SELF" | "HEAD" | "REVIEWER", more: object = {}) => drawn(el(AppraisalSheet, { t, locale: "en", v: { ...v, stage, ...more }, ...(reader === "SELF" ? { own: true } : { own: false, desk: reader }) })).match(/>(Now with: [^<]*|Finished)</)?.[1];

  it("says whom it is now with, and \"you\" to that person alone", () => {
    expect(["SELF", "HEAD", "REVIEWER", "DONE"].map((s) => badge(s, "SELF"))).toEqual(["Now with: you", "Now with: the head of department", "Now with: the principal", "Finished"]);
    expect(["SELF", "HEAD", "REVIEWER"].map((s) => badge(s, "HEAD"))).toEqual(["Now with: ZZ Neha", "Now with: you", "Now with: the principal"]);
    expect(["HEAD", "REVIEWER", "DONE"].map((s) => badge(s, "REVIEWER"))).toEqual(["Now with: the head of department", "Now with: you", "Finished"]);
  });

  it("a round closed over an unfinished sheet: it is with nobody, and a finished one stays finished", () => {
    expect(["SELF", "HEAD", "REVIEWER", "DONE"].map((s) => badge(s, "SELF", { roundClosed: true }))).toEqual([undefined, undefined, undefined, "Finished"]);
    expect(["SELF", "HEAD"].map((s) => badge(s, "HEAD", { roundClosed: true }))).toEqual([undefined, undefined]);
  });

  it("one course taken in two divisions is two rows, each naming its own", async () => {
    const ctx = await as("teacher", "FACULTY");
    const got = await yearRecords(ctx, { schoolId: id.college!, ids: [m.teacher!], form: "UGC_TEACHER", year: 2026, zone: "Asia/Kolkata" });
    expect(got.teaching.map((x) => x.name)).toEqual(["ZZ302 ZZ Discrete Mathematics · ZZ SE A", "ZZ302 ZZ Discrete Mathematics · ZZ SE B"]);
  });

  it("a colleague's part to countersign names its division too", async () => {
    const ctx = await as("teacher", "FACULTY");
    await db.departmentFaculty.create({ data: { schoolId: id.college!, membershipId: m.teacher!, departmentId: (await db.department.findFirstOrThrow({ where: { schoolId: id.college! }, select: { id: true } })).id } });
    await person("colleague", "FACULTY");
    await db.courseOffering.update({ where: { id: id.B! }, data: { facultyMembershipId: m.colleague! } });
    const componentId = (await db.internalComponent.create({ data: { schoolId: id.college!, offeringId: id.B!, name: "ZZ Test", kind: "IA", maxMarks: 20, weight: 20 }, select: { id: true } })).id;
    await db.internalMark.create({ data: { schoolId: id.college!, componentId, studentMembershipId: m.asha!, marksTenths: 150, enteredByUserId: u.colleague! } });
    expect((await facultyHome(ctx)).toModerate.map((x) => x.divisionName)).toEqual(["ZZ SE B"]);
  });
});

describe("lists that stay in sight (vteacher10, vteacher12, vteacher13, vteacher14)", () => {
  const paging = { total: 60, page: 1, pageSize: 25, pages: 3, from: 1, to: 25 };

  it("the pager of the research list and of the activities opens the list and not the form above it", () => {
    const research = drawn(el(ResearchRegister, { t, back: "/hod/research", place: {}, me: "m", teachers: [], locale: "en", today: TODAY, register: { items: [{ id: "r", kind: "PUBLICATION", title: "ZZ Paper", year: 2026, facultyName: "ZZ", fileId: null, mine: false, authors: [], detail: null }], paging, perTeacher: { teachers: 1, publications: 1, books: 0, fromYear: null, toYear: null }, scope: "DEPARTMENT" } }));
    expect(research).toMatch(/<ul id="research-list"/);
    expect(research).toMatch(/href="\/hod\/research\?page=2#research-list"/);
    const activity = drawn(el(ActivityRegister, { t, back: "/hod/research", items: [{ id: "a", kind: "EXTENSION", title: "ZZ Camp", at: "2026-12-01", endsOn: null, beneficiaries: 1, notes: "" }], canEdit: false, staff: [], paging, locale: "en" }));
    expect(activity).toMatch(/<ul id="activity-list"/);
    expect(activity).toMatch(/href="\/hod\/research\?list=2#activity-list"/);
  });

  it("the average of a survey is on the card of a narrow screen, in the teacher's list and the head's", () => {
    const item = { id: "f", title: "ZZ", courseCode: "ZZ302", courseName: "ZZ Discrete Mathematics", term: "ZZ Term", division: "ZZ SE A", teacher: "ZZ Neha", opensOn: "2026-12-01", closesOn: "2026-12-10", status: "CLOSED", responses: 12, mean: 4.25 };
    for (const head of [false, true]) {
      const html = drawn(el(CourseFeedbackList, { t, locale: "en", list: { items: [item], notShown: 0 }, base: "/x", page: 1, head }));
      expect(html).toMatch(/<table class="block [^"]*sm:table"/);
      expect(html).toMatch(/<td class="block [^"]*sm:table-cell[^"]*"><span class="[^"]*sm:hidden">Overall: <\/span>4\.25/);
    }
  });

  it("a claim's facts keep their distance from the form, and its fields stand level", () => {
    const html = drawn(el(ClaimsToDecide, { t, locale: "en", action: async (s: unknown) => s, claims: [{ id: "c", version: "1", studentName: "ZZ Asha", studentCode: "ZZ1", programmeCode: "ZZBT", title: "ZZ Tree planting", status: "CLAIMED", kind: "WATER", onDay: "2026-12-20", hours: 8, asked: 10, given: null, teacherName: "ZZ", fileId: "f", decisionNote: null, mayDecide: true }] }));
    expect(html).toMatch(/<span class="block min-w-0 flex-1"/);
    expect(html).toContain("grid items-start gap-3 sm:grid-cols-[8rem_1fr_auto]");
  });

  it("an entry of one's own opens its form over the whole width, with Remove on the line of the link", () => {
    const row = { version: "1", state: "WAITING", confirmedByName: null, confirmedOn: null, returnedReason: null };
    const html = drawn(el(TeacherHistoryPanel, { t, locale: "en", h: { membershipId: "m", mayWrite: true, mayDecide: false, mayWriteTeaches: true, hasRecord: true, waiting: 1, record: {}, degrees: [{ ...row, id: "d", level: "PHD", title: "ZZ M.E.", subject: "ZZ", university: "ZZ", year: 2014, division: null }], posts: [], subjects: [], eligibility: [], teachesVersion: "1" } }));
    expect(html).toMatch(/<div class="flow-root"><form [^>]*class="float-right"/);
    expect(html).toMatch(/<details class="open:basis-full">/);
  });
});

describe("one answer is one answer (vteacher7)", () => {
  it("the counts of these screens have a form for one in each language", () => {
    for (const locale of ["en", "hi", "mr"] as const) {
      const say = translator(locale, "COLLEGE") as (key: string, vars: { n: number }) => string;
      for (const key of ["iqac.responsesLine", "academics.registerTitle"]) expect(say(`${key}One`, { n: 1 }), `${locale} ${key}`).not.toBe(`${key}One`);
    }
    expect(t("iqac.responsesLineOne", { n: 1 })).toBe("1 response");
  });
});
