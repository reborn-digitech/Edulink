/**
 * THE ACCOUNTS DESK'S, THE LIBRARY'S AND THE HOSTEL'S PAGES AS THEY READ (30 December 2026): a membership renewed ahead
 * still runs; a card read without boxes gives no instruction; a copy marked seen that is in no count says why; a wrong day
 * of a fault is said at its own line; a box, a tab and a column of a paper that were cut are whole.
 *
 * A scratch ZZ college of this suite's own, removed by id in afterAll. The clock stands on 30 December 2026.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { FEE_PROPOSAL_ADMISSIONS, eResourceSchema, libraryStockTakeSchema, type FeeProposalSave } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { libraryTable, listEResources, saveEResource } from "@/lib/college-campus";
import { feeProposal, saveFeeProposal } from "@/lib/fee-proposal";
import { feeProposalDocument } from "@/lib/fee-proposal-pdf";
import { renderFilingPdf } from "@/lib/iqac-pdf";
import { createCollegeStructure } from "@/lib/college-fees";
import { createTitle, issueCopy, returnCopy, stockTake, stockTakeAction, stockTakeSeen, updateCopy } from "@/lib/library";
import { noteRemittance } from "@/lib/university-dues";
import { FORM_IDLE } from "@/lib/form-state";
import { stockSeenAction } from "@/app/(app)/library/actions";
import { safetyEventAction } from "@/app/(app)/admin/safety-register/actions";
import EResourcePage from "@/app/(app)/library/e-resources/[resourceId]/page";
import EResourcesPage from "@/app/(app)/library/e-resources/page";
import StockPage from "@/app/(app)/library/stock/page";
import LibraryDeskPage from "@/app/(app)/library/page";
import StockTakePage from "@/app/(app)/library/stocktake/page";
import FeeProposalPage from "@/app/(app)/accounts/fee-proposal/page";
import StructuresPage from "@/app/(app)/accounts/structures/page";
import UniversityPage from "@/app/(app)/accounts/university/page";
import YearAccountPage from "@/app/(app)/accounts/year/page";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (real) => ({ ...(await real<typeof import("next/navigation")>()), useRouter: () => ({ refresh: () => undefined, push: () => undefined }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/toast", () => ({ useToast: () => ({ toast: () => "toast-id", dismiss: () => undefined }) }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = process.hrtime.bigint().toString(36);
const NOW = new Date("2026-12-30T06:00:00Z");
const MAIL = (who: string) => `zz-gapmend4-money-${who.toLowerCase()}-${STAMP}@test.invalid`;
const R = (rupees: number) => rupees * 100;
const LONG = "BECOMP · Computer Engineering and Data Science (ZZ)";
const ids: Record<string, string> = {};
const users: string[] = [];

async function as(who: string, role: string, at = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[at]!, role: role as never });
  const session = await getSession();
  if (!session?.membershipId) throw new Error(`no session for ${who} as ${role}`);
  return session;
}
const librarian = () => as("librarian", "LIBRARIAN");
const accounts = () => as("accounts", "ACCOUNTS");
const principal = () => as("principal", "PRINCIPAL");
async function html(page: (props: never) => Promise<React.ReactNode>, searchParams: Record<string, string> = {}, params: Record<string, string> = {}): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(React.Fragment, null, await page({ searchParams: Promise.resolve(searchParams), params: Promise.resolve(params) } as never)));
  let out = "";
  for await (const chunk of prelude) out += String(chunk);
  return out.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("<!-- -->", "");
}
const words = (page: string) => page.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const formOf = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return form;
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  ids.college = (await db.school.create({ data: { name: `ZZ Gap mend4 money ${STAMP}`, slug: `zz-gap-mend4-money-${STAMP}`, code: `ZM4${STAMP}`, contactEmail: MAIL("college"), timezone: "Asia/Kolkata", kind: "COLLEGE", region: "Maharashtra", streamsJson: JSON.stringify(["ENGINEERING"]), isTestFixture: true }, select: { id: true } })).id;
  const schoolId = ids.college;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "LIBRARY", "HOSTEL", "IQAC", "SCHOLARSHIPS"].map((module) => ({ schoolId, module })) });
  ids.year = (await db.academicYear.create({ data: { schoolId, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  for (const [who, role] of [["librarian", "LIBRARIAN"], ["accounts", "ACCOUNTS"], ["principal", "PRINCIPAL"], ["iqac", "IQAC"], ["warden", "WARDEN"], ["student", "STUDENT"]] as const) {
    ids[who] = (await db.user.create({ data: { name: `ZZ Mend4 ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("2004-01-01T00:00:00Z") }, select: { id: true } })).id;
    users.push(ids[who]!);
    ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId, role, status: "ACTIVE", studentCode: role === "STUDENT" ? `ZM4${STAMP}` : null }, select: { id: true } })).id;
  }
  // A school whose library the same librarian keeps: what is said of a copy there.
  ids.school = (await db.school.create({ data: { name: `ZZ Gap mend4 school ${STAMP}`, slug: `zz-gap-mend4-school-${STAMP}`, code: `ZS4${STAMP}`, contactEmail: MAIL("school"), timezone: "Asia/Kolkata", kind: "SCHOOL", isTestFixture: true }, select: { id: true } })).id;
  await db.schoolModule.create({ data: { schoolId: ids.school, module: "LIBRARY" } });
  await db.membership.create({ data: { userId: ids.librarian!, schoolId: ids.school, role: "LIBRARIAN", status: "ACTIVE" } });
  const departmentId = (await db.department.create({ data: { schoolId, name: "ZZ Computing", code: "ZZC" }, select: { id: true } })).id;
  const [code, name] = LONG.split(" · ") as [string, string];
  ids.programme = (await db.programme.create({ data: { schoolId, departmentId, code, name, level: "UG", durationYears: 4, regulator: "AICTE" }, select: { id: true } })).id;
  ids.uni = (await db.feeHead.create({ data: { schoolId, name: "ZZ university share", code: "ZZUNI", kind: "UNIVERSITY" }, select: { id: true } })).id;
  ids.tuition = (await db.feeHead.create({ data: { schoolId, name: "ZZ tuition", code: "ZZTUI", kind: "TUITION" }, select: { id: true } })).id;
  ids.hostel = (await db.hostel.create({ data: { schoolId, name: "ZZ Hill house", kind: "BOYS", wardenMembershipId: ids.wardenM!, capacity: 8 }, select: { id: true } })).id;
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
  if (ids.college) await db.school.deleteMany({ where: { id: ids.college } });
  if (ids.school) await db.school.deleteMany({ where: { id: ids.school } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 60_000);

describe("vmoney1: a membership renewed ahead still runs", () => {
  const save = async (more: object) => saveEResource(await librarian(), { name: "ZZ IEEE Xplore", url: "https://example.org/", kind: "DATABASE", ...more } as never);
  const term = (validFrom: string, validUntil: string, costPaise = R(130_000)) => ({ validFrom, validUntil, costPaise });
  const seen = async () => eResourceSchema.parse((await listEResources(await librarian())).items.find((e) => e.name === "ZZ IEEE Xplore")).membership!;

  it("says until when it runs and until when it is renewed, and is counted and paid for as before", async () => {
    ids.ieee = (await save({ memberNumber: "IEEE/2025/7781", ...term("2026-01-01", "2027-01-15", R(120_000)) })).id;
    expect(await seen()).toMatchObject({ standing: "RUNNING" });
    expect(await seen()).not.toHaveProperty("runs");
    await save({ renew: true, ...term("2027-01-16", "2027-12-31") });
    expect(await seen()).toMatchObject({ standing: "RUNNING", validFrom: "2027-01-16", runs: { until: "2027-01-15", renewedUntil: "2027-12-31", againFrom: null } });
    await librarian();
    const list = words(await html(EResourcesPage));
    expect(list).toContain("runs until 15/01/2027, renewed until 31/12/2027");
    expect(list).not.toContain("starts on");
    expect(words(await html(EResourcePage, {}, { resourceId: ids.ieee! }))).toContain("The membership runs until 15/01/2027, renewed until 31/12/2027.");
    expect(await libraryTable(ids.college!)).toMatchObject({ eResources: 1 });
  });

  it("the edges: its last day, the first day of the new one, a gap between the two, and two renewals ahead", async () => {
    const on = async (iso: string) => {
      vi.setSystemTime(new Date(iso));
      try {
        return await seen();
      } finally {
        vi.setSystemTime(NOW);
      }
    };
    expect((await on("2027-01-15T18:00:00Z")).runs?.until).toBe("2027-01-15");
    const next = await on("2027-01-15T19:00:00Z");
    expect([next.standing, next.runs]).toEqual(["RUNNING", undefined]);
    await save({ renew: true, ...term("2028-01-01", "2028-12-31") });
    expect((await seen()).runs).toEqual({ until: "2027-01-15", renewedUntil: "2028-12-31", againFrom: null });
    await save({ takeBack: true });
    await save({ takeBack: true });
    await save({ renew: true, ...term("2027-02-01", "2027-12-31") });
    expect((await seen()).runs).toEqual({ until: "2027-01-15", renewedUntil: null, againFrom: "2027-02-01" });
    await librarian();
    expect(words(await html(EResourcesPage))).toContain("runs until 15/01/2027, starts again on 01/02/2027");
    // Between the two it runs on no day.
    const gap = await on("2027-01-20T06:00:00Z");
    expect([gap.standing, gap.runs]).toEqual(["COMING", undefined]);
  });
});

describe("vmoney4 and vmoney6: the library's desk", () => {
  const mark = async (accession: string) => {
    await librarian();
    return stockSeenAction(FORM_IDLE, formOf({ back: "/library/stocktake", accession }));
  };

  it("says of a copy that is in no count why, and what to do, and leaves the count as it is", async () => {
    await createTitle(await librarian(), { isbn: null, title: "ZZ Structures", author: "ZZ Author", publisher: "", year: null, subject: "", language: "EN", category: "GENERAL", copies: ["1", "2", "3", "4"].map((n) => ({ accession: `ZS-${n}`, rack: "" })) } as never);
    const copy = async (accession: string) => (await db.libraryCopy.findFirstOrThrow({ where: { schoolId: ids.college!, accession }, select: { id: true } })).id;
    await issueCopy(await librarian(), { accession: "ZS-1", membershipId: ids.studentM! });
    await updateCopy(await librarian(), await copy("ZS-2"), { status: "WITHDRAWN", withdrawnReason: "ZZ torn" });
    await updateCopy(await librarian(), await copy("ZS-3"), { status: "LOST" });
    // The database writes a copy's own day by its clock, which is not the case's.
    await db.libraryCopy.updateMany({ where: { schoolId: ids.college! }, data: { createdAt: new Date("2026-12-01T00:00:00Z") } });
    await stockTakeAction(await librarian(), "START");
    expect(await mark("ZS-4")).toMatchObject({ ok: true, message: "ZS-4 seen: 1 of 1." });
    const lent = await mark("ZS-1");
    expect(lent).toMatchObject({ ok: true, note: "ZS-1 stands as lent, so it is not counted. Take it back at the desk: it then counts as seen." });
    expect(lent.message).toBeUndefined();
    expect((await mark("ZS-2")).note).toBe("ZS-2 is withdrawn, so it is not counted. If the library is to keep it, put its state right on the book's page.");
    expect((await mark("ZS-3")).note).toBe("ZS-3 is marked as lost, so it is not counted. Put its state right on the book's page: it then counts as seen.");
    expect(libraryStockTakeSchema.parse(await stockTakeSeen(await librarian(), "ZS-1"))).toMatchObject({ seen: 1, total: 1, marked: { accession: "ZS-1", notCounted: "LENT" } });
    // What the sentences promise.
    await returnCopy(await librarian(), { accession: "ZS-1", condition: "GOOD" } as never);
    await updateCopy(await librarian(), await copy("ZS-3"), { status: "AVAILABLE" });
    expect(await stockTake(await librarian())).toMatchObject({ seen: 3, total: 3 });
    await createTitle(await librarian(), { isbn: null, title: "ZZ Late", author: "ZZ Author", publisher: "", year: null, subject: "", language: "EN", category: "GENERAL", copies: [{ accession: "ZS-9", rack: "" }] } as never);
    await db.libraryCopy.updateMany({ where: { schoolId: ids.college!, accession: "ZS-9" }, data: { createdAt: new Date("2026-12-30T07:00:00Z") } });
    expect((await mark("ZS-9")).note).toBe("ZS-9 was added after this stock-take began, so it is not counted in it.");
  });

  it("a school's count takes in a copy added after it began, so only a withdrawn one is said to be left out", async () => {
    const atSchool = () => as("librarian", "LIBRARIAN", "school");
    await stockTakeAction(await atSchool(), "START");
    await createTitle(await atSchool(), { isbn: null, title: "ZZ School late", author: "ZZ Author", publisher: "", year: null, subject: "", language: "EN", category: "GENERAL", copies: [{ accession: "ZP-1", rack: "" }, { accession: "ZP-2", rack: "" }] } as never);
    await db.libraryCopy.updateMany({ where: { schoolId: ids.school! }, data: { createdAt: new Date("2026-12-30T07:00:00Z") } });
    await updateCopy(await atSchool(), (await db.libraryCopy.findFirstOrThrow({ where: { schoolId: ids.school!, accession: "ZP-2" }, select: { id: true } })).id, { status: "WITHDRAWN" });
    expect(await stockTakeSeen(await atSchool(), "ZP-1")).toMatchObject({ seen: 1, total: 1, marked: { accession: "ZP-1", notCounted: null } });
    expect(await stockTakeSeen(await atSchool(), "ZP-2")).toMatchObject({ seen: 1, total: 1, marked: { accession: "ZP-2", notCounted: "WITHDRAWN" } });
  });

  it("its tabs go on to a second line, the stock's among them", async () => {
    await librarian();
    const nav = (await html(StockPage)).match(/<nav[^>]*aria-label="[^"]*"[^>]*>[\s\S]*?<\/nav>/g)!.find((n) => n.includes('href="/library/stock"'))!;
    expect(nav.match(/<ul class="([^"]*)"/)![1]).toContain("flex-wrap");
    expect(nav).toMatch(/href="\/library\/stock"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/library\/stock"/);
  });

  it("who reads the library's figures is given no instruction", async () => {
    await as("iqac", "IQAC");
    expect(words(await html(StockTakePage))).not.toContain("Start a stock-take");
    expect(words(await html(EResourcesPage))).not.toContain("Add one, or correct a link");
    expect(words(await html(EResourcePage, {}, { resourceId: ids.ieee! }))).not.toContain("Never write a password");
    const stock = words(await html(StockPage));
    expect(stock).not.toContain("Choose the department on the book's page");
    expect(stock).toContain("No number of AICTE's can be worked out");
    expect(stock).not.toContain("can be typed above");
    await principal();
    expect(words(await html(LibraryDeskPage))).not.toContain("to lend it or take it back");
    await librarian();
    expect(words(await html(StockPage))).toContain("can be typed above");
    expect(words(await html(LibraryDeskPage))).toContain("to lend it or take it back");
    expect(words(await html(StockTakePage))).toContain("Start a stock-take");
  });
});

describe("vmoney5: the sample colleges' borrowers", () => {
  it("are written as the college's own kind, on a second run too", () => {
    for (const file of ["scripts/demo-college-engineering.ts", "scripts/demo-college-stream.ts"]) {
      const rows = readFileSync(file, "utf8").split("\n").filter((l) => l.includes("db.libraryMember.upsert("));
      expect(rows.length, file).toBeGreaterThan(0);
      for (const row of rows) expect(row.match(/kind: "STUDENT_COLLEGE"/g), file).toHaveLength(2);
    }
  });
});

describe("vmoney7: a fault put right too early", () => {
  it("is refused at its own line, with an empty line before it", async () => {
    await as("warden", "WARDEN");
    const fields = { kind: "HOSTEL_CHECK", hostelId: ids.hostel!, at: "2026-12-28T10:00", what: "ZZ fans and roof", faultLines: "5" };
    const line = (n: number, right: string) => ({ [`item${n}`]: "FAN", [`where${n}`]: `ZZ ${n}`, [`right${n}`]: right });
    const at = async (more: Record<string, string>) => {
      const s = await safetyEventAction(FORM_IDLE, formOf({ ...fields, ...more }));
      return [s.ok, s.field];
    };
    expect(await at({ ...line(0, "2026-12-29"), ...line(3, "2026-12-27") })).toEqual([false, "right3"]);
    expect(await at(line(1, "2026-12-31"))).toEqual([false, "right1"]);
    expect(await at({ ...line(1, "2026-12-29"), where2: "ZZ 2" })).toEqual([false, "item2"]);
    // Saved, the entry opens on its own page.
    const opened = await at({ ...line(0, "2026-12-28"), ...line(3, "2026-12-30") }).then(() => null, (e: { digest?: string }) => e.digest);
    expect(opened).toMatch(/^NEXT_REDIRECT;\w+;\/admin\/safety-register\/[^;?]+\?saved=1;/);
  });
});

describe("vmoney2 and vmoney9: the structures and the university's payments", () => {
  it("with no structure yet, the principal is not sent to a form that is not on the page", async () => {
    await principal();
    expect(await html(StructuresPage)).not.toContain("#new-structure");
    await accounts();
    expect(await html(StructuresPage)).toContain('href="#new-structure"');
  });

  it("an amount that must stand is not said to be free to leave empty", async () => {
    await createCollegeStructure(await accounts(), { programmeId: ids.programme!, yearOfStudy: 1, category: "OPEN", approvalRef: "ZZ/ORDER/1", approvedPaise: R(80_000), name: "ZZ first year", terms: [{ label: "ZZ Term", dueDateKey: "2026-07-15", lines: [{ headId: ids.tuition!, amountPaise: R(80_000) }] }], lateFeeSlabs: [] } as never);
    const made = await db.feeStructure.findFirstOrThrow({ where: { schoolId: ids.college! }, select: { id: true } });
    const page = await html(StructuresPage, { order: made.id });
    const order = page.slice(page.indexOf('id="fee-order"'), page.indexOf('id="new-structure"'));
    expect(order).toContain('name="approvedPaise"');
    expect(order).not.toContain("Left empty, the fee is not compared.");
    expect(page.slice(page.indexOf('id="new-structure"'))).toContain("Left empty, the fee is not compared.");
  });

  it("the note of a payment stands on a line of its own", async () => {
    await noteRemittance(await accounts(), { academicYearId: ids.year!, headId: ids.uni!, amountPaise: R(20_000), paidOn: "2026-12-10", reference: "ZZNEFT1", note: "ZZ exam fee, odd semester" });
    expect(await html(UniversityPage)).toContain('<span class="block">ZZ exam fee, odd semester</span>');
  });
});

describe("vmoney3, vmoney8 and vmoney10: the fee proposal", () => {
  const YEAR = 2027;
  const put = async (part: FeeProposalSave["part"], body: object = {}) => {
    const v = (await feeProposal(await accounts(), YEAR)).versions;
    const version = { SENT: v.sent, ORDERS: v.orders, COURSES: v.courses, LINES: v.lines, STUDENTS: v.students, FILL: v.courses, START: "", REMOVE: "" }[part];
    return saveFeeProposal(await accounts(), { part, year: YEAR, version, ...body } as FeeProposalSave);
  };
  const course = (more: object = {}) => ({ programmeId: ids.programme!, yearOfStudy: 1, askedPaise: R(95_00_000), interimPaise: null, finalPaise: null, ...more });
  /** What tells a reader to do a thing the page gives them no box for. */
  const TELLS = /\b[Tt]ype (0|those|the|what|them)\b|choose another year|A new row is offered|note here what|empty the day|compare every figure|Make the structures first/;
  const read = async (who: () => Promise<ActiveContext>, page: (props: never) => Promise<React.ReactNode> = FeeProposalPage) => {
    await who();
    return words(await html(page, { year: String(YEAR) }));
  };

  it("before it is sent: the desk is told what to type, the principal what each card shows", async () => {
    await put("START");
    await put("COURSES", { courses: [course()] });
    expect(await read(accounts)).toMatch(TELLS);
    const principals = await read(principal);
    expect(principals.match(TELLS)).toBeNull();
    for (const said of ["what was asked and what was ordered", "\"Not typed\" means that no amount was given", "A dash means that no number was given", "and under which number"]) expect(principals).toContain(said);
  });

  it("before anything is ordered, the course's box has room for its name", async () => {
    await accounts();
    const page = await html(FeeProposalPage, { year: String(YEAR) });
    // Three boxes in a row of five columns before anything is ordered: the course's takes three of them.
    const cell = page.slice(0, page.indexOf('name="course_0"')).match(/<div class="space-y-1\.5[^"]*"/g)!.at(-1);
    expect(cell).toContain("lg:col-span-3");
  });

  it("the paper: no word of a table runs into the next column, with the longest name, every kind of admission and amounts in crores", async () => {
    await put("STUDENTS", { studentsYear: 2026, students: FEE_PROPOSAL_ADMISSIONS.map((admissionKind, i) => ({ programmeId: ids.programme!, admissionKind, students: 1000 + i })) });
    const { lines } = await feeProposal(await accounts(), YEAR);
    await put("LINES", { lines: Object.fromEntries(lines.map((l) => [l.code, 1_234_567_890_50])) });
    await put("SENT", { sentOn: "2026-12-29", applicationNumber: "ZZFRA/2027/1", lateCause: "ZZ the audit ended late" });
    await put("COURSES", { courses: [course({ interimPaise: 9_876_543_50, finalPaise: 9_999_999_99 })] });
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await getDocument({ data: new Uint8Array(await renderFilingPdf(await feeProposalDocument(await accounts(), YEAR))), verbosity: 0 }).promise;
    const touching: string[] = [];
    const texts: string[] = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const items = (await (await pdf.getPage(n)).getTextContent()).items.flatMap((x) => ("str" in x && x.str.trim() ? [{ text: x.str, x: x.transform[4] as number, y: Math.round(x.transform[5] as number), end: (x.transform[4] as number) + x.width }] : []));
      texts.push(...items.map((i) => i.text.trim()));
      for (const a of items) {
        const next = items.filter((b) => b !== a && b.y === a.y && b.x >= a.x).sort((b, c) => b.x - c.x)[0];
        if (next && next.x - a.end < 2 && !/\s$/.test(a.text)) touching.push(`${a.text}|${next.text}`);
      }
      for (const i of items) if (i.end > 552) touching.push(`${i.text}|edge`);
    }
    // What touches is read as one text ("ManagementNRI"), so each stands as a text of its own.
    expect(texts).toEqual(expect.arrayContaining(["CAP", "Management", "NRI", "Minority", "Admission", "Total", "1000", "1006", "₹95,00,000", "₹98,76,543.50", "₹99,99,999.99", "₹1,23,45,67,890.50", "Typed"]));
    expect(touching).toEqual([]);
  });

  it("after it is sent and ordered: what is closed to the desk speaks as to a reader, and the principal still reads no instruction", async () => {
    const desk = await read(accounts);
    expect(desk).toContain("\"Not typed\" means that no amount was given");
    expect(desk).not.toContain("Type 0 where there was no");
    await put("ORDERS", { interimOrderOn: null, finalOrderOn: "2026-12-30", reviewAskedOn: null });
    const principals = await read(principal);
    expect(principals.match(TELLS)).toBeNull();
    expect(principals).toContain("Here stand the days of the orders and their papers");
    // The pages beside it that are read without boxes.
    for (const page of [UniversityPage, YearAccountPage]) expect((await read(principal, page as never)).match(TELLS)).toBeNull();
  });
});
