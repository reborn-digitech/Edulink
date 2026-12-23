/**
 * WHAT A COLLEGE STUDENT AND THEIR GUARDIAN SEE FIRST, and the rolls of the service scheme and the cadet corps
 * (22 December 2026), on ZZ institutions of this suite's own, removed afterwards by the ids collected.
 *
 * EXTRA-P01: the student's home, and a minor's guardian's, read the school's day register and grid, which a college
 * does not keep: they now say today's lectures with rooms, attendance by course and the next examination.
 * EXTRA-P10: the phone's week and the guardian's phone home read the same school sources, or refused.
 * EXTRA-K02: a student who left the college stayed on the unit's roll, was counted and was credited hours.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PrismaClient } from "@prisma/client";

const state = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, has: () => false, set: () => undefined, delete: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/tenancy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tenancy")>()),
  requireRole: async () => state.ctx,
  requireParent: async () => state.ctx,
}));

import { familyParentOverviewSchema, familyStudentOverviewSchema, familyTimetableSchema } from "@edulink/contracts";
import StudentHome from "@/app/(app)/student/page";
import ParentDashboard from "@/app/(app)/parent/page";
import { familyTimetable, parentOverview, studentOverview } from "@/lib/api-reads/family";
import { addCorpsActivity, corpsDesk, enrolInCorps } from "@/lib/corps";
import { homeFigures } from "@/lib/stream-home";
import { corpsSummary } from "@/lib/stream-summaries";
import { currentRecordsYear } from "@/lib/stream-records";
import { setStudentConsent } from "@/lib/student-consent";
import { addDaysToKey, todayKey, weekdayOfKey } from "@/lib/dates";
import { academicYearWindow } from "@edulink/contracts";
import type { ActiveContext } from "@/lib/session";

(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const SUFFIX = String(STAMP).slice(-6);
const TZ = "Asia/Kolkata";
const TODAY = todayKey(TZ);
const D = (n: number) => addDaysToKey(TODAY, n);
const ids: Record<string, string> = {};
const schools: string[] = [];
const users: string[] = [];
const PREFS = { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } as const;
const ctxOf = (userId: string, role: string, schoolId: string | null, membershipId: string | null) =>
  ({ sessionId: "t", membershipId, schoolId, role, user: { id: userId, name: "ZZ", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: PREFS } }) as unknown as ActiveContext & { role: never; schoolId: string; membershipId: string };
const yearsAgo = (years: number) => new Date(Date.UTC(new Date().getUTCFullYear() - years, new Date().getUTCMonth(), 1) - 40 * 86_400_000);

async function user(who: string, data: { birthdate?: Date; isMinor?: boolean } = {}): Promise<string> {
  const id = (await db.user.create({ data: { name: `ZZ Gap Home ${who}`, email: `zz-gap-home-${who.toLowerCase()}-${STAMP}@test.invalid`, isMinor: false, ...data }, select: { id: true } })).id;
  users.push(id);
  ids[who] = id;
  return id;
}
async function member(who: string, schoolId: string, role: string, data: { birthdate?: Date; isMinor?: boolean } = {}): Promise<string> {
  const userId = await user(who, data);
  ids[`${who}M`] = (await db.membership.create({ data: { userId, schoolId, role, status: "ACTIVE", joinedAt: new Date("2020-06-01T06:00:00Z") }, select: { id: true } })).id;
  return ids[`${who}M`]!;
}
async function school(who: string, kind: string): Promise<string> {
  const id = (await db.school.create({ data: { name: `ZZ Gap Home ${who} ${STAMP}`, slug: `zz-gap-home-${who.toLowerCase()}-${STAMP}`, code: `ZG${who[0]}${who.length}${SUFFIX}`, contactEmail: `zz-gap-home-${who.toLowerCase()}-s-${STAMP}@test.invalid`, timezone: TZ, teachingDays: "0,1,2,3,4,5,6", kind, streamsJson: kind === "COLLEGE" ? JSON.stringify(["COMMERCE"]) : undefined, verifiedAt: new Date() }, select: { id: true } })).id;
  schools.push(id);
  ids[who] = id;
  return id;
}

/** The page as HTML: its async server parts awaited in place, since react-dom/server's static render cannot. */
async function html(page: Promise<React.ReactNode> | React.ReactNode): Promise<string> {
  const settle = async (node: React.ReactNode): Promise<React.ReactNode> => {
    if (Array.isArray(node)) return Promise.all(node.map(settle)) as unknown as React.ReactNode;
    if (!React.isValidElement(node)) return node;
    const el = node as React.ReactElement<Record<string, unknown>>;
    if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") return settle(await (el.type as unknown as (p: unknown) => Promise<React.ReactNode>)(el.props));
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(el.props)) if (k === "children" || React.isValidElement(v)) props[k] = await settle(v as React.ReactNode);
    return React.cloneElement(el, props);
  };
  return renderToStaticMarkup((await settle(await page)) as React.ReactElement).replace(/&#x27;/g, "'");
}

beforeAll(async () => {
  const c = await school("College", "COLLEGE");
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS", "IQAC"].map((module) => ({ schoolId: c, module })) });
  // Asha is an adult; Ravi is under eighteen; each has a guardian.
  await member("Asha", c, "STUDENT", { birthdate: yearsAgo(20) });
  await member("Ravi", c, "STUDENT", { birthdate: yearsAgo(17), isMinor: true });
  await member("Faculty", c, "FACULTY");
  await member("Substitute", c, "FACULTY");
  await member("Office", c, "ADMIN");
  await user("Mother");
  await user("Father");
  await db.guardianship.create({ data: { parentUserId: ids.Mother!, studentMembershipId: ids.AshaM!, studentSchoolId: c, relation: "PARENT", status: "ACTIVE" } });
  await db.guardianship.create({ data: { parentUserId: ids.Father!, studentMembershipId: ids.RaviM!, studentSchoolId: c, relation: "PARENT", status: "ACTIVE" } });

  const dept = await db.department.create({ data: { schoolId: c, code: "COM", name: "ZZ Commerce" }, select: { id: true } });
  const programme = await db.programme.create({ data: { schoolId: c, departmentId: dept.id, code: "BCOM", name: "ZZ BCom", level: "UG", durationYears: 3, regulator: "UGC", attendanceThreshold: 75 }, select: { id: true } });
  const scheme = await db.scheme.create({ data: { schoolId: c, programmeId: programme.id, name: "ZZ BCom 2024", effectiveYear: 2024, passingRules: JSON.stringify({ minSgpa: 4, maxBacklogs: 2 }) }, select: { id: true } });
  const term = await db.academicTerm.create({ data: { schoolId: c, name: "ZZ Odd", academicYear: "2026–27", startsOn: D(-70), endsOn: D(20), registrationOpensOn: D(-80), registrationClosesOn: D(-60) }, select: { id: true } });
  for (const who of ["Asha", "Ravi"]) await db.studentProgramme.create({ data: { schoolId: c, studentMembershipId: ids[`${who}M`]!, programmeId: programme.id, schemeId: scheme.id, entryYear: 2024 } });

  // Today's lectures at 9, 10 and 11, everybody marked present in all three; Accountancy again tomorrow at 9.
  const rows = [
    ["ACC201", "Accountancy", 540, "Room 12"],
    ["ECO202", "Economics", 600, "Room 14"],
    ["LAW203", "Company Law", 660, "Room 16"],
  ] as const;
  for (const [i, [code, name, start, roomName]] of rows.entries()) {
    const course = await db.course.create({ data: { schoolId: c, schemeId: scheme.id, code, name, semester: 1, creditsL: 3, kind: "CORE", outcomes: "[]" }, select: { id: true } });
    const room = await db.room.create({ data: { schoolId: c, name: roomName, capacity: 60 }, select: { id: true } });
    const offering = await db.courseOffering.create({ data: { schoolId: c, termId: term.id, courseId: course.id, facultyMembershipId: ids.FacultyM!, lectureHours: 3, roomId: room.id }, select: { id: true } });
    const period = await db.timetablePeriod.create({ data: { schoolId: c, name: `ZZ P${i + 1}`, startMinute: start, endMinute: start + 50, position: i + 1 }, select: { id: true } });
    const slot = await db.offeringSlot.create({ data: { schoolId: c, offeringId: offering.id, weekday: weekdayOfKey(TODAY), periodId: period.id, kind: "LECTURE" }, select: { id: true } });
    if (i === 0) await db.offeringSlot.create({ data: { schoolId: c, offeringId: offering.id, weekday: weekdayOfKey(D(1)), periodId: period.id, kind: "LECTURE" } });
    const lecture = await db.lecture.create({ data: { schoolId: c, offeringId: offering.id, slotId: slot.id, dateKey: TODAY, startMinute: start, endMinute: start + 50 }, select: { id: true } });
    Object.assign(ids, { [`${code}course`]: course.id, [`${code}offering`]: offering.id, [`${code}lecture`]: lecture.id });
    for (const who of ["Asha", "Ravi"]) {
      await db.courseRegistration.create({ data: { schoolId: c, studentMembershipId: ids[`${who}M`]!, offeringId: offering.id, termId: term.id, kind: "CORE" } });
      await db.lectureAttendance.create({ data: { schoolId: c, lectureId: lecture.id, studentMembershipId: ids[`${who}M`]!, status: "PRESENT", markedByMembershipId: ids.FacultyM! } });
    }
  }
  // Accountancy, with today's: 50 held and 41 attended, 82 per cent.
  for (let n = 1; n <= 49; n += 1) {
    const l = await db.lecture.create({ data: { schoolId: c, offeringId: ids.ACC201offering!, dateKey: D(-n), startMinute: 540, endMinute: 590 }, select: { id: true } });
    await db.lectureAttendance.createMany({ data: ["Asha", "Ravi"].map((who) => ({ schoolId: c, lectureId: l.id, studentMembershipId: ids[`${who}M`]!, status: n <= 9 ? "ABSENT" : "PRESENT", markedByMembershipId: ids.FacultyM! })) });
  }
  // The examination the cell has issued hall tickets for: Economics in ten days, Accountancy in twelve; Company Law was yesterday.
  const session = await db.examSession.create({ data: { schoolId: c, name: "ZZ Winter", termId: term.id, status: "CONDUCT" }, select: { id: true } });
  ids.session = session.id;
  for (const [code, day] of [["LAW203", -1], ["ACC201", 12], ["ECO202", 10]] as const) {
    ids[`${code}paper`] = (await db.examSchedule.create({ data: { schoolId: c, sessionId: session.id, courseId: ids[`${code}course`]!, courseCode: code, courseName: code, at: new Date(`${D(day)}T05:30:00.000Z`), durationMin: 180 }, select: { id: true } })).id;
  }
  for (const who of ["Asha", "Ravi"]) await db.examForm.create({ data: { schoolId: c, sessionId: session.id, studentMembershipId: ids[`${who}M`]!, coursesJson: JSON.stringify(rows.map(([code]) => ({ courseId: ids[`${code}course`], kind: "REGULAR" }))), status: "APPROVED", eligible: true } });

  // A school, whose pages and answers stay as they are.
  const s = await school("School", "SCHOOL");
  await member("Pupil", s, "STUDENT", { birthdate: yearsAgo(10), isMinor: true });
  await user("Guardian");
  await db.guardianship.create({ data: { parentUserId: ids.Guardian!, studentMembershipId: ids.PupilM!, studentSchoolId: s, relation: "PARENT", status: "ACTIVE" } });
});

afterAll(async () => {
  if (schools.length) {
    await db.guardianship.deleteMany({ where: { studentSchoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

const asha = () => ctxOf(ids.Asha!, "STUDENT", ids.College!, ids.AshaM!);
const mother = () => ctxOf(ids.Mother!, "PARENT", null, null);
const father = () => ctxOf(ids.Father!, "PARENT", null, null);
const NOT_TAKEN = "Your teacher hasn";

describe("EXTRA-P01: a college student's home is the college's day", () => {
  it("the student's home page shows the three lectures with rooms, attendance by course and the next examination, and nothing of a school day", async () => {
    state.ctx = asha();
    const page = await html(StudentHome());
    expect(page).not.toContain(NOT_TAKEN);
    expect(page).not.toContain("No lessons today");
    for (const word of ["ACC201", "09:00", "Room 12", "ECO202", "10:00", "Room 14", "LAW203", "11:00", "Room 16", "82%", "41 of 50"]) expect(page).toContain(word);
    expect(page).toContain('data-testid="college-next-exam"');
  });

  it("the phone's answer carries the same day: three lectures marked present, 82 per cent in Accountancy, Economics the next paper", async () => {
    const home = familyStudentOverviewSchema.parse(await studentOverview(asha()));
    expect(home.college?.lectures.map((l) => [l.courseCode, l.startMinute, l.roomName, l.mark])).toEqual([["ACC201", 540, "Room 12", "PRESENT"], ["ECO202", 600, "Room 14", "PRESENT"], ["LAW203", 660, "Room 16", "PRESENT"]]);
    expect(home.college?.attendance.find((a) => a.courseCode === "ACC201")).toMatchObject({ held: 50, attended: 41, percent: 82 });
    expect(home.college?.nextExam).toMatchObject({ courseCode: "ECO202", dateKey: D(10), startMinute: 660 });
    // The phone already in people's hands reads the day's lessons only: they are the lectures.
    expect(home.lessonsToday.map((l) => [l.subject, l.startMinute, l.room])).toEqual([["ACC201 · Accountancy", 540, "Room 12"], ["ECO202 · Economics", 600, "Room 14"], ["LAW203 · Company Law", 660, "Room 16"]]);
    expect(home.closedToday).toBe(false);
  });

  it("the guardian of a student under eighteen sees the same on the web and the phone", async () => {
    state.ctx = father();
    const page = await html(ParentDashboard({ searchParams: Promise.resolve({}) }));
    for (const word of ["ACC201", "Room 12", "Room 14", "Room 16", "82%"]) expect(page).toContain(word);
    expect(page).not.toContain("Not marked yet");
    const home = familyParentOverviewSchema.parse(await parentOverview(father()));
    expect(home.college?.lectures).toHaveLength(3);
    expect(home.college?.nextExam?.courseCode).toBe("ECO202");
    expect(home.shares).toBeUndefined();
  });

  it("names who stands in today, leaves out a cancelled lecture, and says a holiday is one", async () => {
    await db.lecture.update({ where: { id: ids.ECO202lecture! }, data: { substituteMembershipId: ids.SubstituteM! } });
    await db.lecture.update({ where: { id: ids.LAW203lecture! }, data: { cancelledAt: new Date() } });
    const day = familyStudentOverviewSchema.parse(await studentOverview(asha()));
    expect(day.college?.lectures.map((l) => [l.courseCode, l.facultyName])).toEqual([["ACC201", "ZZ Gap Home Faculty"], ["ECO202", "ZZ Gap Home Substitute"]]);
    await db.lecture.update({ where: { id: ids.ECO202lecture! }, data: { substituteMembershipId: null } });
    await db.lecture.update({ where: { id: ids.LAW203lecture! }, data: { cancelledAt: null } });
    const holiday = await db.holiday.create({ data: { schoolId: ids.College!, name: "ZZ Founders", kind: "HOLIDAY", startDateKey: TODAY, endDateKey: TODAY }, select: { id: true } });
    const shut = familyStudentOverviewSchema.parse(await studentOverview(asha()));
    expect(shut).toMatchObject({ closedToday: true, closedName: "ZZ Founders", lessonsToday: [] });
    expect(shut.college?.lectures).toEqual([]);
    await db.holiday.delete({ where: { id: holiday.id } });
  });

  it("does not show a paper before the student may read it: a session still taking forms with no hall ticket; with one it does", async () => {
    await db.examSession.update({ where: { id: ids.session! }, data: { status: "FORMS" } });
    expect(familyStudentOverviewSchema.parse(await studentOverview(asha())).college?.nextExam).toBeNull();
    const form = await db.examForm.findFirstOrThrow({ where: { sessionId: ids.session!, studentMembershipId: ids.AshaM! }, select: { id: true } });
    const ticket = await db.hallTicket.create({ data: { schoolId: ids.College!, sessionId: ids.session!, formId: form.id, studentMembershipId: ids.AshaM!, number: "ZZ-1", code: `zz-gap-home-${STAMP}`, issuedByUserId: ids.Office! }, select: { id: true } });
    expect(familyStudentOverviewSchema.parse(await studentOverview(asha())).college?.nextExam?.courseCode).toBe("ECO202");
    await db.hallTicket.delete({ where: { id: ticket.id } });
    await db.examSession.update({ where: { id: ids.session! }, data: { status: "CONDUCT" } });
  });

  it("a school pupil's page and answers are as they were", async () => {
    const pupil = ctxOf(ids.Pupil!, "STUDENT", ids.School!, ids.PupilM!);
    state.ctx = pupil;
    const page = await html(StudentHome());
    expect(page).toContain(NOT_TAKEN);
    expect(page).not.toContain('data-testid="college-day"');
    expect(await studentOverview(pupil)).not.toHaveProperty("college");
    const guardian = ctxOf(ids.Guardian!, "PARENT", null, null);
    const home = await parentOverview(guardian);
    expect(home).not.toHaveProperty("college");
    expect(home).not.toHaveProperty("shares");
    expect(await familyTimetable(guardian)).not.toHaveProperty("termName");
  });
});

describe("EXTRA-P10: the phone's week, attendance and guardian's home", () => {
  beforeEach(async () => {
    await setStudentConsent(asha(), "ATTENDANCE", true);
  });

  it("the student's week on the phone holds tomorrow's lecture, and no lecture outside the term", async () => {
    const week = familyTimetableSchema.parse(await familyTimetable(asha(), null, D(1)));
    expect(week.termName).toBe("ZZ Odd");
    expect(week.grid.slots.filter((s) => s.weekday === weekdayOfKey(D(1))).map((s) => [s.subject, s.room, s.teacherName])).toEqual([["ACC201 · Accountancy", "Room 12", "ZZ Gap Home Faculty"]]);
    const later = await familyTimetable(asha(), null, D(35));
    expect(later.grid.slots).toEqual([]);
    expect(later.termName).toBeNull();
  });

  it("an adult's guardian reads the week and the home once attendance is shared: what is shared, and 82 per cent in Accountancy", async () => {
    const week = await familyTimetable(mother(), null, D(1));
    expect(week.grid.slots.some((s) => s.weekday === weekdayOfKey(D(1)) && s.subject === "ACC201 · Accountancy")).toBe(true);
    const home = familyParentOverviewSchema.parse(await parentOverview(mother()));
    expect(home.child.studentMembershipId).toBe(ids.AshaM);
    expect(home.shares).toEqual(["ATTENDANCE"]);
    expect(home.college?.attendance.find((a) => a.courseCode === "ACC201")?.percent).toBe(82);
    // Results are not shared: nothing of the examinations, the marks or the work is said.
    expect(home.college?.nextExam).toBeNull();
    expect(home).toMatchObject({ examMarks: [], recentGrades: [], upcoming: [], threads: [], averagePercent: null });
  });

  it("with nothing shared the home says so, shows nothing else, and the week is refused; another family's child is not found", async () => {
    await setStudentConsent(asha(), "ATTENDANCE", false);
    const home = familyParentOverviewSchema.parse(await parentOverview(mother()));
    expect(home.shares).toEqual([]);
    expect(home).not.toHaveProperty("college");
    expect(home.lessonsToday).toEqual([]);
    await expect(familyTimetable(mother())).rejects.toMatchObject({ key: "consent.refuseNotGranted" });
    await expect(parentOverview(mother(), ids.RaviM!)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("EXTRA-K02: who has left the college is off the unit's roll", () => {
  const YEAR = currentRecordsYear(TZ);
  const w = academicYearWindow(YEAR);
  const studying: string[] = [];
  const graduates: string[] = [];
  const office = () => ctxOf(ids.Office!, "ADMIN", ids.Corps!, ids.OfficerM!);

  beforeAll(async () => {
    const c = await school("Corps", "COLLEGE");
    await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: c, module })) });
    ids.OfficerM = (await db.membership.create({ data: { userId: ids.Office!, schoolId: c, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
    // Four years of 100 volunteers; the first hundred graduated before this year began, and nobody pressed Leave.
    for (let batch = 0; batch < 4; batch += 1) {
      const people = await db.user.createManyAndReturn({ data: Array.from({ length: 100 }, (_, i) => ({ name: `ZZ Gap Volunteer ${batch}-${i}`, email: `zz-gap-home-v${batch}-${i}-${STAMP}@test.invalid`, isMinor: false })), select: { id: true } });
      users.push(...people.map((p) => p.id));
      const leftAt = batch === 0 ? new Date(`${addDaysToKey(w.from, -20)}T06:30:00.000Z`) : null;
      const rows = await db.membership.createManyAndReturn({ data: people.map((p) => ({ userId: p.id, schoolId: c, role: "STUDENT", status: "ACTIVE", joinedAt: new Date(`${academicYearWindow(YEAR - 3 + batch).from}T06:30:00.000Z`), leftAt })), select: { id: true } });
      (batch === 0 ? graduates : studying).push(...rows.map((r) => r.id));
      await db.corpsEnrolment.createMany({ data: rows.map((r) => ({ schoolId: c, corps: "NSS", studentMembershipId: r.id, unit: "Unit 1", enrolledOn: academicYearWindow(YEAR - 3 + batch).from })) });
    }
  });

  it("counts 300 and not 400 on the desk, for the year and on the office's home", async () => {
    const desk = await corpsDesk(office(), "NSS");
    expect(desk.enrolled).toHaveLength(300);
    expect(desk.summary.enrolled).toBe(300);
    expect((await corpsSummary(ids.Corps!, "NSS", YEAR)).enrolled).toBe(300);
    expect((await homeFigures(ids.Corps!, { tiles: [], modulesOn: ["IQAC"], streams: ["COMMERCE"] })).nss).toMatchObject({ enrolled: 300 });
  });

  it("keeps the graduates in the unit's history with the day they left, and last year's count as it was", async () => {
    const desk = await corpsDesk(office(), "NSS");
    expect(desk.left).toHaveLength(100);
    expect(new Set(desk.left!.map((l) => l.leftOn))).toEqual(new Set([addDaysToKey(w.from, -20)]));
    expect((await corpsSummary(ids.Corps!, "NSS", YEAR - 1)).enrolled).toBe(300);
  });

  it("a four-hour activity saved with the desk's ticks adds 1,200 hours, and one naming a graduate is refused", async () => {
    const all = [...graduates, ...studying];
    await expect(addCorpsActivity(office(), "NSS", { title: "ZZ Tree planting", at: TODAY, hours: 4, camp: false, participantMembershipIds: all })).rejects.toMatchObject({ key: "duties.corps.refuseNotEnrolledOn" });
    const desk = await corpsDesk(office(), "NSS");
    await addCorpsActivity(office(), "NSS", { title: "ZZ Tree planting", at: TODAY, hours: 4, camp: false, participantMembershipIds: desk.enrolled.map((e) => e.studentMembershipId) });
    expect((await corpsDesk(office(), "NSS")).summary.hours).toBe(1200);
  });

  it("one who leaves the college is off the roll that day, is still credited what they went to before it, and the unit's own Leave day stands when earlier", async () => {
    const [a, b] = studying as [string, string];
    await db.membership.update({ where: { id: a }, data: { leftAt: new Date(`${TODAY}T06:30:00.000Z`) } });
    await db.membership.update({ where: { id: b }, data: { leftAt: new Date(`${TODAY}T06:30:00.000Z`) } });
    await db.corpsEnrolment.updateMany({ where: { schoolId: ids.Corps!, studentMembershipId: b }, data: { leftOn: D(-2) } });
    const desk = await corpsDesk(office(), "NSS");
    expect(desk.enrolled.some((e) => e.studentMembershipId === a)).toBe(false);
    expect(desk.left!.find((l) => l.studentMembershipId === a)?.leftOn).toBe(TODAY);
    expect(desk.left!.find((l) => l.studentMembershipId === b)?.leftOn).toBe(D(-2));
    await expect(addCorpsActivity(office(), "NSS", { title: "ZZ Camp", at: D(-1), hours: 2, camp: false, participantMembershipIds: [a] })).resolves.toHaveProperty("id");
    await expect(addCorpsActivity(office(), "NSS", { title: "ZZ Camp", at: D(-1), hours: 2, camp: false, participantMembershipIds: [b] })).rejects.toMatchObject({ key: "duties.corps.refuseNotEnrolledOn" });
    await expect(enrolInCorps(office(), "NSS", { studentMembershipIds: [a], unit: "Unit 1" })).rejects.toMatchObject({ key: "duties.corps.refuseStudent" });
  });
});
