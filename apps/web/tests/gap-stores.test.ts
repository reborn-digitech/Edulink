/**
 * THE STORES, THE LIBRARY'S SPENDING AND THE YEARLY TABLES OF A COLLEGE (the review of 22 December 2026), each fault
 * with its entry's own figures, at scratch ZZ colleges of this suite's own with a ZZ school beside them.
 *
 *  MONEY-08   the library's spending goes by the heads on a bill's lines, not by the name of the place it came to
 *  CAMPUS-11  a laboratory's equipment is found by its room, however the place was typed
 *  CAMPUS-26  a past year's tables show that year, or say that a figure was not kept
 *  STORES-1   the refundable deposits inside "Demanded" and "Collected" are said beside the tiles
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { financeTableSchema, hostelTableSchema, inventorySetupSchema, labDeskSchema, libraryTableSchema, purchaseRecordsSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { accountsOverview, accountsReport, financeTable } from "@/lib/accounts";
import { saveRoom } from "@/lib/academics";
import { hostelTable, hostelTableFor, libraryTable, libraryTableFor } from "@/lib/college-campus";
import { councilDocument } from "@/lib/council-filings";
import { labDesk, recordLabBreakage } from "@/lib/duty-desks";
import { actOnAsset, createAsset, inventoryReports, inventorySetup, listAssets, listPurchases, movePlaceToRoom, recordMovement, recordPurchase, setPurchaseHeads, stockTake, tagSheetAssets } from "@/lib/inventory";
import { todayKey } from "@/lib/dates";
import { translator } from "@/lib/i18n/dictionary";
import AccountsPage from "@/app/(app)/accounts/page";
import CampusPage from "@/app/(app)/admin/college-campus/page";
import AssetsPage from "@/app/(app)/admin/inventory/assets/page";
import PurchasesPage from "@/app/(app)/admin/inventory/purchases/page";
import SquadPage from "@/app/(app)/hostel/squad/page";
import LibraryPage from "@/app/(app)/library/college/page";
import PrincipalPage from "@/app/(app)/principal/college/page";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const TZ = "Asia/Kolkata";
const STAMP = Date.now();
const TODAY = todayKey(TZ);
/** The academic year running, and the entry's past one, three years before it. */
const NOW = Number(TODAY.slice(0, 4)) - (Number(TODAY.slice(5, 7)) < 6 ? 1 : 0);
const key = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
const THEN = NOW - 3;
const R = (rupees: number) => rupees * 100;
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  const session = await getSession();
  if (!session?.membershipId) throw new Error(`no session for ${who} as ${role}`);
  return session;
}
const office = () => as("admin", "ADMIN");
const lab = () => as("lab", "FACULTY");
const html = async (page: (props: never) => Promise<React.ReactNode>, searchParams: Record<string, string> = {}) =>
  (await textOf(React.createElement(React.Fragment, null, await page({ searchParams: Promise.resolve(searchParams) } as never)))).replaceAll("&#x27;", "'").replaceAll("<!-- -->", "");
/** A page with parts of its own that wait for the database. */
async function textOf(node: React.ReactNode): Promise<string> {
  const { prelude } = await prerenderToNodeStream(node);
  let out = "";
  for await (const chunk of prelude) out += String(chunk);
  return out;
}
const post = (body: unknown) => new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

async function person(who: string, role: string, school = "college"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Gap Stores ${who}`, email: `zz-gapstores-${who}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false, birthdate: new Date("1990-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE" }, select: { id: true } })).id;
}

/** Students of a school, entered in one June and, where they have gone, left on one day. */
async function students(school: string, tag: string, n: number, entry: number, leftAt: Date | null = null): Promise<string[]> {
  const email = (i: number) => `zz-gapstores-${tag}${i}-${STAMP}@test.invalid`;
  await db.user.createMany({ data: range(n).map((i) => ({ name: `ZZ Gap Stores ${tag} ${i}`, email: email(i), prefs: "{}", isMinor: false })) });
  const made = await db.user.findMany({ where: { email: { in: range(n).map(email) } }, select: { id: true } });
  users.push(...made.map((u) => u.id));
  await db.membership.createMany({ data: made.map((u) => ({ userId: u.id, schoolId: ids[school]!, role: "STUDENT", status: leftAt ? "LEFT" : "ACTIVE", leftAt })) });
  const members = (await db.membership.findMany({ where: { schoolId: ids[school]!, userId: { in: made.map((u) => u.id) } }, select: { id: true } })).map((m) => m.id);
  await db.pupilRecord.createMany({ data: members.map((id) => ({ schoolId: ids[school]!, studentMembershipId: id, yearOfEntry: entry })) });
  return members;
}

const bill = async (location: string, dateKey: string, lines: { description: string; rupees: number; head?: string }[], who: () => Promise<ActiveContext> = office) =>
  recordPurchase(await who(), { vendorId: null, vendorName: "ZZ Book House", dateKey, invoiceRef: `ZZ-${dateKey}-${lines[0]!.rupees}`, location, lines: lines.map((l) => ({ itemCode: null, description: l.description, quantity: 1, unitPaise: R(l.rupees), ...(l.head ? { head: l.head as never } : {}) })), billFileId: null, note: "" });
const asset = async (tagNumber: string, location: string) =>
  createAsset(await office(), { tagNumber, name: `ZZ ${tagNumber}`, itemCode: null, categoryId: null, purchaseDateKey: null, costPaise: 100_000, vendorId: null, warrantyUntilKey: null, location, custodianMembershipId: null, method: "NONE", depreciationRateBp: null, condition: "GOOD", note: "" });
const adjust = async (itemCode: string, quantity: number, location: string) => recordMovement(await office(), { kind: "ADJUST", itemCode, quantity, location, toMembershipId: null, toRoom: "", toDepartment: "", reference: "", note: "ZZ" });
/** Assets and stock as they were stored before a place was read by its room. */
const stored = (school: string, tag: string, n: number, location: string) => db.asset.createMany({ data: range(n).map((i) => ({ schoolId: ids[school]!, tagNumber: `ZZ-${tag}-${i}`, name: "ZZ Instrument", location, costPaise: 1000 })) });
async function storedStock(itemId: string, quantity: number, location: string) {
  await db.inventoryStock.create({ data: { schoolId: ids.college!, itemId, location, quantity } });
  await db.stockMovement.create({ data: { schoolId: ids.college!, itemId, kind: "ADJUST", delta: quantity, location } });
}
/** The stock check of the data audit. */
async function stockAddsUp(): Promise<boolean> {
  for (const r of await db.inventoryStock.findMany({ where: { schoolId: ids.college! } })) {
    const sum = await db.stockMovement.aggregate({ where: { itemId: r.itemId, location: r.location }, _sum: { delta: true } });
    if ((sum._sum.delta ?? 0) !== r.quantity) return false;
  }
  return true;
}
const deskLab = async (roomId: string) => labDeskSchema.parse(await labDesk(await lab())).labs.find((l) => l.roomId === roomId)!;

beforeAll(async () => {
  const school = async (name: string, kind: string, modules: string[], streams: string[] = []) => {
    ids[name] = (await db.school.create({ data: { name: `ZZ Gap stores ${name} ${STAMP}`, slug: `zz-gap-stores-${name}-${STAMP}`, code: `ZZGST${name.slice(0, 2).toUpperCase()}${STAMP}`, contactEmail: `zz-gapstores-${name}-${STAMP}@test.invalid`, timezone: TZ, kind, streamsJson: JSON.stringify(streams), isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[name]!);
    await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: ids[name]!, module })) });
    for (const y of [THEN, NOW]) ids[`${name}${y}`] = (await db.academicYear.create({ data: { schoolId: ids[name]!, name: key(y), startDate: new Date(`${y}-06-01T00:00:00Z`), endDate: new Date(`${y + 1}-05-31T00:00:00Z`), isCurrent: y === NOW }, select: { id: true } })).id;
  };
  await school("college", "COLLEGE", ["ACADEMICS", "INVENTORY", "LIBRARY", "HOSTEL", "IQAC"], ["PHARMACY"]);
  await school("older", "COLLEGE", ["ACADEMICS", "LIBRARY", "HOSTEL"]);
  await school("school", "SCHOOL", ["INVENTORY"]);
  await person("admin", "ADMIN");
  await person("principal", "PRINCIPAL");
  await person("accounts", "ACCOUNTS");
  await person("lab", "FACULTY");
  await person("olderAdmin", "ADMIN", "older");
  await person("schoolAdmin", "ADMIN", "school");
  await db.membership.update({ where: { id: ids.labM! }, data: { dutiesJson: JSON.stringify(["LAB_INCHARGE"]) } });
  const room = async (k: string, name: string, kind = "LAB") => (ids[k] = (await db.room.create({ data: { schoolId: ids.college!, name, capacity: 30, kind }, select: { id: true } })).id);
  await room("chem", "Chemistry Lab 1");
  await room("physics", "Physics Lab");
  for (const code of ["ZZ-BKR", "ZZ-FLK"]) ids[code] = (await db.inventoryItem.create({ data: { schoolId: ids.college!, code, name: `ZZ ${code}`, unit: "piece" }, select: { id: true } })).id;
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("CAMPUS-11: a laboratory's equipment is found by its room", () => {
  const equipment = async () => {
    const { document, figures } = await councilDocument(ids.college!, "PCI_INSPECTION", NOW, null, { snapshot: "live" });
    const section = document.sections.find((s) => s.table?.head.includes("Laboratory"))!;
    return { figure: figures.equipment, rows: section.table!.rows, words: section.paragraphs ?? [] };
  };

  it("the room Chemistry Lab 1 holds 40 instruments, twelve of them entered as Chemistry Lab-1: the pharmacy sheet and the lab's desk count 40", async () => {
    await stored("college", "A", 28, "Chemistry Lab 1");
    await stored("college", "B", 12, "Chemistry Lab-1");
    const sheet = await equipment();
    expect(sheet.rows.find((r) => r[0] === "Chemistry Lab 1")?.[2]).toBe(40);
    expect(sheet.figure).toBe(40);
    expect(sheet.words).toEqual([]);
    expect((await deskLab(ids.chem!)).assets).toHaveLength(40);
    expect((await deskLab(ids.physics!)).assets).toHaveLength(0);
    // The register's filter, the tag sheet and the report by place too.
    expect((await listAssets(await office(), { location: "Chemistry Lab 1" })).total).toBe(40);
    expect((await tagSheetAssets(await office(), { location: "Chemistry Lab 1" })).total).toBe(40);
    expect((await inventoryReports(await office())).assetsByLocation.filter((l) => l.location.startsWith("Chemistry"))).toMatchObject([{ location: "Chemistry Lab 1", count: 40 }]);
  });

  it("stock under two spellings is one line at the desk, a breakage is written off all of it, and the books still add up", async () => {
    await storedStock(ids["ZZ-BKR"]!, 3, "Chemistry Lab 1");
    await storedStock(ids["ZZ-BKR"]!, 2, "chemistry lab 1");
    expect((await deskLab(ids.chem!)).stock).toEqual([{ itemCode: "ZZ-BKR", itemName: "ZZ ZZ-BKR", unit: "piece", quantity: 5 }]);
    const broken = await recordLabBreakage(await lab(), { roomId: ids.chem!, itemCode: "ZZ-BKR", quantity: 4, note: "ZZ dropped" });
    expect(broken).toMatchObject({ delta: -4, location: "Chemistry Lab 1" });
    expect((await deskLab(ids.chem!)).stock.map((s) => s.quantity)).toEqual([1]);
    expect(await stockAddsUp()).toBe(true);
    // A breakage past what the room holds is refused, and nothing moves.
    await storedStock(ids["ZZ-FLK"]!, 2, "Chemistry Lab-1");
    await expect(recordLabBreakage(await lab(), { roomId: ids.chem!, itemCode: "ZZ-FLK", quantity: 3, note: "ZZ dropped" })).rejects.toMatchObject({ key: "inventory.refuseNegativeStock" });
    expect((await db.inventoryStock.findFirstOrThrow({ where: { itemId: ids["ZZ-FLK"], location: "Chemistry Lab-1" } })).quantity).toBe(2);
    // A count of the room is of all that stands in it.
    expect(await stockTake(await office(), { location: "Chemistry Lab-1", counts: [{ itemCode: "ZZ-FLK", counted: 2 }], note: "" })).toMatchObject({ location: "Chemistry Lab 1", adjusted: 0 });
    expect((await db.inventoryStock.findFirstOrThrow({ where: { itemId: ids["ZZ-FLK"], location: "Chemistry Lab 1" } })).quantity).toBe(2);
    expect(await stockAddsUp()).toBe(true);
  });

  it("what is entered from now on is kept under the room's own name, and only that name is offered", async () => {
    expect((await asset("ZZ-NEW-1", "CHEMISTRY LAB - 1")).location).toBe("Chemistry Lab 1");
    expect((await actOnAsset(await office(), "ZZ-NEW-1", { action: "MOVE", location: "physics lab", note: "" })).location).toBe("Physics Lab");
    expect((await actOnAsset(await office(), "ZZ-NEW-1", { action: "MOVE", location: "ZZ Main store", note: "" })).location).toBe("ZZ Main store");
    await adjust("ZZ-BKR", 2, "physics  LAB");
    expect((await deskLab(ids.physics!)).stock.map((s) => s.quantity)).toEqual([2]);
    const setup = inventorySetupSchema.parse(await inventorySetup(await office()));
    expect(setup.locations.filter((l) => /chem/i.test(l))).toEqual(["Chemistry Lab 1"]);
  });

  it("a place no room answers to is listed, said on the pharmacy sheet, and moved to the room the office names", async () => {
    await stored("college", "C", 3, "Chem. first lab");
    const setup = inventorySetupSchema.parse(await inventorySetup(await office()));
    expect(setup.unplaced).toEqual([{ place: "Chem. first lab", assets: 3, items: 0 }, { place: "ZZ Main store", assets: 1, items: 0 }]);
    expect((await equipment()).words).toEqual(["Equipment kept at places that are no room of the college, and so in no laboratory above: 4."]);
    const page = await html(AssetsPage);
    expect(page).toContain(t("inventory.unplacedTitle"));
    expect(page).toContain('value="Chem. first lab"');
    const { POST: placesPost } = await import("@/app/api/v1/admin/inventory/places/route");
    // The door, for somebody of the college's office alone, and a room of the college alone.
    await as("lab", "FACULTY");
    expect((await placesPost(post({ place: "Chem. first lab", roomId: ids.chem }))).status).toBe(403);
    await office();
    expect((await placesPost(post({ place: "Chem. first lab", roomId: "czzzzzzzzzzzzzzzzzzzzzzzz" }))).status).toBe(422);
    const done = await placesPost(post({ place: "Chem. first lab", roomId: ids.chem }));
    expect(done.status).toBe(200);
    expect(await done.json()).toEqual({ place: "Chemistry Lab 1", stockMoved: 0, assetsMoved: 3 });
    expect((await deskLab(ids.chem!)).assets).toHaveLength(43);
    // A place that already is a room is not given away.
    await expect(movePlaceToRoom(await office(), { place: "Chemistry Lab-1", roomId: ids.physics! })).rejects.toMatchObject({ key: "inventory.refusePlaceSettled", status: 409 });
  });

  it("where two rooms share a key only the exact name finds either", async () => {
    await db.room.create({ data: { schoolId: ids.college!, name: "Bio-Lab 2", capacity: 30, kind: "LAB" } });
    const twin = (await db.room.create({ data: { schoolId: ids.college!, name: "Bio Lab 2", capacity: 30, kind: "CLASSROOM" }, select: { id: true } })).id;
    await stored("college", "D", 1, "Bio-Lab 2");
    await stored("college", "E", 2, "bio lab 2");
    const sheet = await equipment();
    expect(sheet.rows.find((r) => r[0] === "Bio-Lab 2")?.[2]).toBe(1);
    expect((await inventorySetup(await office())).unplaced!.map((u) => u.place)).toContain("bio lab 2");
    await db.room.delete({ where: { id: twin } });
    expect((await equipment()).rows.find((r) => r[0] === "Bio-Lab 2")?.[2]).toBe(3);
  });

  it("a room renamed takes with it what was typed another way, and is not renamed onto somebody else's things", async () => {
    await expect(saveRoom(await office(), { id: ids.physics!, name: "zz main-store", capacity: 30, kind: "LAB" })).rejects.toMatchObject({ key: "inventory.refuseRenameOntoStock" });
    await saveRoom(await office(), { id: ids.chem!, name: "Inorganic Lab", capacity: 30, kind: "LAB" });
    expect((await deskLab(ids.chem!)).assets).toHaveLength(43);
    expect(await db.asset.count({ where: { schoolId: ids.college!, location: "Chemistry Lab-1" } })).toBe(0);
    // Back to the other spelling, onto its own things: no refusal.
    await saveRoom(await office(), { id: ids.chem!, name: "Inorganic-Lab", capacity: 30, kind: "LAB" });
    expect((await deskLab(ids.chem!)).assets).toHaveLength(43);
    expect(await stockAddsUp()).toBe(true);
  });

  it("the key joins spellings and no two numbers", async () => {
    const { placeKey } = await import("@/lib/place-key");
    for (const p of ["Chemistry Lab-1", "chemistry lab 1", " Chemistry  Lab 1 ", "Chemistry Lab1", "Chemistry_Lab (1)"]) expect(placeKey(p)).toBe(placeKey("Chemistry Lab 1"));
    expect(placeKey("Lab 1-1")).not.toBe(placeKey("Lab 11"));
    expect(placeKey("C++ Lab")).not.toBe(placeKey("C Lab"));
    expect(placeKey("रसायन प्रयोगशाळा-१")).toBe(placeKey("रसायन प्रयोगशाळा १"));
  });

  it("a school keeps no rooms: its places stay as they are typed", async () => {
    const admin = await as("schoolAdmin", "ADMIN", "school");
    await stored("school", "S", 1, "Science Lab-1");
    await stored("school", "T", 1, "Science Lab 1");
    expect((await listAssets(admin, { location: "Science Lab 1" })).total).toBe(1);
    expect(await inventorySetup(admin)).toMatchObject({ locations: ["Science Lab 1", "Science Lab-1"], rooms: [], unplaced: [] });
    expect(await html(AssetsPage)).not.toContain(t("inventory.unplacedTitle"));
  });
});

describe("MONEY-08: the library's spending goes by the heads on the bills", () => {
  const yearRow = async (y: number) => financeTableSchema.parse(await financeTable(ids.college!, 5)).years.find((r) => r.academicYear === key(y))!;
  let books = "";

  it("books for Rs 4,00,000 billed to the main store are the library's spending, and a chair billed to the library is not", async () => {
    books = (await bill("ZZ Main store", `${NOW}-07-10`, [{ description: "ZZ Books", rupees: 400_000, head: "BOOKS" }])).id;
    await bill("College library", `${NOW}-07-11`, [{ description: "ZZ Chair", rupees: 5_000, head: "FURNITURE" }]);
    expect(await yearRow(NOW)).toMatchObject({ purchasesPaise: R(405_000), libraryPaise: R(400_000), libraryByHeadPaise: R(400_000), unheadedPaise: 0 });
    const table = libraryTableSchema.parse(await libraryTableFor(await office()));
    expect(table).toMatchObject({ expenditurePaise: R(400_000), unheadedPaise: 0, kept: { expenditurePaise: R(400_000) } });
    expect(await html(LibraryPage)).toContain("₹4,00,000");
  });

  it("a year whose bills carry no head reads Not recorded, never nothing, and what carries none is counted beside", async () => {
    await bill("College library", `${THEN}-07-10`, [{ description: "ZZ Old books", rupees: 60_000 }]);
    expect(await yearRow(THEN)).toMatchObject({ purchasesPaise: R(60_000), libraryPaise: 0, libraryByHeadPaise: null, unheadedPaise: R(60_000) });
    const csv = (await accountsReport(await as("accounts", "ACCOUNTS"), "finance-table", t)).csv.trim().split("\r\n");
    expect(csv[0]!.split(",").at(-1)).toBe("Purchases with no head (₹)");
    expect(csv.find((l) => l.startsWith(key(THEN)))).toContain(",Not recorded,");
    expect(csv.find((l) => l.startsWith(key(THEN)))!.split(",").at(-1)).toBe("60000.00");
    await office();
    const page = await html(LibraryPage, { year: key(THEN) });
    expect(page).toContain(`Library spend in ${key(THEN)}`);
    expect(page).toContain("Not recorded");
    expect(page).toContain("Bills of ₹60,000 carry no head yet and are not counted here.");
  });

  it("the office sets the heads of a bill already recorded, a line at a time, and no amount moves", async () => {
    const mixed = await bill("ZZ Main store", `${THEN}-08-10`, [{ description: "ZZ Journals", rupees: 30_000 }, { description: "ZZ Repair of the roof", rupees: 70_000 }]);
    const missing = purchaseRecordsSchema.parse(await listPurchases(await office(), { unheaded: true }));
    expect(missing).toMatchObject({ unheadedTotal: 2 });
    expect(missing.purchases.map((p) => p.id)).not.toContain(books);
    const { POST: headsPost } = await import("@/app/api/v1/admin/inventory/purchases/[purchaseId]/heads/route");
    const send = async (heads: unknown, id = mixed.id) => headsPost(post({ heads }), { params: Promise.resolve({ purchaseId: id }) });
    await office();
    expect((await send(["JOURNALS"])).status).toBe(422);
    expect((await send(["JOURNALS", "ROOFS"])).status).toBe(422);
    expect((await send(["JOURNALS", null])).status).toBe(200);
    expect(await yearRow(THEN)).toMatchObject({ purchasesPaise: R(160_000), libraryByHeadPaise: R(30_000), unheadedPaise: R(130_000) });
    expect((await send(["JOURNALS", "MAINTENANCE"])).status).toBe(200);
    expect(await yearRow(THEN)).toMatchObject({ purchasesPaise: R(160_000), libraryByHeadPaise: R(30_000), unheadedPaise: R(60_000) });
    const row = await db.purchaseRecord.findUniqueOrThrow({ where: { id: mixed.id } });
    expect(row.totalPaise).toBe(R(100_000));
    expect(JSON.parse(row.linesJson)).toEqual([
      { itemCode: null, description: "ZZ Journals", quantity: 1, unitPaise: R(30_000), totalPaise: R(30_000), head: "JOURNALS" },
      { itemCode: null, description: "ZZ Repair of the roof", quantity: 1, unitPaise: R(70_000), totalPaise: R(70_000), head: "MAINTENANCE" },
    ]);
    // The head reads; another college's office does not come to the bill.
    await as("principal", "PRINCIPAL");
    expect((await send([null, null])).status).toBe(403);
    await db.schoolModule.create({ data: { schoolId: ids.older!, module: "INVENTORY" } });
    await as("olderAdmin", "ADMIN", "older");
    expect((await send([null, null])).status).toBe(404);
  });

  it("the purchases page asks for the head at a college, and a school's page is as it was", async () => {
    await office();
    const page = await html(PurchasesPage);
    expect(page).toContain(t("inventory.lineHead", { n: 1 }));
    expect(page).toContain(t("inventory.headsMissing", { n: 1 }));
    const only = await html(PurchasesPage, { heads: "missing" });
    expect(only).toContain("ZZ Old books");
    expect(only).not.toContain("ZZ Repair of the roof");
    const school = () => as("schoolAdmin", "ADMIN", "school");
    const theirs = await bill("Library", `${NOW}-07-10`, [{ description: "ZZ School books", rupees: 100 }], school);
    const schools = await html(PurchasesPage);
    expect(schools).toContain("ZZ School books");
    expect(schools).not.toContain(t("inventory.fieldHead"));
    expect(schools).not.toContain(t("inventory.headNone"));
    await expect(setPurchaseHeads(await school(), theirs.id, { heads: ["BOOKS"] })).rejects.toThrow();
  });
});

describe("CAMPUS-26: a past year's tables are that year's, or say what was not kept", () => {
  /** The entry's figures a hundredth in size: 60 loans and 10 students then, 80 titles; 15 students and 95 titles now. */
  beforeAll(async () => {
    const s = ids.older!;
    const gone = await students("older", "then", 10, THEN, new Date(`${THEN + 1}-05-20T06:00:00Z`));
    const here = await students("older", "now", 15, NOW);
    await db.libraryTitle.createMany({ data: range(95).map((i) => ({ schoolId: s, title: `ZZ Title ${i}` })) });
    const titles = await db.libraryTitle.findMany({ where: { schoolId: s }, select: { id: true } });
    await db.libraryCopy.createMany({ data: titles.map((x, i) => ({ schoolId: s, titleId: x.id, accession: `ZZ-${i}` })) });
    const copy = await db.libraryCopy.findFirstOrThrow({ where: { schoolId: s }, select: { id: true } });
    const member = await db.libraryMember.create({ data: { schoolId: s, membershipId: gone[0]!, kind: "STUDENT_COLLEGE", cardNumber: `ZZGS${STAMP}` }, select: { id: true } });
    const at = new Date(`${THEN}-09-10T06:00:00Z`);
    await db.libraryIssue.createMany({ data: range(60).map(() => ({ schoolId: s, copyId: copy.id, memberId: member.id, issuedAt: at, dueOn: `${THEN}-09-25`, returnedAt: at, issuedByUserId: ids.olderAdmin! })) });
    const hostel = (await db.hostel.create({ data: { schoolId: s, name: "ZZ House", kind: "MIXED" }, select: { id: true } })).id;
    const room = (await db.hostelRoom.create({ data: { schoolId: s, hostelId: hostel, number: "1", beds: 20 }, select: { id: true } })).id;
    const place = (membershipId: string, bed: number, fromDate: string, toDate: string | null) => ({ schoolId: s, membershipId, roomId: room, bed, fromDate, toDate, status: toDate ? "ENDED" : "ACTIVE", ...(toDate ? {} : { activePupilKey: membershipId, activeBedKey: `${room}:${bed}` }), allottedByUserId: ids.olderAdmin! });
    await db.hostelAllotment.createMany({
      data: [
        // Four held a bed on 31 December then, one of them having moved beds that day; a fifth had gone in October, a sixth came in January.
        ...[0, 1, 2].map((i) => place(gone[i]!, i + 1, `${THEN}-07-01`, `${THEN + 1}-05-20`)),
        place(gone[3]!, 4, `${THEN}-07-01`, `${THEN}-12-31`),
        place(gone[3]!, 5, `${THEN}-12-31`, `${THEN + 1}-05-20`),
        place(gone[4]!, 6, `${THEN}-07-01`, `${THEN}-10-10`),
        place(gone[5]!, 7, `${THEN + 1}-01-10`, `${THEN + 1}-05-20`),
        ...here.slice(0, 10).map((m, i) => place(m, i + 1, `${NOW}-07-01`, null)),
      ],
    });
  }, 120_000);

  it("the library then: 6 loans a student, not 4, and the titles not kept, never today's 95", async () => {
    const then = libraryTableSchema.parse(await libraryTableFor(await as("olderAdmin", "ADMIN", "older"), key(THEN)));
    expect(then.issuesPerStudent).toBe(6);
    expect(then.kept).toEqual({ titles: null, copies: null, periodicals: null, theses: null, boundVolumes: null, eResources: null, eResourceClicks: null, members: null, issuesPerStudent: 6, expenditurePaise: null });
    // The older fields are still numbers for whoever parses them as numbers.
    expect([then.titles, then.copies, then.members, then.expenditurePaise].every((n) => typeof n === "number")).toBe(true);
    const now = await libraryTable(ids.older!);
    expect(now).toMatchObject({ academicYear: key(NOW), titles: 95, issuesPerStudent: 0, kept: { titles: 95, copies: 95, members: 0, issuesPerStudent: 0 } });
    expect(await libraryTable(ids.older!, key(NOW))).toEqual(now);
    // A year before the first loan on record, and one not begun, have none to divide.
    expect((await libraryTable(ids.older!, key(THEN - 2))).kept).toMatchObject({ titles: null, issuesPerStudent: null });
    expect((await libraryTable(ids.older!, key(NOW + 1))).kept).toMatchObject({ titles: null, issuesPerStudent: null });
  });

  it("the hostel then: the beds held on 31 December, and how many beds there were not kept", async () => {
    const then = hostelTableSchema.parse(await hostelTableFor(await as("olderAdmin", "ADMIN", "older"), key(THEN)));
    expect(then.kept).toEqual({ onKey: `${THEN}-12-31`, hostels: null, beds: null, occupied: 4, occupancyPercent: null });
    expect(then.boarders).toBe(6);
    const now = await hostelTable(ids.older!);
    expect(now).toMatchObject({ beds: 20, occupied: 10, occupancyPercent: 50, kept: { onKey: TODAY, hostels: 1, beds: 20, occupied: 10, occupancyPercent: 50 } });
    expect((await hostelTable(ids.older!, key(THEN - 2))).kept).toEqual({ onKey: `${THEN - 2}-12-31`, hostels: null, beds: null, occupied: null, occupancyPercent: null });
    expect((await hostelTable(ids.older!, key(NOW + 1))).kept).toMatchObject({ onKey: null, occupied: null });
  });

  it("the two desks open a past year in those words, and the year running as before", async () => {
    await as("olderAdmin", "ADMIN", "older");
    const library = await html(LibraryPage, { year: key(THEN) });
    expect(library).toContain("Not kept for past years");
    expect(library).toContain("6 per student");
    expect(library).not.toContain(">95<");
    expect(await html(LibraryPage)).toContain(">95<");
    const hostel = await html(SquadPage, { year: key(THEN) });
    expect(hostel).toContain(`Beds held on 31/12/${THEN}`);
    expect(hostel).toContain("How many beds there were is not kept for past years.");
    expect(hostel).not.toContain("10 of 20 beds");
    expect(await html(SquadPage)).toContain("10 of 20 beds");
    expect(await html(CampusPage)).toContain("10 of 20 beds");
  });
});

describe("STORES-1: the deposits inside the tiles are said beside them", () => {
  it("of Rs 60,000 demanded and Rs 30,000 collected, Rs 10,000 and Rs 5,000 are deposits, on the accounts page and the principal's", async () => {
    const [m] = await students("college", "fee", 1, NOW);
    const head = async (code: string, kind: string) => (await db.feeHead.create({ data: { schoolId: ids.college!, name: `ZZ ${code}`, code, kind }, select: { id: true } })).id;
    const line = (headId: string, rupees: number) => ({ headId, code: "ZZ", name: "ZZ", grossPaise: R(rupees), concessionPaise: 0 });
    const lines = [line(await head("ZZT", "TUITION"), 50_000), line(await head("ZZD", "CAUTION_DEPOSIT"), 10_000)];
    await db.feeDemand.create({ data: { schoolId: ids.college!, studentMembershipId: m!, academicYearId: ids[`college${NOW}`]!, label: "ZZ Year fee", dueDate: new Date(`${NOW}-07-15T00:00:00Z`), grossPaise: R(60_000), netPaise: R(60_000), paidPaise: R(30_000), status: "PART", linesJson: JSON.stringify(lines) } });
    const o = await accountsOverview(await as("accounts", "ACCOUNTS"));
    expect(o.depositsInFees).toEqual({ demandedPaise: R(10_000), collectedPaise: R(5_000) });
    // No figure moved, and the tile less the deposits is the table's.
    expect(o.collection.map((c) => [c.demandPaise, c.collectedPaise])).toEqual([[R(60_000), R(30_000)]]);
    expect((await financeTable(ids.college!, 1)).years[0]!.feesDemandedPaise).toBe(R(50_000));
    expect(await html(AccountsPage)).toContain("include refundable deposits: ₹10,000 asked for and ₹5,000 of it paid.");
    await as("principal", "PRINCIPAL");
    expect(await html(PrincipalPage)).toContain("Both include refundable deposits (₹10,000 demanded, ₹5,000 paid). The three-year table below shows deposits in columns of their own, not among the fees.");
  });

  it("no deposit is said to be paid out of a scholarship, nor one that went back with a cancelled seat, as the books have it", async () => {
    const [state, gone] = await students("college", "dep", 2, NOW);
    const head = await db.feeHead.findFirstOrThrow({ where: { schoolId: ids.college!, kind: "CAUTION_DEPOSIT" }, select: { id: true } });
    const lines = JSON.stringify([{ headId: head.id, code: "ZZ", name: "ZZ", grossPaise: R(10_000), concessionPaise: 0 }, { headId: "zz-tuition", code: "ZZ", name: "ZZ", grossPaise: R(50_000), concessionPaise: 0 }]);
    const demand = async (m: string, paid: number, status: string) => (await db.feeDemand.create({ data: { schoolId: ids.college!, studentMembershipId: m, academicYearId: ids[`college${NOW}`]!, label: "ZZ Year fee", dueDate: new Date(`${NOW}-07-15T00:00:00Z`), grossPaise: R(60_000), netPaise: R(60_000), paidPaise: R(paid), status, linesJson: lines }, select: { id: true } })).id;
    const pay = (m: string, demandId: string, paid: number, clientId: string) => db.feePayment.create({ data: { schoolId: ids.college!, studentMembershipId: m, amountPaise: R(paid), method: "BANK", status: "PAID", paidAt: new Date(), clientId, allocations: { create: [{ schoolId: ids.college!, demandId, amountPaise: R(paid) }] } } });
    // The State paid the whole of the tuition; the deposit itself is still owed by the family.
    await pay(state!, await demand(state!, 50_000, "PART"), 50_000, `scholarship-zz-${STAMP}`);
    // A seat given up, its deposit given back out of another payment: this year's fee still stands paid in full.
    await pay(gone!, await demand(gone!, 60_000, "PAID"), 60_000, `zz-gapstores-${STAMP}`);
    const departmentId = (await db.department.create({ data: { schoolId: ids.college!, code: "ZZD", name: "ZZ Department" }, select: { id: true } })).id;
    const programmeId = (await db.programme.create({ data: { schoolId: ids.college!, departmentId, code: "ZZP", name: "ZZ Programme", level: "UG", durationYears: 4, regulator: "PCI" }, select: { id: true } })).id;
    const roundId = (await db.admissionRound.create({ data: { schoolId: ids.college!, intakeYear: NOW, kind: "MERIT", name: "ZZ Merit", opensAt: new Date(), closesAt: new Date() }, select: { id: true } })).id;
    await db.collegeApplication.create({ data: { schoolId: ids.college!, roundId, programmeId, number: 1, applicantName: "ZZ Gone", category: "OPEN", quota: "CAP", status: "REFUNDED", admittedMembershipId: gone!, refundPaise: R(10_000) } });
    const o = await accountsOverview(await as("accounts", "ACCOUNTS"));
    // The Rs 10,000 and Rs 5,000 of the case above, and the scholarship holder's Rs 10,000 asked for and not paid.
    expect(o.depositsInFees).toEqual({ demandedPaise: R(20_000), collectedPaise: R(5_000) });
  });
});
