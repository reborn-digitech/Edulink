/**
 * ONE SPLIT OF EVERY RUPEE, AND WHAT A REFUND, A WAIVER AND AN OLD COPY LEAVE (29 December 2026): the page of the
 * university's dues, the income sheet, the finance table and the file for Tally say the same of the university's money
 * after a seat given up, a concession given in the middle of a term and a balance let go; a payment noted with a mistyped
 * year is refused; a line of the library's register completed later gets no day of withdrawal of its own; and a person's
 * own copy of their data holds their seats and the e-resources they were given, a member of staff's too.
 *
 * A scratch ZZ college and a ZZ school of this suite's own, removed by id in afterAll. The clock starts on 10 October 2026.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { accountsOverview, financeTable } from "@/lib/accounts";
import { grantCollegeConcession } from "@/lib/college-fees";
import { recordRefund } from "@/lib/college-admissions";
import { recordCounterPayment, requestRefund } from "@/lib/fees-payments";
import { regenerateDemands } from "@/lib/fees";
import { updateCopy } from "@/lib/library";
import { personExport } from "@/lib/person-export";
import { tallyReceipts } from "@/lib/tally-export";
import { noteRemittance, universityDues } from "@/lib/university-dues";
import { staffDataCopySchema } from "@edulink/contracts";
import { ToastProvider } from "@/components/ui/toast";
import { translator } from "@/lib/i18n/dictionary";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (real) => ({ ...(await real<typeof import("next/navigation")>()), useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const STAMP = process.hrtime.bigint().toString(36);
const NOW = new Date("2026-10-10T06:00:00Z");
const TODAY = "2026-10-10";
const MAIL = (who: string) => `zz-gapmend3-${who.toLowerCase()}-${STAMP}@test.invalid`;
const R = (rupees: number) => rupees * 100;
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  const session = await getSession();
  if (!session?.membershipId) throw new Error(`no session for ${who} as ${role}`);
  return session;
}
const desk = () => as("accounts", "ACCOUNTS");
/** Each step a minute after the one before, as at a counter. */
const later = () => vi.setSystemTime(Date.now() + 60_000);

async function person(who: string, role: string, school = "college"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Mend Money ${who}`, email: MAIL(who), prefs: "{}", isMinor: false, birthdate: new Date("2004-01-01T00:00:00Z") }, select: { id: true } })).id;
  users.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", joinedAt: new Date("2026-06-15T00:00:00Z"), ...(role === "STUDENT" ? { studentCode: `ZM${who}${STAMP}`.slice(0, 24) } : {}) }, select: { id: true } })).id;
}
/** A student with one term of these heads, asked as a published structure asks it. */
async function owe(who: string, heads: Record<string, number>, school = "college"): Promise<string> {
  await person(who, "STUDENT", school);
  const schoolId = ids[school]!;
  const academicYearId = ids[school === "college" ? "y26" : "s26"]!;
  const structure = await db.feeStructure.create({ data: { schoolId, academicYearId, name: `ZZ ${who} fee`, publishedAt: NOW }, select: { id: true } });
  const term = await db.feeInstalment.create({ data: { schoolId, structureId: structure.id, label: "ZZ Year fee", dueDate: new Date("2026-07-15T00:00:00Z") }, select: { id: true } });
  for (const [head, rupees] of Object.entries(heads)) await db.feeLine.create({ data: { schoolId, instalmentId: term.id, headId: ids[head]!, amountPaise: R(rupees) } });
  await db.studentFeePlan.create({ data: { schoolId, studentMembershipId: ids[`${who}M`]!, structureId: structure.id, academicYearId } });
  await db.$transaction((tx) => regenerateDemands(tx as never, schoolId, ids[`${who}M`]!, academicYearId));
  return (await db.feeDemand.findFirstOrThrow({ where: { studentMembershipId: ids[`${who}M`]! }, select: { id: true } })).id;
}
async function pay(who: string, rupees: number, by = desk): Promise<string> {
  later();
  return (await recordCounterPayment(await by(), { studentMembershipId: ids[`${who}M`]!, amountPaise: R(rupees), method: "CASH", reference: null })).paymentId;
}
/** What each receipt of a student printed for a head, the oldest first, in rupees. */
async function printed(who: string, head: string): Promise<number[]> {
  const rows = await db.feePayment.findMany({ where: { studentMembershipId: ids[`${who}M`]!, receipt: { isNot: null } }, orderBy: { paidAt: "asc" }, select: { receipt: { select: { snapshotJson: true } } } });
  return rows.map((r) => (JSON.parse(r.receipt!.snapshotJson) as { lines: { head: string; amountPaise: number }[] }).lines.filter((l) => l.head === `ZZ ${head}`).reduce((s, l) => s + l.amountPaise, 0) / 100);
}
/**
 * The university's money as each place tells it, in rupees: collected so far, and what the college's own books hold beside it.
 * The file for Tally is the year's: the database writes a receipt's day by its own clock.
 */
async function books() {
  const ctx = await desk();
  const [page, overview, table, file] = [(await universityDues(ctx, ids.y26!)).heads.find((h) => h.headId === ids.uni)!, await accountsOverview(ctx), (await financeTable(ids.college!)).years.find((y) => y.academicYear === "2026-27")!, (await tallyReceipts(ctx, "2026-06-01", "2027-05-31", "CSV")).content];
  const inTally = file.trim().split("\r\n").slice(1).map((l) => l.split(",")).filter((c) => c[3] === "University dues - ZZ uni").reduce((s, c) => s + Number(c[5] || 0) - Number(c[4] || 0), 0);
  const ie = overview.incomeExpense;
  const r = (paise: number) => paise / 100;
  return { page: r(page.collectedPaise), sheet: r(ie.universityCollectedPaise), table: r(table.universityCollectedPaise), tally: Math.round(inTally * 100) / 100 + r(page.paidOnPaise), fees: r(ie.feesCollectedPaise), asked: r(page.askedPaise), students: page.students, inFees: r(overview.universityInFees.demandedPaise), demanded: r(table.feesDemandedPaise) };
}
type Books = Awaited<ReturnType<typeof books>>;
const since = (was: Books, now: Books) => Object.fromEntries(Object.entries(now).map(([k, v]) => [k, Math.round((v - was[k as keyof Books]) * 100) / 100])) as Books;
const same = (uni: number) => ({ page: uni, sheet: uni, table: uni, tally: uni });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  for (const [key, kind] of [["college", "COLLEGE"], ["school", "SCHOOL"]] as const) {
    ids[key] = (await db.school.create({ data: { name: `ZZ Gap mend3 ${key} ${STAMP}`, slug: `zz-gap-mend3-money-${key}-${STAMP}`, code: `ZM${key.slice(0, 1).toUpperCase()}${STAMP}`, contactEmail: MAIL(key), timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } })).id;
    schools.push(ids[key]!);
  }
  await db.schoolModule.createMany({ data: ["ACADEMICS", "SCHOLARSHIPS", "ADMISSIONS", "LIBRARY", "IQAC", "INVENTORY"].map((module) => ({ schoolId: ids.college!, module })) });
  // The desk may grant these concessions on its own word.
  await db.collegeOfficeSettings.create({ data: { schoolId: ids.college!, concessionLimitPaise: R(100_000) } });
  for (const [key, of] of [["y26", "college"], ["s26", "school"]] as const) ids[key] = (await db.academicYear.create({ data: { schoolId: ids[of]!, name: "2026–27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
  for (const [key, kind, of] of [["tuition", "TUITION", "college"], ["deposit", "CAUTION_DEPOSIT", "college"], ["uni", "UNIVERSITY", "college"], ["lessons", "TUITION", "school"], ["board", "OTHER", "school"], ["books", "OTHER", "school"]] as const)
    ids[key] = (await db.feeHead.create({ data: { schoolId: ids[of]!, name: `ZZ ${key}`, code: key.toUpperCase().slice(0, 6), kind }, select: { id: true } })).id;
  const dept = (await db.department.create({ data: { schoolId: ids.college!, name: "ZZ Computing", code: "ZZC" }, select: { id: true } })).id;
  ids.programme = (await db.programme.create({ data: { schoolId: ids.college!, departmentId: dept, code: "ZZBT", name: "ZZ Programme", level: "UG", durationYears: 4, regulator: "AICTE" }, select: { id: true } })).id;
  ids.round = (await db.admissionRound.create({ data: { schoolId: ids.college!, programmeId: ids.programme, intakeYear: 2026, kind: "MERIT", name: "ZZ round", opensAt: new Date("2026-05-01T00:00:00Z"), closesAt: new Date("2026-08-31T00:00:00Z") }, select: { id: true } })).id;
  await person("accounts", "ACCOUNTS");
  await person("office", "ADMIN");
  await person("librarian", "LIBRARIAN");
  await person("teacher", "FACULTY");
  await person("schooloffice", "ADMIN", "school");
});

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  await db.rateLimit.deleteMany({ where: { bucket: { in: users.map((id) => `family-export:${id}`) } } });
  await db.session.deleteMany({ where: { userId: { in: users } } });
  await db.notification.deleteMany({ where: { userId: { in: users } } });
  await db.auditLog.deleteMany({ where: { OR: [{ schoolId: { in: schools } }, { actorUserId: { in: users } }] } });
  await db.school.deleteMany({ where: { id: { in: schools } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("money2: a seat given up keeps the university's share of what is not given back", () => {
  let n = 0;
  /** Rs 1,25,000 (tuition 1,00,000, the university's 20,000, a deposit of 5,000) paid in two parts, the seat cancelled and `back` returned. */
  async function givenUp(who: string, back: number): Promise<Books> {
    const was = await books();
    await owe(who, { tuition: 100_000, uni: 20_000, deposit: 5_000 });
    await pay(who, 62_500);
    await pay(who, 62_500);
    expect(since(was, await books())).toMatchObject({ ...same(20_000), fees: 100_000 });
    await giveUp(who, back, 125_000);
    return since(was, await books());
  }
  /** The seat of a student who paid `paid` is cancelled and `back` is returned by the bank. */
  async function giveUp(who: string, back: number, paid: number): Promise<void> {
    n += 1;
    const seat = await db.collegeApplication.create({ data: { schoolId: ids.college!, roundId: ids.round!, programmeId: ids.programme!, number: n, applicantName: `ZZ Mend Money ${who}`, category: "OPEN", quota: "INSTITUTE", status: "CANCELLED", cancelledAt: new Date(), refundPaise: R(back), admittedMembershipId: ids[`${who}M`]!, admissionFeePaise: R(paid), admissionFeePaidAt: NOW } as never, select: { id: true } });
    later();
    await recordRefund(await desk(), seat.id, `ZZBANK${n}`);
  }

  it("only the deposit returned: the whole fee is kept, and so the whole of the university's part", async () => {
    expect(await givenUp("keeper", 5_000)).toMatchObject({ ...same(20_000), fees: 100_000 });
    const before = await books();
    await noteRemittance(await desk(), { academicYearId: ids.y26!, headId: ids.uni!, amountPaise: R(20_000), paidOn: TODAY, reference: "ZZNEFT1" });
    const row = (await universityDues(await desk())).heads.find((h) => h.headId === ids.uni)!;
    expect(row).toMatchObject({ paidOnPaise: R(20_000), leftPaise: R(before.page - 20_000), aheadPaise: 0 });
  });

  it("half of the fee returned with the deposit: half of the university's part stays", async () => {
    expect(await givenUp("halver", 65_000)).toMatchObject({ ...same(10_000), fees: 50_000 });
  });

  it("everything returned: nothing stays", async () => {
    expect(await givenUp("leaver", 125_000)).toMatchObject({ ...same(0), fees: 0 });
  });

  it("the deposit returned out of the very payment that brought the university's fee, a term of its own: that payment is wholly given back, and the fee stays in every book", async () => {
    const was = await books();
    await person("apart", "STUDENT");
    const [schoolId, academicYearId, studentMembershipId] = [ids.college!, ids.y26!, ids.apartM!];
    const structure = await db.feeStructure.create({ data: { schoolId, academicYearId, name: "ZZ apart fee", publishedAt: NOW }, select: { id: true } });
    for (const [n, heads] of [{ tuition: 100_000, deposit: 5_000 }, { uni: 5_000 }].entries()) {
      const term = await db.feeInstalment.create({ data: { schoolId, structureId: structure.id, sortOrder: n, label: `ZZ Term ${n + 1}`, dueDate: new Date(`2026-0${7 + n}-15T00:00:00Z`) }, select: { id: true } });
      for (const [head, rupees] of Object.entries(heads)) await db.feeLine.create({ data: { schoolId, instalmentId: term.id, headId: ids[head]!, amountPaise: R(rupees) } });
    }
    await db.studentFeePlan.create({ data: { schoolId, studentMembershipId, structureId: structure.id, academicYearId } });
    await db.$transaction((tx) => regenerateDemands(tx as never, schoolId, studentMembershipId, academicYearId));
    await pay("apart", 105_000);
    await pay("apart", 5_000);
    await giveUp("apart", 5_000, 110_000);
    expect(await db.feePayment.findMany({ where: { studentMembershipId }, orderBy: { paidAt: "asc" }, select: { status: true } })).toEqual([{ status: "PAID" }, { status: "REFUNDED" }]);
    expect(since(was, await books())).toMatchObject({ ...same(5_000), fees: 100_000 });
  });
});

describe("money3: each rupee has one split, the receipt's", () => {
  it("a term paid in part, a concession, the rest paid: page, sheet, table, receipts and Tally agree after each step", async () => {
    const was = await books();
    const step = async () => ({ ...since(was, await books()), printed: (await printed("payer", "uni")).reduce((a, b) => a + b, 0) });
    await owe("payer", { tuition: 100_000, uni: 20_000 });
    await pay("payer", 60_000);
    expect(await step()).toMatchObject({ ...same(10_000), printed: 10_000, fees: 50_000 });
    later();
    await grantCollegeConcession(await desk(), { studentMembershipId: ids.payerM!, headId: ids.tuition!, kind: "AMOUNT", value: R(50_000), reason: "ZZ hardship", authority: "ZZ Governing body" });
    await db.feeConcession.findFirstOrThrow({ where: { studentMembershipId: ids.payerM!, approvalStatus: "APPROVED" } });
    expect(await step()).toMatchObject({ ...same(10_000), printed: 10_000, fees: 50_000, asked: 20_000 });
    await pay("payer", 10_000);
    expect(await step()).toMatchObject({ ...same(20_000), printed: 20_000, fees: 50_000 });
    // Head by head the receipts add up to what the term asks.
    expect([await printed("payer", "tuition"), await printed("payer", "uni")]).toEqual([[50_000, 0], [10_000, 10_000]]);
    expect(await db.feeDemand.findFirstOrThrow({ where: { studentMembershipId: ids.payerM! } })).toMatchObject({ status: "PAID", paidPaise: R(70_000), netPaise: R(70_000) });
  });

  it("paid in full before the concession, and the concession given back in cash: the university keeps its whole part", async () => {
    const was = await books();
    await owe("early", { tuition: 100_000, uni: 20_000 });
    const paymentId = await pay("early", 120_000);
    later();
    await grantCollegeConcession(await desk(), { studentMembershipId: ids.earlyM!, headId: ids.tuition!, kind: "AMOUNT", value: R(50_000), reason: "ZZ hardship", authority: "ZZ Governing body" });
    expect(since(was, await books())).toMatchObject(same(20_000));
    later();
    await requestRefund(await desk(), { paymentId, amountPaise: R(50_000), reason: "ZZ the concession" });
    expect(since(was, await books())).toMatchObject({ ...same(20_000), fees: 50_000 });
  });

  it("with no concession in between nothing changes: a college's and a school's part payments are shared over the term as before", async () => {
    const was = await books();
    await owe("plain", { tuition: 1_000, uni: 333 });
    await owe("pupil", { lessons: 1_000, board: 333, books: 100 }, "school");
    const office = () => as("schooloffice", "ADMIN", "school");
    for (const rupees of [500, 100]) {
      await pay("plain", rupees);
      await pay("pupil", rupees, office);
    }
    expect(await printed("plain", "uni")).toEqual([124.91, 24.98]);
    // The books work this term out without reading its receipts, and say what they say to the paisa.
    expect(since(was, await books())).toMatchObject(same(149.89));
    expect([await printed("pupil", "lessons"), await printed("pupil", "board"), await printed("pupil", "books")]).toEqual([[348.92, 69.78], [116.19, 23.24], [34.89, 6.98]]);
  });
});

describe("money4: a balance that was let go is asked no more", () => {
  const letGo = (id: string) => db.feeDemand.update({ where: { id }, data: { status: "WAIVED" } });
  it("nothing paid: neither the amount nor the student is counted", async () => {
    const was = await books();
    const demand = await owe("absent", { uni: 3_000 });
    expect(since(was, await books())).toMatchObject({ asked: 3_000, students: 1, inFees: 3_000, demanded: 0 });
    await letGo(demand);
    expect(since(was, await books())).toMatchObject({ ...same(0), asked: 0, students: 0, inFees: 0, demanded: 0 });
  });

  it("paid in part: what was paid of the university's share is what was asked", async () => {
    const was = await books();
    const demand = await owe("parter", { tuition: 3_000, uni: 3_000 });
    await pay("parter", 2_000);
    await letGo(demand);
    expect(since(was, await books())).toMatchObject({ ...same(1_000), fees: 1_000, asked: 1_000, students: 1, inFees: 1_000 });
  });
});

describe("a payment noted to the university", () => {
  it("more than a year before the year it is for begins is refused at its field, naming the year; a year before is taken, a day to come is not", async () => {
    const input = { academicYearId: ids.y26!, headId: ids.uni!, amountPaise: R(1), reference: "ZZOLD" };
    await expect(noteRemittance(await desk(), { ...input, paidOn: "2025-05-31" })).rejects.toMatchObject({ key: "collegeOffice.refuseUniversityPaidOnEarly", field: "paidOn", vars: { year: "2026–27" } });
    for (const l of ["en", "hi", "mr"] as const) expect(translator(l)("collegeOffice.refuseUniversityPaidOnEarly", { year: "2026–27" })).toContain("2026–27");
    await expect(noteRemittance(await desk(), { ...input, paidOn: "2026-10-11" })).rejects.toMatchObject({ key: "collegeOffice.refuseUniversityPaidOn", field: "paidOn" });
    expect((await noteRemittance(await desk(), { ...input, paidOn: "2025-06-01" })).id).toBeTruthy();
  });
});

describe("upgrade3: the register's day of withdrawal", () => {
  it("a price typed on a copy withdrawn before the day was kept writes no day; the save that withdraws one writes today", async () => {
    const titleId = (await db.libraryTitle.create({ data: { schoolId: ids.college!, title: "ZZ Old book" }, select: { id: true } })).id;
    const copy = (accession: string, status: string) => db.libraryCopy.create({ data: { schoolId: ids.college!, titleId, accession, status }, select: { id: true } });
    const [old, here] = [(await copy("ZZ1", "WITHDRAWN")).id, (await copy("ZZ2", "AVAILABLE")).id];
    const dayOf = async (id: string) => (await db.libraryCopy.findUniqueOrThrow({ where: { id } })).withdrawnOn;
    const librarian = await as("librarian", "LIBRARIAN");
    await updateCopy(librarian, old, { pricePaise: 50_000 });
    expect(await dayOf(old)).toBeNull();
    await updateCopy(librarian, old, { status: "WITHDRAWN", withdrawnReason: "ZZ torn" });
    expect(await dayOf(old)).toBeNull();
    await updateCopy(librarian, old, { withdrawnOn: "2024-03-31" });
    await updateCopy(librarian, old, { pricePaise: 60_000 });
    expect(await dayOf(old)).toBe("2024-03-31");
    await updateCopy(librarian, here, { status: "WITHDRAWN" });
    expect(await dayOf(here)).toBe(TODAY);
  });
});

describe("a person's own copy of their data", () => {
  beforeAll(async () => {
    const schoolId = ids.college!;
    await person("member", "STUDENT");
    await person("rival", "STUDENT");
    const committee = (kind: string, name: string, more: object = {}) => db.committee.create({ data: { schoolId, kind, name, ...more }, select: { id: true } });
    const post = { post: "ZZ Secretary", candidates: [{ name: "ZZ Mend Money member", membershipId: ids.memberM!, votes: 41, elected: true }, { name: "ZZ Mend Money rival", membershipId: ids.rivalM!, votes: 12, elected: false }] };
    await committee("STUDENT_COUNCIL", "ZZ Council", { termFrom: "2026-08-01", termTo: "2027-05-31", membersJson: JSON.stringify([{ name: "ZZ Mend Money member", role: "Secretary", membershipId: ids.memberM!, seat: "OFFICE_BEARER" }]), electionJson: JSON.stringify({ heldOn: "2026-07-30", how: "ELECTED", posts: [post] }) });
    const icc = await committee("ICC", "ZZ Internal committee");
    await db.committeeMember.createMany({ data: [
      { schoolId, committeeId: icc.id, membershipId: ids.memberM!, name: "ZZ Mend Money member", seat: "STUDENT", role: "", joinedOn: "2026-08-10", termEndsOn: "2027-08-09" },
      { schoolId, committeeId: icc.id, membershipId: ids.teacherM!, name: "ZZ Mend Money teacher", seat: "MEMBER", role: "ZZ Convener", joinedOn: "2025-08-10", termEndsOn: "2026-08-09" },
      { schoolId, committeeId: icc.id, name: "ZZ Outside lawyer", seat: "EXTERNAL", role: "" },
    ] });
    await db.libraryEResource.create({ data: { schoolId, name: "ZZ N-LIST", nameKey: "zz n-list", url: "https://example.test", kind: "NLIST", usersJson: JSON.stringify([{ membershipId: ids.memberM!, givenOn: "2026-09-01" }, { membershipId: ids.teacherM!, givenOn: "2026-09-02" }, { membershipId: ids.rivalM!, givenOn: "2026-09-03" }]) } });
    await db.teacherDegree.create({ data: { schoolId, membershipId: ids.teacherM!, level: "PG", title: "ZZ M.Tech.", year: 2015 } });
    await db.staffPost.create({ data: { schoolId, code: "ZZP1", staffKind: "TEACHING", designation: "ASSISTANT_PROFESSOR", holderMembershipId: ids.teacherM!, heldSince: "2026-06-15" } });
    const note = { schoolId, staffMembershipId: ids.teacherM!, appraiserUserId: ids.office!, year: "2026-27", kind: "REVIEW", date: NOW };
    await db.staffAppraisal.createMany({ data: [{ ...note, summary: "ZZ shown to her", visibleToStaff: true }, { ...note, summary: "ZZ kept by the head" }] });
  });

  it("a student's holds their seat on the council and on a committee, how they were elected, and the e-resource, with nobody else's name", async () => {
    const { document } = await personExport((await as("member", "STUDENT")) as Parameters<typeof personExport>[0]);
    expect(document.committees).toEqual([
      { committee: "ZZ Council", kind: t("iqac.committeeKind.STUDENT_COUNCIL"), seat: t("councilNotices.seatShort.OFFICE_BEARER"), role: "Secretary", from: "2026-08-01", to: "2027-05-31", stoodFor: [{ post: "ZZ Secretary", heldOn: "2026-07-30", votes: 41, elected: true }] },
      { committee: "ZZ Internal committee", kind: t("iqac.committeeKind.ICC"), seat: t("iqac.committeeSeat.STUDENT"), role: null, from: "2026-08-10", to: "2027-08-09" },
    ]);
    expect(document.eResources).toEqual([{ name: "ZZ N-LIST", kind: t("collegeOffice.ekindNLIST"), givenOn: "2026-09-01" }]);
    expect(document.sections).toEqual(expect.arrayContaining(["committees", "eResources"]));
    expect(JSON.stringify(document)).not.toMatch(/ZZ Mend Money (rival|teacher)|ZZ Outside lawyer/);
  });

  it("a member of staff takes theirs from the same page: seats, e-resource, post, degree and the note that was shown, never the one that was not", async () => {
    const { GET } = await import("@/app/api/v1/privacy/copy/route");
    await as("teacher", "FACULTY");
    const res = await GET();
    expect([res.status, res.headers.get("cache-control"), res.headers.get("content-disposition")]).toEqual([200, "no-store, private", expect.stringContaining("attachment")]);
    const doc = staffDataCopySchema.parse(await res.json()) as Record<string, unknown> & { sections: string[] };
    expect(doc.committees).toEqual([{ committee: "ZZ Internal committee", kind: t("iqac.committeeKind.ICC"), seat: t("iqac.committeeSeat.MEMBER"), role: "ZZ Convener", from: "2025-08-10", to: "2026-08-09" }]);
    expect(doc.eResources).toEqual([{ name: "ZZ N-LIST", kind: t("collegeOffice.ekindNLIST"), givenOn: "2026-09-02" }]);
    expect(doc.posts).toEqual([{ code: "ZZP1", designation: "ASSISTANT_PROFESSOR", subject: null, from: "2026-06-15", until: null }]);
    expect(doc.teacherHistory).toMatchObject({ degrees: [{ title: "ZZ M.Tech.", year: 2015 }] });
    expect(JSON.stringify(doc)).toContain("ZZ shown to her");
    expect(JSON.stringify(doc)).not.toMatch(/ZZ kept by the head|ZZ Mend Money (rival|member)|ZZ Outside lawyer/);
    expect(Object.values(doc)).not.toContainEqual({ unavailable: true });
    expect(await db.auditLog.count({ where: { schoolId: ids.college!, actorUserId: ids.teacher!, action: "family.export", targetId: ids.teacherM! } })).toBe(1);
    const { default: Page } = await import("@/app/account/privacy/page");
    const { prelude } = await prerenderToNodeStream(React.createElement(ToastProvider, null, await Page()));
    let html = "";
    for await (const part of prelude) html += part.toString();
    expect(html).toContain('href="/api/v1/privacy/copy"');
  });

  it("in a role with no page of its loans or of its appraisal, a warden's holds both all the same", async () => {
    const schoolId = ids.college!;
    await person("warden", "WARDEN");
    const titleId = (await db.libraryTitle.create({ data: { schoolId, title: "ZZ Lent book" }, select: { id: true } })).id;
    const copyId = (await db.libraryCopy.create({ data: { schoolId, titleId, accession: "ZZ9", status: "ISSUED" }, select: { id: true } })).id;
    const memberId = (await db.libraryMember.create({ data: { schoolId, membershipId: ids.wardenM!, kind: "STAFF", cardNumber: `ZZ${STAMP}` }, select: { id: true } })).id;
    await db.libraryIssue.create({ data: { schoolId, copyId, memberId, issuedAt: NOW, dueOn: "2026-10-24", issuedByUserId: ids.librarian! } });
    await db.staffAppraisal.create({ data: { schoolId, staffMembershipId: ids.wardenM!, appraiserUserId: ids.office!, year: "2026-27", kind: "REVIEW", date: NOW, summary: "ZZ shown to the warden", visibleToStaff: true } });
    const { GET } = await import("@/app/api/v1/privacy/copy/route");
    await as("warden", "WARDEN");
    const doc = (await (await GET()).json()) as Record<string, unknown>;
    expect(doc.library).toMatchObject({ loans: [{ title: "ZZ Lent book" }] });
    expect(doc.appraisalNotesShown).toMatchObject([{ summary: "ZZ shown to the warden" }]);
    expect(Object.values(doc)).not.toContainEqual({ unavailable: true });
  });

  it("the staff's copy is refused to a student, who has their own, and to a school", async () => {
    const { GET } = await import("@/app/api/v1/privacy/copy/route");
    await as("member", "STUDENT");
    expect((await GET()).status).toBe(403);
    await as("schooloffice", "ADMIN", "school");
    expect([403, 404]).toContain((await GET()).status);
  });
});
