/**
 * What the reader who walked the money pages saw on 23 December 2026 (MON-1 to MON-26): the leaving, the deposits, the
 * concessions and the scholarships at the accounts desk, and what a student and a guardian read of their fees.
 *
 * A ZZ college and a ZZ school of this suite's own, removed by their ids.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { FORM_IDLE, type FormState } from "@/lib/form-state";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { addDaysToKey, formatDateKey, todayKey } from "@/lib/dates";
import { yearKeyOf } from "@/lib/college-office";
import { recordCounterPayment } from "@/lib/fees-payments";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { ToastProvider } from "@/components/ui/toast";
import { concessionAction, createClaimAction, decideConcessionAction, depositReturnAction, leaveAction, officeSettingsAction, updateClaimAction } from "@/app/(app)/accounts/actions";
import OfficeStudentsPage from "@/app/(app)/accounts/students/page";
import OfficeScholarshipsPage from "@/app/(app)/accounts/scholarships/page";
import FeeSettingsPage from "@/app/(app)/admin/fees/settings/page";
import DuesPage from "@/app/(app)/admin/fees/dues/page";
import ClaimsPage from "@/app/(app)/admin/fees/claims/page";
import FeesOverviewPage from "@/app/(app)/admin/fees/page";
import ParentFeesPage from "@/app/(app)/parent/fees/page";
import { LeavingOutcomeCard } from "@/app/(app)/parent/fees/leaving-outcome";
import ParentMoneyPage from "@/app/(app)/parent/money/page";
import { UpiFlow } from "@/app/(app)/parent/fees/upi-flow";
import StudentFeesPage from "@/app/(app)/student/fees/page";
import StudentMoneyPage from "@/app/(app)/student/money/page";
import StudentScholarshipsPage from "@/app/(app)/student/scholarships/page";
import FeeReceiptPage from "@/app/fees/receipts/[receiptId]/page";
import { POST as leavingPost } from "@/app/api/v1/accounts/leaving/[studentMembershipId]/route";

vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, back: () => undefined, prefetch: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const TZ = "Asia/Kolkata";
const STAMP = Date.now();
const TODAY = todayKey(TZ);
const D = (n: number) => addDaysToKey(TODAY, n);
const at = (key: string) => new Date(`${key}T00:00:00Z`);
const R = (rupees: number) => rupees * 100;
const YEAR_START = at(D(-150));
const schools: string[] = [];
const users: string[] = [];
const ids: Record<string, string> = {};

const wrap = (node: React.ReactNode) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const words = async (page: Promise<React.ReactElement>) => plain(wrap(await page));
const asks = (p: Record<string, string> = {}) => ({ searchParams: Promise.resolve(p) }) as never;
const formOf = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

async function as(who: string, role: string, school: string | null = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: school ? ids[school]! : null, role: role as never });
  return (await getSession())!;
}
async function person(who: string, role: string | null, school = "college", birthdate: Date | null = new Date("2004-01-01T00:00:00Z")): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Wmoney ${who}`, email: `zz-gap-wmoney-${who}-${STAMP}@test.invalid`, prefs: "{}", isTestFixture: true, birthdate, isMinor: false }, select: { id: true } })).id;
  users.push(ids[who]!);
  if (role) ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", ...(role === "STUDENT" ? { joinedAt: at("2024-06-15"), studentCode: `ZZWM${who}${STAMP}`.slice(0, 24) } : {}) }, select: { id: true } })).id;
}
const line = (head: string, rupees: number) => ({ headId: ids[head]!, code: head.toUpperCase().slice(0, 3), name: `ZZ ${head}`, grossPaise: R(rupees), concessionPaise: 0 });
async function owe(who: string, rupees: number, head = "tuition", school = "college", due = 5): Promise<string> {
  return (await db.feeDemand.create({ data: { schoolId: ids[school]!, studentMembershipId: ids[`${who}M`]!, academicYearId: ids[`${school}Year`]!, label: `ZZ ${head} fee`, dueDate: at(D(due)), grossPaise: R(rupees), netPaise: R(rupees), linesJson: JSON.stringify([line(head, rupees)]), status: "OPEN" }, select: { id: true } })).id;
}
const pay = async (who: string, rupees: number) => recordCounterPayment(await as("accounts", "ACCOUNTS"), { studentMembershipId: ids[`${who}M`]!, amountPaise: R(rupees), method: "CASH" });
async function enrol(who: string, category = "OPEN"): Promise<string> {
  return (await db.programmeEnrolment.create({ data: { schoolId: ids.college!, studentMembershipId: ids[`${who}M`]!, programmeId: ids.programme!, category, quota: "CAP", yearOfEntry: YEAR_START.getUTCFullYear(), status: "ACTIVE" }, select: { id: true } })).id;
}
const leave = async (who: string, leftOn: string, extra: Record<string, string> = {}): Promise<FormState> => {
  await as("admin", "ADMIN");
  return leaveAction(FORM_IDLE, formOf({ back: "/accounts/students", studentMembershipId: ids[`${who}M`]!, leftOn, reason: "GRADUATED", conduct: "GOOD", ...extra }));
};
const statusOf = async (enrolmentId: string) => (await db.programmeEnrolment.findUniqueOrThrow({ where: { id: enrolmentId }, select: { status: true } })).status;

async function place(key: string, kind: string): Promise<void> {
  ids[key] = (await db.school.create({ data: { name: `ZZ Gap wmoney ${key} ${STAMP}`, slug: `zz-gap-wmoney-${key}-${STAMP}`, code: `ZW${key.slice(0, 1).toUpperCase()}${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-wmoney-${key}-${STAMP}@test.invalid`, timezone: TZ, kind, isTestFixture: true, verifiedAt: new Date(), pupilFeeViewAge: 14 }, select: { id: true } })).id;
  schools.push(ids[key]!);
  ids[`${key}Year`] = (await db.academicYear.create({ data: { schoolId: ids[key]!, name: `ZZ now ${STAMP}`, startDate: YEAR_START, endDate: at(D(210)), isCurrent: true }, select: { id: true } })).id;
}

beforeAll(async () => {
  await place("college", "COLLEGE");
  await place("school", "SCHOOL");
  await db.schoolModule.createMany({ data: ["ACADEMICS", "SCHOLARSHIPS"].map((module) => ({ schoolId: ids.college!, module })) });
  for (const [who, role, school] of [["admin", "ADMIN", "college"], ["accounts", "ACCOUNTS", "college"], ["principal", "PRINCIPAL", "college"], ["head", "ADMIN", "school"]] as const) await person(who, role, school);
  ids.department = (await db.department.create({ data: { schoolId: ids.college!, code: "GEN", name: "ZZ Wmoney Department" }, select: { id: true } })).id;
  ids.programme = (await db.programme.create({ data: { schoolId: ids.college!, departmentId: ids.department, code: "ZZBE", name: "ZZ Wmoney BE", level: "UG", durationYears: 4, intake: 60, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } })).id;
  for (const [key, kind] of [["tuition", "TUITION"], ["deposit", "CAUTION_DEPOSIT"]] as const) ids[key] = (await db.feeHead.create({ data: { schoolId: ids.college!, name: `ZZ ${key}`, code: key.toUpperCase().slice(0, 6), kind }, select: { id: true } })).id;
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (schools.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("MON-1, MON-4: the leaving at the accounts desk", () => {
  it("a day after the college's today is refused at its box, in the form and in the door, and nothing of the student changes", async () => {
    await person("simran", "STUDENT");
    const enrolment = await enrol("simran");
    const refused = await leave("simran", D(1));
    expect(refused).toMatchObject({ ok: false, field: "leftOn", message: t("collegeOffice.refuseLeavingFuture") });
    expect(refused.values).toMatchObject({ leftOn: D(1), reason: "GRADUATED" });
    await as("admin", "ADMIN");
    const res = await leavingPost(new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ leftOn: D(362), reason: "GRADUATED" }) }), { params: Promise.resolve({ studentMembershipId: ids.simranM! }) });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ issues: { leftOn: t("collegeOffice.refuseLeavingFuture") } });
    expect(await statusOf(enrolment)).toBe("ACTIVE");
    expect(await db.membership.findUniqueOrThrow({ where: { id: ids.simranM! }, select: { leftAt: true, status: true } })).toEqual({ leftAt: null, status: "ACTIVE" });
    expect(await db.noDuesClearance.findFirst({ where: { studentMembershipId: ids.simranM!, cautionReturnPaise: { not: null } } })).toBeNull();
  });

  it("the college's own today is taken, and the answer tells the office how much deposit to give back", async () => {
    await person("rohan", "STUDENT");
    await enrol("rohan");
    await owe("rohan", 5_000, "deposit");
    await pay("rohan", 5_000);
    expect(await leave("rohan", TODAY)).toMatchObject({ ok: true, message: "The leaving is recorded; ₹5,000 of caution deposit is to be returned." });
  });
});

describe("MON-2, MON-20: the deposit given back", () => {
  const giveBack = async (who: string, paidOn: string): Promise<FormState> => {
    await as("accounts", "ACCOUNTS");
    return depositReturnAction(FORM_IDLE, formOf({ back: "/accounts/deposits", studentMembershipId: ids[`${who}M`]!, paidOn, reference: "ZZNEFT1" }));
  };
  it("a day after today is refused in words that say so; a day before the leaving is taken, and the answer says what was recorded", async () => {
    await person("deposit1", "STUDENT");
    await owe("deposit1", 5_000, "deposit");
    await pay("deposit1", 5_000);
    expect((await leave("deposit1", D(-3))).ok).toBe(true);
    expect(await giveBack("deposit1", D(1))).toMatchObject({ ok: false, field: "paidOn", message: "The day cannot be after today." });
    expect(await giveBack("deposit1", D(-10))).toMatchObject({ ok: true, message: "The return of ₹5,000 is recorded." });
  });
});

describe("MON-3, MON-25: concessions", () => {
  it("250 % is refused under the box it was typed in, and so is a sum larger than can be kept", async () => {
    await person("conc", "STUDENT");
    await enrol("conc");
    await owe("conc", 40_000);
    await as("accounts", "ACCOUNTS");
    const ask = (kind: string, value: string) => concessionAction(FORM_IDLE, formOf({ back: "/accounts/concessions", studentMembershipId: ids.concM!, headId: "", kind, value, reason: "ZZ merit", authority: "ZZ principal" }));
    expect(await ask("PERCENT", "250")).toMatchObject({ ok: false, field: "value", message: "A percentage between 0 and 100." });
    expect(await ask("AMOUNT", "99999999")).toMatchObject({ ok: false, field: "value", message: t("collegeOffice.refuseAmountOver") });
    expect(await db.feeConcession.count({ where: { studentMembershipId: ids.concM! } })).toBe(0);
  });

  it("a limit larger than can be kept is refused at its box, and the largest one is taken", async () => {
    await as("admin", "ADMIN");
    const limit = (value: string) => officeSettingsAction(FORM_IDLE, formOf({ back: "/accounts/structures", limit: value }));
    expect(await limit("99999999")).toMatchObject({ ok: false, field: "limit", message: t("collegeOffice.refuseAmountOver") });
    expect(await limit("20000000")).toMatchObject({ ok: true });
    expect(await limit("5000")).toMatchObject({ ok: true });
  });

  it("the principal's Refuse answers with what was decided", async () => {
    const waiting = await db.feeConcession.create({ data: { schoolId: ids.college!, studentMembershipId: ids.concM!, academicYearId: ids.collegeYear!, kind: "AMOUNT", value: R(30_000), reason: "ZZ hardship", grantedByUserId: ids.accounts!, authority: "ZZ trust", approvalStatus: "PENDING" }, select: { id: true } });
    await as("principal", "PRINCIPAL");
    expect(await decideConcessionAction(FORM_IDLE, formOf({ back: "/accounts/concessions", concessionId: waiting.id, approve: "0" }))).toMatchObject({ ok: true, message: t("collegeOffice.concessionRefused") });
  });
});

describe("MON-5, MON-18, MON-22: scholarships at the accounts desk", () => {
  it("99999999 typed as what is expected is refused under its box with the largest sum, and the claim stays as it was", async () => {
    await person("anushka", "STUDENT");
    await enrol("anushka", "SC");
    const claim = await db.scholarshipClaim.create({ data: { schoolId: ids.college!, studentMembershipId: ids.anushkaM!, scheme: "GOI_POST_MATRIC_SC", academicYear: yearKeyOf(YEAR_START), expectedPaise: R(40_000), status: "APPLIED" }, select: { id: true } });
    await as("accounts", "ACCOUNTS");
    const step = (fields: Record<string, string>) => updateClaimAction(FORM_IDLE, formOf({ back: "/accounts/scholarships", claimId: claim.id, ...fields }));
    const said = "The largest amount that can be recorded is ₹2,00,00,000.";
    expect(await step({ action: "EXPECTED", expected: "99999999" })).toMatchObject({ ok: false, field: "expected", message: said });
    expect(await step({ action: "SANCTION", amount: "99999999", on: TODAY })).toMatchObject({ ok: false, field: "amount", message: said });
    expect(await createClaimAction(FORM_IDLE, formOf({ back: "/accounts/scholarships", studentMembershipId: ids.anushkaM!, scheme: "OTHER", expected: "99999999" }))).toMatchObject({ ok: false, field: "expected", message: said });
    expect(await db.scholarshipClaim.findMany({ where: { studentMembershipId: ids.anushkaM! }, select: { expectedPaise: true, status: true } })).toEqual([{ expectedPaise: R(40_000), status: "APPLIED" }]);
  });

  it("for a student no scheme is open to there is a sentence and no empty table, and the source's day is written as a day", async () => {
    await person("neha", "STUDENT");
    // An income over every scheme's limit closes the two that ask no category.
    await db.pupilRecord.create({ data: { schoolId: ids.college!, studentMembershipId: ids.nehaM!, annualIncome: 1_500_000 } });
    await as("accounts", "ACCOUNTS");
    const none = wrap(await OfficeScholarshipsPage(asks({ student: ids.nehaM! })));
    expect(plain(none)).toContain(t("collegeOffice.schemesNoCategory"));
    expect(none).not.toContain('data-testid="schemes-for-student"');
    expect(plain(none)).toContain(`"MahaDBT portal scholarship schemes, college based", ${formatDateKey("2026-04-07", { day: "numeric", month: "short", year: "numeric" }, "en")}.`);
    await db.pupilRecord.create({ data: { schoolId: ids.college!, studentMembershipId: ids.anushkaM!, category: "SC" } });
    await as("accounts", "ACCOUNTS");
    expect(wrap(await OfficeScholarshipsPage(asks({ student: ids.anushkaM! })))).toContain('data-testid="schemes-for-student"');
  });
});

describe("MON-8, MON-9, MON-11, MON-19: whose money it is, and how it is paid", () => {
  it("a student with only a fee group on record is not told that it is their category", async () => {
    await person("obc", "STUDENT");
    await enrol("obc", "OBC");
    await as("obc", "STUDENT");
    const page = await words(StudentScholarshipsPage(asks()));
    expect(page).toContain("The office has not recorded your category. Your fee group is OBC.");
    expect(page).not.toContain("Your category: OBC");
  });

  it("the student and the guardian are sent to the gateway or UPI only where the college has one; the guardian's page names the child and the college", async () => {
    await person("ishita", "STUDENT");
    await owe("ishita", 12_000);
    await person("ishitaParent", null);
    const g = await db.guardianship.create({ data: { parentUserId: ids.ishitaParent!, studentMembershipId: ids.ishitaM!, studentSchoolId: ids.college!, status: "ACTIVE", consentSharingAt: new Date(), consentNotificationsAt: new Date() }, select: { id: true } });
    await db.studentConsent.create({ data: { schoolId: ids.college!, studentMembershipId: ids.ishitaM!, guardianshipId: g.id, grant: "MONEY" } });
    const mine = async () => (await as("ishita", "STUDENT"), words(StudentMoneyPage()));
    const theirs = async () => (await as("ishitaParent", "PARENT", null), words(ParentMoneyPage(asks())));
    const counter = "Pay at the college's counter.";
    for (const page of [await mine(), await theirs()]) {
      expect(page).toContain(counter);
      expect(page).not.toContain("gateway or UPI");
    }
    const parent = await theirs();
    expect(parent).toContain(`ZZ Wmoney ishita at ZZ Gap wmoney college ${STAMP}`);
    for (const own of ["My money", "your scholarship", "you paid", "You owe"]) expect(parent).not.toContain(own);
    expect(parent).toContain("Still owed");
    expect(await mine()).toContain("You owe");
    await db.school.update({ where: { id: ids.college! }, data: { feeUpiId: "zzwmoney@upi", feeUpiPayee: "ZZ Wmoney College" } });
    for (const page of [await mine(), await theirs()]) expect(page).toContain(t("collegeOffice.moneyHowToPay"));
  });

  it("the clerk's page about a student is headed for the office", async () => {
    await as("accounts", "ACCOUNTS");
    const page = await words(OfficeStudentsPage(asks({ student: ids.ishitaM! })));
    expect(page).toContain("Still owed");
    expect(page).not.toContain("You owe");
  });
});

describe("MON-10: a college's fee pages speak of a college and students, a school's as before", () => {
  it("the student's, the guardian's and the office's pages at the college name no school and no pupil", async () => {
    await person("minor", "STUDENT", "college", at(`${Number(TODAY.slice(0, 4)) - 13}-01-01`));
    await as("minor", "STUDENT");
    expect(await words(StudentFeesPage({}))).toContain("Your college shows fees to students from the age of 14.");
    const { receiptId } = await pay("ishita", 2_000);
    const pages: [string, string][] = [];
    await as("ishita", "STUDENT");
    pages.push(["student/fees", await words(StudentFeesPage({}))], ["receipt", await words(FeeReceiptPage({ params: Promise.resolve({ receiptId: receiptId! }) }))]);
    await as("ishitaParent", "PARENT", null);
    pages.push(["parent/fees", await words(ParentFeesPage(asks()))]);
    await as("accounts", "ACCOUNTS");
    pages.push(["dues", await words(DuesPage(asks()))], ["settings", await words(FeeSettingsPage())], ["claims", await words(ClaimsPage())], ["overview", await words(FeesOverviewPage())]);
    pages.push(["upi", plain(wrap(React.createElement(UpiFlow, { studentMembershipId: "zz", demandIds: ["zz"], college: true, onClose: () => undefined })))]);
    for (const [name, page] of pages) expect([name, /[^.]*\b([Ss]chool|[Pp]upil)s?\b[^.]*/.exec(page)?.[0] ?? null]).toEqual([name, null]);
  });

  it("the guardian's card after a leaving names the college at a college and the school at a school", async () => {
    const outcome = { studentMembershipId: "zz", studentName: "ZZ Asha", leftOnKey: TODAY, cancelledByDeparture: [], settlement: null };
    const card = async (college: boolean) => words(LeavingOutcomeCard({ outcome, college }));
    expect(await card(true)).toContain("What the college cancelled when ZZ Asha left");
    expect(await card(false)).toContain("What the school cancelled when ZZ Asha left");
  });

  it("a school's sentences stand word for word", async () => {
    await db.school.update({ where: { id: ids.school! }, data: { feeUpiId: "zzwschool@upi", feeUpiPayee: "ZZ Wmoney School" } });
    await person("child", "STUDENT", "school", at(`${Number(TODAY.slice(0, 4)) - 10}-01-01`));
    await as("child", "STUDENT", "school");
    expect(await words(StudentFeesPage({}))).toContain("Your school shows fees to pupils from age 14.");
    await as("head", "ADMIN", "school");
    const settings = await words(FeeSettingsPage());
    for (const key of ["fees.settingsIntro", "fees.gatewayIntro", "fees.pupilViewTitle", "fees.pupilViewAge", "fees.pupilViewAgeHint"] as const) expect(settings).toContain(t(key));
    expect(await words(DuesPage(asks()))).toContain(t("fees.duesIntro"));
    expect(await words(ClaimsPage())).toContain(t("fees.claimsIntro"));
    expect(plain(wrap(React.createElement(UpiFlow, { studentMembershipId: "zz", demandIds: ["zz"], onClose: () => undefined })))).toContain(t("fees.upiFlowIntro"));
  });
});

describe("MON-24: on a phone each instalment is a block of its own", () => {
  it.each([
    ["student/fees", () => StudentFeesPage({}), "STUDENT", "ishita", "Outstanding"],
    ["student/money", () => StudentMoneyPage(), "STUDENT", "ishita", "You owe"],
    ["parent/fees", () => ParentFeesPage(asks()), "PARENT", "ishitaParent", "Outstanding"],
    ["parent/money", () => ParentMoneyPage(asks()), "PARENT", "ishitaParent", "Still owed"],
  ] as const)("%s: what is owed comes before the other figures", async (_, page, role, who, owed) => {
    await as(who, role, role === "PARENT" ? null : "college");
    const html = wrap(await page());
    const list = /<ul[^>]*data-testid="fee-instalments"[^>]*>(.*?)<\/ul>/s.exec(html)?.[1];
    const text = plain(list ?? "");
    expect(text).toContain("ZZ tuition fee");
    expect(text).toContain("₹10,000");
    expect(text.indexOf(owed)).toBeGreaterThan(-1);
    expect(text.indexOf(owed)).toBeLessThan(text.indexOf("Paid"));
  });
});
