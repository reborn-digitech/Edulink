/**
 * Lists, figures and files that stopped at a fixed number and did not say so (22 December 2026): the asset register,
 * the students a claim or a concession is given to, the scholarships on the principal's page, a long bank statement,
 * the library's overdue loans and fines, the books a library holds, and the download of people. Each case holds the
 * figures of its example, on two ZZ colleges of this file's own.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { fixedAssetRegisterExport, inventorySummary, listAssets, tagSheetAssets } from "@/lib/inventory";
import { renderTagSheetPdf } from "@/lib/asset-tag-pdf";
import { principalCollege } from "@/lib/college-principal";
import { commitBankImport, previewBankImport } from "@/lib/fees-bank-import";
import { matchBankRows } from "@/lib/fees-payments";
import { libraryReports, listFines, overdueLoans, sendOverdueNotices } from "@/lib/library";
import { importIsbnList, libraryTable } from "@/lib/college-campus";
import { councilDocument } from "@/lib/council-filings";
import { GET as peopleExport } from "@/app/(app)/admin/people/export/route";
import { GET as assetsGet } from "@/app/api/v1/admin/inventory/assets/route";
import { GET as overdueGet } from "@/app/api/v1/library/overdue/route";
import { GET as principalGet } from "@/app/api/v1/principal/college/route";
import ScholarshipsPage from "@/app/(app)/accounts/scholarships/page";
import ConcessionsPage from "@/app/(app)/accounts/concessions/page";
import StudentsPage from "@/app/(app)/accounts/students/page";
import AssetsPage from "@/app/(app)/admin/inventory/assets/page";
import LibraryPage from "@/app/(app)/library/page";
import FinesPage from "@/app/(app)/library/fines/page";
import PeoplePage from "@/app/(app)/admin/people/page";

// The pages are drawn to text here, with no app around them: a toast and the router do nothing.
vi.mock("@/components/ui/toast", async (importOriginal) => ({ ...(await importOriginal<object>()), useToast: () => ({ toast: () => undefined }) }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<object>()), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, prefetch: () => undefined }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

// The notices of 800 loans are counted here, not delivered: writing each one took longer than every other case together.
vi.mock("@/lib/notify", async (importOriginal) => ({ ...(await importOriginal<object>()), notify: async () => undefined, notifyGuardians: async () => undefined }));

// Vitest compiles the app's .tsx with the classic JSX runtime (React.createElement), which Next does not.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const S = String(STAMP).slice(-6);
const TODAY = todayKey("Asia/Kolkata");
const ids = { main: "", roll: "", year: "", admin: "", principal: "", accounts: "", librarian: "", rollAdmin: "", rollAccounts: "", student: "", member: "", schools: [] as string[], users: [] as string[] };
const uid = (tag: string, n: number) => `zzgl${tag}${STAMP}${String(n).padStart(5, "0")}`;
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

async function as(userId: string, role: string, schoolId: string) {
  __resetCookies();
  __setHeaders({});
  await createSession(userId, { schoolId, role: role as never });
  return (await getSession())!;
}
const markup = async (page: Promise<React.ReactNode>) => renderToStaticMarkup((await page) as React.ReactElement);
const asks = (p: Record<string, string> = {}) => ({ searchParams: Promise.resolve(p) }) as never;

beforeAll(async () => {
  const mk = async (tag: string) => {
    const s = await db.school.create({ data: { name: `ZZ Gap limits ${tag} ${STAMP}`, slug: `zz-gap-limits-${tag.toLowerCase()}-${STAMP}`, code: `ZGL${tag[0]}${S}`, contactEmail: `zz-gap-limits-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE" }, select: { id: true } });
    ids.schools.push(s.id);
    return s.id;
  };
  ids.main = await mk("Main");
  ids.roll = await mk("Roll");
  await db.schoolModule.createMany({ data: ["ACADEMICS", "SCHOLARSHIPS", "LIBRARY", "INVENTORY"].flatMap((module) => [{ schoolId: ids.main, module }, { schoolId: ids.roll, module }]) });
  await db.academicYear.create({ data: { schoolId: ids.main, name: "2025–26", startDate: new Date("2025-06-01T00:00:00Z"), endDate: new Date("2026-05-31T00:00:00Z") } });
  ids.year = (await db.academicYear.create({ data: { schoolId: ids.main, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  const person = async (who: string, role: string, schoolId: string) => {
    const u = await db.user.create({ data: { name: `ZZ Gap ${who}`, email: `zz-gap-limits-${who.toLowerCase()}-${STAMP}@test.invalid` }, select: { id: true } });
    ids.users.push(u.id);
    await db.membership.create({ data: { userId: u.id, schoolId, role, status: "ACTIVE" } });
    return u.id;
  };
  ids.admin = await person("Admin", "ADMIN", ids.main);
  ids.principal = await person("Principal", "PRINCIPAL", ids.main);
  ids.accounts = await person("Accounts", "ACCOUNTS", ids.main);
  ids.librarian = await person("Librarian", "LIBRARIAN", ids.main);
  ids.rollAdmin = await person("RollAdmin", "ADMIN", ids.roll);
  ids.rollAccounts = await person("RollAccounts", "ACCOUNTS", ids.roll);
  // The roll: 5,800 memberships, the two above among them. A person holds up to five roles here, so that 1,160 accounts
  // are enough (each one made is one to remove); the student of EXTRA-L02 is the 1,160th by name.
  const people = [
    ...range(1160).map((n) => ({ id: uid("s", n), schoolId: ids.roll, name: n === 1160 ? "Zubin Wagh" : `Student ${String(n).padStart(5, "0")}`, code: `ZGLS${S}${String(n).padStart(5, "0")}` })),
    ...range(50).map((n) => ({ id: uid("m", n), schoolId: ids.main, name: `Main ${n}`, code: `ZGLM${S}${String(n).padStart(5, "0")}` })),
  ];
  ids.users.push(...people.map((p) => p.id));
  await db.user.createMany({ data: people.map((p) => ({ id: p.id, name: `ZZ ${p.name}`, email: `${p.id}@test.invalid` })) });
  await db.membership.createMany({ data: people.map((p) => ({ id: `${p.id}m`, userId: p.id, schoolId: p.schoolId, role: "STUDENT", status: "ACTIVE", studentCode: p.code })) });
  const more = ["FACULTY", "HOD", "LIBRARIAN", "WARDEN"].flatMap((role) => range(1160).map((n) => ({ userId: uid("s", n), schoolId: ids.roll, role, status: "ACTIVE" })));
  await db.membership.createMany({ data: more.slice(0, 5798 - 1160) });
  ids.student = `${uid("s", 1160)}m`;
  ids.member = `${uid("m", 1)}m`;
}, 480_000);

afterAll(async () => {
  __resetCookies();
  if (ids.users.length) await db.session.deleteMany({ where: { userId: { in: ids.users } } });
  if (ids.schools.length) await db.school.deleteMany({ where: { id: { in: ids.schools } } });
  if (ids.users.length) await db.user.deleteMany({ where: { id: { in: ids.users } } });
  await db.$disconnect();
}, 480_000);

describe("the asset register at 2,600 assets of Rs 10,000 (CAMPUS-01)", () => {
  beforeAll(async () => {
    await db.asset.createMany({ data: range(2600).map((n) => ({ schoolId: ids.main, tagNumber: `ZZ-${String(n).padStart(4, "0")}`, name: n === 2600 ? "ZZ Last microscope" : "ZZ Bench", costPaise: 10_000_00, location: "ZZ Hall", depreciationMethod: "NONE" })) });
  }, 60_000);

  it("gives the auditor all 2,600 lines, worth Rs 2 crore 60 lakh, the total of the stores' front page", async () => {
    const ctx = await as(ids.admin, "ADMIN", ids.main);
    const file = await fixedAssetRegisterExport(ctx);
    expect(file.rows).toBe(2600);
    expect(file.csv.trim().split("\r\n")).toHaveLength(2601);
    expect(file.csv.match(/10000\.00,NONE/g)).toHaveLength(2600);
    expect(new Set(file.csv.match(/ZZ-\d{4}/g)).size).toBe(2600);
    const list = await listAssets(ctx);
    expect(list.costPaise).toBe(2_60_00_000_00);
    expect(list.costPaise).toBe((await inventorySummary(ctx)).costPaise);
  }, 60_000);

  it("says on the page and at the door that the list is cut, and the search reaches the last asset", async () => {
    await as(ids.admin, "ADMIN", ids.main);
    const page = await markup(AssetsPage(asks()));
    expect(page).toContain("The first 2000 of 2600 assets are listed here");
    expect(page).not.toContain("ZZ Last microscope");
    expect(await markup(AssetsPage(asks({ q: "microscope" })))).toContain("ZZ-2600");
    const door = (await (await assetsGet(new Request("http://localhost/api/v1/admin/inventory/assets"))).json()) as { assets: unknown[]; total: number };
    expect([door.assets.length, door.total]).toEqual([2000, 2600]);
    const found = (await (await assetsGet(new Request("http://localhost/api/v1/admin/inventory/assets?q=zz-2600"))).json()) as { assets: { tagNumber: string }[] };
    expect(found.assets.map((a) => a.tagNumber)).toEqual(["ZZ-2600"]);
    // An asset disposed of is listed but is in neither amount, and the sentence over a cut list says so.
    const gone = await db.asset.create({ data: { schoolId: ids.main, tagNumber: "ZZ-2601", name: "ZZ Sold bench", costPaise: 10_000_00, location: "ZZ Hall", depreciationMethod: "NONE", status: "DISPOSED" }, select: { id: true } });
    const list = await listAssets(await as(ids.admin, "ADMIN", ids.main));
    expect([list.total, list.costPaise]).toEqual([2601, 2_60_00_000_00]);
    expect(await markup(AssetsPage(asks()))).toContain("not counting the assets disposed of");
    await db.asset.delete({ where: { id: gone.id } });
  }, 120_000);

  it("prints every tag, 400 to a file, each file linked from the page", async () => {
    const ctx = await as(ids.admin, "ADMIN", ids.main);
    const tags = new Set<string>();
    for (const part of range(7)) for (const a of (await tagSheetAssets(ctx, { part })).assets) tags.add(a.tagNumber);
    expect(tags.size).toBe(2600);
    expect(await markup(AssetsPage(asks()))).toContain("/api/v1/admin/inventory/tag-sheet?part=7");
    // The line that says which tags a file holds costs no page: 24 labels to a page, as on a sheet that is not cut.
    const sheet = await tagSheetAssets(ctx, { part: 7 });
    expect([sheet.from, sheet.assets.length, sheet.total]).toEqual([2401, 200, 2600]);
    const pages = async (total: number) => (await renderTagSheetPdf({ ...sheet, total, locale: "en" })).toString("latin1").match(/\/Type \/Page\b/g)?.length;
    expect([await pages(2600), await pages(200)]).toEqual([9, 9]);
  }, 120_000);
});

describe("a student late in the alphabet of a long roll (EXTRA-L02)", () => {
  it("is found by name, and the claim, the concession and the ledger open for them", async () => {
    await as(ids.rollAccounts, "ACCOUNTS", ids.roll);
    for (const [path, page] of [["/accounts/scholarships", ScholarshipsPage], ["/accounts/concessions", ConcessionsPage], ["/accounts/students", StudentsPage]] as const) {
      expect(await markup(page(asks({ find: "zubin" }))), path).toContain(`${path}?student=${ids.student}`);
    }
    for (const page of [ScholarshipsPage, ConcessionsPage]) {
      const html = await markup(page(asks({ student: ids.student })));
      expect(html).toContain("ZZ Zubin Wagh");
      expect(html).toContain(`name="studentMembershipId" value="${ids.student}"`);
      // With nobody chosen there is no form to send.
      expect(await markup(page(asks()))).not.toContain('name="studentMembershipId"');
    }
  }, 120_000);

  it("never opens a student of another college", async () => {
    await as(ids.rollAccounts, "ACCOUNTS", ids.roll);
    expect(await markup(ScholarshipsPage(asks({ student: ids.member })))).not.toContain(ids.member);
  }, 60_000);
});

describe("the scholarships on the principal's page (EXTRA-L04)", () => {
  it("are this year's alone, Rs 60 lakh and not Rs 150 lakh, and carry the year", async () => {
    const claim = (n: number, academicYear: string) => ({ schoolId: ids.main, studentMembershipId: `${uid("m", n)}m`, scheme: "PMS_SC", academicYear, status: "DISBURSED", expectedPaise: 2_00_000_00, sanctionedPaise: 2_00_000_00, disbursedPaise: 2_00_000_00 });
    await db.scholarshipClaim.createMany({ data: [...range(45).map((n) => claim(n, "2025-26")), ...range(30).map((n) => claim(n, "2026-27")), { ...claim(31, "2026-27"), status: "APPLIED", sanctionedPaise: null as never, disbursedPaise: null as never }] });
    // The three-year table counts the money by the day it reached the bank: scholarships.ts puts one payment on the ledger for each claim.
    const credit = (n: number, academicYear: string, on: string) => ({ id: uid(`p${academicYear.slice(2, 4)}`, n), schoolId: ids.main, studentMembershipId: `${uid("m", n)}m`, amountPaise: 2_00_000_00, method: "BANK", status: "PAID", clientId: `scholarship-zz-${academicYear}-${n}`, paidAt: new Date(`${on}T06:00:00Z`) });
    const credits = [...range(45).map((n) => credit(n, "2025-26", "2026-02-10")), ...range(30).map((n) => credit(n, "2026-27", "2026-12-10"))];
    await db.feePayment.createMany({ data: credits });
    const ctx = await as(ids.principal, "PRINCIPAL", ids.main);
    const c = await principalCollege(ctx);
    expect(c.glance.scholarships?.disbursedPaise).toBe(60_00_000_00);
    // None stands as sanctioned: the thirty are paid, so the sum beside that count is nothing (it was theirs, 23 December 2026).
    expect(c.glance.scholarships).toEqual({ year: "2026–27", applied: 1, sanctioned: 0, disbursed: 30, sanctionedPaise: 0, disbursedPaise: 60_00_000_00 });
    expect(c.money.finance.find((y) => y.academicYear === "2026-27")?.scholarshipsDisbursedPaise).toBe(60_00_000_00);
    const door = (await (await principalGet()).json()) as { scholarships: unknown };
    expect(door.scholarships).toEqual({ year: "2026–27", applied: 1, sanctioned: 0, disbursed: 30, disbursedPaise: 60_00_000_00 });
    await db.feePayment.deleteMany({ where: { id: { in: credits.map((x) => x.id) } } });
  }, 120_000);
});

describe("a bank statement of 2,600 payments (EXTRA-L09)", () => {
  const lines = range(2600).map((n) => `01/09/2026,NEFT ZGLM${S}${String((n % 50) + 1).padStart(5, "0")} FEES,ZGLN${S}${String(n).padStart(6, "0")},25000.00`);
  const HEAD = "Date,Description,Reference,Credit";

  it("is refused whole, with its number of lines, and nothing is recorded", async () => {
    const ctx = await as(ids.accounts, "ACCOUNTS", ids.main);
    const text = [HEAD, ...lines].join("\n");
    await expect(previewBankImport(ctx, text)).rejects.toMatchObject({ key: "officeBulk.bankTooManyLines", vars: { lines: 2600, max: 2000 } });
    await expect(commitBankImport(ctx, text, (e) => e.key)).rejects.toMatchObject({ key: "officeBulk.bankTooManyLines" });
    await expect(previewBankImport(ctx, `${HEAD}\n01/09/2026,${"x".repeat(500_000)},R1,1`)).rejects.toMatchObject({ key: "officeBulk.bankTextTooLong" });
    expect(await db.feePayment.count({ where: { schoolId: ids.main } })).toBe(0);
  }, 60_000);

  it("is refused whole where the families' UPI claims are matched against it too", async () => {
    const ctx = await as(ids.accounts, "ACCOUNTS", ids.main);
    await expect(matchBankRows(ctx, [HEAD, ...lines].join("\n"))).rejects.toMatchObject({ key: "officeBulk.bankTooManyLines", vars: { lines: 2600, max: 2000 } });
    await expect(matchBankRows(ctx, `UTR,Amount\n${"x".repeat(200_000)},1`)).rejects.toMatchObject({ key: "officeBulk.bankTextTooLong" });
    expect((await matchBankRows(ctx, [HEAD, ...lines.slice(0, 2000)].join("\n"))).matches).toHaveLength(2000);
  }, 60_000);

  it("is read to its last line in two parts", async () => {
    const ctx = await as(ids.accounts, "ACCOUNTS", ids.main);
    const parts = [lines.slice(0, 1300), lines.slice(1300)];
    let paise = 0;
    for (const p of parts) for (const l of (await previewBankImport(ctx, [HEAD, ...p].join("\n"))).lines) if (l.outcome === "new") paise += l.amountPaise ?? 0;
    expect(paise).toBe(6_50_00_000_00);
  }, 60_000);
});

describe("the library of 5,000 titles", () => {
  const D = (n: number) => addDaysToKey(TODAY, -n);
  beforeAll(async () => {
    await db.libraryTitle.createMany({ data: range(5000).map((n) => ({ id: uid("t", n), schoolId: ids.main, title: `ZZ Book ${n}` })) });
    await db.libraryCopy.createMany({ data: range(5000).map((n) => ({ id: uid("c", n), schoolId: ids.main, titleId: uid("t", n), accession: `ZZC${n}`, status: n <= 800 ? "ISSUED" : "AVAILABLE" })) });
    await db.libraryMember.create({ data: { id: uid("b", 1), schoolId: ids.main, membershipId: ids.member, kind: "STUDENT_COLLEGE", cardNumber: `ZZCARD${S}1` } });
    // 800 loans overdue, and 900 returned ones each with a fine of Rs 20: the newest 500 paid with the fees, the oldest 400 not.
    await db.libraryIssue.createMany({ data: range(800).map((n) => ({ id: uid("o", n), schoolId: ids.main, copyId: uid("c", n), memberId: uid("b", 1), dueOn: D((n % 90) + 1), issuedByUserId: ids.librarian })) });
    await db.libraryIssue.createMany({ data: range(900).map((n) => ({ id: uid("r", n), schoolId: ids.main, copyId: uid("c", 1000 + n), memberId: uid("b", 1), dueOn: D(120), returnedAt: new Date(), issuedByUserId: ids.librarian })) });
    await db.feeDemand.createMany({ data: range(900).map((n) => ({ id: uid("d", n), schoolId: ids.main, studentMembershipId: ids.member, academicYearId: ids.year, label: `ZZ fine ${n}`, dueDate: new Date("2026-09-01T00:00:00Z"), grossPaise: 20_00, netPaise: 20_00, paidPaise: n > 400 ? 20_00 : 0, status: n > 400 ? "PAID" : "OPEN" })) });
    await db.libraryFine.createMany({ data: range(900).map((n) => ({ id: uid("e", n), schoolId: ids.main, issueId: uid("r", n), memberId: uid("b", 1), paise: 20_00, reason: "OVERDUE", raisedByUserId: ids.librarian, demandId: uid("d", n), createdAt: new Date(Date.UTC(2026, 6, 1) + n * 60_000) })) });
  }, 480_000);

  it("shows Rs 8,000 of fines due and 800 loans overdue, on the desk as on the reports (EXTRA-L07)", async () => {
    const ctx = await as(ids.librarian, "LIBRARIAN", ids.main);
    const fines = await listFines(ctx, "DUE");
    expect(fines.duePaise).toBe(8_000_00);
    expect(fines.items).toHaveLength(400);
    expect((await listFines(ctx, "ALL")).duePaise).toBe(8_000_00);
    const reports = await libraryReports(ctx);
    expect([reports.totals.overdue, reports.totals.duePaise]).toEqual([800, 8_000_00]);
    const desk = await markup(LibraryPage(asks()));
    expect(desk).toMatch(/>800</);
    expect(desk).not.toMatch(/>500</);
    const door = (await (await overdueGet(new Request("http://localhost/api/v1/library/overdue?page=2"))).json()) as { items: { id: string }[]; total: number };
    expect([door.items.length, door.total]).toEqual([300, 800]);
    const first = await overdueLoans(ctx);
    expect(new Set([...first.items, ...door.items].map((l) => l.id)).size).toBe(800);
    expect(await markup(FinesPage(asks({ all: "1" })))).toContain("/library/fines?all=1&amp;page=2");
  }, 120_000);

  it("tells all 800 borrowers, 500 at most to a press, and says how many are left (EXTRA-L07)", async () => {
    const ctx = await as(ids.librarian, "LIBRARIAN", ids.main);
    const today = todayKey("Asia/Kolkata");
    // 280 of the 800 were told this morning, so that 520 are left for two presses.
    await db.libraryIssue.updateMany({ where: { schoolId: ids.main, id: { gte: uid("o", 1), lte: uid("o", 280) } }, data: { noticedOn: today } });
    expect(await sendOverdueNotices(ctx)).toEqual({ sent: 500, already: 280, left: 20 });
    expect(await sendOverdueNotices(ctx)).toEqual({ sent: 20, already: 780, left: 0 });
    expect(await db.libraryIssue.count({ where: { schoolId: ids.main, returnedAt: null, noticedOn: today } })).toBe(800);
  }, 600_000);

  it("counts the 5,040 titles it holds after a list of 300 of which 40 arrived, and the members still here (EXTRA-C06)", async () => {
    const ctx = await as(ids.librarian, "LIBRARIAN", ids.main);
    const isbn = (n: number) => {
      const body = `978${String(100_000_000 + n)}`;
      return `${body}${(10 - ([...body].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10}`;
    };
    expect((await importIsbnList(ctx, range(300).map((n) => `${isbn(n)},ZZ Pasted ${n}`).join("\n"))).added).toBe(300);
    const pasted = await db.libraryTitle.findMany({ where: { schoolId: ids.main, title: { startsWith: "ZZ Pasted" } }, select: { id: true }, orderBy: { id: "asc" } });
    await db.libraryCopy.createMany({ data: pasted.slice(0, 40).map((p, i) => ({ schoolId: ids.main, titleId: p.id, accession: `ZZP${i}` })) });
    // One whose only copies are lost and withdrawn is not held either; a borrower who left is not a member.
    await db.libraryCopy.createMany({ data: [{ schoolId: ids.main, titleId: pasted[41]!.id, accession: "ZZPL", status: "LOST" }, { schoolId: ids.main, titleId: pasted[41]!.id, accession: "ZZPW", status: "WITHDRAWN" }] });
    await db.libraryMember.create({ data: { schoolId: ids.main, membershipId: `${uid("m", 50)}m`, kind: "STUDENT_COLLEGE", cardNumber: `ZZCARD${S}2` } });
    await db.membership.update({ where: { id: `${uid("m", 50)}m` }, data: { leftAt: new Date() } });
    const counts = async () => {
      const table = await libraryTable(ids.main);
      const totals = (await libraryReports(ctx)).totals;
      const bci = (await councilDocument(ids.main, "BCI_RETURN", 2026, null, { snapshot: "live" })).figures;
      return { table: table.titles, reports: totals.titles, bci: bci.titles, copies: [table.copies, totals.copies, bci.volumes], members: [table.members, totals.members] };
    };
    expect(await counts()).toEqual({ table: 5040, reports: 5040, bci: 5040, copies: [5040, 5040, 5040], members: [1, 1] });
    // A journal is a periodical and no book: one rule on the library's year, its reports and the council's return.
    await db.libraryTitle.create({ data: { schoolId: ids.main, title: "ZZ Journal of Law", category: "PERIODICAL" } });
    expect(await counts()).toMatchObject({ table: 5040, reports: 5040, bci: 5040 });
    expect((await libraryTable(ids.main)).kept!.periodicals).toBe(1);
    // A school's own page is as it was: its catalogue, and every card.
    await db.school.update({ where: { id: ids.main }, data: { kind: "SCHOOL" } });
    expect((await libraryReports(ctx)).totals).toMatchObject({ titles: 5301, members: 2 });
    await db.school.update({ where: { id: ids.main }, data: { kind: "COLLEGE" } });
  }, 120_000);
});

describe("the download of 5,800 people (EXTRA-L10)", () => {
  it("holds everybody in two files whose names say so, and the page links both", async () => {
    await as(ids.rollAdmin, "ADMIN", ids.roll);
    const get = async (part: string) => {
      const res = await peopleExport(new Request(`http://localhost/admin/people/export?${part}`));
      return { name: res.headers.get("content-disposition") ?? "", people: (await res.text()).match(/[\w-]+@test\.invalid,[A-Z]+/g) ?? [] };
    };
    const [one, two] = [await get(""), await get("part=2")];
    expect(new Set([...one.people, ...two.people]).size).toBe(5800);
    expect([one.people.length, two.people.length]).toEqual([5000, 800]);
    expect([one.name, two.name].map((n) => /part-\d-of-\d/.exec(n)?.[0])).toEqual(["part-1-of-2", "part-2-of-2"]);
    const page = await markup(PeoplePage(asks()));
    expect(page).toContain("People in this list: 5800. A file holds 5000");
    expect(page).toContain("part=2");
  }, 120_000);
});
