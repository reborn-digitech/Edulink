/**
 * Faults of the college's admissions desk, each held with its own figures:
 *
 *   ADMIT-02   A student under eighteen is recorded as a child, and none is admitted without a date of birth.
 *   EXTRA-X03  Admission numbers are one series for each college and year; repeated ones are listed for the office.
 *   EXTRA-X08  The vacancy table counts seats given beyond the limits in a column of their own.
 *   ADMIT-01   The refund on a cancelled seat follows the rule the office names, not the 2018 rule alone.
 *   ADMIT-09   Gender and contact details are asked for with the application and reach the record.
 *
 * One scratch ZZ college of this suite's own, removed in afterAll by the ids collected here.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import type { ActiveContext } from "@/lib/session";
import { createSession } from "@/lib/session";
import { __resetCookies } from "../tests/stubs/next-headers";
import * as admissions from "@/lib/college-admissions";
import { savePupilRecord } from "@/lib/pupil-records";
import { translator } from "@/lib/i18n/dictionary";
import { vacancyReportSchema } from "@edulink/contracts";
import { I18nProvider } from "@/lib/i18n/provider";
import { ToastProvider } from "@/components/ui/toast";
import { dictionaryAsset } from "@/lib/i18n/asset";
import AdmissionsPage from "@/app/(app)/admin/college-admissions/page";
import ApplicationPage from "@/app/(app)/admin/college-admissions/[applicationId]/page";
import { cancelAdmissionAction, createApplicationAction } from "@/app/(app)/accounts/actions";
import { FORM_IDLE, type FormState } from "@/lib/form-state";

// A form that is done refreshes its page, which needs a running server.
vi.mock("next/cache", async (actual) => ({ ...(await actual<typeof import("next/cache")>()), revalidatePath: () => undefined }));

// The pages are server components compiled with the classic JSX runtime here, which needs React in scope.
(globalThis as { React?: typeof React }).React = React;

const { admitStudent, cancelAdmission, createApplication, importAllotments, admissionRegister, vacancyReport } = admissions;
const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const ids: Record<string, string> = {};
const madeUsers: string[] = [];
let n = 0;
const T = translator("en");

const admin = (): ActiveContext => ({
  sessionId: "zz-gap-admissions",
  membershipId: ids.adminM!,
  schoolId: ids.college!,
  role: "ADMIN",
  user: {
    id: ids.admin!, name: "ZZ Gap admissions office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
    prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null },
  },
});

async function round(key: string, opts: { programmeId?: string; intakeYear: number; kind?: string; seats?: Record<string, number> }): Promise<string> {
  ids[key] = (await db.admissionRound.create({ data: { schoolId: ids.college!, programmeId: opts.programmeId ?? null, intakeYear: opts.intakeYear, kind: opts.kind ?? "MERIT", name: `ZZ Gap ${key} ${STAMP}`, opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2030-05-31T23:59:59Z"), seatsJson: JSON.stringify(opts.seats ?? {}) }, select: { id: true } })).id;
  return ids[key]!;
}

/** An application of this college at the step named, written as the office's steps would leave it. */
async function application(roundId: string, data: Record<string, unknown> = {}): Promise<string> {
  n += 1;
  return (await db.collegeApplication.create({ data: { schoolId: ids.college!, roundId, programmeId: ids.bcom!, number: 100 + n, applicantName: `ZZ Gap Applicant ${n}`, category: "OPEN", quota: "INSTITUTE", status: "FEE_DUE", birthdate: new Date("2006-05-20T00:00:00Z"), ...data } as never, select: { id: true } })).id;
}

const recordOf = (studentMembershipId: string) => db.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId } });

/** A page of the desk as the office's browser gets it. */
async function drawn(page: () => Promise<React.ReactNode>): Promise<string> {
  __resetCookies();
  await createSession(ids.admin!, { schoolId: ids.college!, role: "ADMIN" });
  const tree = await page();
  __resetCookies();
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, tree)));
}
const roundPage = (roundId: string) => drawn(() => AdmissionsPage({ searchParams: Promise.resolve({ round: roundId }) }));
const applicationPage = (applicationId: string) => drawn(() => ApplicationPage({ params: Promise.resolve({ applicationId }), searchParams: Promise.resolve({}) }));

/** A form of the desk sent as the office's browser sends it. */
async function sent(action: (previous: FormState, form: FormData) => Promise<FormState>, fields: Record<string, string>): Promise<FormState> {
  __resetCookies();
  await createSession(ids.admin!, { schoolId: ids.college!, role: "ADMIN" });
  const form = new FormData();
  for (const [k, v] of Object.entries({ back: "/admin/college-admissions", ...fields })) form.set(k, v);
  const answer = await action(FORM_IDLE, form);
  __resetCookies();
  return answer;
}

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "went through";
  } catch (e) {
    return (e as { key?: string }).key ?? String(e);
  }
}

beforeAll(async () => {
  ids.college = (await db.school.create({ data: { name: `ZZ Gap admissions ${STAMP}`, slug: `zz-gap-admissions-${STAMP}`, code: `ZZGA${SUFFIX}`, contactEmail: `zz-gap-admissions-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", region: "Maharashtra", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: [{ schoolId: ids.college, module: "ADMISSIONS" }, { schoolId: ids.college, module: "ACADEMICS" }] });
  ids.admin = (await db.user.create({ data: { name: "ZZ Gap admissions office", email: `zz-gap-admissions-office-${STAMP}@test.invalid`, prefs: "{}" }, select: { id: true } })).id;
  madeUsers.push(ids.admin);
  ids.adminM = (await db.membership.create({ data: { userId: ids.admin, schoolId: ids.college, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  const dept = await db.department.create({ data: { schoolId: ids.college, code: `ZGA${SUFFIX}`, name: "ZZ Gap Department" }, select: { id: true } });
  const programme = async (code: string, regulator: string) => (await db.programme.create({ data: { schoolId: ids.college!, departmentId: dept.id, code, name: `ZZ Gap ${code}`, level: "UG", durationYears: 3, regulator }, select: { id: true } })).id;
  ids.bcom = await programme("ZGBCOM", "UGC");
  ids.bsc = await programme("ZGBSC", "UGC");
  ids.btech = await programme("ZGBTECH", "AICTE");
});

afterAll(async () => {
  if (ids.college) {
    const people = await db.membership.findMany({ where: { schoolId: ids.college }, select: { userId: true } });
    await db.notification.deleteMany({ where: { schoolId: ids.college } });
    await db.auditLog.deleteMany({ where: { schoolId: ids.college } });
    await db.school.deleteMany({ where: { id: ids.college } });
    await db.user.deleteMany({ where: { id: { in: [...new Set([...people.map((m) => m.userId), ...madeUsers])] } } });
  }
  await db.$disconnect();
});

describe("ADMIT-02: an allotted student under eighteen", () => {
  it("is not admitted without a date of birth, and with 10 January 2009 is recorded as a child", async () => {
    const cap = await round("cap02", { intakeYear: 2021, kind: "CAP_1" });
    expect((await importAllotments(admin(), cap, "1,EN210001,ZZ Gap Allotted,F,OPEN,GOPENS,ZGBCOM,12")).added).toBe(1);
    const row = await db.capAllotment.findFirstOrThrow({ where: { roundId: cap }, select: { id: true } });
    const a = await createApplication(admin(), { roundId: cap, capAllotmentId: row.id });
    await db.collegeApplication.update({ where: { id: a.id }, data: { status: "FEE_DUE" } });
    expect(await refusal(admitStudent(admin(), a.id))).toBe("collegeOffice.refuseNoBirthdate");
    // Seventeen in August 2026 as in the entry; the stored mark is worked out on the day of the admission, before 10 January 2027.
    const born = new Date().toISOString().slice(0, 10) < "2027-01-10" ? "2009-01-10" : `${new Date().getUTCFullYear() - 17}-01-01`;
    await admissions.setApplicationBirthdate(admin(), a.id, born);
    const r = await admitStudent(admin(), a.id);
    const student = await db.membership.findUniqueOrThrow({ where: { id: r.studentMembershipId }, select: { user: { select: { isMinor: true, birthdate: true } } } });
    expect(student.user).toEqual({ isMinor: true, birthdate: new Date(`${born}T00:00:00Z`) });
  });
});

describe("EXTRA-X03: one series of admission numbers for each college and year", () => {
  it("the commerce round's and the science round's first applicants are 2026/0001 and 2026/0002", async () => {
    const commerce = await round("commerce", { programmeId: ids.bcom!, intakeYear: 2026 });
    const science = await round("science", { programmeId: ids.bsc!, intakeYear: 2026 });
    const a = await admitStudent(admin(), await application(commerce, { number: 1 }));
    const b = await admitStudent(admin(), await application(science, { number: 1, programmeId: ids.bsc }));
    ids.first = a.studentMembershipId;
    ids.second = b.studentMembershipId;
    expect([(await recordOf(a.studentMembershipId)).admissionNumber, (await recordOf(b.studentMembershipId)).admissionNumber]).toEqual(["2026/0001", "2026/0002"]);
    const register = await admissionRegister(admin(), 2026, T);
    expect(register.csv.match(/2026\/0001/g)).toHaveLength(1);
  });

  it("two admissions pressed at once take two numbers, and another year starts its own series", async () => {
    const [x, y] = [await application(ids.commerce!), await application(ids.science!, { programmeId: ids.bsc })];
    const both = await Promise.all([admitStudent(admin(), x), admitStudent(admin(), y)]);
    expect((await Promise.all(both.map((r) => recordOf(r.studentMembershipId)))).map((r) => r.admissionNumber).sort()).toEqual(["2026/0003", "2026/0004"]);
    const next = await admitStudent(admin(), await application(await round("year27", { intakeYear: 2027 }), { number: 9 }));
    expect((await recordOf(next.studentMembershipId)).admissionNumber).toBe("2027/0001");
  });

  it("the series goes on past a number the office typed in its own pattern", async () => {
    await savePupilRecord(admin(), ids.second!, { admissionNumber: "2026/0010" });
    const r = await admitStudent(admin(), await application(ids.commerce!));
    expect((await recordOf(r.studentMembershipId)).admissionNumber).toBe("2026/0011");
  });

  it("a number typed on a record is refused where another student holds it, and nothing is written", async () => {
    expect(await refusal(savePupilRecord(admin(), ids.second!, { admissionNumber: "2026/0001", city: "Pune" }))).toBe("pupilRecord.refuseAdmissionNumberTaken");
    expect(await recordOf(ids.second!)).toMatchObject({ admissionNumber: "2026/0010", city: null });
  });

  it("numbers already repeated are left as they are, listed for the office, and do not stop the rest of a record", async () => {
    await db.pupilRecord.update({ where: { studentMembershipId: ids.second! }, data: { admissionNumber: "2026/0001" } });
    await savePupilRecord(admin(), ids.second!, { admissionNumber: "2026/0001", city: "Pune" });
    expect(await recordOf(ids.second!)).toMatchObject({ admissionNumber: "2026/0001", city: "Pune" });
    const listed = await admissions.repeatedAdmissionNumbers(admin());
    expect(listed.map((g) => [g.admissionNumber, g.students.map((s) => s.studentMembershipId).sort()])).toEqual([["2026/0001", [ids.first, ids.second].sort()]]);

    const html = await roundPage(ids.commerce!);
    expect(html).toContain(T("collegeOffice.repeatedTitle"));
    expect(html).toContain(`/admin/records/${ids.second}`);
    await savePupilRecord(admin(), ids.second!, { admissionNumber: "2026/0002" });
    expect(await admissions.repeatedAdmissionNumbers(admin())).toEqual([]);
  });
});

describe("EXTRA-X08: seats given beyond the limits", () => {
  it("28 of 30 open seats and 2 extra read as 28 admitted, 2 extra, 2 vacant", async () => {
    const r = await round("vacancy", { programmeId: ids.bcom!, intakeYear: 2028, seats: { OPEN: 30 } });
    for (let i = 1; i <= 30; i++) await application(r, { status: "ADMITTED", ...(i > 28 ? { supernumeraryAt: new Date(), supernumeraryReason: "ZZ ward of a serviceman" } : {}) });
    const report = vacancyReportSchema.parse(await vacancyReport(admin(), r));
    expect(report.rows.map((r) => [r.seats, r.admitted, r.vacant])).toEqual([[30, 28, 2]]);
    expect(report.rows).toEqual([{ category: "OPEN", seats: 30, admitted: 28, extra: 2, vacant: 2 }]);
    expect((await roundPage(r)).split('data-testid="vacancy"')[1]!.split("</table>")[0]).toContain(T("collegeOffice.colExtra"));
    expect(report.totals).toEqual({ seats: 30, admitted: 28, extra: 2, vacant: 2 });
  });
});

describe("ADMIT-01: the refund follows the rule confirmed on the round", () => {
  const LAST = "2026-08-31";
  const paid = { rule: "AICTE" as const, paidPaise: 10_000_000, cautionPaise: 0, lastDateKey: LAST };
  const confirm = (rules: Parameters<typeof admissions.saveRoundRefundRules>[2]) => admissions.saveRoundRefundRules(admin(), ids.refunds!, rules && { lastDateKey: LAST, ...rules });
  const on = (day: string) => new Date(`${day}T06:00:00Z`);
  const seat = async (data: Record<string, unknown> = {}) => application(ids.refunds!, { programmeId: ids.btech, admissionFeePaise: 10_000_000, admissionFeePaidAt: new Date("2026-06-20T00:00:00Z"), admissionFeeMethod: "BANK", admissionFeeRef: "ZZUTR", ...data });
  beforeAll(async () => {
    await round("refunds", { programmeId: ids.btech!, intakeYear: 2029 });
  });

  it("a technical course, Rs 1,00,000 paid, cancelled 45 days before the last date and before classes: Rs 99,000", async () => {
    await confirm({ rule: "AICTE", classesStartKey: "2026-08-10" });
    const a = await cancelAdmission(admin(), await seat(), { reason: "ZZ another college" }, on("2026-07-17"));
    expect([a.refundPaise, a.refundSlab]).toEqual([9_900_000, "AICTE_BEFORE_START"]);
    const html = await applicationPage(a.id);
    expect(html).toContain(T("collegeOffice.slabAICTE_BEFORE_START"));
    expect(html).toContain(T("collegeOffice.refundPayBy", { date: "24/07/2026" }));
  });

  it("the UGC's 2024-25 policy: the whole fee to the first day, all but Rs 1,000 to the second, then the 2018 slabs", async () => {
    await confirm({ rule: "UGC_2024", wholeUntilKey: "2026-07-31", flatUntilKey: "2026-08-20" });
    const at = async (day: string) => {
      const a = await cancelAdmission(admin(), await seat(), { reason: "ZZ another college" }, on(day));
      return [a.refundPaise, a.refundSlab];
    };
    expect(await at("2026-07-31")).toEqual([10_000_000, "UGC_WHOLE"]);
    expect(await at("2026-08-20")).toEqual([9_900_000, "UGC_LESS_1000"]);
    expect(await at("2026-08-21")).toEqual([9_000_000, "BEFORE_LAST"]);
  });

  it("after classes begin, a seat filled again keeps Rs 1,000 and the share the office enters, the caution deposit whole", () => {
    expect(admissions.refundFor({ ...paid, cautionPaise: 500_000, cancelKey: "2026-08-25", classesStartKey: "2026-08-10", refilledSharePaise: 1_200_000 })).toMatchObject({ slab: "AICTE_SEAT_REFILLED", refundPaise: 10_000_000 - 100_000 - 1_200_000 });
    // Never more kept than was paid, and never less returned than the caution deposit.
    expect(admissions.refundFor({ paidPaise: 550_000, cautionPaise: 500_000, cancelKey: "2026-08-25", rule: "AICTE", classesStartKey: "2026-08-10", refilledSharePaise: 1_200_000 }).refundPaise).toBe(500_000);
  });

  it("a rule without its days is refused, and the seat is not cancelled", async () => {
    const app = await seat();
    const cancel = async (rules: Parameters<typeof confirm>[0]) => {
      await confirm(rules);
      return refusal(cancelAdmission(admin(), app, { reason: "ZZ another college" }, on("2026-08-25")));
    };
    expect(await cancel({ rule: "UGC_2024", wholeUntilKey: "2026-07-31" })).toBe("collegeOffice.refuseRefundUgcDays");
    expect(await refusal(confirm({ rule: "UGC_2024", wholeUntilKey: "2026-08-20", flatUntilKey: "2026-07-31" }))).toBe("collegeOffice.refuseRefundDays");
    expect(await cancel({ rule: "AICTE" })).toBe("collegeOffice.refuseRefundStart");
    expect(await cancel({ rule: "AICTE", classesStartKey: "2026-08-10" })).toBe("collegeOffice.refuseRefundAfterStart");
    expect((await db.collegeApplication.findUniqueOrThrow({ where: { id: app } })).status).toBe("FEE_DUE");
  });

  it("the cancel form, once classes have begun, asks whether the seat was filled again; a share that is missing or is no amount is told at its own box", async () => {
    await confirm({ rule: "AICTE", classesStartKey: "2026-01-05" });
    const applicationId = await seat();
    const html = await applicationPage(applicationId);
    for (const field of ["seatRefilled", "refilledShare"]) expect(html, field).toContain(`name="${field}"`);
    const started = { applicationId, reason: "ZZ another college", rule: "AICTE", lastDateKey: LAST, classesStartKey: "2026-01-05" };
    expect(await sent(cancelAdmissionAction, started)).toMatchObject({ ok: false, field: "refilledShare" });
    expect(await sent(cancelAdmissionAction, { ...started, seatRefilled: "YES", refilledShare: "twelve" })).toMatchObject({ ok: false, field: "refilledShare" });
    expect(await sent(cancelAdmissionAction, { ...started, seatRefilled: "YES", refilledShare: "12,000" })).toMatchObject({ ok: true });
    expect(await db.collegeApplication.findUniqueOrThrow({ where: { id: applicationId } })).toMatchObject({ status: "CANCELLED", refundPaise: 10_000_000 - 100_000 - 1_200_000 });
  });

  it("the slabs of 2018 stand for a college that confirms them, and a refund already recorded is not worked out again (a guard)", async () => {
    await confirm({ rule: "UGC_2018" });
    const app = await seat();
    expect((await cancelAdmission(admin(), app, { reason: "ZZ another college" }, on("2026-07-17"))).refundPaise).toBe(9_500_000);
    await confirm({ rule: "AICTE", classesStartKey: "2026-08-10" });
    expect((await cancelAdmission(admin(), app, { reason: "ZZ another college" }, on("2026-07-17"))).refundPaise).toBe(9_500_000);
  });
});

describe("ADMIT-09: gender and contact details", () => {
  it("the desk's two forms ask for gender, a guardian's phone and an email", async () => {
    const r = await round("contact", { intakeYear: 2030 });
    await db.capAllotment.create({ data: { schoolId: ids.college!, roundId: r, cetApplicationId: `ZG${SUFFIX}`, applicantName: "ZZ Gap Waiting", programmeCode: "ZGBCOM", programmeId: ids.bcom!, category: "OPEN", quota: "CAP" } });
    const html = await roundPage(r);
    for (const field of ["gender", "phone", "email"]) expect(html.match(new RegExp(`name="${field}"`, "g")) ?? []).toHaveLength(2);
    expect(html.match(/<option value="T"/g)).toHaveLength(2);
  });

  it("both forms, as they are sent, keep the gender, the phone and the email on the application", async () => {
    const row = await db.capAllotment.findFirstOrThrow({ where: { roundId: ids.contact! }, select: { id: true } });
    const contact = { roundId: ids.contact!, gender: "T", phone: "+91 98765-43210", email: "ZZ.Gap@test.invalid" };
    expect(await sent(createApplicationAction, { ...contact, capAllotmentId: row.id })).toMatchObject({ ok: true });
    expect(await sent(createApplicationAction, { ...contact, programmeId: ids.bcom!, applicantName: "ZZ Gap Typed", socialCategory: "GENERAL", seatKind: "OPEN" })).toMatchObject({ ok: true });
    const made = await db.collegeApplication.findMany({ where: { roundId: ids.contact!, applicantName: { in: ["ZZ Gap Waiting", "ZZ Gap Typed"] } }, select: { gender: true, phone: true, email: true } });
    expect(made).toEqual(Array(2).fill({ gender: "T", phone: "+919876543210", email: "zz.gap@test.invalid" }));
  });

  it("the record holds the gender and the number to ring, and the register prints the gender the record holds", async () => {
    const a = await createApplication(admin(), { roundId: ids.contact!, programmeId: ids.bcom!, applicantName: "ZZ Gap Contact", category: "OPEN", quota: "INSTITUTE", birthdateKey: "2006-05-20", gender: "F", phone: "9876543210" });
    await db.collegeApplication.update({ where: { id: a.id }, data: { status: "FEE_DUE" } });
    const r = await admitStudent(admin(), a.id);
    const record = await recordOf(r.studentMembershipId);
    expect([record.gender, record.guardianPhone]).toEqual(["F", "+919876543210"]);

    const later = await admitStudent(admin(), await application(ids.contact!, { applicantName: "ZZ Gap Later" }));
    await savePupilRecord(admin(), later.studentMembershipId, { gender: "M" });
    const line = (await admissionRegister(admin(), 2030, T)).csv.split(/\r?\n/).find((l) => l.includes("ZZ Gap Later"))!;
    expect(line).toContain("ZZ Gap Later,M,");
  });
});
