/**
 * What a student is asked to pay, at a college: MONEY-01, EXTRA-M02, EXAM-08, EXTRA-L03, EXTRA-L08, MONEY-09 and
 * EXTRA-C01 of the college gap review of 22 December 2026, each with its entry's own figures.
 *
 * One ZZ college for each group of cases, made through the owner connection and removed by its id in afterAll. Days are
 * counted from today on the college's clock.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { ActiveContext } from "@/lib/session";
import type { Role } from "@/lib/constants";
import { accountsOverview, accountsReport } from "@/lib/accounts";
import { familyAgenda } from "@/lib/agenda";
import { ledgerFor } from "@/lib/college-fees";
import { principalCollege } from "@/lib/college-principal";
import { yearKeyOf } from "@/lib/college-office";
import { addDaysToKey, todayKey } from "@/lib/dates";
import { decideForm, generateForms, submitForm } from "@/lib/exam-cell";
import { addBacklog } from "@/lib/exam-cell-after";
import { feesPupilRead } from "@/lib/api-reads/fees";
import { familyFees, startUpiPayment } from "@/lib/fees-payments";
import { pupilFees } from "@/lib/fees-family";
import { carryForward, duesList, outstandingExport, remindNow, sendFeeReminders } from "@/lib/fees-reports";
import { translator } from "@/lib/i18n/dictionary";
import { resolveAudience } from "@/lib/messaging";
import { cautionReturnFor, noDuesFor } from "@/lib/no-dues";
import { updateClaim } from "@/lib/scholarships";

const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const TODAY = todayKey("Asia/Kolkata");
const day = (offset: number) => new Date(`${addDaysToKey(TODAY, offset)}T00:00:00Z`);
const colleges: string[] = [];
const userIds: string[] = [];
const RS = 100;

type College = { id: string; tag: string; year: string; last: string; yearKey: string; lastKey: string; tui: string; hos: string; exm: string; cau: string; staff: Partial<Record<Role, ActiveContext>> };

const ctxOf = (user: { id: string; name: string }, role: Role, schoolId: string | null, membershipId: string | null): ActiveContext =>
  ({
    sessionId: `zz-gap-dues-${STAMP}`, membershipId, schoolId, role,
    user: { id: user.id, name: user.name, preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
  }) as unknown as ActiveContext;

type Person = { isMinor?: boolean; birthdate?: Date };
async function user(name: string, extra: Person = {}): Promise<{ id: string; name: string }> {
  const u = await db.user.create({ data: { name: `ZZ Gap dues ${name}`, email: `zz-gap-dues-${userIds.length}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false, ...extra }, select: { id: true, name: true } });
  userIds.push(u.id);
  return u;
}

async function college(tag: string, roles: Role[]): Promise<College> {
  const id = (await db.school.create({ data: { name: `ZZ Gap dues ${tag} ${STAMP}`, slug: `zz-gap-dues-${tag}-${STAMP}`, code: `ZG${tag.slice(0, 2).toUpperCase()}${SUFFIX}`, contactEmail: `zz-gap-dues-${tag}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, pupilFeeViewAge: 16, feeUpiId: "zzgap@upi", feeUpiPayee: "ZZ Gap" }, select: { id: true } })).id;
  colleges.push(id);
  const start = day(-150);
  const lastStart = day(-515);
  const year = (await db.academicYear.create({ data: { schoolId: id, name: `ZZ now ${STAMP}`, startDate: start, endDate: day(210), isCurrent: true }, select: { id: true } })).id;
  const last = (await db.academicYear.create({ data: { schoolId: id, name: `ZZ before ${STAMP}`, startDate: lastStart, endDate: day(-151), isCurrent: false }, select: { id: true } })).id;
  const head = async (code: string, kind: string) => (await db.feeHead.create({ data: { schoolId: id, name: `ZZ ${code}`, code, kind }, select: { id: true } })).id;
  const c: College = { id, tag, year, last, yearKey: yearKeyOf(start), lastKey: yearKeyOf(lastStart), tui: await head("TUI", "TUITION"), hos: await head("HOS", "HOSTEL"), exm: await head("EXM", "EXAM"), cau: await head("CAU", "CAUTION_DEPOSIT"), staff: {} };
  await db.schoolModule.createMany({ data: ["EXAMS", "SCHOLARSHIPS"].map((module) => ({ schoolId: id, module })) });
  for (const role of roles) {
    const u = await user(`${tag} ${role}`);
    const m = await db.membership.create({ data: { userId: u.id, schoolId: id, role, status: "ACTIVE" }, select: { id: true } });
    c.staff[role] = ctxOf(u, role, id, m.id);
  }
  return c;
}

type Student = { m: string; user: { id: string; name: string }; ctx: ActiveContext };
async function student(c: College, name: string, extra: Person = { birthdate: new Date("2005-01-10T00:00:00Z") }): Promise<Student> {
  const u = await user(name, extra);
  const m = (await db.membership.create({ data: { userId: u.id, schoolId: c.id, role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).id;
  return { m, user: u, ctx: ctxOf(u, "STUDENT", c.id, m) };
}

async function guardian(c: College, s: Student, seesMoney: boolean): Promise<ActiveContext> {
  const u = await user(`guardian of ${s.user.name}`);
  const g = await db.guardianship.create({ data: { parentUserId: u.id, studentMembershipId: s.m, studentSchoolId: c.id, status: "ACTIVE" }, select: { id: true } });
  if (seesMoney) await db.studentConsent.create({ data: { schoolId: c.id, studentMembershipId: s.m, guardianshipId: g.id, grant: "MONEY" } });
  return ctxOf(u, "PARENT", null, null);
}

const demand = (c: College, m: string, o: { year?: string; label?: string; due: number; net: number; paid?: number; head?: string }) =>
  db.feeDemand.create({
    data: { schoolId: c.id, studentMembershipId: m, academicYearId: o.year ?? c.year, label: o.label ?? "ZZ Term 1", dueDate: day(o.due), grossPaise: o.net * RS, netPaise: o.net * RS, paidPaise: (o.paid ?? 0) * RS, status: o.paid ? "PART" : "OPEN", linesJson: JSON.stringify([{ headId: o.head ?? c.tui, code: "H", name: "ZZ head", grossPaise: o.net * RS, concessionPaise: 0 }]) },
    select: { id: true },
  });
const sanctioned = (c: College, m: string, rupees: number, academicYear = c.yearKey) =>
  db.scholarshipClaim.create({ data: { schoolId: c.id, studentMembershipId: m, scheme: "GOI_POST_MATRIC_SC", academicYear, expectedPaise: rupees * RS, sanctionedPaise: rupees * RS, sanctionedAt: new Date(), status: "SANCTIONED" }, select: { id: true } });
const line = async (m: string, event: "EXAM_FORM" | "LEAVING" | "HOSTEL_EXIT", desk: string) => (await noDuesFor(m, event)).lines.find((l) => l.desk === desk);
const noticesTo = (userId: string) => db.notification.findMany({ where: { userId, kind: "FEES" }, select: { titleKey: true, body: true, url: true } });

afterAll(async () => {
  if (colleges.length) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: colleges } } });
    await db.notification.deleteMany({ where: { schoolId: { in: colleges } } });
    await db.school.deleteMany({ where: { id: { in: colleges } } });
  }
  for (let i = 0; i < userIds.length; i += 1000) await db.user.deleteMany({ where: { id: { in: userIds.slice(i, i + 1000) } } });
  await db.$disconnect();
}, 300_000);

describe("MONEY-01 and EXTRA-C01: the dues check", () => {
  let c: College;
  beforeAll(async () => {
    c = await college("nodues", ["ACCOUNTS", "ADMIN"]);
  }, 60_000);

  it("MONEY-01: last year's fee whose rest the State still owes does not stop this year's form, nor the leaving", async () => {
    const s = await student(c, "late scholarship");
    await demand(c, s.m, { year: c.last, due: -400, net: 60_000, paid: 20_000 });
    await sanctioned(c, s.m, 40_000, c.lastKey);
    expect(await line(s.m, "EXAM_FORM", "ACCOUNTS")).toMatchObject({ owedPaise: 0, awaitedPaise: 40_000 * RS, cleared: true });
    expect((await noDuesFor(s.m, "LEAVING")).completed).toBe(true);
  });

  it("MONEY-01: the balance carried into the new year is still the State's, and the State's money pays it when it comes", async () => {
    const s = await student(c, "carried");
    await demand(c, s.m, { year: c.last, due: -400, net: 60_000, paid: 15_000 });
    const claim = await sanctioned(c, s.m, 40_000, c.lastKey);
    await carryForward(c.staff.ADMIN!, { fromYearId: c.last, toYearId: c.year });
    // Rs 45,000 carried: Rs 40,000 of it the State's, Rs 5,000 the student's own.
    expect(await line(s.m, "EXAM_FORM", "ACCOUNTS")).toMatchObject({ owedPaise: 5_000 * RS, cleared: false });
    expect((await ledgerFor(s.m)).totals).toMatchObject({ scholarshipReceivablePaise: 40_000 * RS, netDuePaise: 5_000 * RS });
    await updateClaim(c.staff.ACCOUNTS!, claim.id, { action: "DISBURSE", amountPaise: 40_000 * RS, on: TODAY, reference: "ZZGAPSTATE1" });
    const [carried] = await db.feeDemand.findMany({ where: { studentMembershipId: s.m, academicYearId: c.year }, select: { netPaise: true, paidPaise: true, status: true } });
    expect(carried).toEqual({ netPaise: 45_000 * RS, paidPaise: 40_000 * RS, status: "PART" });
    expect(await db.feePayment.count({ where: { studentMembershipId: s.m, status: "UNALLOCATED" } })).toBe(0);
    expect(await line(s.m, "EXAM_FORM", "ACCOUNTS")).toMatchObject({ owedPaise: 5_000 * RS });
  });

  it("MONEY-01: a hostel bill due before the tuition does not lose the scholarship's share", async () => {
    const s = await student(c, "boarder");
    const hostel = await db.hostel.create({ data: { schoolId: c.id, name: "ZZ Gap hostel", kind: "BOYS" } });
    const room = await db.hostelRoom.create({ data: { schoolId: c.id, hostelId: hostel.id, number: "1", beds: 2 } });
    await db.hostelAllotment.create({ data: { schoolId: c.id, membershipId: s.m, roomId: room.id, bed: 1, fromDate: addDaysToKey(TODAY, -100), allottedByUserId: c.staff.ADMIN!.user.id } });
    await demand(c, s.m, { due: -60, net: 40_000, head: c.hos, label: "ZZ Hostel" });
    await demand(c, s.m, { due: -30, net: 60_000 });
    await sanctioned(c, s.m, 50_000);
    const form = await noDuesFor(s.m, "EXAM_FORM");
    expect(form.lines.reduce((a, l) => a + l.owedPaise, 0)).toBe(50_000 * RS);
    expect(form.lines.find((l) => l.desk === "ACCOUNTS")?.owedPaise).toBe(10_000 * RS);
    // With the tuition paid the State's money is held for a refund when it comes and pays no hostel bill, so the bill is
    // the student's own before that day as after it (the whole way is followed in gap-lastdesk.test.ts).
    const t = await student(c, "boarder, tuition paid");
    await db.hostelAllotment.create({ data: { schoolId: c.id, membershipId: t.m, roomId: room.id, bed: 2, fromDate: addDaysToKey(TODAY, -100), allottedByUserId: c.staff.ADMIN!.user.id } });
    await demand(c, t.m, { due: -60, net: 40_000, head: c.hos, label: "ZZ Hostel" });
    await sanctioned(c, t.m, 50_000);
    expect(await line(t.m, "EXAM_FORM", "HOSTEL")).toMatchObject({ owedPaise: 40_000 * RS, cleared: false });
  });

  it("MONEY-01: the caution deposit goes back whole while only the State's share is unpaid", async () => {
    const s = await student(c, "caution");
    const caution = await demand(c, s.m, { year: c.last, due: -420, net: 5_000, head: c.cau });
    await db.feeDemand.update({ where: { id: caution.id }, data: { paidPaise: 5_000 * RS, status: "PAID" } });
    await demand(c, s.m, { year: c.last, due: -400, net: 60_000, paid: 20_000 });
    await sanctioned(c, s.m, 40_000, c.lastKey);
    expect(await cautionReturnFor(c.id, s.m)).toBe(5_000 * RS);
  });

  it("MONEY-01: another year's claim, one that has lapsed and one the State refused take nothing off", async () => {
    const s = await student(c, "wrong year");
    await demand(c, s.m, { year: c.last, due: -400, net: 60_000, paid: 20_000 });
    const claim = await sanctioned(c, s.m, 40_000);
    expect(await line(s.m, "EXAM_FORM", "ACCOUNTS")).toMatchObject({ owedPaise: 40_000 * RS, cleared: false });
    await db.scholarshipClaim.update({ where: { id: claim.id }, data: { academicYear: c.lastKey, status: "LAPSED" } });
    expect(await line(s.m, "EXAM_FORM", "ACCOUNTS")).toMatchObject({ owedPaise: 40_000 * RS, cleared: false });
    // Told to the owner on 22 December 2026: a claim the State refuses brings the whole amount back into what is asked.
    await db.scholarshipClaim.update({ where: { id: claim.id }, data: { status: "APPLIED" } });
    expect(await line(s.m, "EXAM_FORM", "ACCOUNTS")).toMatchObject({ cleared: true });
    await db.scholarshipClaim.update({ where: { id: claim.id }, data: { status: "REJECTED" } });
    expect(await line(s.m, "EXAM_FORM", "ACCOUNTS")).toMatchObject({ owedPaise: 40_000 * RS, cleared: false });
  });

  it("EXTRA-C01: a hostel fee with no bed record is owed on the accounts line", async () => {
    const s = await student(c, "Ravi");
    await demand(c, s.m, { due: -140, net: 40_000, head: c.hos, label: "ZZ Hostel fee" });
    const form = await noDuesFor(s.m, "EXAM_FORM");
    expect(form.completed).toBe(false);
    expect(form.lines.find((l) => l.desk === "ACCOUNTS")).toMatchObject({ owedPaise: 40_000 * RS, cleared: false });
    expect(form.lines.some((l) => l.desk === "HOSTEL")).toBe(false);
    expect((await noDuesFor(s.m, "LEAVING")).completed).toBe(false);
  });
});

describe("EXTRA-M02: one balance for one student, the scholarship awaited taken off", () => {
  let c: College;
  let s: Student;
  let all: Student;
  let parent: ActiveContext;
  let term = "";
  let allTerm = "";
  beforeAll(async () => {
    c = await college("awaited", ["ACCOUNTS", "ADMIN", "PRINCIPAL"]);
    s = await student(c, "awaiting");
    parent = await guardian(c, s, true);
    term = (await demand(c, s.m, { due: -10, net: 60_000 })).id;
    await sanctioned(c, s.m, 50_000);
    // The State owes all of this one's fee: nobody is to be named or reminded for it.
    all = await student(c, "all awaited");
    allTerm = (await demand(c, all.m, { due: -10, net: 60_000 })).id;
    await sanctioned(c, all.m, 60_000);
  }, 60_000);

  it("the defaulters' list, the dues page and both downloads say Rs 10,000", async () => {
    const o = await accountsOverview(c.staff.ACCOUNTS!);
    expect(o.defaulters.map((d) => [d.studentMembershipId, d.overduePaise])).toEqual([[s.m, 10_000 * RS]]);
    const list = await duesList(c.staff.ACCOUNTS!, { status: "overdue" });
    expect(list.rows.map((r) => [r.studentMembershipId, r.outstandingPaise, r.overduePaise, r.awaitedPaise])).toEqual([[s.m, 10_000 * RS, 10_000 * RS, 50_000 * RS]]);
    // A term the State has not paid yet is not "paid".
    expect((await duesList(c.staff.ACCOUNTS!, { status: "paid" })).total).toBe(0);
    const file = (await outstandingExport(c.staff.ACCOUNTS!)).csv;
    expect(file).toContain("10000.00");
    expect(file).not.toContain(all.user.name);
    expect((await accountsReport(c.staff.ACCOUNTS!, "defaulters", translator("en"))).csv.trim().split("\n")).toHaveLength(2);
  });

  it("the guardian's page, the student's page and the agenda say Rs 10,000, and that is what a guardian pays", async () => {
    const f = await familyFees(parent, s.m);
    expect(f.child!.totals).toMatchObject({ outstandingPaise: 10_000 * RS, overduePaise: 10_000 * RS });
    expect(f.child!.demands[0]).toMatchObject({ outstandingPaise: 10_000 * RS, awaitedPaise: 50_000 * RS });
    expect((await pupilFees(s.ctx)).totals.outstandingPaise).toBe(10_000 * RS);
    expect((await startUpiPayment(parent, { studentMembershipId: s.m, demandIds: [term] })).amountPaise).toBe(10_000 * RS);
    const soon = await demand(c, s.m, { due: 5, net: 7_000, label: "ZZ Term 2" });
    const rows = (await familyAgenda(s.ctx)).rows.filter((r) => r.kind === "FEE");
    expect(rows.map((r) => r.amountPaise)).toEqual([7_000 * RS]);
    await db.feeDemand.update({ where: { id: term }, data: { dueDate: day(0) } });
    expect((await familyAgenda(s.ctx)).rows.filter((r) => r.kind === "FEE").map((r) => r.amountPaise)).toEqual([10_000 * RS, 7_000 * RS]);
    await db.feeDemand.update({ where: { id: term }, data: { dueDate: day(-10) } });
    await db.feeDemand.delete({ where: { id: soon.id } });
  });

  it("the desk's own read of one student says Rs 10,000 as the dues list does, and how much is awaited (OFP-0)", async () => {
    const r = await feesPupilRead(c.staff.ACCOUNTS!, s.m, {});
    expect(r.totals.outstandingPaise).toBe(10_000 * RS);
    expect(r.awaitedPaise).toBe(50_000 * RS);
  });

  it("the reminder says Rs 10,000, and nobody is reminded of the State's share", async () => {
    await remindNow(c.staff.ACCOUNTS!);
    expect((await noticesTo(parent.user.id)).map((n) => n.body)).toEqual([expect.stringContaining("₹10,000")]);
    expect(await noticesTo(all.user.id)).toEqual([]);
    expect((await db.feeDemand.findUniqueOrThrow({ where: { id: allTerm } })).lastReminderKey).toBeNull();
    await guardian(c, all, true);
    expect((await resolveAudience(c.id, { kind: "OVERDUE_FEES" })).parentUserIds).toEqual([parent.user.id]);
  });
});

describe("EXTRA-L03: everybody overdue is counted and downloaded", () => {
  // The entry's college has 900 overdue; 240, past the old cut at 200, hold the same thing and are removed in a minute less.
  it("240 students overdue are 240 on the principal's page and in the file, not 200", async () => {
    const c = await college("many", ["ACCOUNTS", "PRINCIPAL"]);
    const rows = Array.from({ length: 240 }, (_, i) => ({ u: `zzgapd${STAMP}u${i}`, m: `zzgapd${STAMP}m${i}` }));
    userIds.push(...rows.map((r) => r.u));
    await db.user.createMany({ data: rows.map((r, i) => ({ id: r.u, name: `ZZ Gap dues many ${i}`, email: `zz-gap-dues-many-${i}-${STAMP}@test.invalid`, prefs: "{}" })) });
    await db.membership.createMany({ data: rows.map((r) => ({ id: r.m, userId: r.u, schoolId: c.id, role: "STUDENT", status: "ACTIVE" })) });
    await db.feeDemand.createMany({ data: rows.map((r) => ({ schoolId: c.id, studentMembershipId: r.m, academicYearId: c.year, label: "ZZ Term 1", dueDate: day(-10), grossPaise: 10_000 * RS, netPaise: 10_000 * RS })) });
    const p = await principalCollege(c.staff.PRINCIPAL!);
    expect(p.glance.fees).toMatchObject({ outstandingPaise: 2_400_000 * RS, defaulters: 240 });
    expect((await accountsReport(c.staff.ACCOUNTS!, "defaulters", translator("en"))).csv.trim().split("\n")).toHaveLength(241);
    const o = await accountsOverview(c.staff.ACCOUNTS!);
    expect(o.defaulters).toHaveLength(200);
    expect(o.defaultersTotal).toBe(240);
  }, 120_000);
});

describe("EXTRA-L08 and MONEY-09: the reminders", () => {
  it("EXTRA-L08: a student with two terms overdue past the first 5,000 rows is told both", async () => {
    const c = await college("rows", ["ACCOUNTS"]);
    const filler = await student(c, "filler");
    await db.feeDemand.createMany({ data: Array.from({ length: 5_100 }, (_, i) => ({ schoolId: c.id, studentMembershipId: filler.m, academicYearId: c.year, label: `ZZ ${i}`, dueDate: day(-20), grossPaise: 100, netPaise: 100 })) });
    const s = await student(c, "two terms");
    const parent = await guardian(c, s, true);
    await demand(c, s.m, { due: -10, net: 20_000 });
    await demand(c, s.m, { due: -5, net: 20_000, label: "ZZ Term 2" });
    await remindNow(c.staff.ACCOUNTS!);
    expect((await noticesTo(parent.user.id)).map((n) => n.body)).toEqual([expect.stringContaining("₹40,000")]);
  }, 120_000);

  it("MONEY-09: adult students are told themselves, their guardians are not, and only people reached are counted", async () => {
    const c = await college("adults", ["ACCOUNTS"]);
    const adults: Student[] = [];
    const parents: ActiveContext[] = [];
    for (let i = 0; i < 40; i += 1) {
      const s = await student(c, `adult ${i}`);
      adults.push(s);
      parents.push(await guardian(c, s, false));
      await demand(c, s.m, { due: -10, net: 10_000 });
    }
    // A minor nobody on the app stands for: nobody is reached, so nothing is marked and nobody is counted.
    const alone = await student(c, "minor alone", { isMinor: true, birthdate: day(-365 * 16) });
    const aloneTerm = await demand(c, alone.m, { due: -10, net: 10_000 });
    const answer = await remindNow(c.staff.ACCOUNTS!);
    expect(await db.notification.count({ where: { schoolId: c.id, userId: { in: parents.map((p) => p.user.id) } } })).toBe(0);
    expect(await db.notification.count({ where: { schoolId: c.id, kind: "FEES", userId: { in: adults.map((s) => s.user.id) } } })).toBe(40);
    expect(answer).toEqual({ families: 40, demands: 40, people: 40 });
    expect((await db.feeDemand.findUniqueOrThrow({ where: { id: aloneTerm.id } })).lastReminderKey).toBeNull();
    expect((await noticesTo(adults[0]!.user.id))[0]).toMatchObject({ url: "/student/money", titleKey: "notifTitle.feeOverdueOwn" });
  }, 120_000);

  it("MONEY-09: the daily job tells an adult student and counts nobody it did not reach", async () => {
    const c = await college("daily", ["ACCOUNTS"]);
    const adult = await student(c, "daily adult");
    const parent = await guardian(c, adult, false);
    const alone = await student(c, "daily minor alone", { isMinor: true, birthdate: day(-365 * 16) });
    // A day no other college has a fee due on, so the job reminds nobody else.
    const due = new Date("2999-03-09T00:00:00Z");
    for (const m of [adult.m, alone.m]) await db.feeDemand.update({ where: { id: (await demand(c, m, { due: -10, net: 10_000 })).id }, data: { dueDate: due } });
    // Both are still a student and a minor on that day by the flag alone.
    await db.user.update({ where: { id: alone.user.id }, data: { birthdate: null } });
    const r = await sendFeeReminders(new Date("2999-03-09T06:00:00Z"));
    expect(r.perSchool[c.id]).toEqual({ reminders: 1 });
    expect((await noticesTo(adult.user.id)).map((n) => n.titleKey)).toEqual(["notifTitle.feeDueTodayOwn"]);
    expect(await noticesTo(parent.user.id)).toEqual([]);
  }, 120_000);
});

describe("EXAM-08: a refused examination form can be sent again", () => {
  let c: College;
  let sessionId = "";
  let courseId = "";
  const newForm = async (name: string) => {
    const s = await student(c, name);
    // The paper is still owed: a form that carries one already passed is refused for that (EXTRA-X06).
    await db.backlog.create({ data: { schoolId: c.id, studentMembershipId: s.m, courseId, status: "OPEN", firstFailedAt: day(-200), firstFailedSessionId: "zz-gap-none" } });
    const f = await db.examForm.create({ data: { schoolId: c.id, sessionId, studentMembershipId: s.m, coursesJson: JSON.stringify([{ courseId, kind: "BACKLOG" }]) }, select: { id: true } });
    return { s, id: f.id };
  };
  const form = (id: string) => db.examForm.findUniqueOrThrow({ where: { id } });
  const demandsOf = (m: string) => db.feeDemand.findMany({ where: { studentMembershipId: m }, orderBy: { createdAt: "asc" }, select: { id: true, status: true, netPaise: true } });
  beforeAll(async () => {
    c = await college("exam", ["EXAM_CONTROLLER"]);
    const dept = await db.department.create({ data: { schoolId: c.id, code: "ZG", name: "ZZ Gap dept" } });
    const prog = await db.programme.create({ data: { schoolId: c.id, departmentId: dept.id, code: "ZGP", name: "ZZ BSc", level: "UG", durationYears: 3, regulator: "UGC", attendanceThreshold: 75 } });
    const scheme = await db.scheme.create({ data: { schoolId: c.id, programmeId: prog.id, name: "ZZ Scheme", effectiveYear: 2024, gradingTable: "[]", passingRules: "{}" } });
    courseId = (await db.course.create({ data: { schoolId: c.id, schemeId: scheme.id, code: "ZGA", name: "ZZ Mechanics", semester: 1, creditsL: 3 } })).id;
    const term = await db.academicTerm.create({ data: { schoolId: c.id, name: `ZZ Odd ${STAMP}`, academicYear: c.yearKey, startsOn: addDaysToKey(TODAY, -100), endsOn: addDaysToKey(TODAY, 60), registrationOpensOn: addDaysToKey(TODAY, -100), registrationClosesOn: addDaysToKey(TODAY, -90) } });
    // The late fee starts today, so a form first sent yesterday carries none.
    sessionId = (await db.examSession.create({ data: { schoolId: c.id, name: "ZZ Winter", kind: "BACKLOG", termId: term.id, status: "FORMS", formOpensAt: day(-20), formClosesAt: day(8), feePerBacklogPaise: 500 * RS, lateFeeSlabsJson: JSON.stringify([{ fromDateKey: TODAY, paise: 100 * RS }]), feeHeadId: c.exm } })).id;
  }, 60_000);

  it("the student sends a form refused by mistake again before the last day, and it is approved, one fee standing", async () => {
    const { s, id } = await newForm("sends again");
    await submitForm(s.ctx, id);
    await db.examForm.update({ where: { id }, data: { lateFeePaise: 0, submittedAt: day(-1) } });
    await decideForm(c.staff.EXAM_CONTROLLER!, id, { approve: false, waiveFee: false, reason: "ZZ meant the one next to it" });
    expect((await form(id)).status).toBe("REFUSED");
    await submitForm(s.ctx, id);
    // The late fee is the first sending's: the days the college took are not charged.
    expect(await form(id)).toMatchObject({ status: "SUBMITTED", refusalReason: null, decidedAt: null, feePaise: 500 * RS, lateFeePaise: 0 });
    await decideForm(c.staff.EXAM_CONTROLLER!, id, { approve: true, waiveFee: false });
    expect((await form(id)).status).toBe("APPROVED");
    expect((await demandsOf(s.m)).map((d) => d.status).sort()).toEqual(["CANCELLED", "OPEN"]);
  });

  it("the controller takes a refusal back after the student's last day, and a fee already paid is not asked twice", async () => {
    const { s, id } = await newForm("paid already");
    await submitForm(s.ctx, id);
    const [first] = await demandsOf(s.m);
    await db.feeDemand.update({ where: { id: first!.id }, data: { status: "PAID", paidPaise: first!.netPaise } });
    await decideForm(c.staff.EXAM_CONTROLLER!, id, { approve: false, waiveFee: false, reason: "ZZ slip" });
    await db.examSession.update({ where: { id: sessionId }, data: { formClosesAt: day(-1) } });
    await expect(submitForm(s.ctx, id)).rejects.toMatchObject({ key: "examCell.refuseWindowClosed" });
    await submitForm(c.staff.EXAM_CONTROLLER!, id);
    await db.examSession.update({ where: { id: sessionId }, data: { formClosesAt: day(8) } });
    expect(await form(id)).toMatchObject({ status: "SUBMITTED", feeDemandId: first!.id });
    expect(await demandsOf(s.m)).toHaveLength(1);
  });

  it("a refused form whose own fee was paid in part is sent again: the rest of that fee does not hold it up", async () => {
    const { s, id } = await newForm("paid in part");
    await submitForm(s.ctx, id);
    const [first] = await demandsOf(s.m);
    await db.feeDemand.update({ where: { id: first!.id }, data: { status: "PART", paidPaise: 200 * RS } });
    await decideForm(c.staff.EXAM_CONTROLLER!, id, { approve: false, waiveFee: false, reason: "ZZ slip" });
    // Anything else owed still does.
    const other = await demand(c, s.m, { due: -5, net: 1_000 });
    await expect(submitForm(s.ctx, id)).rejects.toMatchObject({ key: "examCell.refuseNoDuesDesks" });
    await db.feeDemand.delete({ where: { id: other.id } });
    // The check asked without leaving the form's own fee out is not complete: that is what used to refuse the sending.
    expect((await noDuesFor(s.m, "EXAM_FORM")).completed).toBe(false);
    await submitForm(s.ctx, id);
    expect(await form(id)).toMatchObject({ status: "SUBMITTED", feeDemandId: first!.id });
    expect((await demandsOf(s.m)).map((d) => d.status)).toEqual(["PART"]);
  });

  it("a refused form is corrected: an old paper added by the student, the courses brought up to date by the controller", async () => {
    const { s, id } = await newForm("corrects");
    await db.examForm.update({ where: { id }, data: { status: "REFUSED", refusalReason: "ZZ a paper is missing", coursesJson: "[]" } });
    await addBacklog(s.ctx, { sessionId, courseId });
    expect((await form(id)).coursesJson).toContain(courseId);
    await db.examForm.update({ where: { id }, data: { coursesJson: "[]" } });
    await generateForms(c.staff.EXAM_CONTROLLER!, sessionId);
    expect(await form(id)).toMatchObject({ status: "REFUSED", coursesJson: expect.stringContaining(courseId) });
  });

  it("an approved form, and one the session has moved past, still cannot be sent", async () => {
    const { s, id } = await newForm("approved");
    await db.examForm.update({ where: { id }, data: { status: "APPROVED" } });
    await expect(submitForm(s.ctx, id)).rejects.toMatchObject({ key: "examCell.refuseFormNotDraft" });
  });
});
