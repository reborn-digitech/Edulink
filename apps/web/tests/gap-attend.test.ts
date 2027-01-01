/**
 * Attendance over a change of division, and a law student's shortage (23 December 2026), at a ZZ college of this
 * file's own: a change of division takes the registration, the attendance and the test marks along (EXTRA-X10);
 * nobody excuses a law student below 65 in the subject or 70 over all, moot courts counting first (EXAM-10); a lab
 * batch's hour is its members' (ATTEND-3); My academics lists the day as it is held (ATTEND-4); practice teaching
 * done for an earlier course does not meet a later one's weeks (ATTEND-5).
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prerenderToNodeStream } from "react-dom/static";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createSession, getSession } from "@/lib/session";
import { __resetCookies, __setHeaders } from "../tests/stubs/next-headers";
import { addDaysToKey, todayKey, weekdayOfKey } from "@/lib/dates";
import { addSingleClass, attendanceRows, condonationsFor, decideCondonation, excusedForCouncil, lectureSheet, lecturesFor, markLecture, marksRead, removeSingleClass, singleClassesOf } from "@/lib/academics-attendance";
import { studentAcademics } from "@/lib/academics-homes";
import { saveRegistration } from "@/lib/academics-registration";
import { ensureLecturesForDay, saveSeat, timetableFor } from "@/lib/academics";
import { collegeDay, collegeWeekGrid } from "@/lib/family-college";
import { teachingPracticeSummary } from "@/lib/stream-summaries";
import { submitForm } from "@/lib/exam-cell";
import { lectureRowSchema, seatSavedSchema } from "@edulink/contracts";
import { CondonationList } from "@/components/academics/condonation-list";
import { I18nProvider } from "@/lib/i18n";
import { ToastProvider } from "@/components/ui/toast";
import { dictionaryAsset } from "@/lib/i18n/asset";
import { translator } from "@/lib/i18n/dictionary";
import { saveSeatAction } from "@/app/(app)/admin/academics/actions";
import OfferingPage from "@/app/(app)/faculty/offerings/[offeringId]/page";
import StudentsPage from "@/app/(app)/admin/academics/students/page";
import ExcusedPrintPage from "@/app/(app)/admin/academics/condonations/print/page";
import { GET as mineGet } from "@/app/api/v1/academics/mine/route";
import { POST as studentsPost } from "@/app/api/v1/academics/students/route";
import { POST as lecturesPost } from "@/app/api/v1/academics/lectures/route";
import type { ActiveContext } from "@/lib/session";

vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), revalidatePath: () => undefined, revalidateTag: () => undefined }));

// The .tsx pages compile to the classic runtime here.
(globalThis as { React?: typeof React }).React = React;

const db = new PrismaClient();
const STAMP = Date.now();
const TODAY = todayKey("Asia/Kolkata");
const day = (n: number) => addDaysToKey(TODAY, n);
const u: Record<string, string> = {};
const m: Record<string, string> = {};
const id: Record<string, string> = {};
const users: string[] = [];
const RULES = JSON.stringify({ minPercentPerCourse: 40, atktLimit: 4, totalCredits: 120, internalMax: 40, externalMax: 60, minTermCredits: 1, maxTermCredits: 30 });

async function as(who: string, role: string): Promise<ActiveContext> {
  __resetCookies();
  __setHeaders({});
  await createSession(u[who]!, { schoolId: id.college!, role: role as never });
  const s = (await getSession())!;
  return { ...s, schoolId: id.college!, membershipId: m[who]!, role } as unknown as ActiveContext;
}
async function person(who: string, role = "STUDENT") {
  u[who] = (await db.user.create({ data: { name: `ZZ Gap attend ${who}`, email: `zz-gap-attend-${who.toLowerCase()}-${STAMP}@test.invalid`, isMinor: false }, select: { id: true } })).id;
  users.push(u[who]!);
  m[who] = (await db.membership.create({ data: { userId: u[who]!, schoolId: id.college!, role, status: "ACTIVE", ...(role === "STUDENT" ? { studentCode: `ZGT${who}${String(STAMP).slice(-6)}` } : {}) }, select: { id: true } })).id;
}
async function programme(tag: string, regulator: string, threshold: number, more: { level?: string; years?: number; stream?: string } = {}) {
  id[`${tag}Dept`] = (await db.department.create({ data: { schoolId: id.college!, code: tag, name: `ZZ Gap attend ${tag}`, hodMembershipId: m[`hod${tag}`] ?? null, condoneFloorPercent: 60 }, select: { id: true } })).id;
  id[`${tag}Prog`] = (await db.programme.create({ data: { schoolId: id.college!, departmentId: id[`${tag}Dept`]!, code: tag, name: `ZZ ${tag}`, level: more.level ?? "UG", durationYears: more.years ?? 4, regulator, attendanceThreshold: threshold, stream: more.stream ?? null }, select: { id: true } })).id;
  id[`${tag}Scheme`] = (await db.scheme.create({ data: { schoolId: id.college!, programmeId: id[`${tag}Prog`]!, name: `ZZ ${tag} 2026`, effectiveYear: 2026, passingRules: RULES }, select: { id: true } })).id;
}
async function division(tag: string, name: string) {
  const c = await db.class.create({ data: { schoolId: id.college!, name: `ZZ ${tag} ${name}`, joinCode: `ZGT${name}${String(STAMP).slice(-7)}` }, select: { id: true } });
  id[name] = (await db.division.create({ data: { schoolId: id.college!, classId: c.id, programmeId: id[`${tag}Prog`]!, yearOfStudy: 1, academicYear: "2026–27" }, select: { id: true } })).id;
}
async function course(tag: string, code: string, kind = "CORE") {
  id[`${code}Course`] = (await db.course.create({ data: { schoolId: id.college!, schemeId: id[`${tag}Scheme`]!, code, name: `ZZ ${code}`, semester: 1, creditsL: 3, kind }, select: { id: true } })).id;
}
/** The course's class of a division (null: shared), its offering id under "CODE@division". */
async function offer(code: string, div: string | null = null, more: { capacity?: number } = {}) {
  id[div ? `${code}@${div}` : code] = (await db.courseOffering.create({ data: { schoolId: id.college!, termId: id.term!, courseId: id[`${code}Course`]!, divisionId: div ? id[div]! : null, facultyMembershipId: m.faculty, lectureHours: 3, ...more }, select: { id: true } })).id;
}
const seat = (who: string, tag: string, div: string | null = null, entryYear = 2026) => db.studentProgramme.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, programmeId: id[`${tag}Prog`]!, schemeId: id[`${tag}Scheme`]!, entryYear, divisionId: div ? id[div]! : null } });
const register = (who: string, at: string, more: Record<string, unknown> = {}) => db.courseRegistration.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, offeringId: id[at]!, termId: id.term!, kind: "CORE", registeredAt: new Date(Date.now() - 40 * 86_400_000), ...more } });
const moveTo = async (who: string, div: string, tag = "ENG") => saveSeat(await as("admin", "ADMIN"), { studentMembershipId: m[who]!, programmeId: id[`${tag}Prog`]!, schemeId: id[`${tag}Scheme`]!, entryYear: 2026, yearOfStudy: 1, semester: 1, divisionId: id[div]!, rollNumber: null, prn: null } as never);
/** `held` lectures, the first of them on the day `from`, each student present at the first `attended`. */
async function lectures(at: string, held: number, attended: Record<string, number>, from = -30, kind = "LECTURE") {
  const rows = await db.lecture.createManyAndReturn({ data: Array.from({ length: held }, (_, i) => ({ schoolId: id.college!, offeringId: id[at]!, dateKey: from >= 0 ? TODAY : day(from + (i % 20)), startMinute: 480 + i, endMinute: 481 + i, kind })), select: { id: true } });
  await db.lectureAttendance.createMany({ data: rows.flatMap((l, i) => Object.entries(attended).map(([who, n]) => ({ schoolId: id.college!, lectureId: l.id, studentMembershipId: m[who]!, status: i < n ? "PRESENT" : "ABSENT", markedByMembershipId: m.faculty!, clientId: `zz-${l.id}` }))) });
  return rows.map((r) => r.id);
}
const rowOf = async (who: string, at: string) => (await attendanceRows(id.college!, id.term!, { studentMembershipId: m[who]! })).find((r) => r.offeringId === id[at]);
const regOf = async (who: string, at: string) => (await db.courseRegistration.findUnique({ where: { offeringId_studentMembershipId: { offeringId: id[at]!, studentMembershipId: m[who]! } }, select: { status: true } }))?.status ?? null;
/** A draft form of the student for a course, in a session of its own name. */
async function form(who: string, code: string) {
  id.session ??= (await db.examSession.create({ data: { schoolId: id.college!, name: "ZZ Winter", termId: id.term!, status: "FORMS" }, select: { id: true } })).id;
  return (await db.examForm.create({ data: { schoolId: id.college!, sessionId: id.session, studentMembershipId: m[who]!, coursesJson: JSON.stringify([{ courseId: id[`${code}Course`], kind: "REGULAR" }]) }, select: { id: true } })).id;
}
const post = (path: string, body: unknown) => new Request(`http://localhost${path}`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify(body) });

/** A page as the reader gets it, in English, its tags taken out. */
async function shown(page: Promise<React.ReactElement>): Promise<string> {
  const { prelude } = await prerenderToNodeStream(React.createElement(I18nProvider, { locale: "en", href: dictionaryAsset("en").href } as Parameters<typeof I18nProvider>[0], React.createElement(ToastProvider, null, await page)));
  let out = "";
  for await (const chunk of prelude) out += String(chunk);
  return out.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
}

beforeAll(async () => {
  id.college = (await db.school.create({ data: { name: `ZZ Gap attend college ${STAMP}`, slug: `zz-gap-attend-${STAMP}`, code: `ZGT${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-attend-${STAMP}@test.invalid`, kind: "COLLEGE", timezone: "Asia/Kolkata", isTestFixture: true, streamsJson: JSON.stringify(["ENGINEERING", "LAW", "EDUCATION"]), teachingDays: "0,1,2,3,4,5,6" }, select: { id: true } })).id;
  await db.schoolModule.createMany({ data: ["ACADEMICS", "EXAMS"].map((module) => ({ schoolId: id.college!, module })) });
  for (const [who, role] of [["admin", "ADMIN"], ["principal", "PRINCIPAL"], ["faculty", "FACULTY"], ["standin", "FACULTY"], ["hodENG", "HOD"], ["hodLAW", "HOD"]] as const) await person(who, role);
  id.term = (await db.academicTerm.create({ data: { schoolId: id.college, name: "ZZ Now", academicYear: "2026–27", startsOn: day(-60), endsOn: day(60), registrationOpensOn: day(-60), registrationClosesOn: day(30) }, select: { id: true } })).id;
  await programme("ENG", "AICTE", 75);
  await programme("LAW", "BCI", 70);
  for (const d of ["A", "B"]) await division("ENG", d);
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
}, 120000);

describe("EXTRA-X10: a change of division in the middle of a term", () => {
  beforeAll(async () => {
    await course("ENG", "DSA");
    await course("ENG", "DBMS");
    for (const d of ["A", "B"]) await offer("DSA", d);
    await offer("DBMS", "A");
    for (const who of ["meera", "early", "asha"]) {
      await person(who);
      await seat(who, "ENG", "A");
    }
  }, 60000);

  it("a student who changed class before: 8 of 20 and then 5 of 5 is 13 of 25, 52 per cent, and the form is refused", async () => {
    await register("early", "DSA@A", { status: "DROPPED" });
    await register("early", "DSA@B", { registeredAt: new Date() });
    await lectures("DSA@A", 20, { early: 8 });
    await lectures("DSA@B", 5, { early: 5 }, 0);
    expect(await rowOf("early", "DSA@B")).toMatchObject({ held: 25, attended: 13, percent: 52, eligible: false });
    await expect(submitForm(await as("early", "STUDENT"), await form("early", "DSA"))).rejects.toMatchObject({ key: "examCell.refuseNotEligible" });
  });

  it("moving the seat moves the registration, and the office is told what stayed", async () => {
    await register("meera", "DSA@A");
    await register("meera", "DBMS@A");
    await lectures("DSA@A", 20, { meera: 8 });
    await as("admin", "ADMIN");
    const res = await studentsPost(post("/api/v1/academics/students", { studentMembershipId: m.meera, programmeId: id.ENGProg, schemeId: id.ENGScheme, entryYear: 2026, yearOfStudy: 1, semester: 1, divisionId: id.B, rollNumber: null, prn: null }));
    expect(res.status).toBe(200);
    const said = seatSavedSchema.parse(await res.json());
    expect([await regOf("meera", "DSA@A"), await regOf("meera", "DSA@B"), await regOf("meera", "DBMS@A")]).toEqual(["DROPPED", "REGISTERED", "REGISTERED"]);
    expect(said.registrations).toMatchObject({ carried: [{ courseCode: "DSA" }], left: [{ courseCode: "DBMS", reason: "NOT_OFFERED" }] });
    await lectures("DSA@B", 5, { meera: 5 }, 0);
    expect(await rowOf("meera", "DSA@B")).toMatchObject({ held: 25, attended: 13, percent: 52, eligible: false });
    // Offered there since: saving the seat again takes it along.
    await offer("DBMS", "B");
    expect((await moveTo("meera", "B")).registrations).toMatchObject({ carried: [{ courseCode: "DBMS" }], left: [] });
    // Nothing to tell when nothing moves.
    expect((await moveTo("meera", "B")).registrations).toBeUndefined();
  });

  it("each class's register lists her for its own days, and both can still be marked", async () => {
    const at = async (key: string, dateKey: string) => (await db.lecture.create({ data: { schoolId: id.college!, offeringId: id[key]!, dateKey, startMinute: 900, endMinute: 950, kind: "LECTURE" }, select: { id: true } })).id;
    const [oldBefore, oldAfter, newBefore, newAfter] = [await at("DSA@A", day(-1)), await at("DSA@A", TODAY), await at("DSA@B", day(-1)), await at("DSA@B", TODAY)];
    const ctx = await as("faculty", "FACULTY");
    const lists = async (l: string) => (await lectureSheet(ctx, l)).entries.find((e) => e.studentMembershipId === m.meera)?.percent ?? null;
    expect([await lists(oldBefore), await lists(oldAfter), await lists(newBefore), await lists(newAfter)]).toEqual([52, null, null, 52]);
    await markLecture(ctx, oldBefore, { clientId: `zz-old-${STAMP}`, entries: [{ studentMembershipId: m.meera!, status: "PRESENT" }] });
    await markLecture(ctx, newAfter, { clientId: `zz-new-${STAMP}`, entries: [{ studentMembershipId: m.meera!, status: "PRESENT" }] });
    expect(await rowOf("meera", "DSA@B")).toMatchObject({ held: 27, attended: 15 });
    await db.lecture.deleteMany({ where: { id: { in: [oldBefore, oldAfter, newBefore, newAfter] } } });
  });

  it("test marks go along where the new class has the same test and no mark stands, never into locked marks", async () => {
    await register("asha", "DSA@A");
    const test = (at: string, name: string, maxMarks: number) => db.internalComponent.create({ data: { schoolId: id.college!, offeringId: id[at]!, name, kind: "UNIT_TEST", maxMarks, weight: 10 }, select: { id: true } });
    const mark = (componentId: string, who: string, marksTenths: number) => db.internalMark.create({ data: { schoolId: id.college!, componentId, studentMembershipId: m[who]!, marksTenths, enteredByUserId: u.faculty! } });
    const [a1, a2] = [await test("DSA@A", "Unit test 1", 20), await test("DSA@A", "Unit test 2", 20)];
    const [b1, b2] = [await test("DSA@B", "unit test 1", 20), await test("DSA@B", "Unit test 2", 25)];
    await mark(a1.id, "asha", 175);
    await mark(a2.id, "asha", 120);
    const moved = await moveTo("asha", "B");
    expect(await db.internalMark.findMany({ where: { componentId: { in: [b1.id, b2.id] }, studentMembershipId: m.asha! }, select: { componentId: true, marksTenths: true } })).toEqual([{ componentId: b1.id, marksTenths: 175 }]);
    // Out of 25 there and 20 here: not the same test, so it is told and not copied.
    expect(moved.registrations).toMatchObject({ carried: [{ courseCode: "DSA" }], marksLeft: [{ courseCode: "DSA", test: "Unit test 2" }] });
    expect(await db.internalMark.count({ where: { componentId: a1.id, studentMembershipId: m.asha! } })).toBe(1);
  });

  it("the office reads after saving which courses moved and which stayed, with why", async () => {
    await course("ENG", "WORK");
    await offer("WORK", "A");
    await person("told");
    await seat("told", "ENG", "A");
    for (const c of ["DSA@A", "WORK@A"]) await register("told", c);
    await as("admin", "ADMIN");
    const form = new FormData();
    for (const [k, v] of Object.entries({ seatShown: m.told, studentMembershipId: m.told, programmeId: id.ENGProg, schemeId: id.ENGScheme, entryYear: "2026", yearOfStudy: "1", semester: "1", divisionId: id.B, rollNumber: "", prn: "" })) form.set(k, v!);
    const back = await saveSeatAction(form).then(() => "", (e: { digest?: string }) => e.digest?.split(";")[2] ?? "");
    const said = Object.fromEntries(new URL(back, "http://x").searchParams);
    expect(said).toMatchObject({ done: "academics.seatMovedLeft", v_moved: "DSA", v_left: "WORK (not offered there)" });
    expect(await shown(StudentsPage({ searchParams: Promise.resolve(said) }))).toContain("The seat is saved. Moved to the new division: DSA. Still registered with the old one: WORK (not offered there). Settle these, then save the seat again.");
    // Out of every division, as after a move to a programme with none yet: nothing moved, and the sentence says so.
    form.set("divisionId", "");
    const alone = await saveSeatAction(form).then(() => "", (e: { digest?: string }) => e.digest?.split(";")[2] ?? "");
    const none = Object.fromEntries(new URL(alone, "http://x").searchParams);
    expect(none).toMatchObject({ done: "academics.seatStayedLeft" });
    const page = await shown(StudentsPage({ searchParams: Promise.resolve(none) }));
    expect(page).toContain("The seat is saved. No course moved along. Still registered as before: ");
    expect(page).not.toContain("new division: —");
  });

  it("a class whose marks are locked is not joined while the old one's are open", async () => {
    await course("ENG", "MATH");
    for (const d of ["A", "B"]) await offer("MATH", d);
    await person("omkar");
    await seat("omkar", "ENG", "A");
    await register("omkar", "MATH@A");
    await db.internalLock.create({ data: { schoolId: id.college!, offeringId: id["MATH@B"]!, termId: id.term!, outOf: 40, totalsJson: "[]", lockedByUserId: u.hodENG! } });
    expect((await moveTo("omkar", "B")).registrations).toMatchObject({ carried: [], left: [{ courseCode: "MATH", reason: "LOCKED" }] });
    expect([await regOf("omkar", "MATH@A"), await regOf("omkar", "MATH@B")]).toEqual(["REGISTERED", null]);
  });

  it("a full class is not joined, and an elective shared across divisions stays as it is", async () => {
    await course("ENG", "NETW");
    await course("ENG", "YOGA", "ELECTIVE");
    await offer("NETW", "A");
    await offer("NETW", "B", { capacity: 1 });
    await offer("YOGA");
    for (const who of ["first", "second"]) await person(who);
    await seat("first", "ENG", "B");
    await register("first", "NETW@B");
    await seat("second", "ENG", "A");
    await register("second", "NETW@A");
    await register("second", "YOGA", { kind: "ELECTIVE" });
    expect((await moveTo("second", "B")).registrations).toMatchObject({ carried: [], left: [{ courseCode: "NETW", reason: "FULL" }] });
    expect(await regOf("second", "YOGA")).toBe("REGISTERED");
  });

  it("the student's own registration on the new class carries the marks as well", async () => {
    await course("ENG", "OSYS", "ELECTIVE");
    for (const d of ["A", "B"]) await offer("OSYS", d);
    await person("self");
    await seat("self", "ENG", "B");
    await register("self", "OSYS@A", { status: "DROPPED", kind: "ELECTIVE" });
    const [from, to] = await Promise.all(["A", "B"].map((d) => db.internalComponent.create({ data: { schoolId: id.college!, offeringId: id[`OSYS@${d}`]!, name: "Quiz", kind: "ASSIGNMENT", maxMarks: 10, weight: 10 }, select: { id: true } })));
    await db.internalMark.create({ data: { schoolId: id.college!, componentId: from!.id, studentMembershipId: m.self!, marksTenths: 80, enteredByUserId: u.faculty! } });
    const core = await db.courseOffering.findMany({ where: { schoolId: id.college!, termId: id.term!, divisionId: id.B!, course: { kind: "CORE" } }, select: { id: true } });
    await db.courseOffering.update({ where: { id: id["NETW@B"]! }, data: { capacity: null } });
    await saveRegistration(await as("self", "STUDENT"), { termId: id.term!, offeringIds: [id["OSYS@B"]!, ...core.map((o) => o.id)] } as never);
    expect(await db.internalMark.findFirst({ where: { componentId: to!.id, studentMembershipId: m.self! }, select: { marksTenths: true } })).toEqual({ marksTenths: 80 });
  });

  it("the old division's lab batch ends with the move", async () => {
    const batch = await db.labBatch.create({ data: { schoolId: id.college!, divisionId: id.A!, name: "A" }, select: { id: true } });
    await person("batch");
    await seat("batch", "ENG", "A");
    await db.labBatchMember.create({ data: { schoolId: id.college!, batchId: batch.id, divisionId: id.A!, studentMembershipId: m.batch!, fromKey: day(-30) } });
    await moveTo("batch", "B");
    expect(await db.labBatchMember.findFirst({ where: { studentMembershipId: m.batch! }, select: { untilKey: true } })).toEqual({ untilKey: day(-1) });
  });

  it("a practical that stays with the old division keeps its batch there until it moves too", async () => {
    await course("ENG", "PHYS");
    await offer("PHYS", "A");
    const batch = await db.labBatch.create({ data: { schoolId: id.college!, divisionId: id.A!, name: "P" }, select: { id: true } });
    const period = await db.timetablePeriod.create({ data: { schoolId: id.college!, name: "ZZ Lab", startMinute: 1200, endMinute: 1250, position: 91 }, select: { id: true } });
    await db.offeringSlot.create({ data: { schoolId: id.college!, offeringId: id["PHYS@A"]!, weekday: weekdayOfKey(TODAY), periodId: period.id, kind: "LAB", labBatchId: batch.id } });
    await person("stays");
    await seat("stays", "ENG", "A");
    await register("stays", "PHYS@A");
    await db.labBatchMember.create({ data: { schoolId: id.college!, batchId: batch.id, divisionId: id.A!, studentMembershipId: m.stays!, fromKey: day(-30) } });
    const open = async () => (await db.labBatchMember.findFirst({ where: { studentMembershipId: m.stays! }, select: { untilKey: true } }))?.untilKey;
    expect((await moveTo("stays", "B")).registrations).toMatchObject({ left: [{ courseCode: "PHYS", reason: "NOT_OFFERED" }] });
    // Still on that class's register, so the practical can be marked for her.
    const lab = await db.lecture.create({ data: { schoolId: id.college!, offeringId: id["PHYS@A"]!, dateKey: TODAY, startMinute: 1200, endMinute: 1250, kind: "LAB", labBatchId: batch.id }, select: { id: true } });
    expect((await lectureSheet(await as("faculty", "FACULTY"), lab.id)).entries.map((e) => e.studentMembershipId)).toEqual([m.stays]);
    expect(await open()).toBeNull();
    await offer("PHYS", "B");
    expect((await moveTo("stays", "B")).registrations).toMatchObject({ carried: [{ courseCode: "PHYS" }] });
    expect(await open()).toBe(day(-1));
  });
});

describe("EXAM-10: nobody excuses a law student below 65 in the subject or 70 over all", () => {
  let ask = "";
  beforeAll(async () => {
    for (const c of ["CONT", "TORT"]) {
      await course("LAW", c);
      await offer(c);
    }
    for (const who of ["lawyer", "sent"]) {
      await person(who);
      await seat(who, "LAW");
      for (const c of ["CONT", "TORT"]) await register(who, c);
    }
    // 66 and 70 of a hundred each: 68 over both.
    await lectures("CONT", 100, { lawyer: 66, sent: 66 });
    await lectures("TORT", 100, { lawyer: 70, sent: 70 });
    ask = (await db.attendanceCondonation.create({ data: { schoolId: id.college!, studentMembershipId: m.lawyer!, termId: id.term!, offeringId: id.CONT!, ground: "MEDICAL", note: "ZZ fever", status: "FORWARDED" }, select: { id: true } })).id;
  }, 60000);

  it("the principal cannot approve 66 in the subject with 68 over all, and is shown no Approve", async () => {
    await expect(decideCondonation(await as("principal", "PRINCIPAL"), ask, { decision: "APPROVE", note: "" })).rejects.toMatchObject({ key: "academics.refuseBelowOverall", vars: { overall: 68, needed: 70 } });
    const list = await condonationsFor({ schoolId: id.college!, role: "PRINCIPAL", membershipId: m.principal!, userId: u.principal!, timeZone: "Asia/Kolkata" } as never, "OPEN");
    const html = renderToStaticMarkup(React.createElement(CondonationList, { t: translator("en"), items: list.items, decider: "PRINCIPAL", back: "/admin/academics/condonations" }));
    expect(html).toContain("nobody at the college can excuse the shortage");
    expect([html.includes('value="APPROVE"'), html.includes('value="REFUSE"')]).toEqual([false, true]);
  });

  it("the principal's earlier approval no longer lets the form in", async () => {
    await db.attendanceCondonation.update({ where: { id: ask }, data: { status: "PRINCIPAL_APPROVED", decidedByUserId: u.principal!, decidedAt: new Date(), decisionNote: "ZZ certificate seen" } });
    expect(await rowOf("lawyer", "CONT")).toMatchObject({ percent: 66, condoned: false, eligible: false });
    await expect(submitForm(await as("lawyer", "STUDENT"), await form("lawyer", "CONT"))).rejects.toMatchObject({ key: "examCell.refuseNotEligible" });
  });

  it("the list for the Bar Council names the excused, and says which excuse no longer counts", async () => {
    const list = await excusedForCouncil(await as("admin", "ADMIN"));
    expect(list).toMatchObject({ law: true, term: { name: "ZZ Now" }, rows: [{ studentMembershipId: m.lawyer, courseCode: "CONT", percent: 66, overallPercent: 68, ground: "MEDICAL", decisionNote: "ZZ certificate seen", decidedBy: "ZZ Gap attend principal", counts: false }] });
    expect(JSON.stringify(list)).not.toContain("ZZ fever");
    const sheet = await shown(ExcusedPrintPage({ searchParams: Promise.resolve({}) }));
    expect(sheet).toContain("Law students excused a shortage of attendance");
    expect(sheet).toMatch(/ZZ Gap attend lawyer.*CONT · ZZ CONT.*66%.*68%.*Medical.*ZZ certificate seen.*no longer lets an exam form be sent.*ZZ Gap attend principal/);
    await expect(excusedForCouncil(await as("faculty", "FACULTY"))).rejects.toMatchObject({ name: "AccessError" });
  });

  it("another council's student is still the principal's to excuse below the floor", async () => {
    await person("eng");
    await seat("eng", "ENG", "A");
    await register("eng", "DSA@A");
    await lectures("DSA@A", 10, { eng: 5 });
    const low = await db.attendanceCondonation.create({ data: { schoolId: id.college!, studentMembershipId: m.eng!, termId: id.term!, offeringId: id["DSA@A"]!, ground: "MEDICAL", note: "ZZ fever", status: "FORWARDED" }, select: { id: true } });
    await decideCondonation(await as("principal", "PRINCIPAL"), low.id, { decision: "APPROVE", note: "" });
    expect(await rowOf("eng", "DSA@A")).toMatchObject({ percent: 50, condoned: true, eligible: true });
  });

  it("moot courts and training days are added one by one, marked like a lecture and counted with them", async () => {
    const ctx = await as("faculty", "FACULTY");
    const res = await lecturesPost(post("/api/v1/academics/lectures", { offeringId: id.CONT, dateKey: TODAY, startMinute: 1000, endMinute: 1060, classKind: "MOOT_COURT" }));
    expect(res.status).toBe(200);
    const moot = ((await res.json()) as { id: string }).id;
    const sheet = await lectureSheet(ctx, moot);
    // An installed phone reads a tutorial; one that knows the word reads the moot court.
    expect(lectureRowSchema.parse(sheet.lecture)).toMatchObject({ kind: "TUTORIAL", classKind: "MOOT_COURT" });
    await markLecture(ctx, moot, { clientId: `zz-moot-${STAMP}`, entries: [{ studentMembershipId: m.lawyer!, status: "PRESENT" }] });
    expect(await rowOf("lawyer", "CONT")).toMatchObject({ held: 101, attended: 67 });
    // The same form sent twice adds one class.
    await expect(addSingleClass(ctx, { offeringId: id.CONT!, dateKey: TODAY, startMinute: 1000, endMinute: 1060, classKind: "MOOT_COURT" })).rejects.toMatchObject({ key: "academics.refuseSingleOverlap" });
    await expect(addSingleClass(ctx, { offeringId: id["DSA@A"]!, dateKey: TODAY, startMinute: 1000, endMinute: 1060, classKind: "MOOT_COURT" })).rejects.toMatchObject({ key: "academics.refuseSingleNotLaw" });
    await expect(addSingleClass(ctx, { offeringId: id.CONT!, dateKey: day(90), startMinute: 1000, endMinute: 1060, classKind: "TRAINING_DAY" })).rejects.toMatchObject({ key: "academics.refuseSingleOutsideTerm" });
    await expect(addSingleClass(await as("standin", "FACULTY"), { offeringId: id.CONT!, dateKey: TODAY, startMinute: 700, endMinute: 760, classKind: "TRAINING_DAY" })).rejects.toMatchObject({ key: "academics.refuseNotYours" });
    expect(await singleClassesOf(await as("faculty", "FACULTY"), id.CONT!)).toMatchObject({ law: true, canAdd: true, items: expect.arrayContaining([expect.objectContaining({ lectureId: moot, marked: 1, added: true })]) });
    const offering = await shown(OfferingPage({ params: Promise.resolve({ offeringId: id.CONT! }), searchParams: Promise.resolve({ tab: "attendance" }) }));
    expect(offering).toContain("The Bar Council counts these with the lectures.");
    expect(offering).toMatch(/Moot court \S.*1 of 2.*Take off the register/);
    expect(await shown(OfferingPage({ params: Promise.resolve({ offeringId: id["DSA@A"]! }), searchParams: Promise.resolve({ tab: "attendance" }) }))).not.toContain("Bar Council");
    // Taken off, it counts no more; a lecture of the timetable cannot be. A form being sent at that moment sees the change (submitForm).
    const before = await marksRead(db as never, m.lawyer!, id.term!);
    expect(await removeSingleClass(await as("faculty", "FACULTY"), moot)).toEqual({ changed: true });
    expect(await marksRead(db as never, m.lawyer!, id.term!)).not.toBe(before);
    expect(await rowOf("lawyer", "CONT")).toMatchObject({ held: 100, attended: 66 });
    const lecture = await db.lecture.findFirstOrThrow({ where: { offeringId: id.CONT!, kind: "LECTURE" }, select: { id: true } });
    // An hour of the timetable carries its slot; any class without one was added by hand, and may go (29 December 2026).
    await db.lecture.update({ where: { id: lecture.id }, data: { slotId: "zz-hour" } });
    await expect(removeSingleClass(await as("faculty", "FACULTY"), lecture.id)).rejects.toMatchObject({ key: "academics.refuseNotSingle" });
  });

  it("ten moot courts attended take the student over the rule, and the head may then approve", async () => {
    for (const c of ["CONT", "TORT"]) await lectures(c, 10, { lawyer: 10 }, -40, "MOOT_COURT");
    // 76 and 80 of 110 are 69 and 73, 71 over both; every one of them must count for the approval to pass.
    await db.attendanceCondonation.update({ where: { id: ask }, data: { status: "ASKED", decidedAt: null, decidedByUserId: null } });
    expect(await decideCondonation(await as("hodLAW", "HOD"), ask, { decision: "APPROVE", note: "" })).toMatchObject({ status: "HOD_APPROVED", council: { met: true } });
    expect(await rowOf("lawyer", "CONT")).toMatchObject({ held: 110, attended: 76, condoned: true, eligible: true });
    expect((await excusedForCouncil(await as("principal", "PRINCIPAL"))).rows).toMatchObject([{ decidedBy: "ZZ Gap attend hodLAW", counts: true }]);
  });

  it("a moot court on a day does not keep that day's timetabled lecture off the register", async () => {
    const past = day(-3);
    const period = await db.timetablePeriod.create({ data: { schoolId: id.college!, name: "ZZ Late", startMinute: 1080, endMinute: 1130, position: 90 }, select: { id: true } });
    await course("LAW", "EVID");
    await offer("EVID");
    await db.offeringSlot.create({ data: { schoolId: id.college!, offeringId: id.EVID!, weekday: weekdayOfKey(past), periodId: period.id, kind: "LECTURE" } });
    await addSingleClass(await as("faculty", "FACULTY"), { offeringId: id.EVID!, dateKey: past, startMinute: 600, endMinute: 660, classKind: "MOOT_COURT" });
    await ensureLecturesForDay(id.college!, past);
    expect((await db.lecture.findMany({ where: { offeringId: id.EVID!, dateKey: past }, orderBy: { startMinute: "asc" }, select: { kind: true } })).map((l) => l.kind)).toEqual(["MOOT_COURT", "LECTURE"]);
    const rows = (await lecturesFor({ schoolId: id.college!, role: "FACULTY", membershipId: m.faculty!, userId: u.faculty!, timeZone: "Asia/Kolkata" } as never, past)).lectures.filter((l) => l.offeringId === id.EVID);
    expect(rows.map((l) => [l.kind, l.classKind])).toEqual([["TUTORIAL", "MOOT_COURT"], ["LECTURE", undefined]]);
  });

  it("a marked class stays once a student in it has sent the form", async () => {
    const [lecture] = await lectures("TORT", 1, { sent: 1 }, 0, "TRAINING_DAY");
    const sent = await form("sent", "TORT");
    await db.examForm.update({ where: { id: sent }, data: { status: "SUBMITTED", submittedAt: new Date() } });
    await expect(removeSingleClass(await as("faculty", "FACULTY"), lecture!)).rejects.toMatchObject({ key: "academics.refuseSingleFormSent" });
    expect(await db.lecture.findUniqueOrThrow({ where: { id: lecture! }, select: { cancelledAt: true } })).toEqual({ cancelledAt: null });
  });
});

describe("ATTEND-3 and ATTEND-4: a student's own hours, and today as it is held", () => {
  const student = (who: string) => ({ schoolId: id.college!, userId: u[who]!, membershipId: m[who]!, timeZone: "Asia/Kolkata" });
  const grid = async (who: string) => (await timetableFor({ ...student(who), role: "STUDENT" } as never, {})).cells.map((c) => c.labBatchName ?? c.kind).sort();
  beforeAll(async () => {
    await course("ENG", "CHEM");
    await division("ENG", "L");
    await offer("CHEM", "L");
    const weekday = weekdayOfKey(TODAY);
    const periods = await Promise.all([[540, "P1"], [600, "P2"], [660, "P3"]].map(([at, name], i) => db.timetablePeriod.create({ data: { schoolId: id.college!, name: `ZZ ${name}`, startMinute: Number(at), endMinute: Number(at) + 50, position: i + 1 }, select: { id: true } })));
    for (const name of ["B1", "B2"]) id[name] = (await db.labBatch.create({ data: { schoolId: id.college!, divisionId: id.L!, name }, select: { id: true } })).id;
    const slot = (i: number, more: Record<string, unknown>) => db.offeringSlot.create({ data: { schoolId: id.college!, offeringId: id["CHEM@L"]!, weekday, periodId: periods[i]!.id, ...more }, select: { id: true } }).then((s) => s.id);
    id.theory = await slot(0, { kind: "LECTURE" });
    id.lab1 = await slot(1, { kind: "LAB", labBatchId: id.B1 });
    id.lab2 = await slot(2, { kind: "LAB", labBatchId: id.B2 });
    for (const who of ["one", "none"]) {
      await person(who);
      await seat(who, "ENG", "L");
      await register(who, "CHEM@L");
    }
    // In batch B2 until yesterday, in B1 since today.
    await db.labBatchMember.create({ data: { schoolId: id.college!, batchId: id.B2!, divisionId: id.L!, studentMembershipId: m.one!, fromKey: day(-30), untilKey: day(-1) } });
    await db.labBatchMember.create({ data: { schoolId: id.college!, batchId: id.B1!, divisionId: id.L!, studentMembershipId: m.one!, fromKey: TODAY } });
  }, 60000);

  it("a batch's practical is shown to its members alone; a student in no batch sees each, by name", async () => {
    expect(await grid("one")).toEqual(["B1", "LECTURE"]);
    expect(await grid("none")).toEqual(["B1", "B2", "LECTURE"]);
    expect((await collegeDay(student("one"))).college.lectures.map((l) => l.labBatchName ?? l.kind)).toEqual(["LECTURE", "B1"]);
    // The office's grid of the division keeps every batch.
    expect((await timetableFor({ ...student("one"), role: "ADMIN" } as never, { divisionId: id.L })).cells).toHaveLength(3);
  });

  it("the phone's week reads the batch of each day", async () => {
    const week = async (weekOf: string) => (await collegeWeekGrid(student("one"), { weekOf, todayKey: TODAY })).grid.slots.map((s) => ("batchName" in s ? s.batchName : null)).filter(Boolean);
    expect([await week(day(-7)), await week(TODAY)]).toEqual([["B2"], ["B1"]]);
  });

  it("My academics lists today without the cancelled lecture and with who stands in", async () => {
    await ensureLecturesForDay(id.college!, TODAY, [id["CHEM@L"]!]);
    await db.lecture.updateMany({ where: { slotId: id.theory! }, data: { cancelledAt: new Date() } });
    await db.lecture.updateMany({ where: { slotId: id.lab1! }, data: { substituteMembershipId: m.standin! } });
    const ctx = await as("one", "STUDENT");
    expect((await studentAcademics(ctx)).today.map((l) => [l.labBatchName, l.facultyName])).toEqual([["B1", "ZZ Gap attend standin"]]);
    expect(((await (await mineGet()).json()) as { today: unknown[] }).today).toHaveLength(1);
  });

  it("and lists nothing on a holiday", async () => {
    await db.holiday.create({ data: { schoolId: id.college!, name: "ZZ Founder's day", startDateKey: TODAY, endDateKey: TODAY } });
    const a = await studentAcademics(await as("one", "STUDENT"));
    expect(a.today).toEqual([]);
    // The week's grid is the term's, and stays.
    expect(a.week.cells).toHaveLength(2);
  });
});

describe("ATTEND-5: practice teaching of an earlier course", () => {
  it("a B.Ed. graduate's twenty weeks do not meet the M.Ed.'s figure", async () => {
    await programme("BED", "NCTE", 80, { level: "UG", years: 2, stream: "EDUCATION" });
    await programme("MED", "NCTE", 80, { level: "PG", years: 2, stream: "EDUCATION" });
    for (const who of ["grad", "bed", "kept"]) await person(who);
    const place = await db.practiceSchool.create({ data: { schoolId: id.college!, name: `ZZ Gap attend practice ${STAMP}` }, select: { id: true } });
    const posting = (who: string, fromKey: string, toKey: string) => db.teachingPracticePosting.create({ data: { schoolId: id.college!, studentMembershipId: m[who]!, practiceSchoolId: place.id, fromKey, toKey, lessonsPlanned: 10 } });
    // The graduate: B.Ed. of 2022, twenty-one weeks in 2023; the same account on the M.Ed. since 2024, final year 2025-26, none served.
    await seat("grad", "MED", null, 2024);
    await posting("grad", "2023-07-01", "2023-11-24");
    // Another, who has served the M.Ed.'s own four weeks as well.
    await seat("kept", "MED", null, 2024);
    await posting("kept", "2023-07-01", "2023-11-24");
    await posting("kept", "2025-01-06", "2025-02-02");
    // A B.Ed. student of the same final year keeps the weeks of both years of the course.
    await seat("bed", "BED", null, 2024);
    await posting("bed", "2025-01-06", "2025-02-02");
    await posting("bed", "2025-07-01", "2025-10-20");
    const s = await teachingPracticeSummary(id.college!, 2025, new Date("2026-06-15T06:00:00Z"));
    const of = (who: string) => s.perStudent.find((p) => p.studentMembershipId === m[who]);
    expect(of("grad")).toMatchObject({ meets: false });
    expect(of("bed")).toMatchObject({ meets: true });
    expect(of("kept")).toMatchObject({ meets: true });
  });
});
