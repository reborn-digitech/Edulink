/**
 * WHERE THE PAY OF A MONTH AND ITS PROVIDENT FUND MEET (23 December 2026).
 *
 * gap-pay.test.ts holds a salary that begins inside a month, State insurance and the half of the wages; gap-fund.test.ts
 * the fund by the days of a month, its arrears and the lock. This suite holds the months in which both are true at once.
 * Every sum in it was worked out by hand from the rules first, and stands beside the case. Each group has a ZZ college
 * of its own, because a run is a whole college's.
 */
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { PayslipLine, PayslipView, PfPension, SalaryComponentCode } from "@edulink/contracts";
import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { computeSlip, slipDigest, type ComponentInput, type SlipInput } from "@/lib/payroll-rules";
import { draftRun, editSlip, lockRun, myPayslips, myStatement, payrollExport, payslipDocument, recordAdvance, runView, savePayrollSettings, saveSalary, saveStructure } from "@/lib/payroll";
import { renderPayslipPdf } from "@/lib/payslip-pdf";
import { tallyPayroll } from "@/lib/tally-export";

const db = new PrismaClient();
const STAMP = Date.now();
const rs = (rupees: number) => Math.round(rupees * 100);
/** A case sets a college up and draws several runs, which takes minutes on a machine with much else to do. */
const LONG = 600_000;
const made = { schools: [] as string[], users: [] as string[] };
const part = (code: SalaryComponentCode, rupees = 0): ComponentInput => ({ code, label: "", formula: "FIXED", value: rs(rupees) });
const PF = [part("PF_EMPLOYEE"), part("PF_EMPLOYER")];
const ESI = [part("ESI_EMPLOYEE"), part("ESI_EMPLOYER")];

/** A salary: `hra` its house rent, `on` its structure, the first where nothing is said. */
type Pay = { from?: string; basic: number; hra?: number; on?: string; pension?: PfPension | null; bank?: string };
type Who = { name: string; pay: Pay[]; joined?: string };

async function college(tag: string, structures: Record<string, ComponentInput[]>, people: Who[], also: { esi?: boolean; pt?: boolean } = {}) {
  const slug = `zz-gap-payfund-${tag}-${STAMP}`;
  const school = (await db.school.create({ data: { name: `ZZ Gap payfund ${tag} ${STAMP}`, slug, code: `ZGJ${tag.toUpperCase()}${String(STAMP).slice(-5)}`, contactEmail: `${slug}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE" }, select: { id: true } })).id;
  made.schools.push(school);
  await db.schoolModule.create({ data: { schoolId: school, module: "PAYROLL" } });
  const person = async (name: string, role: string, joined?: string) => {
    const user = (await db.user.create({ data: { name: `ZZ Gap ${name}`, email: `${slug}-${name.toLowerCase()}@test.invalid` }, select: { id: true } })).id;
    made.users.push(user);
    const member = (await db.membership.create({ data: { userId: user, schoolId: school, role, status: "ACTIVE" }, select: { id: true } })).id;
    await db.staffRecord.create({ data: { schoolId: school, membershipId: member, designation: name, gender: "M", birthdate: new Date("1985-02-02T00:00:00Z"), joinedOn: joined ? new Date(`${joined}T00:00:00Z`) : null } });
    return { user, member };
  };
  const signIn = async (user: string, role: string) => {
    __resetCookies();
    __setHeaders({});
    await createSession(user, { schoolId: school, role: role as never });
    return (await getSession())!;
  };
  const ctx = await signIn((await person("Admin", "ADMIN")).user, "ADMIN");
  await savePayrollSettings(ctx, { pfEnabled: true, pfOnFullBasic: false, esiEnabled: Boolean(also.esi), ptState: also.pt ? "MH" : "NONE", employerName: "ZZ Gap Trust", pfEstablishmentCode: "MHBAN0000004000", esiEmployerCode: "" });
  const structure: Record<string, string> = {};
  for (const [name, components] of Object.entries(structures)) structure[name] = (await saveStructure(ctx, { name: `ZZ ${name}`, components })).id;
  const [m, users, uan]: Record<string, string>[] = [{}, {}, {}];
  const pay = async (who: string, p: Pay) =>
    void (await saveSalary(ctx, { membershipId: m![who]!, structureId: structure[p.on ?? Object.keys(structures)[0]!]!, effectiveFrom: p.from ?? "2026-01-01", basicPaise: rs(p.basic), overrides: p.hra === undefined ? {} : { HRA: rs(p.hra) }, pfUan: uan![who]!, esiNumber: "3100012345", pan: "", bankAccount: p.bank ?? "", bankIfsc: p.bank ? "SBIN0001234" : "", bankName: "", paymentMode: p.bank ? "BANK" : "CASH", pfPension: p.pension === undefined ? "IN" : p.pension }));
  const add = async (p: Who) => {
    const made = await person(p.name, "FACULTY", p.joined);
    m![p.name] = made.member;
    users![p.name] = made.user;
    uan![p.name] = String(100900000000 + Object.keys(m!).length);
    for (const s of p.pay) await pay(p.name, s);
  };
  for (const p of people) await add(p);
  const slip = async (month: string, who: string) => (await runView(ctx, month)).slips!.find((s) => s.membershipId === m![who])!;
  const edit = (month: string, who: string, e: Parameters<typeof editSlip>[3]) => editSlip(ctx, month, m![who]!, e);
  const absent = async (who: string, ...days: string[]) => void (await db.staffAttendance.createMany({ data: days.map((dateKey) => ({ schoolId: school, membershipId: m![who]!, dateKey, status: "ABSENT" })) }));
  /** Everybody's marks and the lock's answer, the draft as it stands. */
  const marks = async (month: string) => Object.fromEntries(Object.keys(m!).map((who) => [who, [] as string[]]).concat((await runView(ctx, month)).slips!.map((s) => [Object.keys(m!).find((k) => m![k] === s.membershipId)!, s.warnings])));
  return { school, ctx, m: m!, users: users!, uan: uan!, signIn, pay, add, slip, edit, absent, marks };
}

const line = (s: { lines: PayslipLine[] }, code: PayslipLine["code"]) => s.lines.find((l) => l.code === code);
/** A slip's fund in rupees: the wages, the member's share, the pension's and the employer's rest. */
const fund = (s: { lines: PayslipLine[] }, late = false) => {
  const ee = line(s, late ? "PF_EMPLOYEE_ARREARS" : "PF_EMPLOYEE");
  const er = line(s, late ? "PF_EMPLOYER_ARREARS" : "PF_EMPLOYER");
  return ee && er ? { wages: ee.basePaise! / 100, member: ee.paise / 100, pension: er.epsPaise! / 100, rest: (er.paise - er.epsPaise!) / 100 } : null;
};
const sums = (wages: number, member: number, pension: number, rest: number) => ({ wages, member, pension, rest });
const partsOf = (s: PayslipView, code: PayslipLine["code"] = "BASIC") => line(s, code)!.parts?.map((p) => p.paise / 100);
const arrears = (rupees: number, from: string, to = from, pf = rupees) => ({ arrearsPaise: rs(rupees), arrearsPfPaise: rs(pf), arrearsFromMonth: from, arrearsToMonth: to });
const refusal = (p: Promise<unknown>) => p.then(() => "not refused", (e) => e.key as string);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  await db.session.deleteMany({ where: { userId: { in: made.users } } });
  await db.notification.deleteMany({ where: { userId: { in: made.users } } });
  await db.school.deleteMany({ where: { id: { in: made.schools } } });
  await db.user.deleteMany({ where: { id: { in: made.users } } });
  await db.$disconnect();
});

describe("a raise inside a month, for somebody in the fund", () => {
  it("MEET-1, MEET-8: ₹30,000 to ₹36,000 on 16 November: one set of figures on the slip, the PDF, the return, the Tally voucher, the bank's file, the statement and the phone", async () => {
    const c = await college("a", { with: [part("BASIC"), part("HRA"), ...PF] }, [
      // Sixty in the hundred is basic pay: 9,000 + 10,800 = 19,800 of 15,000 + 18,000 = 33,000, and half of that is 16,500.
      { name: "Sixty", pay: [{ basic: 18_000, hra: 12_000, bank: "12345678901" }, { from: "2026-11-16", basic: 21_600, hra: 14_400, bank: "12345678901" }] },
      // Forty: 6,000 + 7,200 = 13,200, so the half, 16,500.
      { name: "Forty", pay: [{ basic: 12_000, hra: 18_000 }, { from: "2026-11-16", basic: 14_400, hra: 21_600 }] },
      // Forty, then sixty: 6,000 + 10,800 = 16,800, past the half of the month, though the first fifteen days are not past theirs.
      { name: "Mixed", pay: [{ basic: 12_000, hra: 18_000 }, { from: "2026-11-16", basic: 21_600, hra: 14_400 }] },
    ]);
    await draftRun(c.ctx, "2026-11");
    const sixty = await c.slip("2026-11", "Sixty");
    expect([sixty.grossPaise, partsOf(sixty), partsOf(sixty, "HRA")]).toEqual([rs(33_000), [9_000, 10_800], [6_000, 7_200]]);
    expect(fund(sixty)).toEqual(sums(19_800, 2_376, 1_649, 727));
    expect(fund(await c.slip("2026-11", "Forty"))).toEqual(sums(16_500, 1_980, 1_374, 606));
    expect(fund(await c.slip("2026-11", "Mixed"))).toEqual(sums(16_800, 2_016, 1_399, 617));
    expect(await c.marks("2026-11")).toEqual({ Sixty: [], Forty: [], Mixed: [] });
    await lockRun(c.ctx, "2026-11");

    // The return: gross, the three wages, the member's share, the pension, the rest, days not paid, refund.
    const ecr = (await payrollExport(c.ctx, "2026-11", "PF_ECR")).content.split("\n").map((l) => l.split("#~#"));
    expect(ecr.find((f) => f[0] === c.uan.Sixty)!.slice(2)).toEqual(["33000", "19800", "19800", "19800", "2376", "1649", "727", "0", "0"]);
    expect((await payrollExport(c.ctx, "2026-11", "BANK_ADVICE")).content).toContain("30624.00");
    // The voucher: 99,000 of pay and 6,372 of the college's shares; twice 6,372 to the fund; the rest to be paid out.
    const tally = await tallyPayroll(c.ctx, "2026-11", "CSV");
    const ledger = Object.fromEntries(tally.content.trim().split(/\r?\n/).slice(1).map((l) => l.split(",")).map((f) => [f[3], f[4] || f[5]]));
    expect(ledger).toMatchObject({ "Salaries and wages": "99000.00" });
    expect(Object.values(ledger).sort()).toEqual(["12744.00", "6372.00", "92628.00", "99000.00"]);

    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const self = await c.signIn(c.users.Sixty!, "FACULTY");
    const pdf = await getDocument({ data: new Uint8Array(await renderPayslipPdf(await payslipDocument(self, "2026-11", "self"))), verbosity: 0 }).promise;
    const words = (await (await pdf.getPage(1)).getTextContent()).items.flatMap((i) => ("str" in i ? [i.str] : [])).join(" ").replace(/\s+/g, " ");
    for (const figure of ["01/11/2026 to 15/11/2026", "16/11/2026 to 30/11/2026", "9,000", "10,800", "19,800", "33,000", "2,376", "30,624"]) expect(words).toContain(figure);
    // What the phone's payslips are drawn from, and the yearly statement.
    expect((await myPayslips(self)).slips).toMatchObject([{ month: "2026-11", grossPaise: rs(33_000), deductionsPaise: rs(2_376), netPaise: rs(30_624) }]);
    const year = await myStatement(self);
    expect(year).toMatchObject({ grossPaise: rs(33_000), deductionsPaise: rs(2_376), employerPaise: rs(2_376), netPaise: rs(30_624) });
    expect(year.components.map((x) => [x.code, x.paise / 100])).toEqual([["BASIC", 19_800], ["HRA", 13_200], ["PF_EMPLOYEE", 2_376], ["PF_EMPLOYER", 2_376]]);
  }, LONG);

  it("MEET-2: inside September 2026, each day's own pay under the ceiling of its own days: ₹8,000 to the 16th, ₹11,666.67 from the 17th", async () => {
    const c = await college("b", { with: [part("BASIC"), part("HRA"), ...PF], without: [part("BASIC"), part("HRA")] }, [
      // 3,600 for nine days and 5,133.33 for seven are 8,733.33, held to 8,000; then 10,266.67.
      { name: "Tenth", pay: [{ basic: 12_000 }, { from: "2026-09-10", basic: 22_000 }] },
      // 10,666.67 held to 8,000; 4,666.67 for seven days and 6,533.33 for seven.
      { name: "Later", pay: [{ basic: 20_000 }, { from: "2026-09-24", basic: 28_000 }] },
      // The same with 7,933.33 at the end: 12,600 held to 11,666.67.
      { name: "Held", pay: [{ basic: 20_000 }, { from: "2026-09-24", basic: 34_000 }] },
      // Basic pay alone counts: 4,266.67 to the 16th, and 12,133.33 held to 11,666.67.
      { name: "Rent", pay: [{ basic: 8_000, hra: 12_000 }, { from: "2026-09-17", basic: 26_000, hra: 4_000 }] },
      // Of 30,666.67 half is 15,333.33, 5,600 more than the basic pay, and the first sixteen days leave it out: 3,200 + 5,600 held to 8,000, and 6,533.33.
      { name: "Half", pay: [{ basic: 6_000, hra: 34_000 }, { from: "2026-09-17", basic: 14_000, hra: 6_000 }] },
      // Brought into the fund on the 17th with a raise: fourteen days of 22,000.
      { name: "Joins", pay: [{ basic: 16_000, on: "without" }, { from: "2026-09-17", basic: 22_000 }] },
    ]);
    await draftRun(c.ctx, "2026-09");
    const got = Object.fromEntries(await Promise.all(Object.keys(c.m).map(async (who) => [who, fund(await c.slip("2026-09", who))])));
    expect(got).toEqual({ Tenth: sums(18_267, 2_192, 1_522, 670), Later: sums(19_200, 2_304, 1_599, 705), Held: sums(19_667, 2_360, 1_638, 722), Rent: sums(15_933, 1_912, 1_327, 585), Half: sums(14_533, 1_744, 1_211, 533), Joins: sums(10_267, 1_232, 855, 377) });
    expect(partsOf(await c.slip("2026-09", "Tenth"))).toEqual([3_600, 15_400]);
    expect(await refusal(lockRun(c.ctx, "2026-09"))).toBe("not refused");
  }, LONG);
});

describe("into the fund, or out of it, inside a month in which the salary changes", () => {
  it("MEET-3: each side pays the fund on its own days' pay, and only a salary within the limit is marked", async () => {
    const c = await college("c", { with: [part("BASIC"), ...PF], without: [part("BASIC")] }, [
      // Fifteen days of 24,000; of 30,000 they are 15,000, held to fifteen days of the ceiling, 12,500.
      { name: "In", pay: [{ basic: 20_000, on: "without" }, { from: "2026-11-16", basic: 24_000 }] },
      { name: "InHigh", pay: [{ basic: 28_000, on: "without" }, { from: "2026-11-16", basic: 30_000 }] },
      // Fifteen days of 20,000. From the 16th the pay is past the limit, so nobody has to join.
      { name: "Out", pay: [{ basic: 20_000 }, { from: "2026-11-16", basic: 30_000, on: "without" }] },
      // Outside all month: the first fifteen days were within the limit, whatever the month comes to.
      { name: "Never", pay: [{ basic: 20_000, on: "without" }, { from: "2026-11-16", basic: 36_000, on: "without" }] },
      { name: "High", pay: [{ basic: 26_000, on: "without" }, { from: "2026-11-16", basic: 36_000, on: "without" }] },
      // Nobody has said whether the pension scheme covers them, and from the 16th the pay is past the limit.
      { name: "Unsaid", pay: [{ basic: 20_000, pension: null }, { from: "2026-11-16", basic: 28_000, pension: null }] },
    ]);
    await draftRun(c.ctx, "2026-11");
    const got = Object.fromEntries(await Promise.all(Object.keys(c.m).map(async (who) => [who, fund(await c.slip("2026-11", who))])));
    expect(got).toEqual({ In: sums(12_000, 1_440, 1_000, 440), InHigh: sums(12_500, 1_500, 1_041, 459), Out: sums(10_000, 1_200, 833, 367), Never: null, High: null, Unsaid: sums(24_000, 2_880, 1_999, 881) });
    expect(await c.marks("2026-11")).toEqual({ In: [], InHigh: [], Out: [], Never: ["PF_MUST_JOIN"], High: [], Unsaid: ["PENSION_UNSAID"] });
    await lockRun(c.ctx, "2026-11");
    const ecr = (await payrollExport(c.ctx, "2026-11", "PF_ECR")).content.split("\n").map((l) => l.split("#~#"));
    expect(ecr.find((f) => f[0] === c.uan.Out)!.slice(2, 9)).toEqual(["25000", "10000", "10000", "10000", "1200", "833", "367"]);
    expect(ecr.find((f) => f[0] === c.uan.Never)).toBeUndefined();
  }, LONG);
});

describe("arrears for a month that was paid in two parts", () => {
  it("MEET-4: they start from the days as the slip paid them, and a raise dated inside the month adds to its own days", async () => {
    const c = await college("d", { with: [part("BASIC"), ...PF], without: [part("BASIC")] }, [
      { name: "Two", pay: [{ basic: 12_000 }, { from: "2026-09-10", basic: 22_000 }] },
      { name: "Late", pay: [{ basic: 14_000 }] },
      { name: "Joins", pay: [{ basic: 20_000, on: "without" }, { from: "2026-11-16", basic: 24_000 }] },
    ]);
    await draftRun(c.ctx, "2026-09");
    await lockRun(c.ctx, "2026-09");
    // Paid in November: 20,000 from 17 September for somebody locked on 14,000, and for somebody whose September was never run here.
    await c.pay("Late", { from: "2026-09-17", basic: 20_000 });
    await c.add({ name: "Unrun", pay: [{ basic: 14_000 }, { from: "2026-09-17", basic: 20_000 }] });
    await draftRun(c.ctx, "2026-11");
    // 100 a day more: the first sixteen days are at their 8,000, and 10,266.67 + 1,400 fill the 11,666.67 of the rest.
    expect(fund(await c.edit("2026-11", "Two", arrears(3_000, "2026-09")), true)).toEqual(sums(1_400, 168, 117, 51));
    // 14/30 of 6,000, all of it earned from the 17th, where 6,533.33 become 9,333.33.
    const raised = sums(2_800, 336, 233, 103);
    expect(fund(await c.edit("2026-11", "Late", arrears(2_800, "2026-09")), true)).toEqual(raised);
    const unrun = await c.edit("2026-11", "Unrun", arrears(2_800, "2026-09"));
    expect([fund(unrun, true), line(unrun, "ARREARS")!.pfTaken]).toEqual([raised, [{ month: "2026-09", basePaise: rs(14_000) }]]);
    expect(await refusal(lockRun(c.ctx, "2026-11"))).toBe("not refused");
    // Never twice: September has no room left, the arrears of November's slip counted where they were earned.
    await draftRun(c.ctx, "2026-12");
    expect(fund(await c.edit("2026-12", "Two", arrears(3_000, "2026-09")), true)).toBeNull();
    // November: outside to the 15th, 12,000 for the fifteen days in it. 1,000 of the arrears are theirs, and 500 fit under 12,500.
    expect(fund(await c.edit("2026-12", "Joins", arrears(2_000, "2026-11")), true)).toEqual(sums(500, 60, 42, 18));
    expect(await refusal(lockRun(c.ctx, "2026-12"))).toBe("not refused");
  }, LONG);
});

describe("arrears for some months, of a raise that began inside the first of them", () => {
  it("MEET-4: each month gets what its own days are owed, and the slip that paid them keeps the split", async () => {
    const c = await college("h", { with: [part("BASIC"), ...PF] }, [
      { name: "High", pay: [{ basic: 20_000 }] },
      { name: "Low", pay: [{ basic: 14_000 }] },
      { name: "Unpaid", pay: [{ basic: 14_000 }] },
    ]);
    // Seven of the fourteen days from the 17th unpaid.
    await c.absent("Unpaid", "2026-09-18", "2026-09-19", "2026-09-21", "2026-09-22", "2026-09-23", "2026-09-24", "2026-09-25");
    for (const month of ["2026-09", "2026-10"]) {
      await draftRun(c.ctx, month);
      await lockRun(c.ctx, month);
    }
    for (const [who, basic] of [["High", 26_000], ["Low", 20_000], ["Unpaid", 20_000]] as const) await c.pay(who, { from: "2026-09-17", basic });
    await draftRun(c.ctx, "2026-11");
    // 6,000 a month more is 2,800 for September and 6,000 for October. At 20,000 September had 2,333.33 left and October 5,000;
    // 280 and 600 of member's share, 194 and 417 to the pension.
    const high = await c.edit("2026-11", "High", arrears(8_800, "2026-09", "2026-10"));
    expect(fund(high, true)).toEqual(sums(7_334, 880, 611, 269));
    expect(line(high, "PF_EMPLOYEE_ARREARS")!.months!.map((x) => [x.month, x.basePaise / 100])).toEqual([["2026-09", 2_334], ["2026-10", 5_000]]);
    const low = await c.edit("2026-11", "Low", arrears(8_800, "2026-09", "2026-10"));
    expect(line(low, "PF_EMPLOYEE_ARREARS")!.months!.map((x) => x.basePaise / 100)).toEqual([2_800, 6_000]);
    const unpaid = await c.edit("2026-11", "Unpaid", arrears(7_400, "2026-09", "2026-10"));
    expect(line(unpaid, "PF_EMPLOYEE_ARREARS")!.months!.map((x) => x.basePaise / 100)).toEqual([1_400, 6_000]);
    // October was under the ceiling with 20,000, so its slip cannot say whether the college contributed past it: today's setting was taken.
    expect((await c.marks("2026-11")).High).toEqual(["ARREARS_TAKEN"]);
    expect(await refusal(lockRun(c.ctx, "2026-11"))).toBe("not refused");
    // Paid once: neither month has room left for them, in whichever order the months are asked for.
    await draftRun(c.ctx, "2026-12");
    for (const month of ["2026-09", "2026-10"]) expect(fund(await c.edit("2026-12", "High", arrears(1_000, month)), true)).toBeNull();
    // October's 14,000 and the 6,000 paid for it leave 5,000 of its 25,000.
    expect(fund(await c.edit("2026-12", "Low", arrears(9_000, "2026-10")), true)).toEqual(sums(5_000, 600, 417, 183));
  }, LONG);
});

describe("arrears for two months that were not paid alike", () => {
  it("MEET-4: each month's part goes by the days its slip paid, and by what another slip has paid for it since", async () => {
    const c = await college("i", { with: [part("BASIC"), ...PF] }, [
      { name: "Typed", pay: [{ basic: 22_000 }] },
      { name: "Away", pay: [{ basic: 22_000 }] },
      { name: "Twice", pay: [{ basic: 20_000 }] },
      { name: "Cleared", pay: [{ basic: 20_000 }] },
    ]);
    await draftRun(c.ctx, "2026-10");
    await c.edit("2026-10", "Typed", { lopOverrideDays: 15.5 });
    await c.edit("2026-10", "Away", { lopOverrideDays: 31 });
    await lockRun(c.ctx, "2026-10");
    // 4,000 more from 1 October, and October's paid with November.
    await c.pay("Twice", { from: "2026-10-01", basic: 24_000 });
    await draftRun(c.ctx, "2026-11");
    expect(fund(await c.edit("2026-11", "Twice", arrears(4_000, "2026-10")), true)).toEqual(sums(4_000, 480, 333, 147));
    await c.edit("2026-11", "Cleared", arrears(4_000, "2026-10"));
    await lockRun(c.ctx, "2026-11");
    for (const who of ["Typed", "Away"]) await c.pay(who, { from: "2026-10-01", basic: 28_000 });
    await c.pay("Twice", { from: "2026-10-01", basic: 25_000 });
    // The same 4,000 more, put on record only now: November was still paid on 20,000.
    await c.pay("Cleared", { from: "2026-10-01", basic: 24_000 });
    await draftRun(c.ctx, "2026-12");
    const late = async (who: string, rupees: number) => {
      const s = await c.edit("2026-12", who, arrears(rupees, "2026-10", "2026-11"));
      return [line(s, "PF_EMPLOYEE_ARREARS")!.months!.map((x) => [x.month, x.basePaise / 100]), fund(s, true)];
    };
    // Half of October was paid: 3,000 of the 9,000 are October's, on 11,000, and 6,000 November's, which had 3,000 left under 25,000.
    expect(await late("Typed", 9_000)).toEqual([[["2026-10", 3_000], ["2026-11", 3_000]], sums(6_000, 720, 500, 220)]);
    // Nothing of October was paid, so all 6,000 are November's.
    expect(await late("Away", 6_000)).toEqual([[["2026-11", 3_000]], sums(3_000, 360, 250, 110)]);
    // October has had its 4,000: another 1,000 is due for each month.
    expect(await late("Twice", 2_000)).toEqual([[["2026-10", 1_000], ["2026-11", 1_000]], sums(2_000, 240, 166, 74)]);
    // October has had all it was due, so another 4,000 are November's.
    expect(await late("Cleared", 4_000)).toEqual([[["2026-11", 4_000]], sums(4_000, 480, 333, 147)]);
    expect(await refusal(lockRun(c.ctx, "2026-12"))).toBe("not refused");
  }, LONG);
});

describe("the lock", () => {
  it("MEET-5: a salary entered for a day inside the month marks the draft and refuses the lock; an unchanged month of two parts is not marked and locks", async () => {
    const c = await college("e", { all: [part("BASIC"), ...PF, ...ESI, part("PT"), part("ADVANCE")] }, [
      { name: "Raised", pay: [{ basic: 30_000 }] },
      { name: "Two", pay: [{ basic: 14_000 }, { from: "2026-11-16", basic: 16_000 }] },
      { name: "Typed", pay: [{ basic: 14_000 }, { from: "2026-11-11", basic: 16_000 }] },
      { name: "Bank", pay: [{ basic: 14_000 }] },
    ], { esi: true, pt: true });
    await c.absent("Two", "2026-11-05", "2026-11-18");
    const lent = await recordAdvance(c.ctx, { membershipId: c.m.Two!, amountPaise: rs(20_000), monthlyRecoveryPaise: rs(10_000), reason: "ZZ house repair" });
    await db.staffAdvance.update({ where: { id: lent.id }, data: { decidedAt: new Date("2026-11-01T06:00:00Z") } });
    await draftRun(c.ctx, "2026-11");
    await c.edit("2026-11", "Typed", { lopOverrideDays: 2.5, ...arrears(1_000, "2026-10") });
    expect(await c.marks("2026-11")).toEqual({ Raised: [], Two: [], Typed: ["ARREARS_TAKEN"], Bank: [] });

    await c.pay("Raised", { from: "2026-11-16", basic: 36_000 });
    // A new salary for a new bank account, at the same pay, changes nothing of the month.
    await c.pay("Bank", { from: "2026-11-20", basic: 14_000, bank: "12345678901" });
    expect(await c.marks("2026-11")).toEqual({ Raised: ["PAY_REDRAW"], Two: [], Typed: ["ARREARS_TAKEN"], Bank: [] });
    expect(await refusal(lockRun(c.ctx, "2026-11"))).toBe("payroll.refusePayRedraw");
    await draftRun(c.ctx, "2026-11");
    const raised = await c.slip("2026-11", "Raised");
    expect([raised.grossPaise, partsOf(raised), fund(raised), raised.warnings]).toEqual([rs(33_000), [15_000, 18_000], sums(25_000, 3_000, 2_083, 917), []]);

    // Every fact the two parts are worked out from: the earlier salary, its place in the pension scheme, a day of birth
    // inside the month, a setting. Each marks the slip, and put back as it was it leaves the draft as it was.
    const settings = { pfEnabled: true, pfOnFullBasic: false, esiEnabled: true, ptState: "MH" as const, employerName: "ZZ Gap Trust", pfEstablishmentCode: "MHBAN0000004000", esiEmployerCode: "" };
    const born = (day: string) => db.staffRecord.update({ where: { membershipId: c.m.Two! }, data: { birthdate: new Date(`${day}T00:00:00Z`) } });
    const facts: Record<string, [() => Promise<unknown>, () => Promise<unknown>]> = {
      salary: [() => c.pay("Two", { basic: 15_000 }), () => c.pay("Two", { basic: 14_000 })],
      pension: [() => c.pay("Two", { basic: 14_000, pension: "OUT" }), () => c.pay("Two", { basic: 14_000 })],
      birth: [() => born("1968-11-10"), () => born("1985-02-02")],
      setting: [() => savePayrollSettings(c.ctx, { ...settings, esiEnabled: false }), () => savePayrollSettings(c.ctx, settings)],
    };
    for (const [fact, [change, putBack]] of Object.entries(facts)) {
      await change();
      expect([fact, (await c.marks("2026-11")).Two, await refusal(lockRun(c.ctx, "2026-11"))]).toEqual([fact, ["PAY_REDRAW"], "payroll.refusePayRedraw"]);
      await putBack();
      expect([fact, (await c.marks("2026-11")).Two]).toEqual([fact, []]);
    }

    // The limit of half the wages reads the kind of management: a draft drawn under the other one is drawn again too.
    expect(line(await c.slip("2026-11", "Two"), "ADVANCE")!.laterPaise).toBeGreaterThan(0);
    await db.school.update({ where: { id: c.school }, data: { managementType: "GOVT" } });
    expect((await c.marks("2026-11")).Two).toEqual(["PAY_REDRAW"]);
    expect(await refusal(lockRun(c.ctx, "2026-11"))).toBe("payroll.refusePayRedraw");
    await db.school.update({ where: { id: c.school }, data: { managementType: null } });
    expect((await lockRun(c.ctx, "2026-11")).status).toBe("LOCKED");

    // Locked, it is frozen: a salary changed afterwards moves neither the slips nor the digest they were locked with.
    const run = await db.payrollRun.findFirstOrThrow({ where: { schoolId: c.school, month: "2026-11" }, select: { id: true, lockDigest: true } });
    await c.pay("Raised", { from: "2026-11-20", basic: 50_000 });
    expect(await refusal(draftRun(c.ctx, "2026-11"))).toBe("payroll.refuseLocked");
    expect(slipDigest(await db.payslip.findMany({ where: { runId: run.id } }))).toBe(run.lockDigest);
    expect((await c.slip("2026-11", "Raised")).grossPaise).toBe(rs(33_000));
  }, LONG);
});

describe("State insurance, the fund and an advance in one month of two parts", () => {
  it("MEET-6: the advance takes what is left under half of the wages after all of them, and the rest waits", async () => {
    const c = await college("f", { all: [part("BASIC"), ...PF, ...ESI, part("PT"), part("ADVANCE")] }, [
      // 7,000 + 8,000 = 15,000: 1,800 + 113 + 200 = 2,113 of the 7,500 that may be taken, so 5,387 of the 10,000.
      { name: "Peon", pay: [{ basic: 14_000 }, { from: "2026-11-16", basic: 16_000 }] },
      // 10,000 + 11,500 = 21,500, past the insurance's limit from the 16th: 2,580 + 162 + 200 = 2,942 of 10,750.
      { name: "Clerk", pay: [{ basic: 20_000 }, { from: "2026-11-16", basic: 23_000 }] },
    ], { esi: true, pt: true });
    for (const who of ["Peon", "Clerk"]) {
      const lent = await recordAdvance(c.ctx, { membershipId: c.m[who]!, amountPaise: rs(10_000), monthlyRecoveryPaise: rs(10_000), reason: "ZZ house repair" });
      await db.staffAdvance.update({ where: { id: lent.id }, data: { decidedAt: new Date("2026-11-01T06:00:00Z") } });
    }
    await draftRun(c.ctx, "2026-11");
    const sheet = (s: PayslipView) => ({ gross: s.grossPaise / 100, pf: line(s, "PF_EMPLOYEE")!.paise / 100, esi: [line(s, "ESI_EMPLOYEE")!, line(s, "ESI_EMPLOYER")!].map((l) => l.paise / 100), covered: line(s, "ESI_EMPLOYEE")!.coveredTo, pt: line(s, "PT")!.paise / 100, advance: line(s, "ADVANCE")!.paise / 100, later: (line(s, "ADVANCE")!.laterPaise ?? 0) / 100, net: s.netPaise / 100 });
    expect(sheet(await c.slip("2026-11", "Peon"))).toEqual({ gross: 15_000, pf: 1_800, esi: [113, 488], covered: undefined, pt: 200, advance: 5_387, later: 4_613, net: 7_500 });
    expect(sheet(await c.slip("2026-11", "Clerk"))).toEqual({ gross: 21_500, pf: 2_580, esi: [162, 699], covered: "2027-03", pt: 200, advance: 7_808, later: 2_192, net: 10_750 });
    await lockRun(c.ctx, "2026-11");
    // December, with 6,000 more for November. The fund's part of it is 3,500, for 21,500 leave that much under 25,000: 420 of the
    // deductions. The insurance takes its share of 29,000: 218 and 943. 2,760 + 420 + 218 + 200 = 3,598, and the 2,192 left go too.
    await draftRun(c.ctx, "2026-12");
    const december = await c.edit("2026-12", "Clerk", arrears(6_000, "2026-11"));
    expect(fund(december, true)).toEqual(sums(3_500, 420, 292, 128));
    expect(sheet(december)).toEqual({ gross: 29_000, pf: 2_760, esi: [218, 943], covered: "2027-03", pt: 200, advance: 2_192, later: 0, net: 23_210 });
    expect(await refusal(lockRun(c.ctx, "2026-12"))).toBe("not refused");
  }, LONG);
});

describe("on the roll for a part of the month, with a raise inside it", () => {
  it("MEET-7: each lost day is lost at its own day's pay, and the fund follows", async () => {
    const c = await college("g", { with: [part("BASIC"), ...PF] }, [
      // From the 11th: nine paid days of 1,000 and nine of 1,200.
      { name: "Joiner", joined: "2026-11-11", pay: [{ basic: 30_000 }, { from: "2026-11-21", basic: 36_000 }] },
      // To 20 September: six days of 1,000 and nine of 1,500 are 19,500, held to 16/20 of 15,000; three days of 1,500 are within 4/20 of 25,000.
      { name: "Leaver", pay: [{ basic: 30_000 }, { from: "2026-09-08", basic: 45_000 }] },
    ]);
    await c.absent("Joiner", "2026-11-12", "2026-11-23");
    await c.absent("Leaver", "2026-09-03", "2026-09-18");
    await db.membership.update({ where: { id: c.m.Leaver! }, data: { leftAt: new Date("2026-09-20T12:00:00Z") } });
    await draftRun(c.ctx, "2026-09");
    const leaver = await c.slip("2026-09", "Leaver");
    expect([leaver.paidDays, partsOf(leaver), fund(leaver)]).toEqual([18, [6_000, 18_000], sums(16_500, 1_980, 1_374, 606)]);
    await draftRun(c.ctx, "2026-11");
    const joiner = await c.slip("2026-11", "Joiner");
    expect([joiner.paidDays, partsOf(joiner), fund(joiner)]).toEqual([18, [9_000, 10_800], sums(19_800, 2_376, 1_649, 727)]);
    await lockRun(c.ctx, "2026-11");
    expect((await payrollExport(c.ctx, "2026-11", "PF_ECR")).content).toContain("#~#19800#~#19800#~#19800#~#19800#~#2376#~#1649#~#727#~#12#~#0");
  }, LONG);

  it("MEET-7: State insurance is not taken for a salary that ended before the person joined", async () => {
    const c = await college("j", { all: [part("BASIC"), ...PF, ...ESI] }, [
      // Back from the 10th at 25,000, past the limit; the 18,000 of an earlier time paid no day of this one.
      { name: "Back", joined: "2026-11-10", pay: [{ basic: 18_000 }, { from: "2026-11-10", basic: 25_000 }] },
      // There all along: nine days of 18,000 and twenty-one of 25,000 are 5,400 + 17,500, covered to March.
      { name: "Stayed", pay: [{ basic: 18_000 }, { from: "2026-11-10", basic: 25_000 }] },
    ], { esi: true });
    const esi = async (month: string, who: string) => { const l = line(await c.slip(month, who), "ESI_EMPLOYEE"); return l && [l.basePaise! / 100, l.paise / 100, l.coveredTo]; };
    await draftRun(c.ctx, "2026-11");
    expect([(await c.slip("2026-11", "Back")).grossPaise, await esi("2026-11", "Back"), await esi("2026-11", "Stayed")]).toEqual([rs(17_500), undefined, [22_900, 172, "2027-03"]]);
    await lockRun(c.ctx, "2026-11");
    await draftRun(c.ctx, "2026-12");
    expect([await esi("2026-12", "Back"), await esi("2026-12", "Stayed")]).toEqual([undefined, [25_000, 188, "2027-03"]]);
  }, LONG);

  it("MEET-7: days the office types are spread over the days on the roll, and the ones past those are the days before", () => {
    const days = Array.from({ length: 30 }, (_, i) => ({ onRoll: i >= 10, lostHalves: 0 }));
    const typed = (lost: number) => {
      const input: SlipInput = { month: "2026-11", daysInMonth: 30, lopHalfDays: 2 * lost, basicPaise: rs(36_000), components: [part("BASIC"), ...PF], overrides: {}, earlier: [{ until: "2026-11-21", basicPaise: rs(30_000), components: [part("BASIC"), ...PF], overrides: {} }], settings: { pfEnabled: true, pfOnFullBasic: false, esiEnabled: false, ptState: "NONE" }, gender: null, arrearsPaise: 0, tdsOverridePaise: null, advances: [], pf: { days } };
      return computeSlip(input).grossPaise / 100;
    };
    // Twenty days on the roll, 22,000. Thirteen lost leave seventeen, of 1,100 each; one lost pays nine of the days before too, of 1,000 each.
    expect([typed(13), typed(10), typed(1), typed(0)]).toEqual([18_700, 22_000, 31_000, 32_000]);
  });
});
