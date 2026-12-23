/**
 * The admissions desk with the student's category and the seat as two facts, each fault held with its own figures:
 *
 *   ADMIT-01   A round keeps its refund rule and its announced days, and a cancellation follows them.
 *   ADMIT-03   Seats are counted by the kind of seat given: 11 for OBC and 6 for SEBC are two numbers, not one.
 *   ADMIT-09   The gender, the student's own phone and email and the category reach the record.
 *
 * With what a second reader of these three asked for: the seven days to pay a refund on the accounts desk's list, the
 * rule named in the sentences to the principal, and admission numbers that begin again each year or are retyped.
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
import { askRefundException, refundExceptions } from "@/lib/head-approvals";
import { savePupilRecord } from "@/lib/pupil-records";
import { summariseDoor } from "@/lib/assistant/summary";
import { translator } from "@/lib/i18n/dictionary";
import { collegeApplicationSchema, refundExceptionsSchema, refundsAwaitingSchema, vacancyReportSchema, type AdmissionQuota, type CollegeCategory, type SeatKind, type SeatPlan, type SeatShare, type SocialCategory } from "@edulink/contracts";
import { I18nProvider } from "@/lib/i18n/provider";
import { ToastProvider } from "@/components/ui/toast";
import { dictionaryAsset } from "@/lib/i18n/asset";
import AdmissionsPage from "@/app/(app)/admin/college-admissions/page";
import ApplicationPage from "@/app/(app)/admin/college-admissions/[applicationId]/page";
import RefundsPage from "@/app/(app)/admin/college-admissions/refunds/page";
import AccountsPage from "@/app/(app)/accounts/page";
import * as actions from "@/app/(app)/accounts/actions";
import { FORM_IDLE, type FormState } from "@/lib/form-state";

// A form that is done refreshes its page, which needs a running server.
vi.mock("next/cache", async (actual) => ({ ...(await actual<typeof import("next/cache")>()), revalidatePath: () => undefined }));

// The pages are server components compiled with the classic JSX runtime here, which needs React in scope.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const ids: Record<string, string> = {};
const madeUsers: string[] = [];
let n = 0;
const T = translator("en");

const as = (role: "ADMIN" | "ACCOUNTS" = "ADMIN"): ActiveContext => ({
  sessionId: "zz-gap-admission",
  membershipId: role === "ADMIN" ? ids.adminM! : ids.accountsM!,
  schoolId: ids.college!,
  role,
  user: {
    id: role === "ADMIN" ? ids.admin! : ids.accounts!, name: "ZZ Gap admission office", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false,
    prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null },
  },
});
const admin = () => as();

/** A round saved as the office saves it. */
async function round(key: string, o: { intakeYear: number; kind?: "CAP_1" | "MERIT"; programmeId?: string; seats?: Partial<Record<CollegeCategory, number>>; seatPlan?: SeatPlan; refundRules?: Record<string, string> }): Promise<string> {
  const saved = await admissions.saveRound(admin(), { programmeId: o.programmeId ?? null, intakeYear: o.intakeYear, kind: o.kind ?? "MERIT", name: `ZZ Gap ${key} ${STAMP}`, opensOn: "2026-06-01", closesOn: "2030-05-31", seats: o.seats ?? {}, ...(o.seatPlan ? { seatPlan: o.seatPlan } : {}), ...(o.refundRules ? { refundRules: o.refundRules } : {}) } as Parameters<typeof admissions.saveRound>[1]);
  ids[key] = saved.id;
  return saved.id;
}

/** An application of this college at the step named, written as the office's steps would leave it. The number stands early in the name: a sign-in name is made of its first twelve letters. */
async function application(roundId: string, data: Record<string, unknown> = {}): Promise<string> {
  n += 1;
  return (await db.collegeApplication.create({ data: { schoolId: ids.college!, roundId, programmeId: ids.bcom!, number: 1000 + n, applicantName: `ZZ ${n} Gap Applicant`, category: "OPEN", quota: "INSTITUTE", status: "FEE_DUE", birthdate: new Date("2006-05-20T00:00:00Z"), ...data } as never, select: { id: true } })).id;
}

/** Lines of an allotment list, imported and made into applications whose fee is due: gender, category cell and seat cell. */
async function allotted(roundId: string, lines: [string, string, string][]): Promise<string[]> {
  const first = n + 1;
  const text = lines.map(([gender, category, seat]) => `${++n},ZGA${SUFFIX}${n},ZZ ${n} Gap Applicant,${gender},${category},${seat},ZGBCOM,${n}`).join("\n");
  expect(await admissions.importAllotments(admin(), roundId, text)).toMatchObject({ added: lines.length, refused: [] });
  const out: string[] = [];
  for (let i = first; i <= n; i++) {
    const row = await db.capAllotment.findFirstOrThrow({ where: { roundId, cetApplicationId: `ZGA${SUFFIX}${i}` }, select: { id: true } });
    const a = await admissions.createApplication(admin(), { roundId, capAllotmentId: row.id, birthdateKey: "2006-05-20" });
    await db.collegeApplication.update({ where: { id: a.id }, data: { status: "FEE_DUE" } });
    out.push(a.id);
  }
  return out;
}

const recordOf = (studentMembershipId: string) => db.pupilRecord.findUniqueOrThrow({ where: { studentMembershipId } });
const enrolmentOf = (studentMembershipId: string) => db.programmeEnrolment.findFirstOrThrow({ where: { studentMembershipId } });

async function signIn(role: "ADMIN" | "ACCOUNTS"): Promise<void> {
  __resetCookies();
  await createSession(role === "ADMIN" ? ids.admin! : ids.accounts!, { schoolId: ids.college!, role });
}
/** A page of the desk as the office's browser gets it. */
async function drawn(page: () => Promise<React.ReactNode>, role: "ADMIN" | "ACCOUNTS" = "ADMIN"): Promise<string> {
  await signIn(role);
  const tree = await page();
  __resetCookies();
  return renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, tree))).replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
}
const roundPage = (roundId: string) => drawn(() => AdmissionsPage({ searchParams: Promise.resolve({ round: roundId }) }));
const applicationPage = (applicationId: string) => drawn(() => ApplicationPage({ params: Promise.resolve({ applicationId }), searchParams: Promise.resolve({}) }));

/** A form of the desk sent as the office's browser sends it. */
async function sent(action: (previous: FormState, form: FormData) => Promise<FormState>, fields: Record<string, string>): Promise<FormState> {
  await signIn("ADMIN");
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
  ids.college = (await db.school.create({ data: { name: `ZZ Gap admission ${STAMP}`, slug: `zz-gap-admission-${STAMP}`, code: `ZZGN${SUFFIX}`, contactEmail: `zz-gap-admission-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", region: "Maharashtra", kind: "COLLEGE", isTestFixture: true }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ADMISSIONS", "ACADEMICS", "FEES"].map((module) => ({ schoolId: ids.college!, module })) });
  for (const [key, role] of [["admin", "ADMIN"], ["accounts", "ACCOUNTS"]] as const) {
    ids[key] = (await db.user.create({ data: { name: `ZZ Gap admission ${key}`, email: `zz-gap-admission-${key}-${STAMP}@test.invalid`, prefs: "{}" }, select: { id: true } })).id;
    madeUsers.push(ids[key]!);
    ids[`${key}M`] = (await db.membership.create({ data: { userId: ids[key]!, schoolId: ids.college, role, status: "ACTIVE" }, select: { id: true } })).id;
  }
  const dept = await db.department.create({ data: { schoolId: ids.college, code: `ZGN${SUFFIX}`, name: "ZZ Gap Department" }, select: { id: true } });
  const programme = async (code: string, regulator: string) => (await db.programme.create({ data: { schoolId: ids.college!, departmentId: dept.id, code, name: `ZZ Gap ${code}`, level: "UG", durationYears: 3, regulator }, select: { id: true } })).id;
  ids.bcom = await programme("ZGBCOM", "UGC");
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

const LAST = "2026-08-31";
const on = (day: string) => new Date(`${day}T06:00:00Z`);
/** Rs 1,00,000 paid on a seat of the technical course. */
const paidSeat = (roundId: string) => application(roundId, { programmeId: ids.btech, admissionFeePaise: 10_000_000, admissionFeePaidAt: new Date("2026-06-20T00:00:00Z"), admissionFeeMethod: "BANK", admissionFeeRef: "ZZUTR" });
/** 45 days before the last date of admission, and before classes begin on 10 August. */
const EARLY = on("2026-07-17");

describe("ADMIT-01: a round keeps its refund rule, and a cancellation follows it", () => {
  const rules = { rule: "AICTE", lastDateKey: LAST, classesStartKey: "2026-08-10" };

  it("a technical course, Rs 1,00,000 paid, cancelled 45 days before the last date: Rs 99,000 by the round's rule, with no rule named", async () => {
    const r = await round("technical", { intakeYear: 2031, programmeId: ids.btech, refundRules: rules });
    const a = await admissions.cancelAdmission(admin(), await paidSeat(r), { reason: "ZZ another college" }, EARLY);
    expect([a.refundPaise, a.refundSlab]).toEqual([9_900_000, "AICTE_BEFORE_START"]);
  });

  it("the cancel form says the round's rule and days and asks for neither", async () => {
    const html = (await applicationPage(await paidSeat(ids.technical!))).split(T("collegeOffice.cancelSeat"))[1]!;
    const lines = html.split('data-testid="refund-rule-lines"')[1]!.split("</dl>")[0]!;
    expect(lines).toContain(T("collegeOffice.refundRuleAICTE"));
    expect(lines).toContain("10/08/2026");
    expect(html).not.toContain("<select name=\"rule\"");
    expect(html).not.toContain('type="date"');
  });

  it("the round's own form sets the rule and will not leave it out; two days in the wrong order are told at the second; a recorded refund stays", async () => {
    const save = (fields: Record<string, string>) => sent(actions.saveRoundRefundAction, { roundId: ids.technical!, ...fields });
    const recorded = await admissions.cancelAdmission(admin(), await paidSeat(ids.technical!), { reason: "ZZ another college" }, EARLY);
    expect(await save({ rule: "UGC_2024", wholeUntilKey: "2026-08-20", flatUntilKey: "2026-07-31" })).toMatchObject({ ok: false, field: "flatUntilKey" });
    expect(await save({ rule: "UGC_2024", wholeUntilKey: "2026-07-31", flatUntilKey: "2026-08-20" })).toMatchObject({ ok: true });
    expect((await admissions.listRounds(admin())).rounds.find((r) => r.id === ids.technical)?.refundRules).toEqual({ rule: "UGC_2024", wholeUntilKey: "2026-07-31", flatUntilKey: "2026-08-20" });
    expect((await admissions.cancelAdmission(admin(), recorded.id, { reason: "ZZ another college" }, EARLY)).refundPaise).toBe(9_900_000);
    expect(await save({})).toMatchObject({ ok: false, field: "rule" });
    await admissions.saveRoundRefundRules(admin(), ids.technical!, rules as never);
  });
});

describe("ADMIT-01: the technical council's seven days on the accounts desk's list", () => {
  it("says the last day of each and puts those past it first, before an older cancellation under another rule", async () => {
    const day = 86_400_000;
    const r = await round("sevendays", { intakeYear: 2032 });
    const cancelled = (name: string, daysAgo: number, refundSlab: string) => application(r, { applicantName: `ZZ Gap ${name}`, status: "CANCELLED", admissionFeePaise: 10_000_000, admissionFeePaidAt: new Date(), cancelledAt: new Date(Date.now() - daysAgo * day), refundPaise: 9_900_000, refundSlab });
    const older = await cancelled("Older", 30, "MORE_THAN_15");
    const overdue = await cancelled("Overdue", 8, "AICTE_BEFORE_START");
    const soon = await cancelled("Soon", 2, "AICTE_BEFORE_START");
    const mine = new Set([older, overdue, soon]);
    const list = refundsAwaitingSchema.parse(await admissions.refundsAwaiting(as("ACCOUNTS"))).items.filter((i) => mine.has(i.applicationId));
    const key = (daysAgo: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() - daysAgo * day + 7 * day));
    expect(list.map((i) => [i.applicationId, i.payByKey, i.overdue])).toEqual([[overdue, key(8), true], [older, null, false], [soon, key(2), false]]);
    const html = await drawn(() => AccountsPage(), "ACCOUNTS");
    const table = html.split('data-testid="refunds-awaiting"')[1]!.split("</table>")[0]!;
    expect(table).toContain(T("risksWeb.refundsColPayBy"));
    expect(table.split("ZZ Gap Overdue")[1]!.split("</tr>")[0]).toContain(T("risksWeb.refundsOverdue"));
    expect(table.split("ZZ Gap Soon")[1]!.split("</tr>")[0]).not.toContain(T("risksWeb.refundsOverdue"));
  });

  it("the sentences to the principal name the rule that set the refund, not a slab", async () => {
    const a = await admissions.cancelAdmission(admin(), await paidSeat(ids.technical!), { reason: "ZZ another college" }, EARLY);
    const rule = "the technical council's rule (AICTE)";
    expect(await applicationPage(a.id)).toContain(`By ${rule} the refund is ₹99,000`);
    await askRefundException(admin(), a.id, { refundPaise: 10_000_000, reason: "ZZ the whole fee is to go back" });
    expect(await applicationPage(a.id)).toMatch(/₹1,00,000(\.00)? asked; ₹99,000(\.00)? by the technical council's rule \(AICTE\)\./);
    expect(refundExceptionsSchema.parse(await refundExceptions(admin())).items.find((i) => i.applicationId === a.id)).toMatchObject({ slabPaise: 9_900_000, refundSlab: "AICTE_BEFORE_START" });
    expect(await drawn(() => RefundsPage({ searchParams: Promise.resolve({}) }))).toContain(rule);
  });
});

describe("ADMIT-03: 60 seats, 11 for OBC and 6 for SEBC", () => {
  // `seats` is what the office could type before: 11 for OBC, and SEBC counted with it.
  const sixty = { seats: { OPEN: 43, OBC: 11 }, seatPlan: { OPEN: 43, "OPEN/WOMEN": 13, OBC: 11, SEBC: 6 } as SeatPlan };
  const obcSeat: [string, string, string] = ["F", "OBC", "GOBCS"];
  const sebcSeat: [string, string, string] = ["M", "SEBC", "GSEBCS"];
  const admitted: string[] = [];
  const admit = async (id: string) => {
    const r = await admissions.admitStudent(admin(), id);
    admitted.push(r.studentMembershipId);
    return r;
  };

  it("after 11 OBC admissions the first SEBC student is admitted, and a twelfth OBC and a seventh SEBC are refused", async () => {
    const r = await round("sixty", { intakeYear: 2033, kind: "CAP_1", programmeId: ids.bcom, ...sixty });
    for (const id of await allotted(r, Array(11).fill(obcSeat))) await admit(id);
    const [twelfth] = await allotted(r, [obcSeat]);
    const sebc = await allotted(r, Array(7).fill(sebcSeat));
    expect(await refusal(admit(sebc[0]!))).toBe("went through");
    expect(await refusal(admit(twelfth!))).toBe("collegeOffice.refuseKindFull");
    for (const id of sebc.slice(1, 6)) await admit(id);
    expect(await refusal(admit(sebc[6]!))).toBe("collegeOffice.refuseKindFull");
  }, 60_000);

  it("the student keeps the category SEBC and the fee group OBC, and the list's own words are kept", async () => {
    const sebc = admitted[11]!;
    expect(await enrolmentOf(sebc)).toMatchObject({ category: "OBC", seatKind: "SEBC", seatShare: null, quota: "CAP" });
    expect((await recordOf(sebc)).category).toBe("SEBC");
    const row = await db.capAllotment.findFirstOrThrow({ where: { roundId: ids.sixty!, applications: { some: { admittedMembershipId: sebc } } } });
    expect([row.rawCategory, row.rawSeatType, row.category]).toEqual(["SEBC", "GSEBCS", "OBC"]);
  });

  it("an OBC student on an open seat for women uses an open seat and no OBC seat", async () => {
    const [open] = await allotted(ids.sixty!, [["F", "OBC", "LOPENS"]]);
    const r = await admit(open!);
    expect(await enrolmentOf(r.studentMembershipId)).toMatchObject({ category: "OBC", seatKind: "OPEN", seatShare: "WOMEN" });
    const report = vacancyReportSchema.parse(await admissions.vacancyReport(admin(), ids.sixty!));
    expect(report.unplaced).toBe(0);
    expect(report.seatRows).toEqual([
      { kind: "OPEN", seats: 43, admitted: 1, extra: 0, vacant: 42, shares: [{ share: "WOMEN", seats: 13, admitted: 1 }] },
      { kind: "OBC", seats: 11, admitted: 11, extra: 0, vacant: 0, shares: [] },
      { kind: "SEBC", seats: 6, admitted: 6, extra: 0, vacant: 0, shares: [] },
    ]);
    // The ten old codes for a phone in use: by the seat, so 17 seats and 17 admissions together.
    expect(report.rows).toEqual([{ category: "OPEN", seats: 43, admitted: 1, extra: 0, vacant: 42 }, { category: "OBC", seats: 17, admitted: 17, extra: 0, vacant: 0 }]);
    const table = (await roundPage(ids.sixty!)).split('data-testid="vacancy"')[1]!.split("</table>")[0]!;
    expect(table).toContain(T("collegeOffice.seatReserved", { group: T("collegeOffice.socSEBC") }));
  });

  it("a seat beyond the plan, given by the principal, is counted beside the seats of its kind", async () => {
    const [extra] = await allotted(ids.sixty!, [sebcSeat]);
    await db.collegeApplication.update({ where: { id: extra! }, data: { supernumeraryAt: new Date(), supernumeraryReason: "ZZ ward of a serviceman" } });
    await admit(extra!);
    expect(vacancyReportSchema.parse(await admissions.vacancyReport(admin(), ids.sixty!)).seatRows).toContainEqual({ kind: "SEBC", seats: 6, admitted: 6, extra: 1, vacant: 0, shares: [] });
  });

  it("while one admission of the intake has no seat on record the round is counted by fee group, and the page says so", async () => {
    const r = await round("mixed", { intakeYear: 2034, programmeId: ids.bcom, seatPlan: { OBC: 1, SEBC: 1 } });
    await application(r, { status: "ADMITTED", category: "OBC" });
    await application(r, { status: "ADMITTED", category: "OBC" });
    const next = await application(r, { category: "OBC", socialCategory: "SEBC", seatKind: "SEBC" });
    expect(await refusal(admissions.admitStudent(admin(), next))).toBe("collegeOffice.refuseSeatsFull");
    const report = await admissions.vacancyReport(admin(), r);
    expect([report.unplaced, report.rows]).toEqual([2, [{ category: "OBC", seats: 2, admitted: 2, extra: 0, vacant: 0 }]]);
    expect(await roundPage(r)).toContain(T("collegeOffice.vacancyUnplaced", { n: 2 }));
  });

  it("the round's form asks a number for each kind, and a share larger than its kind is told at the kind", async () => {
    const fields = { name: `ZZ Gap typed ${STAMP}`, kind: "CAP_1", intakeYear: "2035", opensOn: "2026-06-01", closesOn: "2030-05-31", seat_OBC: "11", seat_SEBC: "6" };
    expect(await sent(actions.saveRoundAction, { ...fields, "seat_SEBC/WOMEN": "7" })).toMatchObject({ ok: false, field: "seat_SEBC", message: T("collegeOffice.refuseSeatShares") });
    expect(await sent(actions.saveRoundAction, { ...fields, "seat_SEBC/WOMEN": "2" })).toMatchObject({ ok: true });
    const saved = await db.admissionRound.findFirstOrThrow({ where: { schoolId: ids.college!, name: fields.name } });
    expect(JSON.parse(saved.seatPlanJson!)).toEqual({ OBC: 11, SEBC: 6, "SEBC/WOMEN": 2 });
    expect(JSON.parse(saved.seatsJson)).toEqual({ OBC: 17 });
    const html = await roundPage(saved.id);
    expect(html).toContain('name="seat_NT_C"');
    expect(html).toContain('name="seat_SEBC/WOMEN"');
  });

  it("old seats sent alone clear the plan, so the two never disagree", async () => {
    await admissions.saveRound(admin(), { programmeId: null, intakeYear: 2035, kind: "CAP_1", name: `ZZ Gap typed ${STAMP}`, opensOn: "2026-06-01", closesOn: "2030-05-31", seats: { OBC: 11 } });
    const saved = await db.admissionRound.findFirstOrThrow({ where: { schoolId: ids.college!, name: `ZZ Gap typed ${STAMP}` } });
    expect([saved.seatPlanJson, JSON.parse(saved.seatsJson)]).toEqual([null, { OBC: 11 }]);
  });
});

describe("ADMIT-03: the category and the seat on the application", () => {
  const seatOf = (id: string, socialCategory: SocialCategory, seatKind: SeatKind, seatShare: SeatShare | null = null) => admissions.setApplicationSeat(admin(), id, { socialCategory, seatKind, seatShare });

  it("a word the list does not explain is left for the office, and no seat is offered until it is filled in", async () => {
    const r = await round("card", { intakeYear: 2036, kind: "CAP_1" });
    const [id] = await allotted(r, [["F", "SEBC", "MYSTERY"]]);
    await db.collegeApplication.update({ where: { id: id! }, data: { status: "SCRUTINY", antiRaggingStudentAt: new Date(), antiRaggingParentAt: new Date() } });
    const docs = JSON.parse((await db.collegeApplication.findUniqueOrThrow({ where: { id: id! } })).documentsJson) as Record<string, { status: string; fileId: string | null }>;
    for (const d of Object.values(docs)) Object.assign(d, { status: "VERIFIED", fileId: "zz-scan" });
    await db.collegeApplication.update({ where: { id: id! }, data: { documentsJson: JSON.stringify(docs) } });
    expect(await refusal(admissions.offerSeat(admin(), id!))).toBe("collegeOffice.refuseSeatFirst");
    const html = await applicationPage(id!);
    expect(html).toContain(T("collegeOffice.seatListSaid", { category: "SEBC", seat: "MYSTERY" }));
    expect(await sent(actions.applicationSeatAction, { applicationId: id!, socialCategory: "SEBC", seatKind: "SEBC", seatShare: "" })).toMatchObject({ ok: true });
    expect(await refusal(admissions.offerSeat(admin(), id!))).toBe("went through");
  });

  it("until the fee is asked the fee group and the papers follow the two facts", async () => {
    const a = await admissions.createApplication(admin(), { roundId: await round("typed", { intakeYear: 2036 }), programmeId: ids.bcom!, applicantName: "ZZ Gap Typed", socialCategory: "GENERAL", seatKind: "OPEN" });
    expect([a.category, a.quota, a.documents.some((d) => d.doc === "caste")]).toEqual(["OPEN", "INSTITUTE", false]);
    const nt = collegeApplicationSchema.parse(await seatOf(a.id, "NT_C", "NT_C", "WOMEN"));
    expect([nt.category, nt.quota, nt.socialCategory, nt.seatKind, nt.seatShare, nt.documents.some((d) => d.doc === "caste" && d.required)]).toEqual(["VJNT", "INSTITUTE", "NT_C", "NT_C", "WOMEN", true]);
    expect((await seatOf(a.id, "NT_C", "MANAGEMENT")).category).toBe("MANAGEMENT");
    const back = await seatOf(a.id, "GENERAL", "OPEN");
    expect([back.category, back.documents.some((d) => d.doc === "caste")]).toEqual(["OPEN", false]);
    // The log says that they changed and never to what.
    const rows = await db.auditLog.findMany({ where: { schoolId: ids.college!, targetId: a.id, action: "college.admissions.seat" }, select: { meta: true } });
    expect(rows.map((x) => x.meta)).toEqual(["{}", "{}", "{}"]);
  });

  it("the seat's own door answers the office, refuses the accounts desk and an unfinished body", async () => {
    // Read here and not at the top: the code before this change has no such door, and its other cases are to run.
    const { POST } = await import("@/app/api/v1/college/admissions/applications/[applicationId]/seat/route");
    const id = await application(ids.typed!, { status: "APPLIED" });
    const post = async (role: "ADMIN" | "ACCOUNTS", body: unknown) => {
      await signIn(role);
      const answer = await POST(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ applicationId: id }) });
      __resetCookies();
      return answer;
    };
    const facts = { socialCategory: "SEBC", seatKind: "OPEN", seatShare: null };
    expect((await post("ACCOUNTS", facts)).status).toBe(403);
    expect((await post("ADMIN", { socialCategory: "SEBC" })).status).toBe(422);
    expect((await post("ADMIN", facts)).status).toBe(200);
    expect(await db.collegeApplication.findUniqueOrThrow({ where: { id } })).toMatchObject({ category: "OBC", socialCategory: "SEBC", seatKind: "OPEN" });
  });

  it("a reserved student on an open seat is offered at their own group's fee; only a management seat sets its own", async () => {
    const r = await round("ownfee", { intakeYear: 2036 });
    const make = (seatKind: SeatKind) => admissions.createApplication(admin(), { roundId: r, programmeId: ids.bcom!, applicantName: `ZZ Gap ${seatKind}`, socialCategory: "SC", seatKind });
    expect([(await make("OPEN")).category, (await make("SC")).category, (await make("MANAGEMENT")).category]).toEqual(["SC", "SC", "MANAGEMENT"]);
  });

  it("once the fee is asked a corrected seat leaves the fee; an admitted or a cancelled applicant's seat is not changed here", async () => {
    const id = await application(ids.typed!, { category: "OBC", socialCategory: "OBC", seatKind: "OBC", admissionFeePaise: 4_500_000 });
    const a = await seatOf(id, "GENERAL", "OPEN");
    expect([a.category, a.admissionFeePaise, a.socialCategory, a.seatKind]).toEqual(["OBC", 4_500_000, "GENERAL", "OPEN"]);
    expect(await refusal(seatOf(await application(ids.typed!, { status: "ADMITTED" }), "OBC", "OBC"))).toBe("collegeOffice.refuseSeatAdmitted");
    expect(await refusal(seatOf(await application(ids.typed!, { status: "CANCELLED" }), "OBC", "OBC"))).toBe("collegeOffice.refuseStep");
  });

  it("a fee asked while the category is being corrected keeps the group it was asked for", async () => {
    const id = await application(await round("twodesks", { intakeYear: 2036 }), { status: "SCRUTINY", category: "SC", socialCategory: "SC", seatKind: "OPEN" });
    let correction: Promise<string> | undefined;
    // The offer's own write, not yet committed when the correction reads the application, and committed while it waits to write.
    await db.$transaction(async (tx) => {
      await tx.collegeApplication.update({ where: { id }, data: { status: "FEE_DUE", admissionFeePaise: 4_500_000 } });
      correction = refusal(seatOf(id, "GENERAL", "OPEN"));
      await new Promise((done) => setTimeout(done, 1500));
    }, { timeout: 15_000 });
    expect(await correction).toBe("collegeOffice.refuseStep");
    expect(await db.collegeApplication.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "FEE_DUE", category: "SC", socialCategory: "SC", admissionFeePaise: 4_500_000 });
  });

  it("Maharashtra's own categories are refused to a college of another State, and with no State the form asks for it", async () => {
    const id = await application(ids.typed!, { status: "APPLIED" });
    try {
      await db.school.update({ where: { id: ids.college! }, data: { region: "Karnataka" } });
      expect(await refusal(seatOf(id, "SEBC", "OPEN"))).toBe("collegeOffice.refuseCategoryState");
      expect(await refusal(seatOf(id, "OBC", "OBC"))).toBe("went through");
      expect(await roundPage(ids.typed!)).not.toContain('<option value="SEBC"');
      await db.school.update({ where: { id: ids.college! }, data: { region: null } });
      expect(await roundPage(ids.typed!)).toContain(T("collegeOffice.stateFirst"));
      expect(await applicationPage(id)).toContain(T("collegeOffice.stateFirst"));
    } finally {
      await db.school.update({ where: { id: ids.college! }, data: { region: "Maharashtra" } });
    }
  });

  it("the assistant is never handed the category or the seat of an applicant", async () => {
    const id = await application(ids.typed!, { status: "APPLIED", category: "SC", socialCategory: "SC", seatKind: "SC", seatShare: "WOMEN" });
    const said = summariseDoor(await admissions.getApplication(admin(), id), { door: "/api/v1/college/admissions/applications/{applicationId}", hints: {} as never, question: "What is the category and seat of this applicant?", firstNumber: 1 }).text;
    expect(said).toContain("ZZ Gap typed");
    for (const word of ["ocial category", "ocialCategory", "eat kind", "eatKind", "eatShare", "WOMEN"]) expect(said).not.toContain(word);
  });
});

describe("ADMIT-09: gender, contact details and the category reach the record", () => {
  it("60 on the list, 36 men and 24 women: the records say 36 and 24 with nothing filled in later", async () => {
    const r = await round("sixtypeople", { intakeYear: 2037, kind: "CAP_1", programmeId: ids.bcom });
    const list = await allotted(r, Array.from({ length: 60 }, (_, i): [string, string, string] => [["M", "Male", "F", "Female", "M"][i % 5]!, "OPEN", "GOPENS"]));
    const members: string[] = [];
    for (const id of list) members.push((await admissions.admitStudent(admin(), id)).studentMembershipId);
    const genders = (await db.pupilRecord.findMany({ where: { studentMembershipId: { in: members } }, select: { gender: true } })).map((x) => x.gender);
    expect([genders.length, genders.filter((g) => g === "M").length, genders.filter((g) => g === "F").length]).toEqual([60, 36, 24]);
  }, 120_000);

  it("the student's own phone and email go to the record beside the parent's phone, and never to the account", async () => {
    const r = await round("contact", { intakeYear: 2038 });
    const html = await roundPage(r);
    for (const field of ["gender", "phone", "studentPhone", "email", "socialCategory", "seatKind", "seatShare"]) expect(html, field).toContain(`name="${field}"`);
    const fields = { roundId: r, programmeId: ids.bcom!, applicantName: "ZZ Gap Contact", socialCategory: "EWS", seatKind: "OPEN", seatShare: "DISABILITY", gender: "T", phone: "98765 43210", studentPhone: "+91 91234-56780", email: "ZZ.Contact@test.invalid", birthdateKey: "2006-05-20" };
    expect(await sent(actions.createApplicationAction, fields)).toMatchObject({ ok: true });
    const a = await db.collegeApplication.findFirstOrThrow({ where: { roundId: r, applicantName: "ZZ Gap Contact" } });
    await db.collegeApplication.update({ where: { id: a.id }, data: { status: "FEE_DUE" } });
    const { studentMembershipId } = await admissions.admitStudent(admin(), a.id);
    const record = await recordOf(studentMembershipId);
    expect([record.gender, record.guardianPhone, record.studentPhone, record.studentEmail, record.category, record.ews]).toEqual(["T", "+919876543210", "+919123456780", "zz.contact@test.invalid", "EWS", true]);
    // Whom the seat was set aside for is said of the seat and never of the person.
    expect(record.cwsnType).toBeNull();
    expect((await enrolmentOf(studentMembershipId)).seatShare).toBe("DISABILITY");
    const { user } = await db.membership.findUniqueOrThrow({ where: { id: studentMembershipId }, select: { user: { select: { email: true, phone: true } } } });
    expect([user.email!.endsWith("@test.invalid"), user.phone]).toEqual([false, null]);
    const register = (await admissions.admissionRegister(admin(), 2038, T)).csv;
    expect(register.split(/\r?\n/)[0]!.endsWith("Kind of seat,Set aside for")).toBe(true);
    expect(register).toContain(T("collegeOffice.socEWS"));
  });

  it("an application made before the two facts were asked takes the student's own phone at the admission, or is admitted as it is", async () => {
    const { studentMembershipId } = await admissions.admitStudent(admin(), await application(ids.contact!, { category: "SC", quota: "CAP" as AdmissionQuota }), { studentPhone: "9123456781" });
    expect((await recordOf(studentMembershipId)).studentPhone).toBe("+919123456781");
    expect(await enrolmentOf(studentMembershipId)).toMatchObject({ category: "SC", quota: "CAP", seatKind: null });
    expect((await recordOf(studentMembershipId)).category).toBeNull();
  });

  it("admission pressed twice is one student, one enrolment and no error", async () => {
    const id = await application(ids.contact!, { socialCategory: "GENERAL", seatKind: "OPEN" });
    const both = await Promise.all([admissions.admitStudent(admin(), id), admissions.admitStudent(admin(), id)]);
    const again = await admissions.admitStudent(admin(), id);
    expect(new Set([...both, again].map((x) => x.enrolmentId)).size).toBe(1);
    expect(await db.programmeEnrolment.count({ where: { studentMembershipId: again.studentMembershipId } })).toBe(1);
  });
});

describe("admission numbers: one student's, in the college or in the year", () => {
  const admitIn = async (roundId: string) => (await admissions.admitStudent(admin(), await application(roundId, { socialCategory: "GENERAL", seatKind: "OPEN" }))).studentMembershipId;

  it("a plain number that begins again each year is no repeat; the same number in one year, or one that says its year, is", async () => {
    const [y1, y2] = [await round("n41", { intakeYear: 2041 }), await round("n42", { intakeYear: 2042 })];
    const [a, b, c] = [await admitIn(y1), await admitIn(y2), await admitIn(y2)];
    await savePupilRecord(admin(), a, { admissionNumber: "17" });
    expect(await refusal(savePupilRecord(admin(), b, { admissionNumber: "17" }))).toBe("went through");
    expect(await admissions.repeatedAdmissionNumbers(admin())).toEqual([]);
    expect(await refusal(savePupilRecord(admin(), c, { admissionNumber: "17" }))).toBe("pupilRecord.refuseAdmissionNumberTaken");
    await savePupilRecord(admin(), a, { admissionNumber: "ZG/2041/5" });
    expect(await refusal(savePupilRecord(admin(), b, { admissionNumber: "ZG/2041/5" }))).toBe("pupilRecord.refuseAdmissionNumberTaken");
    await db.pupilRecord.update({ where: { studentMembershipId: c }, data: { admissionNumber: "17" } });
    expect((await admissions.repeatedAdmissionNumbers(admin())).map((g) => [g.admissionNumber, g.students.map((s) => s.studentMembershipId).sort()])).toEqual([["17", [b, c].sort()]]);
    await db.pupilRecord.update({ where: { studentMembershipId: c }, data: { admissionNumber: "18" } });
  });

  it("a number once given is not given again, though the office retypes the highest", async () => {
    const r = await round("n43", { intakeYear: 2043 });
    const [a, b] = [await admitIn(r), await admitIn(r)];
    expect([(await recordOf(a)).admissionNumber, (await recordOf(b)).admissionNumber]).toEqual(["2043/0001", "2043/0002"]);
    await savePupilRecord(admin(), b, { admissionNumber: "ZG-2" });
    const c = await admitIn(r);
    expect((await recordOf(c)).admissionNumber).toBe("2043/0003");
    // A number typed by hand and taken off again is passed over too, and does not carry the series away with it.
    await savePupilRecord(admin(), b, { admissionNumber: "2043/0004" });
    await savePupilRecord(admin(), b, { admissionNumber: "" });
    expect((await recordOf(await admitIn(r))).admissionNumber).toBe("2043/0005");
  });
});

describe("the papers of one application, at two desks", () => {
  it("two papers saved at the same moment are both kept", async () => {
    const r = await round("papers", { intakeYear: 2026 });
    const paper = { required: true, fileId: null, status: "PENDING", note: null };
    const id = await application(r, { status: "SCRUTINY", documentsJson: JSON.stringify({ caste: paper, income: paper, marksheets: paper }) });
    for (let i = 0; i < 6; i++) {
      await Promise.all((["caste", "income", "marksheets"] as const).map((doc) => admissions.setDocument(admin(), id, { doc, status: "REJECTED", note: `ZZ ${doc} ${i}` })));
      const docs = JSON.parse((await db.collegeApplication.findUniqueOrThrow({ where: { id }, select: { documentsJson: true } })).documentsJson);
      expect([docs.caste.note, docs.income.note, docs.marksheets.note]).toEqual([`ZZ caste ${i}`, `ZZ income ${i}`, `ZZ marksheets ${i}`]);
    }
  });

  it("the page says what the offer waits for, and keeps the form of the one paper it does not wait for once the offer is made", async () => {
    const paper = (status: string, required = true) => ({ required, fileId: status === "VERIFIED" ? "zz-scan" : null, status, note: null });
    const id = await application(await round("waits", { intakeYear: 2026 }), { status: "SCRUTINY", socialCategory: "GENERAL", seatKind: "OPEN", documentsJson: JSON.stringify({ domicile: paper("VERIFIED"), marksheets: paper("PENDING"), conduct: paper("PENDING", false) }) });
    const forms = (html: string) => ["domicile", "marksheets", "conduct"].filter((doc) => html.includes(`name="doc" value="${doc}"`));
    const before = await applicationPage(id);
    expect(before).toContain(T("collegeOffice.offerWaitsPapers", { papers: T("collegeOffice.doc_marksheets") }));
    expect(before).toContain(T("collegeOffice.refuseUndertaking"));
    expect(forms(before)).toEqual(["domicile", "marksheets", "conduct"]);
    await db.collegeApplication.update({ where: { id }, data: { antiRaggingStudentAt: new Date(), antiRaggingParentAt: new Date(), documentsJson: JSON.stringify({ domicile: paper("VERIFIED"), marksheets: paper("VERIFIED"), conduct: paper("PENDING", false) }) } });
    const ready = await applicationPage(id);
    for (const testId of ["offer-needs-papers", "offer-needs-undertaking", "offer-needs-seat"]) expect(ready).not.toContain(testId);
    await db.collegeApplication.update({ where: { id }, data: { status: "FEE_DUE" } });
    expect(forms(await applicationPage(id))).toEqual(["conduct"]);
    await db.collegeApplication.update({ where: { id }, data: { status: "CANCELLED" } });
    expect(forms(await applicationPage(id))).toEqual([]);
  });
});
