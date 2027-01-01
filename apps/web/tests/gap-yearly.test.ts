/**
 * The yearly report to NAAC in NAAC's own order (NAAC-01, NAAC-33; 24 December 2026): part A, the statement on the education
 * policy, the extended profile and the criteria with the year's numbers. ZZ colleges of this suite's own, removed by the
 * ids collected here. The clock stands at 24 December 2026, so the year reported on is 2025-26.
 */
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToPipeableStream } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { AQAR_PART_A_KIND, aqarSaveSchema, aqarViewSchema, FILING_TEXT, NAAC_CRITERIA, type AqarPartA } from "@edulink/contracts";
import { answerKey, AQAR_FORMS, isShare } from "@/lib/aqar-form";
import { saveYearlyReport, yearlyReport } from "@/lib/aqar-part-a";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import type { FilingDocument, FilingSection } from "@/lib/iqac-filings";
import { buildFiling, generateFiling, listFilings, signOffFiling, submitFiling } from "@/lib/iqac-filings";
import { FORMULAS } from "@/lib/iqac-rules";
import type { ActiveContext } from "@/lib/session";
import { ToastProvider } from "@/components/ui/toast";

const who = vi.hoisted(() => ({ ctx: null as unknown, locale: "en" as "en" | "hi" | "mr" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }) }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<typeof import("@/lib/i18n")>()), useT: () => translator(who.locale), useLocale: () => who.locale }));
vi.mock("@/lib/i18n/server", async (original) => ({ ...(await original<typeof import("@/lib/i18n/server")>()), getT: async () => translator(who.locale), getLocale: async () => who.locale }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.stubGlobal("React", React);

const L = FILING_TEXT.yearly;
const db = new PrismaClient();
const STAMP = Date.now();
const YEAR = 2025;
const users: string[] = [];
const schools: Record<string, string> = {};
const people: Record<string, ActiveContext> = {};
const id = () => `c${randomUUID().replaceAll("-", "").slice(0, 24)}`;

async function college(key: string, over: Record<string, unknown> = {}, modules = ["ACADEMICS", "IQAC", "EXAMS"]) {
  const school = await db.school.create({ data: { name: `ZZ Gap yearly ${key} ${STAMP}`, slug: `zz-gap-yearly-${key}-${STAMP}`, code: `ZGY${key.slice(0, 3).toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-${key}-${STAMP}@test.invalid`, city: "Pune", timezone: "Asia/Kolkata", kind: "COLLEGE", streamsJson: JSON.stringify(["ARTS"]), isTestFixture: true, ...over } as never });
  schools[key] = school.id;
  await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: school.id, module })) });
  for (const role of ["IQAC", "ADMIN", "PRINCIPAL", "FACULTY"]) await person(key, `${key}.${role}`, role);
}
async function person(school: string, key: string, role: string): Promise<string> {
  const user = id();
  users.push(user);
  await db.user.create({ data: { id: user, name: `ZZ Yearly ${key}`, email: `${user}@test.invalid`, prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") } });
  const m = await db.membership.create({ data: { userId: user, schoolId: schools[school]!, role, status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z") }, select: { id: true } });
  people[key] = { sessionId: "zz", membershipId: m.id, schoolId: schools[school]!, role, user: { id: user, name: `ZZ Yearly ${key}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperAdmin: false } } as unknown as ActiveContext;
  return m.id;
}
async function programme(school: string, code: string, o: { level?: string; years?: number; exits?: { afterYear: number; award: string; credits: number }[]; courses?: string[] } = {}) {
  const schoolId = schools[school]!;
  const department = await db.department.create({ data: { schoolId, code: `D${code}`, name: `ZZ dept ${code}` }, select: { id: true } });
  const p = await db.programme.create({ data: { schoolId, departmentId: department.id, code, name: `ZZ course ${code}`, level: o.level ?? "UG", durationYears: o.years ?? 3, intake: 60, regulator: "UGC", exitPoints: JSON.stringify(o.exits ?? []) }, select: { id: true } });
  const scheme = await db.scheme.create({ data: { schoolId, programmeId: p.id, name: `ZZ scheme ${code}`, effectiveYear: 2020 }, select: { id: true } });
  for (const [i, kind] of (o.courses ?? []).entries()) await db.course.create({ data: { schoolId, schemeId: scheme.id, code: `${code}${i}`, name: `ZZ ${code} ${i}`, semester: 1, kind } as never });
  return { id: p.id, scheme: scheme.id, department: department.id };
}
async function student(school: string, p: { id: string; scheme: string }, abc: string | null) {
  const schoolId = schools[school]!;
  const m = await person(school, id(), "STUDENT");
  await db.studentProgramme.create({ data: { schoolId, studentMembershipId: m, programmeId: p.id, schemeId: p.scheme, entryYear: YEAR, yearOfStudy: 2 } as never });
  await db.pupilRecord.create({ data: { schoolId, studentMembershipId: m, abcId: abc } as never });
  return m;
}
const paper = async (school: string, year = YEAR) => JSON.parse((await buildFiling(schools[school]!, "AQAR", year, null)).body) as FilingDocument;
const heading = (doc: FilingDocument, start: string): FilingSection => {
  const found = doc.sections.find((s) => s.heading.startsWith(start));
  expect(found, `no section "${start}" in: ${doc.sections.map((s) => s.heading).join(" | ")}`).toBeDefined();
  return found!;
};
const cell = (s: FilingSection, label: string) => s.rows?.find(([l]) => l.startsWith(label))?.[1];
const question = (doc: FilingDocument, code: string) => doc.sections.flatMap((s) => (s.heading.endsWith(`(${L.partB})`) ? (s.table?.rows ?? []) : [])).find((r) => r[0] === code);
const save = (key: string, input: Partial<Parameters<typeof saveYearlyReport>[1]>) => saveYearlyReport(people[key]!, aqarSaveSchema.parse({ year: YEAR, ...input }));
const refusal = async (work: Promise<unknown>) => work.then(() => "saved", (e: { key?: string }) => e.key ?? String(e));
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
async function draw(node: React.ReactNode): Promise<string> {
  let out = "";
  await new Promise<void>((resolve, reject) => {
    const sink = new Writable({ write(chunk, _, done) { out += String(chunk); done(); } });
    sink.on("finish", resolve);
    const stream = renderToPipeableStream(React.createElement(ToastProvider, null, node), { onAllReady: () => stream.pipe(sink), onError: reject });
  });
  return out.replaceAll("&#x27;", "'").replaceAll("<!-- -->", "");
}
async function page(key: string, year?: string): Promise<string> {
  who.ctx = people[key];
  const { default: Page } = await import("@/app/(app)/iqac/documents/yearly/page");
  return draw(await Page({ searchParams: Promise.resolve({ year }) }));
}
const PART: AqarPartA = {
  plan: [{ action: "ZZ start a bridge course", outcome: "ZZ held for 40 students" }, { action: "ZZ audit the energy bill", outcome: "" }],
  contributions: ["ZZ one", "ZZ two"],
  funds: [{ scheme: "FIST", agency: "DST", year: 2024, amountPaise: 1_250_000_00 }],
  links: { "3": "https://college.example.in", "9": "https://college.example.in/minutes" },
  approvedBy: { body: "Governing Body", on: "2026-11-20" },
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T06:00:00.000Z") });
  await college("ug");
  await college("pg");
  await college("auto", { kind: "AUTONOMOUS_COLLEGE" });
  await college("off", {}, ["ACADEMICS"]);
  const bsc = await programme("ug", "BSC", { years: 4, exits: [{ afterYear: 1, award: "CERTIFICATE", credits: 44 }, { afterYear: 2, award: "DIPLOMA", credits: 88 }], courses: ["CORE", "ELECTIVE", "MINOR"] });
  await programme("ug", "BA", { courses: ["CORE"] });
  await student("ug", bsc, "123456789012");
  await student("ug", bsc, null);
  await student("ug", bsc, null);
  await programme("pg", "MSC", { level: "PG", years: 2 });
  await programme("auto", "BVOC");
  const schoolId = schools.ug!;
  const committee = await db.committee.create({ data: { schoolId, kind: "IQAC", name: "ZZ cell" } as never, select: { id: true } });
  await db.committeeMember.createMany({ data: [
    { schoolId, committeeId: committee.id, name: "ZZ Dr Kale", seat: "CHAIR", joinedOn: "2020-01-01" },
    { schoolId, committeeId: committee.id, name: "ZZ Left Before", seat: "MEMBER", joinedOn: "2020-01-01", termEndsOn: "2024-12-31" },
    { schoolId, committeeId: committee.id, name: "ZZ Came After", seat: "MEMBER", joinedOn: "2026-10-01" },
  ] as never });
  for (const at of ["2025-08-10", "2026-01-15", "2026-09-01"]) await db.committeeMeeting.create({ data: { schoolId, committeeId: committee.id, at } as never });
  for (const [kind, count] of [["CLASSROOM", 4], ["SEMINAR", 1], ["LAB", 3]] as const) for (let i = 0; i < count; i++) await db.room.create({ data: { schoolId, name: `ZZ ${kind} ${i}`, capacity: 60, kind } as never });
}, 600_000);

afterAll(async () => {
  vi.useRealTimers();
  const mine = Object.values(schools);
  if (mine.length) await db.school.deleteMany({ where: { id: { in: mine } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 600_000);

describe("NAAC-01: the paper goes in NAAC's order", () => {
  it("has part A, the policy, the extended profile and the seven criteria before anything else, and says what nobody has typed", async () => {
    const doc = await paper("ug");
    const heads = doc.sections.map((s) => s.heading);
    const at = (start: string) => heads.findIndex((h) => h.startsWith(start));
    expect([at(L.partA), at("7. "), at(L.composition), at(L.contributions), at(L.plan), at(L.policy), at(L.extended), ...[1, 2, 3, 4, 5, 6, 7].map((c) => at(`${FILING_TEXT.criterion} ${c}: `))]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(heading(doc, L.plan).paragraphs).toEqual([FILING_TEXT.notRecorded]);
    expect(cell(heading(doc, L.partA), L.approved)).toBe(FILING_TEXT.notRecorded);
  });

  it("counts the members and the meetings of the year alone, and the rooms", async () => {
    const doc = await paper("ug");
    expect(heading(doc, L.composition).table!.rows.map((r) => r[0])).toEqual(["ZZ Dr Kale"]);
    expect(cell(heading(doc, L.partA), L.meetings)).toBe("2");
    expect(cell(heading(doc, L.partA), L.meetingDays)).toMatch(/2025; .*2026$/);
    expect(cell(heading(doc, L.extended), `4.1 ${L.rooms}`)).toBe("5");
    expect(cell(heading(doc, L.extended), `2.1 ${L.students}`)).toBe("3");
  });

  it("prints what the college typed, and keeps the parts apart", async () => {
    await save("ug.IQAC", { partA: { plan: PART.plan, contributions: PART.contributions } });
    await save("ug.ADMIN", { partA: { funds: PART.funds, links: PART.links, approvedBy: PART.approvedBy, establishedOn: "2012-07-01", cellFunds: { received: true, amountPaise: 50_000_00 } } });
    const doc = await paper("ug");
    expect(heading(doc, L.plan).table!.rows).toEqual([["ZZ start a bridge course", "ZZ held for 40 students"], ["ZZ audit the energy bill", FILING_TEXT.notRecorded]]);
    expect(heading(doc, L.contributions).paragraphs).toEqual(["1. ZZ one", "2. ZZ two"]);
    expect(heading(doc, "7. ").table!.rows).toEqual([["FIST", "DST", 2024, "12,50,000"]]);
    const a = heading(doc, L.partA);
    expect(cell(a, L.approved)).toMatch(/^Governing Body, on 20 Nov(ember)? 2026$/);
    expect(cell(a, L.minutes)).toBe("https://college.example.in/minutes");
    expect(cell(a, L.calendar)).toBe(FILING_TEXT.notRecorded);
    expect(cell(a, L.cellFunds)).toBe("Yes, INR 50,000");
    // Another year's report has none of it.
    expect(heading(await paper("ug", 2024), L.plan).paragraphs).toEqual([FILING_TEXT.notRecorded]);
  });

  it("keeps an answer for its year, before what was written for the cycle", async () => {
    const cycle = await db.accreditationCycle.create({ data: { schoolId: schools.ug!, framework: "AFFILIATED_UG", institutionType: "COLLEGE", windowFrom: "2021-06-01", windowTo: "2026-05-31" } as never, select: { id: true } });
    await db.metricScore.create({ data: { schoolId: schools.ug!, cycleId: cycle.id, metricCode: "2.2.1", kind: "QL", runId: "ug:ql_zz", evidenceJson: "{}", note: "ZZ the cycle's words" } as never });
    expect(question(await paper("ug"), "2.2.1")![4]).toBe(`ZZ the cycle's words (${L.ofCycle})`);
    expect((await yearlyReport(people["ug.IQAC"]!, YEAR)).questions.find((q) => q.code === "2.2.1")).toMatchObject({ value: "ZZ the cycle's words", answer: "", fromCycle: true });
    await save("ug.IQAC", { answers: [{ code: "2.2.1", text: "ZZ this year's words" }, { code: "4.2.2", text: "ZZ N-LIST" }] });
    const doc = await paper("ug");
    expect(question(doc, "2.2.1")![4]).toBe("ZZ this year's words");
    expect(question(doc, "4.2.2")!.slice(2)).toEqual(["QnM", "", "ZZ N-LIST"]);
    expect(question(await paper("ug", 2024), "2.2.1")![4]).toBe(`ZZ the cycle's words (${L.ofCycle})`);
    // An empty answer takes it back.
    await save("ug.IQAC", { answers: [{ code: "2.2.1", text: "" }] });
    expect(question(await paper("ug"), "2.2.1")![4]).toBe(`ZZ the cycle's words (${L.ofCycle})`);
  });

  it("prints the year's own numbers beside a share, and what the college adds to a counted figure", async () => {
    const dept = await db.department.findFirstOrThrow({ where: { schoolId: schools.ug! }, select: { id: true } });
    const teacher = await person("ug", "ug.teacher", "FACULTY");
    await db.facultyRecord.create({ data: { schoolId: schools.ug!, membershipId: teacher, departmentId: dept.id, designation: "PROFESSOR", appointment: "REGULAR", highestQualification: "PHD", joinedOn: "2020-06-15" } as never });
    await db.researchItem.createMany({ data: [
      { schoolId: schools.ug!, facultyMembershipId: teacher, kind: "PROJECT", title: "ZZ funded", year: 2024, endsOn: "2026-03-31", amountLakhs: 5 },
      { schoolId: schools.ug!, facultyMembershipId: teacher, kind: "PROJECT", title: "ZZ over", year: 2022, endsOn: "2024-03-31", amountLakhs: 5 },
    ] as never });
    await save("ug.IQAC", { answers: [{ code: "2.2.2", text: "ZZ the ratio in the science wing is lower" }] });
    const doc = await paper("ug");
    const ratio = question(doc, "2.2.2")!;
    expect(ratio.slice(3)).toEqual([`${L.of.studentsLatest}: 3; ${L.of.teachersLatest}: 2`, `1.5. ${L.added}: ZZ the ratio in the science wing is lower`]);
    expect((await buildFiling(schools.ug!, "AQAR", YEAR, null)).figures["2.2.2"]).toBe(1.5);
    expect(question(doc, "3.1.2")![4]).toBe(1);
  });

  it("prints the longest answer whole, over a page's end", async () => {
    const long = Array.from({ length: 200 }, (_, i) => `zz${String(i).padStart(3, "0")}abcdefghijklm`).join(" ");
    await save("auto.IQAC", { answers: [{ code: "1.1.1", text: long }] });
    const pdf = await (await import("@/lib/iqac-pdf")).renderFilingPdf(await paper("auto"));
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = await getDocument({ data: new Uint8Array(pdf) }).promise;
    let text = "";
    for (let n = 1; n <= doc.numPages; n++) text += (await (await doc.getPage(n)).getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ");
    expect(Array.from({ length: 200 }, (_, i) => `zz${String(i).padStart(3, "0")}`).filter((w) => !text.includes(w))).toEqual([]);
    await save("auto.IQAC", { answers: [{ code: "1.1.1", text: "" }] });
  }, 60_000);

  it("asks each college the questions of its own form, and never prints an answer under another form's question", async () => {
    const codes = async (school: string) => (await yearlyReport(people[`${school}.IQAC`]!)).questions.map((q) => q.code);
    const [ug, pg, auto] = [await codes("ug"), await codes("pg"), await codes("auto")];
    expect(ug.filter((c) => c.startsWith("3."))).toEqual(["3.1.1", "3.1.2", "3.1.3", "3.2.1", "3.2.2", "3.3.1", "3.3.2", "3.3.3", "3.3.4", "3.4.1", "3.4.2"]);
    expect(pg).toContain("3.5.2");
    expect(auto).toContain("3.7.2");
    expect(ug.filter((c) => c.startsWith("7.1"))).toEqual(["7.1.1", "7.1.2", "7.1.3", "7.1.4", "7.1.5", "7.1.6", "7.1.7", "7.1.8", "7.1.9"]);
    for (const form of Object.values(AQAR_FORMS)) expect(new Set(form.map((r) => r.code)).size).toBe(form.length);
    expect(auto).toEqual([...auto].sort((a, b) => a.localeCompare(b, "en", { numeric: true })));
    await save("ug.IQAC", { answers: [{ code: "3.2.1", text: "ZZ our papers" }] });
    const master = await programme("ug", "MA", { level: "PG", years: 2 });
    const innovation = (await yearlyReport(people["ug.IQAC"]!)).questions.find((q) => q.code === "3.2.1")!;
    expect([innovation.kind, innovation.answer]).toEqual(["QlM", ""]);
    await db.programme.delete({ where: { id: master.id } });
    expect(answerKey("AUTONOMOUS", "1.1.2")).not.toBe(answerKey("AFFILIATED_UG", "1.1.2"));
  });
});

describe("what the second reading found", () => {
  it("prints the web pages typed for 1.4.2 and 2.7.1 in their own rows, and says whose names the composition holds", async () => {
    await save("auto.IQAC", { partA: { links: { "1.4.2": "https://college.example.in/feedback", "2.7.1": "https://college.example.in/survey" } } });
    const doc = await paper("auto");
    expect(question(doc, "1.4.2")![4]).toBe(`0. ${L.webPage}: https://college.example.in/feedback`);
    expect(question(doc, "2.7.1")![4]).toBe(`${L.webPage}: https://college.example.in/survey`);
    expect(question(doc, "1.4.1")![4]).toBe(0);
    expect(heading(await paper("ug"), L.composition).paragraphs).toEqual([L.compositionNote]);
  });

  it("breaks a long web address inside the paper's edge, with no letter lost or added", async () => {
    const url = "https://www.zz-college-of-arts-and-science.example.in/iqac/2025-26/documents/student-satisfaction-survey-report-and-action-taken-2025-2026-final-version.pdf?download=1";
    const pdf = await (await import("@/lib/iqac-pdf")).renderFilingPdf({ title: "ZZ", subtitle: "ZZ", school: "ZZ", footer: "ZZ", sections: [{ heading: "ZZ", rows: [["ZZ page", url]], table: { head: ["a", "b", "c", "d", "e"], rows: [["1", "2", "3", "4", url]], wide: [1, 4] }, paragraphs: [url] }] });
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const sheet = await (await getDocument({ data: new Uint8Array(pdf) }).promise).getPage(1);
    const items = (await sheet.getTextContent()).items.flatMap((i) => ("str" in i ? [i] : []));
    expect(items.filter((i) => i.transform[4] + i.width > sheet.getViewport({ scale: 1 }).width - 40).map((i) => i.str)).toEqual([]);
    expect(items.map((i) => i.str).join("").replace(/\s/g, "").split(url)).toHaveLength(4);
  });

  it("takes the postgraduate form for the years a postgraduate programme ran in, also the one it was closed in", async () => {
    const master = await programme("ug", "MCOM", { level: "PG", years: 2 });
    const third = async (year: number) => (await yearlyReport(people["ug.IQAC"]!, year)).questions.some((q) => q.code === "3.5.2");
    const last = await student("ug", master, null);
    await db.membership.update({ where: { id: last }, data: { leftAt: new Date("2026-01-20T00:00:00Z") } });
    await db.programme.update({ where: { id: master.id }, data: { archivedAt: new Date("2026-02-01T00:00:00Z") } });
    expect([await third(2025), await third(2026)]).toEqual([true, false]);
    await db.membership.delete({ where: { id: last } });
    await db.programme.update({ where: { id: master.id }, data: { archivedAt: null, startYear: 2026 } });
    expect([await third(2025), await third(2026)]).toEqual([false, true]);
    await db.programme.delete({ where: { id: master.id } });
  });

  it("counts the same students, programmes and courses for the policy as in the extended profile", async () => {
    const degree = await db.programme.findFirstOrThrow({ where: { schoolId: schools.auto!, code: "BVOC" }, select: { id: true, schemes: { select: { id: true } } } });
    const diploma = await programme("auto", "DIP", { level: "DIPLOMA", courses: ["ELECTIVE"] });
    await student("auto", { id: degree.id, scheme: degree.schemes[0]!.id }, "123456789013");
    await student("auto", diploma, "123456789014");
    const certificate = await programme("auto", "CERT", { level: "CERTIFICATE", courses: ["CORE"] });
    await student("auto", certificate, "123456789015");
    const closed = await programme("auto", "OLD", { courses: ["CORE"] });
    const both = async () => {
      const doc = await paper("auto");
      const [profile, policy] = [heading(doc, L.extended), heading(doc, L.policy)];
      return { students: [cell(profile, `2.1 ${L.students}`), cell(policy, L.creditNumbers)], programmes: [cell(profile, `1.1 ${L.programmes}`), cell(policy, L.electives)], courses: [cell(profile, `3.1 ${L.courses}`), cell(policy, L.electiveCourses)] };
    };
    // Closed before the year, or first taught after it: in neither. Closed after the year: in both.
    await db.programme.update({ where: { id: closed.id }, data: { archivedAt: new Date("2025-04-01T00:00:00Z") } });
    expect(await both()).toEqual({ students: ["1", "1 of 1"], programmes: ["3", "1 of 3"], courses: ["2", "1 of 2"] });
    await db.programme.update({ where: { id: closed.id }, data: { archivedAt: null, startYear: 2026 } });
    expect(await both()).toEqual({ students: ["1", "1 of 1"], programmes: ["3", "1 of 3"], courses: ["2", "1 of 2"] });
    await db.programme.update({ where: { id: closed.id }, data: { archivedAt: new Date("2026-08-01T00:00:00Z"), startYear: null } });
    expect(await both()).toEqual({ students: ["1", "1 of 1"], programmes: ["4", "1 of 4"], courses: ["3", "1 of 3"] });
  });
});

describe("NAAC-33: the statement on the education policy", () => {
  it("counts exits, electives and credit bank numbers from the records", async () => {
    const s = heading(await paper("ug"), L.policy);
    expect(s.rows).toEqual([[L.exits, "1 of 2"], [L.exitsAt.replace("{n}", "1"), "1"], [L.exitsAt.replace("{n}", "2"), "1"], [L.electives, "1 of 2"], [L.electiveCourses, "2 of 4"], [L.creditNumbers, "1 of 3"]]);
  });

  it("takes 500 words under six heads and refuses the next one, naming the count", async () => {
    const policy = { disciplines: words(200), creditBank: words(100), skills: words(100), indianKnowledge: words(50), outcomes: words(49), distance: "one" };
    const view = await save("ug.IQAC", { partA: { policy } });
    expect(view.policyWords).toBe(500);
    const s = heading(await paper("ug"), L.policy);
    expect(s.paragraphs!.filter((p) => Object.values(L.policyHeads).includes(p as never))).toHaveLength(6);
    // How many words are left is the form's to say (tests/gap-mend4-quality.test.ts).
    expect(s.paragraphs!.some((p) => p.startsWith("Words: "))).toBe(false);
    expect(await refusal(save("ug.IQAC", { partA: { policy: { ...policy, distance: "one two" } } }))).toBe("iqac.aqarRefusePolicyWords");
    expect((await yearlyReport(people["ug.IQAC"]!)).policyWords).toBe(500);
  });
});

describe("who may write, and when", () => {
  it("lets the quality cell and the office write, the principal read, and nobody else in", async () => {
    expect((await yearlyReport(people["ug.PRINCIPAL"]!)).canEdit).toBe(false);
    expect(await refusal(save("ug.PRINCIPAL", { partA: { contributions: ["x"] } }))).not.toBe("saved");
    expect(await refusal(yearlyReport(people["ug.FACULTY"]!))).not.toBe("saved");
    expect(await refusal(yearlyReport(people["off.IQAC"]!))).not.toBe("saved");
    expect((await yearlyReport(people["pg.IQAC"]!)).partA).toEqual({});
  });

  it("refuses a year not begun, a day to come, 201 words, a question the form has not, a sixth contribution and a link that is none", async () => {
    expect(await refusal(yearlyReport(people["ug.IQAC"]!, 2027))).toBe("iqac.countedRefuseYear");
    expect(await refusal(save("ug.IQAC", { partA: { approvedBy: { body: "Governing Body", on: "2027-01-01" } } }))).toBe("iqac.aqarRefuseFutureDay");
    expect(await refusal(save("ug.IQAC", { answers: [{ code: "2.3.1", text: words(201) }] }))).toBe("iqac.aqarRefuseWords");
    expect(await refusal(save("ug.IQAC", { answers: [{ code: "3.7.2", text: "x" }] }))).not.toBe("saved");
    expect(aqarSaveSchema.safeParse({ year: YEAR, partA: { contributions: ["1", "2", "3", "4", "5", "6"] } }).success).toBe(false);
    expect(aqarSaveSchema.safeParse({ year: YEAR, partA: { links: { "9": "javascript:alert(1)" } } }).success).toBe(false);
    expect(aqarSaveSchema.safeParse({ year: YEAR }).success).toBe(false);
  });

  it("keeps both of two people's parts saved at once, and refuses the words of a page left open", async () => {
    await Promise.all([save("pg.IQAC", { partA: { contributions: ["ZZ from the cell"] } }), save("pg.ADMIN", { partA: { plan: [{ action: "ZZ from the office", outcome: "" }] } }), save("pg.IQAC", { answers: [{ code: "2.2.1", text: "ZZ answer" }] })]);
    const view = await yearlyReport(people["pg.IQAC"]!);
    expect([view.partA.contributions, view.partA.plan, view.questions.find((q) => q.code === "2.2.1")!.answer]).toEqual([["ZZ from the cell"], [{ action: "ZZ from the office", outcome: "" }], "ZZ answer"]);
    expect(await refusal(save("pg.ADMIN", { partA: { contributions: ["ZZ mine"] }, was: {} }))).toBe("iqac.aqarRefuseChanged");
    expect(await refusal(save("pg.ADMIN", { answers: [{ code: "2.2.1", text: "ZZ mine", was: "" }] }))).toBe("iqac.aqarRefuseChanged");
    expect((await save("pg.ADMIN", { partA: { contributions: ["ZZ mine"] }, was: { contributions: ["ZZ from the cell"] } })).partA.contributions).toEqual(["ZZ mine"]);
    // The same save pressed twice changes nothing and says nothing more in the log.
    const row = () => db.filingWorksheet.findFirstOrThrow({ where: { schoolId: schools.pg!, kind: AQAR_PART_A_KIND }, select: { updatedAt: true } });
    const logged = () => db.auditLog.count({ where: { schoolId: schools.pg!, action: "iqac.aqar.save" } });
    const before = [(await row()).updatedAt, await logged()];
    vi.setSystemTime(new Date("2026-12-24T06:05:00.000Z"));
    await save("pg.ADMIN", { partA: { contributions: ["ZZ mine"] } });
    expect([(await row()).updatedAt, await logged()]).toEqual(before);
  });

  it("names the parts and the questions in the log, never the words", async () => {
    const line = await db.auditLog.findFirstOrThrow({ where: { schoolId: schools.ug!, action: "iqac.aqar.save" }, orderBy: { createdAt: "asc" } });
    expect(JSON.stringify(line)).toContain("contributions");
    expect(JSON.stringify(line)).not.toContain("bridge course");
  });

  it("does not send a report made before the last change, and closes the answers once it is with the principal", async () => {
    await generateFiling(people["pg.IQAC"]!, { kind: "AQAR", year: YEAR } as never);
    const filing = async () => (await listFilings(people["pg.IQAC"]!)).items.find((f) => f.kind === "AQAR")!;
    // The mark of the form is no figure of the list, and 3.3.3 is named by the form it was made on: 3.2.2 of the metric lists.
    await db.collegeFiling.updateMany({ where: { schoolId: schools.pg!, kind: "AQAR" }, data: { figuresJson: JSON.stringify({ "3.3.3": 1, iqacMeetings: 2, yearlyForm: 2 }) } });
    expect((await filing()).figures).toEqual({ "3.3.3": 1, iqacMeetings: 2 });
    expect((await filing()).figureNames!["3.3.3"]).toBe(`3.3.3 ${AQAR_FORMS.AFFILIATED_PG.find((r) => r.code === "3.3.3")!.text}`);
    vi.setSystemTime(new Date("2026-12-24T06:10:00.000Z"));
    await save("pg.IQAC", { partA: { contributions: ["ZZ later"] } });
    expect(await refusal(submitFiling(people["pg.IQAC"]!, (await filing()).id))).toBe("councilFilings.refuseOlderThanAnswers");
    vi.setSystemTime(new Date("2026-12-24T06:15:00.000Z"));
    await generateFiling(people["pg.IQAC"]!, { kind: "AQAR", year: YEAR } as never);
    await submitFiling(people["pg.IQAC"]!, (await filing()).id);
    expect((await yearlyReport(people["pg.IQAC"]!)).locked).toBe("WITH_PRINCIPAL");
    expect(await refusal(save("pg.IQAC", { partA: { contributions: ["ZZ too late"] } }))).toBe("councilFilings.refuseWithPrincipal");
    await signOffFiling(people["pg.PRINCIPAL"]!, (await filing()).id, { decision: "SIGN", note: "" } as never);
    expect(await refusal(save("pg.IQAC", { partA: { contributions: ["ZZ too late"] } }))).toBe("councilFilings.refuseSignedOff");
    // Another year stays open.
    expect((await yearlyReport(people["pg.IQAC"]!, 2024)).canEdit).toBe(true);
  });
});

describe("the page and the door", () => {
  it("draws every part with its boxes in the three languages, and none to type in for the principal", async () => {
    for (const locale of ["en", "hi", "mr"] as const) {
      who.locale = locale;
      const t = translator(locale);
      const html = await page("ug.IQAC");
      for (const key of ["iqac.aqarPlanTitle", "iqac.aqarFundsTitle", "iqac.aqarPolicyTitle", "iqac.aqarProfileTitle"] as const) expect(html).toContain(t(key));
      expect(html).toContain('name="policy.distance"');
      expect(html).toContain('name="answer.2.3.1"');
      expect(html).not.toMatch(/iqac\.aqar[A-Z]/);
    }
    who.locale = "en";
    expect(await page("ug.PRINCIPAL")).not.toContain(">Save<");
    expect(await page("ug.IQAC", "2030")).toContain(translator("en")("iqac.countedRefuseYear"));
    expect(await page("off.IQAC")).not.toContain("aqar-plan");
  });

  it("saves a form's part and only the answers changed on it, and says which box is half filled", async () => {
    who.ctx = people["auto.IQAC"];
    const { saveYearlyReportAction } = await import("@/app/(app)/iqac/documents/yearly-actions");
    const post = (fields: Record<string, string>) => {
      const form = new FormData();
      for (const [k, v] of Object.entries({ reportYear: String(YEAR), ...fields })) form.set(k, v);
      return saveYearlyReportAction(FORM_IDLE, form);
    };
    expect(await post({ part: "plan", wasPart: "{}", "action.0": "ZZ a", "outcome.0": "", "action.1": "", "outcome.1": "" })).toMatchObject({ ok: true });
    expect(await post({ part: "plan", wasPart: "{}", "action.0": "", "outcome.0": "ZZ out" })).toMatchObject({ ok: false, field: "action.0" });
    expect(await post({ part: "funds", wasPart: "{}", "scheme.0": "ZZ FIST", "agency.0": "DST", "year.0": "2024", "amount.0": "1,250.50" })).toMatchObject({ ok: true });
    expect(await post({ part: "cell", wasPart: "{}", "link.9": "not a link" })).toMatchObject({ ok: false, field: "link.9" });
    // An amount with "No", or with no answer, is asked about and not dropped.
    expect(await post({ part: "cell", wasPart: "{}", received: "NO", cellAmount: "5000" })).toMatchObject({ ok: false, field: "received" });
    expect(await post({ part: "cell", wasPart: "{}", received: "", cellAmount: "5000" })).toMatchObject({ ok: false, field: "received" });
    expect(await post({ "answer.2.3.4": "ZZ line one\r\nline two", "was.2.3.4": "", "answer.1.1.1": "", "was.1.1.1": "" })).toMatchObject({ ok: true });
    expect(await post({ "answer.1.1.1": "", "was.1.1.1": "" })).toMatchObject({ ok: false });
    const view = await yearlyReport(people["auto.IQAC"]!);
    expect([view.partA.plan, view.partA.funds?.[0]?.amountPaise, view.questions.filter((q) => q.answer).map((q) => [q.code, q.answer])]).toEqual([[{ action: "ZZ a", outcome: "" }], 125_050, [["2.3.4", "ZZ line one\nline two"]]]);
    expect(aqarViewSchema.safeParse(view).success).toBe(true);
  });
});

describe("the words of the page and of the paper", () => {
  it("prints no number of programmes for a year in which none ran, in the profile as in the policy's counts", async () => {
    await college("young", { kind: "AUTONOMOUS_COLLEGE" });
    for (const code of ["YBA", "YBSC"]) await db.programme.update({ where: { id: (await programme("young", code)).id }, data: { startYear: 2025 } });
    const both = async (year: number) => {
      const doc = await paper("young", year);
      return [cell(heading(doc, L.extended), `1.1 ${L.programmes}`), cell(heading(doc, L.policy), L.electives)];
    };
    expect(await both(2023)).toEqual([FILING_TEXT.notRecorded, FILING_TEXT.notRecorded]);
    expect(await both(2025)).toEqual(["2", "0 of 2"]);
  });

  it("sends the reader for the classrooms to the list of rooms, by the menu's name for the place", async () => {
    const rooms = { en: "classrooms and seminar halls come from the list of rooms", hi: "कक्षाएँ और संगोष्ठी कक्ष कमरों की सूची से आते हैं", mr: "वर्गखोल्या आणि चर्चासत्र सभागृहे खोल्यांच्या यादीतून येतात" };
    for (const locale of ["en", "hi", "mr"] as const) {
      who.locale = locale;
      const html = await page("pg.IQAC");
      const said = translator(locale)("iqac.aqarProfileIntro");
      expect(said).toContain(rooms[locale]);
      expect(said.slice(said.indexOf(rooms[locale]))).toContain(translator(locale)("academics.title"));
      expect(html).toContain(rooms[locale]);
    }
    who.locale = "en";
  });

  it("sends the reader to the cycle's figures only for what the paper takes from there, and to the admission rounds for the reserved seats", async () => {
    await college("typed", { kind: "AUTONOMOUS_COLLEGE" });
    const schoolId = schools.typed!;
    const typed = (value: number) => ({ value });
    const enteredJson = JSON.stringify({ SANCTIONED_POSTS: typed(41), COMPUTERS: typed(42), TOTAL_COURSES: typed(43), RESERVED_SEATS_EARMARKED: typed(44), byYear: { NON_SALARY_EXPENDITURE_LAKHS: { [YEAR]: typed(45) } } });
    await db.accreditationCycle.create({ data: { schoolId, framework: "AUTONOMOUS", institutionType: "COLLEGE", windowFrom: "2021-06-01", windowTo: "2026-05-31", enteredJson } });
    const profile = async () => { const s = heading(await paper("typed"), L.extended); return [L.posts, L.computers, L.courses, L.expenditure, L.reservedSeats].map((label) => s.rows!.find(([l]) => l.endsWith(` ${label}`))?.[1]); };
    // The seats typed for a cycle are the sum of its five years, so a report of one year leaves them out.
    expect(await profile()).toEqual(["41", "42", "43", "45", FILING_TEXT.notRecorded]);
    await db.admissionRound.create({ data: { schoolId, intakeYear: YEAR, kind: "MERIT", name: "ZZ Round", opensAt: new Date("2025-06-01T00:00:00Z"), closesAt: new Date("2025-08-01T00:00:00Z"), seatsJson: JSON.stringify({ OPEN: 30, SC: 8, ST: 4 }) } });
    expect((await profile())[4]).toBe("12");
    const words = { en: ["Posts, computers, expenditure and courses that", "Reserved seats come from the seats by kind of the year's admission rounds"], hi: ["जो पद, कंप्यूटर, व्यय और पाठ्यक्रम दर्ज", "आरक्षित सीटें वर्ष के प्रवेश दौरों की प्रकार के अनुसार सीटों से आती हैं"], mr: ["पदे, संगणक, खर्च आणि विषय चक्राच्या", "राखीव जागा वर्षाच्या प्रवेश फेऱ्यांतील प्रकारानुसार जागांमधून येतात"] };
    for (const locale of ["en", "hi", "mr"] as const) for (const said of words[locale]) expect(translator(locale)("iqac.aqarProfileIntro")).toContain(said);
  });

  it("calls the filings page by its name", () => {
    const filings = { en: "on the filings page", hi: "फ़ाइलिंग पृष्ठ पर", mr: "विवरणपत्रांच्या पानावर" };
    for (const locale of ["en", "hi", "mr"] as const) expect(translator(locale)("iqac.aqarIntro")).toContain(filings[locale]);
  });

  it("asks for both the body and its day, and for a Yes beside an amount, and speaks of a line only where there is one", async () => {
    who.ctx = people["pg.IQAC"];
    const { saveYearlyReportAction } = await import("@/app/(app)/iqac/documents/yearly-actions");
    const post = async (fields: Record<string, string>) => {
      const form = new FormData();
      for (const [k, v] of Object.entries({ reportYear: "2024", part: "cell", wasPart: "{}", ...fields })) form.set(k, v);
      const said = await saveYearlyReportAction(FORM_IDLE, form);
      return [said.field, said.message];
    };
    const [both, yes] = ["Give both the body and the day, or leave both empty.", "An amount goes with the answer Yes. Choose Yes, or empty the amount."];
    expect(await post({ approvedBody: "Governing Body", approvedOn: "" })).toEqual(["approvedOn", both]);
    expect(await post({ approvedBody: "", approvedOn: "2025-11-20" })).toEqual(["approvedBody", both]);
    for (const received of ["", "NO"]) expect(await post({ received, cellAmount: "5000" })).toEqual(["received", yes]);
    expect(await post({ part: "plan", "action.0": "", "outcome.0": "ZZ out" })).toEqual(["action.0", "Fill in the whole line, or empty it."]);
  });

  it("counts one word as it counts many on the page, and leaves the count off the paper", async () => {
    await save("pg.ADMIN", { year: 2024, partA: { policy: { disciplines: "ZZ" } } });
    expect(heading(await paper("pg", 2024), L.policy).paragraphs!.some((x) => x.startsWith("Words: "))).toBe(false);
    expect(await page("pg.IQAC", "2024")).toContain("Words: 1 of 500");
  });
});

describe("a year that no accreditation cycle holds", () => {
  it("has the reason for its missing figures under the profile, until a cycle holds it", async () => {
    await college("bare");
    const says = translator("en")("iqac.aqarProfileNoCycle");
    expect(await page("bare.IQAC")).toContain(says);
    await db.accreditationCycle.create({ data: { schoolId: schools.bare!, framework: "AFFILIATED_UG", institutionType: "AFFILIATED_UG", windowFrom: "2021-06-01", windowTo: "2026-05-31", status: "CLOSED" } });
    expect(await page("bare.IQAC")).not.toContain(says);
  });
});

describe("what two readers saw on the page and on the paper", () => {
  const NAMES = { en: "Curricular Aspects", hi: "पाठ्यक्रम संबंधी पहलू", mr: "अभ्यासक्रमविषयक पैलू" };
  const question41 = async (school: string, code = "4.1.4") => ({ cell: question(await paper(school), code)![4], page: (await yearlyReport(people[`${school}.IQAC`]!)).questions.find((q) => q.code === code)! });
  const spend = (value: Record<string, number>) => db.accreditationCycle.updateMany({ where: { schoolId: schools.seen! }, data: { enteredJson: JSON.stringify({ byYear: Object.fromEntries(Object.entries(value).map(([k, v]) => [`${k}_LAKHS`, { [YEAR]: { value: v } }])) }) } });
  beforeAll(async () => {
    await college("seen", { kind: "AUTONOMOUS_COLLEGE" });
    const schoolId = schools.seen!;
    const p = await programme("seen", "BTECH", { years: 4, courses: ["CORE", "ELECTIVE"] });
    const one = await student("seen", p, null);
    await student("seen", p, null);
    await db.internship.create({ data: { schoolId, studentMembershipId: one, companyName: "ZZ Works", kind: "INDUSTRY", fromKey: "2025-12-01", toKey: "2026-01-31", hours: 100, windowSemester: 4, supervisorName: "ZZ", status: "EVALUATED" } });
    await db.facultyRecord.create({ data: { schoolId, membershipId: people["seen.FACULTY"]!.membershipId!, departmentId: p.department, designation: "PROFESSOR", appointment: "REGULAR", highestQualification: "PHD", joinedOn: "2020-06-15" } as never });
    await db.accreditationCycle.create({ data: { schoolId, framework: "AUTONOMOUS", institutionType: "COLLEGE", windowFrom: "2021-06-01", windowTo: "2026-05-31", enteredJson: "{}" } });
    await spend({ NON_SALARY_EXPENDITURE: 200, INFRA_EXPENDITURE: 40, MAINTENANCE_EXPENDITURE: 18 });
    const cell = await db.committee.create({ data: { schoolId, kind: "IQAC", name: "ZZ cell" } as never, select: { id: true } });
    await db.committeeMember.createMany({ data: [["ZZ Dr Gokhale", "Chair"], ["ZZ Dr Marathe", "Coordinator"], ["ZZ Dr Kelkar", "Member"], ["ZZ Shri Patil", "ZZ from the mill"]].map(([name, role], i) => ({ schoolId, committeeId: cell.id, name, role, createdAt: new Date(Date.UTC(2025, 5, 1 + i)) })) as never });
  }, 120_000);

  it("answers a question in lakhs with the lakhs spent, the share beside them", async () => {
    for (const [code, said] of [["4.1.4", "40 (20 %)"], ["4.4.1", "18 (9 %)"]] as const) {
      const { cell: printed, page: shown } = await question41("seen", code);
      expect([printed, shown.value]).toEqual([said, said]);
    }
    expect((await buildFiling(schools.seen!, "AQAR", YEAR, null)).figures).toMatchObject({ "4.1.4": 40, "4.4.1": 18 });
    // The amount is the answer also where no share can be worked out.
    await spend({ INFRA_EXPENDITURE: 40 });
    expect((await question41("seen")).cell).toBe("40");
    expect((await question41("seen")).page.numbers).toContain(`${L.of.infraLakhs}: 40`);
    await spend({ NON_SALARY_EXPENDITURE: 200, INFRA_EXPENDITURE: 40, MAINTENANCE_EXPENDITURE: 18 });
  });

  it("gives every share its sign, and no other figure one, whichever form asks", async () => {
    // A question whose words name another unit is never answered with a share.
    for (const [form, rows] of Object.entries(AQAR_FORMS)) for (const row of rows.filter((r) => r.formula)) {
      const share = /\b(pct|share)\(/.test(FORMULAS[row.formula!].compute.toString());
      expect([form, row.code, isShare(row)]).toEqual([form, row.code, share]);
      if (/INR in lakhs/.test(row.text)) expect([form, row.code, share === Boolean(row.amount)]).toEqual([form, row.code, true]);
    }
    const { cell: projects, page: shown } = await question41("seen", "1.3.4");
    expect([projects, shown.value, shown.numbers]).toEqual(["50 %", "50 %", `${L.of.projectStudents}: 1; ${L.of.studentYears}: 2`]);
    expect(question(await paper("seen"), "2.2.2")![4]).toBe(2);
    expect(await page("seen.IQAC")).toContain("From the records: 50 %");
  });

  it("names on page 1 the form whose questions it asks", async () => {
    const said = async (school: string) => cell(heading(await paper(school), FILING_TEXT.institution), FILING_TEXT.framework);
    expect(await said("ug")).toBe("Affiliated college (undergraduate), the list of the yearly report");
    expect(await said("pg")).toBe("Affiliated college (postgraduate), the list of the yearly report");
    expect(await said("seen")).toBe("Autonomous college, the list of the yearly report");
  });

  it("gives a figure of the made report the name of the form's own question", async () => {
    await generateFiling(people["seen.IQAC"]!, { kind: "AQAR", year: YEAR } as never);
    const made = async () => (await listFilings(people["seen.IQAC"]!)).items.find((f) => f.kind === "AQAR")!;
    const names = (await made()).figureNames!;
    const text = (code: string) => AQAR_FORMS.AUTONOMOUS.find((r) => r.code === code)!.text;
    expect(names["2.4.2"]).toBe(`2.4.2 ${text("2.4.2")} (%)`);
    expect(names["2.2.2"]).toBe(`2.2.2 ${text("2.2.2")}`);
    expect(names["4.1.4"]).toBe(`4.1.4 ${text("4.1.4")}`);
    expect(JSON.stringify(names)).not.toContain("NET/SET");
    // A report made before the form's order keeps the names of its own list.
    await db.collegeFiling.updateMany({ where: { schoolId: schools.seen!, kind: "AQAR" }, data: { figuresJson: JSON.stringify({ "2.4.2": 83.33 }) } });
    expect((await made()).figureNames!["2.4.2"]).toBe(`2.4.2 ${translator("en")("iqac.metricName.PHD_NET_PCT")}`);
    await db.collegeFiling.deleteMany({ where: { schoolId: schools.seen! } });
  });

  it("speaks the reader's language in its own lines, NAAC's questions and the paper staying in English", async () => {
    const texts = { en: ["Chair", "Coordinator", "Member", "0 of 1", "Not recorded in the platform"], hi: ["अध्यक्ष", "समन्वयक", "सदस्य", "1 में से 0", "प्लेटफ़ॉर्म में दर्ज नहीं"], mr: ["अध्यक्ष", "समन्वयक", "सदस्य", "1 पैकी 0", "प्लॅटफॉर्मवर नोंद नाही"] };
    const english = Object.values(L.of).filter((w) => /[a-z]{4}/.test(w));
    for (const locale of ["hi", "mr", "en"] as const) {
      who.locale = locale;
      const view = await yearlyReport(people["seen.IQAC"]!);
      const [chair, coordinator, member, none, missing] = texts[locale];
      expect(view.members.map((m) => m.as)).toEqual([chair, coordinator, member, "ZZ from the mill"]);
      expect(view.policyCounts[0]!.value).toBe(none);
      expect(view.profile.find((l) => l.label.startsWith("2.2 "))!.value).toBe(missing);
      const html = await page("seen.IQAC");
      expect(html).toContain(translator(locale)("iqac.aqarCriterion", { code: "1", name: NAMES[locale] }));
      expect(html).toContain(AQAR_FORMS.AUTONOMOUS[0]!.text);
      expect(html).toContain(translator(locale)("iqac.aqarPaperEnglish"));
      const own = JSON.stringify([view.policyCounts, view.profile, view.questions.map((q) => [q.numbers, q.criterion === "7" ? "" : q.value])]);
      if (locale !== "en") for (const words of [...english, FILING_TEXT.notRecorded, "Number of", "Programmes", " of "]) expect(own).not.toContain(words);
      expect(question(await paper("seen"), "1.3.4")![3]).toBe(`${L.of.projectStudents}: 1; ${L.of.studentYears}: 2`);
    }
    who.locale = "en";
  });

  it("names what was ticked for the green items in the reader's language on the page, and in NAAC's words on the paper", async () => {
    const on = { on: true, fileId: null, link: "https://example.org/proof" };
    const cycle = { where: { schoolId: schools.seen! } };
    const { enteredJson } = await db.accreditationCycle.findFirstOrThrow({ ...cycle, select: { enteredJson: true } });
    await db.accreditationCycle.updateMany({ ...cycle, data: { enteredJson: JSON.stringify({ options: { GREEN: { WATER: on }, GREEN_ENERGY: { SOLAR: on }, GREEN_GROUNDS: { NO_PLASTIC: { ...on, on: false } } } }) } });
    const said = { en: ["1: Solar energy", "In place; which kinds is not recorded", "None"], hi: ["1: सौर ऊर्जा", "उपलब्ध है; कौन-से प्रकार, यह दर्ज नहीं", "कोई नहीं"], mr: ["1: सौर ऊर्जा", "उपलब्ध आहे; कोणते प्रकार, याची नोंद नाही", "काहीही नाही"] };
    for (const locale of ["hi", "mr", "en"] as const) {
      who.locale = locale;
      const { questions } = await yearlyReport(people["seen.IQAC"]!);
      expect(["7.1.2", "7.1.4", "7.1.5"].map((code) => questions.find((q) => q.code === code)!.value)).toEqual(said[locale]);
      const doc = await paper("seen");
      expect(["7.1.2", "7.1.4", "7.1.5"].map((code) => question(doc, code)![4])).toEqual(said.en);
    }
    await db.accreditationCycle.updateMany({ ...cycle, data: { enteredJson } });
  });

  it("has every word of the counts in the three languages, the English one as the paper prints it", () => {
    const en = translator("en", "COLLEGE");
    const words = { ...Object.fromEntries((["exits", "exitsAt", "electives", "electiveCourses", "creditNumbers", "ofAll", "programmes", "courses", "students", "reservedSeats", "outgoing", "appeared", "teachers", "posts", "rooms", "expenditure", "computers"] as const).map((k) => [`aqarWord.${k}`, L[k]])), ...Object.fromEntries((["notRecorded", "greenKindsNotSaid", "greenInPlace", "greenNone", "greenOtherClean"] as const).map((k) => [`aqarWord.${k}`, FILING_TEXT[k]])), ...Object.fromEntries(Object.entries(L.of).map(([k, v]) => [`aqarOf.${k}`, v])), ...Object.fromEntries(NAAC_CRITERIA.map((c) => [`aqarCriterionName.${c.code}`, c.name])) };
    for (const [key, text] of Object.entries(words)) {
      expect([key, en(`iqac.${key}` as never)]).toEqual([key, text]);
      for (const locale of ["hi", "mr"] as const) expect([key, /[ऀ-ॿ]/.test(translator(locale, "COLLEGE")(`iqac.${key}` as never))]).toEqual([key, true]);
    }
    for (const rows of Object.values(AQAR_FORMS)) for (const r of rows) for (const k of r.formula ? FORMULAS[r.formula].inputs : []) if (FORMULAS[r.formula!].inputs.length > 1 && k !== "windowYears") expect(Object.keys(L.of)).toContain(k);
  });

  it("shows whoever cannot write the words themselves, says who fills the page, and has no box that waits to be filled", async () => {
    await save("seen.IQAC", { partA: { policy: { disciplines: "ZZ policy words" } }, answers: [{ code: "1.1.1", text: "ZZ described" }] });
    const t = translator("en");
    const html = await page("seen.PRINCIPAL");
    expect(html).toContain(t("iqac.aqarIntroReader"));
    for (const text of ["ZZ policy words", "ZZ described", t("iqac.aqarNothingWritten")]) expect(html).toContain(text);
    // The year's box alone is there to type in.
    expect(html.match(/<(input|textarea|select)\b[^>]*>/g)!.filter((tag) => !tag.includes('type="hidden"')).map((tag) => /name="([^"]+)"/.exec(tag)?.[1])).toEqual(["year"]);
    for (const text of ["so type it", "Anything to add", "the boxes"]) expect(html).not.toContain(text);
    expect(await page("seen.IQAC")).not.toContain(t("iqac.aqarIntroReader"));
    // Once it waits for the principal, the principal is told so, and the desk that it is with the principal; neither has a box.
    await generateFiling(people["seen.IQAC"]!, { kind: "AQAR", year: YEAR } as never);
    await submitFiling(people["seen.IQAC"]!, (await listFilings(people["seen.IQAC"]!)).items[0]!.id);
    expect(await page("seen.PRINCIPAL")).toContain(t("iqac.aqarLockedYours"));
    expect(await page("seen.PRINCIPAL")).not.toContain(t("iqac.aqarLockedWaiting"));
    const desk = await page("seen.IQAC");
    expect(desk).toContain(t("iqac.aqarLockedWaiting"));
    expect(desk).not.toContain("<textarea");
  });

  it("says what to type where an amount or a year of award cannot be read", async () => {
    who.ctx = people["pg.IQAC"];
    const { saveYearlyReportAction } = await import("@/app/(app)/iqac/documents/yearly-actions");
    const post = async (fields: Record<string, string>) => {
      const form = new FormData();
      for (const [k, v] of Object.entries({ reportYear: "2024", part: "funds", wasPart: "{}", "scheme.0": "FIST", "agency.0": "DST", "year.0": "2024", "amount.0": "5000", ...fields })) form.set(k, v);
      const said = await saveYearlyReportAction(FORM_IDLE, form);
      return [said.field, said.message];
    };
    const rupees = "Type the amount in rupees, in figures.";
    for (const wrong of ["abc", "-5", "99999999999999"]) expect(await post({ "amount.0": wrong })).toEqual(["amount.0", rupees]);
    expect(await post({ part: "cell", received: "YES", cellAmount: "about 5000" })).toEqual(["cellAmount", rupees]);
    for (const wrong of ["24", "2024.5"]) expect(await post({ "year.0": wrong })).toEqual(["year.0", "Type the year in four figures, such as 2025."]);
  });

  it("heads the number and the question apart, gives the year's numbers room, and leaves room above a card with no heading", async () => {
    const table = heading(await paper("seen"), `${FILING_TEXT.criterion} 4`).table!;
    expect(table.head.slice(0, 2)).toEqual(["No.", FILING_TEXT.metric]);
    const study = JSON.parse((await buildFiling(schools.seen!, "SSR", YEAR, null)).body) as FilingDocument;
    expect(heading(study, `${FILING_TEXT.criterion} 4`).table!.head.slice(0, 2)).toEqual(["No.", FILING_TEXT.metric]);
    const [, , , numbers, answer] = table.widths!;
    expect(numbers! / table.widths!.reduce((a, b) => a + b, 0)).toBeGreaterThan(0.24);
    expect(answer).toBeGreaterThan(numbers!);
    const { readFileSync } = await import("node:fs");
    for (const file of ["yearly", "survey"]) {
      const source = readFileSync(`src/app/(app)/iqac/documents/${file}/page.tsx`, "utf8");
      expect([...source.matchAll(/<Card>\s*<CardBody(?: className="([^"]*)")?>/g)].filter((m) => !/\bpt-5\b/.test(m[1] ?? "")).map((m) => m[0])).toEqual([]);
    }
  });
});
