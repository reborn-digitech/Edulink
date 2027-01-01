/**
 * WHAT THE RETURNS AND THE LIBRARY COUNT (29 December 2026): the points the readers of the joined second wave found, each
 * with the reader's own example. ZZ colleges of this suite's own, removed at the end by their ids.
 *
 *  the cells      a committee whose members had all left before the year is no Yes in the national survey, by the rule the
 *                 yearly report has; the day the quality cell was set up is one day on both papers, or the pages say so
 *  the library    titles, volumes and periodicals are one number on the year's page, the stock, the reports and a return
 *  the batches    an e-resource's people, fifty to a file: somebody leaving between two files leaves nobody out
 *  the mornings   a college at which a job breaks off keeps no other college from its reminders
 *  the terms      no word of a term that ends where the next one, or whoever follows, is entered already
 */
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import { inspect } from "node:util";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToPipeableStream } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { aqarSaveSchema, aqarViewSchema, committeeChangeSchema, committeesSchema, FILING_TEXT, libraryRegisterQuerySchema, libraryTableSchema } from "@edulink/contracts";
import { aisheSurvey } from "@/lib/aishe-answers";
import { saveYearlyReport, yearlyReport } from "@/lib/aqar-part-a";
import { remindCases } from "@/lib/cases/reminders";
import { libraryTableFor } from "@/lib/college-campus";
import { councilDocument } from "@/lib/council-filings";
import { translator } from "@/lib/i18n/dictionary";
import { changeCommittee, listCommittees } from "@/lib/iqac";
import { buildFiling, type FilingDocument } from "@/lib/iqac-filings";
import { runJob, type JobName } from "@/lib/jobs";
import { libraryReports, stockTakeAction } from "@/lib/library";
import { libraryRegister, libraryRegisterFile, libraryStock } from "@/lib/library-register";
import { eResourceUsersFile } from "@/lib/library-eresource-users";
import type { ActiveContext } from "@/lib/session";
import { ToastProvider } from "@/components/ui/toast";

const who = vi.hoisted(() => ({ ctx: null as unknown, broken: "" }));
const fails = (schoolId: unknown) => { if (who.broken && schoolId === who.broken) throw new RangeError("ZZ words of a row"); };
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }) }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<typeof import("@/lib/i18n")>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/lib/i18n/server", async (original) => ({ ...(await original<typeof import("@/lib/i18n/server")>()), getT: async () => translator("en"), getLocale: async () => "en" }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<typeof import("@/lib/tenancy")>()), requireRole: async () => who.ctx, requireUser: async () => who.ctx, requireApiUser: async () => who.ctx }));
// One college fails wherever a job asks for its modules or writes its log.
vi.mock("@/lib/modules", async (original) => { const real = await original<typeof import("@/lib/modules")>(); return { ...real, isModuleOn: async (schoolId: string, module: never) => { fails(schoolId); return real.isModuleOn(schoolId, module); } }; });
vi.mock("@/lib/audit", async (original) => { const real = await original<typeof import("@/lib/audit")>(); return { ...real, audit: async (entry: { schoolId?: string | null }, ...rest: never[]) => { fails(entry.schoolId); return real.audit(entry as never, ...rest); } }; });
vi.stubGlobal("React", React);

const db = new PrismaClient();
const L = FILING_TEXT.yearly;
const S = randomUUID().slice(0, 8);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const schools: string[] = [];
const users: string[] = [];
type College = { id: string; people: Record<string, ActiveContext> };

async function person(schoolId: string, name: string, role: string, more: Record<string, unknown> = {}): Promise<ActiveContext> {
  const user = (await db.user.create({ data: { name: `ZZ ${name}`, email: `zz-gapmend3returns-${users.length}-${S}@test.invalid`, prefs: "{}", isMinor: false, birthdate: new Date("1985-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(user);
  const membershipId = (await db.membership.create({ data: { userId: user, schoolId, role, status: "ACTIVE", ...more }, select: { id: true } })).id;
  return { sessionId: "zz", membershipId, schoolId, role, user: { id: user, name: `ZZ ${name}`, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { locale: "en" } } } as unknown as ActiveContext;
}
async function college(key: string, streams: string[] = ["ENGINEERING"], modules = ["ACADEMICS", "IQAC", "EXAMS", "LIBRARY"]): Promise<College> {
  const { id } = await db.school.create({ data: { name: `ZZ Gap mend3 returns ${key} ${S}`, slug: `zz-gap-mend3-returns-${key}-${S}`, code: `ZM3${key.slice(0, 3).toUpperCase()}${S.toUpperCase()}`, contactEmail: `zz-gap-mend3-returns-${key}-${S}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", streamsJson: JSON.stringify(streams), isTestFixture: true }, select: { id: true } });
  schools.push(id);
  await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: id, module })) });
  const people: Record<string, ActiveContext> = {};
  for (const role of ["ADMIN", "PRINCIPAL", "IQAC", "LIBRARIAN", "FACULTY", "EXAM_CONTROLLER"]) people[role] = await person(id, `${key} ${role}`, role);
  return { id, people };
}
async function draw(node: React.ReactNode): Promise<string> {
  let out = "";
  await new Promise<void>((resolve, reject) => {
    const sink = new Writable({ write(chunk, _, done) { out += String(chunk); done(); } });
    sink.on("finish", resolve);
    const stream = renderToPipeableStream(React.createElement(ToastProvider, null, node), { onAllReady: () => stream.pipe(sink), onError: reject });
  });
  return out.replaceAll("&#x27;", "'").replaceAll("<!-- -->", "");
}
const page = async (path: string, ctx: ActiveContext, searchParams: object = {}, params: object = {}) => {
  who.ctx = ctx;
  const { default: Page } = (await import(path)) as { default: (p: never) => Promise<React.ReactNode> };
  return draw(await Page({ searchParams: Promise.resolve(searchParams), params: Promise.resolve(params) } as never));
};

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T06:00:00.000Z") }); });
beforeEach(() => { who.broken = ""; vi.setSystemTime(new Date("2026-12-24T06:00:00.000Z")); });
afterAll(async () => {
  vi.useRealTimers();
  if (users.length) await db.notification.deleteMany({ where: { userId: { in: users } } });
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("the cells of the national survey and of the yearly report", () => {
  let c: College;
  const committee = async (kind: string, orderedOn: string | null, members: Record<string, unknown>[] = [], more: Record<string, unknown> = {}) => {
    const { id } = await db.committee.create({ data: { schoolId: c.id, kind, name: `ZZ ${kind}`, orderedOn, createdAt: new Date("2019-06-01T06:00:00Z"), ...more }, select: { id: true } });
    await db.committeeMember.createMany({ data: members.map((m, i) => ({ schoolId: c.id, committeeId: id, name: `ZZ ${kind} ${i}`, joinedOn: "2019-06-10", ...m })) });
    return id;
  };
  const cells = async (year: number) => {
    const b = (await aisheSurvey(c.people.ADMIN!, year)).blocks.find((x) => x.code === "CELLS")!;
    return { yes: b.lines.filter((l) => l.value === "Yes").map((l) => l.fact || l.field), day: b.lines.find((l) => l.fact === FILING_TEXT.surveyCellDay)?.value, missing: b.missing.map((m) => m.text) };
  };
  const partA = async (year = 2025) => {
    const doc = JSON.parse((await buildFiling(c.id, "AQAR", year, null)).body) as FilingDocument;
    return { established: doc.sections.find((s) => s.heading === L.partA)!.rows!.find(([l]) => l === L.established)![1], members: doc.sections.find((s) => s.heading === L.composition)!.table?.rows.map((r) => r[0]) ?? [] };
  };
  beforeAll(async () => { c = await college("cells"); }, 120_000);
  beforeEach(async () => {
    await db.collegeFiling.deleteMany({ where: { schoolId: c.id } });
    await db.filingWorksheet.deleteMany({ where: { schoolId: c.id } });
    await db.committee.deleteMany({ where: { schoolId: c.id } });
  });

  it("a cell whose members had all left in 2020 is no Yes in 2025-26 nor in 2022-23, and is Yes in the year they sat", async () => {
    const left = { leftAt: new Date("2020-05-01T06:00:00Z") };
    for (const kind of ["ICC", "ANTI_RAGGING", "IQAC"]) await committee(kind, "2019-06-01", [left]);
    // The seat whose term ran out, and the one of an account that has left the college, sit no longer either.
    await committee("GRIEVANCE", "2019-06-01", [{ termEndsOn: "2021-05-31" }]);
    const gone = await person(c.id, "gone", "FACULTY", { status: "LEFT", leftAt: new Date("2020-05-01T06:00:00Z") });
    await committee("EQUAL_OPPORTUNITY", "2019-06-01", [{ membershipId: gone.membershipId }]);
    for (const year of [2025, 2022]) {
      expect((await cells(year)).yes, String(year)).toEqual([]);
      expect((await partA(year)).members, String(year)).toEqual([]);
    }
    expect((await cells(2019)).yes).toHaveLength(5);
    await db.filingWorksheet.deleteMany({ where: { schoolId: c.id } });
    const { saveAisheAnswers } = await import("@/lib/aishe-answers");
    await saveAisheAnswers(c.people.ADMIN!, { year: 2025, policy: { harassmentCell: "YES" } } as never);
    expect((await cells(2025)).missing).toContain("You answered Yes, but the committees page has no such committee with members who sat in this year. The office adds it there, or writes the first day of a member who has sat longer.");
  }, 120_000);

  it("who sat up to the first day of the year counts, who came after its last does not, and an old list of names still does", async () => {
    await committee("ICC", "2019-06-01", [{ termEndsOn: "2025-06-01" }]);
    await committee("ANTI_RAGGING", "2019-06-01", [{ termEndsOn: "2025-05-31" }]);
    await committee("GRIEVANCE", "2019-06-01", [{ joinedOn: "2026-06-01" }]);
    // Left at two in the morning of 1 June 2025 by the college's own clock, which is still 31 May in London.
    await committee("IQAC", "2019-06-01", [{ leftAt: new Date("2025-05-31T20:30:00Z") }]);
    await committee("EQUAL_OPPORTUNITY", "2019-06-01", [], { membersJson: JSON.stringify([{ name: "ZZ Old", role: "Chair", membershipId: null }]) });
    expect((await cells(2025)).yes).toEqual(["Is there an equal opportunity cell?", "Is there a cell against sexual harassment?", "Is there an internal quality assurance cell?"]);
    expect((await partA()).members).toEqual(["ZZ IQAC 0"]);
  }, 120_000);

  it("the day the quality cell was set up is one on both papers: the order's where nothing is typed, and the typed one where the report has it", async () => {
    const id = await committee("IQAC", "2024-06-10", [{}]);
    expect([(await cells(2025)).day, (await partA()).established]).toEqual(["10 June 2024", "10 June 2024"]);
    expect(aqarViewSchema.parse(await yearlyReport(c.people.IQAC!, 2025)).orderedOn).toBe("2024-06-10");
    expect(await page("@/app/(app)/iqac/documents/yearly/page", c.people.ADMIN!, { year: "2025" })).toContain("Nothing is typed here, so the report prints 10 Jun 2024, the day of the order on the committees page.");

    await saveYearlyReport(c.people.ADMIN!, aqarSaveSchema.parse({ year: 2025, partA: { establishedOn: "2015-01-01" } }));
    expect([(await cells(2025)).day, (await partA()).established]).toEqual(["1 January 2015", "1 January 2015"]);
    // Another year's report has nothing typed.
    expect([(await cells(2024)).day, (await partA(2024)).established]).toEqual(["10 June 2024", "10 June 2024"]);
    expect(await page("@/app/(app)/iqac/documents/yearly/page", c.people.ADMIN!, { year: "2025" })).toContain("The committees page has 10 Jun 2024 as the day of the order. This report and the national survey print the day typed here.");

    // The same day on both, and nothing is said; the order's day not written, the survey prints the typed one.
    await db.committee.update({ where: { id }, data: { orderedOn: "2015-01-01" } });
    expect((await cells(2025)).missing.some((m) => m.includes("quality cell"))).toBe(false);
    await db.committee.update({ where: { id }, data: { orderedOn: null } });
    expect(await cells(2025)).toMatchObject({ day: "1 January 2015", missing: [expect.stringMatching(/^Questions not answered/)] });
  }, 120_000);

  it("the order's day stays while a report that prints it is with the principal, and is free where the report has a day of its own", async () => {
    const id = await committee("IQAC", "2024-06-10", [{}]);
    const change = (orderedOn: string) => changeCommittee(c.people.ADMIN!, id, committeeChangeSchema.parse({ name: "ZZ IQAC", orderedOn }));
    const send = async () => db.collegeFiling.create({ data: { schoolId: c.id, kind: "AQAR", year: 2025, format: "PDF", body: (await buildFiling(c.id, "AQAR", 2025, null)).body, hash: "zz", status: "AWAITING_SIGNOFF", generatedAt: new Date("2026-12-20T06:00:00Z") } });
    await send();
    await expect(change("2015-01-01")).rejects.toMatchObject({ key: "iqac.refuseOrderDayHeld", status: 409, vars: { year: "2025-26" } });
    // The name alone is no part of the report.
    await changeCommittee(c.people.ADMIN!, id, committeeChangeSchema.parse({ name: "ZZ Quality", orderedOn: "2024-06-10" }));
    await db.filingWorksheet.create({ data: { schoolId: c.id, kind: "AQAR_PART_A", year: 2025, itemsJson: JSON.stringify({ partA: { establishedOn: "2014-01-01" }, answers: {} }) } as never });
    await change("2015-01-01");
    expect((await db.committee.findUniqueOrThrow({ where: { id } })).orderedOn).toBe("2015-01-01");
  }, 120_000);

  it("a report filed while no day was written holds none: the order's day can be entered, and a slip in it put right", async () => {
    const id = await committee("IQAC", null, [{}]);
    await db.collegeFiling.create({ data: { schoolId: c.id, kind: "AQAR", year: 2024, format: "PDF", body: (await buildFiling(c.id, "AQAR", 2024, null)).body, hash: "zz", status: "FILED", generatedAt: new Date("2025-12-20T06:00:00Z") } });
    for (const orderedOn of ["2019-07-11", "2019-07-01"]) await changeCommittee(c.people.ADMIN!, id, committeeChangeSchema.parse({ name: "ZZ IQAC", orderedOn }));
    expect([(await cells(2025)).day, (await partA()).established]).toEqual(["1 July 2019", "1 July 2019"]);
  }, 120_000);

  it("an order after the year's end, by which a standing cell was made anew, is not printed as the day it was set up", async () => {
    await committee("IQAC", "2026-07-10", [{}]);
    expect([(await cells(2025)).day, (await partA()).established]).toEqual([FILING_TEXT.notRecorded, FILING_TEXT.notRecorded]);
    expect((await cells(2025)).missing.some((m) => m.startsWith("The day the quality cell was established is not recorded, or"))).toBe(true);
    expect([(await cells(2026)).day, (await partA(2026)).established]).toEqual(["10 July 2026", "10 July 2026"]);
  }, 120_000);
});

describe("one number for one word in the library", () => {
  it("a book, a withdrawn one, a thesis, bound volumes, a journal that ended and one still taken read the same on every page and in the law council's return", async () => {
    const c = await college("library", ["LAW"]);
    const title = async (name: string, category: string, statuses: string[], more: Record<string, unknown> = {}) => {
      const { id } = await db.libraryTitle.create({ data: { schoolId: c.id, title: `ZZ ${name}`, category, ...more }, select: { id: true } });
      if (statuses.length) await db.libraryCopy.createMany({ data: statuses.map((status, i) => ({ schoolId: c.id, titleId: id, accession: `${name}-${i}`, status })) });
    };
    await title("Contracts", "GENERAL", ["AVAILABLE", "ISSUED"]);
    await title("Withdrawn", "GENERAL", ["WITHDRAWN"]);
    await title("Thesis", "THESIS", ["AVAILABLE"]);
    await title("Bound", "BOUND_VOLUME", ["AVAILABLE", "REPAIR", "LOST"]);
    await title("Ended", "PERIODICAL", ["AVAILABLE"], { subscriptionUntil: "2022-12-31" });
    await title("Taken", "PERIODICAL", []);
    const desk = c.people.LIBRARIAN!;
    const table = libraryTableSchema.parse(await libraryTableFor(desk));
    const stock = await libraryStock(desk);
    const reports = (await libraryReports(desk)).totals;
    const paper = await councilDocument(c.id, "BCI_RETURN", 2026, null, { snapshot: "live" });
    const figures = paper.figures as Record<string, number>;
    expect({ year: [table.titles, table.copies, table.periodicals], stock: [stock.college.titles.held, stock.college.volumes.held, stock.college.journals.held], reports: [reports.titles, reports.copies], law: [figures.titles ?? figures.collegeTitles, figures.volumes ?? figures.collegeVolumes] }).toEqual({ year: [1, 2, 1], stock: [1, 2, 1], reports: [1, 2], law: [1, 2] });
    expect(table.kept).toMatchObject({ titles: 1, copies: 2, periodicals: 1, theses: 1, boundVolumes: 2 });
    // The return says what its totals hold, and keeps a line for the others.
    const library = paper.document.sections.find((s) => s.paragraphs?.includes(FILING_TEXT.libraryBooksNote))!;
    expect(library.table!.rows).toEqual([["BOUND VOLUME", 1, 2], ["GENERAL", 1, 2], ["PERIODICAL", 1, 0], ["THESIS", 1, 1]]);
    for (const path of ["@/app/(app)/library/college/page", "@/app/(app)/admin/college-campus/page"]) {
      const words = (await page(path, c.people.ADMIN!)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      for (const said of ["Titles 1 2 volumes", "Periodicals 1 Those whose subscription runs today", "Theses and dissertations 1", "Bound volumes of journals 2"]) expect(words, path).toContain(said);
    }
  }, 120_000);
});

describe("fifty people of an e-resource to a file", () => {
  it("one of the first fifty leaves between two files, and everybody still here is in one of them", async () => {
    const c = await college("batches");
    const uid = (i: number) => `zm3${S}u${i}`;
    await db.user.createMany({ data: range(60).map((i) => ({ id: uid(i), name: `ZZ Reader ${i + 1}`, email: `zz-gapmend3returns-reader-${i}-${S}@test.invalid`, prefs: "{}", isMinor: false })) });
    users.push(...range(60).map(uid));
    await db.membership.createMany({ data: range(60).map((i) => ({ id: `${uid(i)}m`, userId: uid(i), schoolId: c.id, role: "STUDENT", status: "ACTIVE", studentCode: `ZM${i}${S}` })) });
    const { id } = await db.libraryEResource.create({ data: { schoolId: c.id, name: "ZZ N-LIST", nameKey: "zz n-list", url: "https://nlist.example.test/", kind: "DATABASE", usersJson: JSON.stringify(range(60).map((i) => ({ membershipId: `${uid(i)}m`, givenOn: "2026-07-01" }))) } as never, select: { id: true } });
    const names = async (batch?: number) => [...(await eResourceUsersFile(c.people.LIBRARIAN!, id, batch)).csv.matchAll(/ZZ Reader \d+/g)].map((m) => m[0]);
    const links = async () => (await page("@/app/(app)/library/e-resources/[resourceId]/page", c.people.LIBRARIAN!, {}, { resourceId: id })).match(/batch=\d+/g) ?? [];
    const first = await names(1);
    expect([first.length, (await links()).length]).toEqual([50, 2]);
    await db.membership.update({ where: { id: `${uid(4)}m` }, data: { status: "LEFT", leftAt: new Date() } });
    const second = await names(2);
    expect(range(60).map((i) => `ZZ Reader ${i + 1}`).filter((n) => !first.includes(n) && !second.includes(n)), "in neither file").toEqual([]);
    expect((await names(1)).length).toBe(49);
    expect((await names()).length).toBe(59);
    // Ten more go: forty-nine are here, the last of them still in the second file, so the page still offers both.
    await db.membership.updateMany({ where: { id: { in: range(15).slice(5).map((i) => `${uid(i)}m`) } }, data: { status: "LEFT", leftAt: new Date() } });
    expect(await links()).toEqual(["batch=1", "batch=2"]);
    expect(await names(2)).toEqual(second);
  }, 120_000);
});

describe("a college of many years", () => {
  it("the committees' page gives the newest fifty meetings, an older one whose decision is still to be done, and the rest where they are asked for", async () => {
    const c = await college("meetings");
    const { id } = await db.committee.create({ data: { schoolId: c.id, kind: "GRIEVANCE", name: "ZZ Grievance" }, select: { id: true } });
    const record = (doneOn?: string) => JSON.stringify({ decisions: [{ text: "ZZ Mend the ramp", who: "ZZ Office", ...(doneOn ? { doneOn } : {}) }] });
    await db.committeeMeeting.createMany({ data: range(60).map((i) => ({ schoolId: c.id, committeeId: id, at: new Date(Date.UTC(2015, i, 1)).toISOString().slice(0, 10), recordJson: i === 2 ? record() : i === 3 ? record("2015-06-01") : null })) });
    await db.committeeMeeting.create({ data: { schoolId: c.id, committeeId: id, at: "2010-01-01", state: "CALLED_OFF" } });
    const list = async (all?: string) => committeesSchema.parse(await listCommittees(c.people.ADMIN!, all)).items[0]!;
    const short = await list();
    expect([short.meetings.length, short.earlier, short.called?.length]).toEqual([51, 9, 1]);
    expect([short.meetings[0]!.at, short.meetings[49]!.at, short.meetings[50]!.at]).toEqual(["2019-12-01", "2015-11-01", "2015-03-01"]);
    const whole = await list(id);
    expect([whole.meetings.length, whole.earlier]).toEqual([60, undefined]);
    // Another committee's id opens nothing more, and says nothing.
    expect((await list("nobody")).meetings).toHaveLength(51);
    const said = await page("@/app/(app)/admin/committees/page", c.people.ADMIN!);
    expect(said).toContain("Earlier meetings that are not on this page: 9.");
    expect(said).toContain(`href="/admin/committees?all=${id}"`);
    expect(said).toContain("ZZ Mend the ramp");
    expect(await page("@/app/(app)/admin/committees/page", c.people.ADMIN!, { all: id })).not.toContain("Earlier meetings that are not on this page");
  }, 120_000);

  it("the accession register's pages hold the order of the numbers, under each filter, and the files the same", async () => {
    const c = await college("register");
    const { id: department } = await db.department.create({ data: { schoolId: c.id, code: "ZZL", name: "ZZ Law" }, select: { id: true } });
    const title = async (departmentId: string | null) => (await db.libraryTitle.create({ data: { schoolId: c.id, title: "ZZ Book", departmentId }, select: { id: true } })).id;
    const [law, none] = [await title(department), await title(null)];
    const wanted = ["9", "10", "2023/9", "2023/10", "2024/1", "007A", "A-9", "a-10", "A-100", "B.2.9", "B.2.11", ...range(110).map((i) => `C${i + 1}`)].sort(new Intl.Collator("en", { numeric: true, sensitivity: "base" }).compare);
    await db.libraryCopy.createMany({ data: [...wanted].reverse().map((accession, i) => ({ schoolId: c.id, titleId: i % 2 ? law : none, accession, receivedOn: i < 60 ? "2024-01-01" : null, status: i % 5 ? "AVAILABLE" : "LOST", missingSince: i % 7 ? null : "2025-01-01" })) });
    const desk = c.people.LIBRARIAN!;
    const read = async (more: object) => {
      const pages = [1, 2, 9].map((n) => libraryRegister(desk, { ...libraryRegisterQuerySchema.parse(more), page: n }));
      const [a, b, past] = await Promise.all(pages);
      expect(past!.page).toBe(a!.pages);
      return [...a!.rows, ...(a!.pages > 1 ? b!.rows : [])].map((r) => r.accession);
    };
    expect(await read({})).toEqual(wanted);
    const rows = (await db.libraryCopy.findMany({ where: { schoolId: c.id }, select: { accession: true, status: true, missingSince: true, receivedOn: true, titleId: true } })).sort((a, b) => wanted.indexOf(a.accession) - wanted.indexOf(b.accession));
    for (const [more, holds] of [
      [{ state: "HELD" }, (r) => r.status !== "LOST"],
      [{ state: "MISSING" }, (r) => r.status !== "LOST" && r.missingSince !== null],
      [{ state: "LOST" }, (r) => r.status === "LOST"],
      [{ state: "WITHDRAWN" }, () => false],
      [{ from: "2023-01-01", to: "2024-01-01" }, (r) => r.receivedOn !== null],
      [{ to: "2023-01-01" }, () => false],
      [{ departmentId: department, state: "LOST" }, (r) => r.titleId === law && r.status === "LOST"],
      [{ departmentId: "NONE" }, (r) => r.titleId === none],
    ] as [object, (r: (typeof rows)[number]) => boolean][]) expect(await read(more), JSON.stringify(more)).toEqual(rows.filter(holds).map((r) => r.accession));
    const file = (await libraryRegisterFile(desk, { ...libraryRegisterQuerySchema.parse({}), format: "csv", part: 1 })) as { csv: string };
    expect(file.csv.trim().split(/\r?\n/).slice(1).map((l) => l.split(",")[0]!.replace(/^"|"$/g, ""))).toEqual(wanted);
  }, 120_000);

  it("a finished stock check offers the next copy to whoever waited on one not found, tells them once, and leaves the other queues alone", async () => {
    const c = await college("check");
    const old = new Date("2026-01-01T06:00:00Z");
    const seen = new Date("2026-12-24T05:00:00Z");
    const book = async (name: string, copies: (Date | null)[]) => {
      const { id } = await db.libraryTitle.create({ data: { schoolId: c.id, title: `ZZ ${name}` }, select: { id: true } });
      await db.libraryCopy.createMany({ data: copies.map((seenAt, i) => ({ id: `zm3${S}${name}${i}`, schoolId: c.id, titleId: id, accession: `${name}-${i}`, createdAt: old, seenAt })) });
      return id;
    };
    const readers = [await person(c.id, "r0", "FACULTY"), await person(c.id, "r1", "FACULTY"), await person(c.id, "r2", "FACULTY")];
    const cards: string[] = [];
    for (const [i, r] of readers.entries()) cards.push((await db.libraryMember.create({ data: { schoolId: c.id, membershipId: r.membershipId!, kind: "TEACHER", cardNumber: `ZM3${S}${i}` }, select: { id: true } })).id);
    const wait = (titleId: string, who: number, copy: string | null) => db.libraryReservation.create({ data: { schoolId: c.id, titleId, memberId: cards[who]!, placedByUserId: readers[who]!.user.id, placedAt: new Date(Date.UTC(2026, 10, 1 + who)), readyAt: copy ? old : null, readyCopyId: copy }, select: { id: true } }).then((r) => r.id);
    const [two, one, whole] = [await book("Two", [null, seen]), await book("One", [null]), await book("Whole", [seen, seen])];
    const [first, second] = [await wait(two, 0, `zm3${S}Two0`), await wait(two, 1, null)];
    const alone = await wait(one, 1, `zm3${S}One0`);
    const third = await wait(whole, 2, `zm3${S}Whole0`);
    await db.librarySettings.create({ data: { schoolId: c.id, stockTakeStartedAt: new Date("2026-12-24T04:00:00Z") } });
    await stockTakeAction(c.people.LIBRARIAN!, "FINISH");
    const at = async (id: string) => { const r = await db.libraryReservation.findUniqueOrThrow({ where: { id } }); return [r.readyCopyId, r.readyAt?.toISOString() ?? null]; };
    const now = "2026-12-24T06:00:00.000Z";
    expect([await at(first), await at(second), await at(alone), await at(third)]).toEqual([[`zm3${S}Two1`, now], [null, null], [null, null], [`zm3${S}Whole0`, old.toISOString()]]);
    expect(await Promise.all(readers.map((r) => db.notification.count({ where: { userId: r.user.id, titleKey: "library.notifReadyTitle" } })))).toEqual([1, 0, 0]);
  }, 120_000);
});

describe("a morning job goes on where one college fails", () => {
  let first: College, second: College;
  beforeAll(async () => {
    const two = [await college("one"), await college("two")].sort((a, b) => (a.id < b.id ? -1 : 1));
    [first, second] = two as [College, College];
    for (const { id, people } of two) {
      await db.collegeApproval.create({ data: { schoolId: id, kind: "FIRE_SAFETY", body: "OTHER", state: "GRANTED", validUntil: "2027-06-20", createdByUserId: people.ADMIN!.user.id } });
      await db.dataRequest.create({ data: { schoolId: id, kind: "COPY", receivedOn: "2027-05-01", dueOn: "2027-06-15", byUserId: people.ADMIN!.user.id } });
      await db.teacherCredential.create({ data: { schoolId: id, membershipId: people.FACULTY!.membershipId!, kind: "REGISTRATION", body: "ZZ Council", number: "ZZ-1", validUntil: "2027-06-20" } });
      await db.survey.create({ data: { schoolId: id, kind: "TEACHER", title: "ZZ Survey", opensOn: "2027-06-01", closesOn: "2027-06-30" } });
      await db.grievance.create({ data: { schoolId: id, byMembershipId: people.FACULTY!.membershipId!, kind: "OTHER", text: "ZZ words of a row", againstIdsJson: "[]", dueOn: "2027-06-12" } });
    }
  }, 120_000);
  const NOW = new Date("2027-06-10T04:00:00Z");
  const heard = async (c: College, titles: RegExp) => (await db.notification.findMany({ where: { schoolId: c.id }, select: { titleKey: true } })).filter((n) => titles.test(n.titleKey ?? "")).length;

  it.each([
    ["approvals:remind", /^approvalReminders\.paper/],
    ["approvals:remind", /^dataPrivacy\.remind/],
    ["approvals:remind", /^iqac\.remind(Comments|Decision)Title/],
    ["credentials:remind", /^teacherCredential\.notify/],
    ["committees:remind", /^committeeReports\.remind/],
    ["surveys:tell", /^surveyDesk\.tell/],
  ] as [JobName, RegExp][])("%s: the second college is told (%s) though the first one fails", async (job, titles) => {
    await db.notification.deleteMany({ where: { schoolId: { in: [first.id, second.id] } } });
    await db.auditLog.deleteMany({ where: { schoolId: { in: [first.id, second.id] } } });
    await db.survey.updateMany({ where: { schoolId: { in: [first.id, second.id] } }, data: { openedNoticeAt: null } });
    vi.setSystemTime(NOW);
    who.broken = first.id;
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const ran = await runJob(job, NOW, { schoolIds: [first.id, second.id] });
      expect(ran).toMatchObject({ status: "done", summary: { failed: job === "approvals:remind" ? 3 : 1 } });
      expect(await heard(second, titles)).toBeGreaterThan(0);
      const lines = log.mock.calls.map((call) => inspect(call)).filter((l) => l.includes(first.id));
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) { expect(l).toContain("RangeError"); expect(l).not.toContain("ZZ words of a row"); }
    } finally {
      log.mockRestore();
    }
    // The next morning the first college is told what it missed.
    who.broken = "";
    const again = await runJob(job, NOW, { schoolIds: [first.id, second.id] });
    expect((again as { summary: object }).summary).not.toHaveProperty("failed");
    expect(await heard(first, titles)).toBeGreaterThan(0);
  }, 120_000);

  it("exams:result-days ends its round too, and says that one college failed", async () => {
    vi.setSystemTime(NOW);
    who.broken = first.id;
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(await runJob("exams:result-days", NOW, { schoolIds: [first.id, second.id] })).toMatchObject({ status: "done", summary: { colleges: 2, failed: 1 } });
    } finally {
      log.mockRestore();
    }
  }, 120_000);
});

describe("a member's term that ends", () => {
  it("is told only where neither the same member's next term nor somebody who follows in the seat is entered", async () => {
    const c = await college("terms");
    const { id } = await db.committee.create({ data: { schoolId: c.id, kind: "BOARD_OF_STUDIES", name: "ZZ Board", orderedOn: "2024-06-01" }, select: { id: true } });
    const seat = (name: string, joinedOn: string, termEndsOn: string | null, more: Record<string, unknown> = {}) => db.committeeMember.create({ data: { schoolId: c.id, committeeId: id, name, seat: "EXPERT", joinedOn, termEndsOn, ...more } });
    const told = async () => {
      await db.notification.deleteMany({ where: { schoolId: c.id } });
      await db.auditLog.deleteMany({ where: { schoolId: c.id } });
      await remindCases(new Date("2026-12-24T03:00:00Z"), { schoolIds: [c.id] });
      return db.notification.count({ where: { schoolId: c.id, titleKey: "iqac.notifyTermTitle" } });
    };
    await seat("ZZ Dr Rao", "2024-01-11", "2027-01-10");
    // Somebody who has sat for two years, and one of another seat, follow nobody.
    await seat("ZZ Dr Sen", "2025-01-01", "2028-01-01");
    await seat("ZZ Student", "2027-01-11", null, { seat: "STUDENT" });
    expect(await told()).toBe(2);
    const next = await seat("ZZ  dr rao", "2027-01-11", "2030-01-10");
    expect(await told()).toBe(0);
    await db.committeeMember.update({ where: { id: next.id }, data: { name: "ZZ Dr Pal" } });
    expect(await told()).toBe(0);
    // Of two whose terms end, one who follows fills one seat.
    const other = await seat("ZZ Dr Joshi", "2024-01-11", "2027-01-10");
    expect(await told()).toBe(2);
    // Dr Joshi stays on, and so does not count as following Dr Rao.
    await seat("ZZ Dr Joshi", "2027-01-11", "2030-01-10");
    expect(await told()).toBe(0);
    await db.committeeMember.update({ where: { id: next.id }, data: { leftAt: new Date("2026-12-01T06:00:00Z") } });
    expect(await told()).toBe(2);
    expect(other.id).toBeTruthy();
  }, 120_000);

  it("is told where the principal has not let the next member in yet, as the seat would fall empty all the same", async () => {
    const c = await college("letin");
    const { id } = await db.committee.create({ data: { schoolId: c.id, kind: "ANTI_RAGGING", name: "ZZ Anti-ragging", orderedOn: "2024-06-01" }, select: { id: true } });
    const seat = (who: string, joinedOn: string, termEndsOn: string, confirmedAt: Date | null) => db.committeeMember.create({ data: { schoolId: c.id, committeeId: id, membershipId: c.people[who]!.membershipId!, name: `ZZ ${who}`, seat: "MEMBER", joinedOn, termEndsOn, confirmedAt }, select: { id: true } });
    const told = async () => {
      await db.notification.deleteMany({ where: { schoolId: c.id } });
      await db.auditLog.deleteMany({ where: { schoolId: c.id } });
      await remindCases(new Date("2026-12-24T03:00:00Z"), { schoolIds: [c.id] });
      return db.notification.count({ where: { schoolId: c.id, titleKey: "iqac.notifyTermTitle" } });
    };
    await seat("FACULTY", "2024-01-11", "2027-01-10", new Date("2024-01-11T06:00:00Z"));
    const next = await seat("LIBRARIAN", "2027-01-11", "2030-01-10", null);
    expect(await told()).toBe(2);
    await db.committeeMember.update({ where: { id: next.id }, data: { confirmedAt: new Date("2026-12-23T06:00:00Z") } });
    expect(await told()).toBe(0);
    // An outside member with no account is let in by nobody: entered is enough.
    await db.committeeMember.update({ where: { id: next.id }, data: { membershipId: null, confirmedAt: null } });
    expect(await told()).toBe(0);
  }, 120_000);
});
