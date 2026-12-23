/**
 * THE PROVIDENT FUND OF 2026, THROUGH A RUN (22 December 2026).
 *
 * provident-fund-2026.test.ts holds the sums against the fund's own examples. This suite holds what the office meets,
 * on a ZZ college of its own: the slips a run draws, what it is told to look at, the arrears it enters and the months
 * they belong to, the two files it takes to the fund's portal, and what becomes of a run drawn before the change.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { PayslipLine, PayslipView, PfPension, SalaryComponentCode } from "@edulink/contracts";
import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { slipDigest } from "@/lib/payroll-rules";
import { draftRun, editSlip, listSalaries, lockRun, payrollExport, payslipDocument, runView, savePayrollSettings, saveSalary, saveStructure } from "@/lib/payroll";
import { renderPayslipPdf } from "@/lib/payslip-pdf";
import { RuleRefusal } from "@/lib/rule-refusal";
import { GET as exportGet } from "@/app/api/v1/admin/payroll/runs/[month]/export/[kind]/route";

const db = new PrismaClient();
const STAMP = Date.now();
const CODE = `ZPF-${String(STAMP).slice(-5)}`;
const FILE_CODE = CODE.replace("-", "");
const rs = (rupees: number) => Math.round(rupees * 100);
const ids = { school: "", admin: "", mAdmin: "", withFund: "", without: "" };
/** Memberships by the person's short name. */
const m: Record<string, string> = {};
const uan = (n: number) => String(100900000000 + n);

type Who = { name: string; basic: number; from?: string; fund?: boolean; pension?: PfPension | null; born?: string | null; uan?: string; joined?: string };
const PEOPLE: Who[] = [
  // Rs 16,000 of basic and a quarter of it in dearness allowance: Rs 20,000 of wages.
  { name: "Lecturer", basic: 16_000, born: "1990-05-20", uan: uan(1), pension: "IN" },
  { name: "Elder", basic: 11_200, born: "1967-06-01", uan: uan(2), pension: "IN" }, // Rs 14,000 with the allowance
  { name: "Clerk", basic: 9_600, from: "2026-01-01", born: "1985-02-02", uan: uan(3), pension: "IN" }, // Rs 12,000
  { name: "Joiner", basic: 16_000, fund: false, born: "1991-01-01", uan: uan(4) },
  { name: "Outside", basic: 14_400, fund: false, born: "1992-01-01" }, // Rs 18,000 and no fund
  { name: "Reader", basic: 48_000, born: "1980-01-01", uan: uan(6), pension: null }, // Rs 60,000
  { name: "Undated", basic: 12_000, born: null, uan: uan(7), pension: "IN" },
  { name: "Late", basic: 9_600, born: "1988-03-03", uan: uan(8), pension: "IN", joined: "2026-12-01" }, // Rs 12,000
];

async function office() {
  __resetCookies();
  __setHeaders({});
  await createSession(ids.admin, { schoolId: ids.school, role: "ADMIN" as never });
  return (await getSession())!;
}
const salary = (membershipId: string, structureId: string, over: { from: string; basic: number; uan?: string; pension?: PfPension | null }) => ({
  membershipId,
  structureId,
  effectiveFrom: over.from,
  basicPaise: rs(over.basic),
  overrides: {},
  pfUan: over.uan ?? "",
  esiNumber: "",
  pan: "",
  bankAccount: "",
  bankIfsc: "",
  bankName: "",
  paymentMode: "CASH" as const,
  ...(over.pension === undefined ? {} : { pfPension: over.pension }),
});
const slipOf = (slips: PayslipView[] | null, who: string) => slips!.find((s) => s.membershipId === m[who])!;
const line = (lines: PayslipLine[], code: PayslipLine["code"]) => lines.find((l) => l.code === code);
/** A slip's fund in rupees: the wages the three schemes take, and the three sums that are paid. */
const fund = (s: PayslipView, late = false) => {
  const ee = line(s.lines, late ? "PF_EMPLOYEE_ARREARS" : "PF_EMPLOYEE");
  const er = line(s.lines, late ? "PF_EMPLOYER_ARREARS" : "PF_EMPLOYER");
  return ee && er ? { epf: ee.basePaise! / 100, eps: er.epsBasePaise! / 100, edli: ee.edliBasePaise! / 100, member: ee.paise / 100, pension: er.epsPaise! / 100, rest: (er.paise - er.epsPaise!) / 100 } : null;
};
const fields = (content: string, who: string) => content.split("\n").map((l) => l.split("#~#")).find((f) => f[1] === `ZZ FUND ${who.toUpperCase()}`);

beforeAll(async () => {
  ids.school = (await db.school.create({ data: { name: `ZZ Fund College ${STAMP}`, slug: `zz-fund-${STAMP}`, code: CODE, contactEmail: `zz-fund-${STAMP}@test.invalid`, timezone: "Asia/Kolkata" }, select: { id: true } })).id;
  await db.schoolModule.create({ data: { schoolId: ids.school, module: "PAYROLL" } });
  const person = async (name: string, role: string, born?: string | null, joined?: string) => {
    const user = await db.user.create({ data: { name: `ZZ Fund ${name}`, email: `zz-fund-${name.toLowerCase()}-${STAMP}@test.invalid` }, select: { id: true } });
    const member = await db.membership.create({ data: { userId: user.id, schoolId: ids.school, role, status: "ACTIVE" }, select: { id: true } });
    await db.staffRecord.create({ data: { schoolId: ids.school, membershipId: member.id, designation: name, birthdate: born ? new Date(`${born}T00:00:00Z`) : null, joinedOn: joined ? new Date(`${joined}T00:00:00Z`) : null } });
    return { user: user.id, member: member.id };
  };
  const admin = await person("Admin", "ADMIN", "1975-01-01");
  ids.admin = admin.user;
  ids.mAdmin = admin.member;
  for (const p of PEOPLE) m[p.name] = (await person(p.name, "TEACHER", p.born, p.joined)).member;
  const ctx = await office();
  await savePayrollSettings(ctx, { pfEnabled: true, pfOnFullBasic: false, esiEnabled: false, ptState: "NONE", employerName: "ZZ Fund Trust", pfEstablishmentCode: "MHBAN0000002000", esiEmployerCode: "" });
  const c = (code: SalaryComponentCode, value = 0) => ({ code, label: "", formula: value ? ("PERCENT_OF_BASIC" as const) : ("FIXED" as const), value });
  const pay = [c("BASIC"), c("DA", 2500), c("HRA", 2000)];
  ids.withFund = (await saveStructure(ctx, { name: "ZZ With the fund", components: [...pay, c("PF_EMPLOYEE"), c("PF_EMPLOYER")] })).id;
  ids.without = (await saveStructure(ctx, { name: "ZZ Without the fund", components: pay })).id;
  for (const p of PEOPLE) await saveSalary(ctx, salary(m[p.name]!, p.fund === false ? ids.without : ids.withFund, { from: p.from ?? "2026-01-01", basic: p.basic, uan: p.uan, pension: p.pension }));
}, 60_000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (!ids.school) return;
  await db.session.deleteMany({ where: { user: { email: { endsWith: `-${STAMP}@test.invalid` } } } });
  await db.school.deleteMany({ where: { id: ids.school } });
  await db.user.deleteMany({ where: { email: { endsWith: `-${STAMP}@test.invalid` } } });
  await db.$disconnect();
});

describe("October 2026, on the new ceiling", () => {
  it("takes ₹2,400 of a lecturer on ₹20,000, and ₹1,666 of the college's ₹2,400 goes to the pension", async () => {
    const run = await draftRun(await office(), "2026-10");
    expect(fund(slipOf(run.slips, "Lecturer"))).toEqual({ epf: 20_000, eps: 20_000, edli: 20_000, member: 2_400, pension: 1_666, rest: 734 });
    // Past 58 the pension takes nothing and the fund the whole share.
    expect(fund(slipOf(run.slips, "Elder"))).toEqual({ epf: 14_000, eps: 0, edli: 14_000, member: 1_680, pension: 0, rest: 1_680 });
    // On ₹60,000 the shares stop at the ceiling.
    expect(fund(slipOf(run.slips, "Reader"))).toEqual({ epf: 25_000, eps: 25_000, edli: 25_000, member: 3_000, pension: 2_083, rest: 917 });
  });

  it("tells the office who must join, whose place in the pension scheme nobody has said, and whose date of birth is missing", async () => {
    const run = await runView(await office(), "2026-10");
    const warnings = Object.fromEntries(PEOPLE.map((p) => [p.name, slipOf(run.slips, p.name).warnings]));
    expect(warnings.Outside).toEqual(["PF_MUST_JOIN"]);
    expect(warnings.Reader).toEqual(["PENSION_UNSAID"]);
    expect(warnings.Lecturer).toEqual([]);
    expect(warnings.Elder).toEqual([]);
    expect(run.noBirthdate.map((p) => p.name)).toEqual(["ZZ Fund Undated"]);
  });

  it("gives no pension share to somebody the office says is not a member, and says so where their wages are within the limit", async () => {
    const ctx = await office();
    await saveSalary(ctx, salary(m.Reader!, ids.withFund, { from: "2026-01-01", basic: 48_000, uan: uan(6), pension: "OUT" }));
    let run = await draftRun(ctx, "2026-10");
    expect(fund(slipOf(run.slips, "Reader"))).toEqual({ epf: 25_000, eps: 0, edli: 25_000, member: 3_000, pension: 0, rest: 3_000 });
    expect(slipOf(run.slips, "Reader").warnings).toEqual([]);
    // Left unsaid by a caller, the place stays as the salary had it; the list shows it.
    await saveSalary(ctx, salary(m.Reader!, ids.withFund, { from: "2026-01-01", basic: 16_000, uan: uan(6) }));
    expect((await listSalaries(ctx)).staff.find((s) => s.membershipId === m.Reader)!.salary!.pfPension).toBe("OUT");
    run = await draftRun(ctx, "2026-10");
    expect(slipOf(run.slips, "Reader").warnings).toEqual(["PENSION_WITHIN_LIMIT"]);
    await saveSalary(ctx, salary(m.Reader!, ids.withFund, { from: "2026-01-01", basic: 48_000, uan: uan(6), pension: "OUT" }));
  });

  it("goes on with the pension of somebody past 58 who has put it off, once the office says so", async () => {
    const ctx = await office();
    const say = (pension: PfPension) => saveSalary(ctx, salary(m.Elder!, ids.withFund, { from: "2026-01-01", basic: 11_200, uan: uan(2), pension }));
    await say("DEFERRED");
    expect(fund(slipOf((await draftRun(ctx, "2026-10")).slips, "Elder"))).toEqual({ epf: 14_000, eps: 14_000, edli: 14_000, member: 1_680, pension: 1_166, rest: 514 });
    await say("IN");
  });

  it("takes the fund on what the office pays by hand for a month before the joining day on record", async () => {
    const ctx = await office();
    const none = { epf: 0, eps: 0, edli: 0, member: 0, pension: 0, rest: 0 };
    expect(fund(slipOf((await draftRun(ctx, "2026-10")).slips, "Late"))).toEqual(none);
    expect(fund(await editSlip(ctx, "2026-10", m.Late!, { lopOverrideDays: 0 }))).toEqual({ epf: 12_000, eps: 12_000, edli: 12_000, member: 1_440, pension: 1_000, rest: 440 });
    expect(fund(await editSlip(ctx, "2026-10", m.Late!, { lopOverrideDays: null }))).toEqual(none);
  });

  it("writes the monthly return with the three wages apart, under a name of letters and digits", async () => {
    const ctx = await office();
    await draftRun(ctx, "2026-10");
    await lockRun(ctx, "2026-10");
    const file = await payrollExport(ctx, "2026-10", "PF_ECR");
    expect(file.filename).toBe(`${FILE_CODE}PFECR202610.txt`);
    // Gross, the three wages, the member's share, the pension, the rest, days not paid, refund.
    expect(fields(file.content, "Lecturer")).toEqual([uan(1), "ZZ FUND LECTURER", "23200", "20000", "20000", "20000", "2400", "1666", "734", "0", "0"]);
    expect(fields(file.content, "Elder")).toEqual([uan(2), "ZZ FUND ELDER", "16240", "14000", "0", "14000", "1680", "0", "1680", "0", "0"]);
    expect(fields(file.content, "Reader")).toEqual([uan(6), "ZZ FUND READER", "69600", "25000", "0", "25000", "3000", "0", "3000", "0", "0"]);
    expect(fields(file.content, "Outside")).toBeUndefined();
    // No arrears were paid, so the arrears return is empty.
    expect(await payrollExport(ctx, "2026-10", "PF_ARREARS")).toMatchObject({ rows: 0, totalPaise: 0, content: "" });
  });
});

describe("September 2026, when the ceiling rose on the 17th", () => {
  it("counts the first sixteen days on the old ceiling and the fourteen after on the new, and somebody brought in on the 17th from that day", async () => {
    const ctx = await office();
    await saveSalary(ctx, salary(m.Joiner!, ids.withFund, { from: "2026-09-17", basic: 16_000, uan: uan(4), pension: "IN" }));
    const run = await draftRun(ctx, "2026-09");
    // EPFO's question 7: its employee C, and its employee A.
    expect(fund(slipOf(run.slips, "Lecturer"))).toEqual({ epf: 17_333, eps: 17_333, edli: 17_333, member: 2_080, pension: 1_444, rest: 636 });
    expect(fund(slipOf(run.slips, "Joiner"))).toEqual({ epf: 9_333, eps: 9_333, edli: 9_333, member: 1_120, pension: 777, rest: 343 });
    // The pay itself is the whole month's, on the salary of the month's last day.
    expect(slipOf(run.slips, "Joiner").grossPaise).toBe(slipOf(run.slips, "Lecturer").grossPaise);
  });
});

describe("arrears of basic and dearness allowance", () => {
  const april = { paise: rs(240), basePaise: rs(2_000) };

  it("asks for the part that is wages and its months, and refuses what cannot be", async () => {
    const ctx = await office();
    for (const month of ["2026-04", "2026-05"]) {
      await draftRun(ctx, month);
      await lockRun(ctx, month);
    }
    // Rs 12,000 of wages become Rs 14,000 from April; it is first paid in June.
    await saveSalary(ctx, salary(m.Clerk!, ids.withFund, { from: "2026-06-01", basic: 11_200, uan: uan(3) }));
    await draftRun(ctx, "2026-06");
    const unsaid = await editSlip(ctx, "2026-06", m.Clerk!, { arrearsPaise: rs(4_800) });
    expect(fund(unsaid, true)).toBeNull();
    expect(unsaid.warnings).toEqual(["ARREARS_PF_UNSAID"]);
    const refused = async (edit: Parameters<typeof editSlip>[3], key: string) => {
      const refusal = await editSlip(ctx, "2026-06", m.Clerk!, edit).then(() => null, (e) => e);
      expect(refusal).toBeInstanceOf(RuleRefusal);
      expect(refusal).toMatchObject({ key, status: 422 });
    };
    await refused({ arrearsPfPaise: rs(5_000), arrearsFromMonth: "2026-04", arrearsToMonth: "2026-05" }, "payroll.refuseArrearsPart");
    await refused({ arrearsPfPaise: rs(4_000) }, "payroll.refuseArrearsMonths");
    await refused({ arrearsPfPaise: rs(4_000), arrearsFromMonth: "2026-05", arrearsToMonth: "2026-04" }, "payroll.refuseArrearsMonths");
    await refused({ arrearsPfPaise: rs(4_000), arrearsFromMonth: "2026-04", arrearsToMonth: "2026-06" }, "payroll.refuseArrearsMonths");
  });

  it("takes ₹480 and ₹480 on ₹4,000 for April and May, kept when the run is drawn again", async () => {
    const ctx = await office();
    const edited = await editSlip(ctx, "2026-06", m.Clerk!, { arrearsPfPaise: rs(4_000), arrearsFromMonth: "2026-04", arrearsToMonth: "2026-05" });
    const due = { epf: 4_000, eps: 4_000, edli: 4_000, member: 480, pension: 334, rest: 146 };
    expect(fund(edited, true)).toEqual(due);
    expect(line(edited.lines, "PF_EMPLOYEE_ARREARS")).toMatchObject({ fromMonth: "2026-04", toMonth: "2026-05", months: [{ month: "2026-04", ...april }, { month: "2026-05", ...april }] });
    // June's own share is on June's own wages.
    expect(fund(edited)).toEqual({ epf: 14_000, eps: 14_000, edli: 14_000, member: 1_680, pension: 1_166, rest: 514 });
    expect(edited.warnings).toEqual([]);
    const again = await draftRun(ctx, "2026-06");
    expect(fund(slipOf(again.slips, "Clerk"), true)).toEqual(due);
    expect(slipOf(again.slips, "Clerk")).toMatchObject({ arrearsPfPaise: rs(4_000), arrearsFromMonth: "2026-04", arrearsToMonth: "2026-05" });
  });

  it("prints what the college pays besides line under line on the payslip, its fund's share and the arrears' each to be read", async () => {
    const ctx = await office();
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await getDocument({ data: new Uint8Array(await renderPayslipPdf(await payslipDocument(ctx, "2026-06", m.Clerk!))), verbosity: 0 }).promise;
    const words = (await (await pdf.getPage(1)).getTextContent()).items.flatMap((i) => ("str" in i && i.str.trim() ? [{ text: i.str, y: i.transform[5] as number }] : []));
    const box = words.slice(words.findIndex((w) => w.text === "Paid by the employer besides")).filter((w) => /^(Paid by|Provident fund|Total)/.test(w.text));
    expect(box.map((w) => w.text)).toEqual(["Paid by the employer besides", "Provident fund (employer)", "Provident fund on arrears (employer)", "Total"]);
    // Ten-point type: two lines closer than that print over each other.
    expect(Math.min(...box.slice(1).map((w, i) => box[i]!.y - w.y))).toBeGreaterThan(10);
  });

  it("keeps them out of the monthly return's wages and writes the arrears return, whole or for one of the months", async () => {
    const ctx = await office();
    await lockRun(ctx, "2026-06");
    const monthly = fields((await payrollExport(ctx, "2026-06", "PF_ECR")).content, "Clerk")!;
    // The gross is what June paid, arrears and all: 14,000 with Rs 2,240 of house rent, and Rs 4,800.
    expect(monthly).toEqual([uan(3), "ZZ FUND CLERK", "21040", "14000", "14000", "14000", "1680", "1166", "514", "0", "0"]);
    // Eight fields, and the employer's difference before the pension.
    const whole = await payrollExport(ctx, "2026-06", "PF_ARREARS");
    expect(whole).toMatchObject({ filename: `${FILE_CODE}PFARREARS202606.txt`, mime: "text/plain", rows: 1, totalPaise: rs(960), content: `${uan(3)}#~#ZZ FUND CLERK#~#4000#~#4000#~#4000#~#480#~#146#~#334\n` });
    __setHeaders({ "x-edulink-route": "GET /api/v1/admin/payroll/runs/2026-06/export/pf-arrears" });
    const door = (query: string) => exportGet(new Request(`http://localhost/api/v1/admin/payroll/runs/2026-06/export/pf-arrears${query}`), { params: Promise.resolve({ month: "2026-06", kind: "pf-arrears" }) });
    const alone = await door("?arrearsOf=2026-04");
    expect(alone.status).toBe(200);
    expect(await alone.json()).toMatchObject({ filename: `${FILE_CODE}PFARREARS202604PAID202606.txt`, rows: 1, totalPaise: rs(480), content: `${uan(3)}#~#ZZ FUND CLERK#~#2000#~#2000#~#2000#~#240#~#73#~#167\n` });
    expect((await door("?arrearsOf=April")).status).toBe(422);
    const audits = await db.auditLog.findMany({ where: { schoolId: ids.school, action: "payroll.export", targetId: "2026-06" }, orderBy: { createdAt: "asc" }, select: { meta: true } });
    expect(audits.map((a) => (typeof a.meta === "string" ? JSON.parse(a.meta) : a.meta)).map((x) => [x.kind, x.arrearsOf ?? null])).toEqual([["PF_ECR", null], ["PF_ARREARS", null], ["PF_ARREARS", "2026-04"]]);
  });

  it("counts a second payment for the same month from where the first left it: April has ₹1,000 left under its ceiling", async () => {
    const ctx = await office();
    await draftRun(ctx, "2026-07");
    const second = await editSlip(ctx, "2026-07", m.Clerk!, { arrearsPaise: rs(3_000), arrearsPfPaise: rs(3_000), arrearsFromMonth: "2026-04", arrearsToMonth: "2026-04" });
    expect(fund(second, true)).toEqual({ epf: 1_000, eps: 1_000, edli: 1_000, member: 120, pension: 83, rest: 37 });
    // Taken off the slip, nothing about them is left.
    const none = await editSlip(ctx, "2026-07", m.Clerk!, { arrearsPaise: 0 });
    expect(none).toMatchObject({ arrearsPaise: 0, arrearsPfPaise: null, arrearsFromMonth: null, arrearsToMonth: null });
    expect(fund(none, true)).toBeNull();
  });

  it("for a month with no slip here, takes the salary on record as what was due in the end", async () => {
    const ctx = await office();
    // March was never run here. The lecturer's Rs 20,000 is past March's ceiling with the arrears and without them.
    const past = await editSlip(ctx, "2026-07", m.Lecturer!, { arrearsPaise: rs(2_000), arrearsPfPaise: rs(2_000), arrearsFromMonth: "2026-03", arrearsToMonth: "2026-03" });
    expect(fund(past, true)).toBeNull();
    // Seven thousand of it were arrears: Rs 13,000 had been counted, and Rs 15,000 is the most March takes.
    const partly = await editSlip(ctx, "2026-07", m.Lecturer!, { arrearsPaise: rs(7_000), arrearsPfPaise: rs(7_000) });
    expect(fund(partly, true)).toEqual({ epf: 2_000, eps: 2_000, edli: 2_000, member: 240, pension: 167, rest: 73 });
  });
});

describe("a run drawn before the change", () => {
  /** A slip's lines as they were kept until 22 December 2026: the old ceiling throughout, to the paisa, and no insurance wages. */
  const oldLines = (s: PayslipLine[]): PayslipLine[] =>
    s.map((l) => {
      if (l.code === "PF_EMPLOYEE") return { code: l.code, kind: l.kind, label: "", paise: 180_000, fullPaise: 180_000, basePaise: 1_500_000 };
      if (l.code === "PF_EMPLOYER") return { code: l.code, kind: l.kind, label: "", paise: 180_000, fullPaise: 180_000, basePaise: 1_500_000, epsBasePaise: 1_500_000, epsPaise: 124_950 };
      return l;
    });
  const makeOld = async (month: string) => {
    const run = await db.payrollRun.findFirstOrThrow({ where: { schoolId: ids.school, month }, select: { id: true } });
    const slip = await db.payslip.findFirstOrThrow({ where: { runId: run.id, membershipId: m.Lecturer } });
    await db.payslip.update({ where: { id: slip.id }, data: { linesJson: JSON.stringify(oldLines(JSON.parse(slip.linesJson))) } });
    return run.id;
  };

  it("a draft is marked and cannot be locked until it is drawn again", async () => {
    const ctx = await office();
    await draftRun(ctx, "2026-11");
    await makeOld("2026-11");
    expect(slipOf((await runView(ctx, "2026-11")).slips, "Lecturer").warnings).toEqual(["PF_REDRAW"]);
    await expect(lockRun(ctx, "2026-11")).rejects.toMatchObject({ key: "payroll.refuseFundRedraw", status: 409 });
    await draftRun(ctx, "2026-11");
    expect((await lockRun(ctx, "2026-11")).status).toBe("LOCKED");
  });

  it("a locked one stays as it was: marked, its digest whole, and its return cut from the figures it was filed with", async () => {
    const ctx = await office();
    // November was locked just now; its slip is put back as the old rules kept it, and the digest with it.
    const runId = await makeOld("2026-11");
    const digest = slipDigest(await db.payslip.findMany({ where: { runId } }));
    await db.payrollRun.update({ where: { id: runId }, data: { lockDigest: digest } });
    const run = await runView(ctx, "2026-11");
    expect(slipOf(run.slips, "Lecturer").warnings).toEqual(["PF_OLD_LIMIT"]);
    expect(slipOf(run.slips, "Elder").warnings).toEqual([]);
    expect(fields((await payrollExport(ctx, "2026-11", "PF_ECR")).content, "Lecturer")).toEqual([uan(1), "ZZ FUND LECTURER", "23200", "15000", "15000", "15000", "1800", "1250", "550", "0", "0"]);
    expect(slipDigest(await db.payslip.findMany({ where: { runId } }))).toBe(digest);
  });
});
