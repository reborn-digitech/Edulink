/**
 * What the last look at the 163 left open (24 December 2026): figures and sentences that were right in the first example
 * and wrong beside it. Each part names its finding. ZZ colleges of this suite's own, removed by the ids collected here.
 * The clock stands at 23 December 2026.
 */
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToPipeableStream } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { councilOverviewSchema, FILING_TEXT, hodHomeSchema, NBA_FILES, YEARLY_GREEN_ITEMS } from "@edulink/contracts";
import * as academics from "@/lib/academics";
import { hodHome } from "@/lib/academics-homes";
import { aicteFieldOf, underUgcButAicte } from "@/lib/academics-rules";
import { aicteSheet } from "@/lib/aicte-sheet";
import { councilDocument, councilOverview, councilView, nbaFacts } from "@/lib/council-filings";
import { sessionView } from "@/lib/exam-cell";
import { examAnalytics, resultsView } from "@/lib/exam-cell-marks";
import { translator } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { predictorFor, recomputeCycle } from "@/lib/iqac";
import { gatherFacts, naacFacts } from "@/lib/iqac-facts";
import { buildFiling, disclosureApplies, disclosureState, generateFiling, listFilings } from "@/lib/iqac-filings";
import { AQAR_FORMS } from "@/lib/aqar-form";
import { evaluate } from "@/lib/iqac-rules";
import { listVisits } from "@/lib/peer-visits";
import type { ActiveContext } from "@/lib/session";
import { NbaCard } from "@/components/iqac/nba-card";
import { YearlyQuestionsCard } from "@/components/iqac/yearly-questions";
import { ToastProvider } from "@/components/ui/toast";
import { makeCollege, type College } from "./ta-college-exam-cell-fixture";

const who = vi.hoisted(() => ({ ctx: null as unknown, locale: "en" as "en" | "hi" | "mr" }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }) }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<typeof import("@/lib/i18n")>()), useT: () => translator(who.locale), useLocale: () => who.locale }));
vi.mock("@/lib/i18n/server", async (original) => ({ ...(await original<typeof import("@/lib/i18n/server")>()), getT: async () => translator(who.locale), getLocale: async () => who.locale }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.mock("@/lib/session", async (original) => ({ ...(await original<typeof import("@/lib/session")>()), getSession: async () => who.ctx }));

vi.stubGlobal("React", React);
const db = new PrismaClient();
const STAMP = Date.now();
const NOW = new Date("2026-12-23T06:00:00.000Z");
const LANGUAGES: readonly Locale[] = ["en", "hi", "mr"];
const users: string[] = [];
const companies: string[] = [];
const schools: Record<string, string> = {};
const people: Record<string, ActiveContext> = {};
const dept: Record<string, string> = {};
const id = () => `c${randomUUID().replaceAll("-", "").slice(0, 24)}`;

async function college(key: string, streams: string[], over: Record<string, unknown> = {}) {
  schools[key] = (await db.school.create({ data: { name: `ZZ Gap lastmend ${key} ${STAMP}`, slug: `zz-gap-lastmend-${key}-${STAMP}`, code: `ZGL${key.slice(0, 3).toUpperCase()}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-lastmend-${key}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", streamsJson: JSON.stringify(streams), isTestFixture: true, ...over }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS"].map((module) => ({ schoolId: schools[key]!, module })) });
}
async function person(school: string, key: string, role: string): Promise<string> {
  const user = id();
  await db.user.create({ data: { id: user, name: `ZZ Lastmend ${key}`, email: `${user}@test.invalid`, prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") } });
  users.push(user);
  const m = (await db.membership.create({ data: { userId: user, schoolId: schools[school]!, role, status: "ACTIVE", joinedAt: new Date("2020-06-15T00:00:00Z") }, select: { id: true } })).id;
  people[key] = { sessionId: "zz", membershipId: m, schoolId: schools[school]!, role, user: { id: user, name: `ZZ Lastmend ${key}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperAdmin: false } } as unknown as ActiveContext;
  return m;
}
async function department(school: string, code: string) {
  dept[code] = (await db.department.create({ data: { schoolId: schools[school]!, code, name: `ZZ dept ${code}` }, select: { id: true } })).id;
}
type P = { id: string; school: string; scheme: string };
async function programme(school: string, in_: string, code: string, intake: number, o: { level?: string; years?: number; regulator?: string; stream?: string | null; name?: string } = {}): Promise<P> {
  const schoolId = schools[school]!;
  const p = (await db.programme.create({ data: { schoolId, departmentId: dept[in_]!, code, name: o.name ?? `ZZ course ${code}`, level: o.level ?? "UG", durationYears: o.years ?? 4, intake, regulator: o.regulator ?? "AICTE", stream: o.stream === undefined ? "ENGINEERING" : o.stream }, select: { id: true } })).id;
  return { id: p, school: schoolId, scheme: (await db.scheme.create({ data: { schoolId, programmeId: p, name: `ZZ scheme ${code}`, effectiveYear: 2016 }, select: { id: true } })).id };
}
/** Students of one year of entry; the ids are their places on the rolls. */
async function admit(p: P, year: number, count: number): Promise<string[]> {
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r) => ({ id: r.user, name: "ZZ Lastmend student", email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId: p.school, role: "STUDENT", status: "ACTIVE", joinedAt: new Date(`${year}-07-15T00:00:00Z`) })) });
  await db.studentProgramme.createMany({ data: rows.map((r) => ({ schoolId: p.school, studentMembershipId: r.membership, programmeId: p.id, schemeId: p.scheme, entryYear: year, yearOfStudy: Math.max(1, 2026 - year + 1) })) });
  return rows.map((r) => r.membership);
}
async function teacher(school: string, key: string, in_: string | null, o: { rank?: string; appointment?: string; role?: string } = {}) {
  const m = await person(school, key, o.role ?? "FACULTY");
  if (in_) await db.departmentFaculty.create({ data: { schoolId: schools[school]!, departmentId: dept[in_]!, membershipId: m } });
  if (o.role === "HOD" && in_) await db.department.update({ where: { id: dept[in_]! }, data: { hodMembershipId: m } });
  await db.facultyRecord.create({ data: { schoolId: schools[school]!, membershipId: m, designation: o.rank ?? "ASSISTANT_PROFESSOR", appointment: o.appointment ?? "REGULAR", highestQualification: "PG" } });
}
async function draw(node: React.ReactNode): Promise<string> {
  let out = "";
  await new Promise<void>((resolve, reject) => {
    const sink = new Writable({ write(chunk, _, done) { out += String(chunk); done(); } });
    sink.on("finish", resolve);
    const stream = renderToPipeableStream(React.createElement(ToastProvider, null, node), { onAllReady: () => stream.pipe(sink), onError: reject });
  });
  return out.replaceAll("<!-- -->", "").replace(/<[^>]+>/g, " ").replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&").replace(/\s+/g, " ");
}
/** A page's words as this person reads them. */
async function page(key: string | ActiveContext, module: Promise<{ default: unknown }>, props: Record<string, unknown> = {}): Promise<string> {
  who.ctx = typeof key === "string" ? people[key] : key;
  return draw(await ((await module).default as (p: unknown) => Promise<React.ReactNode>)({ searchParams: Promise.resolve({}), params: Promise.resolve({}), ...props }));
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterAll(async () => {
  vi.useRealTimers();
  const mine = Object.values(schools);
  if (mine.length) await db.school.deleteMany({ where: { id: { in: mine } } });
  if (companies.length) await db.company.deleteMany({ where: { id: { in: companies } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 600_000);

/* ------------------------------------------------------------------ NBA-07 */

describe("NBA-07: the load page, the head's page, the phone and AICTE's sheet count the same teachers", () => {
  beforeAll(async () => {
    await college("load", ["ENGINEERING", "ARCHITECTURE"]);
    await person("load", "loadOffice", "ADMIN");
    for (const code of ["COMP", "DES", "PLAN", "ARCH"]) await department("load", code);
    await programme("load", "COMP", "BECOMP", 60);
    await teacher("load", "compHead", "COMP", { role: "HOD" });
    for (let i = 2; i <= 10; i += 1) await teacher("load", `full${i}`, "COMP");
    for (let i = 1; i <= 2; i += 1) await teacher("load", `visiting${i}`, "COMP", { appointment: "VISITING", rank: "VISITING_FACULTY" });
    await teacher("load", "part", "COMP", { appointment: "PART_TIME" });
    await programme("load", "DES", "BDES", 30, { stream: "ARCHITECTURE", name: "ZZ Bachelor of Design" });
    await programme("load", "PLAN", "BPLAN", 40, { stream: null, name: "ZZ Bachelor of Planning" });
    await admit(await programme("load", "ARCH", "BARCH", 40, { regulator: "COA", stream: "ARCHITECTURE", years: 5, name: "ZZ Bachelor of Architecture" }), 2026, 21);
  }, 120_000);
  const ratios = async () => (await academics.loadAndRatios(schools.load!, null, academics.ACADEMICS_DEFAULTS)).ratios;
  const ratioOf = async (code: string) => (await ratios()).find((r) => r.departmentId === dept[code])!;

  it("240 seats with 10 full-time and 2 visiting teachers are one short everywhere: 15 % of 12 is one visiting teacher", async () => {
    expect(await ratioOf("COMP")).toMatchObject({ seats: 240, needed: 12, faculty: 11, short: 1, withinNorm: false, visiting: { all: 2, counted: 1, percent: 15 } });
    const sheet = await aicteSheet(people.loadOffice!, { session: 2026 });
    expect(sheet.departments.find((d) => d.code === "COMP")).toMatchObject({ needed: 12, there: 11 });
    // The head's page and the phone read one answer.
    const home = hodHomeSchema.parse(await hodHome(people.compHead!));
    expect(home.ratio).toMatchObject([{ needed: 12, faculty: 11, short: 1, visiting: { all: 2, counted: 1 } }]);
    const words = await page("compHead", import("@/app/(app)/hod/page"));
    expect(words).toContain("teachers needed 12, counted 11");
    expect(words).toContain("Visiting teachers: 1 of 2 counted. They may fill at most 15 % of the teachers AICTE asks.");
    expect(words).toContain("Part-time teachers and the principal do not.");
    expect(await page("loadOffice", import("@/app/(app)/admin/academics/offerings/page"))).toContain("teachers needed 12, counted 11");
  });
  it("design asks one teacher for 15 seats and planning one for 16, by AICTE's own table; architecture stays by the college's number of students", async () => {
    // 30 seats in four years are 120, by 15; 40 are 160, by 16.
    expect(await ratioOf("DES")).toMatchObject({ seats: 120, needed: 8, norm: 15, short: 8 });
    expect(await ratioOf("PLAN")).toMatchObject({ seats: 160, needed: 10, norm: 16, short: 10 });
    const arch = await ratioOf("ARCH");
    expect(arch).toMatchObject({ students: 21, faculty: 0, norm: 20, withinNorm: false });
    expect(arch).not.toHaveProperty("needed");
    const sheet = await aicteSheet(people.loadOffice!, { session: 2026 });
    expect(sheet.departments.map((d) => [d.code, d.needed])).toEqual([["COMP", 12], ["DES", 8], ["PLAN", 10]]);
    expect(sheet.notCompared).toEqual([]);
  });
  it("a course is known as design or planning by its degree alone", () => {
    const p = (name: string, over = {}) => aicteFieldOf({ regulator: "AICTE", stream: "ENGINEERING", code: "X", name, level: "UG", durationYears: 4, ...over });
    expect(["B.Des. (Fashion)", "M. Des", "Master of Design"].map((n) => p(n))).toEqual(["DESIGN", "DESIGN", "DESIGN"]);
    expect(["B.Plan.", "Master of Urban and Regional Planning"].map((n) => p(n))).toEqual(["PLANNING", "PLANNING"]);
    expect(["M.Tech Machine Design", "B.E. Computer Engineering", "B.Tech Production Planning"].map((n) => p(n))).toEqual(["ENGINEERING", "ENGINEERING", "ENGINEERING"]);
    // An integrated course asks 16 and then 10: not worked out here. Another council's course is not AICTE's.
    expect(p("B.Plan. + M.Plan. (Integrated)", { durationYears: 5 })).toBeNull();
    expect(p("B.Des.", { regulator: "UGC" })).toBeNull();
  });
});

/* ------------------------------------------------------------------ NBA-09 */

describe("NBA-09: the pass rate on a result run's line is the analytics page's", () => {
  let c: College;
  beforeAll(async () => {
    c = await makeCollege("lastmend", { students: 10 });
  }, 120_000);
  afterAll(async () => {
    if (c) await c.drop();
  });
  async function run(sessionId: string, status: string, statuses: string[], kind = "REGULAR") {
    const number = (await db.resultRun.count({ where: { sessionId } })) + 1;
    const made = (await db.resultRun.create({ data: { schoolId: c.id, sessionId, number, status, computedAt: NOW, computedByUserId: c.user.ctrl!, publishedAt: status === "DRAFT" ? null : NOW, summaryJson: JSON.stringify({ students: statuses.length, passed: statuses.filter((s) => s === "PASS").length, atkt: 0, failed: statuses.filter((s) => s !== "PASS").length }) }, select: { id: true } })).id;
    await db.courseResult.createMany({ data: statuses.map((s, i) => ({ schoolId: c.id, runId: made, studentMembershipId: c.students[i]!, courseId: c.c1, creditsTenths: 30, kind, internalMilli: 20_000, externalMilli: s === "ABSENT" ? null : 40_000, totalMilli: 60_000, maxMilli: 100_000, grade: "B", pointsTenths: 70, status: s })) as never });
    await db.termResult.createMany({ data: statuses.map((s, i) => ({ schoolId: c.id, runId: made, termId: c.term, studentMembershipId: c.students[i]!, sgpaHundredths: 700, creditsAttemptedTenths: 30, creditsEarnedTenths: 30, status: s === "PASS" ? "PASS" : "FAIL" })) });
    return made;
  }
  const TEN = [...Array<string>(8).fill("PASS"), "FAIL", "ABSENT"];

  it("ten students, eight pass, one is absent from every paper: 88.9 on the run's line and on the analytics page", async () => {
    const at = await c.session("ZZ Winter", { status: "PUBLISHED", students: [], courses: [] });
    const made = await run(at, "PUBLISHED", TEN);
    const line = (await sessionView(c.ctx("ctrl"), at)).runs[0]!;
    expect(line).toMatchObject({ students: 10, passed: 8, failed: 2, appeared: 9, passRatePercent: 88.9 });
    expect((await resultsView(c.ctx("ctrl"), at, made)).run).toMatchObject({ appeared: 9, passRatePercent: 88.9 });
    expect((await examAnalytics(c.ctx("principal"), c.term)).trend.find((x) => x.sessionId === at)).toMatchObject({ appeared: 9, passRatePercent: 88.9 });
    const words = await page(c.ctx("ctrl"), import("@/app/(app)/exam-cell/sessions/[sessionId]/results/page"), { params: Promise.resolve({ sessionId: at }) });
    expect(words).toContain("Students: 10 · passed 8, ATKT 0, failed 2 · pass rate 88.9% of the 9 who sat");
  });
  it("a run not published yet has the same rate, and a repeat session counts everybody who sat an old paper", async () => {
    const at = await c.session("ZZ Draft", { status: "ASSESSMENT", students: [], courses: [] });
    await run(at, "DRAFT", TEN);
    expect((await sessionView(c.ctx("ctrl"), at)).runs[0]).toMatchObject({ appeared: 9, passRatePercent: 88.9 });
    const again = await c.session("ZZ Repeat", { kind: "SUPPLEMENTARY", status: "PUBLISHED", students: [], courses: [] });
    await run(again, "PUBLISHED", ["PASS", "FAIL", "ABSENT"], "BACKLOG");
    expect((await sessionView(c.ctx("ctrl"), again)).runs[0]).toMatchObject({ students: 3, appeared: 2, passRatePercent: 50 });
    expect((await examAnalytics(c.ctx("principal"), c.term)).trend.find((x) => x.sessionId === again)).toMatchObject({ appeared: 2, passRatePercent: 50 });
  });
});

/* --------------------------------------------------------- NBA-06, NBA-01 */

describe("NBA-06 and NBA-01: which engineering report a department is given", () => {
  const YEAR = 2025;
  beforeAll(async () => {
    await college("nba", ["ENGINEERING"], { isTestFixture: false });
    await person("nba", "nbaIqac", "IQAC");
    for (const code of ["MECH", "DIPL"]) await department("nba", code);
    const be = await programme("nba", "MECH", "BEMECH", 60);
    const mixed = await programme("nba", "MECH", "DMECH", 60, { level: "DIPLOMA", years: 3 });
    const dip = await programme("nba", "DIPL", "DCIVIL", 60, { level: "DIPLOMA", years: 3 });
    await admit(be, 2025, 4);
    await admit(mixed, 2025, 6);
    await admit(dip, 2025, 5);
    await teacher("nba", "mechHead", "MECH", { role: "HOD" });
    await teacher("nba", "degree", "MECH");
    await teacher("nba", "lecturer", "MECH");
    await teacher("nba", "diplHead", "DIPL", { role: "HOD" });
    const term = (await db.academicTerm.create({ data: { schoolId: schools.nba!, name: "ZZ Odd 2025", academicYear: "2025-26", startsOn: "2025-07-01", endsOn: "2025-11-30", registrationOpensOn: "2025-07-01", registrationClosesOn: "2025-07-15" }, select: { id: true } })).id;
    for (const [p, code, key] of [[be, "ZB1", "degree"], [mixed, "ZD1", "lecturer"], [mixed, "ZD2", "mechHead"], [be, "ZB2", "mechHead"]] as const) {
      const course = (await db.course.create({ data: { schoolId: schools.nba!, schemeId: p.scheme, code, name: `ZZ ${code}`, semester: 1, creditsL: 3 }, select: { id: true } })).id;
      await db.courseOffering.create({ data: { schoolId: schools.nba!, termId: term, courseId: course, facultyMembershipId: people[key]!.membershipId! } });
    }
  }, 120_000);
  const refusal = (work: Promise<unknown>) => work.then(() => "taken", (e: { key?: string }) => e.key ?? String(e));

  it("a department that teaches diplomas alone is offered no undergraduate report, and every way in says why", async () => {
    const o = councilOverviewSchema.parse(await councilOverview(people.nbaIqac!));
    expect(o.nbaDepartments.map((d) => d.code)).toEqual(["MECH"]);
    expect(o.nbaDiplomaDepartments?.map((d) => d.code)).toEqual(["DIPL"]);
    expect(await refusal(generateFiling(people.nbaIqac!, { kind: "NBA_SAR", year: YEAR, cycleId: null, departmentId: dept.DIPL!, again: false } as never))).toBe("councilFilings.refuseDiploma");
    expect(await refusal(councilView(people.nbaIqac!, "NBA_SAR", { year: YEAR, departmentId: dept.DIPL! }))).toBe("councilFilings.refuseDiploma");
    expect(await refusal(councilView(people.diplHead!, "NBA_SAR", { year: YEAR }))).toBe("councilFilings.refuseDiploma");
    // Another college's department, or one that is not engineering, is refused as before.
    expect(await refusal(generateFiling(people.nbaIqac!, { kind: "NBA_SAR", year: YEAR, cycleId: null, departmentId: "nothing", again: false } as never))).toBe("councilFilings.refuseDepartment");
    const documents = await page("nbaIqac", import("@/app/(app)/iqac/documents/page"));
    expect(documents).toContain("No NBA report is made for DIPL · ZZ dept DIPL: only diplomas are taught there.");
    expect(await page("diplHead", import("@/app/(app)/hod/nba/page"))).toContain("The Board has a format of its own for diplomas, which Shalaghar does not hold yet");
    who.ctx = people.diplHead;
    expect(await draw(await NbaCard({ ctx: people.diplHead!, t: translator("en") }))).toContain("This department teaches diplomas alone.");
  });
  it("a visit by the Board may still be kept for such a department", async () => {
    expect((await listVisits(people.nbaIqac!)).nbaDepartments.map((d) => d.id).sort()).toEqual([dept.DIPL!, dept.MECH!].sort());
  });
  it("in a mixed department the diploma's seats, students and own teacher are not in the report, and the paper says so", async () => {
    const f = await nbaFacts(schools.nba!, dept.MECH!, YEAR);
    // Four degree students and not ten; the lecturer taught the diploma alone, the head both.
    expect([f.S, f.F, f.intake, f.admitted, f.programmes.map((p) => p.code)]).toEqual([4, 2, 60, 4, ["BEMECH"]]);
    const paper = JSON.stringify((await councilDocument(schools.nba!, "NBA_SAR", YEAR, dept.MECH!, { snapshot: "live" })).document);
    expect(paper).toContain("DMECH. Teachers left out so: 1.");
    // A report filed before keeps the figures it was filed with.
    const filed = await nbaFacts(schools.nba!, dept.MECH!, YEAR, { frozen: { teachers: {}, intake: {}, placement: {}, goneOnCounted: true }, record: { teachers: {}, intake: {}, placement: {} } });
    expect([filed.S, filed.F, filed.intake]).toEqual([10, 3, 120]);
    expect((await nbaFacts(schools.nba!, dept.DIPL!, YEAR, { frozen: { teachers: {}, intake: {}, placement: {} }, record: { teachers: {}, intake: {}, placement: {} } })).S).toBe(5);
  });
  it("a real college's former report says that the Board has replaced the format, on both pages and at the head of the paper, in three languages", async () => {
    for (const locale of LANGUAGES) {
      who.locale = locale;
      const said = translator(locale)("nbaReport.page.formerReplaced");
      expect(await page("nbaIqac", import("@/app/(app)/iqac/documents/[kind]/page"), { params: Promise.resolve({ kind: "nba" }) }), locale).toContain(said);
      expect(await page("mechHead", import("@/app/(app)/hod/nba/page")), locale).toContain(said);
    }
    who.locale = "en";
    // Since when, only as the contracts hold it with its source.
    for (const words of [translator("en")("nbaReport.page.formerReplaced"), FILING_TEXT.formerNba]) for (const file of [NBA_FILES.FORMAT_TIER1, NBA_FILES.FORMAT_TIER2]) expect(words).toContain(file.edition);
    const { document } = await councilDocument(schools.nba!, "NBA_SAR", YEAR, dept.MECH!, { snapshot: "live" });
    expect(document.sections[0]!.paragraphs).toEqual([FILING_TEXT.formerNba]);
    expect((await councilOverview(people.nbaIqac!)).nbaProgrammes, "the present report stays shut").toBeUndefined();
    // No other return carries the sentence.
    expect(JSON.stringify((await councilDocument(schools.nba!, "PCI_INSPECTION", YEAR, null, { snapshot: "live" })).document)).not.toContain(FILING_TEXT.formerNba);
  });
});

/* ------------------------------------------- the quality cell's figures */

const cycleOf = async (school: string, framework: string, from: string, to: string, entered: object = {}) =>
  (await db.accreditationCycle.create({ data: { schoolId: schools[school]!, framework, institutionType: "COLLEGE", windowFrom: from, windowTo: to, enteredJson: JSON.stringify(entered) }, select: { id: true } })).id;
const paperOf = async (school: string, kind: "SSR" | "AQAR", year: number, cycle: string | null) => {
  const built = await buildFiling(schools[school]!, kind, year, cycle);
  const doc = JSON.parse(built.body) as { sections: { heading: string; paragraphs?: string[]; table?: { rows: (string | number)[][] } }[] };
  return { figures: built.figures, body: built.body, first: doc.sections[0]!, metrics: doc.sections.filter((s) => s.heading.startsWith("Criterion ")).flatMap((s) => s.table?.rows ?? []) };
};

describe("EXTRA-Q12: a batch still studying is neither placed nor outgoing", () => {
  let cycle = "";
  beforeAll(async () => {
    await college("batches", ["ARTS"]);
    await db.schoolModule.create({ data: { schoolId: schools.batches!, module: "PLACEMENT" } });
    await person("batches", "batchesIqac", "IQAC");
    await department("batches", "HIST");
    const ba = await programme("batches", "HIST", "ZBA", 10, { years: 3, regulator: "UGC", stream: "ARTS" });
    const batches: Record<number, string[]> = {};
    for (const entry of [2022, 2023, 2024, 2025, 2026]) batches[entry + 3] = await admit(ba, entry, 10);
    const company = (await db.company.create({ data: { name: `ZZ Lastmend works ${STAMP}`, identifier: `ZZLM${STAMP}`, pointOfContact: "ZZ" }, select: { id: true } })).id;
    companies.push(company);
    const drive = (await db.drive.create({ data: { schoolId: schools.batches!, companyId: company, kind: "ON_CAMPUS", title: "ZZ drive", packageMinRupees: 600_000, packageMaxRupees: 600_000, createdByUserId: "zz" }, select: { id: true } })).id;
    await db.offer.createMany({ data: [2025, 2026, 2027].flatMap((b) => batches[b]!.slice(0, 6).map((studentMembershipId) => ({ schoolId: schools.batches!, driveId: drive, studentMembershipId, packageRupees: 600_000, kind: "JOB", byUserId: "zz" }))) });
    await db.activity.createMany({ data: [["2025-01-10", 1], ["2026-01-10", 1], ["2026-11-10", 3]].map(([at, participants]) => ({ schoolId: schools.batches!, kind: "COMPETITIVE_EXAM", title: `ZZ examination ${at}`, at: String(at), participants: Number(participants) })) });
    cycle = await cycleOf("batches", "AFFILIATED_2023", "2024-06-01", "2029-05-31");
  }, 120_000);

  it("12 placed of the 20 students of the two batches that have passed out are 60 per cent, not 24 of 50", async () => {
    const g = await gatherFacts(schools.batches!, "2024-06-01", "2029-05-31", {});
    expect(g.facts).toMatchObject({ outgoing: 20, placed: 12, outgoingPassed: 20, placedPassed: 12 });
    expect(evaluate("PROGRESSION_PCT", naacFacts("AFFILIATED_2023", g).facts).value).toBe(60);
    // The two who qualified in the years that are over, of 20; the three of this year are divided by nobody yet.
    expect(g.facts.competitiveQualified).toBe(2);
    expect(evaluate("COMPETITIVE_EXAMS_PCT", naacFacts("AUTONOMOUS_2023", g).facts).value).toBe(10);
    // A cycle that is over leaves nobody out and says nothing.
    const over = await gatherFacts(schools.batches!, "2024-06-01", "2026-05-31", {});
    expect(over.facts).toMatchObject({ outgoing: 20, competitiveQualified: 2 });
    expect(over.reasons.outgoing).toBeUndefined();
  });
  it("in the year a first batch is still in there is no figure, and it says why", async () => {
    const g = await gatherFacts(schools.batches!, "2026-06-01", "2027-05-31", {}, new Date("2027-05-31T23:59:59.999Z"));
    expect([g.facts.outgoing, g.facts.placed, g.facts.competitiveQualified]).toEqual([null, null, null]);
    expect(g.reasons.outgoing).toBe("studying:2027");
  });
  it("the predictor and the self-study name the batches left out", async () => {
    const paper = await paperOf("batches", "SSR", 2026, cycle);
    expect(paper.metrics.find((r) => r[0] === "5.2.1")![4]).toBe(60);
    expect(paper.body).toContain(`${FILING_TEXT.stillStudying}: 2027, 2028, 2029`);
    who.ctx = people.batchesIqac;
    await recomputeCycle(people.batchesIqac!, cycle);
    for (const locale of LANGUAGES) {
      who.locale = locale;
      expect(JSON.stringify(await predictorFor(people.batchesIqac!, cycle)), locale).toContain(translator(locale)("iqac.reasonStudying", { years: "2027, 2028, 2029" }));
    }
    who.locale = "en";
  });
});

describe("NAAC-35: the yearly report asks for each green facility by itself", () => {
  const on = { on: true, fileId: null, link: "https://example.org/proof" };
  const green = (rows: (string | number)[][]) => Object.fromEntries(rows.filter((r) => String(r[0]).startsWith("7.1.")).map((r) => [r[0], r[4]]));
  it("energy, waste, water, green campus, audits and access stand under their own numbers with what was ticked", async () => {
    await college("green", ["ARTS"]);
    const cycle = await cycleOf("green", "AFFILIATED_2023", "2025-06-01", "2030-05-31", { options: { GREEN: { WASTE: on }, GREEN_ENERGY: { SOLAR: on, LED: on, OTHER_CLEAN: on }, GREEN_WATER: { RAIN_WATER: { ...on, on: false } }, GREEN_GROUNDS: { NO_PLASTIC: on } } });
    await db.activity.create({ data: { schoolId: schools.green!, kind: "AUDIT_GREEN", title: "ZZ green audit", at: "2025-09-01" } });
    const paper = await paperOf("green", "AQAR", 2025, cycle);
    expect(paper.metrics.filter((r) => String(r[0]).startsWith("7.1.")).map((r) => r[0])).toEqual(["7.1.1", "7.1.2", "7.1.3", "7.1.4", "7.1.5", "7.1.6", "7.1.7", "7.1.8", "7.1.9"]);
    expect(green(paper.metrics)).toMatchObject({ "7.1.2": `2: Solar energy; Use of LED bulbs / power efficient equipment. ${FILING_TEXT.greenOtherClean}`, "7.1.3": `In place (${FILING_TEXT.yearly.ofCycle})`, "7.1.4": "None", "7.1.5": "1: Ban on use of plastic", "7.1.6": 1, "7.1.7": FILING_TEXT.notRecorded });
    expect(paper.figures).toMatchObject({ "7.1.2": 2, "7.1.4": 0, "7.1.5": 1, "7.1.6": 1 });
    expect(paper.figures["7.1.7"]).toBeUndefined();
    // Nothing on record is no figure on the paper's card either, where a yearly report used to say 0.
    expect(paper.metrics.find((r) => r[0] === "2.6.3")![4]).toBe(FILING_TEXT.notRecorded);
    expect(paper.figures).not.toHaveProperty(["2.6.3"]);
    // The self-study keeps the affiliated manual's one metric for all of them.
    expect(green((await paperOf("green", "SSR", 2026, cycle)).metrics)["7.1.2"]).toBe(3);
    // The list of papers names them by the form's own questions; a report made while it had the older list's numbers keeps that list's names.
    await person("green", "greenIqac", "IQAC");
    who.ctx = people.greenIqac;
    const named = async () => (await listFilings(people.greenIqac!)).items.find((f) => f.kind === "AQAR")!.figureNames;
    await generateFiling(people.greenIqac!, { kind: "AQAR", year: 2025, cycleId: cycle });
    expect(await named()).toMatchObject(Object.fromEntries([...YEARLY_GREEN_ITEMS, ...AQAR_FORMS.AFFILIATED_UG].filter((x) => ["7.1.2", "7.1.4", "7.1.5", "7.1.6"].includes(x.code)).map((x) => [x.code, `${x.code} ${x.text}`])));
    await db.collegeFiling.updateMany({ where: { schoolId: schools.green!, kind: "AQAR" }, data: { figuresJson: JSON.stringify({ "7.1.2": 4, "7.1.3": 1 }) } });
    expect(await named()).toEqual({ "7.1.2": "7.1.2 Energy, water, waste and green campus", "7.1.3": "7.1.3 Environment and energy audits" });
  });
  it("a windmill alone is no \"None\": it is named beside the item, which has no such kind", async () => {
    await college("wind", ["ARTS"]);
    const cycle = await cycleOf("wind", "AFFILIATED_2023", "2025-06-01", "2030-05-31", { options: { GREEN_ENERGY: { OTHER_CLEAN: on } } });
    const paper = await paperOf("wind", "AQAR", 2025, cycle);
    expect(green(paper.metrics)["7.1.2"]).toBe(FILING_TEXT.greenOtherClean);
    expect(paper.figures["7.1.2"]).toBe(0);
  });
  it("a number typed for all of them answers none; an autonomous college's written metric is printed", async () => {
    await college("owngreen", ["ARTS"], { kind: "AUTONOMOUS_COLLEGE" });
    const cycle = await cycleOf("owngreen", "AUTONOMOUS_2023", "2025-06-01", "2030-05-31", { GREEN_OPTIONS: { value: 4 } });
    await db.metricScore.create({ data: { schoolId: schools.owngreen!, cycleId: cycle, metricCode: "7.1.3", kind: "QL", runId: "2023:ql_zz", score: 3, note: "ZZ bins and a compost pit.", evidenceJson: "{}" } });
    const rows = green((await paperOf("owngreen", "AQAR", 2025, cycle)).metrics);
    expect(rows).toMatchObject({ "7.1.2": FILING_TEXT.notRecorded, "7.1.3": `ZZ bins and a compost pit. (${FILING_TEXT.yearly.ofCycle})`, "7.1.4": FILING_TEXT.notRecorded, "7.1.7": FILING_TEXT.notRecorded });
  });
});

describe("NAAC-18: the yearly report of a college with a manual of its own", () => {
  it("the page and the head of the paper say that NAAC has a form of its own, not that the general one is right", async () => {
    await college("law", ["LAW"]);
    await person("law", "lawIqac", "IQAC");
    const cycle = await cycleOf("law", "AFFILIATED_2023", "2025-06-01", "2030-05-31");
    who.ctx = people.lawIqac;
    const own = { en: "NAAC has a form of its own for a college of this kind", hi: "NAAC का अपना अलग प्रपत्र है", mr: "NAAC चा स्वतःचा वेगळा नमुना आहे" };
    for (const locale of LANGUAGES) {
      who.locale = locale;
      expect(await draw(YearlyQuestionsCard({ t: translator(locale), predictor: await predictorFor(people.lawIqac!, cycle), rows: [], back: "/iqac/predictor" })), locale).toContain(own[locale as "en"]);
    }
    who.locale = "en";
    expect((await paperOf("law", "AQAR", 2025, cycle)).first.paragraphs).toEqual([FILING_TEXT.ownManualYearly]);
    expect((await paperOf("law", "SSR", 2026, cycle)).first.paragraphs).toEqual([FILING_TEXT.ownManual.LAW]);
    // A college the general manual is for reads neither.
    expect((await paperOf("green", "AQAR", 2025, null)).first.paragraphs).toBeUndefined();
  });
});

describe("NAAC-17: a student who took two courses", () => {
  it("is counted in both, and the metric's line and the paper say so", async () => {
    await college("courses", ["ARTS"]);
    await person("courses", "coursesIqac", "IQAC");
    await department("courses", "GEOG");
    await admit(await programme("courses", "GEOG", "ZBG", 10, { years: 3, regulator: "UGC", stream: "ARTS" }), 2025, 10);
    await db.activity.createMany({ data: ["Tally", "Photography"].map((title) => ({ schoolId: schools.courses!, kind: "VALUE_ADDED_COURSE", title: `ZZ ${title}`, at: "2025-10-01", participants: 2, hours: 30 })) });
    const cycle = await cycleOf("courses", "AFFILIATED_2023", "2025-06-01", "2026-05-31");
    who.ctx = people.coursesIqac;
    await recomputeCycle(people.coursesIqac!, cycle);
    for (const locale of LANGUAGES) {
      who.locale = locale;
      expect(JSON.stringify(await predictorFor(people.coursesIqac!, cycle)), locale).toContain(translator(locale)("iqac.reasonEachCourse"));
    }
    who.locale = "en";
    const paper = await paperOf("courses", "SSR", 2025, cycle);
    expect(paper.body).toContain(FILING_TEXT.eachCourse);
    // The figure itself stays: two courses of two students are four of ten.
    expect(paper.metrics.find((r) => r[0] === "1.2.2")![4]).toBe(40);
    expect((await paperOf("green", "SSR", 2026, null)).body).not.toContain(FILING_TEXT.eachCourse);
  });
});

describe("ADMIT-05: the disclosure wherever one course is under AICTE", () => {
  beforeAll(async () => {
    for (const key of ["commerce", "bcom"]) {
      await college(key, ["COMMERCE"]);
      await person(key, `${key}Iqac`, "IQAC");
      await person(key, `${key}Office`, "ADMIN");
      await department(key, `D${key}`);
    }
    await programme("commerce", "Dcommerce", "BBA", 60, { years: 3, stream: "COMMERCE" });
    await programme("commerce", "Dcommerce", "BCOM", 120, { years: 3, regulator: "UGC", stream: "COMMERCE" });
    await programme("bcom", "Dbcom", "BCA", 60, { years: 3, regulator: "UGC", stream: "COMMERCE" });
    await programme("bcom", "Dbcom", "BCOM", 120, { years: 3, regulator: "UGC", stream: "COMMERCE" });
  }, 60_000);
  it("a commerce college with a BBA under AICTE is offered the page, as it is reminded of AICTE's approval", async () => {
    expect(await disclosureApplies(schools.commerce!)).toBe(true);
    expect(await page("commerceIqac", import("@/app/(app)/iqac/page"))).toContain(translator("en")("iqac.disclosureTitle"));
    const o = await councilOverview(people.commerceIqac!);
    expect(o.items.find((i) => i.kind === "AICTE_DISCLOSURE")!.applies).toBe(true);
    expect((await disclosureState(people.commerceIqac!)).publishedAt).toBeNull();
    // Its paper is of the BBA alone.
    expect((await buildFiling(schools.commerce!, "AICTE_DISCLOSURE", 2025, null)).figures).toMatchObject({ programmes: 1, intake: 60 });
  });
  it("one with no course under AICTE is not, and its BCA under the UGC carries a line", async () => {
    expect(await disclosureApplies(schools.bcom!)).toBe(false);
    await expect(disclosureState(people.bcomIqac!)).rejects.toMatchObject({ key: "councilFilings.refuseNotApplicable" });
    for (const locale of LANGUAGES) {
      who.locale = locale;
      const said = translator(locale)("streams.managementUgcWarning");
      expect((await page("bcomOffice", import("@/app/(app)/admin/academics/programmes/page"))).split(said).length - 1, locale).toBe(1);
      expect(await page("commerceOffice", import("@/app/(app)/admin/academics/programmes/page")), locale).not.toContain(said);
    }
    who.locale = "en";
    const course = (code: string, name: string, regulator = "UGC", level = "UG") => underUgcButAicte({ code, name, regulator, level });
    expect([course("B.B.A.", "ZZ"), course("X1", "Bachelor of Management Studies"), course("BBA", "ZZ", "AICTE"), course("BBALLB", "BBA LL.B."), course("BCOM", "Bachelor of Commerce"), course("MCA", "Master", "UGC", "PG")]).toEqual([true, true, false, false, false, false]);
  });
});
