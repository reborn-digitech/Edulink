/**
 * What a walk through the engineering report, the assets, the filings and the principal's page found (the piece
 * "xreport", REP-0 to REP-32, 24 December 2026): a form that lost what was typed, parts typed as more than their whole,
 * boxes that could not be saved, metrics named by a number alone, notices with a code in them, and what a paper leaves out.
 *
 * Scratch ZZ colleges of this suite's own, removed after by the ids collected here. The report's year is 2024-25.
 */
import { randomUUID } from "node:crypto";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { NAAC_FRAMEWORKS, NBA_COLLEGE_SCOPE, collegeFilingsSchema, nbaFiguresSaveSchema, nbaSetUpSaveSchema, type NaacListCode } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { naacInsightsFor, nbaInsights } from "@/lib/iqac-insights";
import { frameworkOf } from "@/lib/iqac";
import { generateFiling, listFilings, signOffFiling, submitFiling, type FilingDocument } from "@/lib/iqac-filings";
import { saveNbaFigures, saveNbaSetUp } from "@/lib/nba-report";
import { renderFilingPdf } from "@/lib/iqac-pdf";
import * as notices from "@/lib/notice-dates";
import type { FormState } from "@/lib/form-state";
import { ToastProvider } from "@/components/ui/toast";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import { translator, type TranslationKey } from "@/lib/i18n/dictionary";
import HodNbaPage from "@/app/(app)/hod/nba/page";
import DocumentPage from "@/app/(app)/iqac/documents/[kind]/page";
import AccreditationPage from "@/app/(app)/principal/accreditation/page";
import AnalyticsPage from "@/app/(app)/placement/analytics/page";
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
const id = () => `zzgxr${randomUUID().replaceAll("-", "").slice(0, 20)}`;
const at = (day: string) => new Date(`${day}T09:00:00.000Z`);

type Person = { user: string; membership: string; school: string; role: string };
const c = { school: "", arts: "", mech: "", civil: "", be: "", auto: "", bca: "", mtech: "", civ: "" };
const P: Record<string, Person> = {};
const T: Record<string, string> = {};

async function college(name: string, streams: string[]): Promise<string> {
  const slug = `zz-gap-xreport-${name.toLowerCase()}-${STAMP}`;
  const s = await db.school.create({ data: { name: `ZZ Gap xreport ${name} ${STAMP}`, slug, code: `ZXR${name.slice(0, 1)}${String(STAMP).slice(-6)}`, contactEmail: `${slug}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(streams) }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT", "INVENTORY"].map((module) => ({ schoolId: s.id, module })) });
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
const signing = async () => (await as("principal"), drawn(await AccreditationPage({ searchParams: Promise.resolve({}) })));
const setUp = async (programmeId = c.be, o: Partial<Parameters<typeof saveNbaSetUp>[1]> = {}) => saveNbaSetUp(await as("iqac"), nbaSetUpSaveSchema.parse({ programmeId, year: YEAR, format: "TIER2_2025", ...o }));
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


type Figure = Parameters<typeof saveNbaFigures>[1]["figures"][number];
const typed = async (figures: Figure[], programmeId = c.auto, who = "head") => saveNbaFigures(await as(who), nbaFiguresSaveSchema.parse({ programmeId, year: YEAR, figures }));
const batch = (figure: string, year: number, value: number | null): Figure => ({ item: "4.1", figure, year, value }) as Figure;
const box = (f: Pick<Figure, "item" | "figure" | "year">) => `figure|${f.item}|${f.figure}|${f.year}|`;
const LISTS = ["AFFILIATED_UG", "AUTONOMOUS", "AFFILIATED_2023", "AUTONOMOUS_2023"] as const satisfies readonly NaacListCode[];

describe("the assets (REP-0, REP-1)", () => {
  const asset = (over: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ tagNumber: `ZZ-${STAMP}`, name: "ZZ projector", itemCode: "", categoryId: "", purchaseDateKey: "2026-06-10", cost: "42000", vendorId: "", warrantyUntilKey: "", location: "ZZ room", custodianMembershipId: "", condition: "GOOD", method: "STRAIGHT_LINE", ratePercent: "10", note: "", ...over })) f.set(k, v);
    return f;
  };
  const save = async (over: Record<string, string>) => {
    await as("admin");
    const { createAssetAction } = (await import("@/app/(app)/admin/inventory/actions")) as unknown as { createAssetAction: Action };
    return createAssetAction({ ok: false }, asset(over));
  };
  it("a warranty that ends before the day of purchase is refused at its box, and nothing is saved", async () => {
    expect(await save({ warrantyUntilKey: "2020-01-01" })).toMatchObject({ ok: false, field: "warrantyUntilKey", message: "The warranty cannot end before the day of purchase." });
    expect(await db.asset.count({ where: { schoolId: c.school } })).toBe(0);
  });
  it("a refused form is answered with a sentence and its box, and a good one is saved", async () => {
    expect(await save({ name: "" })).toMatchObject({ ok: false, field: "name" });
    expect(await save({ warrantyUntilKey: "2026-06-10" })).toMatchObject({ ok: true });
    expect(await save({})).toMatchObject({ ok: false });
  });
});

describe("before the report is set up", () => {
  it("REP-4: no box is drawn that cannot be saved, and the page says who opens them", async () => {
    const head = part(await pageOf("civilHead", { year: String(YEAR), programmeId: c.civ }), "nba-figures");
    expect(head).not.toContain('name="figure|');
    expect(words(head)).toContain("Figures can be typed once this year's report is set up. The quality coordinator sets it up.");
    expect(words(part(await pageOf("iqac", { year: String(YEAR), programmeId: c.civ }), "nba-figures"))).toContain("Save the set-up of this year's report first.");
    const lines = (await nbaInsights(await as("civilHead"), { programmeId: c.civ, year: YEAR })).missing!;
    expect(lines.find((m) => m.text.startsWith("Appeared ("))).toEqual({ text: expect.stringContaining("the report of this year is not set up yet"), href: null });
  });
  it("REP-15: a paper asked for with no course names the course", async () => {
    await expect((async () => generateFiling(await as("iqac"), { kind: "NBA_SAR", year: YEAR, cycleId: null }))()).rejects.toMatchObject({ key: "councilFilings.refuseCourse", field: "programmeId" });
  });
});

describe("the set-up", () => {
  it("REP-2: the report's own course is always ticked and cannot be taken off", async () => {
    const { saveNbaSetUpAction } = await actions();
    await setUp(c.auto, { engineeringProgrammeIds: [c.auto, c.be] });
    const html = await pageOf("iqac", { year: String(YEAR), programmeId: c.auto });
    const form = [...html.matchAll(/<form\b[^>]*>(.*?)<\/form>/gs)].map((m) => m[1]!).find((f) => f.includes("was.engineeringProgrammeIds"))!;
    expect(form).toMatch(new RegExp(`<input[^>]*type="hidden"[^>]*name="engineeringProgrammeIds"[^>]*value="${c.auto}"`));
    expect(form).not.toMatch(new RegExp(`<input[^>]*type="checkbox"[^>]*name="engineeringProgrammeIds"[^>]*value="${c.auto}"`));
    expect(words(form)).toContain("Always counted: this is the course the report is of.");
    expect(await saveNbaSetUpAction({ ok: false }, formOf(html, "was.engineeringProgrammeIds", {}))).toMatchObject({ ok: false, message: t("nbaReport.page.nothingChanged") });
  });
  it("REP-16: a first session of a year that cannot be is refused with the years that can", async () => {
    const { saveNbaSetUpAction } = await actions();
    const html = await pageOf("iqac", { year: String(YEAR), programmeId: c.auto });
    for (const year of ["1998", "2030", "20x1"]) expect(await saveNbaSetUpAction({ ok: false }, formOf(html, "was.engineeringProgrammeIds", { [`first.${c.auto}`]: year })), year).toMatchObject({ ok: false, field: `first.${c.auto}`, message: "Type the year in which the first session began: 2000 at the earliest and 2024 at the latest." });
    await expect(setUp(c.auto, { firstSessions: [{ programmeId: c.auto, year: 2025 }] })).rejects.toMatchObject({ key: "nbaReport.refuseFirstYear" });
  });
});

describe("the figures the college types", () => {
  it("REP-3: a part of more than its whole is refused at its box, with both numbers", async () => {
    const { saveNbaFiguresAction } = await actions();
    await setUp(c.auto);
    await typed([batch("FIRST_YEAR_ENTRANTS", 2020, 100), batch("SUPERNUMERARY_ENTRANTS", 2020, 6)]);
    const moved = batch("MOVED_OUT", 2020, 500);
    const html = await pageOf("head", { year: String(YEAR), programmeId: c.auto });
    await as("head");
    expect(await saveNbaFiguresAction({ ok: false }, formOf(html, box(moved), { [box(moved)]: "500" }))).toMatchObject({
      ok: false,
      field: box(moved),
      message: "Moved out in the first year, batch that entered in 2020-21: 500. This cannot be more than First-year entrants on approved seats + First-year entrants above the approved seats: 106.",
    });
    expect(await typed([batch("MOVED_OUT", 2020, 106)])).toBeTruthy();
    // The whole is held to its parts as well.
    await expect(typed([batch("FIRST_YEAR_ENTRANTS", 2020, 50)])).rejects.toMatchObject({ key: "nbaReport.refusePart", field: "figures.0", vars: { value: 106, most: 56 } });
  });
  it("REP-3: parts are held together, and each item's results and each year's teachers by themselves", async () => {
    await setUp(c.auto);
    const f = (item: string, figure: string, year: number, value: number) => ({ item, figure, year, value }) as Figure;
    await expect(typed([f("4.3", "APPEARED", 2022, 40), f("4.3", "WENT_ON", 2022, 41)])).rejects.toMatchObject({ field: "figures.1", vars: { value: 41, most: 40 } });
    await expect(typed([f("4.6", "FINAL_YEAR_STUDENTS", 2019, 50), f("4.6", "PLACED", 2019, 30), f("4.6", "HIGHER_STUDY", 2019, 30)])).rejects.toMatchObject({ field: "figures.1", vars: { value: 60, most: 50 } });
    await expect(typed([f("5.1", "TEACHERS", 2022, 10), f("5.3", "PROFESSORS", 2022, 4), f("5.3", "ASSISTANT_PROFESSORS", 2022, 9)])).rejects.toMatchObject({ field: "figures.1", vars: { value: 13, most: 10 } });
    // As many went on as appeared, and a student of an earlier batch may sit in the final year.
    expect(await typed([f("4.3", "APPEARED", 2022, 40), f("4.3", "WENT_ON", 2022, 40), f("4.6", "FINAL_YEAR_STUDENTS", 2020, 200)])).toBeTruthy();
  });
  it("REP-3: a number that stood wrong before holds back no other figure", async () => {
    await setUp(c.auto);
    const of = { schoolId_year_scopeKey: { schoolId: c.school, year: YEAR, scopeKey: c.auto } };
    const before = await db.nbaReport.findUniqueOrThrow({ where: of, select: { figuresJson: true } });
    const wrong = [{ item: "4.4", figure: "APPEARED", year: 2021, value: 5 }, { item: "4.4", figure: "WENT_ON", year: 2021, value: 9 }];
    await db.nbaReport.update({ where: of, data: { figuresJson: JSON.stringify([...(JSON.parse(before.figuresJson) as { item: string }[]).filter((x) => x.item !== "4.4"), ...wrong]) } });
    expect(await typed([{ item: "5.4", figure: "VISITING_HOURS", year: 2023, value: 60 } as Figure])).toBeTruthy();
    await expect(typed([{ item: "4.4", figure: "WENT_ON", year: 2021, value: 8 } as Figure])).rejects.toMatchObject({ key: "nbaReport.refusePart" });
    expect(await typed([{ item: "4.4", figure: "WENT_ON", year: 2021, value: 5 } as Figure])).toBeTruthy();
    // Nor one that is a part of the same whole: 500 moved out stood here, and the certificates typed beside it are right.
    const batchOf2018 = [["FIRST_YEAR_ENTRANTS", 90], ["SUPERNUMERARY_ENTRANTS", 6], ["MOVED_OUT", 500]].map(([figure, value]) => ({ item: "4.1", figure, year: 2018, value })).concat([["LATERAL_ENTRANTS", 10], ["MULTIPLE_ENTRANTS", 0]].map(([figure, value]) => ({ item: "4.2", figure, year: 2018, value })));
    const now = await db.nbaReport.findUniqueOrThrow({ where: of, select: { figuresJson: true } });
    await db.nbaReport.update({ where: of, data: { figuresJson: JSON.stringify([...(JSON.parse(now.figuresJson) as { year: number; item: string }[]).filter((x) => !(x.year === 2018 && ["4.1", "4.2"].includes(x.item))), ...batchOf2018]) } });
    expect(await typed([{ item: "4.2", figure: "LEFT_WITH_CERTIFICATE", year: 2018, value: 2 } as Figure])).toBeTruthy();
    await expect(typed([batch("MOVED_OUT", 2018, 97)])).rejects.toMatchObject({ field: "figures.0", vars: { value: 97, most: 96 } });
    expect(await typed([batch("MOVED_OUT", 2018, 4), { item: "4.2", figure: "GRADUATED_IN_TIME", year: 2018, value: 100 } as Figure])).toBeTruthy();
    await expect(typed([{ item: "4.2", figure: "GRADUATED_IN_TIME", year: 2018, value: 101 } as Figure])).rejects.toMatchObject({ vars: { value: 107, most: 106 } });
  });
  it("REP-14: a box stands under an item that reads its year", async () => {
    await setUp(c.auto);
    const html = part(await pageOf("iqac", { year: String(YEAR), programmeId: c.auto }), "nba-figures");
    const under = (name: string) => [...html.slice(0, html.indexOf(`name="${name}"`)).matchAll(/>Item (\d\.\d)</g)].at(-1)?.[1];
    // 4.1 counts the three batches from 2022-23; the finished batches are read by 4.2.
    expect(under(box({ item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2023 }))).toBe("4.1");
    expect(under(box({ item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2019 }))).toBe("4.2");
    // The paper puts it there too.
    await typed([batch("FIRST_YEAR_ENTRANTS", 2019, 58), batch("SUPERNUMERARY_ENTRANTS", 2022, 3)]);
    const { nbaPaperOf, keepNba } = await import("@/lib/nba-paper");
    const { document } = nbaPaperOf((await keepNba(c.school, c.auto, YEAR)).kept);
    const rows = document.sections.find((x) => x.heading === "Figures typed by the college")!.table!.rows;
    const itemOf = (of: string) => String(rows.find((r) => String(r[1]).startsWith("First-year entrants") && String(r[2]).includes(of))![0]).slice(0, 3);
    expect([itemOf("2019-20"), itemOf("2022-23")]).toEqual(["4.2", "4.1"]);
  });
  it("REP-22: the teachers of the first year are the college's, and only the coordinator is sent to them", async () => {
    await setUp(c.auto);
    const line = async (who: string) => (await nbaInsights(await as(who), { programmeId: c.auto, year: YEAR })).missing!.find((m) => m.text.startsWith("First-year teachers of science"))!;
    const said = "First-year teachers of science, humanities and management (the whole college, 2024-25, 2023-24, 2022-23) is not recorded. The quality coordinator types it in the college's part of the report. Items waiting: 9.1.";
    expect(await line("head")).toEqual({ text: said, href: null });
    expect(await line("iqac")).toEqual({ text: said, href: `/iqac/documents/nba?year=${YEAR}&programmeId=${NBA_COLLEGE_SCOPE}` });
  });
  it("REP-12: what was typed in the report is among what was done last", async () => {
    await setUp(c.auto);
    await typed([{ item: "5.4", figure: "VISITING_HOURS", year: 2022, value: 55 } as Figure]);
    for (const who of ["iqac", "head"]) {
      const { lastDone } = await nbaInsights(await as(who), { programmeId: c.auto, year: YEAR });
      expect(lastDone.map((d) => [d.action, d.cta]), who).toContainEqual(["iqac.nbaReport.figures", "NBA_WORKSHEET"]);
    }
  });
});

describe("the paper and who is told of it", () => {
  const notices_ = async (who: string) => db.notification.findMany({ where: { userId: P[who]!.user }, orderBy: { createdAt: "desc" } });
  const read = (n: { title: string; body: string }) => `${n.title} ${n.body}`;
  it("REP-7, REP-8: the notices name the paper in words, and the head reads why it was returned", async () => {
    await setUp(c.auto);
    await generateFiling(await as("iqac"), { kind: "NBA_SAR", year: YEAR, cycleId: null, programmeId: c.auto });
    const { id: paper } = await db.collegeFiling.findFirstOrThrow({ where: { schoolId: c.school, nbaReport: { programmeId: c.auto } }, select: { id: true } });
    await submitFiling(await as("iqac"), paper);
    const asked = read((await notices_("principal"))[0]!);
    expect(asked).toContain(`NBA self-assessment report, BEAUTO ZZ BEAUTO, 2024-25`);
    expect(asked).not.toMatch(/NBA_SAR|NAAC|@word/);
    expect(words(await signing())).toContain("Your note (a return needs one)");
    await signOffFiling(await as("principal"), paper, { decision: "RETURN", note: "ZZ check the entrants of 2020" });
    expect(read((await notices_("iqac"))[0]!)).not.toMatch(/NBA_SAR|@word/);
    for (const who of ["head", "iqac"]) expect(words(await pageOf(who, { year: String(YEAR), programmeId: c.auto })), who).toContain("ZZ check the entrants of 2020");
  });
  it("REP-7: a word in a notice is said in the reader's language", () => {
    const vars = { paper: "@word:iqac.filingKind.NBA_SAR", year: "2024-25" };
    for (const locale of ["en", "hi", "mr"] as const) expect(notices.localiseVars(vars, locale)).toEqual({ paper: translator(locale)("iqac.filingKind.NBA_SAR"), year: "2024-25" });
  });
  /** The paper of a course nothing is typed for. */
  const paperOfBe = async () => {
    await setUp(c.be);
    await generateFiling(await as("iqac"), { kind: "NBA_SAR", year: YEAR, cycleId: null, programmeId: c.be });
    const { body } = await db.collegeFiling.findFirstOrThrow({ where: { schoolId: c.school, nbaReport: { programmeId: c.be } }, select: { body: true } });
    const doc = JSON.parse(body) as FilingDocument & { sections: { leads?: number[] }[] };
    return { doc, batches: doc.sections.find((x) => x.paragraphs?.some((p) => p.startsWith("A batch is named by the year")))! };
  };
  it("REP-9: a figure the report does not ask of a batch is a dash, and one asked for and missing is said to be missing", async () => {
    const { batches } = await paperOfBe();
    // 2024-25's batch has not finished, so how many graduated is not asked.
    expect(batches.table!.rows.find((r) => r[0] === "2024-25")!.at(-1)).toBe("–");
    expect(batches.table!.rows.find((r) => r[0] === "2019-20")!.at(-1)).toBe("Not on record");
  });
  it("REP-10: the note says which figures are read as none where nothing is stated", async () => {
    expect((await paperOfBe()).batches.paragraphs![0]).toContain("where nothing is stated, none are taken off");
  });
  it("REP-32: each mark heads the lines that work it out, and the file can still be drawn", async () => {
    const { doc } = await paperOfBe();
    const workings = doc.sections.find((x) => x.heading === "How the marks are worked out")!;
    expect(workings.leads?.length ?? 0).toBeGreaterThan(5);
    for (const i of workings.leads!) expect(workings.paragraphs![i]).toMatch(/^\d\.\d.*: (.* \/ \d+|.*open.*)$/i);
    const pdf = await renderFilingPdf(doc);
    expect(Buffer.from(pdf).subarray(0, 5).toString()).toBe("%PDF-");
  });
  it("wherever a table falls on the page, its heading and head row are not left alone at the foot of it", async () => {
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const line = (i: number): [string, string] => [`Line ${i}`, "as entered"];
    let turned = 0;
    for (let lines = 26; lines <= 46; lines += 1) {
      const doc: FilingDocument = { title: "ZZ paper", subtitle: "2026-27", school: "ZZ College", footer: "ZZ", sections: [{ heading: "Before it", rows: Array.from({ length: lines }, (_, i) => line(i)) }, { heading: "Seats by year", table: { head: ["Year", "Seats"], rows: [["2025-26", "FIRSTROW"], ["2026-27", "60"]] } }] };
      const pdf = await getDocument({ data: new Uint8Array(await renderFilingPdf(doc)), verbosity: 0 }).promise;
      const pages = await Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => (await (await pdf.getPage(i + 1)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" ")));
      const at = pages.findIndex((p) => p.includes("Seats by year"));
      expect(pages[at], `${lines} lines before it`).toContain("FIRSTROW");
      if (at === 1) turned += 1;
    }
    // The run covers tables that begin on the first page and tables that begin on the second.
    expect(turned).toBeGreaterThan(2);
    expect(turned).toBeLessThan(19);
  }, 120_000);
  it("the advice on NBA's marks names the first year's teachers as the report does, in the three languages", () => {
    for (const locale of ["en", "hi", "mr"] as const) {
      const words = translator(locale)("insights.nbaNew.step.FIRST_YEAR_TEACHERS" as TranslationKey);
      const name = translator(locale)("nbaReport.figure.FIRST_YEAR_SCIENCE_TEACHERS" as TranslationKey);
      expect(words.toLowerCase(), locale).toContain(name.toLowerCase());
    }
  });
});

describe("the NAAC metrics by name (REP-6, REP-25)", () => {
  it("every metric of every list has a short name in the three languages", async () => {
    const { metricName } = await import("@/lib/naac-names");
    for (const locale of ["en", "hi", "mr"] as const)
      for (const list of LISTS)
        for (const m of NAAC_FRAMEWORKS[list].metrics) {
          const name = metricName(translator(locale), list, m.code);
          expect(name && !name.startsWith("iqac."), `${locale} ${list} ${m.code} ${m.text}`).toBe(true);
          expect(name!.length, `${locale} ${list} ${m.code}`).toBeLessThan(75);
        }
  });
  it("a step names its metric beside its number, and a filing its figures", async () => {
    const said = naacInsightsFor(t, frameworkOf("AFFILIATED_UG"), { facts: {}, ql: {} });
    for (const r of [...said.ranked, ...said.qualitative]) expect(r.sentence, r.code).toContain(`${r.code} ${(await import("@/lib/naac-names")).metricName(t, "AFFILIATED_UG", r.code)}`);
    await generateFiling(await as("iqac"), { kind: "AQAR", year: YEAR, cycleId: null });
    const item = collegeFilingsSchema.parse(await listFilings(await as("iqac"))).items.find((x) => x.kind === "AQAR")!;
    expect(item.figureNames!["2.1.1"]).toBe(`2.1.1 ${(await import("@/lib/aqar-form")).AQAR_FORMS.AFFILIATED_UG.find((x) => x.code === "2.1.1")!.text} (%)`);
    for (const kind of ["AICTE_DISCLOSURE", "NIRF", "AISHE", "IIQA", "AFFILIATION_RETURN"] as const) await generateFiling(await as("iqac"), { kind, year: YEAR, cycleId: null });
    for (const f of collegeFilingsSchema.parse(await listFilings(await as("iqac"))).items) expect(Object.keys(f.figures).filter((k) => !f.figureNames![k]), f.kind).toEqual([]);
  });
});

describe("words a reader stands on", () => {
  it("REP-17: students with no way of entry are told apart, one and many", () => {
    expect(t("nbaReport.missEntry", { students: 3 })).toBe("For 3 students the way of entry is not on record. They are counted as first-year entrants.");
    expect(t("nbaReport.missEntryOneLater")).toContain("so the student is counted there");
  });
  it("REP-13, REP-21: one name for a figure, and one word for an item in Hindi and in Marathi", async () => {
    const { EN, HI, MR } = { EN: (await import("@edulink/i18n/en")) as object, HI: (await import("@edulink/i18n/hi")) as object, MR: (await import("@edulink/i18n/mr")) as object };
    const block = (m: object) => Object.values(m).find((x) => (x as { insights?: object })?.insights) as { insights: { nbaNew: object }; nbaReport: object };
    expect(Object.keys(block(EN).insights.nbaNew)).not.toContain("figure");
    expect(JSON.stringify([block(HI).insights.nbaNew, block(HI).nbaReport])).not.toMatch(/मदें|खुली मद/);
    expect(JSON.stringify([block(MR).insights.nbaNew, block(MR).nbaReport])).not.toMatch(/मुद्द/);
  });
  it("REP-20: a reader who cannot change the placement settings is told who can", async () => {
    await as("iqac");
    const html = words(await drawn(await AnalyticsPage({ searchParams: Promise.resolve({}) } as never)));
    expect(html).toContain("The placement cell can allow them in its settings.");
    expect(html).not.toContain(t("risksWeb.placementDefGenderOff"));
  });
  it("REP-23: a single open item is said as one", () => {
    expect(t("nbaReport.page.openWorthOne" as TranslationKey, { marks: 10 })).toBe("The open item is in no total. It could still bring 10 marks.");
  });
});
