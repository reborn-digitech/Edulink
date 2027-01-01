/**
 * The last desk of the college gaps (23 December 2026): what a reader found still wrong after the pieces were joined.
 *
 *   MONEY-01     the State's awaited money was counted against a hostel bill it then never paid
 *   EXAM-06      whether days of school internship are judged for the examination form (they are not kept at all)
 *   EXTRA-D02    nobody was told of a person within State insurance whose pay structure has no line for it
 *   EXAM-12      the leaving papers answered for ragging and not for violent behaviour; admission asked no report on conduct
 *   STAFF-05     no return said that a teacher's two records differ
 *   RESEARCH-09  an MBA was held to the 20 credits written for engineering
 *   asset-day    the auditor's file dated a disposal by world time
 *
 * On ZZ colleges of this file's own, removed afterwards by their ids.
 */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { ESI_DISABILITY_LIMIT_PAISE, LECTURE_KINDS, collegeFilingsSchema, facultyRecordsSchema, internshipListSchema, nbaSetUpSchema, type SalaryComponentCode } from "@edulink/contracts";
import type { ActiveContext } from "@/lib/session";
import type { Role } from "@/lib/constants";
import { eligibilityForTerm } from "@/lib/academics-attendance";
import { accountsReport } from "@/lib/accounts";
import { issueCertificate } from "@/lib/certificates";
import { collegePresetsFor, presetsFor } from "@/lib/certificate-rules";
import { createApplication, getApplication, setDocument } from "@/lib/college-admissions";
import { ledgerFor } from "@/lib/college-fees";
import { yearKeyOf } from "@/lib/college-office";
import { addDaysToKey, formatDateKey, todayKey } from "@/lib/dates";
import { submitForm } from "@/lib/exam-cell";
import { duesList, sendFeeReminders } from "@/lib/fees-reports";
import { translator, type TranslationKey } from "@/lib/i18n/dictionary";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { I18nProvider } from "@/lib/i18n/provider";
import { ToastProvider } from "@/components/ui/toast";
import { fixedAssetRegisterExport } from "@/lib/inventory";
import { facultyRecords } from "@/lib/iqac";
import { listFilings } from "@/lib/iqac-filings";
import { nbaReportFacts } from "@/lib/nba-facts";
import { missingWords } from "@/lib/nba-report-words";
import { noDuesFor } from "@/lib/no-dues";
import { draftRun, editSlip, runView, savePayrollSettings, saveSalary, saveStructure } from "@/lib/payroll";
import { evaluateInternship, listInternships, myInternships } from "@/lib/placement-internships";
import { InternshipStaffList } from "@/components/placement/internships";
import { updateClaim } from "@/lib/scholarships";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {}, replace() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const TODAY = todayKey("Asia/Kolkata");
const day = (offset: number) => new Date(`${addDaysToKey(TODAY, offset)}T00:00:00Z`);
const RS = 100;
const t = translator("en");
const words = (key: string, locale: "en" | "hi" | "mr" = "en") => translator(locale)(key as TranslationKey);
const draw = (node: React.ReactElement) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node))).replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
const schools: string[] = [];
const users: string[] = [];

async function college(tag: string, modules: string[], kind = "COLLEGE", streams: string[] = []): Promise<string> {
  const id = (await db.school.create({ data: { name: `ZZ Gap lastdesk ${tag} ${STAMP}`, slug: `zz-gap-lastdesk-${tag}-${STAMP}`, code: `ZL${tag.slice(0, 3).toUpperCase()}${TAIL}`, contactEmail: `zz-gap-lastdesk-${tag}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, streamsJson: JSON.stringify(streams), isTestFixture: true }, select: { id: true } })).id;
  schools.push(id);
  await db.schoolModule.createMany({ data: modules.map((module) => ({ schoolId: id, module })) });
  return id;
}
type Person = { m: string; name: string; ctx: ActiveContext };
async function person(schoolId: string, name: string, role: Role): Promise<Person> {
  const u = await db.user.create({ data: { name: `ZZ ${name}`, email: `zz-gap-lastdesk-${users.length}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false, birthdate: new Date("2000-01-10T00:00:00Z") }, select: { id: true, name: true } });
  users.push(u.id);
  const m = (await db.membership.create({ data: { userId: u.id, schoolId, role, status: "ACTIVE" }, select: { id: true } })).id;
  const prefs = { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false } };
  return { m, name: u.name, ctx: { sessionId: `zz-gap-lastdesk-${STAMP}`, membershipId: m, schoolId, role, user: { id: u.id, name: u.name, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs } } as unknown as ActiveContext };
}
async function programme(schoolId: string, code: string, o: { regulator: string; stream?: string; level?: string; durationYears?: number; threshold?: number }) {
  const departmentId = (await db.department.create({ data: { schoolId, code: `D${code}`, name: `ZZ ${code} department` }, select: { id: true } })).id;
  const id = (await db.programme.create({ data: { schoolId, departmentId, code, name: `ZZ ${code}`, level: o.level ?? "UG", durationYears: o.durationYears ?? 4, regulator: o.regulator, stream: o.stream ?? null, ...(o.threshold ? { attendanceThreshold: o.threshold } : {}) }, select: { id: true } })).id;
  const schemeId = (await db.scheme.create({ data: { schoolId, programmeId: id, name: `ZZ ${code} scheme`, effectiveYear: 2024, passingRules: JSON.stringify({ minPercentPerCourse: 40, atktLimit: 4, totalCredits: 120, internalMax: 40, externalMax: 60, minTermCredits: 1, maxTermCredits: 30 }) }, select: { id: true } })).id;
  return { id, departmentId, schemeId };
}
const seat = (schoolId: string, p: { id: string; schemeId: string }, m: string, entryYear = 2025) => db.studentProgramme.create({ data: { schoolId, studentMembershipId: m, programmeId: p.id, schemeId: p.schemeId, entryYear } });

afterAll(async () => {
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.notification.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("MONEY-01: the State's money counts only against the bills it pays, before the day it comes as after it", () => {
  let c = "";
  let year = "";
  const heads: Record<string, string> = {};
  const desk: Record<string, Person> = {};
  let bed = 0;
  let room = "";
  const yearKey = yearKeyOf(day(-150));

  beforeAll(async () => {
    c = await college("money", ["EXAMS", "SCHOLARSHIPS", "HOSTEL"]);
    year = (await db.academicYear.create({ data: { schoolId: c, name: `ZZ now ${STAMP}`, startDate: day(-150), endDate: day(210), isCurrent: true }, select: { id: true } })).id;
    for (const [code, kind] of [["TUI", "TUITION"], ["HOS", "HOSTEL"], ["MES", "MESS"]] as const) heads[code] = (await db.feeHead.create({ data: { schoolId: c, name: `ZZ ${code}`, code, kind }, select: { id: true } })).id;
    desk.accounts = await person(c, "Accounts", "ACCOUNTS");
    desk.admin = await person(c, "Office", "ADMIN");
    const hostel = await db.hostel.create({ data: { schoolId: c, name: "ZZ hostel", kind: "BOYS" }, select: { id: true } });
    room = (await db.hostelRoom.create({ data: { schoolId: c, hostelId: hostel.id, number: "1", beds: 9 }, select: { id: true } })).id;
  }, 60_000);

  const bill = (m: string, head: string, rupees: number, paid: number, due: number) =>
    db.feeDemand.create({ data: { schoolId: c, studentMembershipId: m, academicYearId: year, label: `ZZ ${head}`, dueDate: day(due), grossPaise: rupees * RS, netPaise: rupees * RS, paidPaise: paid * RS, status: paid >= rupees ? "PAID" : paid ? "PART" : "OPEN", linesJson: JSON.stringify([{ headId: heads[head], name: `ZZ ${head}`, kind: head, paise: rupees * RS }]) } });
  /** What each reader of the student's fees says is asked of them, in rupees. */
  async function asked(s: Person) {
    const form = await noDuesFor(s.m, "EXAM_FORM");
    const row = (await duesList(desk.accounts!.ctx, { status: "overdue" })).rows.find((r) => r.studentMembershipId === s.m);
    const late = (await accountsReport(desk.accounts!.ctx, "defaulters", t)).csv.split(/\r?\n/).find((l) => l.includes(s.name));
    const of = (d: string) => (form.lines.find((l) => l.desk === d)?.owedPaise ?? 0) / RS;
    return { accounts: of("ACCOUNTS"), hostel: of("HOSTEL"), form: form.completed, money: (await ledgerFor(s.m)).totals.netDuePaise / RS, overdue: (row?.overduePaise ?? 0) / RS, defaulter: late ? Number(late.split(",")[1]) : 0 };
  }
  async function boarder(name: string, tuition: [number, number] | null, hostel: [number, number] | null) {
    const s = await person(c, name, "STUDENT");
    await db.hostelAllotment.create({ data: { schoolId: c, membershipId: s.m, roomId: room, bed: ++bed, fromDate: addDaysToKey(TODAY, -100), allottedByUserId: desk.admin!.ctx.user.id } });
    // The hostel's bill falls due first, so that money spread oldest first would reach it.
    if (hostel) await bill(s.m, "HOS", hostel[0], hostel[1], -60);
    if (tuition) await bill(s.m, "TUI", tuition[0], tuition[1], -30);
    const claim = await db.scholarshipClaim.create({ data: { schoolId: c, studentMembershipId: s.m, scheme: "GOI_POST_MATRIC_SC", academicYear: yearKey, expectedPaise: 50_000 * RS, sanctionedPaise: 50_000 * RS, sanctionedAt: new Date(), status: "SANCTIONED" }, select: { id: true } });
    const paid = () => updateClaim(desk.accounts!.ctx, claim.id, { action: "DISBURSE", amountPaise: 50_000 * RS, on: TODAY, reference: `ZZLASTDESK${bed}` });
    return { s, paid };
  }

  for (const [name, tuition, hostel, want, held] of [
    ["tuition open", [60_000, 0], null, { accounts: 10_000, hostel: 0 }, 0],
    ["hostel open", [60_000, 60_000], [40_000, 0], { accounts: 0, hostel: 40_000 }, 50_000],
    ["both open", [60_000, 0], [40_000, 0], { accounts: 10_000, hostel: 40_000 }, 0],
  ] as [string, [number, number], [number, number] | null, { accounts: number; hostel: number }, number][])
    it(`${name}: the form, the money page, the overdue list and the defaulters say one figure, and the day the State pays changes none of them`, async () => {
      const { s, paid } = await boarder(name, tuition, hostel);
      const total = want.accounts + want.hostel;
      const says = { ...want, form: false, money: total, overdue: total, defaulter: total };
      expect(await asked(s)).toEqual(says);
      await paid();
      expect(await asked(s)).toEqual(says);
      const unplaced = await db.feePayment.aggregate({ where: { studentMembershipId: s.m, status: "UNALLOCATED" }, _sum: { amountPaise: true } });
      expect((unplaced._sum.amountPaise ?? 0) / RS).toBe(held);
    }, 60_000);

  it("tuition within the sanctioned money: the form is clear before the State pays and after, and nobody is reminded", async () => {
    const { s, paid } = await boarder("all awaited", [50_000, 0], null);
    const clear = { accounts: 0, hostel: 0, form: true, money: 0, overdue: 0, defaulter: 0 };
    expect(await asked(s)).toEqual(clear);
    // The reminder reads the same share: the boarder with a hostel bill is reminded, this one is not.
    const debtor = (await boarder("reminded", [60_000, 60_000], [40_000, 0])).s;
    await db.notification.deleteMany({ where: { schoolId: c, kind: "FEES" } });
    await sendFeeReminders(new Date(`${TODAY}T06:00:00Z`));
    const toldOf = async (p: Person) => db.notification.count({ where: { userId: p.ctx.user.id, kind: "FEES" } });
    expect(await toldOf(s)).toBe(0);
    expect(await duesList(desk.accounts!.ctx, { status: "overdue" }).then((l) => l.rows.some((r) => r.studentMembershipId === debtor.m))).toBe(true);
    await paid();
    expect(await asked(s)).toEqual(clear);
  }, 60_000);
});

describe("EXTRA-D02: a person within State insurance whose pay structure has no line for it is named", () => {
  let c = "";
  let office: Person;
  const who: Record<string, Person> = {};
  const st: Record<string, string> = {};
  const line = (code: SalaryComponentCode) => ({ code, label: "", formula: "FIXED" as const, value: 0 });
  const pay = (name: string, structure: string, rupees: number, from = "2026-01-01") => saveSalary(office.ctx, { membershipId: who[name]!.m, structureId: st[structure]!, effectiveFrom: from, basicPaise: rupees * RS, overrides: {}, pfUan: "", esiNumber: "", pan: "", bankAccount: "", bankIfsc: "", bankName: "", paymentMode: "CASH", pfPension: "IN" });
  const settings = (esiEnabled: boolean) => savePayrollSettings(office.ctx, { pfEnabled: false, pfOnFullBasic: false, esiEnabled, ptState: "MH", employerName: "", pfEstablishmentCode: "", esiEmployerCode: "" });
  const marks = async (month: string) => Object.fromEntries((await runView(office.ctx, month)).slips!.map((s) => [Object.keys(who).find((k) => who[k]!.m === s.membershipId)!, s.warnings.filter((w) => (w as string).startsWith("ESI"))]));

  beforeAll(async () => {
    c = await college("pay", ["PAYROLL"]);
    office = await person(c, "Payroll office", "ADMIN");
    await settings(true);
    st.without = (await saveStructure(office.ctx, { name: "ZZ Basic alone", components: [line("BASIC")] })).id;
    st.with = (await saveStructure(office.ctx, { name: "ZZ Insured", components: [line("BASIC"), line("ESI_EMPLOYEE"), line("ESI_EMPLOYER")] })).id;
    for (const [name, structure, rupees] of [["Peon", "without", 18_000], ["Insured", "with", 18_000], ["Above", "without", 24_000], ["Riser", "without", 20_500]] as const) {
      who[name] = await person(c, name, "SUPPORT");
      await db.staffRecord.create({ data: { schoolId: c, membershipId: who[name]!.m, gender: "MALE" } });
      await pay(name, structure, rupees);
    }
  }, 60_000);

  it("on the run, beside the slip, and on a slip worked out again by hand; nothing is taken", async () => {
    const run = await draftRun(office.ctx, "2026-10");
    expect(await marks("2026-10")).toEqual({ Peon: ["ESI_MUST_JOIN"], Insured: [], Above: [], Riser: ["ESI_MUST_JOIN"] });
    const slip = run.slips!.find((s) => s.membershipId === who.Peon!.m)!;
    expect([slip.netPaise, slip.lines.some((l) => l.code.startsWith("ESI"))]).toEqual([18_000 * RS, false]);
    expect((await editSlip(office.ctx, "2026-10", who.Peon!.m, { notes: "ZZ" })).warnings).toContain("ESI_MUST_JOIN");
  });

  it("stays to the end of the contribution period for somebody whose pay passes the limit within it", async () => {
    await pay("Riser", "without", 22_000, "2026-12-01");
    await draftRun(office.ctx, "2026-11");
    await draftRun(office.ctx, "2026-12");
    expect((await marks("2026-12")).Riser).toEqual(["ESI_MUST_JOIN"]);
  });

  it("goes once the structure has the lines, and is not said at a college that has not switched State insurance on", async () => {
    await pay("Peon", "with", 18_000, "2026-11-01");
    await draftRun(office.ctx, "2026-11");
    expect((await marks("2026-11")).Peon).toEqual([]);
    await settings(false);
    await draftRun(office.ctx, "2026-10");
    expect(Object.values(await marks("2026-10")).flat()).toEqual([]);
    await settings(true);
  });

  it("the mark and the higher limit for a person with a disability are said in all three languages", () => {
    expect(ESI_DISABILITY_LIMIT_PAISE).toBe(25_000 * RS);
    expect(words("payroll.warnESI_MUST_JOIN")).toMatch(/ESI/);
    for (const l of ["en", "hi", "mr"] as const) {
      expect(words("payroll.warnESI_MUST_JOIN", l)).not.toBe("payroll.warnESI_MUST_JOIN");
      expect(translator(l)("payroll.rateEsiDisability", { limit: "₹25,000" })).toContain("₹25,000");
    }
  });
});

describe("EXAM-12: the leaving papers answer for violent behaviour as they do for ragging", () => {
  let c = "";
  let school = "";
  const office: Record<string, Person> = {};
  const pupil: Record<string, Person> = {};
  const tpl: Record<string, string> = {};
  const issue = (at: "college" | "school", kind: string, extra: Record<string, unknown> = {}) => issueCertificate(office[at]!.ctx, { templateId: tpl[`${at}:${kind}`]!, studentMembershipId: pupil[at]!.m, ...extra } as never);
  const kept = async (id: string) => {
    const row = await db.issuedCertificate.findUniqueOrThrow({ where: { id }, select: { rowsJson: true, dataJson: true } });
    return { rows: JSON.parse(row.rowsJson) as { label: string; value: string }[], data: JSON.parse(row.dataJson) as Record<string, unknown> };
  };

  beforeAll(async () => {
    c = await college("papers", ["ADMISSIONS"]);
    school = await college("school", [], "SCHOOL");
    for (const [at, id] of [["college", c], ["school", school]] as const) {
      await db.academicYear.create({ data: { schoolId: id, name: `ZZ now ${STAMP}`, startDate: day(-150), endDate: day(210), isCurrent: true } });
      office[at] = await person(id, `${at} office`, "ADMIN");
      pupil[at] = await person(id, `${at} leaver`, "STUDENT");
      for (const kind of ["TC", "NIRGAM", "CHARACTER", "MIGRATION"]) {
        const p = [...presetsFor("en"), ...collegePresetsFor("en")].find((x) => x.kind === kind);
        if (p) tpl[`${at}:${kind}`] = (await db.certificateTemplate.create({ data: { schoolId: id, kind, name: `ZZ ${kind}`, locale: "en", title: p.title, intro: p.intro, rowsJson: JSON.stringify(p.rows), outro: p.outro, layoutJson: JSON.stringify(p.layout), serialPrefix: p.serialPrefix }, select: { id: true } })).id;
      }
    }
  }, 60_000);

  it("no paper is issued until it is said, and it is printed under the answer for ragging and kept as that is", async () => {
    for (const kind of ["TC", "NIRGAM", "MIGRATION"]) await expect(issue("college", kind, { ragging: "NOT_PUNISHED" })).rejects.toMatchObject({ key: "certificates.refuseBehaviourUnanswered", status: 422, field: "behaviour" });
    for (const [answer, word] of [["NOT_SHOWN", "No"], ["SHOWN", "Yes"]] as const) {
      const { rows, data } = await kept((await issue("college", "TC", { ragging: "NOT_PUNISHED", behaviour: answer })).id);
      const at = rows.findIndex((r) => r.label === words("certificateDefaults.rowRagging"));
      expect(rows[at + 1]).toEqual({ label: words("certificateDefaults.rowBehaviour"), value: word });
      expect(data).toMatchObject({ ragging: "NOT_PUNISHED", behaviour: answer });
    }
    // The log tells who issued the paper and not what it answered.
    const log = await db.auditLog.findFirstOrThrow({ where: { schoolId: c, action: { contains: "certificate" } }, orderBy: { createdAt: "desc" } });
    expect(JSON.stringify(log)).not.toContain("SHOWN");
  });

  it("a character certificate and a school's papers neither ask nor print it", async () => {
    const said = async (id: string) => (await kept(id)).rows.some((r) => r.label === words("certificateDefaults.rowBehaviour"));
    expect(await said((await issue("college", "CHARACTER")).id)).toBe(false);
    expect(await said((await issue("school", "TC", { behaviour: "SHOWN" })).id)).toBe(false);
  });

  it("the row fits a paper's label in the three languages, and the form asks the second question beside the first", async () => {
    for (const l of ["en", "hi", "mr"] as const) {
      const row = words("certificateDefaults.rowBehaviour", l);
      expect(row).not.toBe("certificateDefaults.rowBehaviour");
      expect(row.length).toBeLessThanOrEqual(80);
      expect(words("certificates.behaviourQuestion", l)).not.toBe("certificates.behaviourQuestion");
    }
    const { IssueForm } = await import("@/app/(app)/admin/certificates/issue/issue-form");
    const html = draw(React.createElement(IssueForm, { pupils: [{ id: "m", name: "ZZ", code: null, className: null }], templates: [{ id: "tc", name: "ZZ TC", kind: "TC" }], selectedId: "m", templateId: "tc", query: "", asksRagging: true } as never));
    expect(html).toContain(words("certificates.behaviourQuestion"));
    expect(html.indexOf("issue-ragging")).toBeLessThan(html.indexOf("issue-behaviour"));
  });

  it("an application asks for the last institution's report on conduct, which no offer waits for", async () => {
    const p = await programme(c, "ZZBCOM", { regulator: "UGC", durationYears: 3 });
    const round = (await db.admissionRound.create({ data: { schoolId: c, programmeId: p.id, intakeYear: 2026, kind: "MERIT", name: "ZZ Merit", opensAt: day(-10), closesAt: day(90), seatsJson: JSON.stringify({ OPEN: 50 }) }, select: { id: true } })).id;
    const a = await createApplication(office.college!.ctx, { roundId: round, programmeId: p.id, applicantName: "ZZ Applicant", socialCategory: "GENERAL", seatKind: "OPEN" } as never);
    const paper = (x: typeof a) => x.documents.find((d) => d.doc === "conduct");
    expect(paper(a)).toMatchObject({ required: false, status: "PENDING", fileId: null });
    for (const l of ["en", "hi", "mr"] as const) expect(words("collegeOffice.doc_conduct", l)).not.toBe("collegeOffice.doc_conduct");
    // The papers the category needs are verified; the report on conduct is still awaited.
    const docs = Object.fromEntries(a.documents.map((d) => [d.doc, { required: d.required, fileId: d.required ? "zz" : null, note: null, status: d.required ? "VERIFIED" : "PENDING" }]));
    await db.collegeApplication.update({ where: { id: a.id }, data: { documentsJson: JSON.stringify(docs) } });
    expect((await getApplication(office.college!.ctx, a.id)).scrutinyComplete).toBe(true);
    // One made before the paper was on the list can have it added, as a gap certificate can.
    const before = Object.fromEntries(Object.entries(docs).filter(([k]) => k !== "conduct"));
    await db.collegeApplication.update({ where: { id: a.id }, data: { documentsJson: JSON.stringify(before) } });
    await setDocument(office.college!.ctx, a.id, { doc: "conduct", status: "REJECTED", note: "ZZ" });
    expect(paper(await getApplication(office.college!.ctx, a.id))).toMatchObject({ status: "REJECTED" });
    // The offer did not wait for it, so it may come after: with the fee due and after the admission. The papers the offer waited for stay as they were judged, and nothing is entered once the seat is given up.
    const enter = (doc: "conduct" | "marksheets") => setDocument(office.college!.ctx, a.id, { doc, status: "REJECTED", note: "ZZ after" }).then((x) => x.documents.find((d) => d.doc === doc)!.note, (e: { key?: string }) => e.key);
    for (const [status, conduct] of [["FEE_DUE", "ZZ after"], ["ADMITTED", "ZZ after"], ["CANCELLED", "collegeOffice.refuseStep"], ["REFUNDED", "collegeOffice.refuseStep"]] as const) {
      await db.collegeApplication.update({ where: { id: a.id }, data: { status, documentsJson: JSON.stringify(docs) } });
      expect([status, await enter("conduct"), await enter("marksheets")]).toEqual([status, conduct, "collegeOffice.refuseStep"]);
    }
  });
});

describe("STAFF-05: the two records of a teacher that differ are named where a return is made", () => {
  let c = "";
  let office: Person;
  let cell: Person;
  const who: Record<string, Person> = {};
  let be: Awaited<ReturnType<typeof programme>>;

  beforeAll(async () => {
    c = await college("staff", ["IQAC", "ACADEMICS"], "COLLEGE", ["ENGINEERING"]);
    office = await person(c, "Office", "ADMIN");
    cell = await person(c, "Quality cell", "IQAC");
    be = await programme(c, "ZZBE", { regulator: "AICTE", stream: "ENGINEERING" });
    // A year the college keeps, for the engineering report to count its teachers in.
    await db.academicTerm.create({ data: { schoolId: c, name: "ZZ Odd", academicYear: "2025–26", startsOn: "2025-07-01", endsOn: "2025-12-31", registrationOpensOn: "2025-06-20", registrationClosesOn: "2025-07-10" } });
    const two = async (name: string, staff: [string | null, string | null], faculty: [string, string | null]) => {
      who[name] = await person(c, name, "FACULTY");
      await db.departmentFaculty.create({ data: { schoolId: c, departmentId: be.departmentId, membershipId: who[name]!.m } });
      await db.staffRecord.create({ data: { schoolId: c, membershipId: who[name]!.m, designation: staff[0], joinedOn: staff[1] ? new Date(`${staff[1]}T00:00:00Z`) : null } });
      await db.facultyRecord.create({ data: { schoolId: c, membershipId: who[name]!.m, designation: faculty[0], joinedOn: faculty[1], appointment: "REGULAR", highestQualification: "PHD" } });
    };
    await two("Anil", ["Associate Professor", "2016-06-01"], ["ASSISTANT_PROFESSOR", "2018-06-01"]);
    await two("Bina", ["Professor and Head", "2015-06-01"], ["PROFESSOR", "2015-07-01"]);
    await two("Chitra", ["ASSISTANT_PROFESSOR", "2015-06-01"], ["PROFESSOR", "2015-06-01"]);
    // The same thing said otherwise is no difference, and a record that is blank says nothing.
    await two("Dilip", ["Asst. Professor", "2015-06-01"], ["ASSISTANT_PROFESSOR", "2015-06-01"]);
    await two("Esha", [translator("mr")("iqac.designation.PROFESSOR"), null], ["PROFESSOR", "2015-06-01"]);
    await two("Farid", [null, "2015-06-01"], ["LECTURER", null]);
  }, 60_000);

  const on = (key: string) => formatDateKey(key, { day: "numeric", month: "short", year: "numeric" }, "en");
  const expected = () => [
    `${who.Anil!.name}: the designation is "Associate Professor" in the staff record and "${words("iqac.designation.ASSISTANT_PROFESSOR")}" in the faculty record; the joining day is ${on("2016-06-01")} in the first and ${on("2018-06-01")} in the second.`,
    `${who.Bina!.name}: the joining day is ${on("2015-06-01")} in the staff record and ${on("2015-07-01")} in the faculty record.`,
    `${who.Chitra!.name}: the designation is "${words("iqac.designation.ASSISTANT_PROFESSOR")}" in the staff record and "${words("iqac.designation.PROFESSOR")}" in the faculty record.`,
  ];
  const links = () => ["Anil", "Bina", "Chitra"].map((n) => `/admin/faculty-records?teacher=${who[n]!.m}#faculty-${who[n]!.m}`);

  it("on the faculty records and among the returns, for the office and the quality cell, a line each with both words and a link", async () => {
    for (const reader of [office, cell]) {
      const records = facultyRecordsSchema.parse(await facultyRecords(reader.ctx)).recordsDiffer!;
      const returns = collegeFilingsSchema.parse(await listFilings(reader.ctx)).recordsDiffer!;
      expect(records.map((l) => l.text)).toEqual(expected());
      expect(records.map((l) => l.href)).toEqual(links());
      expect(returns).toEqual(records);
    }
    const { RecordsDiffer } = await import("@/components/iqac/records-differ");
    const lines = (await facultyRecords(office.ctx)).recordsDiffer;
    const html = draw(React.createElement(RecordsDiffer, { t, lines }));
    for (const [n, text] of expected().entries()) expect([html.includes(`href="${links()[n]}"`), html.includes(text)]).toEqual([true, true]);
    expect(draw(React.createElement(RecordsDiffer, { t, lines: [] }))).not.toContain("records-differ");
  });

  it("among what the engineering report still lacks, with no link for a head who cannot open the page", async () => {
    const facts = (await nbaReportFacts(c, be.id, { year: 2025, format: "TIER2_2025", setUp: nbaSetUpSchema.parse({ engineeringProgrammeIds: [be.id], seatKindsAboveApproved: [] }), figures: [] }, "2026-05-01"))!;
    for (const [role, href] of [["IQAC", links()], ["HOD", [null, null, null]]] as const) {
      const lines = missingWords({ t, locale: "en", today: TODAY, role, courseName: () => "ZZ BE" }, facts).filter((l) => l.text.includes("in the faculty record"));
      expect(lines.map((l) => l.text)).toEqual(expected());
      expect(lines.map((l) => l.href)).toEqual(href);
    }
    // A report sent before the lines were kept is still read.
    const older = { ...facts.missing.teachers, differ: undefined };
    expect(() => missingWords({ t, locale: "en", today: TODAY, role: "IQAC", courseName: () => "" }, { ...facts, missing: { ...facts.missing, teachers: older } })).not.toThrow();
  });
});

describe("RESEARCH-09: the 20 credits bind engineering and diplomas under AICTE, and no other programme", () => {
  let c = "";
  let tpo: Person;
  const student: Record<string, Person> = {};
  const ready = async (who: string) => (await db.internship.create({ data: { schoolId: c, studentMembershipId: student[who]!.m, companyName: "ZZ Works", kind: "INDUSTRY", fromKey: "2026-01-01", toKey: "2026-01-31", hours: 300, windowSemester: 2, supervisorName: "ZZ", status: "EVALUATED", industryGrade: "A", vivaMarks: 80, reportFileId: "zz" }, select: { id: true } })).id;

  beforeAll(async () => {
    c = await college("interns", ["PLACEMENT", "ACADEMICS"], "COLLEGE", ["ENGINEERING", "MANAGEMENT"]);
    tpo = await person(c, "Placement cell", "TPO");
    for (const [who, o] of Object.entries({ BE: { regulator: "AICTE", stream: "ENGINEERING" }, POLY: { regulator: "AICTE", stream: "ENGINEERING", level: "DIPLOMA", durationYears: 3 }, MBA: { regulator: "AICTE", stream: "MANAGEMENT", level: "PG", durationYears: 2 }, UNSAID: { regulator: "AICTE" } })) {
      student[who] = await person(c, `${who} student`, "STUDENT");
      await seat(c, await programme(c, `ZZ${who}`, o), student[who]!.m, 2024);
    }
  }, 60_000);

  it("an MBA student's 24 credits are taken, and an engineering, a diploma and an unmarked programme stop at 20", async () => {
    expect(await evaluateInternship(tpo.ctx, await ready("MBA"), { credits: 24 })).toMatchObject({ status: "CREDITED", credits: 24, uncapped: true, rule: "SCHEME" });
    // Past the programme's own total too: no ceiling is checked.
    expect(await evaluateInternship(tpo.ctx, await ready("MBA"), { credits: 100 })).toMatchObject({ credits: 100 });
    for (const who of ["BE", "POLY", "UNSAID"]) {
      await expect(evaluateInternship(tpo.ctx, await ready(who), { credits: 24 })).rejects.toMatchObject({ key: "placement.refuseCreditsOverMax", status: 409 });
      expect((await myInternships(student[who]!.m)).rule).toMatchObject({ kind: "AICTE", creditsMax: 20 });
    }
  });

  it("the staff's list and the student's own page say that no ceiling is checked", async () => {
    const list = internshipListSchema.parse(await listInternships(tpo.ctx));
    expect([list.uncapped, list.ruleKinds]).toEqual([true, ["AICTE", "SCHEME"]]);
    const html = draw(React.createElement(InternshipStaffList, { internships: list.internships.filter((i) => i.studentMembershipId === student.MBA!.m), t, back: "/", canDecide: true, supervisors: [], rule: list.rule, ruleKinds: list.ruleKinds, uncapped: list.uncapped }));
    expect(html).toContain(words("placement.internshipNoCeiling"));
    expect((await myInternships(student.MBA!.m)).rule).toMatchObject({ uncapped: true });
    for (const l of ["en", "hi", "mr"] as const) for (const k of ["placement.internshipNoCeiling", "placement.myInternshipsNoCeiling"]) expect(words(k, l)).not.toBe(k);
  });
});

describe("asset-day: the auditor's file dates a disposal by the college's own day", () => {
  it("an asset disposed of at half past two in the morning of 5 December is of 5 December, not the 4th", async () => {
    const c = await college("assets", ["INVENTORY"]);
    const office = await person(c, "Stores office", "ADMIN");
    await db.asset.create({ data: { schoolId: c, tagNumber: "ZZ-0001", name: "ZZ Projector", location: "ZZ Hall", costPaise: 50_000 * RS, purchaseDate: new Date("2024-12-05T00:00:00Z"), status: "DISPOSED", disposedAt: new Date("2025-12-04T21:00:00Z") } });
    const row = (await fixedAssetRegisterExport(office.ctx)).csv.split(/\r?\n/).find((l) => l.includes("ZZ-0001"))!;
    expect(row.split(",").at(-1)!.replace(/"/g, "")).toBe("2025-12-05");
  });
});

describe("EXAM-06: a teacher-education student's examination form is judged on the classes alone", () => {
  let c = "";
  let student: Person;
  let teacher: Person;
  let bed: Awaited<ReturnType<typeof programme>>;
  let term = "";
  let course = "";

  beforeAll(async () => {
    c = await college("bed", ["ACADEMICS", "EXAMS"], "COLLEGE", ["EDUCATION"]);
    student = await person(c, "Trainee", "STUDENT");
    teacher = await person(c, "Educator", "FACULTY");
    bed = await programme(c, "ZZBED", { regulator: "NCTE", stream: "EDUCATION", durationYears: 2, threshold: 80 });
    await seat(c, bed, student.m);
    term = (await db.academicTerm.create({ data: { schoolId: c, name: "ZZ Now", academicYear: "2026–27", startsOn: addDaysToKey(TODAY, -60), endsOn: addDaysToKey(TODAY, 60), registrationOpensOn: addDaysToKey(TODAY, -60), registrationClosesOn: addDaysToKey(TODAY, -50) }, select: { id: true } })).id;
    course = (await db.course.create({ data: { schoolId: c, schemeId: bed.schemeId, code: "ZZPED", name: "ZZ Pedagogy", semester: 1, creditsL: 3, kind: "CORE" }, select: { id: true } })).id;
    const offeringId = (await db.courseOffering.create({ data: { schoolId: c, termId: term, courseId: course, facultyMembershipId: teacher.m, lectureHours: 3 }, select: { id: true } })).id;
    await db.courseRegistration.create({ data: { schoolId: c, studentMembershipId: student.m, offeringId, termId: term, kind: "CORE" } });
    const lectures = await db.lecture.createManyAndReturn({ data: Array.from({ length: 20 }, (_, i) => ({ schoolId: c, offeringId, dateKey: addDaysToKey(TODAY, -1 - i), startMinute: 540, endMinute: 590, kind: i < 15 ? "LECTURE" : "LAB" })), select: { id: true } });
    // 17 of 20: 85 per cent, above the council's 80 for classes and practical work and below its 90 for the internship.
    await db.lectureAttendance.createMany({ data: lectures.map((l, i) => ({ schoolId: c, lectureId: l.id, studentMembershipId: student.m, status: i < 17 ? "PRESENT" : "ABSENT", markedByMembershipId: teacher.m })) });
  }, 60_000);

  it("at the council's 80 for classes; the practice-teaching register holds spans of weeks and no day attended, so nothing there is read or pooled", async () => {
    const judged = async () => (await eligibilityForTerm(term, { studentMembershipId: student.m })).map((e) => ({ percent: e.percent, threshold: e.threshold, eligible: e.eligible }));
    const classes = [{ percent: 85, threshold: 80, eligible: true }];
    expect(await judged()).toEqual(classes);
    const school = await db.practiceSchool.create({ data: { schoolId: c, name: "ZZ Practice school" }, select: { id: true } });
    const posting = await db.teachingPracticePosting.create({ data: { schoolId: c, studentMembershipId: student.m, practiceSchoolId: school.id, fromKey: addDaysToKey(TODAY, -50), toKey: addDaysToKey(TODAY, -30) } });
    expect(Object.keys(posting).filter((k) => /attend|present|days/i.test(k))).toEqual([]);
    expect(await judged()).toEqual(classes);
    await db.teachingPracticePosting.update({ where: { id: posting.id }, data: { cancelledAt: new Date(), cancelReason: "ZZ did not attend" } });
    expect(await judged()).toEqual(classes);
    // The class register has no word for a day of internship: a lecture is a lecture, a laboratory or a tutorial.
    expect(LECTURE_KINDS).toEqual(["LECTURE", "LAB", "TUTORIAL"]);
    const session = await db.examSession.create({ data: { schoolId: c, termId: term, name: "ZZ Summer", status: "FORMS" }, select: { id: true } });
    const form = await db.examForm.create({ data: { schoolId: c, sessionId: session.id, studentMembershipId: student.m, coursesJson: JSON.stringify([{ courseId: course, kind: "REGULAR" }]) }, select: { id: true } });
    await submitForm(student.ctx, form.id);
    expect((await db.examForm.findUniqueOrThrow({ where: { id: form.id } })).status).toBe("SUBMITTED");
  });
});
