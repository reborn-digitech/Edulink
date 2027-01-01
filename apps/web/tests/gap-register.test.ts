/**
 * The lecture register (ACAD-14, 29 December 2026), at a ZZ engineering college of this file's own: the topic of a class
 * and what kind it was, a class that was not held, an extra class with its teacher, room and students checked, and the
 * register, the shortage list and the internal marks on paper.
 *
 * And the week's timetable (ACAD-15): batches at one hour, each with its room and teacher; a term's week copied, a sheet
 * pasted and the week on paper.
 *
 * The clock stands on Wednesday, 16 September 2026, 12:00 in Kolkata; the term runs from 1 July to 15 December.
 */
import * as React from "react";
import { prerenderToNodeStream } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { facultyHomeSchema, lectureRowSchema, lectureSheetSchema, lecturesSchema, collegeDaySchema } from "@edulink/contracts";
import { createSession, getSession, type ActiveContext } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { addSingleClass, attendanceRows, lectureSheet, lecturesFor, markLecture, removeSingleClass, singleClassesOf } from "@/lib/academics-attendance";
import { cancelLecture, classesOfDay, restoreLecture, saveLectureTopic } from "@/lib/lecture-changes";
import { registerRows, shortageList } from "@/lib/academics-register";
import { ensureLecturesForDay, lecturesDueBetween, removeTimetableSlot, saveOffering, saveTimetableSlot, setLectureSubstitute } from "@/lib/academics";
import { facultyHome, studentAcademics } from "@/lib/academics-homes";
import { collegeDay } from "@/lib/family-college";
import { FORM_IDLE } from "@/lib/form-state";
import { I18nProvider } from "@/lib/i18n";
import { ToastProvider } from "@/components/ui/toast";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { cancelLectureAction, markLectureAction } from "@/app/(app)/faculty/actions";
import LecturePage from "@/app/(app)/faculty/lectures/[lectureId]/page";
import OfferingPage from "@/app/(app)/faculty/offerings/[offeringId]/page";
import OfferingPrintPage from "@/app/(app)/faculty/offerings/[offeringId]/print/page";
import OfficePrintPage from "@/app/(app)/admin/academics/attendance/print/page";
import OfficePage from "@/app/(app)/admin/academics/attendance/page";
import HodPrintPage from "@/app/(app)/hod/defaulters/print/page";
import { copyWeek, weekPapers, weekSheet } from "@/lib/academics-week";
import { practicalSheet, savePracticals, splitLabBatches } from "@/lib/stream-records";
import { internalSheet } from "@/lib/academics-assessment";
import { saveSlotAction, copyWeekAction, weekSheetAction } from "@/app/(app)/admin/academics/actions";
import TimetablePage from "@/app/(app)/admin/academics/timetable/page";
import WeekPrintPage from "@/app/(app)/admin/academics/timetable/print/page";
import FacultyPage from "@/app/(app)/faculty/page";
import { POST as slotPost } from "@/app/api/v1/academics/timetable/route";
import { POST as copyPost } from "@/app/api/v1/academics/timetable/copy/route";
import { POST as sheetPost } from "@/app/api/v1/academics/timetable/sheet/route";
import { POST as addPost } from "@/app/api/v1/academics/lectures/route";
import { POST as cancelPost } from "@/app/api/v1/academics/lectures/[lectureId]/cancel/route";
import { POST as restorePost } from "@/app/api/v1/academics/lectures/[lectureId]/restore/route";
import { POST as topicPost } from "@/app/api/v1/academics/lectures/[lectureId]/topic/route";

vi.mock("next/cache", async (original) => ({ ...(await original<typeof import("next/cache")>()), revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ refresh() {}, push() {} }) }));
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const NOW = new Date("2026-09-16T06:30:00Z");
/** The Wednesday of the clock, the next one, and one already past. */
const [TODAY, NEXT, PAST] = ["2026-09-16", "2026-09-23", "2026-09-09"];
const u: Record<string, string> = {};
const m: Record<string, string> = {};
const id: Record<string, string> = {};
const users: string[] = [];
const STUDENTS = ["asha", "bela", "chirag"];

async function as(who: string, role: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(u[who]!, { schoolId: id.college!, role: role as never });
  return (await getSession())!;
}
const teacher = () => as("teacher", "FACULTY");
async function person(who: string, role: string) {
  u[who] = (await db.user.create({ data: { name: `ZZ Register ${who}`, email: `zz-gap-register-${who}-${STAMP}@test.invalid`, isMinor: false }, select: { id: true } })).id;
  users.push(u[who]!);
  m[who] = (await db.membership.create({ data: { userId: u[who]!, schoolId: id.college!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZGR${who}${String(STAMP).slice(-6)}` } : {}) }, select: { id: true } })).id;
}
/** A course with a teacher; `on` are registered on it. */
async function offer(code: string, who: string, on: string[], more: Record<string, unknown> = {}, kind = "ELECTIVE") {
  const course = await db.course.create({ data: { schoolId: id.college!, schemeId: id.scheme!, code, name: `ZZ ${code}`, semester: 1, creditsL: 3, kind }, select: { id: true } });
  id[code] = (await db.courseOffering.create({ data: { schoolId: id.college!, termId: id.term!, courseId: course.id, facultyMembershipId: m[who], lectureHours: 3, ...more }, select: { id: true } })).id;
  if (on.length) await db.courseRegistration.createMany({ data: on.map((s) => ({ schoolId: id.college!, studentMembershipId: m[s]!, offeringId: id[code]!, termId: id.term!, kind, registeredAt: new Date("2026-07-01T06:00:00Z") })) });
}
const slot = async (code: string, period: string, weekday = 3) => (await db.offeringSlot.create({ data: { schoolId: id.college!, offeringId: id[code]!, weekday, periodId: id[period]!, kind: "LECTURE" }, select: { id: true } })).id;
/** The lecture the timetable makes of a slot on a day. */
async function lectureOf(slotId: string, dateKey: string) {
  await ensureLecturesForDay(id.college!, dateKey);
  return (await db.lecture.findFirstOrThrow({ where: { schoolId: id.college!, slotId, dateKey }, select: { id: true } })).id;
}
let batch = 0;
const mark = async (lectureId: string, marks: Record<string, "PRESENT" | "ABSENT" | "LATE">, taught?: unknown) => markLecture(await teacher(), lectureId, { clientId: `zz-register-${STAMP}-${(batch += 1)}`, entries: Object.entries(marks).map(([s, status]) => ({ studentMembershipId: m[s]!, status })), ...(taught ? { taught: taught as never } : {}) });
const rowOf = async (who: string, code: string) => (await attendanceRows(id.college!, id.term!, { studentMembershipId: m[who]! })).find((r) => r.offeringId === id[code])!;
const lecture = (lectureId: string) => db.lecture.findUniqueOrThrow({ where: { id: lectureId }, select: { topic: true, kind: true, cancelledAt: true, cancelReason: true } });
const notices = (who: string) => db.notification.findMany({ where: { userId: u[who]!, titleKey: { startsWith: "academics.notifyClass" } }, orderBy: { createdAt: "asc" }, select: { title: true, body: true } });
const extra = (code: string, more: Record<string, unknown> = {}) => ({ offeringId: id[code]!, dateKey: NEXT, startMinute: 900, endMinute: 960, classKind: "LECTURE", ...more }) as Parameters<typeof addSingleClass>[1];
const json = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify(body) });
const at = (lectureId: string) => ({ params: Promise.resolve({ lectureId }) });

/** A page as the reader gets it, in English, its tags taken out. */
async function shown(page: Promise<React.ReactElement>): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await page)));
  let out = "";
  for await (const chunk of prelude) out += String(chunk);
  return out.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");
}
const lecturePage = (lectureId: string) => shown(LecturePage({ params: Promise.resolve({ lectureId }), searchParams: Promise.resolve({}) }));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  id.college = (await db.school.create({ data: { name: `ZZ Gap register college ${STAMP}`, slug: `zz-gap-register-${STAMP}`, code: `ZGR${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-register-${STAMP}@test.invalid`, kind: "COLLEGE", timezone: "Asia/Kolkata", isTestFixture: true, streamsJson: JSON.stringify(["ENGINEERING"]), teachingDays: "1,2,3,4,5" }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS"].map((module) => ({ schoolId: id.college!, module })) });
  for (const [who, role] of [["admin", "ADMIN"], ["teacher", "FACULTY"], ["other", "FACULTY"], ["head", "HOD"], ["otherhead", "HOD"], ["asha", "STUDENT"], ["bela", "STUDENT"], ["chirag", "STUDENT"], ["dev", "STUDENT"]] as const) await person(who, role);
  id.term = (await db.academicTerm.create({ data: { schoolId: id.college, name: "ZZ Odd 2026", academicYear: "2026–27", startsOn: "2026-07-01", endsOn: "2026-12-15", registrationOpensOn: "2026-06-20", registrationClosesOn: "2026-07-10" }, select: { id: true } })).id;
  const dept = await db.department.create({ data: { schoolId: id.college, code: "CSE", name: "ZZ Computing", hodMembershipId: m.head }, select: { id: true } });
  await db.department.create({ data: { schoolId: id.college, code: "MEC", name: "ZZ Mechanical", hodMembershipId: m.otherhead } });
  const programme = await db.programme.create({ data: { schoolId: id.college, departmentId: dept.id, code: "BTECH", name: "ZZ B.Tech.", level: "UG", durationYears: 4, regulator: "AICTE", attendanceThreshold: 75, stream: "ENGINEERING" }, select: { id: true } });
  id.scheme = (await db.scheme.create({ data: { schoolId: id.college, programmeId: programme.id, name: "ZZ 2026", effectiveYear: 2026, passingRules: "{}" }, select: { id: true } })).id;
  for (const s of [...STUDENTS, "dev"]) await db.studentProgramme.create({ data: { schoolId: id.college, studentMembershipId: m[s]!, programmeId: programme.id, schemeId: id.scheme, entryYear: 2026 } });
  for (const [k, startMinute] of [["p1", 540], ["p2", 600], ["p3", 660]] as const) id[k] = (await db.timetablePeriod.create({ data: { schoolId: id.college, name: `ZZ ${k}`, startMinute, endMinute: startMinute + 50, position: startMinute }, select: { id: true } })).id;
  for (const [k, capacity] of [["big", 60], ["small", 1]] as const) id[k] = (await db.room.create({ data: { schoolId: id.college, name: `ZZ Room ${k}`, kind: "CLASSROOM", capacity }, select: { id: true } })).id;
}, 120000);

afterAll(async () => {
  vi.useRealTimers();
  __resetCookies();
  __setHeaders({});
  if (users.length) {
    await db.session.deleteMany({ where: { userId: { in: users } } });
    await db.notification.deleteMany({ where: { userId: { in: users } } });
  }
  if (id.college) await db.school.delete({ where: { id: id.college } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120000);

describe("ACAD-14: a class that was not held", () => {
  let today = "";
  beforeAll(async () => {
    await offer("DSA", "teacher", STUDENTS);
    id.dsaSlot = await slot("DSA", "p1");
    await mark(await lectureOf(id.dsaSlot, PAST), { asha: "PRESENT", bela: "ABSENT", chirag: "LATE" });
    today = await lectureOf(id.dsaSlot, TODAY);
    await mark(today, { asha: "PRESENT", bela: "PRESENT", chirag: "PRESENT" });
  });

  it("recorded with its reason, it counts for nobody and is no longer to come", async () => {
    expect(await rowOf("bela", "DSA")).toMatchObject({ held: 2, attended: 1, percent: 50 });
    const next = await lectureOf(id.dsaSlot!, NEXT);
    const { remaining } = await rowOf("bela", "DSA");
    expect(await cancelLecture(await teacher(), today, { reason: "Annual sports day" })).toEqual({ changed: true });
    expect(await rowOf("bela", "DSA")).toMatchObject({ held: 1, attended: 0, percent: 0, remaining });
    expect(await cancelLecture(await teacher(), next, { reason: "University holiday declared" })).toEqual({ changed: true });
    // Twelve Wednesdays are left after today until 15 December; the one that will not be held is taken out.
    expect((await rowOf("bela", "DSA")).remaining).toBe(remaining - 1);
    expect(await rowOf("asha", "DSA")).toMatchObject({ remaining: 11 });
  });

  it("the students of a class still to come are told once, without the reason; a second press tells nobody", async () => {
    const before = await notices("asha");
    expect(before.map((n) => n.title)).toEqual(["Class not held: DSA ZZ DSA"]);
    expect(before[0]!.body).toContain("09:00 – 09:50");
    expect(JSON.stringify(before)).not.toContain("holiday");
    const next = await lectureOf(id.dsaSlot!, NEXT);
    expect(await cancelLecture(await teacher(), next, { reason: "Again" })).toEqual({ changed: false });
    expect(await lecture(next)).toMatchObject({ cancelReason: "University holiday declared" });
    expect(await notices("asha")).toHaveLength(1);
    expect(await notices("dev")).toHaveLength(0);
    const log = await db.auditLog.findMany({ where: { schoolId: id.college!, action: "academics.lecture.cancel" }, select: { meta: true } });
    expect(log).toHaveLength(2);
    expect(JSON.stringify(log)).not.toContain("holiday");
  });

  it("the teacher finds it on the day with its reason, on the web and at the door, and the page offers no register", async () => {
    const ctx = await teacher();
    const day = lecturesSchema.parse(await lecturesFor({ schoolId: id.college!, role: "FACULTY", membershipId: m.teacher!, userId: u.teacher!, timeZone: "Asia/Kolkata" }, TODAY));
    expect([day.lectures.length, day.notHeld]).toMatchObject([0, [{ lectureId: today, cancelReason: "Annual sports day", added: false }]]);
    expect(facultyHomeSchema.parse(await facultyHome(ctx)).today.notHeld).toHaveLength(1);
    expect(lectureSheetSchema.parse(await lectureSheet(ctx, today))).toMatchObject({ cancelled: true, canMark: false, canCancel: true, canWriteTopic: false });
    const page = await lecturePage(today);
    expect(page).toContain("This class is recorded as not held");
    expect(page).toContain("Reason: Annual sports day");
    expect(page).toContain("The marks taken before are kept");
    expect(page).toContain("Put the class back");
    expect(page).not.toContain("Save changes");
    await expect(mark(today, { asha: "ABSENT" })).rejects.toMatchObject({ key: "academics.refuseCancelled" });
    await expect(setLectureSubstitute(await as("head", "HOD"), { lectureId: today, substituteMembershipId: m.other! })).rejects.toMatchObject({ key: "academics.refuseCancelled" });
  });

  it("the timetable's own changes leave the record alone", async () => {
    const next = await lectureOf(id.dsaSlot!, NEXT);
    await saveTimetableSlot(await as("admin", "ADMIN"), { offeringId: id.DSA!, weekday: 3, periodId: id.p1!, kind: "TUTORIAL", roomId: null });
    expect(await lecture(next)).toMatchObject({ kind: "LECTURE", cancelReason: "University holiday declared" });
    const gone = await slot("DSA", "p3", 4);
    const thursday = await lectureOf(gone, "2026-09-24");
    await cancelLecture(await teacher(), thursday, { reason: "Hall not free" });
    await removeTimetableSlot(await as("admin", "ADMIN"), gone);
    expect(await lecture(thursday)).toMatchObject({ cancelReason: "Hall not free" });
    await saveTimetableSlot(await as("admin", "ADMIN"), { offeringId: id.DSA!, weekday: 3, periodId: id.p1!, kind: "LECTURE", roomId: null });
  });

  it("put back, its marks count again and the students of a coming one are told", async () => {
    const next = await lectureOf(id.dsaSlot!, NEXT);
    expect(await restoreLecture(await teacher(), today)).toEqual({ changed: true });
    expect(await rowOf("bela", "DSA")).toMatchObject({ held: 2, attended: 1, percent: 50 });
    const res = await restorePost(new Request("http://localhost/x", { method: "POST" }), at(next));
    expect([res.status, await res.json()]).toEqual([200, { changed: true }]);
    expect((await notices("asha")).at(-1)!.title).toBe("Class held after all: DSA ZZ DSA");
    expect(await restoreLecture(await teacher(), next)).toEqual({ changed: false });
  });

  it("nobody but its teacher, a stand-in and the head of the department may", async () => {
    await expect(cancelLecture(await as("other", "FACULTY"), today, { reason: "No reason" })).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    await expect(cancelLecture(await as("otherhead", "HOD"), today, { reason: "No reason" })).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    await expect(cancelLecture(await as("admin", "ADMIN"), today, { reason: "No reason" })).rejects.toMatchObject({ name: "AccessError" });
    await expect(cancelLecture(await as("asha", "STUDENT"), today, { reason: "No reason" })).rejects.toMatchObject({ name: "AccessError" });
    expect(await cancelLecture(await as("head", "HOD"), today, { reason: "Water cut" })).toEqual({ changed: true });
    // Today's class of nine o'clock was over at twelve: the head's change tells nobody.
    expect(await notices("teacher")).toHaveLength(0);
    expect(await restoreLecture(await as("head", "HOD"), today)).toEqual({ changed: true });
  });

  it("once a marked student's exam form is in, neither way is open", async () => {
    await offer("OS", "teacher", ["asha"]);
    const os = await slot("OS", "p2");
    const [first, second] = [await lectureOf(os, PAST), await lectureOf(os, TODAY)];
    for (const l of [first, second]) await mark(l, { asha: "PRESENT" });
    await cancelLecture(await teacher(), first, { reason: "Held for revision" });
    const session = await db.examSession.create({ data: { schoolId: id.college!, name: "ZZ Winter", termId: id.term!, status: "FORMS" }, select: { id: true } });
    const form = await db.examForm.create({ data: { schoolId: id.college!, sessionId: session.id, studentMembershipId: m.asha!, coursesJson: "[]", status: "SUBMITTED", submittedAt: NOW }, select: { id: true } });
    await expect(cancelLecture(await teacher(), second, { reason: "Not held" })).rejects.toMatchObject({ key: "academics.refuseNotHeldFormSent" });
    await expect(restoreLecture(await teacher(), first)).rejects.toMatchObject({ key: "academics.refuseNotHeldFormSent" });
    expect([(await lecture(first)).cancelReason, (await lecture(second)).cancelledAt]).toEqual(["Held for revision", null]);
    await db.examForm.delete({ where: { id: form.id } });
  });

  it("a mark sent while the class is being recorded as not held is refused, whichever comes first", async () => {
    await offer("NET", "teacher", ["asha"]);
    const l = await lectureOf(await slot("NET", "p3"), PAST);
    const ctx = await teacher();
    const [marked, cancelled] = await Promise.allSettled([markLecture(ctx, l, { clientId: `zz-race-${STAMP}`, entries: [{ studentMembershipId: m.asha!, status: "PRESENT" }] }), cancelLecture(ctx, l, { reason: "Room locked" })]);
    expect(cancelled.status).toBe("fulfilled");
    expect((await lecture(l)).cancelReason).toBe("Room locked");
    // Either the mark was in first and counts for nobody now, or it was refused.
    if (marked.status === "rejected") expect(marked.reason).toMatchObject({ key: "academics.refuseCancelled" });
    expect((await rowOf("asha", "NET")).held).toBe(0);
    // Sent while the cancelling is written and not yet in: the mark waits for it, and is refused.
    const other = await lectureOf((await db.offeringSlot.findFirstOrThrow({ where: { offeringId: id.NET! }, select: { id: true } })).id, TODAY);
    let marking: Promise<unknown>[] = [];
    await db.$transaction(async (tx) => {
      await tx.lecture.update({ where: { id: other }, data: { cancelledAt: NOW, cancelReason: "Room locked" } });
      marking = [markLecture(ctx, other, { clientId: `zz-wait-${STAMP}`, entries: [{ studentMembershipId: m.asha!, status: "PRESENT" }] })];
      await Promise.race([Promise.allSettled(marking), new Promise((r) => setTimeout(r, 3000))]);
    }, { timeout: 20000 });
    expect((await Promise.allSettled(marking))[0]).toMatchObject({ status: "rejected", reason: { key: "academics.refuseCancelled" } });
    expect(await db.lectureAttendance.count({ where: { lectureId: other } })).toBe(0);
  });

  it("the web's form keeps the reason typed when it is refused", async () => {
    await teacher();
    const form = new FormData();
    form.set("lectureId", today);
    form.set("reason", "no");
    expect(await cancelLectureAction(FORM_IDLE, form)).toMatchObject({ ok: false, field: "reason", values: { reason: "no" } });
    expect((await cancelPost(json({}), at(today))).status).toBe(422);
  });
});

describe("ACAD-14: an extra class", () => {
  beforeAll(async () => {
    await offer("DB", "teacher", ["asha", "bela"], { roomId: id.big });
    // One of DB's students, another teacher, the same room.
    await offer("AI", "other", ["asha"], { roomId: id.big });
    await offer("ML", "teacher", ["dev"]);
    // Another student, another teacher.
    await offer("CN", "other", ["dev"], { roomId: id.small });
    for (const [code, period] of [["AI", "p1"], ["ML", "p2"], ["CN", "p3"]] as const) await slot(code, period, 5);
  });
  const friday = (startMinute: number, more: Record<string, unknown> = {}) => extra("DB", { dateKey: "2026-09-25", startMinute, endMinute: startMinute + 50, ...more });

  it("is refused where the teacher, the room or a student has another class of the timetable then, nobody having opened the day", async () => {
    const ctx = await teacher();
    expect(await db.lecture.count({ where: { schoolId: id.college!, dateKey: "2026-09-25" } })).toBe(0);
    await expect(addSingleClass(ctx, friday(540))).rejects.toMatchObject({ key: "academics.refuseRoomClash", vars: { course: "AI" }, field: "roomId" });
    await expect(addSingleClass(ctx, friday(540, { classKind: "FIELD_VISIT" }))).rejects.toMatchObject({ key: "academics.refuseStudentClashOne", vars: { count: 1 } });
    await expect(addSingleClass(ctx, friday(620))).rejects.toMatchObject({ key: "academics.refuseExtraTeacher", vars: { course: "ML" } });
    await expect(addSingleClass(ctx, friday(660, { roomId: id.small }))).rejects.toMatchObject({ key: "academics.refuseRoomClash", vars: { course: "CN" } });
    await expect(addSingleClass(ctx, friday(720, { roomId: id.small }))).rejects.toMatchObject({ key: "academics.refuseRoomTooSmall", vars: { capacity: 1, need: 2 } });
    await expect(addSingleClass(ctx, friday(720, { roomId: "cnoroom00000000000000000" }))).rejects.toMatchObject({ key: "academics.refuseUnknownRoom" });
    await expect(addSingleClass(ctx, friday(720, { labBatchId: "cnobatch0000000000000000" }))).rejects.toMatchObject({ key: "streamRecords.refuseBatch" });
    await expect(addSingleClass(ctx, friday(720, { dateKey: "2026-12-16" }))).rejects.toMatchObject({ key: "academics.refuseSingleOutsideTerm" });
    await expect(addSingleClass(ctx, friday(720, { classKind: "MOOT_COURT" }))).rejects.toMatchObject({ key: "academics.refuseSingleNotLaw" });
    await expect(addSingleClass(await as("other", "FACULTY"), friday(720))).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    // CN ends at 11:50: a class that starts then is no clash.
    await expect(addSingleClass(ctx, friday(710))).resolves.toMatchObject({ id: expect.any(String) });
  });

  it("sent twice at once, and by two courses for one room, one is added", async () => {
    const [mine, theirs] = [await teacher(), await as("other", "FACULTY")];
    const twice = await Promise.allSettled([addSingleClass(mine, extra("DB")), addSingleClass(mine, extra("DB"))]);
    expect(twice.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const room = await Promise.allSettled([addSingleClass(mine, extra("DB", { startMinute: 1000, endMinute: 1050 })), addSingleClass(theirs, extra("CN", { startMinute: 1000, endMinute: 1050, roomId: id.big }))]);
    expect(room.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(room.find((r) => r.status === "rejected")).toMatchObject({ reason: { key: "academics.refuseRoomClash" } });
    // Two sent in the past, neither marked yet: still one.
    await addSingleClass(mine, extra("DB", { dateKey: PAST }));
    await expect(addSingleClass(mine, extra("DB", { dateKey: PAST }))).rejects.toMatchObject({ key: "academics.refuseSingleOverlap" });
  });

  it("waits for a class of the same day that is being written, and then finds the room taken", async () => {
    const ctx = await teacher();
    const day = "2026-10-05";
    let adding: Promise<unknown>[] = [];
    // Another course's class is written and not yet in: the room reads free until its transaction ends.
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`class-day:${id.college}:${day}`}))`;
      await tx.lecture.create({ data: { schoolId: id.college!, offeringId: id.CN!, dateKey: day, startMinute: 900, endMinute: 960, kind: "LECTURE", roomId: id.big } });
      adding = [addSingleClass(ctx, extra("DB", { dateKey: day }))];
      await Promise.race([Promise.allSettled(adding), new Promise((r) => setTimeout(r, 3000))]);
    }, { timeout: 20000 });
    expect((await Promise.allSettled(adding))[0]).toMatchObject({ status: "rejected", reason: { key: "academics.refuseRoomClash", vars: { course: "CN" } } });
  });

  it("a seminar on a Sunday is told, seen by its students, due from its teacher, marked and counted; an installed phone reads a tutorial", async () => {
    const res = await addPost((await teacher(), json({ offeringId: id.DB, dateKey: "2026-09-20", startMinute: 600, endMinute: 660, classKind: "SEMINAR" })));
    expect(res.status).toBe(200);
    const seminar = ((await res.json()) as { id: string }).id;
    expect((await notices("bela")).at(-1)!).toMatchObject({ title: "Extra class: DB ZZ DB" });
    expect(await notices("chirag")).not.toContainEqual(expect.objectContaining({ title: "Extra class: DB ZZ DB" }));
    const bela = { schoolId: id.college!, userId: u.bela!, membershipId: m.bela!, timeZone: "Asia/Kolkata" };
    const { college } = await collegeDay(bela);
    expect(collegeDaySchema.parse(college).changes).toContainEqual(expect.objectContaining({ lectureId: seminar, held: true, classKind: "SEMINAR", dateKey: "2026-09-20" }));
    expect((await lecturesDueBetween(id.college!, "2026-09-20", "2026-09-20", m.teacher!)).map((l) => l.courseCode)).toEqual(["DB"]);
    const before = await rowOf("bela", "DB");
    vi.setSystemTime(new Date("2026-09-20T06:30:00Z"));
    try {
      expect((await collegeDay(bela)).college.lectures).toMatchObject([{ slotId: seminar, kind: "TUTORIAL", exactKind: "SEMINAR", roomName: "ZZ Room big", facultyName: "ZZ Register teacher" }]);
      expect((await studentAcademics(await as("bela", "STUDENT"))).today).toHaveLength(1);
      expect(lectureRowSchema.parse((await lectureSheet(await teacher(), seminar)).lecture)).toMatchObject({ kind: "TUTORIAL", exactKind: "SEMINAR", added: true });
      await mark(seminar, { asha: "ABSENT", bela: "PRESENT" });
      // To come before it was marked, held after: the two together stay the same.
      const after = await rowOf("bela", "DB");
      expect([after.held, after.remaining]).toEqual([before.held + 1, before.remaining - 1]);
    } finally {
      vi.setSystemTime(NOW);
    }
  });

  it("an extra lecture on a past day does not keep that day's own hours off the register", async () => {
    await offer("OPT", "other", ["chirag"]);
    const hour = await slot("OPT", "p2", 1);
    await addSingleClass(await as("other", "FACULTY"), extra("OPT", { dateKey: "2026-09-07" }));
    expect(await lecturesDueBetween(id.college!, "2026-09-07", "2026-09-07", m.other!)).toHaveLength(2);
    expect(await lectureOf(hour, "2026-09-07")).toBeTruthy();
  });

  it("on a day the college closes after its classes were made, those classes do not keep an extra one out", async () => {
    const ctx = await teacher();
    const day = "2026-10-09";
    await ensureLecturesForDay(id.college!, day);
    await expect(addSingleClass(ctx, friday(540, { dateKey: day }))).rejects.toMatchObject({ key: "academics.refuseRoomClash", vars: { course: "AI" } });
    const holiday = await db.holiday.create({ data: { schoolId: id.college!, name: "ZZ Holiday declared late", kind: "HOLIDAY", startDateKey: day, endDateKey: day }, select: { id: true } });
    try {
      const { id: seminar } = await addSingleClass(ctx, friday(540, { dateKey: day }));
      // The extra class itself is held on the closed day, and keeps another out.
      await expect(addSingleClass(await as("other", "FACULTY"), extra("CN", { dateKey: day, startMinute: 560, endMinute: 600, roomId: id.big }))).rejects.toMatchObject({ key: "academics.refuseRoomClash", vars: { course: "DB" } });
      await removeSingleClass(await teacher(), seminar);
    } finally {
      await db.holiday.delete({ where: { id: holiday.id } });
    }
  });

  it("a day of practical training recorded as not held is put back beside the day's own hours, as it was added", async () => {
    const ctx = await teacher();
    const day = "2026-10-16";
    await ensureLecturesForDay(id.college!, day);
    // ML's own hour of ten o'clock and CN's of eleven, whose student it shares, are in that time.
    const row = { schoolId: id.college!, offeringId: id.ML!, dateKey: day, startMinute: 540, endMinute: 960, kind: "TRAINING_DAY" };
    const training = (await db.lecture.create({ data: row, select: { id: true } })).id;
    expect(await cancelLecture(ctx, training, { reason: "Court closed" })).toEqual({ changed: true });
    expect(await restoreLecture(ctx, training)).toEqual({ changed: true });
    await cancelLecture(ctx, training, { reason: "Court closed" });
    const other = (await db.lecture.create({ data: { ...row, startMinute: 900 }, select: { id: true } })).id;
    await expect(restoreLecture(ctx, training)).rejects.toMatchObject({ key: "academics.refuseSingleOverlap" });
    await db.lecture.deleteMany({ where: { id: { in: [training, other] } } });
  });

  it("put in the hour of a class not held, that class cannot be put back while it stands", async () => {
    const ctx = await as("other", "FACULTY");
    const hour = await db.offeringSlot.findFirstOrThrow({ where: { offeringId: id.OPT! }, select: { id: true } });
    const monday = await lectureOf(hour.id, "2026-09-21");
    await expect(addSingleClass(ctx, extra("OPT", { dateKey: "2026-09-21", startMinute: 600, endMinute: 650 }))).rejects.toMatchObject({ key: "academics.refuseExtraOwnHour" });
    await cancelLecture(ctx, monday, { reason: "Replaced by a test" });
    const { id: test } = await addSingleClass(ctx, extra("OPT", { dateKey: "2026-09-21", startMinute: 600, endMinute: 650, classKind: "TUTORIAL_TEST" }));
    await expect(restoreLecture(ctx, monday)).rejects.toMatchObject({ key: "academics.refuseExtraOwnHour" });
    // Added by mistake, it goes without a trace on the register, and the hour is free again.
    expect(await removeSingleClass(ctx, test)).toEqual({ changed: true });
    await expect(removeSingleClass(ctx, monday)).rejects.toMatchObject({ key: "academics.refuseNotSingle" });
    expect(await restoreLecture(ctx, monday)).toEqual({ changed: true });
    expect((await singleClassesOf(ctx, id.OPT!)).notHeld).toEqual([]);
  });

  it("the course's page adds one, and finds a coming day's class to record as not held", async () => {
    await teacher();
    const page = await shown(OfferingPage({ params: Promise.resolve({ offeringId: id.DSA! }), searchParams: Promise.resolve({ tab: "attendance", day: NEXT }) }));
    for (const words of ["Extra classes", "Seminar", "Tutorial test", "Field visit", "ZZ Room big", "Classes not held", "23/09/2026 · 09:00 – 09:50", "Print the register", "Print the shortage list"]) expect(page).toContain(words);
    expect(page).not.toContain("Moot court");
    expect(await classesOfDay(await teacher(), id.DSA!, "2026-12-16")).toEqual([]);
    expect(await classesOfDay(await as("other", "FACULTY"), id.DSA!, NEXT)).toEqual([]);
  });
});

describe("ACAD-14: the topic", () => {
  let l = "";
  beforeAll(async () => {
    await offer("TOC", "teacher", ["asha", "bela"]);
    l = await lectureOf(await slot("TOC", "p1", 2), "2026-09-15");
  });
  const taught = (topic: string | null, was: string | null, kinds: [string, string] = ["LECTURE", "LECTURE"]) => ({ topic, classKind: kinds[0], was: { topic: was, classKind: kinds[1] } });

  it("is written with the marks, with what the hour turned out to be, and neither changes the percentage's kind", async () => {
    expect(await mark(l, { asha: "PRESENT", bela: "ABSENT" }, taught("Finite automata", null, ["SEMINAR", "LECTURE"]))).toMatchObject({ present: 1, absent: 1 });
    expect(await lecture(l)).toMatchObject({ topic: "Finite automata", kind: "SEMINAR" });
    expect(await rowOf("asha", "TOC")).toMatchObject({ held: 1, attended: 1 });
    const page = await lecturePage(l);
    expect(page).toContain("Topic taught");
    // Marks sent without a topic, as an installed phone sends them, leave it.
    await mark(l, { bela: "PRESENT" });
    expect((await lecture(l)).topic).toBe("Finite automata");
  });

  it("an older page's topic does not write over a newer one: the marks are saved and the page says what stands", async () => {
    await teacher();
    const form = new FormData();
    for (const [k, v] of [["lectureId", l], ["clientId", `zz-old-page-${STAMP}`], ["student", m.asha!], [`mark:${m.asha}`, "LATE"], ["topic", "Regular sets"], ["classKind", "LECTURE"], ["wasTopic", ""], ["wasKind", "LECTURE"]]) form.append(k!, v!);
    const answer = await markLectureAction(FORM_IDLE, form);
    expect(answer).toMatchObject({ ok: true, message: "The lecture is marked." });
    expect(answer.note).toContain('it stays as they wrote it: "Finite automata". You wrote: "Regular sets"');
    expect(await lecture(l)).toMatchObject({ topic: "Finite automata", kind: "SEMINAR" });
    expect((await db.lectureAttendance.findFirstOrThrow({ where: { lectureId: l, studentMembershipId: m.asha }, select: { status: true } })).status).toBe("LATE");
  });

  it("is corrected by itself, emptied, and refused for a class to come, of another teacher, or that would turn theory into a practical", async () => {
    const ctx = await teacher();
    const res = await topicPost(json(taught("Finite automata and regular sets", "Finite automata", ["SEMINAR", "SEMINAR"])), at(l));
    expect([res.status, await res.json()]).toEqual([200, { changed: true }]);
    expect(await saveLectureTopic(ctx, l, taught("", "Finite automata and regular sets", ["TUTORIAL", "SEMINAR"]) as never)).toEqual({ changed: true });
    expect(await lecture(l)).toMatchObject({ topic: null, kind: "TUTORIAL" });
    await expect(saveLectureTopic(ctx, l, taught("x", null, ["LAB", "TUTORIAL"]) as never)).rejects.toMatchObject({ key: "academics.refuseTaughtKind" });
    await expect(saveLectureTopic(await as("other", "FACULTY"), l, taught("x", null) as never)).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    await expect(saveLectureTopic(ctx, await lectureOf(id.dsaSlot!, NEXT), taught("x", null) as never)).rejects.toMatchObject({ key: "academics.refuseFutureLecture" });
    await saveLectureTopic(ctx, l, taught("Regular sets", null, ["LECTURE", "TUTORIAL"]) as never);
  });
});

describe("ACAD-14: on paper", () => {
  it("the register has each class with its topic, each student's marks, those not held with the reason, and who has left", async () => {
    const past = await lectureOf(id.dsaSlot!, PAST);
    await saveLectureTopic(await teacher(), past, { topic: "Stacks and queues", classKind: "LECTURE", was: { topic: null, classKind: "LECTURE" } });
    await cancelLecture(await teacher(), await lectureOf(id.dsaSlot!, TODAY), { reason: "Annual sports day" });
    await db.membership.update({ where: { id: m.chirag! }, data: { leftAt: new Date("2026-09-14T06:00:00Z") } });
    const r = await registerRows(await teacher(), id.DSA!);
    // The Thursday not held is of an hour since taken off the timetable, and stays.
    expect(r).toMatchObject({ courseCode: "DSA", unmarked: 0, classes: [{ id: past, topic: "Stacks and queues", attended: 2, marked: 3, takenBy: "ZZ Register teacher" }], notHeld: [{ reason: "Annual sports day" }, { reason: "Hall not free" }] });
    expect(r.students.map((s) => [s.name.split(" ").at(-1), s.marks[past], s.held, s.attended, s.standing])).toEqual([["asha", "PRESENT", 1, 1, "HERE"], ["bela", "ABSENT", 1, 0, "HERE"], ["chirag", "LATE", 1, 1, "LEFT"]]);
    const page = await shown(OfferingPrintPage({ params: Promise.resolve({ offeringId: id.DSA! }), searchParams: Promise.resolve({}) }));
    for (const words of ["Attendance register", "DSA · ZZ DSA", "09/09", "Stacks and queues", "2 of 3", "16/09/2026 09:00 – 09:50 · Lecture · Annual sports day", "ZZ Register chirag (left the college)", "As it stood on 16/09/2026"]) expect(page).toContain(words);
    expect(page).toMatch(/ZZ Register asha P .*ZZ Register bela A .*ZZ Register chirag \(left the college\) L /);
  });

  it("is read by the course's teacher, its head and the office, and by nobody else", async () => {
    for (const [who, role] of [["head", "HOD"], ["admin", "ADMIN"]] as const) expect((await registerRows(await as(who, role), id.DSA!)).classes).toHaveLength(1);
    for (const [who, role] of [["other", "FACULTY"], ["otherhead", "HOD"], ["asha", "STUDENT"]] as const) await expect(registerRows(await as(who, role), id.DSA!)).rejects.toMatchObject({ name: "AccessError" });
    await expect(shortageList(await teacher(), {})).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    await expect(shortageList(await as("other", "FACULTY"), { offeringId: id.DSA! })).rejects.toMatchObject({ key: "academics.refuseNotYours" });
  });

  it("the shortage list has those under the rule, those excused said to be, and not one exactly on it; opening it tells no student", async () => {
    await offer("ENG", "teacher", ["asha", "bela", "dev"]);
    const rows = await db.lecture.createManyAndReturn({ data: Array.from({ length: 4 }, (_, i) => ({ schoolId: id.college!, offeringId: id.ENG!, slotId: `zz-eng-${i}`, dateKey: `2026-08-0${i + 3}`, startMinute: 540, endMinute: 590 })), select: { id: true } });
    // 3 of 4 is 75, the rule itself; 2 of 4 is 50.
    await db.lectureAttendance.createMany({ data: rows.flatMap((x, i) => [["asha", 3], ["bela", 2], ["dev", 2]].map(([s, n]) => ({ schoolId: id.college!, lectureId: x.id, studentMembershipId: m[s as string]!, status: i < (n as number) ? "PRESENT" : "ABSENT", markedByMembershipId: m.teacher!, clientId: "zz" }))) });
    await db.attendanceCondonation.create({ data: { schoolId: id.college!, studentMembershipId: m.dev!, termId: id.term!, offeringId: id.ENG!, ground: "MEDICAL", note: "ZZ fever", status: "PRINCIPAL_APPROVED" } });
    const list = await shortageList(await teacher(), { offeringId: id.ENG! });
    expect(list.rows.map((r) => [r.name.split(" ").at(-1), r.percent, r.condoned])).toEqual([["bela", 50, false], ["dev", 50, true]]);
    const page = await shown(HodPrintPage({ searchParams: (await as("head", "HOD"), Promise.resolve({})) }));
    expect(page).toContain("Shortage of attendance");
    expect(page).toMatch(/ENG .*ZZ Register bela 2 of 4 50% 75% Short .*ZZ Register dev 2 of 4 50% 75% Short, excused/);
    expect(page).not.toMatch(/fever|Medical/i);
    expect(await db.defaulterNotice.count({ where: { offeringId: id.ENG! } })).toBe(0);
    expect((await shortageList(await as("otherhead", "HOD"), {})).rows).toEqual([]);
  });

  it("the office opens a term's shortage list, and a course's register or internal marks", async () => {
    await as("admin", "ADMIN");
    const component = await db.internalComponent.create({ data: { schoolId: id.college!, offeringId: id.ENG!, name: "ZZ Unit test 1", kind: "UNIT_TEST", maxMarks: 20, weight: 20, position: 1 }, select: { id: true } });
    await db.internalMark.create({ data: { schoolId: id.college!, componentId: component.id, studentMembershipId: m.asha!, marksTenths: 170, enteredByUserId: u.teacher! } });
    const page = await shown(OfficePage({ searchParams: Promise.resolve({}) }));
    for (const words of ["Print the shortage list", "A course on paper", "ENG · ZZ ENG", "Open to print"]) expect(page).toContain(words);
    const print = (q: Record<string, string>) => shown(OfficePrintPage({ searchParams: Promise.resolve(q) }));
    expect(await print({})).toMatch(/Shortage of attendance.*ZZ Odd 2026.*ZZ Register bela/);
    expect(await print({ offeringId: id.ENG!, sheet: "register" })).toContain("Classes held");
    const marks = await print({ offeringId: id.ENG!, sheet: "marks" });
    expect(marks).toMatch(/ZZ Unit test 1 \(20\).*ZZ Register asha 17/);
    expect(marks).toContain("One test has no second signature yet.");
    expect(marks).toContain("These marks are not locked yet");
  });

  it("a course nobody has marked says so, and a coming class is not on its register", async () => {
    await offer("NEW", "teacher", []);
    expect(await registerRows(await teacher(), id.NEW!)).toMatchObject({ classes: [], notHeld: [], students: [], unmarked: 0 });
    await addSingleClass(await teacher(), extra("NEW", { startMinute: 1200, endMinute: 1250 }));
    expect(await registerRows(await teacher(), id.NEW!)).toMatchObject({ classes: [], unmarked: 0 });
    expect(await shown(OfferingPrintPage({ params: Promise.resolve({ offeringId: id.NEW! }), searchParams: Promise.resolve({ sheet: "register" }) }))).toContain("No class of this course is marked yet.");
  });
});

/* ------------------------------------------------- ACAD-15: the week's timetable */

/** Laboratory students of division SE A: batch A is lab1 and lab2, batch B lab3 and lab4. */
const LAB = ["lab1", "lab2", "lab3", "lab4"];
const admin = () => as("admin", "ADMIN");
const hour = (code: string, period: string, more: Record<string, unknown> = {}) => ({ offeringId: id[code]!, weekday: 3, periodId: id[period]!, kind: "LAB", roomId: null, ...more }) as Parameters<typeof saveTimetableSlot>[1];
const told = (who: string) => db.notification.findMany({ where: { userId: u[who]!, titleKey: { startsWith: "academics.notifyHour" } }, orderBy: { createdAt: "asc" }, select: { title: true } }).then((r) => r.map((n) => n.title));
const slotsOf = (code: string) => db.offeringSlot.findMany({ where: { offeringId: id[code]! }, orderBy: [{ weekday: "asc" }, { labBatch: { name: "asc" } }], select: { weekday: true, kind: true, facultyMembershipId: true, roomId: true, labBatch: { select: { name: true } } } });
const division = async (name: string, students: string[]) => {
  const c = await db.class.create({ data: { schoolId: id.college!, name, joinCode: `ZR${name.replace(/\W/g, "")}${Object.keys(id).length}${String(STAMP).slice(-7)}` }, select: { id: true } });
  if (students.length) await db.enrollment.createMany({ data: students.map((x) => ({ schoolId: id.college!, classId: c.id, studentMembershipId: m[x]!, status: "ACTIVE" })) });
  return (await db.division.create({ data: { schoolId: id.college!, classId: c.id, programmeId: id.programme!, yearOfStudy: 2, academicYear: "2026–27" }, select: { id: true } })).id;
};
const labBatch = async (divisionId: string, name: string, students: string[]) => {
  const b = await db.labBatch.create({ data: { schoolId: id.college!, divisionId, name, capacity: 2 }, select: { id: true } });
  if (students.length) await db.labBatchMember.createMany({ data: students.map((x) => ({ schoolId: id.college!, batchId: b.id, divisionId, studentMembershipId: m[x]! })) });
  return b.id;
};

describe("ACAD-15: two batches of one laboratory at one hour, each with a room and a teacher", () => {
  let past = "";
  beforeAll(async () => {
    id.programme = (await db.programme.findFirstOrThrow({ where: { schoolId: id.college! }, select: { id: true } })).id;
    for (const s of [...LAB, "solo"]) await person(s, "STUDENT");
    for (const s of ["labfac", "third", "osfac", "math"]) await person(s, "FACULTY");
    for (const s of [...LAB, "solo"]) await db.studentProgramme.create({ data: { schoolId: id.college!, studentMembershipId: m[s]!, programmeId: id.programme, schemeId: id.scheme!, entryYear: 2026 } });
    id.div = await division("ZZ SE A", LAB);
    id.A = await labBatch(id.div, "A", ["lab1", "lab2"]);
    id.B = await labBatch(id.div, "B", ["lab3", "lab4"]);
    for (const [k, capacity] of [["lab1room", 2], ["lab2room", 2]] as const) id[k] = (await db.room.create({ data: { schoolId: id.college!, name: `ZZ ${k}`, kind: "LAB", capacity }, select: { id: true } })).id;
    await offer("OSLAB", "osfac", LAB, { divisionId: id.div, lectureHours: 0, practicalHours: 2 }, "CORE");
    await offer("MATH", "math", LAB, { divisionId: id.div }, "CORE");
  });

  it("both stand at the hour; the second is refused the room or the teacher of the first, and a whole class beside them", async () => {
    const ctx = await admin();
    await saveTimetableSlot(ctx, hour("OSLAB", "p2", { labBatchId: id.A, roomId: id.lab1room }));
    await expect(saveTimetableSlot(ctx, hour("OSLAB", "p2", { labBatchId: id.B, roomId: id.lab2room }))).rejects.toMatchObject({ key: "academics.refuseBatchTeacher", vars: { batch: "A" }, field: "facultyMembershipId" });
    await expect(saveTimetableSlot(ctx, hour("OSLAB", "p2", { labBatchId: id.B, roomId: id.lab1room, facultyMembershipId: m.labfac }))).rejects.toMatchObject({ key: "academics.refuseBatchRoom", field: "roomId" });
    await saveTimetableSlot(ctx, hour("OSLAB", "p2", { labBatchId: id.B, roomId: id.lab2room, facultyMembershipId: m.labfac }));
    expect(await slotsOf("OSLAB")).toEqual([
      { weekday: 3, kind: "LAB", facultyMembershipId: null, roomId: id.lab1room, labBatch: { name: "A" } },
      { weekday: 3, kind: "LAB", facultyMembershipId: m.labfac, roomId: id.lab2room, labBatch: { name: "B" } },
    ]);
    await expect(saveTimetableSlot(ctx, hour("OSLAB", "p2", { labBatchId: null }))).rejects.toMatchObject({ key: "academics.refuseHourBatches" });
    await saveTimetableSlot(ctx, hour("OSLAB", "p1", { weekday: 4 }));
    await expect(saveTimetableSlot(ctx, hour("OSLAB", "p1", { weekday: 4, labBatchId: id.A }))).rejects.toMatchObject({ key: "academics.refuseHourWhole" });
    await db.offeringSlot.deleteMany({ where: { offeringId: id.OSLAB!, weekday: 4 } });
    expect(await told("labfac")).toEqual(["You take an hour of OSLAB ZZ OSLAB"]);
  });

  it("the clash checks read the hour's own room, teacher and batch, from another course too", async () => {
    const ctx = await admin();
    await offer("ELEC", "labfac", ["solo"]);
    const at = (more: Record<string, unknown>) => saveTimetableSlot(ctx, hour("ELEC", "p2", { kind: "LECTURE", ...more }));
    await expect(at({})).rejects.toMatchObject({ key: "academics.refuseFacultyClash", vars: { course: "OSLAB" } });
    await expect(at({ facultyMembershipId: m.third, roomId: id.lab2room })).rejects.toMatchObject({ key: "academics.refuseRoomClash" });
    await expect(at({ facultyMembershipId: m.lab1 })).rejects.toMatchObject({ key: "academics.refuseNotFaculty", field: "facultyMembershipId" });
    // The other way about: a course handed to somebody who takes a batch at its hour.
    await at({ facultyMembershipId: m.third });
    await expect(saveTimetableSlot(ctx, hour("MATH", "p2", { kind: "LECTURE" }))).rejects.toMatchObject({ key: "academics.refuseDivisionClash" });
    await db.offeringSlot.deleteMany({ where: { offeringId: id.ELEC! } });
    await saveTimetableSlot(ctx, hour("ELEC", "p2", { kind: "LECTURE", facultyMembershipId: null, weekday: 5 }));
    await expect(saveTimetableSlot(ctx, hour("OSLAB", "p2", { labBatchId: id.B, weekday: 5, facultyMembershipId: m.labfac }))).rejects.toMatchObject({ key: "academics.refuseFacultyClash", vars: { course: "ELEC" } });
    const o = await db.courseOffering.findUniqueOrThrow({ where: { id: id.OSLAB! }, select: { courseId: true, termId: true, divisionId: true, roomId: true, capacity: true, lectureHours: true, tutorialHours: true, practicalHours: true } });
    await expect(saveOffering(ctx, { id: id.OSLAB!, ...o, facultyMembershipId: m.labfac } as never)).rejects.toMatchObject({ key: "academics.refuseTeacherOfBatch", vars: { batch: "B" } });
  });

  it("each teacher has their own batch on the day, marks it and no other, and the hours are shared", async () => {
    await ensureLecturesForDay(id.college!, TODAY);
    const row = (batchName: string) => db.lecture.findFirstOrThrow({ where: { offeringId: id.OSLAB!, dateKey: TODAY, labBatch: { name: batchName } }, select: { id: true, facultyMembershipId: true, roomId: true } });
    const [a, b] = [await row("A"), await row("B")];
    expect([a, b]).toMatchObject([{ facultyMembershipId: null, roomId: id.lab1room }, { facultyMembershipId: m.labfac, roomId: id.lab2room }]);
    const home = async (who: string) => (({ hours, today }) => ({ hours, labs: today.lectures.filter((l) => l.courseCode === "OSLAB").map((l) => [l.labBatchName, l.roomName, l.registered]) }))(await facultyHome(await as(who, "FACULTY")));
    expect(await home("labfac")).toEqual({ hours: 4, labs: [["B", "ZZ lab2room", 2]] });
    expect((await home("osfac")).labs).toEqual([["A", "ZZ lab1room", 2]]);
    const page = await shown(FacultyPage({ searchParams: Promise.resolve({}) }));
    expect(page).toContain("Batch A");
    const mine = await as("labfac", "FACULTY");
    const sheet = await lectureSheet(mine, b.id);
    expect([sheet.canMark, sheet.entries.map((e) => e.studentMembershipId).sort()]).toEqual([true, [m.lab3!, m.lab4!].sort()]);
    await markLecture(mine, b.id, { clientId: `zz-lab-b-${STAMP}`, entries: [{ studentMembershipId: m.lab3!, status: "PRESENT" }, { studentMembershipId: m.lab4!, status: "ABSENT" }] });
    expect(await db.lectureAttendance.count({ where: { lectureId: b.id } })).toBe(2);
    await expect(markLecture(mine, a.id, { clientId: `zz-lab-a-${STAMP}`, entries: [{ studentMembershipId: m.lab1!, status: "PRESENT" }] })).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    await expect(markLecture(await as("osfac", "FACULTY"), b.id, { clientId: `zz-lab-t-${STAMP}`, entries: [{ studentMembershipId: m.lab3!, status: "PRESENT" }] })).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    await as("labfac", "FACULTY");
    const week = await shown(FacultyPage({ searchParams: Promise.resolve({}) }));
    expect(week).toMatch(/My week.*OSLAB\s+.*Batch B.*ZZ lab2room/);
  });

  it("the practical record opens for the batch's teacher, for that batch alone", async () => {
    const mine = await as("labfac", "FACULTY");
    const sheet = await practicalSheet(mine, { offeringId: id.OSLAB! });
    expect(sheet).toMatchObject({ canWrite: true });
    expect(sheet.students.map((x) => x.studentMembershipId).sort()).toEqual([m.lab3!, m.lab4!].sort());
    const save = (who: string) => savePracticals(mine, { offeringId: id.OSLAB!, experimentNo: 1, title: "ZZ Paging", performedOn: TODAY, entries: [{ studentMembershipId: m[who]!, marks: 8 }] });
    await expect(save("lab1")).rejects.toMatchObject({ key: "streamRecords.refuseNotYourBatch" });
    await save("lab3");
    expect(await db.practicalRecord.count({ where: { offeringId: id.OSLAB! } })).toBe(1);
    await expect(practicalSheet(await as("third", "FACULTY"), { offeringId: id.OSLAB! })).rejects.toMatchObject({ message: "streamRecords.refuseNotYourOffering" });
    // The internal marks stay the course's teacher's: whoever takes a batch does not open them.
    await expect(internalSheet(await as("labfac", "FACULTY"), id.OSLAB!)).rejects.toMatchObject({ message: "academics.refuseNotYours" });
    expect((await internalSheet(await as("osfac", "FACULTY"), id.OSLAB!)).courseCode).toBe("OSLAB");
  });

  it("a change of the hour's teacher holds from today: a day before, opened late, stays with whoever had it", async () => {
    await saveTimetableSlot(await admin(), hour("OSLAB", "p2", { labBatchId: id.B, roomId: id.lab2room, facultyMembershipId: m.third }));
    const taught = await db.lecture.findFirstOrThrow({ where: { offeringId: id.OSLAB!, dateKey: TODAY, labBatchId: id.B! }, select: { facultyMembershipId: true } });
    // Today's is marked already and stays; the coming ones are the new teacher's.
    expect(taught.facultyMembershipId).toBe(m.labfac);
    for (const d of [PAST, NEXT]) await ensureLecturesForDay(id.college!, d);
    const on = async (d: string) => (await db.lecture.findFirstOrThrow({ where: { offeringId: id.OSLAB!, dateKey: d, labBatchId: id.B! }, select: { id: true, facultyMembershipId: true } }));
    past = (await on(PAST)).id;
    expect([(await on(PAST)).facultyMembershipId, (await on(NEXT)).facultyMembershipId]).toEqual([m.labfac, m.third]);
    expect([await told("labfac"), await told("third")]).toMatchObject([["You take an hour of OSLAB ZZ OSLAB", "An hour of OSLAB ZZ OSLAB is no longer yours"], expect.arrayContaining(["You take an hour of OSLAB ZZ OSLAB"])]);
    expect((await lectureSheet(await as("labfac", "FACULTY"), past)).canMark).toBe(true);
  });

  it("the page's form gives the hour a teacher, and a refusal stays by its field with what was chosen", async () => {
    await admin();
    const form = (more: Record<string, string>) => Object.entries({ offeringId: id.OSLAB!, weekday: "5", periodId: id.p3!, kind: "LAB", roomId: id.lab2room!, labBatchId: id.B!, facultyMembershipId: "", ...more }).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());
    expect(await saveSlotAction(FORM_IDLE, form({ labBatchId: id.A!, facultyMembershipId: m.lab2! }))).toMatchObject({ ok: false, field: "facultyMembershipId", message: "That person is not a faculty member here.", values: { labBatchId: id.A } });
    await saveSlotAction(FORM_IDLE, form({ facultyMembershipId: m.third! }));
    expect(await db.offeringSlot.findFirst({ where: { offeringId: id.OSLAB!, weekday: 5 }, select: { facultyMembershipId: true } })).toEqual({ facultyMembershipId: m.third });
    const page = await shown(TimetablePage({ searchParams: Promise.resolve({ termId: id.term! }) }));
    for (const words of ["Teacher of this hour", "The course's own teacher", "Paste a week's sheet", "Print the week"]) expect(page).toContain(words);
    // The door of an older app says nothing of a teacher: whoever has the hour keeps it.
    const res = await slotPost(json(hour("OSLAB", "p3", { weekday: 5, labBatchId: id.B, roomId: id.lab1room })));
    expect(res.status).toBe(200);
    expect(await db.offeringSlot.findFirst({ where: { offeringId: id.OSLAB!, weekday: 5 }, select: { facultyMembershipId: true, roomId: true } })).toEqual({ facultyMembershipId: m.third, roomId: id.lab1room });
  });

  it("two hours saved at one moment for one teacher: one stands", async () => {
    const ctx = await admin();
    const got = await Promise.allSettled([saveTimetableSlot(ctx, hour("OSLAB", "p1", { weekday: 1, labBatchId: id.A, roomId: id.lab1room, facultyMembershipId: m.third })), saveTimetableSlot(ctx, hour("OSLAB", "p1", { weekday: 1, labBatchId: id.B, roomId: id.lab2room, facultyMembershipId: m.third }))]);
    expect(got.map((g) => g.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await db.offeringSlot.count({ where: { offeringId: id.OSLAB!, weekday: 1 } })).toBe(1);
    await db.offeringSlot.deleteMany({ where: { offeringId: id.OSLAB!, weekday: 1 } });
  });
});

describe("ACAD-15: a term's week copied, and pasted as a sheet", () => {
  const cell = (l: { state: string; reason: string | null }) => [l.state, l.reason];
  beforeAll(async () => {
    id.old = id.term!;
    id.term = (await db.academicTerm.create({ data: { schoolId: id.college!, name: "ZZ Even 2027", academicYear: "2026–27", startsOn: "2027-01-04", endsOn: "2027-05-30", registrationOpensOn: "2026-12-20", registrationClosesOn: "2027-01-10" }, select: { id: true } })).id;
    // The new year's division is another row with the same name; it has a batch B and no batch A.
    id.div2 = await division("ZZ SE A", ["lab1", "lab2"]);
    id.B2 = await labBatch(id.div2, "B", ["lab1"]);
    const again = async (code: string, who: string, more: Record<string, unknown>) => {
      const { courseId } = await db.courseOffering.findUniqueOrThrow({ where: { id: id[code]! }, select: { courseId: true } });
      id[`${code}2`] = (await db.courseOffering.create({ data: { schoolId: id.college!, termId: id.term!, courseId, facultyMembershipId: m[who], lectureHours: 3, ...more }, select: { id: true } })).id;
    };
    await again("OSLAB", "other", { divisionId: id.div2, practicalHours: 2 });
    await again("MATH", "teacher", { divisionId: id.div2 });
    await db.offeringSlot.createMany({ data: [{ weekday: 1, period: "p1" }, { weekday: 2, period: "p3" }].map((x) => ({ schoolId: id.college!, offeringId: id.MATH!, weekday: x.weekday, periodId: id[x.period]!, kind: "LECTURE" })) });
  });

  it("copies the courses that match, lists what did not fit, and writes nothing twice", async () => {
    const input = { fromTermId: id.old!, toTermId: id.term! };
    await expect(copyWeek(await as("teacher", "FACULTY"), input)).rejects.toMatchObject({ name: "AccessError" });
    await db.membership.update({ where: { id: m.third! }, data: { status: "LEFT", leftAt: new Date() } });
    const res = await copyPost(json((await admin(), input)));
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out.copied).toBe(2);
    expect(out.left.map((l: { courseCode: string; batchName: string | null; weekday: number; reason: string }) => [l.courseCode, l.batchName, l.weekday, l.reason])).toEqual([
      ["OSLAB", "A", 3, "That division has no batch A."],
      ["OSLAB", "B", 3, "ZZ Register third does not teach here now. Add this hour with another teacher."],
      ["OSLAB", "B", 5, "ZZ Register third does not teach here now. Add this hour with another teacher."],
    ]);
    expect(out.unmatched).toContainEqual({ courseCode: "ELEC", divisionName: null, hours: 1 });
    expect(out.noHours).toEqual([{ courseCode: "OSLAB", divisionName: "ZZ SE A" }]);
    expect(await copyWeek(await admin(), input)).toMatchObject({ copied: 0, already: 2 });
    expect(await db.offeringSlot.count({ where: { offering: { termId: id.term! } } })).toBe(2);
    await expect(copyWeek(await admin(), { fromTermId: id.term!, toTermId: id.term! })).rejects.toMatchObject({ key: "academics.refuseWeekSameTerm" });
    const log = await db.auditLog.findMany({ where: { schoolId: id.college!, action: "academics.timetable.copy" }, select: { meta: true } });
    expect(log).toHaveLength(1);
  });

  it("an hour that stands otherwise is left as it is, and a batch with its teacher and room goes along", async () => {
    await db.membership.update({ where: { id: m.third! }, data: { status: "ACTIVE", leftAt: null } });
    await db.offeringSlot.updateMany({ where: { offeringId: id.MATH2!, weekday: 1 }, data: { roomId: id.big } });
    const back = await copyWeekAction({ fromTermId: id.old!, toTermId: id.term! });
    if (!back.ok) throw new Error(back.message);
    expect(back.result).toMatchObject({ copied: 2, already: 1 });
    expect(back.result.left.map((l) => l.reason)).toContain("The course has an hour there already, of another kind or with another room or teacher. It was left as it is.");
    expect(await db.offeringSlot.findFirst({ where: { offeringId: id.OSLAB2!, weekday: 3 }, select: { labBatchId: true, facultyMembershipId: true, roomId: true } })).toEqual({ labBatchId: id.B2, facultyMembershipId: m.third, roomId: id.lab2room });
  });

  const SHEET = (rows: string[]) => ["Day,Period,Course code,Division,Kind,Batch,Room,Teacher", ...rows].join("\n");
  it("a sheet is answered line by line and nothing is written until it is saved", async () => {
    const text = SHEET([
      "Monday,1,MATH,ZZ SE A,,,ZZ Room big,",
      "Tue,10:00,MATH,ZZ SE A,tutorial,,,ZZ Register labfac",
      "Tue,2,OSLAB,ZZ SE A,,B,ZZ lab2room,",
      "Funday,1,MATH,,,,,",
      "Friday,9,MATH,,,,,",
      "Friday,1,PHY999,,,,,",
      "Friday,1,OSLAB,,,Z,,",
      "Friday,1,MATH,,,,ZZ Attic,",
      "Friday,1,MATH,,,,,Nobody",
      "Tue,10:00,MATH,ZZ SE A,,,,",
      "Friday,1,MATH,,,,,zz-gap-register-other-" + STAMP + "@test.invalid",
      "Friday,1,OSLAB,,,B,,",
      "Saturday,1,MATH,,,,,",
    ]);
    const ctx = await admin();
    const before = await db.offeringSlot.count({ where: { offering: { termId: id.term! } } });
    const read = await weekSheet(ctx, { termId: id.term!, text });
    expect(read.lines.map(cell)).toEqual([
      ["SAME", null],
      ["NEW", null],
      ["REFUSED", "The division has MATH at that hour."],
      ["REFUSED", '"Funday" is not a day of the week.'],
      ["REFUSED", '"9" is not one of the college\'s periods.'],
      ["REFUSED", 'No course of this term has the code "PHY999".'],
      ["REFUSED", "That division has no batch Z."],
      ["REFUSED", 'The college has no room called "ZZ Attic".'],
      ["REFUSED", 'No teacher here is called "Nobody".'],
      ["REFUSED", "This hour of the course is on line 3 already."],
      ["NEW", null],
      ["REFUSED", "The faculty member already teaches MATH at that hour."],
      ["REFUSED", "The college does not teach on that day."],
    ]);
    expect(read).toMatchObject({ saved: false, fresh: 2, changed: 0, same: 1, refused: 10 });
    expect(await db.offeringSlot.count({ where: { offering: { termId: id.term! } } })).toBe(before);
    const saved = await weekSheet(ctx, { termId: id.term!, text, save: true });
    expect(saved).toMatchObject({ saved: true, fresh: 2, refused: 10 });
    expect(await db.offeringSlot.count({ where: { offering: { termId: id.term! } } })).toBe(before + 2);
    expect(await db.offeringSlot.findFirst({ where: { offeringId: id.MATH2!, weekday: 2, periodId: id.p2! }, select: { kind: true, facultyMembershipId: true } })).toEqual({ kind: "TUTORIAL", facultyMembershipId: m.labfac });
    expect(await told("labfac")).toContain("You take an hour of MATH ZZ MATH");
    expect(await weekSheet(ctx, { termId: id.term!, text, save: true })).toMatchObject({ fresh: 0, changed: 0, same: 3 });
  });

  it("cells copied from a spreadsheet are read too; a column left out keeps what stands; what is wrong with the sheet is said", async () => {
    const res = await sheetPost(json((await admin(), { termId: id.term!, text: "day\tperiod\tcourse\tkind\nTuesday\t2\tMATH\tlecture", save: true })));
    expect(await res.json()).toMatchObject({ saved: true, changed: 1, refused: 0 });
    expect(await db.offeringSlot.findFirst({ where: { offeringId: id.MATH2!, weekday: 2, periodId: id.p2! }, select: { kind: true, facultyMembershipId: true } })).toEqual({ kind: "LECTURE", facultyMembershipId: m.labfac });
    // Without the column of the kind, a tutorial that stands is not turned into a lecture.
    await db.offeringSlot.updateMany({ where: { offeringId: id.MATH2!, weekday: 2, periodId: id.p2! }, data: { kind: "TUTORIAL" } });
    expect(await weekSheet(await admin(), { termId: id.term!, text: "day,period,course\nTuesday,2,MATH", save: true })).toMatchObject({ same: 1, changed: 0 });
    expect(await db.offeringSlot.findFirst({ where: { offeringId: id.MATH2!, weekday: 2, periodId: id.p2! }, select: { kind: true } })).toEqual({ kind: "TUTORIAL" });
    expect(await weekSheetAction({ termId: id.term!, text: "one,two\n1,2", save: false })).toEqual({ ok: false, message: "The first line must name the columns day, period and course." });
    await db.academicTerm.update({ where: { id: id.old! }, data: { endsOn: "2026-09-15" } });
    await expect(weekSheet(await admin(), { termId: id.old!, text: SHEET(["Monday,1,MATH,,,,,"]) })).rejects.toMatchObject({ key: "academics.refuseWeekOver" });
    await db.academicTerm.update({ where: { id: id.old! }, data: { endsOn: "2026-12-15" } });
    await expect(weekSheet(await as("head", "HOD"), { termId: id.term!, text: "x" })).rejects.toMatchObject({ name: "AccessError" });
  });

  it("the week prints by division, teacher and room, each on its own", async () => {
    await admin();
    const print = (q: Record<string, string>) => shown(WeekPrintPage({ searchParams: Promise.resolve({ termId: id.term!, ...q }) }));
    expect(await print({})).toMatch(/Weekly timetable.*ZZ SE A.*ZZ Even 2027.*MATH.*OSLAB.*Batch B.*ZZ Register third · ZZ lab2room/);
    const [byTeacher, byRoom] = [await weekPapers(await admin(), { termId: id.term!, by: "teacher" }), await weekPapers(await admin(), { termId: id.term!, by: "room" })];
    // "other" has the course OSLAB and no hour of it, and one of MATH; whoever takes an hour has it on their own paper.
    expect(byTeacher.papers.map((p) => [p.name, p.cells.length])).toEqual([["ZZ Register labfac", 1], ["ZZ Register other", 1], ["ZZ Register teacher", 2], ["ZZ Register third", 2]]);
    expect(byRoom.papers.map((p) => [p.name, p.cells.length])).toEqual([["ZZ lab1room", 1], ["ZZ lab2room", 1], ["ZZ Room big", 1], [null, 3]]);
    expect(await print({ by: "room", id: "none" })).toMatch(/No room yet/);
    // An elective that is not a division's is on the paper of each division that has a student on it.
    await db.studentProgramme.updateMany({ where: { studentMembershipId: m.solo! }, data: { divisionId: id.div! } });
    const old = await weekPapers(await as("admin", "ADMIN"), { termId: id.old!, by: "division", id: id.div! });
    expect(old.papers[0]!.cells.map((x) => x.courseCode)).toContain("ELEC");
    await expect(weekPapers(await as("teacher", "FACULTY"), { by: "division" })).rejects.toMatchObject({ name: "AccessError" });
    id.term = id.old!;
  });

  it("the batches split afresh: an hour of two batches keeps the one that stays, and a gone batch alone at its hour leaves it to the whole division", async () => {
    await db.studentProgramme.updateMany({ where: { studentMembershipId: { in: LAB.map((s) => m[s]!) } }, data: { divisionId: id.div! } });
    expect((await slotsOf("OSLAB")).filter((s) => s.weekday === 3)).toHaveLength(2);
    await splitLabBatches(await admin(), { divisionId: id.div!, size: 10 });
    const left = await slotsOf("OSLAB");
    expect(left.filter((s) => s.weekday === 3)).toMatchObject([{ labBatch: { name: "A" }, facultyMembershipId: null }]);
    // Alone at its hour, a batch's entry becomes the whole division's, with the teacher it had.
    expect(left.filter((s) => s.weekday === 5)).toMatchObject([{ labBatch: null, facultyMembershipId: m.third }]);
    // What was marked for batch B stays on the register of its day.
    expect(await db.lecture.count({ where: { offeringId: id.OSLAB!, dateKey: TODAY, attendance: { some: {} } } })).toBe(1);
  });
});
