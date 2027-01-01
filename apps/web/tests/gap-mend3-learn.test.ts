/**
 * MENDS TO A STUDENT'S COURSES, TRACKS, POINTS AND MARKS (29 December 2026).
 *
 *   degree1  a core course opened out of its own semester could be taken for a minor or honours, and left the degree
 *   degree2  a core course passed already was asked again, and staying away from its second paper took the pass back
 *   degree3  a save dropped a course that the college had closed, or a class of another division, without a word
 *   life3    a change of branch began the activity points again, though they stood on the transcript before
 *   life4    a guide's places counted a research student who had moved to another programme
 *   life5    a leaving undone put a guide over the most students they may have
 *   and      marks refused for "that student" named nobody; the list did not say that a guide had left
 *
 * A scratch ZZ college for each part, removed by its own id. The clock stands at noon of Tuesday 20 October 2026.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActiveContext } from "@/lib/session";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (original) => ({ ...(await original<object>()), redirect: (to: string) => { throw new Error(`WENT ${to}`); }, usePathname: () => "/", useRouter: () => ({ push: () => undefined, refresh: () => undefined }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/i18n", async (original) => ({ ...(await original<object>()), useT: () => translator("en"), useLocale: () => "en" }));
vi.mock("@/lib/i18n/server", async (original) => ({ ...(await original<object>()), getT: async () => translator("en"), getLocale: async () => "en" }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));
vi.mock("@/lib/session", async (original) => ({ ...(await original<object>()), getSession: async () => who.ctx }));
vi.mock("@/components/ui/toast", async (original) => ({ ...(await original<object>()), useToast: () => ({ toast: () => undefined }) }));

import { registrationViewSchema, tracksSchema, type RegistrationView } from "@edulink/contracts";
import { RegistrationForm } from "@/components/academics/registration-form";
import { saveSeat } from "@/lib/academics";
import { saveInternalMarks } from "@/lib/academics-assessment";
import { notRegistered, registrationView, saveRegistration, withdrawCourse } from "@/lib/academics-registration";
import { listTracks, saveTrack, setTrackCourse, trackDesk } from "@/lib/academics-tracks";
import { myPoints, pointClaims, pointsForPaper, pointTotals } from "@/lib/activity-points";
import { generateForms } from "@/lib/exam-cell";
import { programmeCompletion } from "@/lib/exam-cell-after";
import { publishRun, runResults } from "@/lib/exam-cell-marks";
import { translator } from "@/lib/i18n/dictionary";
import { recordDeparture, undoDeparture } from "@/lib/school-record";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

vi.stubGlobal("React", React);
const say = translator("en");
const HTML = (x: unknown) => renderToStaticMarkup(x as React.ReactElement).replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
const form = (view: RegistrationView) => HTML(React.createElement(RegistrationForm, { t: say, view, action: async () => undefined as never, withdraw: async () => undefined as never }));

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T06:30:00Z"));
});
afterAll(async () => {
  vi.useRealTimers();
  await db.$disconnect();
});

/** The office of a college, and a second programme with a scheme of its own. */
async function office(h: College): Promise<ActiveContext> {
  const id = (await db.membership.create({ data: { userId: h.user.ctrl2!, schoolId: h.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  return { ...h.ctx("ctrl2"), membershipId: id, role: "ADMIN" as never };
}
async function second(h: College, more: object = {}): Promise<{ programmeId: string; schemeId: string }> {
  const { departmentId } = await db.programme.findUniqueOrThrow({ where: { id: h.programmeId }, select: { departmentId: true } });
  const programmeId = (await db.programme.create({ data: { schoolId: h.id, departmentId, code: `ZCQ${h.suffix}`, name: "ZZ Second programme", level: "UG", durationYears: 3, regulator: "UGC", attendanceThreshold: 75, ...more }, select: { id: true } })).id;
  const { passingRules } = await db.scheme.findUniqueOrThrow({ where: { id: h.schemeId }, select: { passingRules: true } });
  return { programmeId, schemeId: (await db.scheme.create({ data: { schoolId: h.id, programmeId, name: "ZZ Second scheme", effectiveYear: 2024, passingRules }, select: { id: true } })).id };
}
const rules = async (h: College, over: object) => {
  const { passingRules } = await db.scheme.findUniqueOrThrow({ where: { id: h.schemeId }, select: { passingRules: true } });
  await db.scheme.update({ where: { id: h.schemeId }, data: { passingRules: JSON.stringify({ ...JSON.parse(passingRules), ...over }) } });
};
const course = async (h: College, name: string, over: Record<string, unknown> = {}) => {
  const id = (await db.course.create({ data: { schoolId: h.id, schemeId: h.schemeId, code: `ZX${name.toUpperCase()}${h.suffix}`, name: `ZZ ${name}`, semester: 1, creditsL: 2, ...over }, select: { id: true } })).id;
  return { id, offering: (await db.courseOffering.create({ data: { schoolId: h.id, termId: h.term, courseId: id }, select: { id: true } })).id };
};
const anyone = JSON.stringify({ programmeIds: [], years: [], seats: null });
const regOf = (h: College, student: string, offeringId: string) => db.courseRegistration.findUnique({ where: { offeringId_studentMembershipId: { offeringId, studentMembershipId: student } } });
const put = (h: College, student: string, offeringId: string, kind = "CORE") => db.courseRegistration.create({ data: { schoolId: h.id, studentMembershipId: student, offeringId, termId: h.term, kind } });

describe("the registration", () => {
  let h: College;
  let admin: ActiveContext;
  let q: { programmeId: string; schemeId: string };
  let early: string;
  const s = (n: number) => h.students[n - 1]!;
  const me = (n: number) => h.ctx(`s${n}`);
  const view = async (n: number) => registrationViewSchema.parse(await registrationView(me(n), { termId: h.term }));
  const row = (v: RegistrationView, id: string) => v.offerings.find((o) => o.offeringId === id);

  beforeAll(async () => {
    h = await makeCollege("Mend3Learn", { autonomous: true, students: 12, totalCredits: 7 });
    admin = await office(h);
    q = await second(h);
    await db.course.update({ where: { id: h.c2 }, data: { kind: "ELECTIVE" } });
    await db.academicTerm.update({ where: { id: h.term }, data: { registrationClosesOn: "2026-10-31" } });
    // An earlier term in which some passed the core course of the semester: two by itself, one under its code in the second scheme.
    early = (await db.academicTerm.create({ data: { schoolId: h.id, name: "ZZ Earlier term", academicYear: "2025-26", startsOn: "2026-01-01", endsOn: "2026-05-31", registrationOpensOn: "2026-01-01", registrationClosesOn: "2026-01-15" }, select: { id: true } })).id;
    const { code } = await db.course.findUniqueOrThrow({ where: { id: h.c1 }, select: { code: true } });
    const twin = (await db.course.create({ data: { schoolId: h.id, schemeId: q.schemeId, code, name: "ZZ Mechanics", semester: 1, creditsL: 3 }, select: { id: true } })).id;
    for (const [name, courseId, students] of [["ZZ Early", h.c1, [s(3), s(5), s(7), s(8)]], ["ZZ Early two", twin, [s(4), s(11)]]] as const) {
      const session = await h.session(name, { termId: early, students: [...students], courses: [{ courseId, kind: "REGULAR" }] });
      await db.internalLock.create({ data: { schoolId: h.id, offeringId: (await db.courseOffering.create({ data: { schoolId: h.id, termId: early, courseId }, select: { id: true } })).id, termId: early, outOf: 30, totalsJson: JSON.stringify(students.map((studentMembershipId) => ({ studentMembershipId, totalHundredths: 2000 }))), lockedByUserId: h.user.ctrl! } });
      for (const x of students) await h.mark(session, courseId, x, 50_000);
      await publishRun(h.ctx("ctrl"), session, (await runResults(h.ctx("ctrl"), session)).id!);
    }
  }, 180_000);
  afterAll(async () => {
    if (h) await h.drop();
  }, 120_000);

  it("degree1: a core course of the programme, opened out of its semester, is taken for no minor, by the student or by the office for them; the research year may have it", async () => {
    const core = await course(h, "Core3", { semester: 3 });
    await db.courseOffering.update({ where: { id: core.offering }, data: { openToJson: anyone } });
    const minor = await saveTrack(admin, { studentMembershipId: s(1), kind: "MINOR", name: "ZZ Minor", fromSemester: 1, creditsTenths: 40 });
    const asked = { termId: h.term, offeringIds: [h.o2, core.offering], forTracks: [{ offeringId: core.offering, trackId: minor.id }] };
    expect(await refusalOf(saveRegistration(me(1), asked))).toMatchObject({ key: "academics.refuseTrackCore", status: 422 });
    expect(await refusalOf(saveRegistration(admin, { ...asked, studentMembershipId: s(1) }))).toMatchObject({ key: "academics.refuseTrackCore" });
    // The elective beside it is still theirs to choose for the minor, and the page offers the choice there alone.
    await saveRegistration(me(1), { ...asked, forTracks: [{ offeringId: h.o2, trackId: minor.id }] });
    const v = await view(1);
    expect(row(v, h.o2)!.trackId).toBe(minor.id);
    expect(row(v, core.offering)).toMatchObject({ chosen: true, kind: "CORE", required: false });
    expect(form(v)).toContain(`name="track-${h.o2}"`);
    expect(form(v)).not.toContain(`name="track-${core.offering}"`);
    // The project of honours with research is the degree's own fourth year: the one that may.
    const guide = (await db.membership.create({ data: { userId: h.user.dual!, schoolId: h.id, role: "FACULTY", status: "ACTIVE" }, select: { id: true } })).id;
    const research = (await db.studentTrack.create({ data: { schoolId: h.id, studentMembershipId: s(2), programmeId: h.programmeId, kind: "HONOURS_RESEARCH", name: "ZZ Research", fromSemester: 1, creditsTenths: 120, guideMembershipId: guide, createdByUserId: h.user.ctrl2! }, select: { id: true } })).id;
    expect(form(await view(2))).toContain(`name="track-${core.offering}"`);
    await saveRegistration(me(2), { ...asked, forTracks: [{ offeringId: core.offering, trackId: research }] });
    expect((await regOf(h, s(2), core.offering))!.trackId).toBe(research);
  });

  it("degree1: an open course that is a core one of the programme the student has moved to is not put to a minor by the office", async () => {
    const theirs = await course(h, "Moved", { schemeId: q.schemeId, semester: 3 });
    const reg = await put(h, s(12), theirs.offering, "OPEN");
    await db.studentProgramme.update({ where: { studentMembershipId: s(12) }, data: q });
    const track = (await db.studentTrack.create({ data: { schoolId: h.id, studentMembershipId: s(12), programmeId: q.programmeId, kind: "MINOR", name: "ZZ Minor", fromSemester: 1, creditsTenths: 40, createdByUserId: h.user.ctrl2! }, select: { id: true } })).id;
    expect((await trackDesk(admin, s(12)))!.courses.find((x) => x.registrationId === reg.id)).toMatchObject({ core: true });
    expect(await refusalOf(setTrackCourse(admin, { registrationId: reg.id, trackId: track }))).toMatchObject({ key: "academics.refuseTrackCore" });
  });

  it("degree2: a core course passed already, by itself or by its code, is not asked, not listed and not registered, and the page says it is passed", async () => {
    await rules(h, { minTermCredits: 7 });
    const { code } = await db.course.findUniqueOrThrow({ where: { id: h.c1 }, select: { code: true } });
    for (const n of [3, 4]) {
      const v = await view(n);
      expect(row(v, h.o1), `student ${n}`).toBeUndefined();
      // Seven are asked of the term; the three passed are not asked again.
      expect(v).toMatchObject({ passedAlready: [{ courseCode: code, courseName: "ZZ Mechanics" }], minCredits: 4 });
      expect(form(v)).toContain(say("academics.passedAlready", { courses: `${code} ZZ Mechanics` }));
      // An app that was open all the while still sends it.
      await saveRegistration(me(n), { termId: h.term, offeringIds: [h.o1, h.o2] });
      expect(await regOf(h, s(n), h.o1), `student ${n}`).toBeNull();
      expect((await regOf(h, s(n), h.o2))!.status).toBe("REGISTERED");
    }
    // Asked of everybody else as before.
    expect(await view(6)).toMatchObject({ minCredits: 7 });
    expect(row(await view(6), h.o1)).toMatchObject({ required: true });
    await rules(h, { minTermCredits: 0 });
  });

  it("degree2: one registered on again before this was so stays until the student leaves it, on the form or as a course given up", async () => {
    await put(h, s(5), h.o1);
    const v = await view(5);
    expect(row(v, h.o1)).toMatchObject({ chosen: true, required: false, passed: true });
    expect(form(v)).toContain(say("academics.passedMayLeave"));
    await saveRegistration(me(5), { termId: h.term, offeringIds: [h.o2] });
    expect((await regOf(h, s(5), h.o1))!.status).toBe("DROPPED");
    // After registration has closed.
    await put(h, s(8), h.o1);
    const lock = await db.internalLock.findUniqueOrThrow({ where: { offeringId: h.o1 } });
    await db.internalLock.delete({ where: { offeringId: h.o1 } });
    await db.academicTerm.update({ where: { id: h.term }, data: { registrationClosesOn: "2026-07-15", withdrawBy: "2026-10-31" } });
    await withdrawCourse(me(8), { offeringId: h.o1 });
    expect((await regOf(h, s(8), h.o1))!.status).toBe("DROPPED");
    await db.academicTerm.update({ where: { id: h.term }, data: { registrationClosesOn: "2026-10-31", withdrawBy: null } });
    await db.internalLock.create({ data: lock });
  });

  it("degree2: the examination form has no paper of a course already passed, and a draft that had one lets it go", async () => {
    await put(h, s(7), h.o1);
    await put(h, s(7), h.o2, "ELECTIVE");
    await put(h, s(9), h.o1);
    const session = (await db.examSession.create({ data: { schoolId: h.id, name: "ZZ Winter", kind: "REGULAR", termId: h.term, status: "FORMS" }, select: { id: true } })).id;
    await db.examForm.create({ data: { schoolId: h.id, sessionId: session, studentMembershipId: s(7), coursesJson: JSON.stringify([{ courseId: h.c1, kind: "REGULAR" }, { courseId: h.c2, kind: "REGULAR" }]), eligibilityJson: "{}", status: "DRAFT" } });
    await generateForms(h.ctx("ctrl"), session);
    const papers = async (n: number) => (JSON.parse((await db.examForm.findUniqueOrThrow({ where: { sessionId_studentMembershipId: { sessionId: session, studentMembershipId: s(n) } } })).coursesJson) as { courseId: string }[]).map((x) => x.courseId);
    expect(await papers(7)).toEqual([h.c2]);
    expect(await papers(9)).toEqual([h.c1]);
  });

  it("degree2: a programme finished by its courses takes a core course passed under its code, and a student with nothing left to take is not waited for", async () => {
    // Everything of the first scheme but its first course set aside: that is the whole of the programme here.
    const others = (await db.course.findMany({ where: { schemeId: h.schemeId, kind: "CORE", id: { not: h.c1 } }, select: { id: true } })).map((x) => x.id);
    await db.course.updateMany({ where: { id: { in: others } }, data: { kind: "ELECTIVE" } });
    await db.courseRegistration.deleteMany({ where: { schoolId: h.id, studentMembershipId: s(4) } });
    await rules(h, { finishBy: "COURSES" });
    expect(await programmeCompletion(h.id, s(4))).toMatchObject({ finished: true, courses: { passed: 1, needed: 1 } });
    await rules(h, { finishBy: undefined });
    await db.course.updateMany({ where: { id: { in: others } }, data: { kind: "CORE" } });
    const offered = await db.courseOffering.findMany({ where: { termId: h.term, course: { schemeId: h.schemeId, semester: 1 }, courseId: { not: h.c1 } }, select: { id: true } });
    await db.courseOffering.updateMany({ where: { id: { in: offered.map((o) => o.id) } }, data: { termId: early } });
    const ids = (await notRegistered(admin, { termId: h.term })).items.map((x) => x.studentMembershipId);
    await db.courseOffering.updateMany({ where: { id: { in: offered.map((o) => o.id) } }, data: { termId: h.term } });
    expect(ids).toContain(s(10));
    expect(ids).not.toContain(s(4));
  });

  it("degree3: a course the college has closed since, and a class of another division, stay the student's when the rest is saved", async () => {
    const open = await course(h, "Closed", { semester: 5, kind: "OPEN" });
    await db.courseOffering.update({ where: { id: open.offering }, data: { openToJson: anyone } });
    const klass = await db.class.create({ data: { schoolId: h.id, name: "ZZ B", joinCode: `ZB${h.suffix}` }, select: { id: true } });
    const division = (await db.division.create({ data: { schoolId: h.id, classId: klass.id, programmeId: h.programmeId, yearOfStudy: 1, academicYear: "2026-27" }, select: { id: true } })).id;
    const theirs = await course(h, "DivisionB", { kind: "ELECTIVE" });
    await db.courseOffering.update({ where: { id: theirs.offering }, data: { divisionId: division } });
    await saveRegistration(me(6), { termId: h.term, offeringIds: [h.o2, open.offering] });
    await put(h, s(6), theirs.offering, "ELECTIVE");
    await db.courseOffering.update({ where: { id: open.offering }, data: { openToJson: null } });
    const v = await view(6);
    expect(row(v, open.offering)).toMatchObject({ chosen: true });
    expect(row(v, theirs.offering)).toMatchObject({ chosen: true });
    // The elective given up on the page, the others as they were ticked.
    await saveRegistration(me(6), { termId: h.term, offeringIds: v.offerings.filter((o) => o.chosen && o.offeringId !== h.o2).map((o) => o.offeringId) });
    expect((await regOf(h, s(6), h.o2))!.status).toBe("DROPPED");
    for (const id of [open.offering, theirs.offering, h.o1]) expect((await regOf(h, s(6), id))!.status).toBe("REGISTERED");
  });

  it("degree1: a core course of another programme, taken for the minor and barred for attendance, is attended again for the minor", async () => {
    const theirs = await course(h, "Theirs", { schemeId: q.schemeId, semester: 3 });
    const minor = await saveTrack(admin, { studentMembershipId: s(2), kind: "MINOR", name: "ZZ Minor", fromSemester: 1, creditsTenths: 40 });
    const before = (await db.courseOffering.create({ data: { schoolId: h.id, termId: early, courseId: theirs.id }, select: { id: true } })).id;
    await db.courseRegistration.create({ data: { schoolId: h.id, studentMembershipId: s(2), offeringId: before, termId: early, kind: "OPEN", trackId: minor.id } });
    const barred = (await db.examSession.create({ data: { schoolId: h.id, name: "ZZ Barred", kind: "REGULAR", termId: early, status: "PUBLISHED" }, select: { id: true } })).id;
    await db.examForm.create({ data: { schoolId: h.id, sessionId: barred, studentMembershipId: s(2), coursesJson: JSON.stringify([{ courseId: theirs.id, kind: "REGULAR", mark: "BARRED" }]), eligibilityJson: "{}", status: "APPROVED" } });
    await db.backlog.create({ data: { schoolId: h.id, studentMembershipId: s(2), courseId: theirs.id, firstFailedSessionId: barred, firstFailedAt: new Date("2026-06-10T06:30:00Z"), attempts: 0, lastSessionId: barred } });
    const v = await view(2);
    expect(row(v, theirs.offering)).toMatchObject({ again: true, kind: "OPEN", trackId: minor.id });
    expect(form(v)).toContain(`name="track-${theirs.offering}"`);
    await saveRegistration(me(2), { termId: h.term, offeringIds: [h.o2, theirs.offering], forTracks: [{ offeringId: theirs.offering, trackId: minor.id }] });
    expect(await regOf(h, s(2), theirs.offering)).toMatchObject({ status: "REGISTERED", trackId: minor.id });
    // And where nothing is said of tracks, it stays the minor's.
    await db.courseRegistration.delete({ where: { offeringId_studentMembershipId: { offeringId: theirs.offering, studentMembershipId: s(2) } } });
    await saveRegistration(me(2), { termId: h.term, offeringIds: [h.o2, theirs.offering] });
    expect(await regOf(h, s(2), theirs.offering)).toMatchObject({ trackId: minor.id });
  });

  it("degree2: a course passed under its code and left off the form is no missed paper: the result opens no old one", async () => {
    // Registered before the pass was out, so still on it.
    await put(h, s(11), h.o1);
    await put(h, s(11), h.o2, "ELECTIVE");
    await put(h, s(10), h.o1);
    const session = await h.session("ZZ Sat", { students: [s(10)], courses: [{ courseId: h.c1, kind: "REGULAR" }] });
    await db.examForm.create({ data: { schoolId: h.id, sessionId: session, studentMembershipId: s(11), coursesJson: JSON.stringify([{ courseId: h.c2, kind: "REGULAR" }]), eligibilityJson: "{}", eligible: true, noDues: true, status: "APPROVED", submittedAt: new Date() } });
    await h.mark(session, h.c1, s(10), 50_000);
    await h.mark(session, h.c2, s(11), 50_000);
    const run = (await runResults(h.ctx("ctrl"), session)).id!;
    await publishRun(h.ctx("ctrl"), session, run);
    expect(await db.backlog.count({ where: { studentMembershipId: s(11) } })).toBe(0);
    expect(await db.termResult.findFirst({ where: { runId: run, studentMembershipId: s(11) }, select: { status: true } })).toEqual({ status: "PASS" });
  });

  it("degree2: a student who has passed all the semester's courses is not told that none has been offered", async () => {
    const offered = await db.courseOffering.findMany({ where: { termId: h.term, course: { schemeId: h.schemeId, semester: 1 }, courseId: { not: h.c1 } }, select: { id: true } });
    const opened = await db.courseOffering.findMany({ where: { termId: h.term, openToJson: { not: null } }, select: { id: true, openToJson: true } });
    await db.courseRegistration.deleteMany({ where: { schoolId: h.id, studentMembershipId: s(4) } });
    await db.courseOffering.updateMany({ where: { id: { in: offered.map((o) => o.id) } }, data: { termId: early } });
    await db.courseOffering.updateMany({ where: { id: { in: opened.map((o) => o.id) } }, data: { openToJson: null } });
    const v = await view(4);
    await db.courseOffering.updateMany({ where: { id: { in: offered.map((o) => o.id) } }, data: { termId: h.term } });
    for (const o of opened) await db.courseOffering.update({ where: { id: o.id }, data: { openToJson: o.openToJson } });
    expect(v).toMatchObject({ offerings: [], minCredits: 0 });
    expect(v.passedAlready).toHaveLength(1);
    expect(form(v)).not.toContain(say("academics.noOfferingsBody"));
    // One still registered on is said to be theirs to leave only while they can.
    const passed = { ...(await view(6)).offerings[0]!, chosen: true, required: false, passed: true };
    expect(form({ ...v, open: true, offerings: [passed] })).toContain(say("academics.passedMayLeave"));
    expect(form({ ...v, open: false, offerings: [passed] })).not.toContain(say("academics.passedMayLeave"));
    expect(form({ ...v, open: false, offerings: [{ ...passed, mayWithdraw: true }] })).toContain(say("academics.passedMayLeave"));
  });
});

describe("activity points after a change of branch (life3)", () => {
  let h: College;
  let admin: ActiveContext;
  let q: { programmeId: string; schemeId: string };
  const s = (n: number) => h.students[n - 1]!;
  const claim = (n: number, title: string, status: string, given: number | null) => db.activityPoint.create({ data: { schoolId: h.id, studentMembershipId: s(n), programmeId: h.programmeId, kind: "WATER", title, onDay: "2026-08-10", hours: 40, asked: 20, given, status } as never, select: { id: true } });

  beforeAll(async () => {
    h = await makeCollege("Mend3Points", { autonomous: true, students: 3 });
    admin = await office(h);
    await db.programme.update({ where: { id: h.programmeId }, data: { regulator: "AICTE", stream: "ENGINEERING" } });
    q = await second(h, { regulator: "AICTE", stream: "ENGINEERING" });
    await claim(1, "ZZ Tank", "APPROVED", 20);
    await claim(1, "ZZ Well", "CLAIMED", null);
    await claim(2, "ZZ Pond", "CLAIMED", null);
    // The first moves to the second engineering programme, the second to one the council asks no points of.
    await db.studentProgramme.update({ where: { studentMembershipId: s(1) }, data: { ...q, entryKind: "FIRST_YEAR", entryYearOfStudy: 1 } });
    const none = (await db.programme.create({ data: { schoolId: h.id, departmentId: (await db.programme.findUniqueOrThrow({ where: { id: h.programmeId } })).departmentId, code: `ZCR${h.suffix}`, name: "ZZ Arts", level: "UG", durationYears: 3, regulator: "UGC", attendanceThreshold: 75 }, select: { id: true } })).id;
    await db.studentProgramme.update({ where: { studentMembershipId: s(2) }, data: { programmeId: none } });
  }, 120_000);
  afterAll(async () => {
    if (h) await h.drop();
  }, 120_000);

  it("the student's page, the office's totals, the transcript and the list of claims that wait say one thing", async () => {
    const mine = await myPoints(h.ctx("s1"));
    expect(mine).toMatchObject({ applies: true, total: 20, target: 100, waiting: 1 });
    expect(mine.items.map((x) => x.title).sort()).toEqual(["ZZ Tank", "ZZ Well"]);
    expect(await pointsForPaper(h.id, s(1))).toEqual({ total: 20, target: 100 });
    const totals = await pointTotals(admin);
    expect(totals.items.find((r) => r.studentMembershipId === s(1))).toMatchObject({ total: 20 });
    // The second student's page shows no claim, so none of theirs waits for the office.
    expect(await myPoints(h.ctx("s2"))).toMatchObject({ applies: false });
    const waits = await pointClaims(admin, {});
    expect(waits.items.map((x) => x.title)).toEqual(["ZZ Well"]);
    expect(waits.items[0]!.programmeCode).toBe(`ZCQ${h.suffix}`);
  });
});

describe("the guides of the research year (life4, life5)", () => {
  let h: College;
  let admin: ActiveContext;
  let q: { programmeId: string; schemeId: string };
  let guide: string;
  const s = (n: number) => h.students[n - 1]!;
  const research = async (n: number, guideMembershipId: string | null = guide) => (await db.studentTrack.create({ data: { schoolId: h.id, studentMembershipId: s(n), programmeId: h.programmeId, kind: "HONOURS_RESEARCH", name: `ZZ Research ${n}`, fromSemester: 7, creditsTenths: 120, guideMembershipId, createdByUserId: h.user.ctrl2! }, select: { id: true } })).id;
  const guideOf = async (id: string) => (await db.studentTrack.findUniqueOrThrow({ where: { id } })).guideMembershipId;
  const told = () => db.notification.findMany({ where: { userId: h.user.ctrl2!, titleKey: "academics.notifyGuideTakenTitle" } });
  const save = (n: number, id: string, guideMembershipId: string) => saveTrack(admin, { id, studentMembershipId: s(n), kind: "HONOURS_RESEARCH", name: `ZZ Research ${n}`, fromSemester: 7, creditsTenths: 120, guideMembershipId, averagePercent: 80 });
  const ids: string[] = [];

  beforeAll(async () => {
    h = await makeCollege("Mend3Guides", { autonomous: true, students: 8 });
    admin = await office(h);
    q = await second(h);
    guide = (await db.membership.create({ data: { userId: h.user.dual!, schoolId: h.id, role: "FACULTY", status: "ACTIVE" }, select: { id: true } })).id;
    await db.programme.update({ where: { id: h.programmeId }, data: { durationYears: 4 } });
    await db.membership.updateMany({ where: { id: { in: h.students } }, data: { joinedAt: new Date("2026-06-01T06:30:00Z") } });
    for (let n = 1; n <= 5; n += 1) ids.push(await research(n));
  }, 120_000);
  afterAll(async () => {
    if (h) await h.drop();
  }, 120_000);

  it("life4: a student who has moved to another programme takes no place of the guide, and the office's list says they have moved", async () => {
    const six = await research(6, null);
    expect(await refusalOf(save(6, six, guide)), "five are here").toMatchObject({ key: "academics.refuseTrackGuideFull" });
    await db.studentProgramme.update({ where: { studentMembershipId: s(5) }, data: q });
    expect((await trackDesk(admin, s(6)))!.guides.find((g) => g.id === guide)).toMatchObject({ students: 4 });
    const list = tracksSchema.parse(await listTracks(admin, {}));
    expect(list.items.find((x) => x.id === ids[4])).toMatchObject({ moved: true });
    expect(list.items.find((x) => x.id === ids[0])!.moved).toBeUndefined();
    await save(6, six, guide);
    expect(await guideOf(six)).toBe(guide);
  });

  it("life5: a student back by a leaving undone, whose place the guide has given away, stands without one, and the office is told", async () => {
    // The first leaves, the seventh takes the place, and the leaving is undone.
    expect(await recordDeparture(admin, s(1), { reason: "LEFT", leftOn: new Date("2026-10-10T06:30:00Z") })).toMatchObject({ ok: true });
    const seven = await research(7, null);
    await save(7, seven, guide);
    expect(await undoDeparture(admin, s(1))).toEqual({ ok: true, guideGone: true });
    expect(await guideOf(ids[0]!)).toBeNull();
    const notices = await told();
    expect(notices).toHaveLength(1);
    expect(notices[0]!.url).toContain(`/admin/academics/tracks?student=${s(1)}`);
    // One whose guide still has the place keeps it, and nobody is told.
    expect(await recordDeparture(admin, s(2), { reason: "LEFT", leftOn: new Date("2026-10-10T06:30:00Z") })).toMatchObject({ ok: true });
    expect(await undoDeparture(admin, s(2))).toEqual({ ok: true });
    expect(await guideOf(ids[1]!)).toBe(guide);
    expect(await told()).toHaveLength(1);
  });

  it("life5: and so does one moved back to the programme of the research year", async () => {
    const seat = await db.studentProgramme.findUniqueOrThrow({ where: { studentMembershipId: s(5) } });
    await saveSeat(admin, { studentMembershipId: s(5), programmeId: h.programmeId, schemeId: h.schemeId, entryYear: seat.entryYear, yearOfStudy: 1, semester: 1, divisionId: null, rollNumber: null, prn: null } as never);
    expect(await guideOf(ids[4]!)).toBeNull();
    expect(await told()).toHaveLength(2);
  });

  it("the office's list marks a guide who has left the college", async () => {
    expect((await listTracks(admin, {})).items.find((x) => x.id === ids[1])!.guideLeft).toBeUndefined();
    await db.membership.update({ where: { id: guide }, data: { leftAt: new Date("2026-10-19T06:30:00Z") } });
    const list = tracksSchema.parse(await listTracks(admin, {}));
    expect(list.items.find((x) => x.id === ids[1])).toMatchObject({ guideLeft: true });
    // Nobody is to be named for a student who has left, or a track of a programme they moved out of.
    await db.studentProgramme.update({ where: { studentMembershipId: s(3) }, data: q });
    await db.membership.update({ where: { id: s(4) }, data: { leftAt: new Date("2026-10-19T06:30:00Z") } });
    const after = (await listTracks(admin, {})).items;
    expect(after.find((x) => x.id === ids[2])).toMatchObject({ moved: true, guideMembershipId: guide });
    for (const i of [2, 3]) expect(after.find((x) => x.id === ids[i])!.guideLeft, `track ${i + 1}`).toBeUndefined();
    who.ctx = admin;
    const { default: Page } = await import("@/app/(app)/admin/academics/tracks/page");
    const { ToastProvider } = await import("@/components/ui/toast");
    const { renderToPipeableStream } = await import("react-dom/server");
    const { Writable } = await import("node:stream");
    const node = React.createElement(ToastProvider, null, (await (Page as unknown as (p: object) => Promise<React.ReactNode>)({ searchParams: Promise.resolve({}) })));
    const html = await new Promise<string>((done, fail) => {
      let all = "";
      const out = new Writable({ write(chunk, _e, next) { all += String(chunk); next(); } });
      out.on("finish", () => done(all));
      const stream = renderToPipeableStream(node, { onAllReady: () => stream.pipe(out), onError: fail });
    });
    expect(html).toContain(say("academics.trackGuideLeft"));
  });
});

describe("a class's marks with one student who gave the course up", () => {
  let h: College;
  let teacher: ActiveContext;
  let test: string;
  const s = (n: number) => h.students[n - 1]!;
  const save = (n: number[]) => saveInternalMarks(teacher, h.o1, { componentId: test, entries: n.map((x) => ({ studentMembershipId: s(x), marks: 10 })) });
  const held = () => db.internalMark.count({ where: { componentId: test } });

  beforeAll(async () => {
    h = await makeCollege("Mend3Marks", { autonomous: true, students: 4 });
    const id = (await db.membership.create({ data: { userId: h.user.dual!, schoolId: h.id, role: "FACULTY", status: "ACTIVE" }, select: { id: true } })).id;
    teacher = { ...h.ctx("dual"), membershipId: id, role: "FACULTY" as never };
    await db.internalLock.deleteMany({ where: { offeringId: h.o1 } });
    await db.courseOffering.update({ where: { id: h.o1 }, data: { facultyMembershipId: id } });
    for (const n of [1, 2, 3]) await put(h, s(n), h.o1);
    test = (await db.internalComponent.create({ data: { schoolId: h.id, offeringId: h.o1, name: "ZZ Test", kind: "UNIT_TEST", maxMarks: 20, weight: 20 }, select: { id: true } })).id;
  }, 120_000);
  beforeEach(() => {
    who.ctx = teacher;
  });
  afterAll(async () => {
    if (h) await h.drop();
  }, 120_000);

  it("is refused by the name of the student, with what to do; one who was never on it is refused as before", async () => {
    await db.courseRegistration.update({ where: { offeringId_studentMembershipId: { offeringId: h.o1, studentMembershipId: s(2) } }, data: { status: "DROPPED" } });
    expect(await refusalOf(save([1, 2, 3]))).toMatchObject({ key: "academics.refuseNoLongerRegistered", status: 422, vars: { names: "ZZ TACEC s2" } });
    expect(await refusalOf(save([1, 4]))).toMatchObject({ key: "academics.refuseNotRegistered" });
    expect(await held()).toBe(0);
  });

  it("and so is one given up while the save waits for the course's row", async () => {
    let waiting: Promise<{ key: string; vars?: unknown }> | undefined;
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "CourseOffering" WHERE "id" = ${h.o1} FOR UPDATE`;
      waiting = refusalOf(save([1, 3]));
      waiting.catch(() => undefined);
      await new Promise((go) => setTimeout(go, 1500));
      await tx.courseRegistration.update({ where: { offeringId_studentMembershipId: { offeringId: h.o1, studentMembershipId: s(3) } }, data: { status: "DROPPED" } });
    }, { timeout: 20_000 });
    expect(await waiting).toMatchObject({ key: "academics.refuseNoLongerRegistered", vars: { names: "ZZ TACEC s3" } });
    expect(await held()).toBe(0);
    expect(await save([1])).toMatchObject({ saved: 1 });
  });
});
