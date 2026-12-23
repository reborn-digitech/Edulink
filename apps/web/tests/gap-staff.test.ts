/**
 * LEAVE, COVER AND ATTENDANCE OF A COLLEGE'S STAFF (gap review of 22 December 2026), at a ZZ college and a ZZ school of
 * this suite's own, made here and removed after.
 *
 *   - EXTRA-P02: the leave desk read the school timetable alone, so a lecturer with five lectures on the leave days was
 *     said to need no cover, and the colleague suggested never reached the lecture board.
 *   - EXTRA-P07: approved leave withdrawn left the lecturer's coming lectures with the substitute.
 *   - STAFF-08: the staff month's percentage was of the marked days alone, 100 for twelve days in of twenty-five.
 *   - EXTRA-P16: the staff list's badge called every lecturer and desk officer "School admin".
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { adminLeaveSchema, lectureSubstitutionsSchema, myStaffAttendanceSchema, staffMonthSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { addDaysToKey, todayKey, weekdayOfKey } from "@/lib/dates";
import { applyForLeave, cancelLeave, coverCandidates, decideLeave } from "@/lib/leave";
import { lectureSubstitutions, setLectureSubstitute } from "@/lib/academics";
import { myLectures } from "@/lib/academics-attendance";
import { adminLeave } from "@/lib/api-reads/admin";
import { myStaffAttendance, staffMonth } from "@/lib/staff-attendance";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import LeavePage from "@/app/(app)/principal/leave/page";
import StaffPage from "@/app/(app)/principal/staff/page";
import StaffAttendancePage from "@/app/(app)/admin/staff-attendance/page";
import { MyStaffAttendanceView } from "@/app/(app)/teacher/attendance/me/view";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");
const render = async (page: Promise<React.ReactElement>) =>
  renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await page)));

const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const TODAY = todayKey("Asia/Kolkata");
const MAIL = (who: string) => `zz-gapstaff-${who.toLowerCase()}-${STAMP}@test.invalid`;
const ids: Record<string, string> = {};
const people: string[] = [];

/** The first `weekday` at least a week ahead. */
const ahead = (weekday: number) => {
  let d = addDaysToKey(TODAY, 7);
  while (weekdayOfKey(d) !== weekday) d = addDaysToKey(d, 1);
  return d;
};
const TUE = ahead(2);
const WED = addDaysToKey(TUE, 1);
const THU = addDaysToKey(TUE, 2);

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  const ctx = await getSession();
  if (!ctx) throw new Error(`no session for ${who}`);
  return ctx;
}
async function person(who: string, name: string, role: string, school = "college"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name, email: MAIL(who) }, select: { id: true } })).id;
  people.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE" }, select: { id: true } })).id;
}
const applied = async (who: string, from: string, to: string, cover: string | null) => {
  const r = await applyForLeave(await as(who, "FACULTY"), { fromDateKey: from, toDateKey: to, kind: "CASUAL", reason: "ZZ a family function", nominatedCoverMembershipId: cover });
  expect(r).toMatchObject({ ok: true });
  return r.id!;
};

beforeAll(async () => {
  const c = (ids.college = (await db.school.create({ data: { name: `ZZ Gap staff College ${STAMP}`, slug: `zz-gap-staff-${STAMP}`, code: `ZGS${SUFFIX}`, contactEmail: MAIL("contact"), timezone: "Asia/Kolkata", kind: "COLLEGE", teachingDays: "1,2,3,4,5,6", streamsJson: '["HEALTH_SCIENCES"]' }, select: { id: true } })).id);
  ids.school = (await db.school.create({ data: { name: `ZZ Gap staff School ${STAMP}`, slug: `zz-gap-staff-s-${STAMP}`, code: `ZGT${SUFFIX}`, contactEmail: MAIL("contact2"), timezone: "Asia/Kolkata", teachingDays: "1,2,3,4,5,6" }, select: { id: true } })).id;
  await db.schoolModule.create({ data: { schoolId: c, module: "ACADEMICS" } });
  for (const [who, name, role] of [
    ["admin", "ZZ Office", "ADMIN"],
    ["head", "ZZ Principal", "PRINCIPAL"],
    ["hod", "ZZ Dr Head", "HOD"],
    ["rao", "ZZ Dr Rao", "FACULTY"],
    ["iyer", "ZZ Dr Iyer", "FACULTY"],
    ["nair", "ZZ Dr Nair", "FACULTY"],
    ["medic", "ZZ Dr Medic", "FACULTY"],
    ["accounts", "ZZ Accounts", "ACCOUNTS"],
    ["exam", "ZZ Exams", "EXAM_CONTROLLER"],
  ] as const) await person(who, name, role);
  await person("sadmin", "ZZ School Office", "ADMIN", "school");
  await person("steacher", "ZZ School Teacher", "TEACHER", "school");
  ids.dept = (await db.department.create({ data: { schoolId: c, code: "ZGS", name: "ZZ Gap Anatomy", hodMembershipId: ids.hodM }, select: { id: true } })).id;
  const programme = (await db.programme.create({ data: { schoolId: c, departmentId: ids.dept, code: "ZGSB", name: "ZZ Gap MBBS", level: "UG", durationYears: 3, regulator: "NMC", attendanceThreshold: 75 }, select: { id: true } })).id;
  const scheme = (await db.scheme.create({ data: { schoolId: c, programmeId: programme, name: "ZZ Gap scheme", effectiveYear: 2024, passingRules: "{}" }, select: { id: true } })).id;
  const term = (await db.academicTerm.create({ data: { schoolId: c, name: `ZZ Gap term ${STAMP}`, academicYear: "2026–27", startsOn: addDaysToKey(TODAY, -30), endsOn: addDaysToKey(TODAY, 60), registrationOpensOn: TODAY, registrationClosesOn: TODAY }, select: { id: true } })).id;
  const periods: string[] = [];
  for (let n = 0; n < 3; n += 1) periods.push((await db.timetablePeriod.create({ data: { schoolId: c, name: `ZZ P${n + 1}`, startMinute: 540 + n * 60, endMinute: 590 + n * 60, kind: "LESSON", position: n + 1 }, select: { id: true } })).id);
  const offering = async (who: string, code: string) => {
    const course = await db.course.create({ data: { schoolId: c, schemeId: scheme, code: `${code}${SUFFIX}`, name: `ZZ ${code}`, semester: 1, creditsL: 3, kind: "CORE" }, select: { id: true } });
    return (ids[code] = (await db.courseOffering.create({ data: { schoolId: c, termId: term, courseId: course.id, facultyMembershipId: ids[`${who}M`]!, lectureHours: 3 }, select: { id: true } })).id);
  };
  const slot = (offeringId: string, weekday: number, period: number) => db.offeringSlot.create({ data: { schoolId: c, offeringId, weekday, periodId: periods[period]!, kind: "LECTURE" } });
  // Dr Rao: three lectures on Tuesday, two on Wednesday, one on Thursday. Dr Iyer teaches in the first of them.
  const rao = await offering("rao", "ANA");
  for (const [d, p] of [[2, 0], [2, 1], [2, 2], [3, 0], [3, 1], [4, 0]] as const) await slot(rao, d, p);
  await slot(await offering("iyer", "PHY"), 2, 0);
});

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  for (const id of [ids.college, ids.school]) {
    if (!id) continue;
    await db.auditLog.deleteMany({ where: { schoolId: id } });
    await db.school.delete({ where: { id } });
  }
  if (people.length) {
    await db.session.deleteMany({ where: { userId: { in: people } } });
    await db.notification.deleteMany({ where: { userId: { in: people } } });
    await db.user.deleteMany({ where: { id: { in: people } } });
  }
  await db.$disconnect();
});

describe("the leave desk and a lecturer's lectures (EXTRA-P02)", () => {
  let leaveId = "";
  it("EXTRA-P02: the desk counts the five lectures of the leave days and ranks colleagues by their own", async () => {
    leaveId = await applied("rao", TUE, WED, ids.iyerM!);
    const found = await coverCandidates(await as("head", "PRINCIPAL"), ids.raoM!, TUE, WED);
    expect(found.lessonCount).toBe(5);
    expect(found.lectureCount).toBe(5);
    expect(found.lectures?.map((l) => [l.dateKey, l.startMinute])).toEqual([[TUE, 540], [TUE, 600], [TUE, 660], [WED, 540], [WED, 600]]);
    const place = (who: string) => found.candidates.findIndex((x) => x.membershipId === ids[`${who}M`]);
    expect(found.candidates[place("iyer")]).toMatchObject({ clashes: 1, load: 1 });
    expect(found.candidates[place("nair")]).toMatchObject({ clashes: 0, load: 0 });
    expect(place("nair")).toBeLessThan(place("iyer"));
    // The head takes no lecture on the board, so is not offered for one.
    expect(place("head")).toBe(-1);
    // Reading the desk makes no lecture.
    expect(await db.lecture.count({ where: { schoolId: ids.college! } })).toBe(0);
  });

  it("EXTRA-P02: the page and the phone's door say so, with the box open and the suggested colleague chosen", async () => {
    const ctx = await as("head", "PRINCIPAL");
    const html = await render(LeavePage({ searchParams: Promise.resolve({}) }));
    expect(html).not.toContain(t("principal.noCoverNeeded"));
    expect(html).toContain(t("principal.lecturesMissedMany", { count: 5 }));
    expect(html).toContain(`/admin/academics/substitutions?date=${TUE}`);
    expect(/<select[^>]*data-testid="leave-cover"[^>]*>/.exec(html)?.[0]).not.toContain('disabled=""');
    expect(html).toMatch(new RegExp(`<option value="${ids.iyerM}" selected=""`));
    const door = adminLeaveSchema.parse(await adminLeave(ctx as never));
    expect(door.pending[0]).toMatchObject({ dutyClasses: 0, nominatedMembershipId: ids.iyerM, suggestions: { lectureCount: 5 } });
  });

  it("EXTRA-P02: once approved, the lecture board names the suggested colleague and assigns nobody", async () => {
    expect((await decideLeave(await as("head", "PRINCIPAL"), leaveId, "APPROVED", { coverMembershipId: ids.iyerM })).ok).toBe(true);
    const board = lectureSubstitutionsSchema.parse(await lectureSubstitutions(await as("hod", "HOD"), TUE));
    expect(board.lectures.map((l) => [l.startMinute, l.substituteName, l.suggestedName])).toEqual([[540, null, "ZZ Dr Iyer"], [600, null, "ZZ Dr Iyer"], [660, null, "ZZ Dr Iyer"]]);
    // Dr Iyer teaches at the first hour, and the board says so; those with fewer lectures that day come first.
    expect(board.lectures[0]!.busyMembershipIds).toContain(ids.iyerM);
    expect(board.lectures[1]!.busyMembershipIds).not.toContain(ids.iyerM);
    const order = board.candidates.map((x) => x.membershipId);
    expect(order.indexOf(ids.nairM!)).toBeLessThan(order.indexOf(ids.iyerM!));
    expect(order).not.toContain(ids.raoM);
  });

  it("EXTRA-P02: a colleague the head chose instead is the one the board shows", async () => {
    await cancelLeave(await as("head", "PRINCIPAL"), leaveId);
    const second = await applied("rao", TUE, WED, ids.iyerM!);
    await decideLeave(await as("head", "PRINCIPAL"), second, "APPROVED", { coverMembershipId: ids.nairM });
    const board = await lectureSubstitutions(await as("admin", "ADMIN"), WED);
    expect(board.lectures.map((l) => l.suggestedName)).toEqual(["ZZ Dr Nair", "ZZ Dr Nair"]);
    await cancelLeave(await as("head", "PRINCIPAL"), second);
  });

  it("EXTRA-P02: a day with no lecture still says no cover is needed", async () => {
    const found = await coverCandidates(await as("head", "PRINCIPAL"), ids.nairM!, TUE, WED);
    expect(found).toMatchObject({ lessonCount: 0, lectureCount: 0, lectures: [] });
  });

  it("EXTRA-P02: at a college with Academics off, whose lecture board is closed, the desk sends nobody to it", async () => {
    await db.schoolModule.deleteMany({ where: { schoolId: ids.college!, module: "ACADEMICS" } });
    try {
      expect(await coverCandidates(await as("head", "PRINCIPAL"), ids.raoM!, TUE, WED)).toMatchObject({ lectureCount: 0, lectures: [] });
    } finally {
      await db.schoolModule.create({ data: { schoolId: ids.college!, module: "ACADEMICS" } });
    }
  });
});

describe("leave withdrawn gives the coming lectures back (EXTRA-P07)", () => {
  it("EXTRA-P07: Thursday's lecture leaves Dr Iyer's list for Dr Rao's, and Dr Iyer is told", async () => {
    const leaveId = await applied("rao", THU, THU, null);
    await decideLeave(await as("head", "PRINCIPAL"), leaveId, "APPROVED");
    const board = await lectureSubstitutions(await as("hod", "HOD"), THU);
    const lectureId = board.lectures[0]!.lectureId;
    await setLectureSubstitute(await as("hod", "HOD"), { lectureId, substituteMembershipId: ids.iyerM! });
    expect((await myLectures(await as("iyer", "FACULTY"), THU)).lectures.map((l) => l.lectureId)).toContain(lectureId);

    expect((await cancelLeave(await as("rao", "FACULTY"), leaveId)).ok).toBe(true);
    expect((await myLectures(await as("rao", "FACULTY"), THU)).lectures.map((l) => l.lectureId)).toContain(lectureId);
    expect((await myLectures(await as("iyer", "FACULTY"), THU)).lectures.map((l) => l.lectureId)).not.toContain(lectureId);
    const told = await db.notification.findMany({ where: { userId: ids.iyer!, titleKey: "academics.notifySubstituteReleasedTitle" } });
    expect(told).toHaveLength(1);
  });

  it("EXTRA-P07: withdrawn by the office on the day, a lecture already begun or marked stays the substitute's record, as does one the register's Absent still needs covered", async () => {
    const lecture = async (dateKey: string, startMinute: number) =>
      (await db.lecture.create({ data: { schoolId: ids.college!, offeringId: ids.ANA!, dateKey, startMinute, endMinute: startMinute, substituteMembershipId: ids.nairM! }, select: { id: true } })).id;
    const tomorrow = addDaysToKey(TODAY, 1);
    const dayAfter = addDaysToKey(TODAY, 2);
    const leave = await db.leaveRequest.create({ data: { schoolId: ids.college!, teacherMembershipId: ids.raoM!, fromDateKey: addDaysToKey(TODAY, -1), toDateKey: dayAfter, kind: "CASUAL", reason: "ZZ", status: "APPROVED" }, select: { id: true } });
    const yesterday = await lecture(addDaysToKey(TODAY, -1), 600);
    const begun = await lecture(TODAY, 0);
    const later = await lecture(TODAY, 1439);
    const marked = await lecture(TODAY, 1438);
    await db.lectureAttendance.create({ data: { schoolId: ids.college!, lectureId: marked, studentMembershipId: ids.medicM!, status: "PRESENT", markedByMembershipId: ids.nairM!, clientId: `zz-gap-${STAMP}` } });
    const next = await lecture(tomorrow, 600);
    const absent = await lecture(dayAfter, 600);
    await db.staffAttendance.create({ data: { schoolId: ids.college!, membershipId: ids.raoM!, dateKey: dayAfter, status: "ABSENT", source: "OFFICE" } });
    expect((await cancelLeave(await as("admin", "ADMIN"), leave.id)).ok).toBe(true);
    const rows = await db.lecture.findMany({ where: { id: { in: [yesterday, begun, marked, later, next, absent] } }, select: { id: true, substituteMembershipId: true } });
    const held = new Map(rows.map((r) => [r.id, r.substituteMembershipId]));
    expect([yesterday, begun, marked, later, next, absent].map((id) => held.get(id))).toEqual([ids.nairM, ids.nairM, ids.nairM, null, null, ids.nairM]);
  });
});

describe("the staff month says what its percentage is of (STAFF-08)", () => {
  // November 2026: 25 working days, Monday to Saturday.
  const NOV: string[] = [];
  for (let d = "2026-11-01"; d <= "2026-11-30"; d = addDaysToKey(d, 1)) if (weekdayOfKey(d) !== 0) NOV.push(d);

  const fill = async (school: string, who: string) => {
    await db.staffAttendance.createMany({ data: NOV.slice(0, 12).map((dateKey) => ({ schoolId: ids[school]!, membershipId: ids[`${who}M`]!, dateKey, status: "PRESENT", source: "OFFICE" })) });
    await db.leaveRequest.create({ data: { schoolId: ids[school]!, teacherMembershipId: ids[`${who}M`]!, fromDateKey: NOV[12]!, toDateKey: NOV[21]!, kind: "CASUAL", reason: "ZZ", status: "APPROVED" } });
  };

  it("STAFF-08: 12 in, 10 on leave and 3 unmarked of 25 working days is 48 per cent, below the councils' 75", async () => {
    expect(NOV).toHaveLength(25);
    await fill("college", "medic");
    const month = staffMonthSchema.parse(await staffMonth(await as("admin", "ADMIN"), "2026-11"));
    const row = month.rows.find((r) => r.membershipId === ids.medicM)!;
    expect(row).toMatchObject({ present: 12, onLeave: 10, unmarked: 3, absent: 0, percent: 100 });
    expect(row.overWorkingDays).toEqual({ daysIn: 12, workingDays: 25, unmarked: 3, percent: 48 });
    expect(month.councilMinimum).toBe(75);
    const mine = myStaffAttendanceSchema.parse(await myStaffAttendance(await as("medic", "FACULTY"), "2026-11"));
    expect(mine.summary.overWorkingDays).toMatchObject({ percent: 48 });
    expect(mine.councilMinimum).toBe(75);
    // The councils ask it of teachers: an accounts officer's own page has the figure and not the councils' line.
    const clerk = await myStaffAttendance(await as("accounts", "ACCOUNTS"), "2026-11");
    expect(clerk.summary.overWorkingDays).toMatchObject({ workingDays: 25 });
    expect(clerk.councilMinimum).toBeUndefined();
  });

  it("STAFF-08: on the office's table a lecturer below the councils' figure is coloured and an accounts officer is not", async () => {
    await db.staffAttendance.createMany({ data: NOV.map((dateKey, i) => ({ schoolId: ids.college!, membershipId: ids.accountsM!, dateKey, status: i < 10 ? "PRESENT" : "ABSENT", source: "OFFICE" })) });
    await as("admin", "ADMIN");
    const html = await render(StaffAttendancePage({ searchParams: Promise.resolve({ month: "2026-11" }) }));
    expect(html).toContain('<span class="text-danger">48%</span>');
    expect(html).toContain('<span class="">40%</span>');
  });

  it("STAFF-08: the office's table and the person's own page show it, each figure with what it is a percentage of", async () => {
    await as("admin", "ADMIN");
    const office = await render(StaffAttendancePage({ searchParams: Promise.resolve({ month: "2026-11" }) }));
    expect(office).toContain(t("staffAttendance.columnPercentWorking"));
    expect(office).toContain(t("staffAttendance.columnPercentMarked"));
    expect(office).toContain("48%");
    expect(office).toContain(t("staffAttendance.councilNote", { minimum: 75 }));
    const ctx = await as("medic", "FACULTY");
    const own = await render(MyStaffAttendanceView({ ctx: ctx as never, requestedMonth: "2026-11", base: "/account/attendance" }));
    expect(own).toContain("48%");
    expect(own).toContain(t("staffAttendance.workingDaysOf", { days: 12, total: 25, unmarked: 3 }));
  });

  it("STAFF-08: the days before a person joined are not their working days", async () => {
    await db.staffRecord.create({ data: { schoolId: ids.college!, membershipId: ids.medicM!, joinedOn: new Date(`${NOV[1]}T00:00:00.000Z`) } });
    const month = await staffMonth(await as("admin", "ADMIN"), "2026-11");
    expect(month.rows.find((r) => r.membershipId === ids.medicM)!.overWorkingDays).toEqual({ daysIn: 11, workingDays: 24, unmarked: 3, percent: 46 });
  });

  it("STAFF-08: a school's month is as it was", async () => {
    await fill("school", "steacher");
    const month = await staffMonth(await as("sadmin", "ADMIN", "school"), "2026-11");
    const row = month.rows.find((r) => r.membershipId === ids.steacherM)!;
    expect(row).toMatchObject({ percent: 100, unmarked: 3 });
    expect(row.overWorkingDays).toBeUndefined();
    const html = await render(StaffAttendancePage({ searchParams: Promise.resolve({ month: "2026-11" }) }));
    expect(html).toContain(`>${t("staffAttendance.columnPercent")}</th>`);
    expect(html).not.toContain(t("staffAttendance.columnPercentWorking"));
  });
});

describe("the staff list names each person's own role (EXTRA-P16)", () => {
  it("EXTRA-P16: a lecturer, a head of department and the desks are not School admin", async () => {
    await as("head", "PRINCIPAL");
    const html = await render(StaffPage({ searchParams: Promise.resolve({}) }));
    const badges = (word: string) => html.split(`>${word}</span>`).length - 1;
    // One person each but for four lecturers; a college's office goes by the menu's name for it.
    expect(badges(t("role.admin"))).toBe(0);
    expect(badges(t("role.collegeAdmin"))).toBe(1);
    expect(badges(t("role.faculty"))).toBe(4);
  });
});
