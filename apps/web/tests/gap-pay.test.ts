/**
 * PAY, AS THE GAP REVIEW OF 22 DECEMBER 2026 FOUND IT: each case holds one entry's own example.
 *
 * EXTRA-D02 State insurance on the law's wages; EXTRA-M04 its contribution period; EXTRA-D03 half of the wages;
 * EXTRA-M06 a rise dated inside the month; EXTRA-M07 professional tax with no gender on record; EXTRA-M14 a half day
 * under paid leave; STAFF-06 cost by a teacher's own department. On two ZZ colleges of its own.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { PayslipLine, PayslipView, SalaryComponentCode } from "@edulink/contracts";
import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { computeSlip, lopHalfDaysFor, slipDigest, totalsOf, type ComponentInput, type SlipInput } from "@/lib/payroll-rules";
import { draftRun, editSlip, listAdvances, lockRun, payrollExport, payrollSummary, payslipDocument, recordAdvance, runView, savePayrollSettings, saveSalary, saveStructure } from "@/lib/payroll";
import { renderPayslipPdf } from "@/lib/payslip-pdf";

const db = new PrismaClient();
const STAMP = Date.now();
const rs = (rupees: number) => Math.round(rupees * 100);
type Where = { school: string; admin: string };
const main: Where = { school: "", admin: "" };
const big: Where = { school: "", admin: "" };
/** Memberships and structures of the first college by their short names. */
const m: Record<string, string> = {};
const st: Record<string, string> = {};
const users: string[] = [];

async function as(at: Where) {
  __resetCookies();
  __setHeaders({});
  await createSession(at.admin, { schoolId: at.school, role: "ADMIN" as never });
  return (await getSession())!;
}
async function college(tag: string): Promise<Where> {
  const school = (await db.school.create({ data: { name: `ZZ Gap Pay ${tag} ${STAMP}`, slug: `zz-gap-pay-${tag.toLowerCase()}-${STAMP}`, code: `ZGP${tag[0]}-${String(STAMP).slice(-5)}`, contactEmail: `zz-gap-pay-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE" }, select: { id: true } })).id;
  await db.schoolModule.create({ data: { schoolId: school, module: "PAYROLL" } });
  return { school, admin: (await person(school, `${tag} Admin`, "ADMIN")).user };
}
async function person(schoolId: string, name: string, role: string, gender: string | null = "M") {
  const user = await db.user.create({ data: { name: `ZZ Gap ${name}`, email: `zz-gap-pay-${name.toLowerCase().replace(/\W/g, "-")}-${STAMP}@test.invalid` }, select: { id: true } });
  users.push(user.id);
  const member = await db.membership.create({ data: { userId: user.id, schoolId, role, status: "ACTIVE" }, select: { id: true } });
  await db.staffRecord.create({ data: { schoolId, membershipId: member.id, designation: name, gender, birthdate: new Date("1985-02-02T00:00:00Z") } });
  return { user: user.id, member: member.id };
}
const salary = (membershipId: string, structureId: string, from: string, basic: number) => ({ membershipId, structureId, effectiveFrom: from, basicPaise: rs(basic), overrides: {}, pfUan: "", esiNumber: "3100012345", pan: "", bankAccount: "", bankIfsc: "", bankName: "", paymentMode: "CASH" as const, pfPension: "IN" as const });
const slipOf = (slips: PayslipView[] | null, who: string) => slips!.find((s) => s.membershipId === m[who])!;
const line = (s: { lines: PayslipLine[] }, code: PayslipLine["code"]) => s.lines.find((l) => l.code === code);
/** State insurance on a slip in rupees: the wages, the employee's share and the college's; null where none is taken. */
const esi = (s: { lines: PayslipLine[] }) => {
  const [ee, er] = [line(s, "ESI_EMPLOYEE"), line(s, "ESI_EMPLOYER")];
  return ee && er ? { wages: ee.basePaise! / 100, employee: ee.paise / 100, college: er.paise / 100 } : null;
};

const c = (code: SalaryComponentCode, rupees = 0): ComponentInput => ({ code, label: "", formula: "FIXED", value: rs(rupees) });
const slip = (over: Partial<SlipInput>): SlipInput => ({
  month: "2026-10",
  daysInMonth: 31,
  lopHalfDays: 0,
  basicPaise: rs(13_000),
  components: [c("BASIC"), c("ESI_EMPLOYEE"), c("ESI_EMPLOYER")],
  overrides: {},
  settings: { pfEnabled: true, pfOnFullBasic: false, esiEnabled: true, ptState: "MH" },
  gender: "M",
  arrearsPaise: 0,
  tdsOverridePaise: null,
  advances: [],
  ...over,
});
const allow = [c("HRA", 5_200), c("CONVEYANCE", 3_800)];

beforeAll(async () => {
  Object.assign(main, await college("Main"));
  Object.assign(big, await college("Big"));
  const ctx = await as(main);
  await savePayrollSettings(ctx, { pfEnabled: true, pfOnFullBasic: false, esiEnabled: true, ptState: "MH", employerName: "", pfEstablishmentCode: "", esiEmployerCode: "" });
  const structure = async (name: string, components: ComponentInput[]) => (await saveStructure(ctx, { name: `ZZ ${name}`, components })).id;
  st.basic = await structure("Basic and insurance", [c("BASIC"), c("ESI_EMPLOYEE"), c("ESI_EMPLOYER")]);
  st.allow = await structure("With allowances", [c("BASIC"), ...allow, c("ESI_EMPLOYEE"), c("ESI_EMPLOYER")]);
  st.plain = await structure("Basic alone", [c("BASIC")]);
  st.tax = await structure("Basic and the tax", [c("BASIC"), c("PT")]);
  st.all = await structure("Everything the law takes", [c("BASIC"), c("PF_EMPLOYEE"), c("PF_EMPLOYER"), c("ESI_EMPLOYEE"), c("ESI_EMPLOYER"), c("PT"), c("ADVANCE")]);
  const people: [string, string, number, (string | null)?][] = [["Peon", "allow", 13_000], ["Riser", "basic", 20_500], ["Late", "basic", 22_000], ["Borrower", "all", 14_000], ["Promoted", "plain", 30_000], ["Clerk", "tax", 20_000, null], ["Woman", "tax", 20_000, "F"], ["Rich", "tax", 40_000, null], ["Lecturer", "plain", 30_000]];
  for (const [name, structureOf, basic, gender] of people) {
    m[name] = (await person(main.school, name, "FACULTY", gender === undefined ? "M" : gender)).member;
    await saveSalary(ctx, salary(m[name]!, st[structureOf]!, name === "Late" ? "2026-05-01" : "2026-01-01", basic));
  }
}, 120_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.school.deleteMany({ where: { id: { in: [main.school, big.school].filter(Boolean) } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("EXTRA-D02: State insurance on the wages of the Code on Social Security", () => {
  it("covers a peon on ₹13,000 of basic pay with ₹9,000 of house rent and travel: ₹98 from them and ₹423 from the college", async () => {
    const run = await draftRun(await as(main), "2026-10");
    expect(slipOf(run.slips, "Peon").grossPaise).toBe(rs(22_000));
    expect(esi(slipOf(run.slips, "Peon"))).toEqual({ wages: 13_000, employee: 98, college: 423 });
  });

  it("adds back what is left out beyond half of the pay, and takes the share on those wages", () => {
    const components = [c("BASIC"), c("HRA", 14_000), c("ESI_EMPLOYEE"), c("ESI_EMPLOYER")];
    expect(esi(computeSlip(slip({ basicPaise: rs(8_000), components })))).toEqual({ wages: 11_000, employee: 83, college: 358 });
    // Half of ₹44,000 is past the limit, whatever the basic pay is.
    expect(esi(computeSlip(slip({ basicPaise: rs(8_000), components: [c("BASIC"), c("HRA", 36_000), c("ESI_EMPLOYEE"), c("ESI_EMPLOYER")] })))).toBeNull();
    // Of the arrears, only what the office says is wages counts; until it says, all of it.
    const paid = (arrearsWagesPaise: number | null) => esi(computeSlip(slip({ arrearsPaise: rs(1_000), arrearsWagesPaise })))!.wages;
    expect([paid(null), paid(rs(400))]).toEqual([14_000, 13_400]);
  });

  it("keeps the whole pay for the months before the Code: November 2025 began under the old rule, December under the new", () => {
    const at = (month: string, daysInMonth: number) => esi(computeSlip(slip({ month, daysInMonth, components: [c("BASIC"), ...allow, c("ESI_EMPLOYEE"), c("ESI_EMPLOYER")] })));
    expect(at("2025-11", 30)).toBeNull();
    expect(at("2025-12", 31)).toEqual({ wages: 13_000, employee: 98, college: 423 });
  });
});

describe("EXTRA-M04: State insurance to the end of the contribution period", () => {
  it("takes ₹165 and ₹715 for July to September of somebody who rose from ₹20,500 to ₹22,000 on 1 July, and nothing from October", async () => {
    const ctx = await as(main);
    await saveSalary(ctx, salary(m.Riser!, st.basic!, "2026-07-01", 22_000));
    let sum = 0;
    for (const month of ["2026-07", "2026-08", "2026-09"]) {
      const run = await draftRun(ctx, month);
      expect(esi(slipOf(run.slips, "Riser"))).toEqual({ wages: 22_000, employee: 165, college: 715 });
      expect(line(slipOf(run.slips, "Riser"), "ESI_EMPLOYEE")!.coveredTo).toBe("2026-09");
      sum += 165 + 715;
      // Somebody who has been past the limit since they came is not covered.
      expect(esi(slipOf(run.slips, "Late"))).toBeNull();
    }
    expect(sum).toBe(2_640);
    expect(esi(slipOf((await draftRun(ctx, "2026-10")).slips, "Riser"))).toBeNull();
  });

  it("knows from a locked slip that somebody was covered, where a structure rewritten in place left no earlier salary to read", async () => {
    const ctx = await as(main);
    const id = (await saveStructure(ctx, { name: "ZZ Rewritten", components: [c("BASIC"), c("DA", 500), c("ESI_EMPLOYEE"), c("ESI_EMPLOYER")] })).id;
    m.Rewritten = (await person(main.school, "Rewritten", "FACULTY")).member;
    await saveSalary(ctx, salary(m.Rewritten, id, "2026-01-01", 20_000));
    await draftRun(ctx, "2026-04");
    await lockRun(ctx, "2026-04");
    await saveStructure(ctx, { id, name: "ZZ Rewritten", components: [c("BASIC"), c("DA", 2_000), c("ESI_EMPLOYEE"), c("ESI_EMPLOYER")] });
    const run = await draftRun(ctx, "2026-05");
    expect(esi(slipOf(run.slips, "Rewritten"))).toEqual({ wages: 22_000, employee: 165, college: 715 });
    const later = await draftRun(ctx, "2026-10");
    expect(esi(slipOf(later.slips, "Rewritten"))).toBeNull();
  });
});

describe("EXTRA-D03: a month's deductions stop at half of its wages", () => {
  it("takes ₹5,015 of a ₹10,000 instalment from a man on ₹14,000, pays him ₹7,000, and takes the rest later", async () => {
    const ctx = await as(main);
    const advance = await recordAdvance(ctx, { membershipId: m.Borrower!, amountPaise: rs(10_000), monthlyRecoveryPaise: rs(10_000), reason: "ZZ house repair" });
    // Lent as at the start of November, so that November is the first month to take it back.
    await db.staffAdvance.update({ where: { id: advance.id }, data: { decidedAt: new Date("2026-11-01T06:00:00Z") } });
    const nov = slipOf((await draftRun(ctx, "2026-11")).slips, "Borrower");
    expect(["PF_EMPLOYEE", "ESI_EMPLOYEE", "PT"].map((code) => line(nov, code as never)!.paise / 100)).toEqual([1_680, 105, 200]);
    expect(line(nov, "ADVANCE")).toMatchObject({ paise: rs(5_015), fullPaise: rs(10_000), laterPaise: rs(4_985) });
    expect(nov.netPaise).toBe(rs(7_000));
    await lockRun(ctx, "2026-11");
    expect((await listAdvances(ctx)).advances.find((a) => a.id === advance.id)).toMatchObject({ recoveredPaise: rs(5_015), outstandingPaise: rs(4_985) });
    const dec = slipOf((await draftRun(ctx, "2026-12")).slips, "Borrower");
    expect(line(dec, "ADVANCE")).toMatchObject({ paise: rs(4_985), fullPaise: rs(4_985) });
    expect(line(dec, "ADVANCE")!.laterPaise).toBeUndefined();
  });

  it("never puts off what the law takes, leaves a Government college and the months before the Code alone", () => {
    const advances = [{ id: "a", instalmentPaise: rs(10_000) }];
    const taxed = computeSlip(slip({ basicPaise: rs(14_000), tdsOverridePaise: rs(8_000), advances }));
    expect(line(taxed, "TDS")!.paise).toBe(rs(8_000));
    // Put off whole, the instalment is still on the slip, at nothing, with what is left for later.
    expect(line(taxed, "ADVANCE")).toMatchObject({ paise: 0, laterPaise: rs(10_000) });
    const two = computeSlip(slip({ basicPaise: rs(14_000), advances: [...advances, { id: "b", instalmentPaise: rs(1_000) }] }));
    expect(two.lines.filter((l) => l.code === "ADVANCE").map((l) => [l.paise, l.laterPaise])).toEqual([[rs(6_895), rs(3_105)], [0, rs(1_000)]]);
    const whole = (over: Partial<SlipInput>) => line(computeSlip(slip({ basicPaise: rs(14_000), advances, ...over })), "ADVANCE")!;
    expect(whole({}).paise).toBe(rs(6_895));
    expect(whole({ halfRule: false })).toMatchObject({ paise: rs(10_000) });
    expect(whole({ month: "2025-10" })).toMatchObject({ paise: rs(10_000) });
  });

  it("warns of a deduction the office typed that passes half, and not at a college whose management is the Government", async () => {
    const ctx = await as(main);
    const id = (await saveStructure(ctx, { name: "ZZ Canteen", components: [c("BASIC"), c("OTHER_DEDUCTION", 8_000)] })).id;
    m.Diner = (await person(main.school, "Diner", "FACULTY")).member;
    await saveSalary(ctx, salary(m.Diner, id, "2026-12-01", 14_000));
    expect(slipOf((await draftRun(ctx, "2026-12")).slips, "Diner").warnings).toContain("OVER_HALF");
    await db.school.update({ where: { id: main.school }, data: { managementType: "GOVT" } });
    const run = await draftRun(ctx, "2026-12");
    expect(slipOf(run.slips, "Diner").warnings).not.toContain("OVER_HALF");
    await db.school.update({ where: { id: main.school }, data: { managementType: null } });
  });
});

describe("EXTRA-M06: a salary that begins inside the month", () => {
  it("pays ₹15,000 for the first fifteen days of November and ₹18,000 for the rest, and says so on the slip", async () => {
    const ctx = await as(main);
    m.Mid = (await person(main.school, "Mid", "FACULTY")).member;
    await saveSalary(ctx, salary(m.Mid, st.plain!, "2026-01-01", 30_000));
    await saveSalary(ctx, salary(m.Mid, st.plain!, "2026-03-16", 36_000));
    // A run of March, which has thirty-one days; the entry's own November is held on the sums below.
    const march = slipOf((await draftRun(ctx, "2026-03")).slips, "Mid");
    expect(march.grossPaise).toBe(Math.round((rs(30_000) * 15 + rs(36_000) * 16) / 31));
    const nov = computeSlip(slip({ month: "2026-11", daysInMonth: 30, basicPaise: rs(36_000), components: [c("BASIC")], earlier: [{ until: "2026-11-16", basicPaise: rs(30_000), components: [c("BASIC")], overrides: {} }] }));
    expect(nov.grossPaise).toBe(rs(33_000));
    expect(line(nov, "BASIC")).toMatchObject({ fullPaise: rs(33_000), parts: [{ from: "2026-11-01", to: "2026-11-15", fullPaise: rs(30_000), paise: rs(15_000) }, { from: "2026-11-16", to: "2026-11-30", fullPaise: rs(36_000), paise: rs(18_000) }] });
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await getDocument({ data: new Uint8Array(await renderPayslipPdf(await payslipDocument(ctx, "2026-03", m.Mid))), verbosity: 0 }).promise;
    const words = (await (await pdf.getPage(1)).getTextContent()).items.flatMap((i) => ("str" in i ? [i.str] : [])).join(" ");
    expect(words).toContain("01/03/2026 to 15/03/2026");
    expect(words).toContain("16/03/2026 to 31/03/2026");
  });

  it("takes a lost day at the rate of its own day, and the parts add up to the month to the paisa", () => {
    const earlier = [{ until: "2026-11-11", basicPaise: 3_000_001, components: [c("BASIC"), c("HRA", 1_000)], overrides: {} }, { until: "2026-11-21", basicPaise: 3_333_333, components: [c("BASIC")], overrides: {} }];
    const month = (lost: number[], over: Partial<SlipInput> = {}) =>
      computeSlip(slip({ month: "2026-11", daysInMonth: 30, basicPaise: 3_700_007, components: [c("BASIC"), c("DA", 777.77)], earlier, lopHalfDays: 2 * lost.length, pf: { days: Array.from({ length: 30 }, (_, i) => ({ onRoll: true, lostHalves: lost.includes(i + 1) ? 2 : 0 })) }, ...over }));
    for (const s of [month([]), month([3, 4, 17]), month([], { lopHalfDays: 5 })]) {
      for (const l of s.lines.filter((x) => x.parts)) expect(l.parts!.reduce((a, p) => a + p.paise, 0)).toBe(l.paise);
      expect(totalsOf(s.lines).grossPaise).toBe(s.grossPaise);
      // An allowance that ended inside the month is paid for its own days, and one that began in it for its own.
      expect(line(s, "HRA")!.parts!.map((p) => p.paise > 0)).toEqual([true, false, false]);
      expect(line(s, "DA")!.parts!.map((p) => p.paise > 0)).toEqual([false, false, true]);
    }
    // Two lines, each rounded once: within a paisa of the day's own ₹1,033.33.
    expect(Math.abs(month([]).grossPaise - month([1]).grossPaise - (3_000_001 + 100_000) / 30)).toBeLessThanOrEqual(2);
  });

  it("changes nothing where a new salary pays the same, as for a new bank account, and counts the fund by each day's own wages", () => {
    const fund = [c("BASIC"), c("PF_EMPLOYEE"), c("PF_EMPLOYER")];
    const alone = slip({ month: "2026-11", daysInMonth: 30, basicPaise: rs(20_000), components: fund, lopHalfDays: 3 });
    expect(computeSlip({ ...alone, earlier: [{ until: "2026-11-09", basicPaise: rs(20_000), components: fund, overrides: {} }] })).toEqual(computeSlip(alone));
    // From ₹12,000 to ₹30,000 on 17 September 2026: ₹6,400 of the first sixteen days, and ₹11,666.67 of the ₹14,000 after, the new ceiling's share.
    const rise = computeSlip(slip({ month: "2026-09", daysInMonth: 30, basicPaise: rs(30_000), components: fund, earlier: [{ until: "2026-09-17", basicPaise: rs(12_000), components: fund, overrides: {} }] }));
    expect(line(rise, "PF_EMPLOYEE")!.basePaise).toBe(rs(18_067));
  });
});

describe("EXTRA-M07: professional tax with no gender on record", () => {
  it("tells the office of a clerk on ₹20,000 taxed as a man, and guesses nothing", async () => {
    const run = await draftRun(await as(main), "2026-12");
    expect(line(slipOf(run.slips, "Clerk"), "PT")!.paise).toBe(rs(200));
    expect(slipOf(run.slips, "Clerk").warnings).toEqual(["PF_MUST_JOIN", "ESI_MUST_JOIN", "NO_GENDER"]);
    expect(line(slipOf(run.slips, "Woman"), "PT")).toBeUndefined();
    expect(slipOf(run.slips, "Woman").warnings).toEqual(["PF_MUST_JOIN", "ESI_MUST_JOIN"]);
    // Past ₹25,000 a woman pays the same ₹200: there is nothing to put right.
    expect(slipOf(run.slips, "Rich").warnings).not.toContain("NO_GENDER");
  });
});

describe("EXTRA-M14: half a day's work on a day of paid leave", () => {
  it("takes nothing from a lecturer on casual leave who came in for the morning, ₹500 from one with no leave", async () => {
    const day = (leaveKind: string | null) => lopHalfDaysFor([{ employed: true, working: true, status: "HALF_DAY", leaveKind }]);
    expect([day("CASUAL"), day(null), day("UNPAID")]).toEqual([0, 1, 1]);
    const ctx = await as(main);
    const at = { schoolId: main.school, dateKey: "2026-06-10", status: "HALF_DAY" };
    await db.staffAttendance.createMany({ data: [{ ...at, membershipId: m.Lecturer! }, { ...at, membershipId: m.Promoted! }] });
    await db.leaveRequest.create({ data: { schoolId: main.school, teacherMembershipId: m.Lecturer!, fromDateKey: "2026-06-10", toDateKey: "2026-06-10", kind: "CASUAL", reason: "ZZ", status: "APPROVED" } });
    const run = await draftRun(ctx, "2026-06");
    expect(slipOf(run.slips, "Lecturer").grossPaise).toBe(rs(30_000));
    expect(slipOf(run.slips, "Promoted").grossPaise).toBe(rs(29_500));
  });
});

describe("STAFF-06: cost by department", () => {
  it("shows Physics ₹12,00,000 and Chemistry ₹8,00,000, the head among their teachers, and a desk under its own name", async () => {
    const ctx = await as(big);
    await savePayrollSettings(ctx, { pfEnabled: false, pfOnFullBasic: false, esiEnabled: false, ptState: "NONE", employerName: "", pfEstablishmentCode: "", esiEmployerCode: "" });
    const structureId = (await saveStructure(ctx, { name: "ZZ Teaching", components: [c("BASIC")] })).id;
    const paid = async (name: string, role: string) => {
      const member = (await person(big.school, name, role)).member;
      await db.staffSalary.create({ data: { schoolId: big.school, membershipId: member, structureId, effectiveFromKey: "2026-01-01", basicPaise: rs(100_000), overridesJson: "{}", paymentMode: "CASH" } });
      return member;
    };
    const physics: string[] = [];
    for (let i = 0; i < 12; i++) physics.push(await paid(`Physics ${i + 1}`, i ? "FACULTY" : "HOD"));
    const chemistry: string[] = [];
    for (let i = 0; i < 8; i++) chemistry.push(await paid(`Chemistry ${i + 1}`, "FACULTY"));
    await paid("Librarian", "LIBRARIAN");
    // The head is known by the department alone; the others by their own place in it.
    const phy = await db.department.create({ data: { schoolId: big.school, code: "PHY", name: "Physics", hodMembershipId: physics[0] }, select: { id: true } });
    const che = await db.department.create({ data: { schoolId: big.school, code: "CHE", name: "Chemistry" }, select: { id: true } });
    await db.departmentFaculty.createMany({ data: [...physics.slice(1).map((membershipId) => ({ schoolId: big.school, departmentId: phy.id, membershipId })), ...chemistry.map((membershipId) => ({ schoolId: big.school, departmentId: che.id, membershipId }))] });
    await draftRun(ctx, "2026-11");
    await lockRun(ctx, "2026-11");
    const cost = (await payrollSummary(ctx)).costByDepartment.map((d) => [d.departmentName ?? d.department, d.headcount, d.grossPaise / 100]);
    expect(cost).toEqual([["Physics", 12, 1_200_000], ["Chemistry", 8, 800_000], ["LIBRARIAN", 1, 100_000]]);
    expect((await runView(ctx, "2026-11")).slips!.filter((s) => s.departmentName === "Physics").every((s) => s.department === "FACULTY")).toBe(true);
  }, 120_000);
});

describe("a run drawn before these rules", () => {
  /** A slip as it was kept before: no day of the rules on its basic pay. */
  const older = async (month: string) => {
    const run = await db.payrollRun.findFirstOrThrow({ where: { schoolId: main.school, month }, select: { id: true } });
    const row = await db.payslip.findFirstOrThrow({ where: { runId: run.id, membershipId: m.Lecturer! }, select: { id: true, linesJson: true } });
    await db.payslip.update({ where: { id: row.id }, data: { linesJson: JSON.stringify((JSON.parse(row.linesJson) as PayslipLine[]).map((l) => ({ ...l, rules: undefined }))) } });
    return run.id;
  };

  it("cannot be locked by accident as a draft, and once locked stays as it was", async () => {
    const ctx = await as(main);
    await draftRun(ctx, "2026-02");
    await older("2026-02");
    expect(slipOf((await runView(ctx, "2026-02")).slips, "Lecturer").warnings).toEqual(["RULES_REDRAW"]);
    await expect(lockRun(ctx, "2026-02")).rejects.toMatchObject({ key: "payroll.refuseRulesRedraw", status: 409 });
    // Working one slip out again by hand brings it on to the rules; so does drawing the run again.
    expect((await editSlip(ctx, "2026-02", m.Lecturer!, { notes: "ZZ" })).warnings).toEqual([]);
    expect((await lockRun(ctx, "2026-02")).status).toBe("LOCKED");
    const runId = await older("2026-02");
    const digest = slipDigest(await db.payslip.findMany({ where: { runId } }));
    expect(slipOf((await runView(ctx, "2026-02")).slips, "Lecturer").warnings).toEqual([]);
    expect((await payrollExport(ctx, "2026-02", "ESI")).content).toContain("13000");
    expect(slipDigest(await db.payslip.findMany({ where: { runId } }))).toBe(digest);
  });
});
