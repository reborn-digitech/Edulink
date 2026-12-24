/**
 * The public page a college keeps under the technical council's mandatory disclosure (gaps of the college side, 23
 * December 2026), each fault held by its entry's own example.
 *
 *   EXTRA-Q14  the page listed the technical programmes alone beside the teachers, the results and the placement of the
 *              whole college
 *   MONEY-06   its finance section said that finance is not recorded, at a college that keeps its accounts here
 *
 * Scratch ZZ colleges of this suite's own, removed afterwards by the ids collected. Y is the academic year now running.
 */
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { disclosureSchema, FILING_TEXT as L } from "@edulink/contracts";
import { __resetCookies } from "./stubs/next-headers";
import { createSession } from "@/lib/session";
import { buildFiling, disclosureDocument, publishedDisclosure, type FilingDocument } from "@/lib/iqac-filings";
import { GET as disclosureGet, POST as disclosurePost } from "@/app/api/v1/iqac/disclosure/route";
import DisclosurePage from "@/app/public/disclosure/[slug]/page";
import { DisclosureCard } from "@/components/iqac/disclosure-card";
import { ToastProvider } from "@/components/ui/toast";
import { renderFilingPdf } from "@/lib/iqac-pdf";

// The page and the card are JSX, which this test build turns into React.createElement calls.
(globalThis as { React?: unknown }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const now = new Date();
const Y = now.getUTCFullYear() - (now.getUTCMonth() < 5 ? 1 : 0);
const key = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
const R = (rupees: number) => rupees * 100;
const schools: string[] = [];
const users: string[] = [];
const companies: string[] = [];
let n = 0;

async function college(name: string, streams: string[]): Promise<{ id: string; slug: string }> {
  n += 1;
  const s = await db.school.create({ data: { name: `ZZ Gap disclosure ${name} ${STAMP}`, slug: `zz-gap-disclosure-${n}-${STAMP}`, code: `ZGD${n}${TAIL}`, contactEmail: `zz-gap-disclosure-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(streams) }, select: { id: true, slug: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "PLACEMENT", "IQAC", "EXAMS"].map((module) => ({ schoolId: s.id, module })) });
  return s;
}
/** `count` people of one role, named by `name` and their number; their membership ids in order. */
async function people(schoolId: string, role: string, count: number, name: string, departmentId?: string): Promise<string[]> {
  const made = Array.from({ length: count }, () => `zzgd${STAMP}${(n += 1)}`);
  users.push(...made);
  await db.user.createMany({ data: made.map((id, i) => ({ id, name: `ZZ ${name} ${i + 1}`, email: `${id}@test.invalid`, prefs: "{}" })) });
  await db.membership.createMany({ data: made.map((id) => ({ id: `${id}m`, userId: id, schoolId, role: role as never, status: "ACTIVE" as const })) });
  if (departmentId) await db.departmentFaculty.createMany({ data: made.map((id) => ({ schoolId, departmentId, membershipId: `${id}m` })) });
  return made.map((id) => `${id}m`);
}
const department = async (schoolId: string, code: string) => (await db.department.create({ data: { schoolId, code, name: `ZZ Gap ${code}` }, select: { id: true } })).id;
async function programme(schoolId: string, departmentId: string, code: string, data: { level?: string; durationYears: number; intake: number; regulator: string; stream: string; archivedAt?: Date }) {
  const programmeId = (await db.programme.create({ data: { schoolId, departmentId, code, name: `ZZ Gap ${code}`, level: "UG", ...data }, select: { id: true } })).id;
  const schemeId = (await db.scheme.create({ data: { schoolId, programmeId, name: `ZZ Gap ${code} scheme`, effectiveYear: Y - 4 }, select: { id: true } })).id;
  return { departmentId, programmeId, schemeId, durationYears: data.durationYears };
}
type Programme = Awaited<ReturnType<typeof programme>>;
const seat = (schoolId: string, p: Programme, students: string[], entryYear: number, yearOfStudy = 1) => db.studentProgramme.createMany({ data: students.map((studentMembershipId) => ({ schoolId, studentMembershipId, programmeId: p.programmeId, schemeId: p.schemeId, entryYear, yearOfStudy })) });
const sectionOf = (d: FilingDocument, heading: string) => d.sections.find((s) => s.heading === heading)!;
const names = (d: FilingDocument) => sectionOf(d, L.faculty).table!.rows.map((r) => String(r[0]));

afterAll(async () => {
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (companies.length) await db.company.deleteMany({ where: { id: { in: companies } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 240_000);

describe("EXTRA-Q14: the page of a college with other programmes is of its technical ones", () => {
  let id = "";
  let slug = "";
  let doc: FilingDocument;
  beforeAll(async () => {
    ({ id, slug } = await college("mixed", ["ARTS", "MANAGEMENT"]));
    const [arts, management, languages] = [await department(id, "ZARTS"), await department(id, "ZMGMT"), await department(id, "ZLANG")];
    const ba = await programme(id, arts, "ZBA", { durationYears: 3, intake: 400, regulator: "UGC", stream: "ARTS" });
    // 120 seats this year; the letter of the year before gave 90.
    const mba = await programme(id, management, "ZMBA", { level: "PG", durationYears: 2, intake: 120, regulator: "AICTE", stream: "MANAGEMENT" });
    await db.filingWorksheet.create({ data: { schoolId: id, kind: "APPROVED_SEATS", year: Y - 1, itemsJson: JSON.stringify({ [mba.programmeId]: { seats: 90, letter: null, letterOn: null } }) } });
    await db.filingWorksheet.create({ data: { schoolId: id, kind: "APPROVED_SEATS", year: Y, itemsJson: JSON.stringify({ [mba.programmeId]: { seats: 120, letter: null, letterOn: null } }) } });
    await people(id, "FACULTY", 40, "Arts lecturer", arts);
    const own = await people(id, "FACULTY", 8, "Management lecturer", management);
    // The ninth heads the department and holds no link to it.
    const [head] = await people(id, "HOD", 1, "Management head");
    await db.department.update({ where: { id: management }, data: { hodMembershipId: head! } });
    await db.facultyRecord.create({ data: { schoolId: id, membershipId: own[0]!, designation: "PROFESSOR", highestQualification: "PHD", appointment: "REGULAR" } });
    await people(id, "PRINCIPAL", 1, "Principal");
    // One with no department, and one in a department that runs no programme: counted on the page, not named.
    await people(id, "FACULTY", 1, "Nowhere lecturer");
    await people(id, "FACULTY", 1, "Language lecturer", languages);

    // 180 students in management: 90 in each year. 50 of arts beside them, in their last year.
    const second = await people(id, "STUDENT", 90, "Mba two");
    await seat(id, mba, second, Y - 1, 2);
    await seat(id, mba, await people(id, "STUDENT", 90, "Mba one"), Y, 1);
    const artsLast = await people(id, "STUDENT", 50, "Arts three");
    await seat(id, ba, artsLast, Y - 2, 3);

    // The results of the year: 30 of 40 of management passed, and none of the 50 of arts.
    const term = (await db.academicTerm.create({ data: { schoolId: id, name: "ZZ even", academicYear: key(Y), startsOn: `${Y + 1}-01-05`, endsOn: `${Y + 1}-05-31`, registrationOpensOn: `${Y + 1}-01-05`, registrationClosesOn: `${Y + 1}-01-05` }, select: { id: true } })).id;
    const session = (await db.examSession.create({ data: { schoolId: id, name: "ZZ summer", termId: term, status: "PUBLISHED" }, select: { id: true } })).id;
    const run = (await db.resultRun.create({ data: { schoolId: id, sessionId: session, number: 1, status: "PUBLISHED", publishedAt: new Date(), computedByUserId: "zz" }, select: { id: true } })).id;
    const course = async (p: Programme) => (await db.course.create({ data: { schoolId: id, schemeId: p.schemeId, code: `ZZ${p.durationYears * 2}${p === mba ? "M" : "A"}`, name: "ZZ last paper", semester: p.durationYears * 2 }, select: { id: true } })).id;
    const row = (studentMembershipId: string, courseId: string, passed: boolean) => ({ schoolId: id, runId: run, studentMembershipId, courseId, creditsTenths: 40, totalMilli: 50_000, maxMilli: 100_000, grade: passed ? "B" : "F", pointsTenths: passed ? 70 : 0, status: passed ? "PASS" : "FAIL" });
    const [lastOfMba, lastOfBa] = [await course(mba), await course(ba)];
    await db.courseResult.createMany({ data: [...second.slice(0, 40).map((s, i) => row(s, lastOfMba, i < 30)), ...artsLast.map((s) => row(s, lastOfBa, false))] });

    // Placement of the batch: 20 of management, 5 of arts; the cell marked 12 of the 20 as jobs.
    n += 1;
    const company = (await db.company.create({ data: { name: `ZZ Gap Disclosure Works ${STAMP}`, identifier: `ZZGD${n}${STAMP}`, pointOfContact: "ZZ" }, select: { id: true } })).id;
    companies.push(company);
    const drive = (await db.drive.create({ data: { schoolId: id, companyId: company, kind: "ON_CAMPUS", title: "ZZ Gap drive", packageMinRupees: 600_000, packageMaxRupees: 600_000, createdByUserId: "zz" }, select: { id: true } })).id;
    await db.offer.createMany({ data: [...second.slice(0, 20).map((s, i) => ({ s, kind: i < 12 ? "JOB" : null })), ...artsLast.slice(0, 5).map((s) => ({ s, kind: null }))].map(({ s, kind }) => ({ schoolId: id, driveId: drive, studentMembershipId: s, packageRupees: 600_000, byUserId: "zz", kind })) });
    doc = (await disclosureDocument(id, Y)).document;
  }, 240_000);

  it("lists 180 students and 9 teachers, 20 students for each, not 49 teachers and 3.7", () => {
    expect(sectionOf(doc, L.programmes).table!.rows).toEqual([["ZMBA", "ZZ Gap ZMBA", "PG", 2, 120, 180]]);
    const listed = names(doc);
    const teachers = listed.filter((x) => !x.startsWith("ZZ Principal"));
    expect(teachers).toHaveLength(9);
    expect(teachers).toContain("ZZ Management head 1");
    expect(180 / teachers.length).toBe(20);
    // The head of the whole college stays on it.
    expect(listed).toHaveLength(10);
  });

  it("the principal stays on it when the record puts them in the arts department, and one who was principal before does not", async () => {
    const arts = (await db.department.findFirstOrThrow({ where: { schoolId: id, code: "ZARTS" }, select: { id: true } })).id;
    const principal = await db.membership.findFirstOrThrow({ where: { schoolId: id, role: "PRINCIPAL" }, select: { id: true } });
    await db.facultyRecord.create({ data: { schoolId: id, membershipId: principal.id, departmentId: arts, designation: "PROFESSOR", highestQualification: "PHD", appointment: "REGULAR" } });
    // Principal until last year, a lecturer of arts again since.
    const [back] = await people(id, "FACULTY", 1, "Former principal", arts);
    const old = await db.membership.create({ data: { userId: back!.slice(0, -1), schoolId: id, role: "PRINCIPAL", status: "SUSPENDED", leftAt: new Date(`${Y - 1}-01-10T06:00:00Z`) }, select: { id: true } });
    try {
      const listed = names((await disclosureDocument(id, Y)).document);
      expect(listed).toContain("ZZ Principal 1");
      expect(listed).not.toContain("ZZ Former principal 1");
      expect(listed).toHaveLength(10);
    } finally {
      await db.facultyRecord.deleteMany({ where: { schoolId: id, membershipId: principal.id } });
      await db.membership.deleteMany({ where: { schoolId: id, id: { in: [old.id, back!] } } });
    }
  }, 60_000);

  it("one who belongs to arts and heads it, and looks after management beside it, is of arts alone, as in the ratio", async () => {
    const [arts, management] = await Promise.all(["ZARTS", "ZMGMT"].map((code) => db.department.findFirstOrThrow({ where: { schoolId: id, code }, select: { id: true, hodMembershipId: true } }))) as [{ id: string; hodMembershipId: string | null }, { id: string; hodMembershipId: string | null }];
    const [both] = await people(id, "HOD", 1, "Head of both", arts.id);
    try {
      await db.department.updateMany({ where: { id: { in: [arts.id, management.id] } }, data: { hodMembershipId: both! } });
      const listed = names((await disclosureDocument(id, Y)).document);
      expect(listed).not.toContain("ZZ Head of both 1");
      // Linked to neither, they are of the first of the two by its code, and that is arts too.
      await db.departmentFaculty.deleteMany({ where: { schoolId: id, membershipId: both! } });
      expect(names((await disclosureDocument(id, Y)).document)).not.toContain("ZZ Head of both 1");
      // Management alone left to them: theirs.
      await db.department.update({ where: { id: arts.id }, data: { hodMembershipId: null } });
      expect(names((await disclosureDocument(id, Y)).document)).toContain("ZZ Head of both 1");
    } finally {
      await db.department.update({ where: { id: arts.id }, data: { hodMembershipId: arts.hodMembershipId } });
      await db.department.update({ where: { id: management.id }, data: { hodMembershipId: management.hodMembershipId } });
      await db.membership.deleteMany({ where: { schoolId: id, id: both! } });
    }
  }, 60_000);

  it("counts the two teachers whom no department places, without their names, and says whose the tables are", () => {
    expect(sectionOf(doc, L.faculty).paragraphs).toEqual([`${L.teachersNoDepartment}: 2`]);
    expect(JSON.stringify(doc)).not.toContain("Nowhere lecturer");
    expect(JSON.stringify(doc)).not.toContain("Language lecturer");
    expect(sectionOf(doc, L.whoIsCounted).rows![0]).toEqual([L.disclosureScope, L.disclosureScopeText]);
  });

  it("gives the results and the placement of the management degree alone, and how many offers are not marked", () => {
    expect(sectionOf(doc, L.results).table!.rows.at(-1)).toEqual([key(Y), 40, 30, 75]);
    const placement = sectionOf(doc, L.placement);
    expect(placement.table!.rows.map((r) => r.slice(1))).toEqual([[90, 20, 0, 600_000]]);
    expect(placement.paragraphs).toEqual([`${L.batch} ${Y + 1}, ${L.offersNotMarked}: 8`]);
  });

  it("four placed students give no median on the page anyone opens, as it would be somebody's own pay; five do, and the council's filing always does", async () => {
    const all = await db.offer.findMany({ where: { schoolId: id }, orderBy: { id: "asc" }, select: { id: true, kind: true } });
    const placement = async (n: number, of: "TODAY" | "YEAR") => {
      await db.offer.updateMany({ where: { id: { in: all.map((o) => o.id) } }, data: { declinedAt: new Date() } });
      await db.offer.updateMany({ where: { id: { in: all.filter((o) => o.kind === "JOB").slice(0, n).map((o) => o.id) } }, data: { declinedAt: null } });
      return sectionOf((await disclosureDocument(id, Y, new Date(), of)).document, L.placement).table!.rows.map((r) => r.slice(1));
    };
    try {
      expect(await placement(4, "TODAY")).toEqual([[90, 4, 0, L.medianOfFew]]);
      expect(await placement(4, "YEAR")).toEqual([[90, 4, 0, 600_000]]);
      expect(await placement(5, "TODAY")).toEqual([[90, 5, 0, 600_000]]);
      expect(await placement(0, "TODAY")).toEqual([[90, 0, 0, L.notRecorded]]);
    } finally {
      await db.offer.updateMany({ where: { id: { in: all.map((o) => o.id) } }, data: { declinedAt: null } });
    }
  }, 60_000);

  it("the filing of a past year says the same of its teachers, and prints that year's seats", async () => {
    const built = await buildFiling(id, "AICTE_DISCLOSURE", Y - 1, null);
    expect(built.figures).toMatchObject({ programmes: 1, intake: 90, faculty: 10 });
    const filed = JSON.parse(built.body) as FilingDocument;
    expect(names(filed)).not.toContain("ZZ Arts lecturer 1");
    // Nobody ticks anything for a filing: it says only that the statements are not attached.
    expect(sectionOf(filed, L.finance).paragraphs).toEqual([L.financeNotAttached]);
    expect((await renderFilingPdf(filed)).subarray(0, 5).toString()).toBe("%PDF-");
  }, 60_000);

  it("the page anyone opens shows it", async () => {
    const [iqac] = await people(id, "IQAC", 1, "Coordinator");
    __resetCookies();
    await createSession(iqac!.slice(0, -1), { schoolId: id, role: "IQAC" as never });
    expect((await disclosurePost(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ publish: true }) }))).status).toBe(200);
    __resetCookies();
    const html = renderToStaticMarkup(await DisclosurePage({ params: Promise.resolve({ slug }) }));
    expect(html).toContain("ZZ Management lecturer 8");
    expect(html).not.toContain("ZZ Arts lecturer");
    expect(html).toContain("in no department that runs a programme: 2");
  }, 60_000);
});

describe("EXTRA-Q14: whose programmes are the technical council's", () => {
  it("a technical programme closed within the year keeps its department's teachers in that year's filing, beside its last students, and is not on the page of the day", async () => {
    const { id } = await college("closed", ["ARTS", "ENGINEERING"]);
    const [computing, arts] = [await department(id, "ZCOMP"), await department(id, "ZARTS")];
    await programme(id, arts, "ZBA", { durationYears: 3, intake: 60, regulator: "UGC", stream: "ARTS" });
    const closed = await programme(id, computing, "ZBE", { durationYears: 4, intake: 60, regulator: "AICTE", stream: "ENGINEERING", archivedAt: new Date(`${Y}-07-10T06:00:00Z`) });
    await people(id, "FACULTY", 2, "Computing", computing);
    await people(id, "FACULTY", 1, "Arts", arts);
    const last = await people(id, "STUDENT", 3, "Last batch");
    await seat(id, closed, last, Y - 4, 4);
    await db.membership.updateMany({ where: { id: { in: last } }, data: { leftAt: new Date(`${Y}-07-01T06:00:00Z`) } });
    const { document } = await disclosureDocument(id, Y, new Date(), "YEAR");
    expect(names(document)).toEqual(["ZZ Computing 1", "ZZ Computing 2"]);
    expect(sectionOf(document, L.programmes).table!.rows.map((r) => r[0])).toEqual(["ZBE"]);
    const { document: page } = await disclosureDocument(id, Y);
    // None running is said as such, and never as something the college has not recorded.
    expect(sectionOf(page, L.programmes)).toEqual({ heading: L.programmes, paragraphs: [L.noneOpen] });
    expect(sectionOf(page, L.faculty)).toEqual({ heading: L.faculty, paragraphs: [L.noneOpen, `${L.teachersNoDepartment}: 2`] });
  });

  it("a college of technical programmes alone keeps every teacher, one of a department without a programme too, and no line is added", async () => {
    const { id } = await college("technical", ["ENGINEERING"]);
    const [mechanical, basic] = [await department(id, "ZMECH"), await department(id, "ZBSH")];
    await programme(id, mechanical, "ZBE", { durationYears: 4, intake: 60, regulator: "AICTE", stream: "ENGINEERING" });
    await people(id, "FACULTY", 2, "Mechanical", mechanical);
    await people(id, "FACULTY", 1, "Physics", basic);
    await people(id, "FACULTY", 1, "Unplaced");
    const { document } = await disclosureDocument(id, Y);
    expect(names(document)).toEqual(["ZZ Mechanical 1", "ZZ Mechanical 2", "ZZ Physics 1", "ZZ Unplaced 1"]);
    expect(sectionOf(document, L.faculty).paragraphs).toBeUndefined();
    expect(sectionOf(document, L.whoIsCounted).rows!.map(([k]) => k)).toEqual([L.countedStudentsDay, L.countedTeachersDay]);
  }, 60_000);

  it("pharmacy beside engineering is left out, with its teachers; a college of pharmacy alone keeps its page", async () => {
    const both = await college("both", ["ENGINEERING", "PHARMACY"]);
    const [mechanical, pharmacy] = [await department(both.id, "ZMECH"), await department(both.id, "ZPHAR")];
    await programme(both.id, mechanical, "ZBE", { durationYears: 4, intake: 60, regulator: "AICTE", stream: "ENGINEERING" });
    await programme(both.id, pharmacy, "ZBPH", { durationYears: 4, intake: 60, regulator: "PCI", stream: "PHARMACY" });
    await people(both.id, "FACULTY", 1, "Mechanical", mechanical);
    await people(both.id, "FACULTY", 1, "Pharmacist", pharmacy);
    const mixed = await disclosureDocument(both.id, Y);
    expect(mixed.figures).toMatchObject({ programmes: 1, intake: 60, faculty: 1 });
    expect(JSON.stringify(mixed.document)).not.toContain("Pharmacist");

    const alone = await college("pharmacy", ["PHARMACY"]);
    const dept = await department(alone.id, "ZPHAR");
    await programme(alone.id, dept, "ZBPH", { durationYears: 4, intake: 60, regulator: "PCI", stream: "PHARMACY" });
    await people(alone.id, "FACULTY", 2, "Pharmacist", dept);
    expect((await disclosureDocument(alone.id, Y)).figures).toMatchObject({ programmes: 1, intake: 60, faculty: 2 });
  }, 60_000);
});

describe("MONEY-06: the finance section", () => {
  let id = "";
  let slug = "";
  let iqac = "";
  const as = async () => {
    __resetCookies();
    await createSession(iqac.slice(0, -1), { schoolId: id, role: "IQAC" as never });
  };
  const post = async (body: unknown) => {
    await as();
    const res = await disclosurePost(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    expect(res.status).toBe(200);
    return disclosureSchema.parse(await res.json());
  };
  const finance = async () => (await publishedDisclosure(slug))!.sections.find((s) => s.heading.startsWith("Finance"))!;

  beforeAll(async () => {
    ({ id, slug } = await college("ledger", ["MANAGEMENT"]));
    [iqac] = (await people(id, "IQAC", 1, "Ledger coordinator")) as [string];
    // Five years on record: the one running, one opened ahead, and three that are over.
    await db.academicYear.createMany({ data: [Y + 1, Y, Y - 1, Y - 2, Y - 3].map((y) => ({ schoolId: id, name: key(y), startDate: new Date(`${y}-06-01T00:00:00Z`), endDate: new Date(`${y + 1}-05-31T00:00:00Z`), isCurrent: y === Y })) });
    const payers = await people(id, "STUDENT", 10, "Payer");
    const paid = (s: string, rupees: number, on: string, clientId: string | null = null) => ({ schoolId: id, studentMembershipId: s, amountPaise: R(rupees), method: "BANK", status: "PAID", paidAt: new Date(`${on}T06:00:00Z`), reference: "ZZUTR", clientId });
    await db.feePayment.createMany({
      data: [
        // Rs 3 crore in fees in the year that is over; Rs 40 lakh from a scholarship; Rs 5 lakh in the year now running.
        ...payers.map((s) => paid(s, 3_000_000, `${Y - 1}-08-10`)),
        paid(payers[0]!, 4_000_000, `${Y - 1}-11-10`, `scholarship-zz-${STAMP}`),
        paid(payers[0]!, 500_000, `${Y}-06-15`),
      ],
    });
    await db.payrollRun.createMany({ data: ["07", "08"].map((m) => ({ schoolId: id, month: `${Y - 1}-${m}`, status: "PAID", grossPaise: BigInt(R(9_000_000)), employerPaise: BigInt(R(1_000_000)) })) });
    const bill = (y: number, lines: { rupees: number; head?: string }[]) => ({ schoolId: id, vendorName: "ZZ Books", dateKey: `${y}-09-01`, invoiceRef: `ZZ${y}`, location: "ZZ Library", totalPaise: R(lines.reduce((a, l) => a + l.rupees, 0)), linesJson: JSON.stringify(lines.map((l) => ({ name: "ZZ", qty: 1, totalPaise: R(l.rupees), ...(l.head ? { head: l.head } : {}) }))) });
    // The year that is over has a head on every bill; the one before has a bill without.
    await db.purchaseRecord.createMany({ data: [bill(Y - 1, [{ rupees: 250_000, head: "BOOKS" }, { rupees: 50_000, head: "FURNITURE" }]), bill(Y - 2, [{ rupees: 100_000, head: "BOOKS" }]), bill(Y - 2, [{ rupees: 20_000 }])] });
  }, 120_000);

  it("published without the tick, it says that the audited statements are not attached, and no figure", async () => {
    expect(await post({ publish: true })).toMatchObject({ finance: false });
    expect(await finance()).toEqual({ heading: "Finance", paragraphs: ["The audited statements of accounts are not attached here."] });
    expect(JSON.stringify(await finance())).not.toContain("Not recorded");
  }, 60_000);

  it("with the tick, Rs 3 crore in fees and Rs 2 crore in salaries stand under the year that is over, marked as not audited", async () => {
    expect(await post({ publish: true, finance: true })).toMatchObject({ finance: true });
    const s = await finance();
    expect(s.heading).toContain("not audited");
    const none = L.notRecorded;
    expect(s.table!.rows).toEqual([
      [key(Y - 1), "3,00,00,000", "40,00,000", "2,00,00,000", "3,00,000", "2,50,000"],
      [key(Y - 2), none, none, none, "1,20,000", L.financeNoHeads],
      [key(Y - 3), none, none, none, none, none],
    ]);
    expect(s.paragraphs).toEqual([L.financeBasis, L.financeNotAttached]);
    // No receipt, payer or person.
    const page = JSON.stringify(await publishedDisclosure(slug));
    expect(page).not.toContain("ZZ Payer");
    expect(page).not.toContain("ZZUTR");
    __resetCookies();
    const html = renderToStaticMarkup(await DisclosurePage({ params: Promise.resolve({ slug }) }));
    expect(html).toContain("3,00,00,000");
    expect(html).toContain("not audited");
    // The log keeps that the totals were put in public.
    expect((await db.auditLog.findFirst({ where: { schoolId: id, action: "iqac.disclosure.publish" }, orderBy: { createdAt: "desc" }, select: { meta: true } }))!.meta).toContain("finance");
  }, 60_000);

  it("a page already public keeps what it shows until it is published again, and the tick is not carried over", async () => {
    await db.purchaseRecord.deleteMany({ where: { schoolId: id, dateKey: `${Y - 1}-09-01` } });
    expect((await finance()).table!.rows[0]![4]).toBe("3,00,000");
    await as();
    expect(disclosureSchema.parse(await (await disclosureGet()).json())).toMatchObject({ finance: true });
    expect(await post({ publish: true })).toMatchObject({ finance: false });
    expect((await finance()).table).toBeUndefined();
    expect(await post({ publish: false })).toMatchObject({ publishedAt: null, finance: false });
  }, 60_000);

  it("the tick at a college with no year that is over gives no table and says why", async () => {
    const fresh = await college("fresh", ["MANAGEMENT"]);
    const { document } = await disclosureDocument(fresh.id, Y, new Date(), "TODAY", { finance: true });
    expect(sectionOf(document, L.finance)).toEqual({ heading: L.finance, paragraphs: [L.financeNoYear, L.financeNotAttached] });
    expect(document.finance).toBeUndefined();
  }, 60_000);

  it("the card offers the tick unticked, also while the page shows the totals, and says so", async () => {
    const { getT } = await import("@/lib/i18n/server");
    const t = await getT();
    const html = renderToStaticMarkup(createElement(ToastProvider, null, createElement(DisclosureCard, { t, locale: "en", zone: "Asia/Kolkata", disclosure: { publishedAt: new Date().toISOString(), url: "/x", finance: true }, applies: true, canEdit: true })));
    const box = html.match(/<input[^>]*name="finance"[^>]*>/)![0];
    expect(box).toContain('value="1"');
    expect(box).not.toContain("checked");
    expect(html).toContain("The page now shows the yearly income and spending.");
  });
});
