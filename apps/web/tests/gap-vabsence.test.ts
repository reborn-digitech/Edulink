/**
 * A college student's absence note reaches the people who mark that day's lectures (FAM-0), and a college's empty week
 * speaks of the college (FAM-16), at a ZZ college of this file's own. The note is shown to whoever takes the register,
 * by the name; it marks nobody, moves no percentage, and nobody else who may open the register is shown it.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { lectureSheetSchema, type LectureSheet } from "@edulink/contracts";
import type { ActiveContext } from "@/lib/session";
import { I18nProvider } from "@/lib/i18n";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";

// The product's code as the app role, so row-level security stands over the read; the fixtures as the owner.
const OWNER_URL = process.env.DATABASE_URL;
process.env.DATABASE_URL = process.env.DATABASE_APP_URL;
const { createSession, getSession } = await import("@/lib/session");
const { __resetCookies, __setHeaders } = await import("../tests/stubs/next-headers");
const { addDaysToKey, todayKey } = await import("@/lib/dates");
const { lectureSheet, markLecture } = await import("@/lib/academics-attendance");
const { GET: sheetGet } = await import("@/app/api/v1/academics/lectures/[lectureId]/route");
const { POST: fileNote } = await import("@/app/api/v1/family/students/[membershipId]/absence-notes/route");
const { summariseDoor } = await import("@/lib/assistant/summary");
const { hintsOf } = await import("@/lib/assistant/doors");
const { default: LecturePage } = await import("@/app/(app)/faculty/lectures/[lectureId]/page");
const { default: TimetablePage } = await import("@/app/(app)/timetable/page");
const { default: ParentTimetablePage } = await import("@/app/(app)/parent/timetable/page");

// The .tsx pages compile to the classic runtime here.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient({ datasourceUrl: OWNER_URL });
const STAMP = Date.now();
const TODAY = todayKey("Asia/Kolkata");
const u: Record<string, string> = {};
const m: Record<string, string> = {};
const id: Record<string, string> = {};
const users: string[] = [];
const STUDENTS = ["asha", "bela", "chirag"];

async function as(who: string, role: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(u[who]!, { schoolId: role === "PARENT" ? null : id.college!, role: role as never });
  return (await getSession())!;
}
async function person(who: string, role: string | null) {
  u[who] = (await db.user.create({ data: { name: `ZZ Gap vabsence ${who}`, email: `zz-gap-vabsence-${who}-${STAMP}@test.invalid`, isMinor: false }, select: { id: true } })).id;
  users.push(u[who]!);
  if (role) m[who] = (await db.membership.create({ data: { userId: u[who]!, schoolId: id.college!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZGV${who}${String(STAMP).slice(-6)}` } : {}) }, select: { id: true } })).id;
}
const file = async (who: string, body: unknown) =>
  (await fileNote(new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ membershipId: m[who]! }) })).status;
const notesOn = (s: LectureSheet) => Object.fromEntries(s.entries.filter((e) => e.absenceNote).map((e) => [STUDENTS.find((x) => m[x] === e.studentMembershipId)!, e.absenceNote]));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const page = async () => renderToStaticMarkup(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await LecturePage({ params: Promise.resolve({ lectureId: id.today! }), searchParams: Promise.resolve({}) }))));
const week = async (Page: typeof TimetablePage | typeof ParentTimetablePage = TimetablePage) => text(renderToStaticMarkup((await Page({ searchParams: Promise.resolve({}) })) as React.ReactElement));

beforeAll(async () => {
  id.college = (await db.school.create({ data: { name: `ZZ Gap vabsence college ${STAMP}`, slug: `zz-gap-vabsence-${STAMP}`, code: `ZGV${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-vabsence-${STAMP}@test.invalid`, kind: "COLLEGE", timezone: "Asia/Kolkata" }, select: { id: true } })).id;
  await db.schoolModule.create({ data: { schoolId: id.college, module: "ACADEMICS" } });
  for (const [who, role] of [["faculty", "FACULTY"], ["other", "FACULTY"], ["standin", "FACULTY"], ["hod", "HOD"], ["office", "ADMIN"], ["principal", "PRINCIPAL"]] as const) await person(who, role);
  for (const s of STUDENTS) await person(s, "STUDENT");
  await person("mother", null);
  await db.guardianship.create({ data: { parentUserId: u.mother!, studentMembershipId: m.bela!, studentSchoolId: id.college, status: "ACTIVE", relation: "PARENT" } });
  await db.user.update({ where: { id: u.bela! }, data: { isMinor: true } });
  id.term = (await db.academicTerm.create({ data: { schoolId: id.college, name: "ZZ Now", academicYear: "2026–27", startsOn: addDaysToKey(TODAY, -60), endsOn: addDaysToKey(TODAY, 40), registrationOpensOn: addDaysToKey(TODAY, -60), registrationClosesOn: addDaysToKey(TODAY, -50) }, select: { id: true } })).id;
  id.dept = (await db.department.create({ data: { schoolId: id.college, code: "SCI", name: "ZZ Science", condoneFloorPercent: 65, hodMembershipId: m.hod! }, select: { id: true } })).id;
  id.programme = (await db.programme.create({ data: { schoolId: id.college, departmentId: id.dept, code: "BSC", name: "ZZ BSc", level: "UG", durationYears: 3, regulator: "UGC", attendanceThreshold: 75 }, select: { id: true } })).id;
  id.scheme = (await db.scheme.create({ data: { schoolId: id.college, programmeId: id.programme, name: "ZZ BSc 2026", effectiveYear: 2026, passingRules: JSON.stringify({ minPercentPerCourse: 40, atktLimit: 4, totalCredits: 120, internalMax: 40, externalMax: 60, minTermCredits: 1, maxTermCredits: 30 }) }, select: { id: true } })).id;
  for (const s of STUDENTS) await db.studentProgramme.create({ data: { schoolId: id.college, studentMembershipId: m[s]!, programmeId: id.programme, schemeId: id.scheme, entryYear: 2026 } });
  id.course = (await db.course.create({ data: { schoolId: id.college, schemeId: id.scheme, code: "PHY", name: "ZZ PHY", semester: 1, creditsL: 3, kind: "CORE" }, select: { id: true } })).id;
  id.offering = (await db.courseOffering.create({ data: { schoolId: id.college, termId: id.term, courseId: id.course, facultyMembershipId: m.faculty, lectureHours: 3 }, select: { id: true } })).id;
  await db.courseRegistration.createMany({ data: STUDENTS.map((s) => ({ schoolId: id.college!, studentMembershipId: m[s]!, offeringId: id.offering!, termId: id.term!, kind: "CORE" })) });
  const lecture = async (daysAgo: number, startMinute: number, extra: object = {}) => (await db.lecture.create({ data: { schoolId: id.college!, offeringId: id.offering!, dateKey: addDaysToKey(TODAY, -daysAgo), startMinute, endMinute: startMinute + 50, ...extra }, select: { id: true } })).id;
  id.yesterday = await lecture(1, 540);
  id.today = await lecture(0, 540);
  id.covered = await lecture(0, 660, { substituteMembershipId: m.standin });
  await db.lectureAttendance.createMany({ data: STUDENTS.map((s) => ({ schoolId: id.college!, lectureId: id.yesterday!, studentMembershipId: m[s]!, status: "PRESENT", markedByMembershipId: m.faculty! })) });
}, 120000);

afterAll(async () => {
  __resetCookies();
  __setHeaders({});
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (id.college) await db.school.delete({ where: { id: id.college } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
  process.env.DATABASE_URL = OWNER_URL;
}, 120000);

describe("FAM-0: a note for a day stands on that day's lecture registers", () => {
  it("the lecturer sees the student's and the guardian's, on that day's lectures and no other, at the door and on the page", async () => {
    await as("asha", "STUDENT");
    expect(await file("asha", { dateKey: TODAY, reason: "ILLNESS", text: "ZZ At the dentist." })).toBe(200);
    await as("mother", "PARENT");
    expect(await file("bela", { dateKey: TODAY, reason: "FAMILY" })).toBe(200);
    const ctx = await as("faculty", "FACULTY");
    const door = lectureSheetSchema.parse(await (await sheetGet(new Request("http://localhost/x"), { params: Promise.resolve({ lectureId: id.today! }) })).json());
    expect(notesOn(door)).toEqual({ asha: { reason: "ILLNESS", text: "ZZ At the dentist.", byFamily: false }, bela: { reason: "FAMILY", text: "", byFamily: true } });
    expect(notesOn(await lectureSheet(ctx, id.yesterday!))).toEqual({});
    const html = await page();
    expect(html.match(/data-testid="absence-note-line"/g)).toHaveLength(2);
    expect(text(html)).toContain("Absent — Illness, told by the student · “ZZ At the dentist.”");
    expect(text(html)).toContain("Absent — Family matter, told by the family");
    expect(text(html)).not.toContain("pupil");
  });

  it("a second note for the day replaces the first, and is said once", async () => {
    await as("asha", "STUDENT");
    expect(await file("asha", { dateKey: TODAY, reason: "TRAVEL" })).toBe(200);
    await as("faculty", "FACULTY");
    const html = await page();
    expect(html.match(/data-testid="absence-note-line"/g)).toHaveLength(2);
    expect(text(html)).toContain("Absent — Travel, told by the student");
    expect(text(html)).not.toContain("Illness");
  });

  it("whoever takes the register sees it: the head of the department and the stand-in; the office and the principal, who only read it, do not", async () => {
    for (const [who, role] of [["hod", "HOD"], ["faculty", "FACULTY"]] as const) expect(Object.keys(notesOn(await lectureSheet(await as(who, role), id.today!)))).toEqual(["asha", "bela"]);
    expect(Object.keys(notesOn(await lectureSheet(await as("standin", "FACULTY"), id.covered!)))).toEqual(["asha", "bela"]);
    for (const [who, role] of [["office", "ADMIN"], ["principal", "PRINCIPAL"]] as const) {
      const sheet = await lectureSheet(await as(who, role), id.today!);
      expect(sheet.entries).toHaveLength(3);
      expect(notesOn(sheet)).toEqual({});
    }
  });

  it("the lecturer's assistant reads the register without the note", async () => {
    const sheet = await lectureSheet(await as("faculty", "FACULTY"), id.today!);
    const read = summariseDoor(sheet, { door: "/api/v1/academics/lectures/{lectureId}", hints: hintsOf("", new Date()), question: "who is away today", firstNumber: 1 }).text;
    expect(read).toContain("threshold: 75");
    expect(read).not.toMatch(/TRAVEL|FAMILY|absence ?note/i);
  });

  it("who may open the register is as it was", async () => {
    await expect(lectureSheet(await as("other", "FACULTY"), id.today!)).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    await expect(lectureSheet(await as("faculty", "FACULTY"), id.covered!)).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    await expect(lectureSheet(await as("asha", "STUDENT"), id.today!)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("the note marks nobody and moves no percentage: the lecturer's mark is what counts", async () => {
    const ctx = await as("faculty", "FACULTY");
    const of = async () => (await lectureSheet(ctx, id.today!)).entries.map((e) => [e.status, e.percent]);
    expect(await of()).toEqual([[null, 100], [null, 100], [null, 100]]);
    await markLecture(ctx, id.today!, { clientId: `zz-vabsence-${STAMP}`, entries: [{ studentMembershipId: m.asha!, status: "ABSENT" }, { studentMembershipId: m.bela!, status: "PRESENT" }, { studentMembershipId: m.chirag!, status: "ABSENT" }] });
    // Asha, with a note, and Chirag, without one, stand alike.
    expect(await of()).toEqual([["ABSENT", 50], ["PRESENT", 100], ["ABSENT", 50]]);
  });
});

describe("FAM-16: a college's empty week", () => {
  it("says to the student and to a guardian that the college has set no lecture times, and, once it has, that there are no lectures", async () => {
    await as("asha", "STUDENT");
    expect(await week()).toContain("The college has not set its lecture times yet.");
    await as("mother", "PARENT");
    expect(await week(ParentTimetablePage)).toContain("The college has not set its lecture times yet.");
    await db.timetablePeriod.create({ data: { schoolId: id.college!, name: "P1", startMinute: 540, endMinute: 590, kind: "LESSON", position: 1 } });
    const guardians = await week(ParentTimetablePage);
    await as("asha", "STUDENT");
    for (const set of [guardians, await week()]) {
      expect(set).not.toContain("lecture times");
      expect(set).toContain("No lectures on the timetable");
      // The timetable desk's own advice is neither's.
      expect(set).not.toContain("offering");
    }
  });
});
