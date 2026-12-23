/**
 * The pages of the engineering accreditation report (the piece "leaf", 24 December 2026): the coordinator's page and the
 * head's by course, what stands beside a total, how a mark opens its figures, the forms, the filings with the course
 * named, the principal's signing card, the homes' tile and what the phone reads; and that a real college, to which no
 * present format is open, sees today's pages without a word of the new one.
 *
 * Scratch ZZ colleges of this suite's own, removed after by the ids collected here. The report's year is 2024-25. The
 * seats' answers are stood in for: a letter's number where `letters` names the course and the year, else the one typed.
 */
import { randomUUID } from "node:crypto";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { NBA_COLLEGE_SCOPE, NBA_ITEMS, collegeFilingsSchema, nbaFiguresSaveSchema, nbaSetUpSaveSchema, streamRecordsSummarySchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { saveWorksheet } from "@/lib/council-filings";
import { generateFiling, listFilings, signOffFiling, submitFiling } from "@/lib/iqac-filings";
import { nbaReportView, saveNbaFigures, saveNbaSetUp } from "@/lib/nba-report";
import { homeFigures } from "@/lib/stream-home";
import { streamRecordsSummary } from "@/lib/stream-records";
import type { FormState } from "@/lib/form-state";
import { ToastProvider } from "@/components/ui/toast";
import { NbaCard } from "@/components/iqac/nba-card";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import { translator } from "@/lib/i18n/dictionary";
import HodNbaPage from "@/app/(app)/hod/nba/page";
import DocumentPage from "@/app/(app)/iqac/documents/[kind]/page";
import DocumentsPage from "@/app/(app)/iqac/documents/page";
import AccreditationPage from "@/app/(app)/principal/accreditation/page";
import { generateFilingAction } from "@/app/(app)/iqac/actions";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

const letters = vi.hoisted(() => new Map<string, number>());
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("@/lib/approval-seats", async (original) => ({
  ...(await original<typeof import("@/lib/approval-seats")>()),
  approvedSeats: async () => (p: { id: string; intake: number }, year: number) => {
    const seats = letters.get(`${p.id}|${year}`);
    return { seats: seats ?? p.intake, letter: null, letterOn: null, typed: false, from: seats === undefined ? "typed" : "letter", approvalId: null, body: null, missing: seats === undefined ? ["AICTE"] : [] };
  },
}));
// Vitest compiles the app's .tsx with the classic JSX runtime (React.createElement), which Next does not.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const YEAR = 2024;
const t = translator("en");
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzglf${randomUUID().replaceAll("-", "").slice(0, 20)}`;
const at = (day: string) => new Date(`${day}T09:00:00.000Z`);

type Person = { user: string; membership: string; school: string; role: string };
const c = { school: "", arts: "", mech: "", civil: "", be: "", auto: "", bca: "", mtech: "", civ: "" };
const P: Record<string, Person> = {};
const T: Record<string, string> = {};

async function college(name: string, streams: string[]): Promise<string> {
  const slug = `zz-gap-leaf-${name.toLowerCase()}-${STAMP}`;
  const s = await db.school.create({ data: { name: `ZZ Gap leaf ${name} ${STAMP}`, slug, code: `ZLF${name.slice(0, 1)}${String(STAMP).slice(-6)}`, contactEmail: `${slug}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(streams) }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT"].map((module) => ({ schoolId: s.id, module })) });
  return s.id;
}
async function person(school: string, role: string, name: string, leftOn?: string): Promise<Person> {
  const p = { user: id(), membership: id(), school, role };
  users.push(p.user);
  await db.user.create({ data: { id: p.user, name: `ZZ ${name}`, email: `${p.user}@test.invalid`, prefs: "{}" } });
  await db.membership.create({ data: { id: p.membership, userId: p.user, schoolId: school, role: role as never, status: "ACTIVE", leftAt: leftOn ? at(leftOn) : null } });
  return p;
}
const course = async (departmentId: string, code: string, level: string, durationYears: number, intake: number): Promise<string> => {
  const p = await db.programme.create({ data: { schoolId: c.school, departmentId, code, name: `ZZ ${code}`, level, durationYears, intake, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } });
  await db.scheme.create({ data: { schoolId: c.school, programmeId: p.id, name: `ZZ scheme ${code}`, effectiveYear: 2018 } });
  return p.id;
};
async function teacher(name: string, o: { joinedOn?: string; leftOn?: string } = {}): Promise<string> {
  const { membership } = await person(c.school, "FACULTY", name, o.leftOn);
  await db.facultyRecord.create({ data: { schoolId: c.school, membershipId: membership, designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: "PG", masterInEngineering: true, joinedOn: o.joinedOn ?? "2015-07-01", departmentId: c.mech } });
  return membership;
}

async function as(who: string): Promise<ActiveContext> {
  const p = P[who]!;
  __resetCookies();
  __setHeaders({});
  await createSession(p.user, { schoolId: p.school, role: p.role as never });
  return (await getSession())!;
}
const drawn = async (page: React.ReactElement | null): Promise<string> => {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page)));
  const parts: Buffer[] = [];
  for await (const part of prelude) parts.push(Buffer.from(part));
  return Buffer.concat(parts).toString("utf8").replaceAll("<!-- -->", "");
};
/** The text a reader sees, without the marks of the page. */
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
/** The part of the page a mark of ours opens, to the next one. */
const part = (html: string, testId: string) => {
  const from = html.indexOf(`data-testid="${testId}"`);
  return from < 0 ? "" : html.slice(from, html.indexOf('data-testid="nba-', from + 20) < 0 ? undefined : html.indexOf('data-testid="nba-', from + 20));
};
type Query = { year?: string; programmeId?: string; departmentId?: string };
const pageOf = async (who: string, query: Query = {}): Promise<string> => {
  const searchParams = Promise.resolve(query);
  await as(who);
  return drawn(P[who]!.role === "HOD" ? await HodNbaPage({ searchParams }) : await DocumentPage({ params: Promise.resolve({ kind: "nba" }), searchParams }));
};
const documents = async (who = "iqac") => (await as(who), drawn(await DocumentsPage({ searchParams: Promise.resolve({}) })));
const signing = async () => (await as("principal"), drawn(await AccreditationPage({ searchParams: Promise.resolve({}) })));
const report = async (who = "iqac", programmeId = c.be, year = YEAR) => (await nbaReportView(await as(who), { programmeId, year })).report!;
const setUp = async (programmeId = c.be, o: Partial<Parameters<typeof saveNbaSetUp>[1]> = {}) => saveNbaSetUp(await as("iqac"), nbaSetUpSaveSchema.parse({ programmeId, year: YEAR, format: "TIER2_2025", ...o }));
const make = async (of: { programmeId: string } | { departmentId: string }, year = YEAR) => generateFiling(await as("iqac"), { kind: "NBA_SAR", year, cycleId: null, ...of });
const newestPaper = (programmeId: string) => db.collegeFiling.findFirst({ where: { schoolId: c.school, nbaReport: { programmeId } }, orderBy: { generatedAt: "desc" } });
/** A course's newest paper, made here if no case before made one, so that a case run alone has its own. */
async function paperOf(programmeId: string) {
  const made = await newestPaper(programmeId);
  if (made) return made;
  await setUp(programmeId);
  await make({ programmeId });
  return (await newestPaper(programmeId))!;
}

/** Runs something with the college as a real one is: no sample. */
async function ordinary<X>(run: () => Promise<X>): Promise<X> {
  await db.school.update({ where: { id: c.school }, data: { isTestFixture: false } });
  try {
    return await run();
  } finally {
    await db.school.update({ where: { id: c.school }, data: { isTestFixture: true } });
  }
}
type Action = (previous: FormState, form: FormData) => Promise<FormState>;
/** The forms of a drawn page as a browser would send them, with what the reader changed. */
function formOf(html: string, holding: string, change: Record<string, string | string[]>): FormData {
  const doc = [...html.matchAll(/<form\b[^>]*>(.*?)<\/form>/gs)].map((m) => m[1]!).find((f) => f.includes(holding));
  if (!doc) throw new Error(`no form holds ${holding}`);
  const f = new FormData();
  const plain = (s: string) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
  const attr = (tag: string, name: string) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag); return m ? plain(m[1]!) : undefined; };
  for (const [tag] of doc.matchAll(/<input\b[^>]*>/g)) if (attr(tag, "name") && (attr(tag, "type") !== "checkbox" || /\bchecked=/.test(tag))) f.append(attr(tag, "name")!, attr(tag, "value") ?? "");
  for (const [, tag, held] of doc.matchAll(/<textarea\b([^>]*)>(.*?)<\/textarea>/gs)) f.append(attr(tag!, "name")!, plain(held!));
  for (const [, tag, options] of doc.matchAll(/<select\b([^>]*)>(.*?)<\/select>/gs)) f.append(attr(tag!, "name")!, attr(/<option\b[^>]*\bselected=[^>]*>/.exec(options!)?.[0] ?? /<option\b[^>]*>/.exec(options!)![0], "value") ?? "");
  for (const [name, value] of Object.entries(change)) {
    f.delete(name);
    for (const v of [value].flat()) f.append(name, v);
  }
  return f;
}
const actions = async () => (await import("@/app/(app)/iqac/documents/nba-actions")) as Record<"saveNbaAnswersAction" | "saveNbaFiguresAction" | "saveNbaSetUpAction" | "saveNbaTeachersAction", Action>;

const ONE = NBA_ITEMS.TIER2_2025.filter((i) => i.code.startsWith("1.") && i.markedBy === "JUDGED");
const WORKED = NBA_ITEMS.TIER2_2025.find((i) => i.markedBy === "WORKED")!;

beforeAll(async () => {
  c.school = await college("Main", ["ENGINEERING"]);
  c.arts = await college("Arts", ["ARTS"]);
  for (const [who, role] of [["iqac", "IQAC"], ["admin", "ADMIN"], ["principal", "PRINCIPAL"], ["head", "HOD"], ["civilHead", "HOD"]] as const) P[who] = await person(c.school, role, who);
  for (const [who, role] of [["artsIqac", "IQAC"], ["artsHead", "HOD"]] as const) P[who] = await person(c.arts, role, who);
  c.mech = (await db.department.create({ data: { schoolId: c.school, code: "MECH", name: "ZZ Mechanical", hodMembershipId: P.head!.membership }, select: { id: true } })).id;
  c.civil = (await db.department.create({ data: { schoolId: c.school, code: "CIV", name: "ZZ Civil", hodMembershipId: P.civilHead!.membership }, select: { id: true } })).id;
  await db.department.create({ data: { schoolId: c.arts, code: "HIS", name: "ZZ History", hodMembershipId: P.artsHead!.membership } });
  c.be = await course(c.mech, "BE", "UG", 4, 60);
  c.auto = await course(c.mech, "BEAUTO", "UG", 4, 60);
  c.bca = await course(c.mech, "BCA", "UG", 3, 60);
  c.mtech = await course(c.mech, "MTECH", "PG", 2, 30);
  c.civ = await course(c.civil, "BECIV", "UG", 4, 60);
  // The college keeps its records here from 2023-24.
  for (const y of [2023, 2024, 2025]) await db.academicTerm.create({ data: { schoolId: c.school, name: `ZZ ${y}`, academicYear: `${y}–${String(y + 1).slice(2)}`, startsOn: `${y}-07-15`, endsOn: `${y + 1}-05-31`, registrationOpensOn: `${y}-07-15`, registrationClosesOn: `${y}-07-15` } });
  for (const y of [2022, 2023, 2024]) letters.set(`${c.be}|${y}`, 60);
  // One student of the 2024-25 batch is on record, so that year's figures are the records' and not the college's to type.
  const asha = await person(c.school, "STUDENT", "Asha");
  const { id: schemeId } = await db.scheme.findFirstOrThrow({ where: { programmeId: c.be }, select: { id: true } });
  await db.studentProgramme.create({ data: { schoolId: c.school, studentMembershipId: asha.membership, programmeId: c.be, schemeId, entryYear: YEAR, entryKind: "FIRST_YEAR" } });
  await db.programmeEnrolment.create({ data: { schoolId: c.school, studentMembershipId: asha.membership, programmeId: c.be, yearOfEntry: YEAR, category: "OPEN", quota: "CAP", seatKind: "OPEN", status: "ACTIVE" } });
  T.whole = await teacher("Whole");
  T.late = await teacher("Late", { joinedOn: "2024-10-01" });
}, 240_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    for (const s of schools) await db.school.delete({ where: { id: s } });
  }
  if (users.length) {
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  }
  await db.$disconnect();
}, 120_000);

/** Every sentence of the new pages; what stands before a place holder is enough to know it by. */
const NEW_WORDS = [t("nbaReport.former"), t("nbaReport.page.coursesTitle"), t("nbaReport.page.collegePart"), t("nbaReport.page.courseField"), t("nbaReport.page.hodCardTitle"), "Tier I", "Marks so far", "items are open", "Items still open"];

describe("a real college, to which no present format is open", () => {
  it("sees the former report's pages, which say that the Board has replaced the format, and nothing of the new report", async () => {
    await ordinary(async () => {
      await make({ departmentId: c.mech }, 2021);
      await submitFiling(await as("iqac"), (await db.collegeFiling.findFirstOrThrow({ where: { schoolId: c.school, year: 2021 } })).id);
      const iqac = await pageOf("iqac", { year: String(YEAR), programmeId: c.auto });
      expect(iqac).toContain('data-testid="council-figures"');
      expect(iqac).toContain('name="departmentId"');
      const head = await pageOf("head", { year: String(YEAR) });
      expect(head).toContain('data-testid="council-figures"');
      const list = await documents();
      expect(list).toContain('name="departmentId"');
      expect(list).not.toContain('name="programmeId"');
      expect(words(list)).toContain("MECH ZZ Mechanical · 2021-22");
      const principal = await signing();
      expect(words(principal)).toContain("ZZ Mechanical · 2021-22");
      const card = await drawn(await NbaCard({ ctx: await as("head"), t }));
      expect(words(card)).toContain(t("councilFilings.hodCardTitle"));
      // The former report's own page says which format it is and that the Board has replaced it (NBA-01, 24 December 2026).
      for (const html of [iqac, head]) expect(words(part(html, "nba-former-note"))).toContain(t("nbaReport.page.formerReplaced"));
      for (const [page, html] of Object.entries({ iqac, head, list, principal, card })) for (const w of NEW_WORDS.slice(page === "iqac" || page === "head" ? 1 : 0)) expect(words(html), `${page}: ${w}`).not.toContain(w);
    });
  });

  it("nor does a college with no engineering course", async () => {
    expect(await pageOf("artsIqac")).not.toContain("nba-courses");
    const head = await pageOf("artsHead");
    expect(words(head)).toContain(t("councilFilings.hodNotApplicable"));
    for (const w of NEW_WORDS) expect(words(head)).not.toContain(w);
    expect(await NbaCard({ ctx: await as("artsHead"), t })).toBeNull();
    expect(words(await documents("artsIqac"))).not.toContain(t("nbaReport.page.courseField"));
  });
});

describe("which report", () => {
  it("the courses are listed, those without a report with the reason, and what a BCA's line is", async () => {
    const list = part(await pageOf("iqac", { year: String(YEAR) }), "nba-courses");
    for (const x of [c.be, c.auto, c.bca, c.civ, NBA_COLLEGE_SCOPE]) expect(list).toContain(`programmeId=${x}"`);
    expect(list).not.toContain(`programmeId=${c.mtech}"`);
    expect(words(list)).toContain(`MTECH · ZZ MTECH: ${t("nbaReport.refuseNoFormat")}`);
    expect(words(list)).toContain("If one of them is no engineering degree, such as a BCA, no report has to be made for it");
    // A head sees the courses of their own department, and the college's part.
    const own = part(await pageOf("civilHead", { year: String(YEAR) }), "nba-courses");
    expect(own).toContain(`programmeId=${c.civ}"`);
    expect(own).not.toContain(c.be);
    expect(own).toContain(`programmeId=${NBA_COLLEGE_SCOPE}"`);
  });

  it("the form that shows another year keeps the course", async () => {
    for (const who of ["iqac", "head"]) {
      const list = part(await pageOf(who, { year: String(YEAR), programmeId: c.auto }), "nba-courses");
      const form = /<form\b[^>]*method="get".*?<\/form>/s.exec(list)![0];
      expect(form, who).toContain(`name="programmeId" value="${c.auto}"`);
      expect(form, who).toContain(`value="${YEAR}"`);
    }
  });

  it("a visit's link opens its course, and one of a department opens the former worksheet under that name", async () => {
    const present = await pageOf("iqac", { year: String(YEAR), departmentId: c.mech, programmeId: c.auto });
    expect(words(part(present, "nba-totals"))).toContain("BEAUTO · ZZ BEAUTO · 2024-25");
    for (const who of ["iqac", "head"]) {
      const former = await pageOf(who, { year: String(YEAR), departmentId: c.mech });
      expect(former).toContain('data-testid="council-figures"');
      expect(words(part(former, "nba-former-note"))).toContain(t("nbaReport.former"));
      expect(former).not.toContain('data-testid="nba-totals"');
      // Another year of it is asked of the department, and no course's advice stands beside it.
      expect(/<form\b[^>]*method="get".*?<\/form>/s.exec(former)![0], who).not.toContain('name="programmeId"');
      expect(former, who).not.toContain('data-testid="insights-nba"');
    }
  });

  it("a course that is not the head's, not here or not of this format is refused in a sentence", async () => {
    const other = await pageOf("civilHead", { year: String(YEAR), programmeId: c.be });
    expect(words(other)).toContain(t("nbaReport.refuseNotYourProgramme"));
    expect(other).not.toContain(c.be);
    expect(words(await pageOf("iqac", { programmeId: c.mtech }))).toContain(t("nbaReport.refuseNoFormat"));
    expect(words(await pageOf("iqac", { programmeId: "nothing" }))).toContain(t("iqac.refuseNoItem"));
  });
});

describe("the set-up", () => {
  it("is the coordinator's: the first save makes the report as it is suggested, with what was changed", async () => {
    const { saveNbaSetUpAction } = await actions();
    expect(await pageOf("head", { year: String(YEAR), programmeId: c.be })).not.toContain('data-testid="nba-set-up"');
    const html = await pageOf("iqac", { year: String(YEAR), programmeId: c.be });
    // No letter of autonomy is on file, so the format is not chosen for the coordinator.
    expect(await saveNbaSetUpAction({ ok: false }, formOf(html, 'name="format"', {}))).toMatchObject({ ok: false, field: "format", message: t("nbaReport.page.refuseChooseFormat") });
    expect(await db.nbaReport.count({ where: { schoolId: c.school } })).toBe(0);
    const form = formOf(html, "was.engineeringProgrammeIds", { format: "TIER2_2025", engineeringProgrammeIds: [c.be, c.mtech, c.auto] });
    expect(await saveNbaSetUpAction({ ok: false }, form)).toMatchObject({ ok: true, message: t("nbaReport.page.setUpSaved") });
    const r = await report();
    expect(r).toMatchObject({ setUpDone: true, format: "TIER2_2025" });
    expect([...r.setUp.engineeringProgrammeIds].sort()).toEqual([c.be, c.mtech, c.auto].sort());
    // The BCA is off here and keeps its line in the list, which says why.
    expect(part(await pageOf("iqac", { year: String(YEAR), programmeId: c.be }), "nba-courses")).toContain(`programmeId=${c.bca}"`);
  });

  it("saves only what was changed, over what stands now", async () => {
    const { saveNbaSetUpAction } = await actions();
    const html = await pageOf("iqac", { year: String(YEAR), programmeId: c.be });
    expect(await saveNbaSetUpAction({ ok: false }, formOf(html, "was.engineeringProgrammeIds", {}))).toMatchObject({ ok: false, message: t("nbaReport.page.nothingChanged") });
    // Somebody else takes a course off while this page is open.
    await setUp(c.be, { engineeringProgrammeIds: [c.be, c.mtech] });
    await as("iqac");
    expect(await saveNbaSetUpAction({ ok: false }, formOf(html, "was.engineeringProgrammeIds", { [`first.${c.be}`]: "2022" }))).toMatchObject({ ok: true });
    let r = await report();
    expect([...r.setUp.engineeringProgrammeIds].sort()).toEqual([c.be, c.mtech].sort());
    expect(r.setUp.firstSessions).toEqual([{ programmeId: c.be, year: 2022 }]);
    // A wrong first session is said beside its own box, and is put back by emptying it.
    const now = await pageOf("iqac", { year: String(YEAR), programmeId: c.be });
    expect(await saveNbaSetUpAction({ ok: false }, formOf(now, "was.engineeringProgrammeIds", { [`first.${c.be}`]: "2030" }))).toMatchObject({ ok: false, field: `first.${c.be}` });
    expect(await saveNbaSetUpAction({ ok: false }, formOf(now, "was.engineeringProgrammeIds", { [`first.${c.be}`]: "" }))).toMatchObject({ ok: true });
    r = await report();
    expect(r.setUp.firstSessions).toEqual([]);
  });

  it("a teacher is taken off a year with a reason, and counted again", async () => {
    const { saveNbaTeachersAction } = await actions();
    const page = () => pageOf("iqac", { year: String(YEAR), programmeId: c.be });
    const holding = `name="of" value="${YEAR}"`;
    const form = formOf(await page(), holding, { [`off.${T.whole}`]: "FIRST_YEAR_ONLY" });
    expect(await saveNbaTeachersAction({ ok: false }, form)).toMatchObject({ ok: true, message: t("nbaReport.page.teachersSaved") });
    expect((await report()).setUp.teachersTakenOff).toEqual([{ membershipId: T.whole, year: YEAR, reason: "FIRST_YEAR_ONLY" }]);
    const html = await page();
    expect(words(part(html, `nba-teachers-${YEAR}`))).toContain(`ZZ Whole · Assistant professor · joined 01/07/2015 · ${t("nbaReport.why.FIRST_YEAR_ONLY")}`);
    expect(await saveNbaTeachersAction({ ok: false }, formOf(html, holding, { [`off.${T.whole}`]: "" }))).toMatchObject({ ok: true });
    expect((await report()).setUp.teachersTakenOff).toEqual([]);
    await as("head");
    expect(await saveNbaTeachersAction({ ok: false }, form)).toMatchObject({ ok: false });
  });
});

describe("what the report shows", () => {
  it("every total stands with what is open, and the head, the coordinator, the office and the principal see the same", async () => {
    const r = await report();
    expect(r.totals.openItems).toBeGreaterThan(1);
    const total = `Marks so far: ${r.totals.all} of ${r.totals.max}. ${r.totals.openItems} items are open.`;
    for (const who of ["iqac", "admin", "principal", "head"]) {
      const html = await pageOf(who, { year: String(YEAR), programmeId: c.be });
      expect(words(part(html, "nba-total")), who).toContain(total);
      for (const x of r.criteria) expect(words(part(html, `nba-criterion-${x.code}`)), `${who} ${x.code}`).toMatch(/Marks so far: [\d.]+ of \d+\. (\d+ items are open|1 item is open|No item is open)\./);
      // No total anywhere on the page is without it.
      const text = words(html);
      expect(text.match(/Marks so far:/g)!.length, who).toBe(text.match(/Marks so far: [\d.]+ of \d+\. (?:\d+ items are open|1 item is open|No item is open)\./g)!.length);
    }
    expect(words(await pageOf("iqac", { year: String(YEAR), programmeId: c.be }))).toContain(t("nbaReport.page.notResult"));
  });

  it("a worked mark opens its years, its seats with where they come from, and the teachers with their days", async () => {
    const r = await report();
    const html = await pageOf("iqac", { year: String(YEAR), programmeId: c.be });
    const worked = r.items.filter((i) => i.working.length);
    expect(worked.length).toBeGreaterThan(3);
    for (const i of worked) for (const w of i.working.filter((x) => x.words)) expect(words(part(html, `nba-item-${i.code}`)), i.code).toContain(w.words);
    expect(part(html, "nba-item-5.1")).toMatch(/href="#nba-seats".*href="#nba-teachers"/s);
    // The seats hold up the divisor of 4.2 and 4.6, and the teachers required are reckoned from them.
    for (const code of ["4.1", "4.2", "4.6", "5.2", "5.3", "5.5"]) expect(part(html, `nba-item-${code}`), code).toContain('href="#nba-seats"');
    // 9.1 rests on every course's seats, which stand on the college's own part alone.
    expect(part(html, "nba-item-9.1")).not.toContain('href="#nba-seats"');
    const seats = words(part(html, "nba-seats"));
    expect(seats).toContain(`BE · ZZ BE 2023-24 60 ${t("nbaReport.page.seatsLetter")}`);
    expect(seats).toContain(`— ${t("nbaReport.page.seatsNoLetter")}`);
    const teachers = words(part(html, `nba-teachers-${YEAR}`));
    expect(teachers).toContain("2024-25: counted 2, left out 1");
    expect(teachers).toContain("ZZ Whole · Assistant professor · joined 01/07/2015");
    expect(teachers).toMatch(/ZZ Late · Assistant professor · joined 01\/10\/2024 · joined after 31\/08\/2024/);
  });

  it("an open item says so and why, and is never shown as nought; who judged is said in words", async () => {
    const r = await report();
    const html = await pageOf("head", { year: String(YEAR), programmeId: c.be });
    for (const i of r.items) expect(words(part(html, `nba-item-${i.code}`)), i.code).toContain(i.score === null ? `Open, of ${i.marks}. It is not counted as 0.` : `${i.score} of ${i.marks}`);
    const waits = r.items.find((i) => i.open.length)!;
    expect(words(part(html, `nba-item-${waits.code}`))).toContain(waits.open[0]!);
    expect(words(part(html, "nba-report-missing"))).toContain(t("nbaReport.missCollege"));
    // The Board's own steps stand beside an item the department judges.
    expect(words(part(html, "nba-item-6.2.4"))).toContain("₹15 lakh or more: 15");
    expect(words(part(html, "nba-item-6.2.4"))).toContain(t("nbaReport.page.stepsJudged"));
  });
});

describe("the advice beside a report", () => {
  it("leads to the criterion of the same course and year, and criterion 9 to the coordinator's own part", async () => {
    const advice = async (who: string) => /data-testid="insights-nba".*?data-testid="nba-criterion-1"/s.exec(await pageOf(who, { year: String(YEAR), programmeId: c.auto }))![0];
    const links = (html: string) => [...html.matchAll(/href="([^"]*)" data-testid="cta-NBA_WORKSHEET"|data-testid="cta-NBA_WORKSHEET"[^>]*href="([^"]*)"/g)].map((m) => (m[1] ?? m[2])!.replaceAll("&amp;", "&"));
    await setUp(c.auto);
    const head = links(await advice("head"));
    expect(head.length).toBeGreaterThan(3);
    for (const href of head) expect(href).toMatch(new RegExp(`^/hod/nba\\?year=${YEAR}&programmeId=${c.auto}#criterion-[1-8]$`));
    const coordinator = links(await advice("iqac"));
    expect(new Set(coordinator)).toEqual(new Set([`/iqac/documents/nba?year=${YEAR}&programmeId=${NBA_COLLEGE_SCOPE}#criterion-9`]));
  });
});

describe("the answers", () => {
  it("the head saves a criterion: only the items changed, with words on a worked one too", async () => {
    const { saveNbaAnswersAction } = await actions();
    const [first, second] = ONE as [typeof ONE[number], typeof ONE[number]];
    const html = await pageOf("head", { year: String(YEAR), programmeId: c.be });
    // The coordinator writes the second item while the head's page is open.
    await saveWorksheet(await as("iqac"), "NBA_SAR", { year: YEAR, departmentId: null, programmeId: c.be, items: [{ code: second.code, answer: null, score: 2, note: "By the coordinator" }] });
    await as("head");
    expect(await saveNbaAnswersAction({ ok: false }, formOf(html, `score.${first.code}`, { [`score.${first.code}`]: "3.5", [`words.${first.code}`]: "Line one\r\nLine two" }))).toMatchObject({ ok: true, message: t("nbaReport.page.answersSaved") });
    expect(await saveNbaAnswersAction({ ok: false }, formOf(html, `words.${WORKED.code}`, { [`words.${WORKED.code}`]: "Said of a worked item" }))).toMatchObject({ ok: true });
    const by = new Map((await report()).items.map((i) => [i.code, i]));
    expect(by.get(first.code)).toMatchObject({ score: 3.5, words: "Line one\nLine two", label: "JUDGED" });
    expect(by.get(second.code)).toMatchObject({ score: 2, words: "By the coordinator" });
    expect(by.get(WORKED.code)!.words).toBe("Said of a worked item");
    const now = await pageOf("head", { year: String(YEAR), programmeId: c.be });
    expect(words(part(now, `nba-item-${first.code}`))).toContain(t("nbaReport.page.label.JUDGED"));
    expect(await saveNbaAnswersAction({ ok: false }, formOf(now, `score.${first.code}`, {}))).toMatchObject({ ok: false, message: t("nbaReport.page.nothingChanged") });
  });

  it("a mark above the item's most is refused beside its own box, and nought is a mark", async () => {
    const { saveNbaAnswersAction } = await actions();
    const [first] = ONE as [typeof ONE[number]];
    const html = await pageOf("head", { year: String(YEAR), programmeId: c.be });
    expect(await saveNbaAnswersAction({ ok: false }, formOf(html, `score.${first.code}`, { [`score.${first.code}`]: String(first.marks + 1) }))).toMatchObject({ ok: false, field: `score.${first.code}`, message: t("nbaReport.page.refuseMark", { marks: first.marks }) });
    expect(await saveNbaAnswersAction({ ok: false }, formOf(html, `score.${first.code}`, { [`score.${first.code}`]: "0" }))).toMatchObject({ ok: true });
    expect((await report()).items.find((i) => i.code === first.code)!.score).toBe(0);
  });

  it("the office and the principal read, and the college's part is the coordinator's", async () => {
    for (const who of ["admin", "principal"]) {
      const html = await pageOf(who, { year: String(YEAR), programmeId: c.be });
      expect(html, who).not.toContain('name="score.');
      expect(words(html), who).toContain(t("nbaReport.page.readsOnly"));
    }
    await setUp(NBA_COLLEGE_SCOPE);
    const nine = await pageOf("iqac", { year: String(YEAR), programmeId: NBA_COLLEGE_SCOPE });
    expect(words(part(nine, "nba-totals"))).toContain(`${t("nbaReport.page.collegePart")} · 2024-25`);
    expect(nine).toContain('data-testid="nba-criterion-9"');
    expect(nine).not.toContain('data-testid="nba-criterion-1"');
    expect(nine).toContain('name="score.9.');
    const read = await pageOf("head", { year: String(YEAR), programmeId: NBA_COLLEGE_SCOPE });
    expect(read).not.toContain('name="score.9.');
    // In a course's report it is the same for all, and the way to it stands there.
    expect(part(await pageOf("iqac", { year: String(YEAR), programmeId: c.be }), "nba-criterion-9")).toContain(`year=${YEAR}&amp;programmeId=${NBA_COLLEGE_SCOPE}`);
  });
});

describe("the figures the college types", () => {
  it("a total is asked only for a year of which no records are kept here, and says how it is printed", async () => {
    const { saveNbaFiguresAction } = await actions();
    const r = await report();
    const total = r.typable.find((f) => f.needsNoRecords && f.figure === "FIRST_YEAR_ENTRANTS")!;
    expect(total.year).toBeLessThan(YEAR);
    const name = (f: typeof total) => `figure|${f.item}|${f.figure}|${f.year}|${f.programmeId ?? ""}`;
    const page = () => pageOf("head", { year: String(YEAR), programmeId: c.be });
    const html = await page();
    expect(words(part(html, "nba-figures"))).toContain(t("nbaReport.page.figureNoRecords"));
    expect(html).not.toContain(`figure|${total.item}|${total.figure}|${YEAR}|`);
    expect(await saveNbaFiguresAction({ ok: false }, formOf(html, name(total), { [name(total)]: "11.5" }))).toMatchObject({ ok: false, field: name(total), message: t("nbaReport.page.refuseNumber") });
    expect(await saveNbaFiguresAction({ ok: false }, formOf(html, name(total), { [name(total)]: "58" }))).toMatchObject({ ok: true, message: t("nbaReport.page.figuresSaved") });
    expect((await report()).typable.filter((f) => f.value !== null)).toEqual([{ ...total, value: 58 }]);
    expect(await saveNbaFiguresAction({ ok: false }, formOf(await page(), name(total), { [name(total)]: "" }))).toMatchObject({ ok: true });
    expect((await report()).typable.every((f) => f.value === null)).toBe(true);
  });

  it("an item that rests on them is said to be typed by the college", async () => {
    const r = await report();
    const need = r.typable.filter((f) => ["4.1", "4.2"].includes(f.item));
    await saveNbaFigures(await as("iqac"), nbaFiguresSaveSchema.parse({ programmeId: c.be, year: YEAR, figures: need.map((f) => ({ item: f.item, figure: f.figure, year: f.year, value: f.figure === "FIRST_YEAR_ENTRANTS" ? 50 : f.figure === "GRADUATED_IN_TIME" ? 40 : 0, ...(f.programmeId ? { programmeId: f.programmeId } : {}) })) }));
    const typed = (await report()).items.find((i) => i.label === "TYPED")!;
    expect(typed).toBeDefined();
    const item = words(part(await pageOf("principal", { year: String(YEAR), programmeId: c.be }), `nba-item-${typed.code}`));
    expect(item).toContain(t("nbaReport.page.label.TYPED"));
    expect(item).toContain("Typed by the college: ");
  });
});

describe("the papers", () => {
  it("one is made from the documents page by course, and the report's page leads to it", async () => {
    const html = await documents();
    const choice = /<select[^>]*name="programmeId".*?<\/select>/s.exec(html)![0];
    for (const x of [c.be, c.auto, c.bca, c.civ]) expect(choice).toContain(`value="${x}"`);
    expect(choice).not.toContain(c.mtech);
    // No engineering course waits for its format, so nothing asks for a department.
    expect(html).not.toContain('name="departmentId"');
    const form = formOf(html, 'name="programmeId"', { kind: "NBA_SAR", year: String(YEAR), programmeId: c.be });
    expect(await generateFilingAction({ ok: false }, form)).toMatchObject({ ok: true });
    const paper = await paperOf(c.be);
    const list = await documents();
    const card = list.slice(list.indexOf(`data-testid="filing-${paper.id}"`), list.indexOf("Send to the principal", list.indexOf(`data-testid="filing-${paper.id}"`)));
    expect(words(card)).toContain("BE ZZ BE · 2024-25");
    expect(words(card)).toMatch(/Marks so far: [\d.]+ of 1000\. \d+ items are open\./);
    expect(card).toContain(`/iqac/documents/nba?year=${YEAR}&amp;programmeId=${c.be}`);
    for (const who of ["iqac", "head"]) expect(part(await pageOf(who, { year: String(YEAR), programmeId: c.be }), "nba-paper"), who).toContain(`/api/v1/iqac/filings/${paper.id}/file`);
  });

  it("the former ones are listed apart under that name, and open; a head is told why they cannot open them", async () => {
    const old = await db.collegeFiling.findFirstOrThrow({ where: { schoolId: c.school, year: 2021 } });
    const list = await documents();
    const apart = list.slice(list.indexOf('data-testid="filings-former"'));
    expect(list.indexOf('data-testid="filings-former"')).toBeGreaterThan(list.indexOf(`data-testid="filing-${(await paperOf(c.be)).id}"`));
    expect(words(apart)).toContain("Former format, ten criteria");
    expect(apart).toContain(`data-testid="filing-${old.id}"`);
    // Apart, and not among the others a second time.
    expect(list.split(`data-testid="filing-${old.id}"`)).toHaveLength(2);
    const desk = part(await pageOf("iqac", { programmeId: c.be }), "nba-former");
    expect(desk).toContain(`/api/v1/iqac/filings/${old.id}/file`);
    const head = part(await pageOf("head", { programmeId: c.be }), "nba-former");
    expect(words(head)).toContain(t("nbaReport.page.formerHead"));
    expect(words(head)).toContain("ZZ Mechanical · 2021-22");
    expect(head).not.toContain(old.id);
    expect(words(part(await pageOf("civilHead", {}), "nba-former"))).toContain(t("nbaReport.page.formerNone"));
  });

  it("the principal signs the paper with its own total and what it lacked, whatever the records say since", async () => {
    const paper = await paperOf(c.be);
    const before = await report();
    await submitFiling(await as("iqac"), paper.id);
    const figures = JSON.parse(paper.figuresJson) as Record<string, number>;
    // The records change after the paper: the teacher counts no more.
    const teacherLeft = await db.facultyRecord.findFirstOrThrow({ where: { membershipId: T.whole } });
    await db.facultyRecord.update({ where: { id: teacherLeft.id }, data: { appointment: "VISITING" } });
    try {
      const html = await signing();
      const card = /data-testid="signoff-[^"]+".*?<\/form>/gs;
      const mine = [...html.matchAll(card)].map((m) => m[0]).find((x) => x.includes(`value="${paper.id}"`))!;
      expect(words(mine)).toContain(`Marks so far: ${figures.totalMarks} of 1000. ${figures.openItems} items are open.`);
      expect(words(mine)).toContain("You sign the paper as it was made on ");
      expect(words(mine)).toContain(t("nbaReport.page.signMissing"));
      expect(mine).toContain(`programmeId=${c.be}`);
      // The report's page of a sent report shows what the paper kept, to all alike, and takes no more answers.
      for (const who of ["principal", "head", "iqac"]) {
        const page = await pageOf(who, { year: String(YEAR), programmeId: c.be });
        expect(words(part(page, "nba-total")), who).toContain(`Marks so far: ${before.totals.all} of ${before.totals.max}. ${before.totals.openItems} items are open.`);
        expect(words(page), who).toContain(t("nbaReport.page.paperFrozen"));
        expect(page, who).not.toContain('name="score.');
        expect(page, who).not.toContain('data-testid="nba-set-up"');
        expect(page, who).not.toContain('data-testid="insights-nba"');
        expect(words(part(page, `nba-teachers-${YEAR}`)), who).toContain("counted 2, left out 1");
      }
    } finally {
      await db.facultyRecord.update({ where: { id: teacherLeft.id }, data: { appointment: "REGULAR" } });
    }
    // A former paper waiting beside it is named so.
    expect(words(await signing())).toContain("ZZ Mechanical · Former format, ten criteria · 2021-22");
  });
});

describe("the homes' tile, web and phone", () => {
  const tile = async () => (await homeFigures(c.school, { tiles: ["nba"], modulesOn: ["IQAC"], streams: ["ENGINEERING"] })).tiles.nba!;
  const phone = async () => streamRecordsSummarySchema.parse(await streamRecordsSummary(await as("principal"))).nba;

  it("one report says where it stands and what is open in it", async () => {
    const paper = await paperOf(c.be);
    if (paper.status === "DRAFT") await submitFiling(await as("iqac"), paper.id);
    const open = (JSON.parse(paper.figuresJson) as Record<string, number>).openItems;
    expect(await tile()).toEqual({ key: "nbaReport.page.tileReport", values: { year: "2024–25", open }, words: { state: "iqac.filingStatus.AWAITING_SIGNOFF" } });
    expect(await phone()).toEqual({ year: 2024, papers: 1, signedOff: 0, status: "AWAITING_SIGNOFF", openItems: open, byCourse: true });
  });

  it("two courses of one department are two reports, and its former paper of the year is not a third", async () => {
    await signOffFiling(await as("principal"), (await paperOf(c.be)).id, { decision: "SIGN", note: "" });
    await setUp(c.auto);
    await make({ programmeId: c.auto });
    const before = await db.collegeFiling.create({ data: { schoolId: c.school, kind: "NBA_SAR", year: YEAR, format: "PDF", body: "{}", hash: `zz-leaf-${STAMP}`, status: "SIGNED_OFF", departmentId: c.mech }, select: { id: true } });
    expect(await tile()).toEqual({ key: "nbaReport.page.tileReports", values: { year: "2024–25", done: 1, count: 2 } });
    expect(await phone()).toEqual({ year: 2024, papers: 2, signedOff: 1, status: null, openItems: null, byCourse: true });
    // Another department's former paper of the year is its only one, and is counted.
    await db.collegeFiling.update({ where: { id: before.id }, data: { departmentId: c.civil } });
    expect(await tile()).toMatchObject({ values: { done: 2, count: 3 } });
    await db.collegeFiling.delete({ where: { id: before.id } });
  });

  it("the phone's list of filings names the course, and an older phone reads it as before", async () => {
    const { items } = collegeFilingsSchema.parse(await listFilings(await as("principal")));
    expect(items.filter((f) => f.kind === "NBA_SAR").map((f) => f.subject).sort()).toEqual(["BE ZZ BE", "BEAUTO ZZ BEAUTO", "ZZ Mechanical · Former format, ten criteria"]);
    const { subject, ...older } = items[0]!;
    expect(subject).toBeDefined();
    expect(collegeFilingsSchema.parse({ items: [older], canGenerate: false, canSignOff: true }).items).toHaveLength(1);
  });

  it("a head's card leads to each course's report", async () => {
    const card = await drawn(await NbaCard({ ctx: await as("head"), t }));
    for (const x of [c.be, c.auto]) expect(card).toContain(`/hod/nba?programmeId=${x}`);
    expect(card).not.toContain(c.civ);
  });
});
