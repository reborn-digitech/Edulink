/**
 * The college's courses, programmes and those who head them (December 2026). A head of two departments reads both;
 * the office finds a student among many; what was typed wrongly on a programme, scheme, course, term, room, offering or
 * internal test is put right, and what nothing uses is removed.
 *
 * One ZZ college and a ZZ school of this suite's own, removed at the end by their ids. The clock stands on Wednesday
 * 16 September 2026, 11:30 in India.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { PrismaClient } from "@prisma/client";
import { academicsStructureSchema, condoneRule, hodHomeSchema, programmeSaveSchema, registrationViewSchema, seatsSchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { academicsStructure, createDivision, ensureLecturesForDay, lecturesDueBetween, lectureSubstitutions, listSeats, normProgrammes, saveCourse, saveDepartment, saveOffering, saveProgramme, saveSeat, saveTimetableSlot, setLectureSubstitute } from "@/lib/academics";
import { attendanceReport, eligibilityList, hasLawDegree, lectureSheet, markLecture, myLectures } from "@/lib/academics-attendance";
import { removeComponent, saveComponent } from "@/lib/academics-assessment";
import { closeProgramme, columnsNaming, removeUnused } from "@/lib/academics-remove";
import { facultyHome, hodHome } from "@/lib/academics-homes";
import { addMentoringNote, mentoringView, saveMentoringGroup } from "@/lib/academics-mentoring";
import { collegeWorkHome, offeringWork } from "@/lib/college-homework";
import { completionState } from "@/lib/college-records";
import { gatherFacts } from "@/lib/iqac-facts";
import { filedBatches, placementExport, placementTable } from "@/lib/placement-analytics";
import { buildFiling, type FilingDocument } from "@/lib/iqac-filings";
import { nbaDepartments } from "@/lib/council-filings";
import { underUgcButAicte } from "@/lib/academics-rules";
import { renderSite } from "@/lib/site-render";
import { defaultSiteConfig } from "@/lib/site-config";
import { translator } from "@/lib/i18n/dictionary";
import { I18nProvider } from "@/lib/i18n/provider";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { ToastProvider } from "@/components/ui/toast";
import AdmissionsPage from "@/app/(app)/admin/college-admissions/page";
import StructuresPage from "@/app/(app)/accounts/structures/page";
import PlacementTablePage from "@/app/(app)/placement/analytics/page";
import StudentsPage from "@/app/(app)/admin/academics/students/page";
import RegistrationPage from "@/app/(app)/admin/academics/registration/page";
import MentoringPage from "@/app/(app)/faculty/mentoring/page";
import HodPage from "@/app/(app)/hod/page";
import ProgrammesPage from "@/app/(app)/admin/academics/programmes/page";
import TermsPage from "@/app/(app)/admin/academics/terms/page";
import OfferingsPage from "@/app/(app)/admin/academics/offerings/page";
import CoursePage from "@/app/(app)/faculty/offerings/[offeringId]/page";
import { closeProgrammeAction, removeEntryAction, saveCourseAction, saveOfferingAction, saveProgrammeAction, saveProgrammeBasicsAction, saveProgrammeExitsAction, saveProgrammeReturnAction, saveRoomAction, saveSchemeAction, saveTermAction } from "@/app/(app)/admin/academics/actions";
import { removeComponentAction, saveComponentAction } from "@/app/(app)/faculty/actions";
import { FORM_IDLE } from "@/lib/form-state";
import { teachingPracticeSummary } from "@/lib/stream-summaries";
import { GET as structureGet } from "@/app/api/v1/academics/structure/route";
import { GET as registrationGet } from "@/app/api/v1/academics/registration/route";
import { POST as programmesPost } from "@/app/api/v1/academics/programmes/route";
import { GET as studentsGet } from "@/app/api/v1/academics/students/route";
import { POST as removePost } from "@/app/api/v1/academics/entries/remove/route";
import { POST as closePost } from "@/app/api/v1/academics/programmes/[programmeId]/close/route";
import { POST as componentRemovePost } from "@/app/api/v1/academics/internal/components/[componentId]/remove/route";
import { __resetCookies, __setHeaders } from "./stubs/next-headers";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), useRouter: () => ({ push() {}, replace() {}, refresh() {}, back() {}, prefetch() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const t = translator("en");
const STAMP = Date.now();
const TODAY = "2026-09-16";
const schools: string[] = [];
const companies: string[] = [];
const users: string[] = [];
const u: Record<string, string> = {};
const m: Record<string, string> = {};
const id: Record<string, string> = {};

/** The page whole, the parts that wait for data too. */
async function draw(page: React.ReactElement): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, page)));
  const parts: Buffer[] = [];
  for await (const part of prelude) parts.push(Buffer.from(part as Buffer));
  return Buffer.concat(parts).toString("utf8").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("<!-- -->", "");
}
const words = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
const asked = (params: Record<string, string> = {}) => ({ searchParams: Promise.resolve(params) });

async function as(who: string, role: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(u[who]!, { schoolId: id.college!, role: role as never });
  return (await getSession())!;
}
async function person(who: string, role: string, name = `ZZ Course ${who}`, more: object = {}): Promise<string> {
  u[who] = (await db.user.create({ data: { name, email: `zz-gap-course-${who.toLowerCase()}-${STAMP}@test.invalid`, prefs: "{}", isMinor: false }, select: { id: true } })).id;
  users.push(u[who]!);
  m[who] = (await db.membership.create({ data: { userId: u[who]!, schoolId: id.college!, role, status: "ACTIVE", joinedAt: new Date("2026-06-01T00:00:00Z"), ...more }, select: { id: true } })).id;
  return m[who]!;
}
/** A department with one programme, its scheme and a course of the first semester taught this term by `teacher`: ids under the code. */
async function department(code: string, head: string, teacher: string): Promise<void> {
  const schoolId = id.college!;
  id[`${code}Dept`] = (await db.department.create({ data: { schoolId, code, name: `ZZ ${code} department`, hodMembershipId: m[head]! }, select: { id: true } })).id;
  await db.departmentFaculty.create({ data: { schoolId, departmentId: id[`${code}Dept`]!, membershipId: m[teacher]! } });
  id[`${code}Prog`] = (await db.programme.create({ data: { schoolId, departmentId: id[`${code}Dept`]!, code, name: `ZZ B.Sc. ${code}`, level: "UG", durationYears: 3, intake: 60, regulator: "UGC", attendanceThreshold: 75 }, select: { id: true } })).id;
  id[`${code}Scheme`] = (await db.scheme.create({ data: { schoolId, programmeId: id[`${code}Prog`]!, name: `ZZ ${code} 2026`, effectiveYear: 2026, passingRules: JSON.stringify({ minPercentPerCourse: 40, atktLimit: 4, totalCredits: 120, internalMax: 40, externalMax: 60, minTermCredits: 0, maxTermCredits: 30 }), gradingTable: JSON.stringify([{ grade: "O", points: 10, minPercent: 90 }, { grade: "P", points: 4, minPercent: 40 }, { grade: "F", points: 0, minPercent: 0 }]) }, select: { id: true } })).id;
  id[`${code}Course`] = (await db.course.create({ data: { schoolId, schemeId: id[`${code}Scheme`]!, code: `${code}101`, name: `ZZ ${code} one`, semester: 1, creditsL: 3, creditsP: 1 }, select: { id: true } })).id;
  id[`${code}Offering`] = (await db.courseOffering.create({ data: { schoolId, termId: id.term!, courseId: id[`${code}Course`]!, facultyMembershipId: m[teacher]!, lectureHours: 3 }, select: { id: true } })).id;
}
async function student(who: string, code: string, name?: string, seat: object = {}, more: object = {}): Promise<string> {
  await person(who, "STUDENT", name, more);
  await db.studentProgramme.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, programmeId: id[`${code}Prog`]!, schemeId: id[`${code}Scheme`]!, entryYear: 2026, entryKind: "FIRST_YEAR", ...seat } });
  return m[who]!;
}
const register = (who: string, code: string) => db.courseRegistration.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, offeringId: id[`${code}Offering`]!, termId: id.term!, kind: "CORE" } });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T06:00:00Z`) });
  id.college = (await db.school.create({ data: { name: `ZZ Gap course ${STAMP}`, slug: `zz-gap-course-${STAMP}`, code: `ZC${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-course-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, teachingDays: "1,2,3,4,5,6" }, select: { id: true } })).id;
  schools.push(id.college);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS"].map((module) => ({ schoolId: id.college!, module })) });
  for (const [who, role] of [["office", "ADMIN"], ["principal", "PRINCIPAL"], ["head", "HOD"], ["mathsHead", "HOD"], ["phyTeacher", "FACULTY"], ["cheTeacher", "FACULTY"], ["matTeacher", "FACULTY"]] as const) await person(who, role);
  id.term = (await db.academicTerm.create({ data: { schoolId: id.college, name: "ZZ Odd 2026", academicYear: "2026–27", startsOn: "2026-07-01", endsOn: "2026-11-30", registrationOpensOn: "2026-06-20", registrationClosesOn: "2026-07-15" }, select: { id: true } })).id;
  await department("CHE", "head", "cheTeacher");
  await department("PHY", "head", "phyTeacher");
  await department("MAT", "mathsHead", "matTeacher");
  for (const [who, code] of [["asha", "CHE"], ["bina", "PHY"], ["chetan", "MAT"]] as const) {
    await student(who, code);
    await register(who, code);
  }
});

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  if (schools.length > 0) {
    await db.auditLog.deleteMany({ where: { schoolId: { in: schools } } });
    await db.notification.deleteMany({ where: { schoolId: { in: schools } } });
    await db.school.deleteMany({ where: { id: { in: schools } } });
  }
  if (companies.length > 0) await db.company.deleteMany({ where: { id: { in: companies } } });
  if (users.length > 0) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  }
  await db.$disconnect();
}, 300_000);

describe("a head of two departments", () => {
  beforeAll(async () => {
    const schoolId = id.college!;
    // Each department's lecture of yesterday was missed by its one student, and today its teacher is absent.
    for (const [code, who, teacher] of [["CHE", "asha", "cheTeacher"], ["PHY", "bina", "phyTeacher"], ["MAT", "chetan", "matTeacher"]] as const) {
      const past = await db.lecture.create({ data: { schoolId, offeringId: id[`${code}Offering`]!, dateKey: "2026-09-15", startMinute: 600, endMinute: 660 }, select: { id: true } });
      await db.lectureAttendance.create({ data: { schoolId, lectureId: past.id, studentMembershipId: m[who]!, status: "ABSENT", markedByMembershipId: m[teacher]! } });
      await db.lecture.create({ data: { schoolId, offeringId: id[`${code}Offering`]!, dateKey: TODAY, startMinute: 600, endMinute: 660 } });
      await db.staffAttendance.create({ data: { schoolId, membershipId: m[teacher]!, dateKey: TODAY, status: "ABSENT" } });
      const group = await db.mentoringGroup.create({ data: { schoolId, facultyMembershipId: m[teacher]!, termId: id.term!, name: `ZZ ${code} group`, members: { create: { schoolId, studentMembershipId: m[who]! } } }, select: { id: true } });
      id[`${code}Group`] = group.id;
    }
  });

  it("reads the courses, the shortages, the seats, the absent teachers, the groups and the homework of both, and of no third", async () => {
    const ctx = await as("head", "HOD");
    const home = hodHomeSchema.parse(await hodHome(ctx));
    expect(home.departments!.map((d) => d.code)).toEqual(["CHE", "PHY"]);
    expect(home.offerings.map((o) => [o.courseCode, o.departmentId])).toEqual([["CHE101", id.CHEDept], ["PHY101", id.PHYDept]]);
    expect(home).toMatchObject({ defaulters: 2, defaulterCourses: 2, mentoringGroups: 2, mentees: 2 });
    expect(home.ratio.map((r) => r.name).sort()).toEqual(["ZZ CHE department", "ZZ PHY department"]);
    expect(home.load.map((l) => l.name).sort()).toEqual(["ZZ Course cheTeacher", "ZZ Course head", "ZZ Course phyTeacher"]);
    expect(home.resultsBy!.map((r) => [r.name, r.results])).toEqual([["ZZ CHE department", null], ["ZZ PHY department", null]]);
    expect((await facultyHome(ctx)).departmentName).toBe("ZZ CHE department, ZZ PHY department");
    expect((await attendanceReport(ctx, { defaultersOnly: "1" })).rows.map((r) => r.courseCode)).toEqual(["CHE101", "PHY101"]);
    // One of the two may be asked for by itself, and never a third.
    expect((await attendanceReport(ctx, { departmentId: id.PHYDept })).rows.map((r) => r.courseCode)).toEqual(["PHY101"]);
    expect((await attendanceReport(ctx, { departmentId: id.MATDept })).rows).toEqual([]);
    expect((await eligibilityList(ctx, id.term!)).rows.map((r) => r.courseCode)).toEqual(["CHE101", "PHY101"]);
    expect((await listSeats(ctx, {})).seats.map((s) => s.studentMembershipId)).toEqual([m.asha, m.bina]);
    expect((await lectureSubstitutions(ctx)).lectures.map((l) => l.courseCode).sort()).toEqual(["CHE101", "PHY101"]);
    expect((await mentoringView(ctx)).groups.map((g) => g.name).sort()).toEqual(["ZZ CHE group", "ZZ PHY group"]);
    expect((await collegeWorkHome(ctx)).offerings.map((o) => o.courseCode).sort()).toEqual(["CHE101", "PHY101"]);
  });

  it("forms a group, writes a note and opens the homework in the second department, and is refused in a third", async () => {
    const ctx = await as("head", "HOD");
    const group = (code: string, teacher: string, more: object = {}) => ({ termId: id.term!, facultyMembershipId: m[teacher]!, name: `ZZ new ${code}`, studentMembershipIds: [m.bina!], ...more });
    const made = await saveMentoringGroup(ctx, group("PHY", "phyTeacher"));
    const told = await db.notification.findFirstOrThrow({ where: { schoolId: id.college!, titleKey: "academics.notifyMentorTitle", user: { memberships: { some: { id: m.phyTeacher! } } } }, orderBy: { createdAt: "desc" } });
    expect(told.body).toBe("You mentor ZZ new PHY: 1 student.");
    await expect(saveMentoringGroup(ctx, group("MAT", "matTeacher"))).rejects.toMatchObject({ key: "academics.refuseOtherDepartment" });
    await expect(saveMentoringGroup(ctx, group("PHY", "phyTeacher", { id: id.MATGroup }))).rejects.toMatchObject({ key: "academics.refuseOtherDepartment" });
    await db.mentoringGroup.delete({ where: { id: made.id } });
    await addMentoringNote(ctx, { groupId: id.PHYGroup!, studentMembershipId: m.bina!, note: "ZZ came late", flag: "NONE" });
    await expect(addMentoringNote(ctx, { groupId: id.MATGroup!, studentMembershipId: m.chetan!, note: "ZZ", flag: "NONE" })).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    expect((await offeringWork(ctx, id.PHYOffering!)).offeringId).toBe(id.PHYOffering);
    await expect(offeringWork(ctx, id.MATOffering!)).rejects.toMatchObject({ key: "academics.refuseNotYours" });
  });

  it("the page is headed with both names and says whose each course is; a head of one reads as before", async () => {
    await as("head", "HOD");
    const both = words(await draw(await HodPage(asked())));
    expect(both).toContain(t("academics.hodHomeTitle", { department: "ZZ CHE department, ZZ PHY department" }));
    expect(both).toContain("ZZ PHY one · ZZ PHY department");
    // The form to allot a course offers both departments' courses.
    expect(both).toContain("CHE101 ZZ CHE one ·");
    expect(both).toContain("PHY101 ZZ PHY one ·");
    const maths = await as("mathsHead", "HOD");
    const home = hodHomeSchema.parse(await hodHome(maths));
    expect(home.resultsBy).toBeUndefined();
    expect(home.offerings.map((o) => o.courseCode)).toEqual(["MAT101"]);
    const one = words(await draw(await HodPage(asked())));
    expect(one).toContain(t("academics.hodHomeTitle", { department: "ZZ MAT department" }));
    expect(one).not.toContain("ZZ MAT one · ZZ MAT department");
  });
});

describe("somebody who has left the college", () => {
  it("is named to no course, lecture, department or group, and stays on what they taught until another is named", async () => {
    const leftAt = new Date("2026-08-31T18:30:00Z");
    for (const [who, role] of [["former", "FACULTY"], ["formerHead", "HOD"]] as const) await person(who, role, undefined, { leftAt });
    const lecture = await db.lecture.create({ data: { schoolId: id.college!, offeringId: id.CHEOffering!, dateKey: TODAY, startMinute: 1080, endMinute: 1140 }, select: { id: true } });
    const office = await as("office", "ADMIN");
    const refused = { key: "academics.refuseNotFaculty" };
    await expect(saveOffering(office, await offeringOf("CHE", { facultyMembershipId: m.former }))).rejects.toMatchObject(refused);
    await expect(setLectureSubstitute(office, { lectureId: lecture.id, substituteMembershipId: m.former! })).rejects.toMatchObject(refused);
    await expect(saveDepartment(office, { id: id.CHEDept, code: "CHE", name: "ZZ CHE department", hodMembershipId: m.formerHead!, condoneFloorPercent: 65 })).rejects.toMatchObject(refused);
    await expect(saveMentoringGroup(office, { termId: id.term!, facultyMembershipId: m.former!, name: "ZZ left", studentMembershipIds: [m.asha!] })).rejects.toMatchObject(refused);
    // Whoever holds a course and leaves keeps their name on it: the room or the seats of it can still be put right.
    await db.membership.update({ where: { id: m.cheTeacher! }, data: { leftAt } });
    try {
      await saveOffering(office, await offeringOf("CHE", { capacity: 44 }));
      expect(await offeringOf("CHE")).toMatchObject({ facultyMembershipId: m.cheTeacher, capacity: 44 });
    } finally {
      await db.membership.update({ where: { id: m.cheTeacher! }, data: { leftAt: null } });
      await saveOffering(office, await offeringOf("CHE", { capacity: null }));
      await db.lecture.delete({ where: { id: lecture.id } });
    }
  });
});

describe("the list of students", () => {
  beforeAll(async () => {
    const schoolId = id.college!;
    const division = async (tag: string, code: string) => {
      const klass = await db.class.create({ data: { schoolId, name: `ZZ ${tag}`, gradeLevel: "1", subject: code, joinCode: `ZC${tag}${String(STAMP).slice(-5)}` }, select: { id: true } });
      id[`${tag}Class`] = klass.id;
      id[tag] = (await db.division.create({ data: { schoolId, classId: klass.id, programmeId: id[`${code}Prog`]!, yearOfStudy: 1, academicYear: "2026–27" }, select: { id: true } })).id;
    };
    await division("MatA", "MAT");
    await division("PhyA", "PHY");
    // Sixty of one division, their roll numbers against the alphabet; one of them has left.
    for (let i = 1; i <= 60; i++) {
      const who = `crowd${i}`;
      await student(who, "MAT", `ZZ Crowd ${String(i).padStart(2, "0")}`, { divisionId: id.MatA!, prn: `ZZPRN${i}` }, { studentCode: `ZZC-${i}`, ...(i === 60 ? { leftAt: new Date("2026-09-01T00:00:00Z") } : {}) });
      await db.enrollment.create({ data: { schoolId, classId: id.MatAClass!, studentMembershipId: m[who]!, status: "ACTIVE", rollNumber: 61 - i } });
    }
    await person("fresh", "STUDENT", "ZZ Newcomer 100%");
  });

  it("comes fifty to a page by name, without who has left, and a page past the end is the last", async () => {
    const ctx = await as("office", "ADMIN");
    const first = seatsSchema.parse(await listSeats(ctx, { programmeId: id.MATProg, page: 1 }));
    // Fifty-nine of the crowd and Chetan.
    expect(first).toMatchObject({ page: 1, seatsTotal: 60 });
    expect(first.seats).toHaveLength(50);
    expect(first.seats[0]!.name).toBe("ZZ Course chetan");
    const last = await listSeats(ctx, { programmeId: id.MATProg, page: 9 });
    expect(last.page).toBe(2);
    expect(last.seats.map((s) => s.name)).toEqual(Array.from({ length: 10 }, (_, i) => `ZZ Crowd ${50 + i}`));
    // Asked for no page, the whole list as before.
    expect((await listSeats(ctx, { programmeId: id.MATProg })).seats).toHaveLength(60);
  });

  it("is found by name, code and PRN, every word of it, and a division comes by roll number", async () => {
    const ctx = await as("office", "ADMIN");
    const names = async (query: object) => (await listSeats(ctx, { page: 1, ...query })).seats.map((s) => s.name);
    expect(await names({ q: "crowd 07" })).toEqual(["ZZ Crowd 07"]);
    expect(await names({ q: "zzc-31" })).toEqual(["ZZ Crowd 31"]);
    expect(await names({ q: "zzprn42" })).toEqual(["ZZ Crowd 42"]);
    expect(await names({ q: "crowd 60" })).toEqual([]);
    expect(await names({ q: "crowd", divisionId: id.PhyA })).toEqual([]);
    const division = await listSeats(ctx, { divisionId: id.MatA, page: 1 });
    expect(division.seats.slice(0, 2).map((s) => [s.name, s.rollNumber])).toEqual([["ZZ Crowd 59", 2], ["ZZ Crowd 58", 3]]);
    expect(division.seatsTotal).toBe(59);
    expect((await listSeats(ctx, { divisionId: id.MatA, page: 2 })).seats).toHaveLength(9);
    // A percent sign typed is a percent sign, and finds the one who has no seat yet.
    const odd = await listSeats(ctx, { q: "100%", page: 1 });
    expect([odd.seats, odd.unseated.map((x) => x.name)]).toEqual([[], ["ZZ Newcomer 100%"]]);
    // A head finds in their own departments alone.
    const head = await as("head", "HOD");
    expect((await listSeats(head, { q: "crowd", page: 1 })).seats).toEqual([]);
    expect((await listSeats(head, { studentMembershipId: m.crowd1 })).seats).toEqual([]);
  });

  it("the page searches, turns, and holds the student whose seat is changed; the door answers the same", async () => {
    await as("office", "ADMIN");
    const page = await draw(await StudentsPage(asked({ programme: id.MATProg!, student: m.crowd55! })));
    expect(words(page)).toContain(t("academics.findCount", { total: 60 }));
    expect(page).toContain(`href="/admin/academics/students?programme=${id.MATProg}&page=2"`);
    expect(page).not.toMatch(/<td[^>]*>[^<]*<span[^>]*>ZZ Crowd 55</);
    // The fifty-fifth is on the next page, and on the form all the same.
    expect(page).toContain(`<option value="${m.crowd55}" selected="">ZZ Crowd 55 · MAT</option>`);
    const none = words(await draw(await StudentsPage(asked({ q: "nobody of this name" }))));
    expect(none).toContain(t("academics.findNoneBody"));
    const answer = (await (await studentsGet(new Request(`http://localhost/api/v1/academics/students?q=crowd%2007&page=1`))).json()) as { seats: { name: string }[] };
    expect(answer.seats.map((s) => s.name)).toEqual(["ZZ Crowd 07"]);
  });

  it("a student is found for registration on their behalf, for a late one, and for a mentoring group", async () => {
    await as("office", "ADMIN");
    const registration = await draw(await RegistrationPage(asked({ q: "crowd 07" })));
    expect(registration).toContain('data-testid="student-finder"');
    expect(registration.match(new RegExp(`<option value="${m.crowd7}"`, "g"))).toHaveLength(2);
    expect(registration).not.toContain(`<option value="${m.crowd8}"`);
    // Whoever is chosen stays in the choice while the list holds others.
    const chosen = await draw(await RegistrationPage(asked({ q: "crowd 07", student: m.crowd9! })));
    expect(chosen).toContain(`<option value="${m.crowd9}" selected="">`);
    await as("mathsHead", "HOD");
    const mentoring = await draw(await MentoringPage(asked({ division: id.MatA!, page: "2" })));
    expect(mentoring.match(/type="checkbox"/g)).toHaveLength(9);
    expect(words(mentoring)).toContain(t("academics.menteesChosen", { n: 0, max: 20 }));
  });
});

/* ---------------------------------------------------------- put right, taken off */

const post = (body: unknown) => new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const offeringOf = async (code: string, more: object = {}) => {
  const o = await db.courseOffering.findUniqueOrThrow({ where: { id: id[`${code}Offering`]! }, select: { id: true, termId: true, courseId: true, divisionId: true, facultyMembershipId: true, lectureHours: true, tutorialHours: true, practicalHours: true, roomId: true, capacity: true } });
  return { ...o, ...more };
};
let n = 0;
const told = (who: string, titleKey: string) => db.notification.count({ where: { schoolId: id.college!, userId: u[who]!, titleKey } });

describe("a course passes to another teacher in mid-term", () => {
  beforeAll(async () => {
    const schoolId = id.college!;
    for (const who of ["first", "second", "third"]) await person(who, "FACULTY");
    await person("botHead", "HOD");
    await department("BOT", "botHead", "first");
    await department("ZOO", "botHead", "second");
    await student("dev", "BOT");
    await register("dev", "BOT");
    for (const [n, from] of [["one", 540], ["two", 600]] as const) id[n] = (await db.timetablePeriod.create({ data: { schoolId, name: `ZZ ${n}`, startMinute: from, endMinute: from + 60, position: from, kind: "LESSON" }, select: { id: true } })).id;
    // Botany on Saturday, Tuesday and Wednesday at the first hour; Zoology on Wednesday at the second.
    for (const [code, weekday, period] of [["BOT", 6, "one"], ["BOT", 2, "one"], ["BOT", 3, "one"], ["ZOO", 3, "two"]] as const) await db.offeringSlot.create({ data: { schoolId, offeringId: id[`${code}Offering`]!, weekday, periodId: id[period]!, kind: "LECTURE" } });
    // Yesterday was taught and marked; Saturday was never opened by anybody.
    await ensureLecturesForDay(schoolId, "2026-09-15", [id.BOTOffering!]);
    await ensureLecturesForDay(schoolId, TODAY, [id.BOTOffering!]);
    id.yesterday = (await db.lecture.findFirstOrThrow({ where: { offeringId: id.BOTOffering!, dateKey: "2026-09-15" }, select: { id: true } })).id;
    await markLecture(await as("first", "FACULTY"), id.yesterday, { clientId: `zz-${STAMP}-${n++}`, entries: [{ studentMembershipId: m.dev!, status: "PRESENT" }] });
  });
  const days = async (who: string) => (await Promise.all(["2026-09-12", "2026-09-15", TODAY].map(async (d) => (await myLectures(await as(who, "FACULTY"), d)).lectures.filter((l) => l.courseCode === "BOT101").map((l) => l.dateKey)))).flat();

  it("is refused while the new teacher has another course at one of its hours, and later than today", async () => {
    const office = await as("office", "ADMIN");
    await db.offeringSlot.create({ data: { schoolId: id.college!, offeringId: id.ZOOOffering!, weekday: 2, periodId: id.one!, kind: "LECTURE" } });
    await expect(saveOffering(office, await offeringOf("BOT", { facultyMembershipId: m.second }))).rejects.toMatchObject({ key: "academics.refuseTeacherBusy", vars: { course: "ZOO101" }, field: "facultyMembershipId" });
    await expect(saveOffering(office, await offeringOf("BOT", { facultyMembershipId: m.third, teacherFrom: "2026-09-17" }))).rejects.toMatchObject({ key: "academics.refuseFirstDayLater", field: "teacherFrom" });
    // A course whose teacher stays is saved, whatever else stands at its hours.
    await saveOffering(office, await offeringOf("BOT", { capacity: 70 }));
    expect(await db.courseOffering.findUniqueOrThrow({ where: { id: id.BOTOffering! }, select: { facultyMembershipId: true, capacity: true, teachersBeforeJson: true } })).toEqual({ facultyMembershipId: m.first, capacity: 70, teachersBeforeJson: null });
    await db.offeringSlot.deleteMany({ where: { offeringId: id.ZOOOffering!, weekday: 2 } });
  });

  it("keeps who took each past lecture, the days nobody had opened too, and gives the rest to the new teacher", async () => {
    // Who stands in today is the one about to be named: nobody covers a lecture of their own.
    const today = await db.lecture.findFirstOrThrow({ where: { offeringId: id.BOTOffering!, dateKey: TODAY }, select: { id: true } });
    await setLectureSubstitute(await as("botHead", "HOD"), { lectureId: today.id, substituteMembershipId: m.second! });
    const change = await offeringOf("BOT", { facultyMembershipId: m.second });
    expect(await saveOffering(await as("botHead", "HOD"), change)).toMatchObject({ facultyName: "ZZ Course second" });
    // Pressed again, nothing more is written or said.
    await saveOffering(await as("botHead", "HOD"), change);
    const row = await db.courseOffering.findUniqueOrThrow({ where: { id: id.BOTOffering! }, select: { teachersBeforeJson: true } });
    expect(JSON.parse(row.teachersBeforeJson!)).toEqual([{ membershipId: m.first, until: "2026-09-15" }]);
    expect(await db.lecture.findMany({ where: { offeringId: id.BOTOffering! }, orderBy: { dateKey: "asc" }, select: { dateKey: true, facultyMembershipId: true, substituteMembershipId: true } })).toEqual([
      { dateKey: "2026-09-15", facultyMembershipId: m.first, substituteMembershipId: null },
      { dateKey: TODAY, facultyMembershipId: null, substituteMembershipId: null },
    ]);
    expect([await told("second", "academics.notifyAllottedTitle"), await told("first", "academics.notifyNoLongerTitle")]).toEqual([1, 1]);
    const due = async (who: string) => (await lecturesDueBetween(id.college!, "2026-09-12", TODAY, m[who])).filter((l) => l.courseCode === "BOT101").map((l) => l.dateKey);
    // Saturday's lecture is not made yet, and is the first teacher's all the same.
    expect([await due("first"), await due("second")]).toEqual([["2026-09-12", "2026-09-15"], [TODAY]]);
    expect(await days("second")).toEqual([TODAY]);
    expect(await days("first")).toEqual(["2026-09-12", "2026-09-15"]);
    expect([await due("first"), await due("second")]).toEqual([["2026-09-12", "2026-09-15"], [TODAY]]);
  });

  it("whoever took a lecture still corrects its marks; the new teacher reads them, and is not asked to stand in for themselves", async () => {
    await markLecture(await as("first", "FACULTY"), id.yesterday!, { clientId: `zz-${STAMP}-${n++}`, entries: [{ studentMembershipId: m.dev!, status: "ABSENT" }] });
    const now = await as("second", "FACULTY");
    expect((await lectureSheet(now, id.yesterday!)).canMark).toBe(false);
    await expect(markLecture(now, id.yesterday!, { clientId: `zz-${STAMP}-${n++}`, entries: [{ studentMembershipId: m.dev!, status: "PRESENT" }] })).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    await expect(lectureSheet(await as("third", "FACULTY"), id.yesterday!)).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    // Absent yesterday: the first teacher's lecture is on the board, though the course is the second's by now.
    await db.staffAttendance.create({ data: { schoolId: id.college!, membershipId: m.first!, dateKey: "2026-09-15", status: "ABSENT" } });
    expect((await lectureSubstitutions(await as("botHead", "HOD"), "2026-09-15")).lectures.map((l) => [l.courseCode, l.facultyName])).toEqual([["BOT101", "ZZ Course first"]]);
  });

  it("a day already marked stays with whoever taught it, a second change follows the first, and one put back the same day names nobody for it", async () => {
    const office = await as("office", "ADMIN");
    const today = await db.lecture.findFirstOrThrow({ where: { offeringId: id.BOTOffering!, dateKey: TODAY }, select: { id: true } });
    await markLecture(await as("second", "FACULTY"), today.id, { clientId: `zz-${STAMP}-${n++}`, entries: [{ studentMembershipId: m.dev!, status: "PRESENT" }] });
    await expect(saveOffering(office, await offeringOf("BOT", { facultyMembershipId: m.third, teacherFrom: "2026-09-15" }))).rejects.toMatchObject({ key: "academics.refuseFirstDayTaught", field: "teacherFrom" });
    await saveOffering(office, await offeringOf("BOT", { facultyMembershipId: m.third }));
    expect(await db.lecture.findUniqueOrThrow({ where: { id: today.id }, select: { facultyMembershipId: true } })).toEqual({ facultyMembershipId: m.second });
    expect(JSON.parse((await db.courseOffering.findUniqueOrThrow({ where: { id: id.BOTOffering! } })).teachersBeforeJson!)).toEqual([{ membershipId: m.first, until: "2026-09-15" }]);
    await saveOffering(office, await offeringOf("BOT", { facultyMembershipId: m.second }));
  });

  it("asks a new room and a new division again at the hours that stand, and keeps the course and the term students are registered in", async () => {
    const office = await as("office", "ADMIN");
    const schoolId = id.college!;
    id.hall = (await db.room.create({ data: { schoolId, name: "ZZ Hall", capacity: 60 }, select: { id: true } })).id;
    id.closet = (await db.room.create({ data: { schoolId, name: "ZZ Closet", capacity: 1 }, select: { id: true } })).id;
    await student("esha", "BOT");
    await register("esha", "BOT");
    await db.offeringSlot.create({ data: { schoolId, offeringId: id.ZOOOffering!, weekday: 6, periodId: id.one!, kind: "LECTURE", roomId: id.hall } });
    await expect(saveOffering(office, await offeringOf("BOT", { roomId: id.hall }))).rejects.toMatchObject({ key: "academics.refuseRoomBusy", field: "roomId" });
    await expect(saveOffering(office, await offeringOf("BOT", { roomId: id.closet }))).rejects.toMatchObject({ key: "academics.refuseRoomTooSmall", vars: { capacity: 1, need: 2 } });
    await expect(saveOffering(office, await offeringOf("BOT", { courseId: id.ZOOCourse }))).rejects.toMatchObject({ key: "academics.refuseOfferingMoved", field: "courseId" });
    const other = (await db.course.create({ data: { schoolId, schemeId: id.BOTScheme!, code: "BOT102", name: "ZZ BOT two", semester: 1, creditsL: 3 }, select: { id: true } })).id;
    const klass = await db.class.create({ data: { schoolId, name: "ZZ BotA", gradeLevel: "1", joinCode: `ZCBOT${String(STAMP).slice(-5)}` }, select: { id: true } });
    const division = (await db.division.create({ data: { schoolId, classId: klass.id, programmeId: id.BOTProg!, yearOfStudy: 1, academicYear: "2026–27" }, select: { id: true } })).id;
    const beside = (await db.courseOffering.create({ data: { schoolId, termId: id.term!, courseId: other, divisionId: division }, select: { id: true } })).id;
    await db.offeringSlot.create({ data: { schoolId, offeringId: beside, weekday: 3, periodId: id.one!, kind: "LECTURE" } });
    await expect(saveOffering(office, await offeringOf("BOT", { divisionId: division }))).rejects.toMatchObject({ key: "academics.refuseDivisionBusy", vars: { course: "BOT102" } });
    // A lab hour of one batch belongs to that batch's division, and does not go to another with the course.
    const batch = (await db.labBatch.create({ data: { schoolId, divisionId: division, name: "ZZ L1" }, select: { id: true } })).id;
    const lab = (await db.offeringSlot.create({ data: { schoolId, offeringId: beside, weekday: 5, periodId: id.two!, kind: "LAB", labBatchId: batch }, select: { id: true } })).id;
    await expect(saveOffering(office, { id: beside, termId: id.term!, courseId: other, divisionId: null, facultyMembershipId: null, lectureHours: 3, tutorialHours: 0, practicalHours: 0, roomId: null, capacity: null })).rejects.toMatchObject({ key: "academics.refuseDivisionBatch", field: "divisionId" });
    await db.offeringSlot.delete({ where: { id: lab } });
    // The timetable itself refuses the same as it did.
    await expect(saveTimetableSlot(office, { offeringId: id.ZOOOffering!, weekday: 2, periodId: id.one!, kind: "LECTURE", roomId: null, labBatchId: null })).rejects.toMatchObject({ key: "academics.refuseFacultyClash" });
  });
});

describe("the hours a course takes along", () => {
  /** A course of Physics in a term of its own, with an hour on Monday, taught by nobody yet. */
  const lone = async (code: string, termId: string) => {
    const schoolId = id.college!;
    const course = (await db.course.create({ data: { schoolId, schemeId: id.PHYScheme!, code, name: `ZZ ${code}`, semester: 1, creditsL: 1 }, select: { id: true } })).id;
    const o = await db.courseOffering.create({ data: { schoolId, termId, courseId: course }, select: { id: true } });
    await db.offeringSlot.create({ data: { schoolId, offeringId: o.id, weekday: 1, periodId: id.one!, kind: "LECTURE" } });
    return { id: o.id, termId, courseId: course, divisionId: null, facultyMembershipId: null as string | null, lectureHours: 1, tutorialHours: 0, practicalHours: 0, roomId: null, capacity: null };
  };
  const term = async (name: string) => (await db.academicTerm.create({ data: { schoolId: id.college!, name, academicYear: "2027–28", startsOn: "2027-07-01", endsOn: "2027-11-30", registrationOpensOn: "2027-06-20", registrationClosesOn: "2027-07-15" }, select: { id: true } })).id;

  it("are asked again in the term it is moved to, though its teacher stays; and of two courses given to one teacher at one moment only one is", async () => {
    const office = await as("office", "ADMIN");
    const [here, there] = [await term("ZZ Moved from"), await term("ZZ Moved to")];
    const [a, b] = [await lone("PHY901", here), await lone("PHY902", there)];
    await saveOffering(office, { ...a, facultyMembershipId: m.phyTeacher! });
    await saveOffering(office, { ...b, facultyMembershipId: m.phyTeacher! });
    await expect(saveOffering(office, { ...a, facultyMembershipId: m.phyTeacher!, termId: there })).rejects.toMatchObject({ key: "academics.refuseTeacherBusy", vars: { course: "PHY902" } });
    const pair = [await lone("PHY903", here), await lone("PHY904", here)];
    const both = await Promise.allSettled(pair.map((o) => saveOffering(office, { ...o, facultyMembershipId: m.matTeacher! })));
    expect(both.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    await db.academicTerm.deleteMany({ where: { id: { in: [here, there] } } });
    await db.course.deleteMany({ where: { schoolId: id.college!, code: { in: ["PHY901", "PHY902", "PHY903", "PHY904"] } } });
  });
});

describe("what was typed wrongly is put right", () => {
  it("a course with a published result keeps its credits and its semester; its name, code and outcomes change, and the mapping of an outcome taken away goes", async () => {
    const schoolId = id.college!;
    const office = await as("office", "ADMIN");
    const outcomes = [{ code: "CO1", text: "ZZ first" }, { code: "CO2", text: "ZZ second" }];
    const course = { id: id.CHECourse!, schemeId: id.CHEScheme!, code: "CHE101", name: "ZZ CHE one", semester: 1, creditsL: 3, creditsT: 0, creditsP: 1, kind: "CORE" as const, outcomes };
    await saveCourse(office, { ...course, creditsL: 4 });
    await saveCourse(office, { ...course, semester: 2 });
    await saveCourse(office, course);
    await db.courseOutcomeMap.createMany({ data: ["CO1", "CO2"].map((coCode) => ({ schoolId, courseId: course.id, coCode, poCode: "PO1", level: 2 })) });
    const session = await db.examSession.create({ data: { schoolId, termId: id.term!, name: "ZZ Winter", kind: "REGULAR", createdByUserId: u.office!, formOpensAt: new Date("2026-09-01T00:00:00Z"), formClosesAt: new Date("2026-09-10T00:00:00Z") } as never, select: { id: true } });
    const run = await db.resultRun.create({ data: { schoolId, sessionId: session.id, number: 1, status: "PUBLISHED", computedByUserId: u.office!, publishedAt: new Date() }, select: { id: true } });
    await db.courseResult.create({ data: { schoolId, runId: run.id, studentMembershipId: m.asha!, courseId: course.id, creditsTenths: 40, totalMilli: 60_000, maxMilli: 100_000, grade: "P", pointsTenths: 40, status: "PASS" } });
    await expect(saveCourse(office, { ...course, creditsL: 4 })).rejects.toMatchObject({ key: "academics.refuseCoursePublished", vars: { code: "CHE101" }, field: "creditsL" });
    await expect(saveCourse(office, { ...course, creditsT: 1, creditsP: 0 })).rejects.toMatchObject({ field: "creditsT" });
    await expect(saveCourse(office, { ...course, semester: 2 })).rejects.toMatchObject({ key: "academics.refuseCoursePublished", field: "semester" });
    // By the page's own form.
    const said = await saveCourseAction(FORM_IDLE, form({ id: course.id, schemeId: course.schemeId, code: "che-101", name: "ZZ Chemistry one", semester: "1", creditsL: "3", creditsT: "0", creditsP: "1", kind: "CORE", outcomes: "CO1 | ZZ first, put right" }));
    expect(said).toMatchObject({ ok: true });
    expect(await db.course.findUniqueOrThrow({ where: { id: course.id }, select: { code: true, name: true } })).toEqual({ code: "CHE-101", name: "ZZ Chemistry one" });
    expect((await db.courseOutcomeMap.findMany({ where: { courseId: course.id } })).map((x) => x.coCode)).toEqual(["CO1"]);
  });

  it("a programme, a scheme, a term, a room and an internal test are changed by the forms of their pages, and everything the form does not show stays", async () => {
    await as("office", "ADMIN");
    await db.programme.update({ where: { id: id.CHEProg! }, data: { intake: 77, attendanceThreshold: 80, exitPoints: JSON.stringify([{ afterYear: 1, award: "CERTIFICATE", credits: 40, extraCredits: 4 }]) } });
    const programmes = await draw(await ProgrammesPage(asked({ edit: id.CHECourse! })));
    expect(programmes).toContain('value="ZZ B.Sc. CHE"');
    expect(programmes).toContain('value="ZZ Chemistry one"');
    expect(programmes).toContain('value="ZZ CHE 2026"');
    expect(await saveProgrammeBasicsAction(FORM_IDLE, form({ id: id.CHEProg!, departmentId: id.PHYDept!, code: "chem", name: "ZZ B.Sc. Chemistry", level: "UG", durationYears: "4" }))).toMatchObject({ ok: true });
    expect(await db.programme.findUniqueOrThrow({ where: { id: id.CHEProg! }, select: { code: true, name: true, durationYears: true, departmentId: true, intake: true, attendanceThreshold: true, regulator: true, exitPoints: true } })).toEqual({ code: "CHEM", name: "ZZ B.Sc. Chemistry", durationYears: 4, departmentId: id.PHYDept, intake: 77, attendanceThreshold: 80, regulator: "UGC", exitPoints: JSON.stringify([{ afterYear: 1, award: "CERTIFICATE", credits: 40, extraCredits: 4 }]) });
    await db.programme.update({ where: { id: id.CHEProg! }, data: { departmentId: id.CHEDept! } });
    await db.studentProgramme.update({ where: { studentMembershipId: m.asha! }, data: { yearOfStudy: 3 } });
    expect(await saveProgrammeBasicsAction(FORM_IDLE, form({ id: id.CHEProg!, departmentId: id.CHEDept!, code: "CHEM", name: "ZZ B.Sc. Chemistry", level: "UG", durationYears: "2" }))).toMatchObject({ ok: false, field: "durationYears", message: t("academics.refuseYearsBelowStudents", { years: 2 }) });

    const rules = { minPercentPerCourse: "40", atktLimit: "4", totalCredits: "120", internalMax: "40", externalMax: "60", minTermCredits: "0", maxTermCredits: "30", gradingTable: "O 10 90\nP 4 40\nF 0 0" };
    expect(await saveSchemeAction(FORM_IDLE, form({ id: id.CHEScheme!, programmeId: id.CHEProg!, name: "ZZ CHE pattern of 2026", effectiveYear: "2026", ...rules }))).toMatchObject({ ok: true });
    expect((await db.scheme.findUniqueOrThrow({ where: { id: id.CHEScheme! } })).name).toBe("ZZ CHE pattern of 2026");

    const terms = await draw(await TermsPage(asked({ edit: id.term! })));
    expect(terms).toContain('value="ZZ Odd 2026"');
    expect(await saveTermAction(FORM_IDLE, form({ id: id.term!, name: "ZZ Odd term 2026", academicYear: "2026-27", startsOn: "2026-07-01", endsOn: "2026-12-05", registrationOpensOn: "2026-06-20", registrationClosesOn: "2026-07-15" }))).toMatchObject({ ok: true });
    expect((await db.academicTerm.findUniqueOrThrow({ where: { id: id.term! } })).endsOn).toBe("2026-12-05");

    expect(await draw(await TermsPage(asked({ edit: id.closet! })))).toContain('value="ZZ Closet"');
    expect(await saveRoomAction(FORM_IDLE, form({ id: id.closet!, name: "ZZ Tutorial room", capacity: "12", kind: "CLASSROOM" }))).toMatchObject({ ok: true, message: t("academics.saved") });
    expect(await db.room.findUniqueOrThrow({ where: { id: id.closet! }, select: { name: true, capacity: true } })).toEqual({ name: "ZZ Tutorial room", capacity: 12 });

    const teacher = await as("cheTeacher", "FACULTY");
    const test = { offeringId: id.CHEOffering!, name: "ZZ Unit tset", kind: "UNIT_TEST", maxMarks: "20", weight: "10", coCodes: "" };
    expect(await saveComponentAction(FORM_IDLE, form(test))).toMatchObject({ ok: true });
    const made = await db.internalComponent.findFirstOrThrow({ where: { offeringId: id.CHEOffering! }, select: { id: true } });
    const page = await draw(await CoursePage({ params: Promise.resolve({ offeringId: id.CHEOffering! }), searchParams: Promise.resolve({ tab: "marks" }) }));
    expect(page).toContain('value="ZZ Unit tset"');
    expect(page).toContain(t("academics.removeEntry", { name: "ZZ Unit tset" }));
    expect(await saveComponentAction(FORM_IDLE, form({ ...test, id: made.id, name: "ZZ Unit test", maxMarks: "25" }))).toMatchObject({ ok: true });
    expect(await db.internalComponent.findMany({ where: { offeringId: id.CHEOffering! }, select: { id: true, name: true, maxMarks: true } })).toEqual([{ id: made.id, name: "ZZ Unit test", maxMarks: 25 }]);
    // With a mark in it, it is not taken off; the mark gone, it is, and a second press changes nothing.
    await db.internalMark.create({ data: { schoolId: id.college!, componentId: made.id, studentMembershipId: m.asha!, marksTenths: 100, enteredByUserId: u.cheTeacher! } });
    expect(await removeComponentAction(FORM_IDLE, form({ offeringId: id.CHEOffering!, componentId: made.id }))).toMatchObject({ ok: false, message: t("academics.refuseUsedCOMPONENT", { name: "ZZ Unit test" }) });
    await expect(removeComponent(await as("matTeacher", "FACULTY"), made.id)).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    await db.internalMark.deleteMany({ where: { componentId: made.id } });
    await as("cheTeacher", "FACULTY");
    const door = async () => (await componentRemovePost(post({}), { params: Promise.resolve({ componentId: made.id }) })).json();
    expect([await door(), await door()]).toEqual([{ changed: true }, { changed: false }]);
    // Locked, nothing of it changes and nothing is taken off.
    const kept = await saveComponent(teacher, id.CHEOffering!, { name: "ZZ Kept", kind: "UNIT_TEST", maxMarks: 20, weight: 10, coCodes: [] });
    const lock = await db.internalLock.create({ data: { schoolId: id.college!, offeringId: id.CHEOffering!, termId: id.term!, lockedByUserId: u.head!, outOf: 40, totalsJson: "{}" } as never, select: { id: true } });
    await expect(removeComponent(await as("cheTeacher", "FACULTY"), kept.id)).rejects.toMatchObject({ key: "academics.refuseLocked" });
    await expect(saveOffering(await as("office", "ADMIN"), await offeringOf("CHE", { lectureHours: 5 }))).rejects.toMatchObject({ key: "academics.refuseLocked" });
    await db.internalLock.delete({ where: { id: lock.id } });
  });

  it("an offering is changed from the office's list and the head's page, which offer only one of their own", async () => {
    await as("office", "ADMIN");
    const list = await draw(await OfferingsPage(asked({ termId: id.term!, edit: id.BOTOffering! })));
    expect(list).toContain(t("academics.fieldTeacherFrom"));
    expect(list).toContain(`<input type="hidden" name="id" value="${id.BOTOffering}"/>`);
    expect(await saveOfferingAction(FORM_IDLE, form({ id: id.PHYOffering!, termId: id.term!, courseId: id.PHYCourse!, divisionId: "", facultyMembershipId: m.phyTeacher!, teacherFrom: TODAY, lectureHours: "4", tutorialHours: "0", practicalHours: "0", roomId: "", capacity: "" }))).toMatchObject({ ok: true });
    expect(await offeringOf("PHY")).toMatchObject({ lectureHours: 4, facultyMembershipId: m.phyTeacher });
    await as("head", "HOD");
    expect(await draw(await HodPage(asked({ edit: id.PHYOffering! })))).toContain(`<input type="hidden" name="id" value="${id.PHYOffering}"/>`);
    expect(await draw(await HodPage(asked({ edit: id.MATOffering! })))).not.toContain(t("academics.fieldTeacherFrom"));
  });
});

describe("an entry nothing uses is taken off, and a programme is closed", () => {
  it("each kind goes while nothing names it and is refused once anything does", async () => {
    const schoolId = id.college!;
    const office = await as("office", "ADMIN");
    const refused = { PROGRAMME: id.MATProg, SCHEME: id.MATScheme, COURSE: id.MATCourse, TERM: id.term, ROOM: id.hall, DIVISION: id.MatA, OFFERING: id.MATOffering } as const;
    for (const [kind, entry] of Object.entries(refused)) await expect(removeUnused(office, { kind: kind as "TERM", id: entry! })).rejects.toMatchObject({ key: `academics.refuseUsed${kind}`, status: 409 });
    // A mark in a result alone, in a column no relation holds, keeps a course.
    const alone = (await db.course.create({ data: { schoolId, schemeId: id.MATScheme!, code: "MAT199", name: "ZZ once", semester: 1, creditsL: 1 }, select: { id: true } })).id;
    const run = await db.resultRun.findFirstOrThrow({ where: { schoolId }, select: { id: true } });
    await db.courseResult.create({ data: { schoolId, runId: run.id, studentMembershipId: m.chetan!, courseId: alone, creditsTenths: 10, totalMilli: 1000, maxMilli: 100_000, grade: "F", pointsTenths: 0, status: "FAIL" } });
    await expect(removeUnused(office, { kind: "COURSE", id: alone })).rejects.toMatchObject({ key: "academics.refuseUsedCOURSE", vars: { name: "ZZ once" } });
    // The stores keep things in a room by its name.
    const store = (await db.room.create({ data: { schoolId, name: "ZZ Store", capacity: 5 }, select: { id: true } })).id;
    const asset = await db.asset.create({ data: { schoolId, tagNumber: `ZZA${STAMP}`, name: "ZZ microscope", location: "ZZ Store" }, select: { id: true } });
    await expect(removeUnused(office, { kind: "ROOM", id: store })).rejects.toMatchObject({ key: "academics.refuseUsedROOM" });
    await db.asset.delete({ where: { id: asset.id } });
    expect(await removeUnused(office, { kind: "ROOM", id: store })).toEqual({ changed: true });

    // A whole programme typed by mistake, from its last entry up; its own outcomes go with it.
    const p = (await saveProgramme(office, { departmentId: id.MATDept!, code: "OOPS", name: "ZZ Oops", level: "UG", durationYears: 3, intake: 10, regulator: "UGC", exitPoints: [] })).id;
    await db.programmeOutcome.create({ data: { schoolId, programmeId: p, code: "PO1", text: "ZZ" } });
    const sc = (await db.scheme.create({ data: { schoolId, programmeId: p, name: "ZZ Oops 2026", effectiveYear: 2026 }, select: { id: true } })).id;
    const k = (await db.course.create({ data: { schoolId, schemeId: sc, code: "OOP1", name: "ZZ Oop", semester: 1, creditsL: 1 }, select: { id: true } })).id;
    await db.courseOutcomeMap.create({ data: { schoolId, courseId: k, coCode: "CO1", poCode: "PO1", level: 1 } });
    const klass = (await db.class.create({ data: { schoolId, name: "ZZ OopA", gradeLevel: "1", joinCode: `ZCOOP${String(STAMP).slice(-5)}` }, select: { id: true } })).id;
    const d = (await db.division.create({ data: { schoolId, classId: klass, programmeId: p, yearOfStudy: 1, academicYear: "2026–27" }, select: { id: true } })).id;
    const o = (await db.courseOffering.create({ data: { schoolId, termId: id.term!, courseId: k, divisionId: d, facultyMembershipId: m.third! }, select: { id: true } })).id;
    // Two presses at one moment: one takes it off, the other finds it gone.
    const twice = (await db.room.create({ data: { schoolId, name: "ZZ Twice", capacity: 5 }, select: { id: true } })).id;
    expect((await Promise.all([1, 2].map(() => removeUnused(office, { kind: "ROOM", id: twice })))).map((x) => x.changed).sort()).toEqual([false, true]);
    const spare = (await db.academicTerm.create({ data: { schoolId, name: "ZZ Spare", academicYear: "2027–28", startsOn: "2027-07-01", endsOn: "2027-11-30", registrationOpensOn: "2027-06-20", registrationClosesOn: "2027-07-15" }, select: { id: true } })).id;
    for (const [kind, entry] of [["PROGRAMME", p], ["SCHEME", sc], ["COURSE", k], ["DIVISION", d]] as const) await expect(removeUnused(office, { kind, id: entry })).rejects.toMatchObject({ key: `academics.refuseUsed${kind}` });
    // An offering is its department's head's to take off as well, and no other head's.
    await expect(removeUnused(await as("head", "HOD"), { kind: "OFFERING", id: o })).rejects.toMatchObject({ key: "academics.refuseOtherDepartment" });
    await expect(removeUnused(await as("mathsHead", "HOD"), { kind: "COURSE", id: k })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await removeUnused(await as("mathsHead", "HOD"), { kind: "OFFERING", id: o })).toEqual({ changed: true });
    expect(await told("third", "academics.notifyNoLongerDivisionTitle")).toBe(1);
    await as("office", "ADMIN");
    for (const [kind, entry] of [["COURSE", k], ["SCHEME", sc], ["DIVISION", d]] as const) expect(await (await removePost(post({ kind, id: entry }))).json()).toEqual({ changed: true });
    expect(await removeEntryAction(FORM_IDLE, form({ kind: "PROGRAMME", id: p, back: "/admin/academics/programmes" }))).toMatchObject({ ok: true, message: t("academics.entryRemoved") });
    expect(await removeEntryAction(FORM_IDLE, form({ kind: "TERM", id: spare, back: "https://zz.invalid/" }))).toMatchObject({ ok: true, message: t("academics.entryRemoved") });
    expect(await (await removePost(post({ kind: "PROGRAMME", id: p }))).json()).toEqual({ changed: false });
    expect(await db.class.count({ where: { id: klass } })).toBe(0);
    // Another college's entry is not there for this one.
    const other = await db.school.create({ data: { name: `ZZ Gap course other ${STAMP}`, slug: `zz-gap-course-other-${STAMP}`, code: `ZD${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-course-other-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true }, select: { id: true } });
    schools.push(other.id);
    const theirs = (await db.room.create({ data: { schoolId: other.id, name: "ZZ Theirs", capacity: 5 }, select: { id: true } })).id;
    expect(await removeUnused(await as("office", "ADMIN"), { kind: "ROOM", id: theirs })).toEqual({ changed: false });
    expect(await db.room.count({ where: { id: theirs } })).toBe(1);
  });

  it("counts every table with a column for the entry, tied by the database or not", () => {
    expect(columnsNaming({ model: "Course", column: "courseId" })).toEqual(expect.arrayContaining(["CourseOffering.courseId", "ExamMark.courseId", "CourseResult.courseId", "Backlog.courseId", "Revaluation.courseId", "ExamGrace.courseId"]));
    expect(columnsNaming({ model: "Programme", column: "programmeId" })).toEqual(expect.arrayContaining(["Scheme.programmeId", "FeeStructure.programmeId", "CollegeApplication.programmeId", "AdmissionRound.programmeId", "CollegeApprovalSeat.programmeId"]));
    expect(columnsNaming({ model: "CourseOffering", column: "offeringId" })).toEqual(expect.arrayContaining(["Assignment.offeringId", "Studio.offeringId", "PracticalRecord.offeringId", "DefaulterNotice.offeringId", "OfferingSlot.offeringId"]));
  });

  it("a programme is closed once nobody studies in it and no application waits; it leaves the lists, takes nobody, and is opened again", async () => {
    const schoolId = id.college!;
    const office = await as("office", "ADMIN");
    await expect(closeProgramme(office, id.ZOOProg!, true)).resolves.toEqual({ changed: true });
    expect(await closeProgramme(office, id.ZOOProg!, true)).toEqual({ changed: false });
    await expect(closeProgramme(office, id.BOTProg!, true)).rejects.toMatchObject({ key: "academics.refuseCloseStudents", vars: { code: "BOT", count: 2 } });
    const s = await academicsStructure(office);
    expect(s.closedProgrammes).toEqual([{ id: id.ZOOProg, code: "ZOO", name: "ZZ B.Sc. ZOO", closedOn: TODAY }]);
    expect([s.programmes, s.schemes, s.courses].map((rows) => JSON.stringify(rows).includes("ZOO"))).toEqual([false, false, false]);
    await expect(saveSeat(office, { studentMembershipId: m.dev!, programmeId: id.ZOOProg!, schemeId: id.ZOOScheme!, entryYear: 2026, yearOfStudy: 1, semester: 1, divisionId: null, rollNumber: null, prn: null })).rejects.toMatchObject({ key: "academics.refuseUnknownScheme" });
    const page = words(await draw(await ProgrammesPage(asked())));
    expect(page).toContain(`ZOO ZZ B.Sc. ZOO · ${t("academics.closedOn", { date: "16/09/2026" })}`);
    expect(await closeProgrammeAction(FORM_IDLE, form({ programmeId: id.ZOOProg!, closed: "0" }))).toMatchObject({ ok: true, message: t("academics.programmeOpened") });
    expect((await academicsStructure(office)).closedProgrammes).toBeUndefined();
    const round = await db.admissionRound.create({ data: { schoolId, intakeYear: 2026, kind: "CAP1", name: "ZZ Round", opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2026-08-01T00:00:00Z") }, select: { id: true } });
    await db.collegeApplication.create({ data: { schoolId, roundId: round.id, programmeId: id.ZOOProg!, number: 1, applicantName: "ZZ Applicant", category: "OPEN", quota: "INSTITUTE", status: "OFFERED" } });
    expect(await (await closePost(post({ closed: true }), { params: Promise.resolve({ programmeId: id.ZOOProg! }) })).json()).toMatchObject({ error: t("academics.refuseCloseApplications", { code: "ZOO", count: 1 }) });
    await expect(closeProgramme(await as("principal", "PRINCIPAL"), id.ZOOProg!, true)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("what the office and the head read where they pressed (24 December 2026)", () => {
  it("a room whose name is taken is answered at its name, with everything typed still in the form", async () => {
    await as("office", "ADMIN");
    const [taken, closet] = await Promise.all([id.hall!, id.closet!].map((x) => db.room.findUniqueOrThrow({ where: { id: x } })));
    const typed = { id: closet!.id, name: taken!.name, capacity: "31", kind: "SEMINAR" };
    expect(await saveRoomAction(FORM_IDLE, form(typed))).toMatchObject({ ok: false, field: "name", message: t("academics.refuseCodeTaken"), values: typed });
    expect(await db.room.findUniqueOrThrow({ where: { id: closet!.id } })).toEqual(closet);
  });

  it("a term's name in use is said at the name as well", async () => {
    await as("office", "ADMIN");
    const term = await db.academicTerm.findUniqueOrThrow({ where: { id: id.term! } });
    expect(await saveTermAction(FORM_IDLE, form({ name: term.name, academicYear: term.academicYear, startsOn: "2031-07-01", endsOn: "2031-11-30", registrationOpensOn: "2031-06-20", registrationClosesOn: "2031-07-15" }))).toMatchObject({ ok: false, field: "name", message: t("academics.refuseCodeTaken") });
  });

  it("a scheme's name in use is said at the name, a course offered twice at the course", async () => {
    await as("office", "ADMIN");
    const scheme = await db.scheme.findUniqueOrThrow({ where: { id: id.PHYScheme! } });
    const rules = { minPercentPerCourse: "40", atktLimit: "4", totalCredits: "120", internalMax: "40", externalMax: "60", minTermCredits: "0", maxTermCredits: "30", gradingTable: "O 10 90\nP 4 40\nF 0 0" };
    expect(await saveSchemeAction(FORM_IDLE, form({ programmeId: scheme.programmeId, name: scheme.name, effectiveYear: "2026", ...rules }))).toMatchObject({ ok: false, field: "name", message: t("academics.refuseCodeTaken") });
    // To a division, as there the database alone says that the course is offered already.
    const division = await createDivision(await as("office", "ADMIN"), { programmeId: id.PHYProg!, yearOfStudy: 1, name: "ZZ PHY twice", academicYear: "2026–27" });
    await db.courseOffering.create({ data: { schoolId: id.college!, termId: id.term!, courseId: id.PHYCourse!, divisionId: division.id } });
    expect(await saveOfferingAction(FORM_IDLE, form({ termId: id.term!, courseId: id.PHYCourse!, divisionId: division.id, facultyMembershipId: "", lectureHours: "3", tutorialHours: "0", practicalHours: "0", roomId: "", capacity: "" }))).toMatchObject({ ok: false, field: "courseId", message: t("academics.refuseCodeTaken") });
    await db.courseOffering.deleteMany({ where: { schoolId: id.college!, divisionId: division.id } });
    await db.division.deleteMany({ where: { schoolId: id.college!, id: division.id } });
  });

  it("a programme made shorter than an exit names the exit in the way, at the years", async () => {
    await as("office", "ADMIN");
    const schoolId = id.college!;
    const exits = (years: number[]) => JSON.stringify(years.map((afterYear) => ({ afterYear, award: "DIPLOMA", credits: 40 * afterYear })));
    const p = (await db.programme.create({ data: { schoolId, departmentId: id.MATDept!, code: "ZEX", name: "ZZ exits", level: "UG", durationYears: 4, intake: 10, regulator: "UGC", exitPoints: exits([1, 3]) }, select: { id: true } })).id;
    const save = (durationYears: string) => saveProgrammeBasicsAction(FORM_IDLE, form({ id: p, departmentId: id.MATDept!, code: "ZEX", name: "ZZ exits", level: "UG", durationYears, regulator: "UGC", attendanceThreshold: "75" }));
    expect(await save("2")).toMatchObject({ ok: false, field: "durationYears", message: "This programme has an exit after year 3. Take that exit off first." });
    await db.programme.update({ where: { id: p }, data: { exitPoints: exits([1, 2, 3]) } });
    expect(await save("1")).toMatchObject({ ok: false, field: "durationYears", message: "This programme has exits after years 2, 3. Take those exits off first." });
    expect((await db.programme.findUniqueOrThrow({ where: { id: p } })).durationYears).toBe(4);
    expect(await save("3")).toMatchObject({ ok: true });
    await db.programme.delete({ where: { id: p } });
  });

  it("a head without a group is pointed to the form below, a teacher to the head; one student is 1 student", async () => {
    await person("menHead", "HOD");
    await person("menTeacher", "FACULTY");
    await department("MEN", "menHead", "menTeacher");
    await student("menOne", "MEN");
    const read = async (who: string, role: string) => {
      await as(who, role);
      return words(await draw(await MentoringPage(asked())));
    };
    const head = await read("menHead", "HOD");
    expect(head).toContain("Form the first one below.");
    expect(head).toContain(t("academics.newGroupTitle"));
    expect(head).not.toContain(t("academics.mentoringNoneBody"));
    expect(await read("menTeacher", "FACULTY")).toContain(t("academics.mentoringNoneBody"));
    await db.mentoringGroup.create({ data: { schoolId: id.college!, facultyMembershipId: m.menTeacher!, termId: id.term!, name: "ZZ MEN group", members: { create: { schoolId: id.college!, studentMembershipId: m.menOne! } } } });
    const one = await read("menTeacher", "FACULTY");
    expect(one).toContain("· 1 student");
    expect(one).not.toContain("1 students");
  });

  it("closing, opening and taking off say what was done in the row's own form, and why not", async () => {
    await as("office", "ADMIN");
    const p = (await db.programme.create({ data: { schoolId: id.college!, departmentId: id.MATDept!, code: "ZRW", name: "ZZ row", level: "UG", durationYears: 3, intake: 10, regulator: "UGC" }, select: { id: true } })).id;
    const close = (closed: "0" | "1", programmeId = p) => closeProgrammeAction(FORM_IDLE, form({ programmeId, closed }));
    expect(await close("1")).toMatchObject({ ok: true, message: t("academics.programmeClosed") });
    expect(await close("0")).toMatchObject({ ok: true, message: t("academics.programmeOpened") });
    expect(await close("1", id.CHEProg!)).toMatchObject({ ok: false, message: expect.stringContaining("CHE") });
    expect(await removeEntryAction(FORM_IDLE, form({ kind: "PROGRAMME", id: id.CHEProg!, back: "/admin/academics/programmes" }))).toMatchObject({ ok: false, message: expect.stringContaining("is in use, so it cannot be removed") });
    expect(await removeEntryAction(FORM_IDLE, form({ kind: "PROGRAMME", id: p, back: "/admin/academics/programmes" }))).toMatchObject({ ok: true, message: t("academics.entryRemoved") });
  });
});

describe("what the yearly national return asks of a programme", () => {
  /** The three levels and five awards that a phone installed before December 2026 knows. */
  const OLD_LEVELS = ["UG", "PG", "DIPLOMA"];
  const OLD_AWARDS = ["CERTIFICATE", "DIPLOMA", "DEGREE", "HONOURS_DEGREE", "ADVANCED_DIPLOMA"];
  const YEAR = 2026;
  let own: string;
  let dept: string;
  const prog: Record<string, string> = {};
  const admin = async () => {
    __resetCookies();
    __setHeaders({});
    await createSession(u.retOffice!, { schoolId: own, role: "ADMIN" as never });
    return (await getSession())!;
  };
  const make = async (code: string, level: string, years: number, students: number, more: object = {}) => {
    prog[code] = (await db.programme.create({ data: { schoolId: own, departmentId: dept, code, name: `ZZ ${code}`, level, durationYears: years, intake: students, regulator: "UGC", ...more }, select: { id: true } })).id;
    const schemeId = (await db.scheme.create({ data: { schoolId: own, programmeId: prog[code]!, name: `ZZ ${code} scheme`, effectiveYear: 2026 }, select: { id: true } })).id;
    const rows = Array.from({ length: students }, (_, i) => ({ user: `zzgcu${STAMP}${code.toLowerCase()}${i}`, membership: `zzgcm${STAMP}${code.toLowerCase()}${i}` }));
    if (!rows.length) return;
    await db.user.createMany({ data: rows.map((x) => ({ id: x.user, name: "ZZ Course reader", email: `${x.user}@test.invalid`, prefs: "{}" })) });
    users.push(...rows.map((x) => x.user));
    await db.membership.createMany({ data: rows.map((x) => ({ id: x.membership, userId: x.user, schoolId: own, role: "STUDENT", status: "ACTIVE", joinedAt: new Date("2026-07-01T06:00:00Z") })) });
    await db.studentProgramme.createMany({ data: rows.map((x) => ({ schoolId: own, studentMembershipId: x.membership, programmeId: prog[code]!, schemeId, entryYear: YEAR, yearOfStudy: 1 })) });
  };
  const cells = (csv: string) => csv.trim().split("\r\n").map((l) => l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => x.replace(/^"|"$/g, "")));
  const survey = async (year = YEAR) => cells((await buildFiling(own, "AISHE", year, null)).body).filter((r) => r[0] === "Programmes and intake");

  beforeAll(async () => {
    own = (await db.school.create({ data: { name: `ZZ Gap course return ${STAMP}`, slug: `zz-gap-course-return-${STAMP}`, code: `ZR${String(STAMP).slice(-7)}`, contactEmail: `zz-gap-course-return-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", streamsJson: JSON.stringify(["COMMERCE", "ENGINEERING"]), isTestFixture: true } as never, select: { id: true } })).id;
    schools.push(own);
    await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC"].map((module) => ({ schoolId: own, module })) });
    u.retOffice = (await db.user.create({ data: { name: "ZZ Course return office", email: `zz-gap-course-return-${STAMP}@test.invalid`, prefs: "{}", isMinor: false }, select: { id: true } })).id;
    users.push(u.retOffice);
    await db.membership.create({ data: { userId: u.retOffice, schoolId: own, role: "ADMIN", status: "ACTIVE", joinedAt: new Date("2026-06-01T00:00:00Z") } });
    dept = (await db.department.create({ data: { schoolId: own, code: "ZZCOM", name: "ZZ Commerce" }, select: { id: true } })).id;
    await make("BCOM", "UG", 3, 24);
    await make("DBCOM", "UG", 3, 30);
    await make("CERT", "CERTIFICATE", 1, 4);
    await make("PHD", "DOCTORATE", 3, 3);
    await make("PGD", "PG_DIPLOMA", 1, 2);
    await make("DIP", "DIPLOMA", 3, 1);
    await make("NEW", "INTEGRATED", 5, 0);
  });

  it("the office types them on the programme's row: the form of one programme opens, says what is missing, keeps what is typed and nothing else moves", async () => {
    await admin();
    const before = await db.programme.findUniqueOrThrow({ where: { id: prog.DBCOM! } });
    const page = await draw(await ProgrammesPage(asked()));
    expect(words(page)).toContain("Way of teaching: Regular");
    expect(words(page)).toContain("The yearly national return also asks for: First taught in the year, Examination system, Basis of admission, Languages of teaching, Languages of examination.");
    expect(page).toContain(`?return=${prog.DBCOM}#edit`);
    expect(page).not.toContain('name="teaching"');
    const open = await draw(await ProgrammesPage(asked({ return: prog.DBCOM! })));
    expect(open.match(/name="teaching"/g)).toHaveLength(24);
    const f = form({ id: prog.DBCOM!, startYear: "2012", mode: "DISTANCE", examSystem: "ANNUAL", admissionBasis: "MERIT" });
    for (const [k, v] of [["teaching", "ENGLISH"], ["teaching", "MARATHI"], ["teaching", "MARATHI"], ["examination", "ENGLISH"]] as const) f.append(k, v);
    expect(await saveProgrammeReturnAction(FORM_IDLE, f)).toMatchObject({ ok: true });
    const after = await db.programme.findUniqueOrThrow({ where: { id: prog.DBCOM! } });
    expect(after).toEqual({ ...before, startYear: 2012, mode: "DISTANCE", examSystem: "ANNUAL", admissionBasis: "MERIT", languagesJson: JSON.stringify({ teaching: ["ENGLISH", "MARATHI"], examination: ["ENGLISH"] }) });
    expect(words(await draw(await ProgrammesPage(asked())))).toContain("First taught in the year: 2012 · Way of teaching: Distance · Examination system: Yearly · Basis of admission: Marks of the last examination · Languages of teaching: English, Marathi · Languages of examination: English");
    // Another form of the row leaves them; a box emptied takes its answer back.
    expect(await saveProgrammeBasicsAction(FORM_IDLE, form({ id: prog.DBCOM!, departmentId: dept, code: "DBCOM", name: "ZZ DBCOM", level: "UG", durationYears: "3", months: "" }))).toMatchObject({ ok: true });
    expect((await db.programme.findUniqueOrThrow({ where: { id: prog.DBCOM! } })).startYear).toBe(2012);
    // Its first students came in 2026: every return counts no seats before the first year.
    expect(await saveProgrammeReturnAction(FORM_IDLE, form({ id: prog.PGD!, startYear: "2027" }))).toMatchObject({ ok: false, field: "startYear", message: t("academics.refuseStartYearAfterStudents", { year: "2026" }) });
    expect(await saveProgrammeReturnAction(FORM_IDLE, form({ id: prog.PGD!, startYear: "2026" }))).toMatchObject({ ok: true });
    expect(await saveProgrammeReturnAction(FORM_IDLE, form({ id: prog.PGD!, startYear: "" }))).toMatchObject({ ok: true });
    expect(await db.programme.findUniqueOrThrow({ where: { id: prog.PGD! }, select: { startYear: true, mode: true, languagesJson: true } })).toEqual({ startYear: null, mode: null, languagesJson: null });
    expect(await saveProgrammeReturnAction(FORM_IDLE, form({ id: prog.PGD!, startYear: "2028" }))).toMatchObject({ ok: false, field: "startYear", message: t("academics.refuseStartYear", { year: 2027 }) });
  });

  it("a course of six months is one year begun and 6 months; months that make other years are refused, whoever changes which", async () => {
    await admin();
    const basics = (months: string, durationYears: string) => saveProgrammeBasicsAction(FORM_IDLE, form({ id: prog.CERT!, departmentId: dept, code: "CERT", name: "ZZ CERT", level: "CERTIFICATE", durationYears, months }));
    expect(await basics("13", "1")).toMatchObject({ ok: false, field: "months", message: t("academics.refuseMonths", { months: 13, meant: 2, years: 1 }) });
    expect(await basics("12", "1")).toMatchObject({ ok: true });
    expect(await basics("6", "1")).toMatchObject({ ok: true });
    const page = words(await draw(await ProgrammesPage(asked())));
    expect(page).toContain("Certificate · ZZ Commerce · length in months: 6 · intake 4");
    const sent = { id: prog.CERT!, departmentId: dept, code: "CERT", name: "ZZ CERT", level: "CERTIFICATE", intake: 4, regulator: "UGC", exitPoints: [] };
    // Through the door, the months left out: they stay, and hold the years.
    expect((await programmesPost(post({ ...sent, durationYears: 2 }))).status).toBe(422);
    expect((await programmesPost(post({ ...sent, durationYears: 1 }))).status).toBe(200);
    expect((await db.programme.findUniqueOrThrow({ where: { id: prog.CERT! } })).months).toBe(6);
    expect((await programmesPost(post({ ...sent, durationYears: 1, mode: "POSTAL" }))).status).toBe(422);
    // A new one, by the page's own form.
    expect(await saveProgrammeAction(FORM_IDLE, form({ departmentId: dept, code: "EVE", name: "ZZ Evening", level: "CERTIFICATE", durationYears: "2", months: "18", intake: "0", regulator: "UGC", attendanceThreshold: "75" }))).toMatchObject({ ok: true });
    const made = await db.programme.findFirstOrThrow({ where: { schoolId: own, code: "EVE" }, select: { id: true, months: true, level: true } });
    expect(made).toMatchObject({ months: 18, level: "CERTIFICATE" });
    expect(await removeUnused(await admin(), { kind: "PROGRAMME", id: made.id })).toEqual({ changed: true });
  });

  it("the survey prints each programme's facts, and counts the 30 taught at a distance apart from the others", async () => {
    const closed = (await db.programme.create({ data: { schoolId: own, departmentId: dept, code: "OLD", name: "ZZ OLD", level: "DIPLOMA", durationYears: 2, regulator: "UGC", archivedAt: new Date("2026-08-31T20:00:00Z") }, select: { id: true } })).id;
    const rows = await survey();
    const facts = "Level / Length in months / Status / First taught in the year / Way of teaching / Examination system / Basis of admission / Languages of teaching / Languages of examination";
    const of = (code: string) => rows.filter((r) => r[1] === `${code} ZZ ${code}` && r[2] === facts).map((r) => r[3]);
    expect(of("DBCOM")).toEqual(["Undergraduate / 36 / Running / 2012 / Distance / Yearly / Marks of the last examination / English; Marathi / English"]);
    expect(of("CERT")).toEqual(["Certificate / 6 / Running / Not said / Regular / Not said / Not said / Not said / Not said"]);
    expect(of("NEW")).toEqual(["Integrated (two degrees in one course) / 60 / No students / Not said / Regular / Not said / Not said / Not said / Not said"]);
    // Closed on 1 September by the college's own day.
    expect(of("OLD")).toEqual(["Diploma / 24 / closed on 01/09/2026 / Not said / Regular / Not said / Not said / Not said / Not said"]);
    expect(rows.find((r) => r[1] === "DBCOM ZZ DBCOM (UG, 3)")?.[3]).toMatch(/^30 \/ 30 \//);
    expect(rows.find((r) => r[1] === "PHD ZZ PHD (Doctorate, 3)")?.[3]).toMatch(/^3 \/ 3 \//);
    expect(rows.filter((r) => r[2] === "Programmes / Students").map((r) => [r[1], r[3]])).toEqual([["Way of teaching: Regular", "6 / 34"], ["Way of teaching: Distance", "1 / 30"]]);
    // The year before, it was not closed yet.
    expect((await survey(YEAR - 1)).filter((r) => r[1] === "OLD ZZ OLD" && r[2] === facts).map((r) => r[3])).toEqual(["Diploma / 24 / No students / Not said / Regular / Not said / Not said / Not said / Not said"]);
    await db.programme.delete({ where: { id: closed } });
    await db.programme.update({ where: { id: prog.DBCOM! }, data: { mode: null } });
    expect((await survey()).some((r) => r[2] === "Programmes / Students")).toBe(false);
  });

  it("a programme closed when its last students have gone keeps them in that year's returns, and is in none of the years after", async () => {
    await make("LAST", "UG", 1, 2, { stream: "COMMERCE" });
    const office = await admin();
    await expect(closeProgramme(office, prog.LAST!, true)).rejects.toMatchObject({ key: "academics.refuseCloseStudents" });
    const theirs = { in: [0, 1].map((i) => `zzgcm${STAMP}last${i}`) };
    await db.studentProgramme.updateMany({ where: { studentMembershipId: theirs }, data: { status: "COMPLETED" } });
    await db.membership.updateMany({ where: { id: theirs }, data: { leftAt: new Date("2026-09-10T06:00:00Z") } });
    const [table, count] = [async () => (await survey()).filter((r) => r[1]!.startsWith("LAST ZZ LAST")), async () => (await buildFiling(own, "AISHE", YEAR, null)).figures];
    const before = await count();
    const [line] = await table();
    expect(line![3]).toMatch(/^2 \/ 2 \//);
    expect(await closeProgramme(office, prog.LAST!, true)).toEqual({ changed: true });
    expect(await count()).toEqual(before);
    const after = await table();
    expect(after[0]).toEqual(line);
    expect(after[1]![3]).toBe("Undergraduate / 12 / closed on 16/09/2026 / Not said / Regular / Not said / Not said / Not said / Not said");
    expect(after).toHaveLength(2);
    expect((await survey(YEAR + 1)).some((r) => r[1]!.startsWith("LAST"))).toBe(false);
  });

  it("a graduate let go with the results of June does not keep a closed programme in the new year; one who left in the middle of it does", async () => {
    await make("SUMMER", "UG", 1, 1, { stream: "COMMERCE" });
    const theirs = `zzgcm${STAMP}summer0`;
    const enrolment = (await db.programmeEnrolment.create({ data: { schoolId: own, studentMembershipId: theirs, programmeId: prog.SUMMER!, yearOfEntry: YEAR - 1, category: "OPEN", quota: "CAP", status: "COMPLETED" }, select: { id: true } })).id;
    const runs = async (left: string, status: string, archivedAt: string) => {
      await db.membership.update({ where: { id: theirs }, data: { leftAt: new Date(`${left}T12:00:00Z`) } });
      await db.programmeEnrolment.update({ where: { id: enrolment }, data: { status } });
      await db.programme.update({ where: { id: prog.SUMMER! }, data: { archivedAt: new Date(`${archivedAt}T06:00:00Z`) } });
      const g = await gatherFacts(own, "2026-06-01", "2027-05-31", {});
      return [g.facts.programmes, (await buildFiling(own, "AISHE", YEAR, null)).figures.programmes].map((n) => n! - others);
    };
    const others = await db.programme.count({ where: { schoolId: own, OR: [{ archivedAt: null }, { id: prog.LAST! }], NOT: { id: prog.SUMMER! } } });
    expect(await runs("2026-07-10", "COMPLETED", "2026-08-05")).toEqual([0, 0]);
    // The first and the last day of the months the results come in.
    expect(await runs("2026-06-01", "COMPLETED", "2026-08-05")).toEqual([0, 0]);
    expect(await runs("2026-11-30", "COMPLETED", "2026-12-05")).toEqual([0, 0]);
    expect(await runs("2026-12-01", "COMPLETED", "2026-12-05")).toEqual([1, 1]);
    expect(await runs("2026-07-10", "LEFT", "2026-08-05")).toEqual([1, 1]);
    await db.programme.delete({ where: { id: prog.SUMMER! } });
    await db.membership.delete({ where: { id: theirs } });
  });

  it("the teaching practice of a course closed in the year still counts its student teachers of that year", async () => {
    await make("BEDX", "UG", 1, 1, { stream: "EDUCATION" });
    const students = async (year: number) => (await teachingPracticeSummary(own, year)).students;
    expect(await students(YEAR)).toBe(1);
    const theirs = `zzgcm${STAMP}bedx0`;
    await db.studentProgramme.updateMany({ where: { studentMembershipId: theirs }, data: { status: "COMPLETED" } });
    await db.membership.updateMany({ where: { id: theirs }, data: { leftAt: new Date("2026-09-10T06:00:00Z") } });
    const open = await students(YEAR);
    await closeProgramme(await admin(), prog.BEDX!, true);
    expect([open, await students(YEAR), await students(YEAR + 1)]).toEqual([1, 1, 0]);
    await db.programme.delete({ where: { id: prog.BEDX! } });
    await db.membership.delete({ where: { id: theirs } });
  });

  it("a share of the programmes is taken of the same programmes: one closed before the years read is in neither side", async () => {
    const shares = async (from: number) => { const g = await gatherFacts(own, `${from}-06-01`, `${from + 1}-05-31`, {}); return [g.facts.programmes, g.facts.programmesRevised, g.facts.cbcsProgrammes, g.facts.totalCourses]; };
    const running = await db.programme.count({ where: { schoolId: own, archivedAt: null } });
    const [revised, choice, taught] = (await shares(YEAR)).slice(1) as number[];
    const gone = (await db.programme.create({ data: { schoolId: own, departmentId: dept, code: "GONE", name: "ZZ GONE", level: "UG", durationYears: 3, regulator: "UGC", archivedAt: new Date("2025-08-01T06:00:00Z"), schemes: { create: { schoolId: own, name: "ZZ GONE scheme", effectiveYear: 2026, courses: { create: { schoolId: own, code: "GONE1", name: "ZZ Gone", semester: 1, creditsL: 3, kind: "ELECTIVE" } } } } }, select: { id: true } })).id;
    expect((await shares(YEAR)).slice(1)).toEqual([revised, choice, taught]);
    expect((await shares(YEAR - 2))[0]).toBe((await shares(YEAR))[0]! + 1);
    // The one closed this month, with students of this year, is among this year's.
    expect((await shares(YEAR))[0]).toBe(running + 1);
    await db.programme.delete({ where: { id: gone } });
    await db.programme.delete({ where: { id: prog.LAST! } });
    await db.membership.deleteMany({ where: { id: { in: [0, 1].map((i) => `zzgcm${STAMP}last${i}`) } } });
  });

  it("NAAC's count leaves out doctoral students, and at an autonomous college those of a diploma and a certificate too; whoever is helped is counted among the same", async () => {
    const claim = (code: string) => ({ schoolId: own, studentMembershipId: `zzgcm${STAMP}${code}0`, scheme: "OBC_POST_MATRIC", academicYear: "2026-27", status: "SANCTIONED" });
    await db.scholarshipClaim.createMany({ data: ["bcom", "phd", "cert", "pgd", "dip"].map(claim) });
    const facts = async () => { const g = await gatherFacts(own, "2026-06-01", "2027-05-31", {}); return [g.facts.studentYears, g.facts.scholarshipBeneficiaries]; };
    // 24 + 30 + 4 + 2 + 1, without the 3 of the doctorate.
    expect(await facts()).toEqual([61, 4]);
    await db.school.update({ where: { id: own }, data: { kind: "AUTONOMOUS_COLLEGE" } });
    expect(await facts()).toEqual([56, 2]);
    const helped = JSON.parse((await buildFiling(own, "AQAR", YEAR, null)).body) as FilingDocument;
    expect(helped.sections.find((x) => x.heading.startsWith("Students helped"))?.table?.rows).toEqual([["2026-27", 2, 0, 2]]);
    // The survey still counts everybody.
    expect((await buildFiling(own, "AISHE", YEAR, null)).figures).toMatchObject({ enrolled: 64, scholarships: 5 });
    await db.school.update({ where: { id: own }, data: { kind: "COLLEGE" } });
  });

  it("a master's exit after a year is a postgraduate diploma; an older phone is sent the lists it knows, and today's reads the rest beside them", async () => {
    await admin();
    expect(await saveProgrammeExitsAction(FORM_IDLE, form({ id: prog.PGD!, exit1: "PG_DIPLOMA", exitCredits1: "40", exitExtra1: "0" }))).toMatchObject({ ok: true });
    const raw = (await (await structureGet()).json()) as { programmes: { code: string; level: string; levelNow: string; exitPoints: { award: string }[]; exits?: { award: string }[] }[] };
    for (const p of raw.programmes) {
      expect(OLD_LEVELS).toContain(p.level);
      for (const e of p.exitPoints) expect(OLD_AWARDS).toContain(e.award);
    }
    expect(Object.fromEntries(raw.programmes.map((p) => [p.code, [p.level, p.levelNow]]))).toEqual({ BCOM: ["UG", "UG"], DBCOM: ["UG", "UG"], CERT: ["DIPLOMA", "CERTIFICATE"], PHD: ["PG", "DOCTORATE"], PGD: ["PG", "PG_DIPLOMA"], DIP: ["DIPLOMA", "DIPLOMA"], NEW: ["UG", "INTEGRATED"] });
    expect(raw.programmes.find((p) => p.code === "PGD")).toMatchObject({ exitPoints: [], exits: [{ award: "PG_DIPLOMA", afterYear: 1, credits: 40 }] });
    expect(raw.programmes.find((p) => p.code === "BCOM")?.exits).toBeUndefined();
    expect(academicsStructureSchema.parse(raw).programmes).toHaveLength(7);
    expect(words(await draw(await ProgrammesPage(asked())))).toContain("postgraduate diploma");
    expect(programmeSaveSchema.safeParse({ departmentId: dept, code: "X", name: "ZZ X", level: "SUPER_SPECIALITY", durationYears: 3, intake: 1, exitPoints: [] }).success).toBe(false);
    // A student's own registration carries the exits the same way.
    await db.programme.update({ where: { id: id.MATProg! }, data: { exitPoints: JSON.stringify([{ afterYear: 1, award: "PG_DIPLOMA", credits: 40, extraCredits: 0 }, { afterYear: 2, award: "DEGREE", credits: 80, extraCredits: 0 }]) } });
    await as("chetan", "STUDENT");
    const view = (await (await registrationGet(new Request(`https://zz.invalid/api/v1/academics/registration?termId=${id.term}`))).json()) as object;
    expect(view).toMatchObject({ exitPoints: [{ award: "DEGREE" }], exits: [{ award: "PG_DIPLOMA" }, { award: "DEGREE" }] });
    expect(registrationViewSchema.parse(view).exits).toHaveLength(2);
  });

  it("a five-year law course marked integrated keeps the Bar Council's rules, a BBA so marked its warning, and only degrees bring an engineering report", async () => {
    expect(condoneRule({ regulator: "BCI", level: "INTEGRATED" })).toEqual({ subject: 65, overall: 70 });
    expect(condoneRule({ regulator: "BCI", level: "DIPLOMA" })).toBeNull();
    expect(await hasLawDegree(own)).toBe(false);
    await db.programme.update({ where: { id: prog.NEW! }, data: { regulator: "BCI" } });
    expect(await hasLawDegree(own)).toBe(true);
    expect(underUgcButAicte({ code: "BBA", name: "ZZ BBA MBA", regulator: "UGC", level: "INTEGRATED" })).toBe(true);
    const departments: Record<string, string> = {};
    for (const [code, level] of [["ZCRT", "CERTIFICATE"], ["ZPHD", "DOCTORATE"], ["ZDIP", "DIPLOMA"], ["ZINT", "INTEGRATED"], ["ZMTE", "PG"]] as const) {
      departments[code] = (await db.department.create({ data: { schoolId: own, code, name: `ZZ ${code}` }, select: { id: true } })).id;
      await db.programme.create({ data: { schoolId: own, departmentId: departments[code]!, code, name: `ZZ ${code}`, level, durationYears: 3, intake: 10, regulator: "AICTE", stream: "ENGINEERING" } });
    }
    expect((await nbaDepartments(own)).map((d) => d.code)).toEqual(["ZINT", "ZMTE"]);
    expect((await nbaDepartments(own, undefined, "DIPLOMA")).map((d) => d.code)).toEqual(["ZDIP"]);
    expect((await normProgrammes(own)).filter((p) => p.stream === "ENGINEERING")).toHaveLength(5);
  });

  it("the college's own website says a short course in months and the new levels in words, the others as before", () => {
    const start = defaultSiteConfig({ locale: "en", profileAbout: "", addressLine: "", city: "", region: "", postalCode: "", contactEmail: "zz@test.invalid", contactPhone: "", board: "", affiliationNumber: "", kind: "COLLEGE" } as never);
    const config = { ...start, pages: start.pages.map((x) => ({ ...x, on: true })) };
    const data = { schoolName: "ZZ College", slug: "zz-college", logoFileId: null, numbers: [], numbersDateKey: TODAY, faculty: [], appUrl: "https://app.example.test", disclosurePublished: false, facultyPublished: false, news: [], gallery: [], principalName: null, college: true, academics: { classes: [], departments: [{ name: "ZZ Commerce", programmes: [{ name: "ZZ B.Com.", level: "UG", years: 3 }, { name: "ZZ Tally", level: "CERTIFICATE", years: 1, months: 6 }, { name: "ZZ PGD", level: "PG_DIPLOMA", years: 1, months: 12 }] }] } };
    const html = renderSite(config, data as never, "en", "ACADEMICS");
    expect(html).toContain("ZZ B.Com. (UG, 3 years); ZZ Tally (Certificate, length in months: 6); ZZ PGD (Postgraduate diploma, length in months: 12)");
  });

  it("the head reads them and cannot change them", async () => {
    await as("principal", "PRINCIPAL");
    const page = await draw(await ProgrammesPage(asked({ return: id.CHEProg! })));
    expect(words(page)).toContain("Way of teaching: Regular");
    expect(page).not.toContain('name="teaching"');
    expect(await saveProgrammeReturnAction(FORM_IDLE, form({ id: id.CHEProg!, mode: "ONLINE" }))).toMatchObject({ ok: false });
    expect((await db.programme.findUniqueOrThrow({ where: { id: id.CHEProg! } })).mode).toBeNull();
  });
});

/** A department of its own, with a head and a teacher who are in no other. */
async function apart(code: string): Promise<void> {
  await person(`${code}Head`, "HOD");
  await person(`${code}Teacher`, "FACULTY");
  await department(code, `${code}Head`, `${code}Teacher`);
}

describe("the last semester of a course that is not of whole years", () => {
  it("a student of a six-month course in semester 1, or of an eighteen-month one in semester 3, is asked for the terms not here; one a semester short is not", async () => {
    const at = async (code: string, durationYears: number, months: number | null, semester: number) => {
      await apart(code);
      await db.programme.update({ where: { id: id[`${code}Prog`]! }, data: { level: "CERTIFICATE", durationYears, months } });
      await student(`of${code}`, code, undefined, { semester, yearOfStudy: Math.ceil(semester / 2), entryYear: 2022 });
      return (await completionState(id.college!, m[`of${code}`]!, "COURSE_COMPLETION")).state;
    };
    expect({
      sixMonths: await at("SHA", 1, 6, 1),
      eighteen: await at("SHB", 2, 18, 3),
      aYear: await at("SHC", 1, 12, 2),
      noMonths: await at("SHD", 1, null, 2),
      eighteenSecond: await at("SHE", 2, 18, 2),
      aYearFirst: await at("SHF", 1, 12, 1),
      noMonthsFirst: await at("SHG", 1, null, 1),
    }).toEqual({ sixMonths: "EARLIER_TERMS", eighteen: "EARLIER_TERMS", aYear: "EARLIER_TERMS", noMonths: "EARLIER_TERMS", eighteenSecond: "SHORT", aYearFirst: "SHORT", noMonthsFirst: "SHORT" });
    // Seated in the one semester of the course and still in it: its results are awaited, not missing.
    await register("ofSHA", "SHA");
    expect((await completionState(id.college!, m.ofSHA!, "COURSE_COMPLETION")).state).toBe("SHORT");
  });
});

describe("a programme the college runs no longer", () => {
  const enrol = (who: string, code: string, status = "ACTIVE") => db.programmeEnrolment.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, programmeId: id[`${code}Prog`]!, yearOfEntry: 2026, category: "OPEN", quota: "INSTITUTE", status } });
  beforeAll(async () => {
    await apart("END");
    await apart("OLD");
  });

  it("is not closed over a student who is enrolled and has no seat yet; whoever left, or sits in another programme now, does not hold it open", async () => {
    const office = await as("office", "ADMIN");
    await person("enrolled", "STUDENT");
    await enrol("enrolled", "END");
    await student("seated", "END");
    await enrol("seated", "END");
    await person("gone", "STUDENT", undefined, { leftAt: new Date("2026-08-01T00:00:00Z") });
    await enrol("gone", "END");
    await person("dropped", "STUDENT");
    await enrol("dropped", "END", "LEFT");
    await student("elsewhere", "OLD");
    await enrol("elsewhere", "END");
    await expect(closeProgramme(office, id.ENDProg!, true)).rejects.toMatchObject({ key: "academics.refuseCloseStudents", vars: { code: "END", count: 2 } });
    await db.studentProgramme.update({ where: { studentMembershipId: m.seated! }, data: { status: "COMPLETED" } });
    await expect(closeProgramme(office, id.ENDProg!, true)).rejects.toMatchObject({ key: "academics.refuseCloseStudents", vars: { code: "END", count: 1 } });
    // Given the seat, they count as seated, once.
    await saveSeat(office, { studentMembershipId: m.enrolled!, programmeId: id.ENDProg!, schemeId: id.ENDScheme!, entryYear: 2026, yearOfStudy: 1, semester: 1, divisionId: null, rollNumber: null, prn: null });
    await expect(closeProgramme(office, id.ENDProg!, true)).rejects.toMatchObject({ vars: { code: "END", count: 1 } });
    await db.programmeEnrolment.updateMany({ where: { studentMembershipId: m.enrolled! }, data: { status: "COMPLETED" } });
    await db.studentProgramme.update({ where: { studentMembershipId: m.enrolled! }, data: { status: "COMPLETED" } });
    expect(await closeProgramme(office, id.ENDProg!, true)).toEqual({ changed: true });
  });

  it("keeps its name on the fee structures and the applications of the year, and is offered for no new one", async () => {
    const schoolId = id.college!;
    await db.schoolModule.createMany({ data: ["ADMISSIONS", "FEES"].map((module) => ({ schoolId, module })), skipDuplicates: true });
    const year = (await db.academicYear.create({ data: { schoolId, name: "ZZ 2026-27", startDate: new Date("2026-06-01T00:00:00Z"), endDate: new Date("2027-05-31T00:00:00Z"), isCurrent: true }, select: { id: true } })).id;
    await db.feeHead.create({ data: { schoolId, code: "TUITION", name: "ZZ Tuition" } });
    await db.feeStructure.create({ data: { schoolId, academicYearId: year, name: "ZZ END first year", programmeId: id.ENDProg!, yearOfStudy: 1, category: "OPEN", publishedAt: new Date() } });
    const round = (await db.admissionRound.create({ data: { schoolId, intakeYear: 2027, kind: "MERIT_LIST", name: "ZZ Closed round", opensAt: new Date("2026-06-01T00:00:00Z"), closesAt: new Date("2026-12-01T00:00:00Z") }, select: { id: true } })).id;
    await db.collegeApplication.create({ data: { schoolId, roundId: round, programmeId: id.ENDProg!, number: 1, applicantName: "ZZ Applied before", category: "OPEN", quota: "INSTITUTE", status: "ADMITTED" } });
    await db.programme.update({ where: { id: id.ENDProg! }, data: { archivedAt: new Date() } });
    await as("office", "ADMIN");
    const rowOf = (html: string, table: string) => words(html.split(`data-testid="${table}"`)[1]!.split("</table>")[0]!);
    const structures = await draw(await StructuresPage(asked()));
    expect(rowOf(structures, "college-structures")).toContain("END · ZZ B.Sc. END");
    const admissions = await draw(await AdmissionsPage(asked({ round })));
    expect(rowOf(admissions, "college-applications")).toContain("ZZ Applied before END");
    for (const page of [structures, admissions]) {
      expect(page).toContain(`<option value="${id.OLDProg}"`);
      expect(page).not.toContain(`<option value="${id.ENDProg}"`);
    }
  });

  it("the refusal and the guide do not call a typed 0 a limit", async () => {
    for (const locale of ["en", "hi", "mr"] as const) expect(translator(locale)("academics.refuseCloseStudents", { code: "END", count: 40 }).replace("40", "")).not.toMatch(/0/);
    expect(t("academics.refuseCloseStudents", { code: "END", count: 40 })).toBe("Students who still study in END: 40. Close it once they have finished or moved. Until then take no new application to it.");
    expect(readFileSync("../../docs/guide/office-college.md", "utf8")).not.toContain("set its intake to 0");
  });
});

describe("who is told that a course is theirs no longer", () => {
  const division = async (name: string) => {
    const klass = (await db.class.create({ data: { schoolId: id.college!, name, gradeLevel: "1", joinCode: `Z${name.slice(-3).toUpperCase()}${String(STAMP).slice(-7)}` }, select: { id: true } })).id;
    return (await db.division.create({ data: { schoolId: id.college!, classId: klass, programmeId: id.TELProg!, yearOfStudy: 1, academicYear: "2026–27" }, select: { id: true } })).id;
  };
  const heard = async (who: string) => (await db.notification.findMany({ where: { schoolId: id.college!, userId: u[who]! }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { title: true, body: true, titleKey: true, bodyKey: true, titleVars: true } }));
  const offering = async (divisionId: string | null, courseId: string, who: string) => {
    const o = await db.courseOffering.create({ data: { schoolId: id.college!, termId: id.term!, courseId, divisionId, facultyMembershipId: m[who]! }, select: { id: true } });
    return { id: o.id, termId: id.term!, courseId, divisionId, facultyMembershipId: m[who]! as string | null, lectureHours: 0, tutorialHours: 0, practicalHours: 0, roomId: null, capacity: null };
  };
  beforeAll(async () => {
    for (const who of ["keeps", "drops", "alone", "moves", "takes"]) await person(who, "FACULTY");
    await apart("TEL");
    for (const x of ["A", "B", "C"]) id[`Tel${x}`] = await division(`ZZ Tel${x}`);
  });

  it("the notice names the division, so that a teacher who keeps the other one does not read that the course is gone", async () => {
    const office = await as("office", "ADMIN");
    const [a] = [await offering(id.TelA!, id.TELCourse!, "keeps"), await offering(id.TelB!, id.TELCourse!, "keeps")];
    await saveOffering(office, { ...a, facultyMembershipId: m.takes! });
    expect(await heard("keeps")).toMatchObject([{ title: "You no longer teach TEL101 ZZ TEL one to ZZ TelA", body: "The college has changed who teaches TEL101 ZZ TEL one. The lectures you have taken stay yours." }]);
  });

  it("an offering taken off is told as that, with its division; one shared by all keeps the course alone in its title", async () => {
    const office = await as("office", "ADMIN");
    const c = await offering(id.TelC!, id.TELCourse!, "drops");
    expect(await removeUnused(office, { kind: "OFFERING", id: c.id })).toEqual({ changed: true });
    expect(await removeUnused(office, { kind: "OFFERING", id: c.id })).toEqual({ changed: false });
    const gone = (of: string) => `The college has taken TEL101 ZZ TEL one${of} off this term's list. It is no longer on your list.`;
    // The course may stay on the list, and be theirs, for another division: the body names this one too.
    expect(await heard("drops")).toMatchObject([{ title: "You no longer teach TEL101 ZZ TEL one to ZZ TelC", body: gone(" (ZZ TelC)") }]);
    await db.courseOffering.delete({ where: { id: id.TELOffering! } });
    const shared = await offering(null, id.TELCourse!, "alone");
    await removeUnused(office, { kind: "OFFERING", id: shared.id });
    expect(await heard("alone")).toMatchObject([{ title: "You no longer teach TEL101 ZZ TEL one", body: gone("") }]);
  });

  it("names the course and the division as they were, when the same save changes those too", async () => {
    const office = await as("office", "ADMIN");
    const other = (await db.course.create({ data: { schoolId: id.college!, schemeId: id.TELScheme!, code: "TEL102", name: "ZZ TEL two", semester: 1, creditsL: 3 }, select: { id: true } })).id;
    const o = await offering(id.TelB!, other, "moves");
    const third = (await db.course.create({ data: { schoolId: id.college!, schemeId: id.TELScheme!, code: "TEL103", name: "ZZ TEL three", semester: 1, creditsL: 3 }, select: { id: true } })).id;
    await saveOffering(office, { ...o, courseId: third, divisionId: id.TelC!, facultyMembershipId: m.takes! });
    expect(await heard("moves")).toMatchObject([{ title: "You no longer teach TEL102 ZZ TEL two to ZZ TelB" }]);
    expect((await heard("takes"))[0]).toMatchObject({ title: t("academics.notifyAllottedTitle", { course: "TEL103 ZZ TEL three" }) });
  });
});

describe("the words and the checks of a changed entry", () => {
  it("a teacher, a room or a division busy at one of the hours: the refusal says what to do next, in each language", () => {
    const next = {
      en: ["Move that hour on the timetable first, or choose another teacher.", "Move that hour on the timetable first, or choose another room.", "Move that hour on the timetable first, or choose another division."],
      hi: ["पहले समय-सारिणी में वह घंटा बदलें, या दूसरा संकाय सदस्य चुनें।", "पहले समय-सारिणी में वह घंटा बदलें, या दूसरा कक्ष चुनें।", "पहले समय-सारिणी में वह घंटा बदलें, या दूसरा विभाजन चुनें।"],
      mr: ["आधी वेळापत्रकात तो तास बदला, किंवा दुसरे प्राध्यापक निवडा.", "आधी वेळापत्रकात तो तास बदला, किंवा दुसरी खोली निवडा.", "आधी वेळापत्रकात तो तास बदला, किंवा दुसरी तुकडी निवडा."],
    };
    for (const locale of ["en", "hi", "mr"] as const) {
      const say = translator(locale);
      expect([say("academics.refuseTeacherBusy", { course: "PH102" }), say("academics.refuseRoomBusy", { course: "PH102" }), say("academics.refuseDivisionBusy", { course: "PH102" })].map((x, i) => x.includes("PH102") && x.endsWith(` ${next[locale][i]}`))).toEqual([true, true, true]);
    }
    expect(translator("hi")("academics.removeHint")).toBe("गलती से बनी प्रविष्टि के लिए: इसे तभी हटाया जा सकता है जब कुछ भी इसका उपयोग न करता हो।");
  });

  it("a programme with a student past its last year is still renamed and made longer; only a save that makes it shorter than their year is refused", async () => {
    await as("office", "ADMIN");
    await apart("YRS");
    await student("ahead", "YRS", undefined, { yearOfStudy: 4 });
    const save = (name: string, durationYears: string) => saveProgrammeBasicsAction(FORM_IDLE, form({ id: id.YRSProg!, departmentId: id.YRSDept!, code: "YRS", name, level: "UG", durationYears }));
    expect(await save("ZZ Renamed", "3")).toMatchObject({ ok: true });
    expect(await save("ZZ Renamed", "2")).toMatchObject({ ok: false, field: "durationYears", message: t("academics.refuseYearsBelowStudents", { years: 2 }) });
    expect(await save("ZZ Renamed", "5")).toMatchObject({ ok: true });
    expect(await save("ZZ Renamed", "4")).toMatchObject({ ok: true });
    expect(await save("ZZ Renamed", "3")).toMatchObject({ ok: false, field: "durationYears" });
    expect(await db.programme.findUniqueOrThrow({ where: { id: id.YRSProg! }, select: { name: true, durationYears: true } })).toEqual({ name: "ZZ Renamed", durationYears: 4 });
  });
});

describe("the placement lines of courses that are not of whole years", () => {
  it("a course of 6 months and one of 12 are two lines, each with its length; a year said in months or in years is one", async () => {
    const schoolId = id.college!;
    await db.schoolModule.createMany({ data: [{ schoolId, module: "PLACEMENT" }], skipDuplicates: true });
    await person("tpo", "TPO");
    for (const [code, level, durationYears, months] of [["PLA", "CERTIFICATE", 1, 6], ["PLB", "CERTIFICATE", 1, 12], ["PLC", "CERTIFICATE", 1, null], ["PLD", "PG_DIPLOMA", 2, 18], ["PLE", "PG_DIPLOMA", 2, 24]] as const) {
      await apart(code);
      await db.programme.update({ where: { id: id[`${code}Prog`]! }, data: { level, durationYears, months } });
      await student(`in${code}`, code, undefined, { entryYear: 2026 - durationYears });
    }
    const company = (await db.company.create({ data: { name: `ZZ Course Works ${STAMP}`, identifier: `ZZGCW${STAMP}`, sectors: "[]", pointOfContact: "ZZ", verifiedAt: new Date() }, select: { id: true } })).id;
    companies.push(company);
    const drive = (await db.drive.create({ data: { schoolId, companyId: company, kind: "ON_CAMPUS", title: "ZZ Drive", status: "OFFERS", packageMinRupees: 0, packageMaxRupees: 600_000, createdByUserId: "zz" }, select: { id: true } })).id;
    await db.offer.create({ data: { schoolId, driveId: drive, studentMembershipId: m.inPLA!, packageRupees: 300_000, kind: "JOB", byUserId: "zz" } });
    const lines = ((await placementTable(schoolId, 2026)).byLevel ?? []).map((l) => [l.level, l.durationYears, l.months, l.finalYear, l.placed, l.medianSalaryRupees]);
    expect(lines.filter(([level]) => level === "CERTIFICATE")).toEqual([["CERTIFICATE", 1, 6, 1, 1, 300_000], ["CERTIFICATE", 1, undefined, 2, 0, null]]);
    expect(lines.filter(([level]) => level === "PG_DIPLOMA")).toEqual([["PG_DIPLOMA", 2, 18, 1, 0, null], ["PG_DIPLOMA", 2, undefined, 1, 0, null]]);
    expect((await filedBatches(schoolId, 2026, 2026))[0]!.levels.filter((l) => l.level === "CERTIFICATE").map((l) => l.months)).toEqual([6, undefined]);
    const tpo = await as("tpo", "TPO");
    const page = words(await draw(await PlacementTablePage(asked({ batch: "2026" }))));
    for (const line of ["Certificate, length in months: 6", "Certificate, length in years: 1", "Postgraduate diploma, length in months: 18", "Postgraduate diploma, length in years: 2"]) expect(page.split(line)).toHaveLength(2);
    const [head, ...rows] = (await placementExport(tpo, "NIRF", 2026)).csv.trim().split(/\r?\n/).map((l) => l.split(","));
    const of = (r: string[]) => ["level", "course_years", "course_months"].map((c) => r[head!.indexOf(c)]);
    expect(rows.filter((r) => r[0] === "2026" && r[1] === "CERTIFICATE").map(of)).toEqual([["CERTIFICATE", "", "6"], ["CERTIFICATE", "1", "12"]]);
  });
});
