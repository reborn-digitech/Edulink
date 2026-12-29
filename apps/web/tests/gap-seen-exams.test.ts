/**
 * WHAT WAS SEEN IN A BROWSER on the examination cell's pages (24 December 2026), drawn as the pages draw them:
 *
 *   the exam controller, whom a hall's page names as its reader, was turned away at the gate; an autonomous college was
 *   offered the university's result file, which is always refused there; whoever only reads the date sheet had no way to
 *   a paper's seating; a student without a seat asked for a hall although one had seats free; credits that could not go
 *   for want of an APAAR number stood as "Not sent" alone; and a guardian read an internship's days the machine's way.
 *   An import's lines that were not used were named in a message that is gone in seconds; a step without words was
 *   refused as "not valid"; a report without an offence said "Not chosen" of nothing; and the squad's page did not say
 *   who went.
 *
 * Nothing here opens a database.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { React?: typeof React }).React = React;
const seen = vi.hoisted(() => ({ session: {} as object, seating: {} as object, halls: {} as object, after: {} as object, family: {} as object, imported: {} as object, numbers: {} as object, squad: {} as object, unfair: {} as object }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireRole: async () => ({ schoolId: "s", role: "PRINCIPAL" }), requireApiUser: async () => ({ schoolId: "s", role: "EXAM_CONTROLLER" }), requireParent: async () => ({ user: { id: "u" } }) }));
vi.mock("@/lib/modules", async (original) => ({ ...(await original<object>()), isModuleOn: async () => true, institutionKindOf: async () => "COLLEGE" }));
vi.mock("@/lib/i18n/server", async (original) => {
  const { translator } = await import("@/lib/i18n/dictionary");
  return { ...(await original<object>()), getT: async () => translator("en"), getLocale: async () => "en" };
});
vi.mock("@/lib/exam-cell", async (original) => ({ ...(await original<object>()), sessionView: async () => seen.session, seatingView: async () => seen.seating }));
vi.mock("@/lib/exam-cell-marks", async (original) => ({ ...(await original<object>()), importMarks: async () => seen.imported }));
vi.mock("@/lib/exam-seat-numbers", async (original) => ({ ...(await original<object>()), saveSeatNumbers: async () => seen.numbers }));
vi.mock("@/lib/duty-desks", async (original) => ({ ...(await original<object>()), examSquadDesk: async () => seen.squad }));
vi.mock("@/lib/school-zone", async (original) => ({ ...(await original<object>()), momentFormatter: async () => () => "1 Dec, 10:30" }));
vi.mock("@/lib/exam-unfair", async (original) => ({ ...(await original<object>()), unfairCase: async () => seen.unfair }));
vi.mock("@/lib/exam-hall", async (original) => ({ ...(await original<object>()), paperHalls: async () => seen.halls }));
vi.mock("@/lib/exam-cell-after", async (original) => ({ ...(await original<object>()), afterView: async () => seen.after }));
vi.mock("@/lib/session", async (original) => ({ ...(await original<object>()), listContexts: async () => ({ children: [{ studentMembershipId: "c1", name: "ZZ Asha" }] }) }));
vi.mock("@/lib/placement-student", async (original) => ({ ...(await original<object>()), familyPlacement: async () => seen.family }));

import SquadPage from "@/app/(app)/duties/exam-squad/page";
import { importMarksAction, seatNumbersAction } from "@/app/(app)/exam-cell/actions";
import AfterPage from "@/app/(app)/exam-cell/after/page";
import LogisticsPage from "@/app/(app)/exam-cell/sessions/[sessionId]/logistics/page";
import MarksPage from "@/app/(app)/exam-cell/sessions/[sessionId]/marks/page";
import SeatingPage from "@/app/(app)/exam-cell/sessions/[sessionId]/seating/[scheduleId]/page";
import CasePage from "@/app/(app)/exam-cell/unfair-means/[malpracticeId]/page";
import PlacementPage from "@/app/(app)/parent/placement/page";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { DUTIES, unfairWriteSchema } from "@edulink/contracts";
import { isLimitedRole, type Role } from "@/lib/constants";
import { FORM_IDLE, refusalOf } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { SCHOOL_MODULES } from "@/lib/modules";
import { modulePagePermitted } from "@/lib/role-gate";
import { ToastProvider } from "@/components/ui/toast";

const draw = (node: React.ReactNode) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));
const at = <P extends object>(params: P) => ({ params: Promise.resolve(params), searchParams: Promise.resolve({}) }) as never;
const session = (over: object) => ({ id: "x", name: "ZZ Winter", status: "CONDUCT", termName: "ZZ Term", canWrite: true, autonomous: false, forms: [], staff: [], schedule: [], courses: [], marks: [], notes: [], graces: [], malpractice: [], remuneration: [], ...over });
beforeEach(() => void Object.assign(seen, { session: session({}), seating: {}, halls: {}, after: {}, family: {} }));

describe("the gate", () => {
  /** The pages, each with the roles its own check names. */
  const root = path.join(process.cwd(), "src/app/(app)");
  const pages: { route: string; roles: Role[] }[] = [];
  const walk = (dir: string): void =>
    readdirSync(dir).forEach((name) => {
      const file = path.join(dir, name);
      if (statSync(file).isDirectory()) return walk(file);
      if (name !== "page.tsx") return;
      const route = `/${path.relative(root, dir).split(path.sep).filter((s) => !/^\(.*\)$/.test(s)).map((s) => s.replace(/^\[.*\]$/, "x")).join("/")}`;
      const roles = [...readFileSync(file, "utf8").matchAll(/requireRole\(([^)]*)\)/g)].flatMap((m) => [...m[1]!.matchAll(/"([A-Z_]+)"/g)].map((r) => r[1] as Role));
      if (roles.length) pages.push({ route, roles: roles.filter((r) => isLimitedRole(r)) });
    });
  walk(root);

  it("lets in each role that a page names as its reader, with the module on and the duty held", () => {
    // Not yet: a teacher's and a head's own course feedback has a page of results and no way to it.
    const known = ["FACULTY /iqac/surveys/x", "HOD /iqac/surveys/x"];
    const shut = pages.flatMap((p) => p.roles.filter((r) => !modulePagePermitted(r, p.route, SCHOOL_MODULES, [...DUTIES])).map((r) => `${r} ${p.route}`));
    expect(shut).toEqual(known);
    // The rule reads the pages: a hall's own is among them, for each of its three limited roles.
    expect(pages.find((p) => p.route === "/faculty/exams/halls/x")!.roles).toEqual(["FACULTY", "HOD", "EXAM_CONTROLLER"]);
    expect(pages.flatMap((p) => p.roles).length).toBeGreaterThan(100);
    expect(modulePagePermitted("EXAM_CONTROLLER", "/faculty/exams", SCHOOL_MODULES)).toBe(false);
  });
});

describe("a file or a list pasted", () => {
  const press = async (action: typeof importMarksAction, field = "text") => {
    const form = new FormData();
    form.set(field, "ZZHT1,ZZ101,40");
    return action(FORM_IDLE, form);
  };
  const line = { line: 3, key: "ZZHT9", reason: "ZZ no such seat" };

  it("marks: what names a line stays on the page; where every line was taken the answer goes by itself", async () => {
    const done = { created: 2, updated: 0, unchanged: 0, unmatched: [] as object[] };
    seen.imported = done;
    expect(await press(importMarksAction)).toEqual({ ok: true, n: 1, message: "2 written, 0 rewritten, 0 unchanged, 0 not written." });
    for (const [over, said] of [[{ unmatched: [line] }, "Line 3 (ZZHT9): ZZ no such seat"], [{ totalsUnread: [4] }, "4"], [{ internalsKept: [5] }, "The internal mark of these lines was corrected here since"]] as const) {
      seen.imported = { ...done, ...over };
      const answer = await press(importMarksAction);
      expect(answer.message, JSON.stringify(over)).toBeUndefined();
      expect(answer.note).toContain(said);
    }
  });

  it("seat numbers: the same", async () => {
    seen.numbers = { saved: 2, cleared: 0, unchanged: 0, refused: [] };
    expect(await press(seatNumbersAction)).toMatchObject({ ok: true, message: "Seat numbers saved: 2. Taken off: 0. Unchanged: 0. Lines not used: 0." });
    seen.numbers = { saved: 1, cleared: 0, unchanged: 0, refused: [line] };
    const answer = await press(seatNumbersAction);
    expect(answer.message).toBeUndefined();
    expect(answer.note).toContain("Line 3 (ZZHT9): ZZ no such seat");
  });
});

describe("a case of unfair means", () => {
  it("a step with neither words nor a paper is refused in those words, at the box", () => {
    const step = (over: object) => unfairWriteSchema.safeParse({ act: "STEP", kind: "NOTICE", onDay: "2026-12-01", text: "", ...over });
    const said = { en: "Write what happened, or add a paper.", hi: "जो हुआ वह लिखें, या काग़ज़ जोड़ें।", mr: "काय झाले ते लिहा किंवा कागद जोडा." };
    for (const locale of ["en", "hi", "mr"] as const) expect(refusalOf(step({}).error, translator(locale))).toEqual({ message: said[locale], field: "text" });
    expect(step({ text: "ZZ told by hand" }).success).toBe(true);
    // A box that the reader cannot fill is still "not valid": the sentence is the words' alone.
    expect(refusalOf(unfairWriteSchema.safeParse({ act: "STRIKE", stepId: "", reason: "ZZ no" }).error, translator("en"))!.message).not.toBe(said.en);
  });

  it("a report without an offence names what was not chosen", async () => {
    const report = { id: "m1", number: "ZZ-1", offenceCode: null, sessionId: "x", sessionName: "ZZ Winter", courseCode: "ZZ101", courseName: "ZZ Paper", paperAt: "2026-12-01T05:00:00.000Z", timeZone: "Asia/Kolkata", studentName: "ZZ Asha", hallTicket: null, hall: null, note: "ZZ a chit", emptied: false, reportedOn: "2026-12-01", reportedBy: "ZZ Rao", bySquad: false, days: 1, decision: null, decidedOn: null, appealOpen: false, missing: [], resultsBefore: false, hold: null, keptUntil: null, mayDecide: false, mayWrite: false, mayFixReport: false, mayFixNote: false, steps: [] };
    const page = async (over: object) => {
      seen.unfair = { ...report, ...over };
      return draw(await CasePage(at({ malpracticeId: "m1" })));
    };
    expect(await page({})).toContain("What was found: Not chosen");
    expect(await page({ offenceCode: "COPYING" })).not.toContain("Not chosen");
  });
});

it("the squad's visits say who went", async () => {
  const visit = { id: "v1", scheduleId: "p1", sessionId: "x", courseCode: "ZZ101", hallName: "ZZ Hall", at: "2026-12-01T05:00:00.000Z", byName: "ZZ Neha", members: "ZZ Neha, ZZ Ravi", flagged: false, note: "", cases: 0 };
  seen.squad = { papers: [], cases: [], visits: [visit, { ...visit, id: "v2", members: "" }] };
  const html = draw(await SquadPage(at({})));
  expect(html.match(/Who went: ZZ Neha, ZZ Ravi/g)).toHaveLength(1);
  expect(html.match(/Who went/g)).toHaveLength(1);
});

describe("a session's pages", () => {
  it("offers the university's result file where a university examines, and not at an autonomous college", async () => {
    const page = async () => draw(await MarksPage(at({ sessionId: "x" })));
    expect(await page()).toContain("The university&#x27;s result file");
    seen.session = session({ autonomous: true });
    expect(await page()).not.toContain("result file");
    seen.session = session({ canWrite: false });
    expect(await page()).not.toContain("result file");
  });

  it("leads each reader of the date sheet to a paper's seating; the forms stay the controller's", async () => {
    const schedule = [{ id: "p1", courseId: "c1", code: "ZZ101", name: "ZZ Paper", at: "2026-12-01T05:00:00.000Z", durationMin: 180, expected: 2, rooms: [] }];
    const page = async () => draw(await LogisticsPage(at({ sessionId: "x" })));
    const link = /<a[^>]*href="\/exam-cell\/sessions\/x\/seating\/p1"[^>]*>Seating<\/a>/;
    seen.session = session({ schedule, canWrite: false });
    const reader = await page();
    expect(reader).toMatch(link);
    expect(reader).not.toContain("<form");
    seen.session = session({ schedule });
    const writer = await page();
    expect(writer).toMatch(link);
    expect(writer).toContain("Add hall");
  });

  it("asks for another hall only where none has a seat free", async () => {
    const seats = [{ seatNo: 1, name: "ZZ One", ticket: null }];
    const page = async (capacity: number, canWrite = true) => {
      seen.seating = { code: "ZZ101", name: "ZZ Paper", at: "2026-12-01T05:00:00.000Z", rooms: [{ id: "r1", name: "ZZ Hall", capacity, seats }], unseated: [{ studentMembershipId: "m2", name: "ZZ Two" }] };
      seen.halls = { canWrite, timeZone: "Asia/Kolkata", halls: new Map(), books: null, received: null, used: 0 };
      return draw(await SeatingPage(at({ sessionId: "x", scheduleId: "p1" })));
    };
    expect(await page(1)).toContain("1 without a seat: add a hall");
    const free = await page(10);
    expect(free).toContain("1 without a seat");
    expect(free).not.toContain("add a hall");
    expect(await page(1, false)).not.toContain("add a hall");
  });
});

it("a guardian reads an internship's days as everybody else does", async () => {
  seen.family = { name: "ZZ Asha", awaitingConsent: [], offers: [], internships: [{ id: "i1", companyName: "ZZ Works", from: "2026-12-07", to: "2027-01-22", status: "PROPOSED" }] };
  const html = draw(await PlacementPage(at({})));
  expect(html).toContain("ZZ Works · 07/12/2026 – 22/01/2027");
});

describe("credits for the credit bank", () => {
  const credit = (over: object) => ({ id: "k1", studentMembershipId: "m1", studentName: "ZZ Asha", termId: "t1", termName: "ZZ Term", credits: 8, apaarId: null, abcRef: null, status: "FAILED", pushedAt: null, ...over });
  const page = async (credits: object[]) => {
    seen.after = { autonomous: false, abcConnected: false, canWrite: true, revaluations: [], backlogs: [], documents: [], convocations: [], students: [], resultSessions: [], credits };
    return draw(await AfterPage(at({})));
  };
  it("says that a student has no APAAR number, and who adds it, and says neither of any other", async () => {
    const without = await page([credit({})]);
    expect(without).toContain("Not sent: No APAAR number");
    expect(without).toContain("Student records, National numbers");
    const others = await page([credit({ apaarId: "123412341234" }), credit({ id: "k2", status: "PENDING" })]);
    expect(others).toContain("Not sent<");
    expect(others).toContain("Waiting to be sent");
    expect(others).not.toContain("APAAR");
  });
});
