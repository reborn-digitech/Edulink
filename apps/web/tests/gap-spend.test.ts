/**
 * WHAT A COLLEGE SPENDS, ITS COMPUTERS AND THE STUDENTS IT HELPS, as the accreditation papers and the national survey
 * give them (23 December 2026):
 *
 *   NAAC-08  What was spent comes from the audited amounts typed for each financial year, never from purchase bills or
 *            from the assets in the register.
 *   NAAC-14  Computers for students are the number the coordinator types, never a search for a word in the register.
 *   RANK-15  A student with two scholarships is one student helped, and the college's own fee concessions count for NAAC.
 *
 * Scratch ZZ colleges of this suite's own, their rows written straight to the tables, removed by the ids collected here.
 * The years read are over, so the figures do not move with the day the suite runs.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { iqacPredictorSchema } from "@edulink/contracts";
import { gatherFacts, readEntered } from "@/lib/iqac-facts";
import { buildFiling, type FilingDocument } from "@/lib/iqac-filings";
import { predictorFor, saveEnteredInputs } from "@/lib/iqac";
import { evaluate } from "@/lib/iqac-rules";
import { ctaOfFact } from "@/lib/accreditation-insights";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { saveInputsAction } from "@/app/(app)/iqac/actions";
import { EnteredFigures } from "@/components/iqac/entered-figures";
import { ToastProvider } from "@/components/ui/toast";
import { FORM_IDLE } from "@/lib/form-state";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";

vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, back: () => undefined, prefetch: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
(globalThis as { React?: typeof React }).React = React;
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

const db = new PrismaClient();
const STAMP = Date.now();
const LAKH = 100_000 * 100;
const Y = 2025; // the year 2025-26, over since May 2026
const WINDOW = ["2021-06-01", "2026-05-31"] as const;
const YEARS = [2021, 2022, 2023, 2024, 2025] as const;
const schools: string[] = [];
const users: string[] = [];
const id = () => `zzgsp${randomUUID().replaceAll("-", "")}`;
const c = { spend: "", computers: "", aid: "", cycle: "", coordinator: { user: "", membership: "" }, file: `zz-gap-spend-${STAMP}` };

async function college(name: string): Promise<string> {
  const n = schools.length + 1;
  const s = await db.school.create({ data: { name: `ZZ Gap Spend ${name} ${STAMP}`, slug: `zz-gap-spend-${n}-${STAMP}`, code: `ZGSD${n}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-spend-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "INVENTORY", "SCHOLARSHIPS"].map((module) => ({ schoolId: s.id, module })) });
  return s.id;
}
const academicYear = async (schoolId: string, y: number) => (await db.academicYear.create({ data: { schoolId, name: `${y}-${(y + 1) % 100}`, startDate: new Date(`${y}-06-01T00:00:00Z`), endDate: new Date(`${y + 1}-05-31T00:00:00Z`), isCurrent: y === Y }, select: { id: true } })).id;
async function people(schoolId: string, role: string, count: number) {
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r, i) => ({ id: r.user, name: `ZZ Gap Spend ${role} ${i + 1}`, email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId, role, status: "ACTIVE", joinedAt: new Date(`${Y}-06-15T06:00:00Z`) })) });
  return rows;
}
/** Students on the rolls of 2025-26 only, on one programme. */
async function students(schoolId: string, count: number) {
  const rows = await people(schoolId, "STUDENT", count);
  const departmentId = (await db.department.create({ data: { schoolId, code: "ZZD", name: "ZZ Department" }, select: { id: true } })).id;
  const programmeId = (await db.programme.create({ data: { schoolId, departmentId, code: "ZZBA", name: "ZZ BA", level: "UG", durationYears: 3, intake: count, regulator: "UGC", stream: "ARTS" }, select: { id: true } })).id;
  const schemeId = (await db.scheme.create({ data: { schoolId, programmeId, name: "ZZ scheme", effectiveYear: 2020 }, select: { id: true } })).id;
  await db.studentProgramme.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId, schemeId, entryYear: Y, yearOfStudy: 1 })) });
  await db.programmeEnrolment.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId, yearOfEntry: Y, category: "OPEN", quota: "CAP", status: "ACTIVE" })) });
  return rows.map((r) => r.membership);
}
const asset = (schoolId: string, name: string, lakhs: number, day: string) => ({ schoolId, tagNumber: id().slice(0, 24), name, location: "Store", costPaise: Math.round(lakhs * LAKH), purchaseDate: new Date(`${day}T00:00:00Z`) });
const bill = (schoolId: string, lakhs: number, dateKey: string) => ({ schoolId, vendorName: "ZZ Supplies", dateKey, invoiceRef: id().slice(0, 20), location: "Store", totalPaise: lakhs * LAKH });

const by = (values: Partial<Record<number, number>>) => Object.fromEntries(Object.entries(values).map(([y, value]) => [y, { value }]));
/** The cycle as the coordinator has typed it. */
const typed = async (entered: object) => db.accreditationCycle.update({ where: { id: c.cycle }, data: { enteredJson: JSON.stringify(entered) } });
const factsOf = async (entered: object, schoolId = c.spend) => gatherFacts(schoolId, WINDOW[0], WINDOW[1], readEntered(JSON.stringify(entered)));
const section = (body: string, heading: string) => (JSON.parse(body) as FilingDocument).sections.find((s) => s.heading.startsWith(heading));
const metric = (body: string, code: string) => (JSON.parse(body) as FilingDocument).sections.flatMap((s) => s.table?.rows ?? []).find((r) => r[0] === code)!.at(-1);
const cells = (csv: string) => csv.trim().split("\r\n").map((l) => l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/));
async function coordinator(): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(c.coordinator.user, { schoolId: c.spend, role: "IQAC" });
  return (await getSession())!;
}

const TOTAL = { 2021: 30, 2022: 35, 2023: 40, 2024: 45, 2025: 50 };
const INFRA = { 2021: 2, 2022: 3, 2023: 4, 2024: 5, 2025: 6 };
const MAINTENANCE = { 2021: 1, 2022: 1, 2023: 2, 2024: 3, 2025: 3 };
const BY_YEAR = { byYear: { NON_SALARY_EXPENDITURE_LAKHS: by(TOTAL), INFRA_EXPENDITURE_LAKHS: by(INFRA), MAINTENANCE_EXPENDITURE_LAKHS: by(MAINTENANCE) } };

beforeAll(async () => {
  // NAAC-08: Rs 20 lakh of assets in the register and Rs 25 lakh of bills, 5 of them in March 2025.
  c.spend = await college("Money");
  for (const y of YEARS) await academicYear(c.spend, y);
  await db.asset.create({ data: asset(c.spend, "ZZ Laboratory benches", 20, "2025-07-01") });
  await db.purchaseRecord.createMany({ data: [bill(c.spend, 5, "2025-03-20"), bill(c.spend, 20, "2025-04-01")] });
  [c.coordinator] = (await people(c.spend, "IQAC", 1)) as [typeof c.coordinator];
  await db.iqacFile.create({ data: { schoolId: c.spend, fileId: c.file, title: "ZZ audited statement", purpose: "EVIDENCE", uploadedByUserId: c.coordinator.user, uploadedByMembershipId: c.coordinator.membership } });
  c.cycle = (await db.accreditationCycle.create({ data: { schoolId: c.spend, framework: "AFFILIATED_UG", institutionType: "COLLEGE", windowFrom: WINDOW[0], windowTo: WINDOW[1], createdByUserId: c.coordinator.user }, select: { id: true } })).id;

  // NAAC-14: 500 students; 50 desktops for them, 10 office laptops and 5 computer tables in the register.
  c.computers = await college("Computers");
  await students(c.computers, 500);
  await db.asset.createMany({ data: [...Array.from({ length: 50 }, () => "ZZ Desktop"), ...Array.from({ length: 10 }, () => "ZZ Office laptop"), ...Array.from({ length: 5 }, () => "ZZ Computer table")].map((name) => asset(c.computers, name, 0.1, "2020-07-01")) });

  // RANK-15: of 100 students 30 have one scholarship, 10 have two and 15 others a fee concession.
  c.aid = await college("Help");
  const year = await academicYear(c.aid, Y);
  const s = await students(c.aid, 100);
  const claim = (who: string, scheme: string, status = "SANCTIONED") => ({ schoolId: c.aid, studentMembershipId: who, scheme, academicYear: "2025-26", status });
  await db.scholarshipClaim.createMany({
    data: [
      ...s.slice(0, 40).map((who) => claim(who, "OBC_POST_MATRIC", "DISBURSED")),
      ...s.slice(30, 40).map((who) => claim(who, "PM_USP")),
      // Neither helped anybody: one only asked for, one turned down.
      claim(s[60]!, "EBC", "APPLIED"),
      claim(s[61]!, "EBC", "REJECTED"),
    ],
  });
  const [office] = await people(c.aid, "ADMIN", 1);
  const concession = (who: string, more: object = {}) => ({ schoolId: c.aid, studentMembershipId: who, academicYearId: year, kind: "PERCENT", value: 5000, reason: "ZZ private reason", grantedByUserId: office!.user, approvalStatus: "APPROVED", ...more });
  await db.feeConcession.createMany({ data: [...s.slice(40, 55).map((who) => concession(who)), concession(s[62]!, { approvalStatus: "PENDING" }), concession(s[63]!, { revokedAt: new Date("2025-09-01T00:00:00Z") })] });
  await db.pupilRecord.createMany({ data: s.slice(0, 40).map((who, i) => ({ schoolId: c.aid, studentMembershipId: who, gender: i < 25 ? "F" : "M", category: i < 30 ? "OBC" : i < 38 ? "SC" : null })) });
});

afterAll(async () => {
  for (const s of schools) await db.school.delete({ where: { id: s } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("NAAC-08: what the college spent", () => {
  it("Rs 20 lakh of 200 typed from the audited accounts is 10 per cent, whatever the bills and the register hold", async () => {
    const g = await factsOf(BY_YEAR);
    expect({ infra: g.facts.infraLakhs, total: g.facts.nonSalaryLakhs, maintenance: g.facts.maintenanceLakhs }).toEqual({ infra: 20, total: 200, maintenance: 10 });
    expect(evaluate("INFRA_EXPENDITURE_PCT", g.facts, "AFFILIATED_UG").value).toBe(10);
    expect(evaluate("MAINTENANCE_EXPENDITURE_PCT", g.facts, "AFFILIATED_UG").value).toBe(5);
    expect([g.source.infraLakhs, g.source.nonSalaryLakhs, g.source.maintenanceLakhs]).toEqual(["ENTERED", "ENTERED", "ENTERED"]);
  });

  it("Rs 60 lakh of 200 typed for the whole window stays 30 per cent beside an asset in the register", async () => {
    const g = await factsOf({ NON_SALARY_EXPENDITURE_LAKHS: { value: 200 }, INFRA_EXPENDITURE_LAKHS: { value: 60 } });
    expect(evaluate("INFRA_EXPENDITURE_PCT", g.facts, "AFFILIATED_UG").value).toBe(30);
  });

  it("reads 'not recorded' until the amounts are typed: bills and assets give no share", async () => {
    const g = await factsOf({});
    expect([g.facts.infraLakhs, g.facts.nonSalaryLakhs]).toEqual([null, null]);
    expect([g.reasons.infraLakhs, g.reasons.nonSalaryLakhs, g.reasons.maintenanceLakhs]).toEqual(["entered", "entered", "entered"]);
    expect([ctaOfFact("infraLakhs"), ctaOfFact("computers")]).toEqual(["ENTERED", "ENTERED"]);
  });

  it("an amount typed for other years than the total gives no share, and says which years to look at", async () => {
    const infra = { 2021: 2, 2022: 3, 2023: 4 };
    const g = await factsOf({ INFRA_EXPENDITURE_LAKHS: { value: 60 }, byYear: { ...BY_YEAR.byYear, INFRA_EXPENDITURE_LAKHS: by(infra) } });
    expect(g.facts.infraLakhs).toBeNull();
    expect(g.reasons.infraLakhs).toBe("years:2024,2025");
    // The other share is whole.
    expect(evaluate("MAINTENANCE_EXPENDITURE_PCT", g.facts, "AFFILIATED_UG").value).toBe(5);
  });

  it("the yearly report prints its own year's amounts and the self-study each year and the sum", async () => {
    await typed({ ...BY_YEAR, NON_SALARY_EXPENDITURE_LAKHS: { value: 999 } });
    const aqar = await buildFiling(c.spend, "AQAR", Y, c.cycle);
    expect(section(aqar.body, "Expenditure by financial year")?.table?.rows).toEqual([["2025-26", "50", "6", "3"]]);
    // Infrastructure is 4.1.4 of the yearly form, 4.1.2 of the self-study.
    // The yearly form asks the amount in lakhs, so that is its figure; the share stands beside it.
    expect(aqar.figures["4.1.4"]).toBe(6);
    expect(aqar.body).toContain('"6 (12 %)"');
    const ssr = await buildFiling(c.spend, "SSR", Y, c.cycle);
    const rows = section(ssr.body, "Expenditure by financial year")!.table!.rows;
    expect(rows).toHaveLength(6);
    expect(rows[0]).toEqual(["2021-22", "30", "2", "1"]);
    expect(rows.at(-1)).toEqual(["All years", "200", "20", "10"]);
    expect(ssr.figures["4.1.2"]).toBe(10);
  });

  it("a yearly report of a year not typed says so, and never takes the whole window's total or the bills", async () => {
    await typed({ NON_SALARY_EXPENDITURE_LAKHS: { value: 200 }, INFRA_EXPENDITURE_LAKHS: { value: 60 } });
    const aqar = await buildFiling(c.spend, "AQAR", Y, c.cycle);
    const no = "Not recorded in the platform";
    expect(metric(aqar.body, "4.1.2")).toBe(no);
    expect(section(aqar.body, "Expenditure by financial year")?.table?.rows).toEqual([["2025-26", no, no, no]]);
    const ssr = await buildFiling(c.spend, "SSR", Y, c.cycle);
    expect(section(ssr.body, "Expenditure by financial year")?.table?.rows.at(-1)).toEqual(["All years", "200", "60", no]);
  });

  it("the form types each year over by itself, shows the bills of April to March as a help, and keeps the document of a year it does not touch", async () => {
    await typed({ NON_SALARY_EXPENDITURE_LAKHS: { value: 200 }, INFRA_EXPENDITURE_LAKHS: { value: 60 } });
    const ctx = await coordinator();
    const draw = async () => {
      const predictor = iqacPredictorSchema.parse(await predictorFor(ctx, c.cycle));
      const page = React.createElement(EnteredFigures, { t: translator("en"), predictor, back: "/iqac/predictor" });
      return { predictor, html: renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page))) };
    };
    const first = await draw();
    // The bill of 20 March 2025 is of 2024-25 and that of 1 April 2025 of 2025-26.
    expect(first.predictor.spendingYears).toEqual([...[2021, 2022, 2023].map((year) => ({ year, billsLakhs: null })), { year: 2024, billsLakhs: 5 }, { year: 2025, billsLakhs: 20 }]);
    expect(first.html).toContain("Bills recorded here for these months: ₹20 lakh.");
    expect(first.html).toContain("Typed earlier for the whole cycle: total 200, infrastructure 60, maintenance —");
    expect(first.html).toContain('name="yr_INFRA_EXPENDITURE_LAKHS_2025"');
    expect(first.html).not.toContain('name="in_INFRA_EXPENDITURE_LAKHS"');

    // All five years with the audited statements; then one year put right by the coordinator with another document.
    await saveEnteredInputs(ctx, c.cycle, { values: [], fileIds: [c.file], byYear: Object.entries(TOTAL).map(([year, value]) => ({ key: "NON_SALARY_EXPENDITURE_LAKHS" as const, year: Number(year), value })) });
    const second = await draw();
    expect(second.html).not.toContain("Typed earlier for the whole cycle");
    const form = new FormData();
    form.set("cycleId", c.cycle);
    form.set("back", "/iqac/predictor");
    for (const [year, value] of Object.entries(TOTAL)) {
      form.set(`was_yr_NON_SALARY_EXPENDITURE_LAKHS_${year}`, String(value));
      form.set(`yr_NON_SALARY_EXPENDITURE_LAKHS_${year}`, year === "2025" ? "" : String(value));
    }
    expect(await saveInputsAction(FORM_IDLE, form)).toMatchObject({ ok: true });
    const stored = readEntered((await db.accreditationCycle.findUniqueOrThrow({ where: { id: c.cycle }, select: { enteredJson: true } })).enteredJson).byYear!.NON_SALARY_EXPENDITURE_LAKHS!;
    expect(Object.fromEntries(Object.entries(stored).map(([y, f]) => [y, [f.value, f.fileIds?.length]]))).toEqual({ 2021: [30, 1], 2022: [35, 1], 2023: [40, 1], 2024: [45, 1], 2025: [null, 0] });
  });
});

describe("NAAC-14: computers for students", () => {
  it("500 students and 50 computers typed are 10 to one, whatever words the asset register holds", async () => {
    const g = await factsOf({ COMPUTERS: { value: 50 } }, c.computers);
    expect(g.facts.studentsLatest).toBe(500);
    expect(evaluate("STUDENT_COMPUTER_RATIO", g.facts, "AFFILIATED_UG").value).toBe(10);
    expect(g.source.computers).toBe("ENTERED");
  });

  it("no number is made up from the register until one is typed", async () => {
    const g = await factsOf({}, c.computers);
    expect(g.facts.computers).toBeNull();
    expect(g.reasons.computers).toBe("entered");
  });
});

describe("RANK-15: the students helped", () => {
  it("the survey counts 40 students with a scholarship, not 50 claims, by sex and category, and says its lines by scheme add up to more", async () => {
    const aishe = await buildFiling(c.aid, "AISHE", Y, null);
    expect(aishe.figures.scholarships).toBe(40);
    const rows = cells(aishe.body).filter((r) => r[0] === "Scholarship and freeship beneficiaries");
    const at = (name: string) => rows.find((r) => r[1]!.includes(name))?.at(-1);
    expect(at("each counted once")).toBe("40 / 15 / 25");
    expect(at("OBC_POST_MATRIC")).toBe("40");
    expect(at("PM_USP")).toBe("10");
    expect(at("Category OBC")).toBe("30 / 5 / 25");
    expect(at("Category SC")).toBe("8 / 8 / 0");
    expect(at("Category Not recorded")).toBe("2 / 2 / 0");
    expect(aishe.body).toContain("can add up to more than the students above");
  });

  it("the accreditation counts 55 of 100: the college's approved concessions too, none pending or taken back", async () => {
    const g = await gatherFacts(c.aid, `${Y}-06-01`, `${Y + 1}-05-31`, {});
    expect(g.facts.studentYears).toBe(100);
    expect(g.facts.scholarshipBeneficiaries).toBe(55);
    expect(evaluate("SCHOLARSHIP_PCT", g.facts, "AFFILIATED_UG").value).toBe(55);
    // The reason of a concession is the student's own affair: it is no evidence label.
    expect(JSON.stringify(g.evidence)).not.toContain("private reason");
  });

  it("help approved for a year that has not begun waits for it, as the students it is set against do", async () => {
    const next = Math.max(Y + 1, new Date().getUTCFullYear() + 1);
    const nextYear = await academicYear(c.aid, next);
    const [who] = await db.studentProgramme.findMany({ where: { schoolId: c.aid }, take: 1, select: { studentMembershipId: true } });
    const row = await db.feeConcession.create({ data: { schoolId: c.aid, studentMembershipId: who!.studentMembershipId, academicYearId: nextYear, kind: "PERCENT", value: 5000, reason: "ZZ", grantedByUserId: users.at(-1)!, approvalStatus: "APPROVED" }, select: { id: true } });
    const g = await gatherFacts(c.aid, `${next - 1}-06-01`, `${next + 1}-05-31`, {});
    const before = await gatherFacts(c.aid, `${next - 1}-06-01`, `${next}-05-31`, {});
    expect(g.byYear.map((y) => y.year)).not.toContain(next);
    expect([g.facts.scholarshipBeneficiaries, g.facts.studentYears]).toEqual([before.facts.scholarshipBeneficiaries, before.facts.studentYears]);
    await db.feeConcession.delete({ where: { id: row.id } });
    // No year begun at all: no figure is made up, and nothing breaks.
    expect((await gatherFacts(c.aid, `${next}-06-01`, `${next + 1}-05-31`, {})).facts.scholarshipBeneficiaries).toBe(0);
  });

  it("at an autonomous college a diploma student stands on neither side: 2 helped of 5, not 3, while the survey still counts everybody", async () => {
    const own = await college("Own");
    await db.school.update({ where: { id: own }, data: { kind: "AUTONOMOUS_COLLEGE" } });
    const year = await academicYear(own, Y);
    const s = await students(own, 5);
    const [helped, other] = await people(own, "STUDENT", 2);
    const { departmentId } = await db.programme.findFirstOrThrow({ where: { schoolId: own }, select: { departmentId: true } });
    const programmeId = (await db.programme.create({ data: { schoolId: own, departmentId, code: "ZZDIP", name: "ZZ Diploma", level: "DIPLOMA", durationYears: 3, intake: 2, regulator: "UGC", stream: "ARTS" }, select: { id: true } })).id;
    const schemeId = (await db.scheme.create({ data: { schoolId: own, programmeId, name: "ZZ diploma scheme", effectiveYear: 2020 }, select: { id: true } })).id;
    await db.studentProgramme.createMany({ data: [helped!, other!].map((r) => ({ schoolId: own, studentMembershipId: r.membership, programmeId, schemeId, entryYear: Y, yearOfStudy: 1 })) });
    await db.scholarshipClaim.createMany({ data: [s[0]!, helped!.membership].map((who) => ({ schoolId: own, studentMembershipId: who, scheme: "OBC_POST_MATRIC", academicYear: "2025-26", status: "SANCTIONED" })) });
    await db.feeConcession.create({ data: { schoolId: own, studentMembershipId: s[1]!, academicYearId: year, kind: "PERCENT", value: 5000, reason: "ZZ", grantedByUserId: users.at(-1)!, approvalStatus: "APPROVED" } });
    const g = await gatherFacts(own, `${Y}-06-01`, `${Y + 1}-05-31`, {});
    expect([g.facts.scholarshipBeneficiaries, g.facts.studentYears]).toEqual([2, 5]);
    expect(section((await buildFiling(own, "AQAR", Y, null)).body, "Students helped")?.table?.rows).toEqual([["2025-26", 1, 1, 2]]);
    expect((await buildFiling(own, "AISHE", Y, null)).figures.scholarships).toBe(2);
  });

  it("the yearly report keeps a government's help and the college's own apart, and counts each student once", async () => {
    const aqar = await buildFiling(c.aid, "AQAR", Y, null);
    expect(aqar.figures["5.1.1"]).toBe(55);
    const helped = section(aqar.body, "Students helped");
    expect(helped?.table?.head).toHaveLength(4);
    expect(helped?.table?.rows).toEqual([["2025-26", 40, 15, 55]]);
  });

  it("a claim the alumni pay stands under the college, and one the record only calls 'other' in a column of its own", async () => {
    const [a, b] = await db.studentProgramme.findMany({ where: { schoolId: c.aid }, orderBy: { studentMembershipId: "asc" }, take: 2, select: { studentMembershipId: true } });
    const claim = { schoolId: c.aid, scheme: "OTHER", academicYear: "2024-25", status: "SANCTIONED" };
    await db.scholarshipClaim.createMany({ data: [{ ...claim, studentMembershipId: a!.studentMembershipId, alumniGiftId: "zz-gift" }, { ...claim, studentMembershipId: b!.studentMembershipId }] });
    const helped = section((await buildFiling(c.aid, "AQAR", Y - 1, null)).body, "Students helped");
    expect(helped?.table?.head).toHaveLength(5);
    expect(helped?.table?.rows).toEqual([["2024-25", 0, 1, 1, 2]]);
  });
});
