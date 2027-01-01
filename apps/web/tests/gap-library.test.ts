/**
 * A COLLEGE'S LIBRARY RECORDS (29 December 2026), at a scratch ZZ college of this suite's own with a ZZ school beside it.
 *
 *  CAMPUS-04  the accession register: what is kept of a copy, by form and by sheet, and every copy of it as a file
 *  CAMPUS-04  a stock-take that ends leaves every copy it did not find on record as missing
 *  CAMPUS-14  the stock by department beside AICTE's numbers and the college's own
 *  CAMPUS-15  the reading room's year, and the pages the quality coordinator reads and cannot write
 *  CAMPUS-29  an e-resource's membership, its renewals, and the people given access
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { eResourcesSchema, eResourceUsersSchema, libraryRegisterQuerySchema, libraryRegisterSchema, libraryStockSchema, libraryTitleViewSchema, readingRoomYearSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { addCopy, createTitle, importCatalogue, issueCopy, reserveTitle, stockTake, stockTakeAction, stockTakeSeen, titleView, updateCopy, updateTitle } from "@/lib/library";
import { libraryRegister, libraryRegisterFile, libraryStock, saveLibraryMinimum } from "@/lib/library-register";
import { listEResources, readingRoomYear, readingRoomYearFile, saveEResource } from "@/lib/college-campus";
import { addEResourceUsers, eResourceUsers, eResourceUsersFile, removeEResourceUser } from "@/lib/library-eresource-users";
import { listAssets } from "@/lib/inventory";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { copySaveAction, importAction } from "@/app/(app)/library/actions";
import { FORM_IDLE } from "@/lib/form-state";
import AssetsPage from "@/app/(app)/admin/inventory/assets/page";
import CataloguePage from "@/app/(app)/library/catalogue/page";
import EResourcePage from "@/app/(app)/library/e-resources/[resourceId]/page";
import EResourcesPage from "@/app/(app)/library/e-resources/page";
import ReadingRoomPage from "@/app/(app)/library/reading-room/page";
import RegisterPage from "@/app/(app)/library/register/page";
import StockPage from "@/app/(app)/library/stock/page";
import StockTakePage from "@/app/(app)/library/stocktake/page";
import TitlePage from "@/app/(app)/library/titles/[titleId]/page";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const TZ = "Asia/Kolkata";
const STAMP = Date.now();
const TODAY = todayKey(TZ);
const NOW = Number(TODAY.slice(0, 4)) - (Number(TODAY.slice(5, 7)) < 6 ? 1 : 0);
const YEAR = `${NOW}-${String((NOW + 1) % 100).padStart(2, "0")}`;
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  const session = await getSession();
  if (!session?.membershipId) throw new Error(`no session for ${who} as ${role}`);
  return session;
}
const desk = () => as("librarian", "LIBRARIAN");
const iqac = () => as("iqac", "IQAC");
async function html(page: (props: never) => Promise<React.ReactNode>, searchParams: Record<string, string> = {}, params: Record<string, string> = {}): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(React.Fragment, null, await page({ searchParams: Promise.resolve(searchParams), params: Promise.resolve(params) } as never)));
  let out = "";
  for await (const chunk of prelude) out += String(chunk);
  return out.replaceAll("&#x27;", "'").replaceAll("<!-- -->", "");
}
async function person(who: string, role: string, school = "college"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap Library ${who}`, email: `zz-gaplibrary-${who}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false }, select: { id: true } })).id;
  users.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", studentCode: role === "STUDENT" ? `ZZL-${who}-${STAMP}` : null }, select: { id: true } })).id;
}
const register = async (more: Record<string, string> = {}) => libraryRegisterSchema.parse(await libraryRegister(await desk(), libraryRegisterQuerySchema.parse(more)));
const line = async (accession: string) => (await register()).rows.find((r) => r.accession === accession)!;
const title = async (name: string, more: Record<string, unknown> = {}) => createTitle(await desk(), { isbn: null, title: name, author: "ZZ Author", publisher: "", year: null, subject: "", language: "EN", category: "GENERAL", copies: [], ...more } as never);

beforeAll(async () => {
  const school = async (name: string, kind: string, modules: string[]) => {
    ids[name] = (await db.school.create({ data: { name: `ZZ Gap library ${name} ${STAMP}`, slug: `zz-gap-library-${name}-${STAMP}`, code: `ZZGLB${name.slice(0, 2).toUpperCase()}${STAMP}`, contactEmail: `zz-gaplibrary-${name}-${STAMP}@test.invalid`, timezone: TZ, kind, streamsJson: JSON.stringify(kind === "COLLEGE" ? ["ENGINEERING"] : []), isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[name]!);
    await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: ids[name]!, module })) });
    await db.academicYear.create({ data: { schoolId: ids[name]!, name: YEAR, startDate: new Date(`${NOW}-06-01T00:00:00Z`), endDate: new Date(`${NOW + 1}-05-31T00:00:00Z`), isCurrent: true } });
  };
  await school("college", "COLLEGE", ["ACADEMICS", "INVENTORY", "LIBRARY", "IQAC"]);
  await school("school", "SCHOOL", ["LIBRARY"]);
  await person("librarian", "LIBRARIAN");
  await person("iqac", "IQAC");
  await person("student", "STUDENT");
  await person("second", "STUDENT");
  await person("teacher", "FACULTY");
  await person("schoolLibrarian", "LIBRARIAN", "school");
  ids.cse = (await db.department.create({ data: { schoolId: ids.college!, code: "CSE", name: "ZZ Computer Science" }, select: { id: true } })).id;
  ids.civil = (await db.department.create({ data: { schoolId: ids.college!, code: "CIV", name: "ZZ Civil" }, select: { id: true } })).id;
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 60_000);

describe("CAMPUS-04: the accession register", () => {
  it("keeps a copy's date, price, supplier, bill, source and edition, and gives them back in the register", async () => {
    const made = libraryTitleViewSchema.parse(await title("ZZ Structures", { edition: "4th", departmentId: ids.civil!, copies: [{ accession: "A-9", rack: "S1" }, { accession: "A-10", rack: "S1" }], facts: { receivedOn: addDaysToKey(TODAY, -30), pricePaise: 45_050, supplier: "ZZ Book House", billRef: "B/118", source: "PURCHASE" } }));
    ids.structures = made.title.id;
    const r = await register();
    // 9 before 10, as the numbers were given.
    expect(r.rows.map((x) => x.accession)).toEqual(["A-9", "A-10"]);
    expect(r.rows[0]).toMatchObject({ receivedOn: addDaysToKey(TODAY, -30), pricePaise: 45_050, supplier: "ZZ Book House", billRef: "B/118", source: "PURCHASE", edition: "4th", departmentName: "ZZ Civil" });
    expect(r.totals).toMatchObject({ copies: 2, held: 2, heldPaise: 90_100, noPrice: 0, noDate: 0 });
    await expect(addCopy(await desk(), { titleId: made.title.id, accession: "A-11", rack: "", receivedOn: addDaysToKey(TODAY, 1) })).rejects.toMatchObject({ key: "library.refuseFutureDay" });
  });

  it("fills a copy's empty facts from the same sheet, writes over none, and names what it could not read", async () => {
    await title("ZZ Algorithms", { copies: [{ accession: "B-1", rack: "" }] });
    const sheet = [
      "title,author,accession,edition,date,price,supplier,bill,source,department,category",
      "ZZ Algorithms,ZZ Author,B-1,3rd,15/08/2024,500,ZZ Press,77,purchase,CSE,",
      "ZZ Thesis of soil,ZZ Scholar,T-1,,31/02/2024,free,,,donation from alumni,Astrology,Thesis",
    ].join("\n");
    const r = await importCatalogue(await desk(), sheet);
    expect(r).toMatchObject({ titlesCreated: 1, copiesCreated: 1, copiesCompleted: 1 });
    expect(r.notRead!.map((n) => n.field).sort()).toEqual(["DATE", "DEPARTMENT", "PRICE", "SOURCE"]);
    expect(await line("B-1")).toMatchObject({ receivedOn: "2024-08-15", pricePaise: 50_000, billRef: "77", source: "PURCHASE", edition: "3rd", departmentName: "ZZ Computer Science" });
    expect(await line("T-1")).toMatchObject({ receivedOn: null, pricePaise: null });
    expect((await db.libraryTitle.findFirstOrThrow({ where: { schoolId: ids.college!, title: "ZZ Thesis of soil" } })).category).toBe("THESIS");
    // The same sheet with another price: what was written stays.
    expect((await importCatalogue(await desk(), sheet.replace(",500,", ",900,"))).copiesCompleted).toBe(0);
    expect((await line("B-1")).pricePaise).toBe(50_000);
    // The desk's page says each line, and keeps it there.
    const form = new FormData();
    form.set("text", "title,author,accession,date\nZZ Drawing,ZZ Author,D-1,45/99/2024");
    await desk();
    const said = await importAction(FORM_IDLE, form);
    expect(said.ok).toBe(true);
    expect(said.note).toContain('Line 2: the date "45/99/2024" was not read and is left empty.');
  });

  it("keeps a withdrawn copy's line with its day and reason, and refuses a correction from an older page", async () => {
    const before = libraryTitleViewSchema.parse(await updateCopy(await desk(), (await line("A-10")).id, { status: "WITHDRAWN", withdrawnReason: "Torn beyond repair" }));
    expect(await line("A-10")).toMatchObject({ status: "WITHDRAWN", withdrawnOn: TODAY, withdrawnReason: "Torn beyond repair" });
    expect((await register({ state: "WITHDRAWN" })).totals).toMatchObject({ copies: 1, withdrawn: 1, held: 0 });
    const old = before.copies.find((c) => c.accession === "A-9")!.version!;
    await updateCopy(await desk(), (await line("A-9")).id, { pricePaise: 46_000, version: old });
    await expect(updateCopy(await desk(), (await line("A-9")).id, { pricePaise: 47_000, version: old })).rejects.toMatchObject({ key: "library.refuseChanged" });
    // A mistyped accession number is put right, and a number another copy has is refused.
    await updateCopy(await desk(), (await line("A-9")).id, { accession: "A-0009" });
    await expect(updateCopy(await desk(), (await line("A-0009")).id, { accession: "A-10" })).rejects.toMatchObject({ key: "library.refuseAccessionTaken" });
    await updateCopy(await desk(), (await line("A-0009")).id, { accession: "A-9" });
  });

  it("says the price box is at fault, and does not find a missing copy by correcting its price", async () => {
    const c = await line("B-1");
    await db.libraryCopy.update({ where: { id: c.id }, data: { missingSince: "2026-01-05" } });
    const view = (await updateTitle(await desk(), c.titleId, { isbn: null, title: "ZZ Algorithms", author: "ZZ Author", publisher: "", year: null, subject: "", language: "EN", category: "GENERAL" })).copies[0]!;
    // Saved by a form with no such boxes, the edition and the department stay.
    expect(await line("B-1")).toMatchObject({ edition: "3rd", departmentName: "ZZ Computer Science" });
    const form = (price: string) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ copyId: c.id, accession: "B-1", rack: "", status: "AVAILABLE", drawnStatus: "AVAILABLE", receivedOn: "2024-08-15", price, source: "PURCHASE", supplier: "ZZ Press", billRef: "77", withdrawnReason: "", version: view.version! })) f.set(k, v);
      return f;
    };
    await desk();
    expect(await copySaveAction(FORM_IDLE, form("five hundred"))).toMatchObject({ ok: false, field: "price" });
    expect(await copySaveAction(FORM_IDLE, form("510"))).toMatchObject({ ok: true });
    expect(await line("B-1")).toMatchObject({ pricePaise: 51_000, missingSince: "2026-01-05" });
    await updateCopy(await desk(), c.id, { found: true });
    expect((await line("B-1")).missingSince).toBeNull();
  });

  it("gives the register as a sheet and as a PDF, and a school keeps the form it had", async () => {
    const all = libraryRegisterQuerySchema.parse({});
    const csv = await libraryRegisterFile(await iqac(), { ...all, format: "csv", part: 1 });
    expect("csv" in csv && csv.csv).toContain("Torn beyond repair");
    const pdf = await libraryRegisterFile(await iqac(), { ...all, format: "pdf", part: 1 });
    expect("pdf" in pdf && pdf.pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const schoolDesk = () => as("schoolLibrarian", "LIBRARIAN", "school");
    await expect(libraryRegister(await schoolDesk(), all)).rejects.toThrow();
    await schoolDesk();
    const page = await html(CataloguePage);
    expect(page).not.toContain('name="price"');
    expect(page).not.toContain("/library/register");
    const made = await createTitle(await schoolDesk(), { isbn: null, title: "ZZ School book", author: "", publisher: "", year: null, subject: "", language: "EN", category: "GENERAL", copies: [{ accession: "S-1", rack: "" }] } as never);
    await expect(addCopy(await schoolDesk(), { titleId: made.title.id, accession: "S-2", rack: "", pricePaise: 100 })).rejects.toThrow();
  });

  it("draws the register, its filters and the correction forms for the desk", async () => {
    await desk();
    const page = await html(RegisterPage);
    for (const said of ["Accession register", "A-9", "Torn beyond repair", "ZZ Book House", "format=pdf"]) expect(page).toContain(said);
    expect(await html(RegisterPage, { state: "MISSING" })).toContain("No copy matches what you chose above.");
    await desk();
    const book = await html(TitlePage, {}, { titleId: ids.structures! });
    for (const said of ["Correct this copy", 'name="receivedOn"', 'name="billRef"', "Torn beyond repair"]) expect(book).toContain(said);
    await desk();
    expect(await html(CataloguePage)).toContain('name="edition"');
  });
});

describe("CAMPUS-04: a finished stock-take leaves every missing copy on record", () => {
  it("marks each copy neither seen nor lent, past the first forty, and tells it on the register", async () => {
    await db.libraryCopy.createMany({ data: range(45).map((n) => ({ schoolId: ids.college!, titleId: ids.structures!, accession: `M-${n}`, rack: "" })) });
    await issueCopy(await desk(), { accession: "M-1", membershipId: ids.studentM! });
    await stockTakeAction(await desk(), "START");
    for (const a of ["A-9", "B-1", "T-1", "D-1", "M-2"]) await stockTakeSeen(await desk(), a);
    const ended = await stockTakeAction(await desk(), "FINISH");
    expect(ended.last).toMatchObject({ seen: 5, lent: 1, missing: 43 });
    expect((await register({ state: "MISSING" })).rows).toHaveLength(43);
    expect((await line("M-1")).missingSince).toBeNull();
    await desk();
    const page = await html(StockTakePage);
    expect(page).toContain("43 copies are missing now.");
    expect(page).toContain("Not found: 43.");
  });

  it("does not offer a missing copy to the next reader, and takes one back that turns up", async () => {
    // All that is left on the shelf of this title is missing, but for the two seen.
    for (const a of ["A-9", "M-2"]) await issueCopy(await desk(), { accession: a, membershipId: ids.teacherM! });
    const place = await reserveTitle(await as("second", "STUDENT"), { titleId: ids.structures! }).catch((e: { key?: string }) => e);
    expect(await db.libraryReservation.count({ where: { schoolId: ids.college!, readyCopyId: { not: null } } })).toBe(0);
    expect(place).toBeTruthy();
    await updateCopy(await desk(), (await line("M-3")).id, { found: true });
    expect((await line("M-3")).missingSince).toBeNull();
    expect((await register({ state: "MISSING" })).totals.copies).toBe(42);
  });

  it("puts nobody in a queue for a book of which every copy is missing, and says of one withdrawn since that it is withdrawn", async () => {
    const made = await title("ZZ Lost shelf", { copies: [{ accession: "Q-1", rack: "" }, { accession: "Q-2", rack: "" }] });
    await db.libraryCopy.updateMany({ where: { schoolId: ids.college!, titleId: made.title.id }, data: { missingSince: "2026-01-05" } });
    const reader = await as("second", "STUDENT");
    expect((await titleView(reader, made.title.id)).canReserve).toBe(false);
    await expect(reserveTitle(reader, { titleId: made.title.id })).rejects.toMatchObject({ key: "library.refuseNoCopies" });
    for (const accession of ["Q-1", "Q-2"]) await updateCopy(await desk(), (await line(accession)).id, { status: "WITHDRAWN", withdrawnReason: "Not found for a year" });
    await desk();
    const page = await html(TitlePage, {}, { titleId: made.title.id });
    expect(page).toContain("Not found for a year");
    expect(page).not.toContain("missing since");
    expect(page).not.toContain(">Found<");
  });

  it("goes on with a check that was finished too early", async () => {
    await stockTakeAction(await desk(), "REOPEN");
    const now = await stockTake(await desk());
    expect(now).toMatchObject({ missing: 0, last: null });
    expect(now.startedAt).not.toBeNull();
    await stockTakeAction(await desk(), "FINISH");
    await expect(stockTakeAction(await as("schoolLibrarian", "LIBRARIAN", "school"), "REOPEN")).rejects.toThrow();
  });
});

describe("CAMPUS-14: the stock by department beside the numbers asked", () => {
  it("works AICTE's numbers out from the course's year and its divisions, and keeps the college's own", async () => {
    const programme = (code: string, departmentId: string, more: Record<string, unknown>) => db.programme.create({ data: { schoolId: ids.college!, departmentId, code, name: `ZZ ${code}`, level: "UG", durationYears: 4, stream: "ENGINEERING", regulator: "AICTE", intake: 120, ...more } });
    await programme("BECSE", ids.cse!, { startYear: NOW - 1 });
    await programme("BECIV", ids.civil!, { startYear: null });
    const s = libraryStockSchema.parse(await libraryStock(await desk()));
    const cse = s.departments.find((d) => d.departmentId === ids.cse)!;
    // Its second year: 50 titles more; two divisions of 60, five volumes a title; six journals a course.
    expect([cse.titles.aicte, cse.volumes.aicte, cse.journals.aicte]).toEqual([50, 500, 6]);
    expect(cse.titles).toMatchObject({ held: 1, short: 49 });
    // The hundred titles asked once stand on the college's line.
    expect([s.college.titles.aicte, s.college.volumes.aicte]).toEqual([150, 1500]);
    expect(s.college.seats.held).toBeNull();
    expect(s.college.seats.short).toBeNull();
    expect(s.noFirstYear).toEqual(["BECIV"]);
    // A thesis is on the register and is no title of the stock; neither is a book of no department.
    expect(s.noDepartment.titles).toBe(1);

    const civil = s.departments.find((d) => d.departmentId === ids.civil)!;
    expect(civil.titles).toMatchObject({ aicte: null, own: null, short: null });
    const saved = await saveLibraryMinimum(await desk(), { departmentId: ids.civil!, titles: 20, version: civil.version });
    expect(saved.departments.find((d) => d.departmentId === ids.civil)!.titles).toMatchObject({ own: 20, held: 1, short: 19 });
    await expect(saveLibraryMinimum(await desk(), { departmentId: ids.civil!, titles: 30, version: civil.version })).rejects.toMatchObject({ key: "library.refuseChanged" });
    await expect(saveLibraryMinimum(await iqac(), { departmentId: ids.civil!, titles: 1 })).rejects.toThrow();
    await desk();
    const page = await html(StockPage);
    for (const said of ["ZZ Computer Science", "Not counted, as the year the course began is not on record: BECIV.", "Not on record", 'name="volumes"']) expect(page).toContain(said);
  });
});

describe("CAMPUS-15: the coordinator reads the library's records", () => {
  it("totals the reading room's year by month, with no reader's name", async () => {
    const at = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00+05:30`);
    const days = [`${NOW}-07-10`, `${NOW}-07-11`];
    await db.readingRoomVisit.createMany({
      data: [
        { schoolId: ids.college!, membershipId: ids.studentM!, dayKey: days[0]!, inAt: at(days[0]!, 9), outAt: at(days[0]!, 10) },
        { schoolId: ids.college!, membershipId: ids.studentM!, dayKey: days[0]!, inAt: at(days[0]!, 14), outAt: at(days[0]!, 15) },
        { schoolId: ids.college!, membershipId: ids.teacherM!, dayKey: days[0]!, inAt: at(days[0]!, 9), outAt: at(days[0]!, 10) },
        { schoolId: ids.college!, membershipId: ids.studentM!, dayKey: days[1]!, inAt: at(days[1]!, 9), outAt: at(days[1]!, 10) },
      ],
    });
    const y = readingRoomYearSchema.parse(await readingRoomYear(await iqac(), YEAR));
    expect(y).toMatchObject({ visits: 4, days: 2, readersADay: 1.5, studentVisits: 3, staffVisits: 1, recordedFrom: days[0] });
    expect(y.months.find((m) => m.month === `${NOW}-07`)).toMatchObject({ visits: 4, days: 2 });
    expect((await readingRoomYearFile(await iqac(), YEAR)).csv).not.toContain("ZZ Gap Library");
    await iqac();
    const page = await html(ReadingRoomPage);
    expect(page).toContain(`The year ${YEAR}`);
    expect(page).not.toContain("ZZ Gap Library student");
    expect(page).not.toContain('name="code"');
  });

  it("opens the register, the stock and the assets to the coordinator without a form that writes", async () => {
    for (const [page, said] of [[RegisterPage, "A-9"], [StockPage, "ZZ Computer Science"], [StockTakePage, "The last stock-take"], [AssetsPage, "to read"]] as const) {
      await iqac();
      const drawn = await html(page as never);
      expect(drawn).toContain(said);
      expect(drawn, said).not.toMatch(/name="(version|copyId|action|accession|tagNumber)"/);
      expect(drawn, said).not.toContain('href="/library/catalogue');
    }
    await expect(listAssets(await iqac(), {} as never)).resolves.toBeTruthy();
    await expect(updateCopy(await iqac(), (await line("A-9")).id, { pricePaise: 1 })).rejects.toThrow();
    await expect(stockTakeAction(await iqac(), "START")).rejects.toThrow();
  });
});

describe("CAMPUS-29: an e-resource's membership and its users", () => {
  const save = async (more: Record<string, unknown>) => saveEResource(await desk(), { name: "ZZ N-LIST", url: "https://nlist.example.test/", kind: "DATABASE", ...more } as never);
  const now = async () => eResourcesSchema.parse(await listEResources(await desk())).items.find((e) => e.name === "ZZ N-LIST")!;

  it("keeps the number, days and cost, the terms before a renewal, and shows them to no reader", async () => {
    const first = { validFrom: addDaysToKey(TODAY, -400), validUntil: addDaysToKey(TODAY, -36) };
    await save({ memberNumber: "ZZ-MH-104", ...first, costPaise: 590_000 });
    expect((await now()).membership).toMatchObject({ memberNumber: "ZZ-MH-104", standing: "ENDED", costPaise: 590_000 });
    await expect(save({ renew: true, validFrom: first.validUntil, validUntil: addDaysToKey(TODAY, 300), version: (await now()).membership!.version })).rejects.toMatchObject({ key: "library.refuseRenewDays" });
    const second = { validFrom: addDaysToKey(TODAY, -35), validUntil: addDaysToKey(TODAY, 330) };
    const drawn = (await now()).membership!.version;
    await save({ renew: true, ...second, version: drawn });
    // Pressed twice, one renewal.
    await save({ renew: true, ...second, version: drawn });
    expect((await now()).membership).toMatchObject({ standing: "RUNNING", costPaise: null, before: [{ ...first, costPaise: 590_000 }] });
    // Its days put right may not run into the membership before it, whose cost would be counted in the same year.
    await expect(save({ validFrom: first.validFrom, version: (await now()).membership!.version })).rejects.toMatchObject({ key: "library.refuseRenewDays" });
    // The older form that knows no membership leaves it as it is.
    await save({});
    expect((await now()).membership).toMatchObject({ memberNumber: "ZZ-MH-104", ...second });
    ids.nlist = (await now()).id;
    const reader = (await listEResources(await as("student", "STUDENT"))).items.find((e) => e.id === ids.nlist)!;
    expect(reader).not.toHaveProperty("membership");
    await save({ takeBack: true, version: (await now()).membership!.version });
    expect((await now()).membership).toMatchObject({ standing: "ENDED", before: [], costPaise: 590_000 });
  });

  it("lists the people given access by code, marks who has left, and is the desk's alone", async () => {
    const code = (who: string) => `ZZL-${who}-${STAMP}`;
    const r = eResourceUsersSchema.parse(await addEResourceUsers(await desk(), ids.nlist!, [code("student"), code("second").toLowerCase(), `zz-gaplibrary-teacher-${STAMP}@test.invalid`, "NOBODY-1"]));
    expect(r).toMatchObject({ added: 3, already: 0, notFound: ["NOBODY-1"], total: 3 });
    expect((await addEResourceUsers(await desk(), ids.nlist!, [code("student")])).added).toBe(0);
    await db.membership.update({ where: { id: ids.secondM! }, data: { status: "LEFT", leftAt: new Date() } });
    const after = await eResourceUsers(await desk(), ids.nlist!);
    expect(after.users[0]).toMatchObject({ membershipId: ids.secondM, left: true });
    // One who has left cannot be added, and is in no file sent to the provider.
    expect((await addEResourceUsers(await desk(), ids.nlist!, [code("second")])).notFound).toEqual([code("second")]);
    const file = await eResourceUsersFile(await desk(), ids.nlist!);
    expect(file.csv).toContain("ZZ Gap Library student");
    expect(file.csv).not.toContain("ZZ Gap Library second");
    await expect(eResourceUsers(await iqac(), ids.nlist!)).rejects.toThrow();
    await desk();
    const page = await html(EResourcePage, {}, { resourceId: ids.nlist! });
    for (const said of ["ZZ-MH-104", "3 people given access", "Has left: ask the provider to close the access", 'name="codes"', "Renew the membership"]) expect(page).toContain(said);
    await desk();
    expect(await html(EResourcesPage)).toContain("member no. ZZ-MH-104");
    // The coordinator comes to the same page from the list, and reads the membership alone.
    await iqac();
    expect(await html(EResourcesPage)).toContain(`href="/library/e-resources/${ids.nlist}"`);
    await iqac();
    const read = await html(EResourcePage, {}, { resourceId: ids.nlist! });
    expect(read).toContain("ZZ-MH-104");
    expect(read).not.toMatch(/ZZ Gap Library (student|second|teacher)|given access|name="(version|codes|memberNumber)"/);
    expect((await removeEResourceUser(await desk(), ids.nlist!, ids.secondM!)).total).toBe(2);
    // What was done is in the audit without a name.
    const said = JSON.stringify(await db.auditLog.findMany({ where: { schoolId: ids.college!, action: { startsWith: "library.eresource" } } }));
    expect(said).not.toContain("ZZ Gap Library");
    expect(said).not.toContain("ZZ-MH-104");
  });
});
