/**
 * THE STAFF RECORD, THE STAFF CLOCK AND THE TAX MARK OF A COLLEGE (gap review of 22 December 2026), at a ZZ college, a
 * second one for pay and a ZZ school of this suite's own, made here and removed after.
 *
 *   - STAFF-05: a teacher's joining day stood in two records that never met; a new faculty record began as a regular
 *     assistant professor; part-time could not be said.
 *   - STAFF-07: one starting time for everybody; a check-in on a closed day was refused and a mark on one left out.
 *   - COUNCIL-17 (the staff form's part): no subject for a teacher of the foundations of education.
 *   - EXTRA-M07: somebody from whom professional tax is not due could not be marked.
 *   - STAFF-1 to STAFF-3: the points second readers left.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";
import { adminPeopleSchema, facultyRecordSaveSchema, facultyRecordsSchema, myStaffAttendanceSchema, PUNCH_HEADERS, staffMonthSchema, staffRecordViewSchema, staffRegisterSchema, type PayslipView, type SalaryComponentCode } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";
import { todayKey } from "@/lib/dates";
import { facultyRecords, saveFacultyRecord } from "@/lib/iqac";
import { snapshotOf } from "@/lib/faculty-profile";
import { staffOf, yearsHere } from "@/lib/on-the-rolls";
import { setStaffRecord, staffRecordFor, type StaffRecordInput } from "@/lib/staff-records";
import { checkIn, markStaffRegister, myStaffAttendance, recordStaffCheckIn, saveStaffAttendanceSettings, staffMonth, staffMonthCsvRows, staffRegister } from "@/lib/staff-attendance";
import { receivePunches, registerDevice, saveBadge } from "@/lib/attendance-devices";
import { signPunches } from "@/lib/punch-signature";
import { draftRun, listSalaries, lockRun, savePayrollSettings, saveSalary, saveStructure } from "@/lib/payroll";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import FacultyRecordsPage from "@/app/(app)/admin/faculty-records/page";
import SalariesPage from "@/app/(app)/admin/payroll/salaries/page";
import { saveFacultyRecordAction } from "@/app/(app)/iqac/actions";
import { StaffRecordPanel } from "@/app/(app)/admin/people/staff-record-panel";
import { StaffLeavingPanel } from "@/app/(app)/admin/people/staff-leaving-panel";
import { MyStaffAttendanceView } from "@/app/(app)/teacher/attendance/me/view";
import { GET as peopleGet } from "@/app/api/v1/admin/people/route";
import { GET as staffRecordGet } from "@/app/api/v1/admin/people/[membershipId]/staff-record/route";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh() {}, push() {}, replace() {}, prefetch() {} }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

(globalThis as { React?: typeof React }).React = React;
const t = translator("en");
const draw = (node: React.ReactElement) => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, node)));

const db = new PrismaClient();
const STAMP = Date.now();
const TODAY = todayKey("Asia/Kolkata");
const ids: Record<string, string> = {};
const people: string[] = [];
const ist = (day: string, clock: string) => new Date(`${day}T${clock}:00+05:30`);
const onDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

async function as(who: string, role: string, school = "college"): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(ids[who]!, { schoolId: ids[school]!, role: role as never });
  return (await getSession())!;
}
const admin = () => as("admin", "ADMIN");
async function person(who: string, role: string, school = "college", joinedAt = "2025-12-01"): Promise<void> {
  ids[who] = (await db.user.create({ data: { name: `ZZ Staffing ${who}`, email: `zz-gap-staffing-${who.toLowerCase()}-${STAMP}@test.invalid` }, select: { id: true } })).id;
  people.push(ids[who]!);
  ids[`${who}M`] = (await db.membership.create({ data: { userId: ids[who]!, schoolId: ids[school]!, role, status: "ACTIVE", joinedAt: onDay(joinedAt) }, select: { id: true } })).id;
}
/** The whole staff record as both forms send it, with what a case changes. */
const RECORD: StaffRecordInput = { staffNumber: null, designation: null, qualification: null, joinedOnKey: null, birthdateKey: null, serviceJoinedOnKey: null, leaveDaysPerYear: null, gender: null, socialCategory: null, academicQualification: null, professionalQualification: null, appointmentType: null, appointedSubject: null };
const saveStaff = async (who: string, over: StaffRecordInput) => setStaffRecord(await admin(), ids[`${who}M`]!, { ...RECORD, ...over });
const faculty = (who: string, over: Record<string, unknown> = {}) => facultyRecordSaveSchema.parse({ membershipId: ids[`${who}M`], designation: "PROFESSOR", appointment: "REGULAR", highestQualification: "PHD", ...over });
const itemOf = async (who: string) => facultyRecordsSchema.parse(await facultyRecords(await admin())).items.find((i) => i.membershipId === ids[`${who}M`])!;
const daysOn = async (who: string) => {
  const [s, f] = await Promise.all([db.staffRecord.findUnique({ where: { membershipId: ids[`${who}M`] } }), db.facultyRecord.findUnique({ where: { membershipId: ids[`${who}M`] } })]);
  return [s?.joinedOn?.toISOString().slice(0, 10) ?? null, f?.joinedOn ?? null];
};

beforeAll(async () => {
  // Noon of the day the suite calls today: just after midnight three punches of the last minutes fell on the day before (24 December 2026).
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T12:00:00+05:30`), shouldAdvanceTime: true });
  const school = async (tag: string, kind: string) =>
    (await db.school.create({ data: { name: `ZZ Gap staffing ${tag} ${STAMP}`, slug: `zz-gap-staffing-${tag.toLowerCase()}-${STAMP}`, code: `ZGF${tag[0]}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-staffing-${tag.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, teachingDays: "1,2,3,4,5,6", staffCheckInMinute: 540, staffLateGraceMinutes: 10 }, select: { id: true } })).id;
  ids.college = await school("College", "COLLEGE");
  ids.pay = await school("Pay", "COLLEGE");
  ids.school = await school("School", "SCHOOL");
  await db.schoolModule.createMany({ data: [{ schoolId: ids.college, module: "IQAC" }, { schoolId: ids.pay, module: "PAYROLL" }] });
  await person("admin", "ADMIN");
  for (const who of ["kulkarni", "promoted", "differs", "newcomer", "guest", "method", "late", "profile"]) await person(who, "FACULTY");
  for (const who of ["librarian", "evening"]) await person(who, "LIBRARIAN");
  await person("warden", "WARDEN");
  await person("sadmin", "ADMIN", "school");
  await person("steacher", "TEACHER", "school");
  await person("padmin", "ADMIN", "pay");
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  for (const id of [ids.college, ids.pay, ids.school]) {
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

describe("STAFF-05: one joining day in two records", () => {
  it("counts a teacher who joined on 1 June 2016 from that day, not from the account of 1 December 2025", async () => {
    await saveStaff("kulkarni", { joinedOnKey: "2016-06-01" });
    await saveFacultyRecord(await admin(), faculty("kulkarni", { joinedOn: null }));
    // The returns' own reader: 10 years to 31 May 2026, not 0.5.
    const p = (await staffOf(ids.college!, ["FACULTY"], "Asia/Kolkata")).find((x) => x.id === ids.kulkarniM)!;
    expect(yearsHere(p, onDay("2026-05-31"))).toBeCloseTo(10, 1);
    const item = await itemOf("kulkarni");
    expect(item.joinedOn).toBe("2016-06-01");
    expect(item.experienceYears).toBeCloseTo((Date.now() - Date.parse("2016-06-01T00:00:00Z")) / (365.25 * 86_400_000), 1);
    expect((await snapshotOf(ids.college!, ids.kulkarniM!, onDay("2026-05-31")))!.experienceYears).toBe(10);
  });

  it("keeps a day corrected on either form in both records", async () => {
    await saveStaff("promoted", { joinedOnKey: "2018-07-02" });
    await saveFacultyRecord(await admin(), faculty("promoted", { joinedOn: "2018-07-02" }));
    await saveStaff("promoted", { joinedOnKey: "2018-06-01" });
    expect(await daysOn("promoted")).toEqual(["2018-06-01", "2018-06-01"]);
    await saveFacultyRecord(await admin(), faculty("promoted", { joinedOn: "2017-06-01" }));
    expect(await daysOn("promoted")).toEqual(["2017-06-01", "2017-06-01"]);
    // The first day given on the returns' form reaches the office's record, which letters and pay read.
    await saveFacultyRecord(await admin(), faculty("newcomer", { joinedOn: "2026-06-15" }));
    expect(await daysOn("newcomer")).toEqual(["2026-06-15", "2026-06-15"]);
    await expect(saveFacultyRecord(await admin(), faculty("newcomer", { joinedOn: "2099-01-01" }))).rejects.toMatchObject({ key: "staff.joinedInFuture" });
    // A caller that does not name the day takes it from neither.
    await saveFacultyRecord(await admin(), faculty("newcomer"));
    expect(await daysOn("newcomer")).toEqual(["2026-06-15", "2026-06-15"]);
    // Taken away on one form, where both had the same day, it is taken from both.
    await saveStaff("newcomer", {});
    expect(await daysOn("newcomer")).toEqual([null, null]);
  });

  it("shows two days that differ already on both forms and settles neither until the office corrects one", async () => {
    await db.staffRecord.create({ data: { schoolId: ids.college!, membershipId: ids.differsM!, designation: "Associate Professor", joinedOn: onDay("2016-06-01") } });
    await db.facultyRecord.create({ data: { schoolId: ids.college!, membershipId: ids.differsM!, designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: "PG", joinedOn: "2018-06-01" } });
    const page = async () => draw(await FacultyRecordsPage({ searchParams: Promise.resolve({}) }));
    await admin();
    const html = await page();
    expect(html).toContain(t("staff.joiningDaysDiffer"));
    expect(html).toContain("Associate Professor");
    const view = staffRecordViewSchema.parse(await (await staffRecordGet(new Request("http://test/x"), { params: Promise.resolve({ membershipId: ids.differsM! }) })).json());
    expect(view.record.joinedOnKey).toBe("2016-06-01");
    expect(view.facultyRecord).toEqual({ designation: "ASSISTANT_PROFESSOR", joinedOn: "2018-06-01" });
    // A save that leaves the day as its own form showed it says nothing about the other.
    await saveStaff("differs", { designation: "Associate Professor", joinedOnKey: "2016-06-01" });
    expect(await daysOn("differs")).toEqual(["2016-06-01", "2018-06-01"]);
    await saveFacultyRecord(await admin(), faculty("differs", { joinedOn: "2018-06-01" }));
    expect(await daysOn("differs")).toEqual(["2016-06-01", "2018-06-01"]);
    // The wrong one corrected: both agree, and the warning is gone.
    await saveFacultyRecord(await admin(), faculty("differs", { joinedOn: "2016-06-01" }));
    expect(await daysOn("differs")).toEqual(["2016-06-01", "2016-06-01"]);
    expect(await page()).not.toContain(t("staff.joiningDaysDiffer"));
  });

  it("shows the staff record beside it to the office alone, not to the quality cell", async () => {
    await person("cell", "IQAC");
    await saveStaff("kulkarni", { designation: "Professor", joinedOnKey: "2016-06-01" });
    expect((await itemOf("kulkarni")).staffRecord).toMatchObject({ designation: "Professor", joinedOn: "2016-06-01" });
    const read = facultyRecordsSchema.parse(await facultyRecords(await as("cell", "IQAC"))).items.find((i) => i.membershipId === ids.kulkarniM)!;
    expect([read.staffRecord, read.joinedOn]).toEqual([null, "2016-06-01"]);
  });

  it("starts each list of a new record at Choose, and a save with nothing chosen is refused", async () => {
    await admin();
    const html = draw(await FacultyRecordsPage({ searchParams: Promise.resolve({}) }));
    const card = html.slice(html.indexOf(`faculty-${ids.methodM}`)).split("</form>")[0]!;
    for (const field of ["designation", "appointment", "highestQualification"]) {
      const select = card.slice(card.indexOf(`name="${field}"`)).split("</select>")[0]!;
      expect(select, field).toContain(`<option value="" selected="">${t("collegeOffice.choose")}</option>`);
    }
    const form = new FormData();
    for (const [k, v] of Object.entries({ back: "/admin/faculty-records", membershipId: ids.methodM!, designation: "", appointment: "", highestQualification: "" })) form.set(k, v);
    await saveFacultyRecordAction(null as never, form).catch(() => {});
    expect(await db.facultyRecord.count({ where: { membershipId: ids.methodM! } })).toBe(0);
  });

  it("takes part-time, tells an installed phone one of its four words, and keeps it when that phone's word comes back", async () => {
    await saveFacultyRecord(await admin(), faculty("guest", { appointment: "VISITING", appointmentExact: "PART_TIME", joinedOn: "2024-06-03" }));
    const item = await itemOf("guest");
    expect([item.appointment, item.appointmentExact]).toEqual(["VISITING", "PART_TIME"]);
    const before = (await facultyRecords(await admin())).ratio.fullTime;
    await saveFacultyRecord(await admin(), faculty("guest", { appointment: "VISITING", joinedOn: "2024-06-03" }));
    expect((await itemOf("guest")).appointmentExact).toBe("PART_TIME");
    // Neither part-time nor visiting is full-time; a regular appointment is.
    await saveFacultyRecord(await admin(), faculty("guest", { appointment: "REGULAR", joinedOn: "2024-06-03" }));
    const after = await facultyRecords(await admin());
    expect(after.items.find((i) => i.membershipId === ids.guestM)!.appointmentExact).toBe("REGULAR");
    expect(after.ratio.fullTime).toBe(before + 1);
  });

  it("keeps the department of a record the office saves again, which its form does not ask", async () => {
    const dept = (await db.department.create({ data: { schoolId: ids.college!, code: `ZGF${String(STAMP).slice(-4)}`, name: "ZZ Gap Physics" }, select: { id: true } })).id;
    await saveFacultyRecord(await admin(), faculty("profile", { departmentId: dept, joinedOn: "2020-06-01" }));
    const form = new FormData();
    for (const [k, v] of Object.entries({ back: "/admin/faculty-records", membershipId: ids.profileM!, designation: "PROFESSOR", appointment: "CONTRACT", highestQualification: "PHD", joinedOn: "2020-06-01" })) form.set(k, v);
    await admin();
    await saveFacultyRecordAction(null as never, form).catch(() => {});
    expect(await db.facultyRecord.findUnique({ where: { membershipId: ids.profileM! }, select: { appointment: true, departmentId: true } })).toEqual({ appointment: "CONTRACT", departmentId: dept });
  });
});

describe("COUNCIL-17: the subjects a college adds to the staff form", () => {
  it("takes the foundations of education at a college and refuses it at a school, whose list is as it was", async () => {
    expect(await saveStaff("method", { appointedSubject: "FOUNDATIONS_OF_EDUCATION" })).toEqual({ ok: true });
    expect((await staffRecordFor(await admin(), ids.methodM!))!.appointedSubject).toBe("FOUNDATIONS_OF_EDUCATION");
    expect(await setStaffRecord(await as("sadmin", "ADMIN", "school"), ids.steacherM!, { ...RECORD, appointedSubject: "FOUNDATIONS_OF_EDUCATION" })).toEqual({ ok: false, errorKey: "staff.badCode" });
    const initial = { staffNumber: "", designation: "", qualification: "", joinedOnKey: "", birthdateKey: "", serviceJoinedOnKey: "", leaveDaysPerYear: "", gender: "", socialCategory: "", academicQualification: "", professionalQualification: "", appointmentType: "", appointedSubject: "" };
    const panel = (over: object) => draw(React.createElement(StaffRecordPanel, { membershipId: "x", name: "ZZ", initial: { ...initial, ...over }, onClose() {} }));
    const college = panel({ college: { checkInMinute: 780, facultyRecord: null } });
    for (const code of ["FOUNDATIONS_OF_EDUCATION", "HEALTH_PHYSICAL_EDUCATION", "PERFORMING_FINE_ARTS"]) {
      expect(college).toContain(`value="${code}"`);
      expect(panel({})).not.toContain(code);
    }
    expect(college).toContain('value="13:00"');
    expect(panel({})).not.toContain(t("staff.ownStart"));
  });
});

describe("STAFF-07: a person's own starting time and duty on a closed day", () => {
  it("marks an evening librarian who starts at 13:00 and checks in at 12:55 present, not late", async () => {
    expect(await saveStaff("librarian", { checkInMinute: 780 })).toEqual({ ok: true });
    const at = (who: string, day: string, clock: string) => recordStaffCheckIn({ schoolId: ids.college!, membershipId: ids[`${who}M`]!, at: ist(day, clock), byUserId: null });
    expect(await at("librarian", "2026-11-03", "12:55")).toMatchObject({ created: true, status: "PRESENT", late: false });
    expect(await at("librarian", "2026-11-04", "13:11")).toMatchObject({ status: "LATE", late: true });
    // Everybody else keeps the college's 09:00 and ten minutes.
    expect(await at("evening", "2026-11-03", "12:55")).toMatchObject({ status: "LATE" });
    const reg = staffRegisterSchema.parse(await staffRegister(await admin(), "2026-11-03"));
    const row = (who: string) => reg.rows.find((r) => r.membershipId === ids[`${who}M`])!;
    expect([row("librarian").status, row("librarian").ownCheckInMinute, row("evening").ownCheckInMinute]).toEqual(["PRESENT", 780, undefined]);
    // A save from a phone in use sends no starting time: it stays.
    await saveStaff("librarian", { designation: "Librarian" });
    expect((await staffRecordFor(await admin(), ids.librarianM!))!.checkInMinute).toBe(780);
    expect(await saveStaff("librarian", { checkInMinute: 1440 })).toEqual({ ok: false, errorKey: "staff.badCode" });
  });

  it("reads today's check-in again when the person's time or the college's changes", async () => {
    const minuteNow = 14 * 60;
    await db.staffAttendance.create({ data: { schoolId: ids.college!, membershipId: ids.lateM!, dateKey: TODAY, status: "LATE", source: "SELF", checkedInAt: ist(TODAY, "13:55") } });
    // Whatever day the suite runs on, it is a working day here.
    await db.school.update({ where: { id: ids.college! }, data: { teachingDays: "0,1,2,3,4,5,6" } });
    const status = async () => (await staffRegister(await admin(), TODAY)).rows.find((r) => r.membershipId === ids.lateM)!.status;
    await saveStaff("late", { checkInMinute: minuteNow });
    expect(await status()).toBe("PRESENT");
    await saveStaffAttendanceSettings(await admin(), { checkInMinute: 541, lateGraceMinutes: 10 });
    expect(await status()).toBe("PRESENT");
    await saveStaff("late", { checkInMinute: null });
    expect(await status()).toBe("LATE");
    await saveStaffAttendanceSettings(await admin(), { checkInMinute: 540, lateGraceMinutes: 10 });
    await db.school.update({ where: { id: ids.college! }, data: { teachingDays: "1,2,3,4,5,6" } });
  });

  it("keeps a warden's Sunday as duty: never late, in no working day, counted by itself on every screen", async () => {
    const sunday = "2026-11-08";
    expect(await recordStaffCheckIn({ schoolId: ids.college!, membershipId: ids.wardenM!, at: ist(sunday, "18:30"), byUserId: null })).toMatchObject({ created: true, status: "PRESENT", late: false, duty: true });
    // A mark the office made by hand on another Sunday counts there too.
    await markStaffRegister(await admin(), { date: "2026-11-15", entries: [{ membershipId: ids.wardenM!, status: "PRESENT" }] });
    const reg = staffRegisterSchema.parse(await staffRegister(await admin(), sunday));
    expect(reg.rows.find((r) => r.membershipId === ids.wardenM)).toMatchObject({ status: "PRESENT", duty: true });
    expect(reg.counts.late).toBe(0);
    const month = staffMonthSchema.parse(await staffMonth(await admin(), "2026-11"));
    expect(month.rows.find((r) => r.membershipId === ids.wardenM)).toMatchObject({ dutyDays: 2, present: 0, late: 0, workingDays: 25 });
    const mine = myStaffAttendanceSchema.parse(await myStaffAttendance(await as("warden", "WARDEN"), "2026-11"));
    expect(mine.summary.dutyDays).toBe(2);
    expect(mine.days.find((d) => d.dateKey === sunday)).toMatchObject({ status: "PRESENT", closed: true, duty: true });
    const csv = await staffMonthCsvRows(await admin(), "2026-11");
    // After it, the figures the page shows over working days: a college's file ends with them.
    expect(csv.headers.slice(-4)).toEqual(["duty_days", "unmarked", "working_days", "percent_of_working_days"]);
    expect(csv.rows.find((r) => r.name === "ZZ Staffing warden")).toMatchObject({ duty_days: 2, present: 0 });
  });

  it("offers the check-in on a closed day to a college's staff and says what it means; a school refuses it as before", async () => {
    for (const id of [ids.college!, ids.school!]) await db.holiday.create({ data: { schoolId: id, name: "ZZ Founder's day", startDateKey: TODAY, endDateKey: TODAY, kind: "HOLIDAY" } });
    const ctx = await as("warden", "WARDEN");
    expect((await myStaffAttendance(ctx)).canCheckIn).toBe(true);
    expect(draw(await MyStaffAttendanceView({ ctx: ctx as never, requestedMonth: undefined, base: "/x" }))).toContain(t("staffAttendance.dutyToday"));
    expect(await checkIn(ctx)).toMatchObject({ status: "PRESENT", late: false, duty: true });
    const teacher = await as("steacher", "TEACHER", "school");
    expect((await myStaffAttendance(teacher)).canCheckIn).toBe(false);
    await expect(checkIn(teacher)).rejects.toMatchObject({ key: "staffAttendance.refuseClosed" });
    expect(await setStaffRecord(await as("sadmin", "ADMIN", "school"), ids.steacherM!, { ...RECORD, checkInMinute: 780 })).toEqual({ ok: false, errorKey: "staff.badCode" });
  });

  it("keeps a punch at the gate on a closed day, by the person's own time on an open one, and shows the last one out", async () => {
    const zone = "Asia/Kolkata";
    // Yesterday's and today's punches are recent; today is a holiday here since the case before.
    const issued = await registerDevice(await admin(), { name: "ZZ Gate", kind: "RFID", location: "Main gate", scope: "BOTH" } as never);
    await saveBadge(await admin(), { code: "ZZG1", membershipId: ids.librarianM! });
    const now = new Date();
    const send = async (punches: object[]) => {
      const raw = JSON.stringify({ punches });
      const ts = String(Math.floor(now.getTime() / 1000));
      const answer = await receivePunches(ids.college!, new Headers({ [PUNCH_HEADERS.device]: issued.device.id, [PUNCH_HEADERS.timestamp]: ts, [PUNCH_HEADERS.signature]: signPunches(issued.key, ts, raw) }), raw, now);
      return (answer.body as { results: { outcome: string }[] }).results.map((r) => r.outcome);
    };
    const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
    expect(await send([{ id: "in-1", code: "ZZG1", at: at(3), direction: "IN" }, { id: "out-1", code: "ZZG1", at: at(2), direction: "OUT" }, { id: "out-2", code: "ZZG1", at: at(1), direction: "OUT" }])).toEqual(["APPLIED", "LOGGED", "LOGGED"]);
    const day = todayKey(zone, new Date(now.getTime() - 60_000));
    const row = (await staffRegister(await admin(), day)).rows.find((r) => r.membershipId === ids.librarianM)!;
    expect(row).toMatchObject({ status: "PRESENT", duty: true, lastOutAt: at(1) });
  });
});

describe("STAFF-1: the unmarked days of somebody who joined inside the month", () => {
  it("counts the two unmarked figures of one page from the joining day", async () => {
    // Joined on Monday 16 November: thirteen of the month's twenty-five working days are theirs. Two are marked.
    await saveStaff("evening", { joinedOnKey: "2026-11-16" });
    await db.staffAttendance.deleteMany({ where: { membershipId: ids.eveningM! } });
    await db.staffAttendance.createMany({ data: ["2026-11-16", "2026-11-17"].map((dateKey) => ({ schoolId: ids.college!, membershipId: ids.eveningM!, dateKey, status: "PRESENT", source: "OFFICE" })) });
    const row = (await staffMonth(await admin(), "2026-11")).rows.find((r) => r.membershipId === ids.eveningM)!;
    expect(row.overWorkingDays).toEqual({ daysIn: 2, workingDays: 13, unmarked: 11, percent: 15 });
    expect([row.unmarked, row.workingDays, row.present]).toEqual([11, 13, 2]);
    const ctx = await as("evening", "LIBRARIAN");
    const mine = await myStaffAttendance(ctx, "2026-11");
    expect(mine.days.filter((d) => !d.status && !d.closed)).toHaveLength(11);
    const html = draw(await MyStaffAttendanceView({ ctx: ctx as never, requestedMonth: "2026-11", base: "/x" }));
    expect(html).toContain(t("staffAttendance.unmarkedDays", { count: 11 }));
    expect(html).not.toContain(t("staffAttendance.unmarkedDays", { count: 23 }));
  });

  it("stops both at the leaving day", async () => {
    await db.membership.update({ where: { id: ids.eveningM! }, data: { leftAt: new Date("2026-11-20T12:00:00.000Z") } });
    const row = (await staffMonth(await admin(), "2026-11")).rows.find((r) => r.membershipId === ids.eveningM)!;
    expect([row.unmarked, row.overWorkingDays!.unmarked, row.workingDays]).toEqual([3, 3, 5]);
  });
});

describe("STAFF-3: full pay within two working days, and whom it reaches", () => {
  it("is not said at an institution of the Government, and elsewhere says whom it leaves out", async () => {
    const panel = (government: boolean) => draw(React.createElement(StaffLeavingPanel, { membershipId: "x", name: "ZZ", government, onClose() {} }));
    expect(panel(true)).not.toMatch(/two working days/);
    expect(panel(false)).toMatch(/two working days; an institution of the Government is outside this rule/);
    const told = async () => {
      await admin();
      return adminPeopleSchema.parse(await (await peopleGet(new Request("http://test/api/v1/admin/people") as never)).json()).government;
    };
    expect(await told()).toBe(false);
    await db.school.update({ where: { id: ids.college! }, data: { managementType: "GOVT" } });
    expect(await told()).toBe(true);
  });
});

/* The pay desk's own, apart from the rest. */
describe("EXTRA-M07 and STAFF-2: professional tax that is not due, and what the arrears box sets", () => {
  const rs = (n: number) => n * 100;
  const c = (code: SalaryComponentCode) => ({ code, label: "", formula: "FIXED" as const, value: 0 });
  const payAdmin = () => as("padmin", "ADMIN", "pay");
  const salary = (structureId: string, from: string, over: object = {}) => ({ membershipId: ids.clerkM!, structureId, effectiveFrom: from, basicPaise: rs(20_000), overrides: {}, pfUan: "", esiNumber: "", pan: "", bankAccount: "", bankIfsc: "", bankName: "", paymentMode: "CASH" as const, ...over });
  const slipOf = (run: { slips: PayslipView[] | null }) => run.slips!.find((s) => s.membershipId === ids.clerkM)!;
  const tax = (s: PayslipView) => (s.lines.find((l) => l.code === "PT")?.paise ?? 0) / 100;
  let structure = "";
  beforeAll(async () => {
    const ctx = await payAdmin();
    await savePayrollSettings(ctx, { pfEnabled: false, pfOnFullBasic: false, esiEnabled: false, ptState: "MH", employerName: "", pfEstablishmentCode: "", esiEmployerCode: "" });
    structure = (await saveStructure(ctx, { name: "ZZ Basic and the tax", components: [c("BASIC"), c("PT")] })).id;
    await person("clerk", "ACCOUNTS", "pay");
    await db.staffRecord.create({ data: { schoolId: ids.pay!, membershipId: ids.clerkM!, designation: "Clerk", gender: null } });
    await saveSalary(ctx, salary(structure, "2026-01-01"));
  });

  it("takes ₹200 from a clerk on ₹20,000 with no gender on record and says so; marked not due it takes nothing and the warning is silent", async () => {
    const ctx = await payAdmin();
    let slip = slipOf(await draftRun(ctx, "2026-10"));
    expect(tax(slip)).toBe(200);
    expect(slip.warnings).toContain("NO_GENDER");
    await lockRun(ctx, "2026-10");
    await draftRun(ctx, "2026-11");
    await saveSalary(ctx, salary(structure, "2026-11-01", { ptNotDue: true }));
    // The draft drawn before still holds the tax and says that it must be drawn again.
    const { runView } = await import("@/lib/payroll");
    slip = slipOf(await runView(ctx, "2026-11"));
    expect([tax(slip), slip.warnings]).toEqual([200, ["PAY_REDRAW", "PT_REDRAW"]]);
    slip = slipOf(await draftRun(ctx, "2026-11"));
    expect([tax(slip), slip.warnings, slip.netPaise]).toEqual([0, [], rs(20_000)]);
    // The locked month keeps its figures.
    expect(tax(slipOf(await runView(ctx, "2026-10")))).toBe(200);
  });

  it("is dated and stays as it was when a save leaves it out; taken back, the draft says so", async () => {
    const ctx = await payAdmin();
    const { runView } = await import("@/lib/payroll");
    await saveSalary(ctx, salary(structure, "2026-12-01"));
    expect((await listSalaries(ctx)).staff.find((s) => s.membershipId === ids.clerkM)!.salary!.ptNotDue).toBe(true);
    expect(tax(slipOf(await draftRun(ctx, "2026-12")))).toBe(0);
    expect(tax(slipOf(await draftRun(ctx, "2026-09")))).toBe(200);
    await saveSalary(ctx, salary(structure, "2026-12-01", { ptNotDue: false }));
    const slip = slipOf(await runView(ctx, "2026-12"));
    expect([tax(slip), slip.warnings]).toEqual([0, ["PAY_REDRAW", "PT_REDRAW"]]);
  });

  it("a teacher whose joining day stands on the faculty record alone, 16 November, is paid 15 days of November and none before; the leaving step knows the day too", async () => {
    await person("mid", "FACULTY", "pay", "2026-11-20");
    await db.staffRecord.create({ data: { schoolId: ids.pay!, membershipId: ids.midM!, designation: "Lecturer", gender: "MALE" } });
    await db.facultyRecord.create({ data: { schoolId: ids.pay!, membershipId: ids.midM!, designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: "PG", joinedOn: "2026-11-16" } });
    const ctx = await payAdmin();
    await saveSalary(ctx, { ...salary(structure, "2026-10-01"), membershipId: ids.midM! });
    const paid = (run: { slips: PayslipView[] | null }) => run.slips!.find((s) => s.membershipId === ids.midM)?.paidDays ?? null;
    expect(paid(await draftRun(ctx, "2026-11"))).toBe(15);
    expect(paid(await draftRun(ctx, "2026-12"))).toBe(31);
    // Joined on the 16th by the record, on the 20th by the account: a last day of the 18th is after joining, one of the 15th is not.
    const { recordStaffLeaving } = await import("@/lib/staff-leaving");
    expect(await recordStaffLeaving(await payAdmin(), ids.midM!, { lastDay: "2026-11-15", reason: "RESIGNED" })).toMatchObject({ ok: false, errorKey: "refusal.leaveBeforeJoin" });
    expect(await recordStaffLeaving(await payAdmin(), ids.midM!, { lastDay: "2026-11-18", reason: "RESIGNED" })).toMatchObject({ ok: true });
  });

  it("asks for no reason and hints at none, on the page and in the log", async () => {
    await payAdmin();
    const html = draw(await SalariesPage({ searchParams: Promise.resolve({}) } as never));
    expect(html).toContain('name="ptNotDue"');
    expect(html).toContain(t("payroll.ptNotDue"));
    const words = html.replace(/<[^>]*>/g, " ");
    expect(words).toContain(t("payroll.fieldPtHint").split('"').at(-1)!);
    expect(words).not.toMatch(/disab|handicap|exempt|certificate|why|reason/i);
    const log = await db.auditLog.findMany({ where: { schoolId: ids.pay!, action: "payroll.salary.save" }, select: { meta: true } });
    expect(log.length).toBeGreaterThan(2);
    expect(JSON.stringify(log)).not.toMatch(/ptNotDue/);
  });

  it("STAFF-2: the box beside the arrears says all that its figure sets", () => {
    expect(t("payroll.fieldArrearsPf")).toBe("Of the arrears, wages for PF, ESI and the limit on deductions");
    for (const l of ["hi", "mr"] as const) expect(translator(l)("payroll.fieldArrearsPf")).toMatch(/ईएसआ/);
  });
});
