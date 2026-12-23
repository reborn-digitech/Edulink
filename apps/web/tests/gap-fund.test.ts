/**
 * THE PROVIDENT FUND OF 2026, WHAT TWO READERS FOUND (22 December 2026).
 *
 * provident-fund-2026.test.ts holds the sums against the fund's own examples and provident-fund-2026-runs.test.ts what
 * the office meets in a plain run. This suite holds the ways round them: a draft whose person changed after it was
 * drawn, two months open at once, arrears for a month locked on other rules or never run here, and a salary that
 * leaves the fund inside a month. Every group has a ZZ college of its own, because a run is a whole college's.
 */
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { payslipEditSchema, salaryStructureSaveSchema, type PayslipLine, type PayslipView, type PfPension, type SalaryComponentCode } from "@edulink/contracts";
import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { slipDigest, type DigestSlip } from "@/lib/payroll-rules";
import { draftRun, editSlip, listStructures, lockRun, payrollExport, runView, savePayrollSettings, saveSalary, saveStructure } from "@/lib/payroll";
import { suspendMembership } from "@/lib/membership";

const db = new PrismaClient();
const STAMP = Date.now();
const rs = (rupees: number) => Math.round(rupees * 100);
/** A case sets a college up and draws several runs, which takes minutes on a machine with much else to do. */
const LONG = 600_000;
const made = { schools: [] as string[], users: [] as string[] };
type Part = { code: SalaryComponentCode; label: string; formula: "FIXED"; value: number; notWages?: boolean };
const part = (code: SalaryComponentCode, rupees = 0, notWages?: boolean): Part => ({ code, label: "", formula: "FIXED", value: rs(rupees), ...(notWages === undefined ? {} : { notWages }) });
const PF = [part("PF_EMPLOYEE"), part("PF_EMPLOYER")];

type Pay = { from?: string; basic: number; on?: string; pension?: PfPension | null };
type Who = { name: string; pay: Pay[]; born?: string | null; joined?: string };

/** A college of its own with the payroll on, its structures by a short name and its people with their salaries. */
async function college(tag: string, structures: Record<string, Part[]>, people: Who[]) {
  const slug = `zz-gap-fund-${tag}-${STAMP}`;
  const school = (await db.school.create({ data: { name: `ZZ Gap fund ${tag} ${STAMP}`, slug, code: `ZGF${tag.toUpperCase()}${String(STAMP).slice(-5)}`, contactEmail: `${slug}@test.invalid`, timezone: "Asia/Kolkata" }, select: { id: true } })).id;
  made.schools.push(school);
  await db.schoolModule.create({ data: { schoolId: school, module: "PAYROLL" } });
  const person = async (name: string, role: string, born: string | null, joined?: string) => {
    const user = (await db.user.create({ data: { name: `ZZ Gap ${name}`, email: `${slug}-${name.toLowerCase()}@test.invalid` }, select: { id: true } })).id;
    made.users.push(user);
    const member = (await db.membership.create({ data: { userId: user, schoolId: school, role, status: "ACTIVE" }, select: { id: true } })).id;
    await db.staffRecord.create({ data: { schoolId: school, membershipId: member, designation: name, birthdate: born ? new Date(`${born}T00:00:00Z`) : null, joinedOn: joined ? new Date(`${joined}T00:00:00Z`) : null } });
    return { user, member };
  };
  const admin = await person("Admin", "ADMIN", "1975-01-01");
  __resetCookies();
  __setHeaders({});
  await createSession(admin.user, { schoolId: school, role: "ADMIN" as never });
  const ctx = (await getSession())!;
  const as = async () => ctx;
  const settings = async (pfOnFullBasic = false) => void (await savePayrollSettings(await as(), { pfEnabled: true, pfOnFullBasic, esiEnabled: false, ptState: "NONE", employerName: "ZZ Gap Trust", pfEstablishmentCode: "MHBAN0000003000", esiEmployerCode: "" }));
  await settings();
  const structure: Record<string, string> = {};
  for (const [name, components] of Object.entries(structures)) structure[name] = (await saveStructure(await as(), { name: `ZZ ${name}`, components })).id;
  const m: Record<string, string> = {};
  let n = 0;
  const uan: Record<string, string> = {};
  const pay = async (who: string, p: Pay) =>
    void (await saveSalary(await as(), { membershipId: m[who]!, structureId: structure[p.on ?? Object.keys(structures)[0]!]!, effectiveFrom: p.from ?? "2026-01-01", basicPaise: rs(p.basic), overrides: {}, pfUan: uan[who]!, esiNumber: "", pan: "", bankAccount: "", bankIfsc: "", bankName: "", paymentMode: "CASH", ...(p.pension === undefined ? {} : { pfPension: p.pension }) }));
  for (const p of people) {
    m[p.name] = (await person(p.name, "TEACHER", p.born === undefined ? "1990-01-01" : p.born, p.joined)).member;
    uan[p.name] = String(100800000000 + ++n);
    for (const s of p.pay) await pay(p.name, { pension: "IN", ...s });
  }
  const lock = async (month: string) => {
    await draftRun(await as(), month);
    return lockRun(await as(), month);
  };
  const edit = async (month: string, who: string, e: Parameters<typeof editSlip>[3]) => editSlip(await as(), month, m[who]!, e);
  const slip = async (month: string, who: string) => (await runView(await as(), month)).slips!.find((s) => s.membershipId === m[who])!;
  /** The slip's fund lines as the old rules kept them: basic and dearness allowance alone, up to Rs 15,000, and no insurance wages; the digest with them. */
  const makeOld = async (month: string, who: string, rupees: number) => {
    const run = await db.payrollRun.findFirstOrThrow({ where: { schoolId: school, month }, select: { id: true, status: true } });
    const row = await db.payslip.findFirstOrThrow({ where: { runId: run.id, membershipId: m[who] } });
    const share = rs(rupees * 0.12);
    const lines = (JSON.parse(row.linesJson) as PayslipLine[]).map((l) => {
      const same = { code: l.code, kind: l.kind, label: "", paise: share, fullPaise: share, basePaise: rs(rupees) };
      return l.code === "PF_EMPLOYEE" ? same : l.code === "PF_EMPLOYER" ? { ...same, epsBasePaise: rs(rupees), epsPaise: Math.round(rs(rupees) * 0.0833) } : l;
    });
    await db.payslip.update({ where: { id: row.id }, data: { linesJson: JSON.stringify(lines) } });
    if (run.status !== "DRAFT") await db.payrollRun.update({ where: { id: run.id }, data: { lockDigest: slipDigest(await db.payslip.findMany({ where: { runId: run.id } })) } });
  };
  return { school, as, m, uan, structure, settings, pay, lock, edit, slip, makeOld };
}

const line = (lines: PayslipLine[], code: PayslipLine["code"]) => lines.find((l) => l.code === code);
/** A slip's fund in rupees: the wages, the member's share, the pension's and the employer's rest. */
const fund = (s: PayslipView, late = false) => {
  const ee = line(s.lines, late ? "PF_EMPLOYEE_ARREARS" : "PF_EMPLOYEE");
  const er = line(s.lines, late ? "PF_EMPLOYER_ARREARS" : "PF_EMPLOYER");
  return ee && er ? { wages: ee.basePaise! / 100, member: ee.paise / 100, pension: er.epsPaise! / 100, rest: (er.paise - er.epsPaise!) / 100 } : null;
};
/** Arrears of so many rupees, all of them PF wages unless said, for a month or from one to another. */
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

describe("a draft whose person changed after it was drawn", () => {
  it("FUND-01: a changed pension place, date of birth, structure or salary is marked, refuses the lock, and is right once drawn again", async () => {
    const c = await college("a", { with: [part("BASIC"), ...PF], without: [part("BASIC")] }, [
      { name: "Reader", pay: [{ basic: 60_000, pension: null }] },
      { name: "Low", pay: [{ basic: 20_000, pension: "OUT" }] },
      { name: "Old", pay: [{ basic: 20_000 }], born: null },
      { name: "Raised", pay: [{ basic: 14_000 }] },
      { name: "Leaver", pay: [{ basic: 30_000 }] },
      { name: "Same", pay: [{ basic: 20_000 }] },
    ]);
    await draftRun(await c.as(), "2026-10");
    expect((await c.slip("2026-10", "Reader")).warnings).toEqual(["PENSION_UNSAID"]);
    await c.pay("Reader", { basic: 60_000, pension: "OUT" });
    await c.pay("Low", { basic: 20_000, pension: "IN" });
    await db.staffRecord.updateMany({ where: { schoolId: c.school, membershipId: c.m.Old }, data: { birthdate: new Date("1960-01-01T00:00:00Z") } });
    await c.pay("Raised", { basic: 15_000 });
    await c.pay("Leaver", { basic: 30_000, on: "without" });
    const refused = await refusal(lockRun(await c.as(), "2026-10"));
    const run = await runView(await c.as(), "2026-10");
    const marked = Object.keys(c.m).filter((who) => run.slips!.find((s) => s.membershipId === c.m[who])!.warnings.includes("PAY_REDRAW"));
    expect({ refused, marked }).toEqual({ refused: "payroll.refusePayRedraw", marked: ["Reader", "Low", "Old", "Raised", "Leaver"] });

    const again = await draftRun(await c.as(), "2026-10");
    expect(again.slips!.flatMap((s) => s.warnings)).not.toContain("PAY_REDRAW");
    expect((await lockRun(await c.as(), "2026-10")).status).toBe("LOCKED");
    const file = (await payrollExport(await c.as(), "2026-10", "PF_ECR")).content.split("\n").map((l) => l.split("#~#"));
    const shares = (who: string) => file.find((f) => f[0] === c.uan[who])?.slice(6, 9).join("/");
    expect([shares("Reader"), shares("Low"), shares("Old"), shares("Raised"), shares("Leaver")]).toEqual(["3000/0/3000", "2400/1666/734", "2400/0/2400", "1800/1250/550", undefined]);
  }, LONG);

  it("FUND-02: drawing again is always enough, also for a slip kept for somebody off the month's roll", async () => {
    const c = await college("b", { with: [part("BASIC"), ...PF] }, [
      { name: "Paused", pay: [{ basic: 20_000 }] },
      { name: "Other", pay: [{ basic: 20_000 }] },
    ]);
    await draftRun(await c.as(), "2026-11");
    await c.edit("2026-11", "Paused", { notes: "ZZ typed by hand" });
    await c.makeOld("2026-11", "Paused", 15_000);
    expect(await suspendMembership(await c.as(), c.m.Paused!, "ZZ gap fund")).toEqual({ ok: true });
    expect(await refusal(lockRun(await c.as(), "2026-11"))).toBe("payroll.refuseFundRedraw");
    await draftRun(await c.as(), "2026-11");
    const kept = await c.slip("2026-11", "Paused");
    expect({ warnings: kept.warnings, notes: kept.notes, fund: fund(kept), lock: await refusal(lockRun(await c.as(), "2026-11")) }).toEqual({ warnings: ["OFF_ROLL_KEPT"], notes: "ZZ typed by hand", fund: { wages: 20_000, member: 2_400, pension: 1_666, rest: 734 }, lock: "not refused" });
  }, LONG);
});

describe("two months open at once", () => {
  it("FUND-03, FUND-10: the room under an earlier month's ceiling is read again at the lock", async () => {
    const c = await college("c", { with: [part("BASIC"), ...PF] }, [
      { name: "Clerk", pay: [{ basic: 12_000 }] },
      { name: "Second", pay: [{ basic: 14_000 }] },
    ]);
    await c.lock("2026-02");
    await c.lock("2026-08");
    const together = async (who: string, first: string, second: string, e: ReturnType<typeof arrears>) => {
      for (const month of [first, second]) await draftRun(await c.as(), month);
      const took = [fund(await c.edit(first, who, e), true), fund(await c.edit(second, who, e), true)];
      await lockRun(await c.as(), first);
      const refused = await refusal(lockRun(await c.as(), second));
      return { took, refused, marks: (await c.slip(second, who)).warnings };
    };
    const feb = { wages: 3_000, member: 360, pension: 250, rest: 110 };
    expect(await together("Clerk", "2026-03", "2026-04", arrears(3_000, "2026-02"))).toEqual({ took: [feb, feb], refused: "payroll.refuseArrearsRedraw", marks: ["ARREARS_REDRAW"] });
    await draftRun(await c.as(), "2026-04");
    expect(fund(await c.slip("2026-04", "Clerk"), true)).toBeNull();
    expect((await lockRun(await c.as(), "2026-04")).status).toBe("LOCKED");

    const august = { wages: 1_000, member: 120, pension: 83, rest: 37 };
    expect(await together("Second", "2026-11", "2026-12", arrears(1_000, "2026-08"))).toEqual({ took: [august, august], refused: "payroll.refuseArrearsRedraw", marks: ["ARREARS_REDRAW"] });
  }, LONG);

  it("FUND-03: of two months locked at the same moment, one waits for the other and is refused", async () => {
    const c = await college("d", { with: [part("BASIC"), ...PF] }, [{ name: "Clerk", pay: [{ basic: 12_000 }] }]);
    await c.lock("2026-02");
    for (const month of ["2026-03", "2026-04"]) {
      await draftRun(await c.as(), month);
      await c.edit(month, "Clerk", arrears(3_000, "2026-02"));
    }
    const ctx = await c.as();
    const both = await Promise.all(["2026-03", "2026-04"].map((month) => refusal(lockRun(ctx, month))));
    expect(both.sort()).toEqual(["not refused", "payroll.refuseArrearsRedraw"]);
  }, LONG);

  it("FUND-18: two payments for a month never run here: ₹12,000 raised to ₹16,000 for March counts ₹3,000 in all, not ₹2,000", async () => {
    const c = await college("e", { with: [part("BASIC"), ...PF] }, [{ name: "Clerk", pay: [{ basic: 12_000 }, { from: "2026-03-01", basic: 16_000 }] }]);
    await draftRun(await c.as(), "2026-06");
    await draftRun(await c.as(), "2026-07");
    const first = await c.edit("2026-06", "Clerk", arrears(2_000, "2026-03"));
    await c.edit("2026-07", "Clerk", arrears(2_000, "2026-03"));
    await lockRun(await c.as(), "2026-06");
    const marks = (await c.slip("2026-07", "Clerk")).warnings;
    await draftRun(await c.as(), "2026-07");
    expect({ first: fund(first, true), second: fund(await c.slip("2026-07", "Clerk"), true), marks }).toEqual({ first: { wages: 1_000, member: 120, pension: 83, rest: 37 }, second: { wages: 2_000, member: 240, pension: 167, rest: 73 }, marks: ["ARREARS_REDRAW"] });
  }, LONG);
});

describe("arrears for a month locked on the old rules", () => {
  it("FUND-04, FUND-08: they start from the wages that slip paid the fund on", async () => {
    const c = await college("f", { special: [part("BASIC"), part("SPECIAL", 5_000), ...PF], large: [part("BASIC"), part("SPECIAL", 15_000), ...PF] }, [
      { name: "Assistant", pay: [{ basic: 12_000, on: "special" }] },
      { name: "Lecturer", pay: [{ basic: 12_000, on: "large" }] },
      { name: "Senior", pay: [{ basic: 20_000, on: "special" }] },
    ]);
    for (const month of ["2026-08", "2026-10"]) {
      await c.lock(month);
      for (const [who, wages] of [["Assistant", 12_000], ["Lecturer", 12_000], ["Senior", 15_000]] as const) await c.makeOld(month, who, wages);
    }
    await saveStructure(await c.as(), { id: c.structure.large, name: "ZZ large", components: [part("BASIC"), part("SPECIAL", 15_000, true), ...PF] });
    await draftRun(await c.as(), "2026-12");
    const two = { wages: 2_000, member: 240, pension: 167, rest: 73 };
    expect(fund(await c.edit("2026-12", "Assistant", arrears(2_000, "2026-08")), true)).toEqual(two);
    expect(fund(await c.edit("2026-12", "Lecturer", arrears(2_000, "2026-10")), true)).toEqual(two);
    // Rs 20,000 held to Rs 15,000 in August stays held; in October the old slip paid on 15,000, and there is room above it.
    expect(fund(await c.edit("2026-12", "Senior", arrears(2_000, "2026-08")), true)).toBeNull();
    expect(fund(await c.edit("2026-12", "Senior", arrears(2_000, "2026-10")), true)).toEqual(two);
    // House rent alone still counts by the half: 12,000 beside 5,000 is far above it, and adds nothing.
    expect(fund(await c.edit("2026-12", "Assistant", arrears(1_000, "2026-10", "2026-10", 0)), true)).toBeNull();
  }, LONG);
});

describe("what a caller leaves out, and what is typed", () => {
  it("FUND-05: a structure sent again without the word on its special allowance keeps it; said, it is taken", async () => {
    const c = await college("g", { with: [part("BASIC"), part("SPECIAL", 5_000, true), ...PF] }, [{ name: "Clerk", pay: [{ basic: 12_000 }] }]);
    const again = (notWages?: boolean) => salaryStructureSaveSchema.parse({ id: c.structure.with, name: "ZZ Renamed", components: [part("BASIC"), part("SPECIAL", 5_000, notWages), ...PF] });
    const flag = async () => (await listStructures(await c.as())).structures[0]!.components.find((x) => x.code === "SPECIAL")!.notWages;
    await saveStructure(await c.as(), again());
    expect(await flag()).toBe(true);
    await draftRun(await c.as(), "2026-09");
    expect(fund(await c.slip("2026-09", "Clerk"))).toMatchObject({ wages: 12_000, member: 1_440 });
    await saveStructure(await c.as(), again(false));
    expect(await flag()).toBe(false);
  }, LONG);

  it("FUND-06, FUND-12: arrears of house rent alone ask for their months, and bring the fund the half of the pay makes due", async () => {
    const c = await college("h", { half: [part("BASIC"), part("HRA", 8_000), ...PF], more: [part("BASIC"), part("HRA", 8_000), part("CONVEYANCE", 1_000), ...PF], without: [part("BASIC")] }, [
      { name: "Clerk", pay: [{ basic: 8_000, on: "half" }] },
      { name: "Second", pay: [{ basic: 10_000, on: "more" }] },
      { name: "Outside", pay: [{ basic: 30_000, on: "without" }] },
    ]);
    await c.lock("2026-10");
    await draftRun(await c.as(), "2026-12");
    expect(await refusal(c.edit("2026-12", "Clerk", { arrearsPaise: rs(4_000), arrearsPfPaise: 0 }))).toBe("payroll.refuseArrearsMonths");
    expect(fund(await c.edit("2026-12", "Clerk", arrears(4_000, "2026-10", "2026-10", 0)), true)).toEqual({ wages: 2_000, member: 240, pension: 167, rest: 73 });
    expect(fund(await c.edit("2026-12", "Second", arrears(3_000, "2026-10", "2026-10", 0)), true)).toEqual({ wages: 1_000, member: 120, pension: 83, rest: 37 });
    // Somebody outside the fund is asked nothing.
    expect(await refusal(c.edit("2026-12", "Outside", { arrearsPaise: rs(4_000), arrearsPfPaise: 0 }))).toBe("not refused");
  }, LONG);

  it("FUND-15: a PF part or months typed without the arrears are refused, and arrears changed alone put the part back to unsaid", async () => {
    const c = await college("i", { with: [part("BASIC"), ...PF] }, [{ name: "Clerk", pay: [{ basic: 12_000 }] }]);
    await draftRun(await c.as(), "2026-07");
    // What the web form sends for a blank "Arrears".
    const form = (over: object) => payslipEditSchema.parse({ arrearsPaise: 0, arrearsPfPaise: null, arrearsFromMonth: null, arrearsToMonth: null, notes: "", ...over });
    expect(await refusal(c.edit("2026-07", "Clerk", form({ arrearsPfPaise: rs(3_000), arrearsFromMonth: "2026-06", arrearsToMonth: "2026-06" })))).toBe("payroll.refuseArrearsNone");
    expect(await refusal(c.edit("2026-07", "Clerk", form({ arrearsFromMonth: "2026-06" })))).toBe("payroll.refuseArrearsNone");
    await c.edit("2026-07", "Clerk", arrears(3_000, "2026-06"));
    const lowered = await c.edit("2026-07", "Clerk", { arrearsPaise: rs(2_000) });
    expect(lowered).toMatchObject({ arrearsPaise: rs(2_000), arrearsPfPaise: null, arrearsFromMonth: "2026-06", warnings: ["ARREARS_PF_UNSAID"] });
    // The arrears blanked and the rest left as the form filled it in: they are taken off, nothing new was typed.
    await c.edit("2026-07", "Clerk", arrears(3_000, "2026-06"));
    expect(await c.edit("2026-07", "Clerk", form({ arrearsPfPaise: rs(3_000), arrearsFromMonth: "2026-06", arrearsToMonth: "2026-06" }))).toMatchObject({ arrearsPaise: 0, arrearsPfPaise: null, arrearsFromMonth: null });
  }, LONG);
});

describe("the earlier month as it was", () => {
  it("FUND-07: arrears are worked out on the days the month's slip counted", async () => {
    const c = await college("j", { with: [part("BASIC"), ...PF] }, [
      { name: "Joiner", pay: [{ basic: 30_000 }], joined: "2026-09-17" },
      { name: "Absent", pay: [{ basic: 20_000 }] },
    ]);
    for (const day of ["18", "19", "21", "22", "23"]) await db.staffAttendance.create({ data: { schoolId: c.school, membershipId: c.m.Absent!, dateKey: `2026-09-${day}`, status: "ABSENT" } });
    await c.lock("2026-09");
    expect([fund(await c.slip("2026-09", "Joiner"))!.wages, fund(await c.slip("2026-09", "Absent"))!.wages]).toEqual([14_000, 14_000]);
    await draftRun(await c.as(), "2026-11");
    expect(fund(await c.edit("2026-11", "Joiner", arrears(5_600, "2026-09")), true)).toEqual({ wages: 5_600, member: 672, pension: 466, rest: 206 });
    expect(fund(await c.edit("2026-11", "Absent", arrears(3_333.33, "2026-09")), true)).toEqual({ wages: 1_200, member: 144, pension: 100, rest: 44 });
  }, LONG);

  it("FUND-09: arrears follow the setting their month was worked out with, and the slip says where today's stood in", async () => {
    const c = await college("k", { with: [part("BASIC"), ...PF] }, [
      { name: "Lecturer", pay: [{ basic: 20_000 }] },
      { name: "Clerk", pay: [{ basic: 14_000 }] },
    ]);
    await c.lock("2026-07");
    await c.settings(true);
    await c.lock("2026-08");
    await draftRun(await c.as(), "2026-11");
    expect(fund(await c.edit("2026-11", "Lecturer", arrears(2_000, "2026-07")), true)).toBeNull();
    // On Rs 14,000 the slip cannot say which it was: today's setting is used, and the arrears line says so.
    const clerk = await c.edit("2026-11", "Clerk", arrears(3_000, "2026-07"));
    expect(fund(clerk, true)).toMatchObject({ wages: 3_000 });
    expect(line(clerk.lines, "ARREARS")!.pfTaken).toEqual([{ month: "2026-07", onWhole: true }]);
    expect(clerk.warnings).toEqual(["ARREARS_TAKEN"]);
    // The setting changed under a draft: the Clerk's own month is the same on ₹14,000, and only the arrears are not.
    await c.settings(false);
    expect((await c.slip("2026-11", "Clerk")).warnings).toEqual(["ARREARS_REDRAW"]);
    expect(await refusal(lockRun(await c.as(), "2026-11"))).toBe("payroll.refuseArrearsRedraw");
    await draftRun(await c.as(), "2026-11");
    expect(fund(await c.edit("2026-11", "Lecturer", arrears(2_000, "2026-08")), true)).toEqual({ wages: 2_000, member: 240, pension: 0, rest: 240 });
    expect(line((await c.slip("2026-11", "Clerk")).lines, "ARREARS")!.pfTaken).toEqual([{ month: "2026-07", onWhole: false }]);
    expect(fund(await c.slip("2026-11", "Clerk"), true)).toMatchObject({ wages: 1_000 });
  }, LONG);

  it("FUND-09: a month whose slip took no fund, because the college or the person was not in it yet, takes none on its arrears", async () => {
    const c = await college("r", { with: [part("BASIC"), ...PF], later: [part("BASIC")] }, [
      { name: "Clerk", pay: [{ basic: 12_000 }] },
      { name: "Later", pay: [{ basic: 12_000, on: "later" }] },
    ]);
    await c.lock("2026-07");
    await savePayrollSettings(await c.as(), { pfEnabled: false, pfOnFullBasic: false, esiEnabled: false, ptState: "NONE", employerName: "ZZ Gap Trust", pfEstablishmentCode: "", esiEmployerCode: "" });
    await c.lock("2026-08");
    await c.settings();
    await saveStructure(await c.as(), { id: c.structure.later, name: "ZZ later", components: [part("BASIC"), ...PF] });
    await draftRun(await c.as(), "2026-11");
    expect(fund(await c.edit("2026-11", "Clerk", arrears(2_000, "2026-08")), true)).toBeNull();
    expect(fund(await c.edit("2026-11", "Clerk", arrears(4_000, "2026-07", "2026-08")), true)).toEqual({ wages: 2_000, member: 240, pension: 167, rest: 73 });
    expect(fund(await c.edit("2026-11", "Later", arrears(2_000, "2026-07")), true)).toBeNull();
  }, LONG);

  it("FUND-11: a month never run here starts from the pay before the raise where the raise is dated later, and the slip says what was taken", async () => {
    const c = await college("l", { with: [part("BASIC"), ...PF] }, [
      { name: "Clerk", pay: [{ basic: 14_000 }, { from: "2026-06-01", basic: 16_000 }] },
      { name: "Dated", pay: [{ basic: 14_000 }, { from: "2026-04-01", basic: 16_000 }, { from: "2026-06-01", basic: 18_000 }] },
    ]);
    await draftRun(await c.as(), "2026-06");
    for (const who of ["Clerk", "Dated"]) {
      const s = await c.edit("2026-06", who, arrears(4_000, "2026-04", "2026-05"));
      expect({ who, fund: fund(s, true), taken: line(s.lines, "ARREARS")!.pfTaken, warnings: s.warnings }).toEqual({
        who,
        fund: { wages: 2_000, member: 240, pension: 166, rest: 74 },
        taken: ["2026-04", "2026-05"].map((month) => ({ month, basePaise: rs(14_000), onWhole: false })),
        warnings: ["ARREARS_TAKEN"],
      });
    }
  }, LONG);
});

describe("a salary that leaves the fund inside a month", () => {
  it("FUND-13, FUND-16: the days before the change carry their share, and the return names the person", async () => {
    const c = await college("n", { with: [part("BASIC"), ...PF], without: [part("BASIC")] }, [
      { name: "December", pay: [{ basic: 20_000 }, { from: "2026-12-17", basic: 30_000, on: "without" }] },
      { name: "October", pay: [{ basic: 20_000 }, { from: "2026-10-17", basic: 20_000, on: "without" }] },
      { name: "Never", pay: [{ basic: 30_000, on: "without" }] },
    ]);
    await c.lock("2026-10");
    const october = await c.slip("2026-10", "October");
    expect(fund(october)).toMatchObject({ wages: 10_323, member: 1_239 });
    expect((await payrollExport(await c.as(), "2026-10", "PF_ECR")).content).toContain(c.uan.October!);
    expect(line((await c.slip("2026-10", "Never")).lines, "PF_EMPLOYEE")).toBeUndefined();
    await draftRun(await c.as(), "2026-12");
    // Sixteen days of 20,000: the 30,000 from the 17th is the pay of days outside the fund.
    expect(fund(await c.slip("2026-12", "December"))).toMatchObject({ wages: 10_323, member: 1_239 });
    // Out of the fund for the whole of December, and within the limit: no line, and the office is told.
    expect((await c.slip("2026-12", "October")).warnings).toEqual(["PF_MUST_JOIN"]);
    expect(fund(await c.slip("2026-12", "October"))).toBeNull();
    // Arrears for a month in which they were still in the fund carry it, also once the whole month is without it; until their months are said, the slip is marked.
    expect((await c.edit("2026-12", "October", { arrearsPaise: rs(2_000) })).warnings).toEqual(["PF_MUST_JOIN", "ARREARS_PF_UNSAID"]);
    expect((await c.slip("2026-12", "October")).warnings).toContain("ARREARS_PF_UNSAID");
    expect((await c.edit("2026-12", "Never", { arrearsPaise: rs(2_000) })).warnings).toEqual([]);
    expect(fund(await c.edit("2026-12", "December", arrears(2_000, "2026-10")), true)).toEqual({ wages: 2_000, member: 240, pension: 167, rest: 73 });
  }, LONG);

  it("FUND-13: leaving the fund inside a month on wages within the limit is still marked", async () => {
    const c = await college("o", { with: [part("BASIC"), ...PF], without: [part("BASIC")] }, [{ name: "Clerk", pay: [{ basic: 20_000 }, { from: "2026-10-17", basic: 20_000, on: "without" }] }]);
    await draftRun(await c.as(), "2026-10");
    expect((await c.slip("2026-10", "Clerk")).warnings).toEqual(["PF_MUST_JOIN"]);
  }, LONG);
});

describe("what the office is told, and what the lock covers", () => {
  it("FUND-17: on ₹20,000 the place in the pension scheme is asked for September 2026 too, and for arrears of the months before", async () => {
    const c = await college("p", { with: [part("BASIC"), ...PF] }, [
      { name: "Lecturer", pay: [{ basic: 20_000, pension: null }] },
      { name: "Clerk", pay: [{ basic: 14_000, pension: null }] },
    ]);
    const asked = async (month: string, who: string) => (await c.slip(month, who)).warnings;
    for (const month of ["2026-08", "2026-09", "2026-10"]) await draftRun(await c.as(), month);
    expect(await Promise.all(["2026-08", "2026-09", "2026-10"].map((month) => asked(month, "Lecturer")))).toEqual([["PENSION_UNSAID"], ["PENSION_UNSAID"], []]);
    expect(await asked("2026-09", "Clerk")).toEqual([]);
    // Said to have been outside the scheme until the 17th (EPFO's question 7, employee B's place), the pension is 8.33% of 14/30 of the pay.
    await c.pay("Lecturer", { basic: 20_000, pension: "OUT" });
    await c.pay("Lecturer", { from: "2026-09-17", basic: 20_000, pension: "IN" });
    expect(await asked("2026-09", "Lecturer")).toEqual(["PAY_REDRAW"]);
    await draftRun(await c.as(), "2026-09");
    const said = await c.slip("2026-09", "Lecturer");
    expect({ fund: fund(said), warnings: said.warnings }).toEqual({ fund: { wages: 17_333, member: 2_080, pension: 777, rest: 1_303 }, warnings: [] });
    await c.pay("Lecturer", { basic: 20_000, pension: null });
    await c.pay("Lecturer", { from: "2026-09-17", basic: 20_000, pension: null });
    await draftRun(await c.as(), "2026-09");
    await lockRun(await c.as(), "2026-09");
    await draftRun(await c.as(), "2026-10");
    expect((await c.edit("2026-10", "Lecturer", arrears(2_000, "2026-09"))).warnings).toEqual(["PENSION_UNSAID"]);
  }, LONG);

  it("FUND-17: a salary that says the place from 17 September does not answer for the days before it, nor for their arrears", async () => {
    const c = await college("s", { with: [part("BASIC"), ...PF] }, [{ name: "Lecturer", pay: [{ basic: 20_000, pension: null }, { from: "2026-09-17", basic: 20_000, pension: "IN" }] }]);
    for (const month of ["2026-09", "2026-10"]) await draftRun(await c.as(), month);
    expect((await c.slip("2026-09", "Lecturer")).warnings).toEqual(["PENSION_UNSAID"]);
    expect((await c.slip("2026-10", "Lecturer")).warnings).toEqual([]);
    await c.lock("2026-09");
    expect((await c.edit("2026-10", "Lecturer", arrears(2_000, "2026-09"))).warnings).toEqual(["PENSION_UNSAID"]);
    await c.pay("Lecturer", { basic: 20_000, pension: "IN" });
    await draftRun(await c.as(), "2026-10");
    expect((await c.slip("2026-10", "Lecturer")).warnings).toEqual([]);
  }, LONG);

  it("FUND-14: the digest covers what the office said of the arrears, and a slip without it keeps the digest it had", () => {
    const s: DigestSlip = { membershipId: "m1", daysInMonth: 31, lopHalfDays: 0, lopOverrideHalfDays: null, linesJson: "[]", grossPaise: 1, deductionsPaise: 0, employerPaise: 0, netPaise: 1, arrearsPaise: 0, tdsOverridePaise: null };
    const unsaid = { ...s, arrearsPfPaise: null, arrearsFromMonth: null, arrearsToMonth: null };
    const said = { ...s, arrearsPfPaise: 300_000, arrearsFromMonth: "2026-06", arrearsToMonth: "2026-06" };
    // Taken from the code before the change: SHA-256 of the row's eleven values.
    expect(slipDigest([unsaid])).toBe("1c17c66e31649d85a0b428deaac7f4f6a2c85502dac5926d64674a8627eaa818");
    expect(slipDigest([said])).not.toBe(slipDigest([s]));
    expect(new Set([said, { ...said, arrearsPfPaise: 200_000 }, { ...said, arrearsFromMonth: "2026-05" }, { ...said, arrearsToMonth: "2026-07" }, { ...said, arrearsPfPaise: 0 }].map((x) => slipDigest([x]))).size).toBe(5);
  });

  it("FUND-19: the whole arrears file adds up the months' own shares: ₹1,002 of pension for six months of ₹2,000, and the page says that it may not be 8.33%", async () => {
    const c = await college("q", { with: [part("BASIC"), ...PF] }, [{ name: "Clerk", pay: [{ basic: 10_000 }] }]);
    const months = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"];
    for (const month of months) await c.lock(month);
    await draftRun(await c.as(), "2026-10");
    await c.edit("2026-10", "Clerk", arrears(12_000, "2026-04", "2026-09"));
    await lockRun(await c.as(), "2026-10");
    const pension = async (only?: string) => Number((await payrollExport(await c.as(), "2026-10", "PF_ARREARS", { arrearsOf: only })).content.trim().split("#~#").at(-1));
    const alone = [];
    for (const month of months) alone.push(await pension(month));
    expect({ whole: await pension(), alone }).toEqual({ whole: 1_002, alone: [167, 167, 167, 167, 167, 167] });
    const { DICTIONARIES } = await import("@/lib/i18n/dictionary");
    for (const language of ["en", "hi", "mr"] as const) expect(DICTIONARIES[language].payroll.arrearsFilesHint).toContain("8.33%");
  }, LONG);
});
