/**
 * WHAT A DEGREE, A LIST AND A FIGURE COUNT (the mends of the reader "degree", 29 December 2026).
 *
 *   degree4  after a change of programme the old one's major counted as the new one's, and the office could not say otherwise
 *   degree5  a graduate who left a minor half-way, one of its courses failed, stood as failed in the college's figures
 *   degree6  the convocation list left out a graduate whose last term held a failed course of a minor
 *   degree7  an elective passed out of another programme's first semester hid that the student's own has no result here
 *   degree8  moved to another programme, a student's transcript no longer said which credits were a minor's
 *   degree9  the convocation list named a student whose degree is refused, as a finished minor had fallen short
 *   and once the degree is issued, a course it counted could still be moved to a minor
 *
 * A scratch ZZ college of this suite's own, removed by its id. The clock stands at noon of Tuesday 20 October 2026.
 * The programme of the fixture is made one of a year, semester 2 its last: a core course of 3 credits, which are all the
 * degree asks, and an elective of 4.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ActiveContext } from "@/lib/session";

const who = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined }));
vi.mock("@/lib/i18n/server", async (original) => ({ ...(await original<object>()), getT: async () => translator("en"), getLocale: async () => "en" }));
vi.mock("@/lib/tenancy", async (original) => ({ ...(await original<object>()), requireRole: async () => who.ctx, requireApiUser: async () => who.ctx }));

import { convocationBuiltSchema } from "@edulink/contracts";
import { convocationAction } from "@/app/(app)/exam-cell/actions";
import { outsideCourses, setRegistrationHead } from "@/lib/academics-credits";
import { setTrackCourse, setTrackState } from "@/lib/academics-tracks";
import { completionState } from "@/lib/college-records";
import { nbaFacts } from "@/lib/council-filings";
import { averageOfSemesters, buildConvocation, issueDocument, programmeCompletion, studentCreditHeads } from "@/lib/exam-cell-after";
import { publishRun, resultsForDepartment, runResults, yearsOfStudy } from "@/lib/exam-cell-marks";
import { finalResults, finishedInTime, resultsOfYears } from "@/lib/final-year-results";
import { FORM_IDLE } from "@/lib/form-state";
import { translator } from "@/lib/i18n/dictionary";
import { placementRecords } from "@/lib/placement-record";
import { db, makeCollege, refusalOf, type College } from "./ta-college-exam-cell-fixture";

let h: College;
let office: ActiveContext;
let department: string;
let rules: Record<string, unknown>;
const s = (n: number) => h.students[n - 1]!;
const [LEFT_MINOR, PLAIN, FAILED, SHORT, MOVED, LATE_START, YOUNG] = [1, 2, 3, 4, 5, 6, 7] as const;

const track = async (n: number, over: { programmeId?: string; creditsTenths?: number; status?: string; name?: string; finishedOn?: string } = {}) =>
  (await db.studentTrack.create({ data: { schoolId: h.id, studentMembershipId: s(n), programmeId: h.programmeId, kind: "MINOR", name: "ZZ Data Science", fromSemester: 1, creditsTenths: 40, createdByUserId: h.user.ctrl!, ...over }, select: { id: true } })).id;
const register = async (n: number, offeringId: string, kind: string, over: { trackId?: string; registeredAt?: Date } = {}) =>
  (await db.courseRegistration.create({ data: { schoolId: h.id, studentMembershipId: s(n), offeringId, termId: h.term, kind, registeredAt: new Date("2026-07-10T06:30:00Z"), ...over }, select: { id: true } })).id;
const offer = async (courseId: string) => (await db.courseOffering.create({ data: { schoolId: h.id, termId: h.term, courseId }, select: { id: true } })).id;
const makeProgramme = async (code: string, durationYears: number, passing: Record<string, unknown>) => {
  const programme = (await db.programme.create({ data: { schoolId: h.id, departmentId: department, code: `${code}${h.suffix}`, name: `ZZ ${code}`, level: "UG", durationYears, regulator: "UGC" }, select: { id: true } })).id;
  const table = await db.scheme.findUniqueOrThrow({ where: { id: h.schemeId }, select: { gradingTable: true } });
  const scheme = (await db.scheme.create({ data: { schoolId: h.id, programmeId: programme, name: `ZZ ${code} scheme`, effectiveYear: 2024, passingRules: JSON.stringify({ ...rules, ...passing }), ...table }, select: { id: true } })).id;
  return { programme, scheme };
};
const course = async (schemeId: string, code: string, semester: number, over: Record<string, unknown> = {}) => (await db.course.create({ data: { schoolId: h.id, schemeId, code: `${code}${h.suffix}`, name: `ZZ ${code}`, semester, creditsL: 3, ...over }, select: { id: true } })).id;
/** A published result of one student, passed, as an examination of its own. */
const passed = async (n: number, courseIds: string[], tenths = 30) => {
  const session = await db.examSession.create({ data: { schoolId: h.id, name: `ZZ Past ${n} ${courseIds[0]}`, kind: "REGULAR", termId: h.term, status: "PUBLISHED" }, select: { id: true } });
  const run = await db.resultRun.create({ data: { schoolId: h.id, sessionId: session.id, number: 1, status: "PUBLISHED", computedByUserId: h.user.ctrl!, publishedAt: new Date("2026-10-01T06:30:00Z") }, select: { id: true } });
  await db.courseResult.createMany({ data: courseIds.map((courseId) => ({ schoolId: h.id, runId: run.id, studentMembershipId: s(n), courseId, creditsTenths: tenths, totalMilli: 70_000, maxMilli: 100_000, grade: "A", pointsTenths: 80, status: "PASS" })) });
  await db.termResult.create({ data: { schoolId: h.id, runId: run.id, termId: h.term, studentMembershipId: s(n), sgpaHundredths: 800, creditsAttemptedTenths: tenths * courseIds.length, creditsEarnedTenths: tenths * courseIds.length, status: "PASS" } });
};
const degree = (n: number) => issueDocument(h.ctx("ctrl"), { kind: "DEGREE", studentMembershipId: s(n) });
const listed = async (year: number) => (JSON.parse((await db.convocation.findUniqueOrThrow({ where: { schoolId_year: { schoolId: h.id, year } } })).listJson) as { studentMembershipId: string; finishedYear?: number }[]).map((g) => [h.students.indexOf(g.studentMembershipId) + 1, g.finishedYear ?? year]).sort();

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T06:30:00Z"));
  h = await makeCollege("GapMendDegree", { autonomous: true, students: 7, totalCredits: 3 });
  const id = (await db.membership.create({ data: { userId: h.user.ctrl2!, schoolId: h.id, role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).id;
  office = { ...h.ctx("ctrl2"), membershipId: id, role: "ADMIN" } as ActiveContext;
  department = (await db.programme.update({ where: { id: h.programmeId }, data: { durationYears: 1, stream: "ENGINEERING" }, select: { departmentId: true } })).departmentId;
  rules = JSON.parse((await db.scheme.findUniqueOrThrow({ where: { id: h.schemeId } })).passingRules);
  await db.course.update({ where: { id: h.c1 }, data: { semester: 2, creditHead: "UGC_MAJOR" } });
  await db.course.update({ where: { id: h.c2 }, data: { semester: 2, kind: "ELECTIVE" } });
  // The elective: for a minor left half-way and failed; for one marked as finished and passed. The plain student did not take it.
  const minor = await track(LEFT_MINOR, { status: "LEFT" });
  const done = await track(SHORT, { status: "FINISHED", finishedOn: "2026-10-01" });
  for (const n of [LEFT_MINOR, PLAIN, FAILED, SHORT]) await register(n, h.o1, "CORE");
  await register(LEFT_MINOR, h.o2, "ELECTIVE", { trackId: minor });
  await register(SHORT, h.o2, "ELECTIVE", { trackId: done });
  const session = await h.session("ZZ Winter", { students: [s(LEFT_MINOR), s(SHORT)] });
  for (const n of [PLAIN, FAILED]) await db.examForm.create({ data: { schoolId: h.id, sessionId: session, studentMembershipId: s(n), coursesJson: JSON.stringify([{ courseId: h.c1, kind: "REGULAR" }]), eligibilityJson: "{}", eligible: true, noDues: true, status: "APPROVED", submittedAt: new Date() } });
  for (const [n, a, b] of [[LEFT_MINOR, 50_000, 5_000], [PLAIN, 50_000, null], [FAILED, 5_000, null], [SHORT, 50_000, 50_000]] as const) {
    await h.mark(session, h.c1, s(n), a);
    if (b !== null) await h.mark(session, h.c2, s(n), b);
  }
  await publishRun(h.ctx("ctrl"), session, (await runResults(h.ctx("ctrl"), session)).id!);
}, 120_000);
afterAll(async () => {
  vi.useRealTimers();
  if (h) await h.drop();
}, 120_000);

describe("a course of a minor failed, the degree finished", () => {
  it("the term itself says ATKT, the old paper is open, and the degree's own check is finished", async () => {
    expect(await db.termResult.findFirstOrThrow({ where: { studentMembershipId: s(LEFT_MINOR) } })).toMatchObject({ status: "ATKT" });
    expect(await db.backlog.count({ where: { studentMembershipId: s(LEFT_MINOR), status: "OPEN" } })).toBe(1);
    expect(await programmeCompletion(h.id, s(LEFT_MINOR))).toMatchObject({ finished: true, openBacklogs: 0 });
    expect(await programmeCompletion(h.id, s(FAILED))).toMatchObject({ finished: false, openBacklogs: 1 });
  });

  it("the student is among those who passed, for the survey's figure of a batch (degree5)", async () => {
    const r = await finalResults(h.id, [LEFT_MINOR, PLAIN, FAILED].map(s));
    expect({ passed: [...r.passed].sort(), failed: [...r.failed] }).toEqual({ passed: [s(LEFT_MINOR), s(PLAIN)].sort(), failed: [s(FAILED)] });
  });

  it("the placement cell counts no live backlog of it (degree5)", async () => {
    const r = await placementRecords(h.id, [s(LEFT_MINOR), s(FAILED)]);
    expect([r.get(s(LEFT_MINOR))!.liveBacklogs, r.get(s(FAILED))!.liveBacklogs]).toEqual([0, 1]);
  });

  it("the final-year table counts them as passed (degree5)", async () => {
    const [y] = await resultsOfYears(h.id, [2026]);
    expect(y!.finalists.map((f) => [h.students.indexOf(f.student) + 1, f.passed]).sort()).toEqual([[LEFT_MINOR, true], [PLAIN, true], [FAILED, false], [SHORT, true]]);
  });

  it("they finished in the stated time (degree5)", async () => {
    const [b] = await finishedInTime(h.id, [2027], "Asia/Kolkata");
    // Three passed the last semester's papers; of the other three of the programme one failed and nothing is known of two.
    expect(b).toMatchObject({ batchYear: 2027, finished: 3 });
  });

  it("the year of study: they passed everything, and more failed papers of minors than the limit allows hold nobody back (degree5)", async () => {
    const of = async () => (await yearsOfStudy(h.id, [{ id: h.term, academicYear: "2026-27" }], new Map([[h.c1, 2], [h.c2, 2]]))).get("2026|1");
    expect(await of()).toMatchObject({ appeared: 4, wentOn: 4, passedAll: 3 });
    await db.scheme.update({ where: { id: h.schemeId }, data: { passingRules: JSON.stringify({ ...rules, atktLimit: 0 }) } });
    await db.termResult.updateMany({ where: { schoolId: h.id, studentMembershipId: { in: [s(LEFT_MINOR), s(FAILED)] } }, data: { status: "FAIL" } });
    expect(await of()).toMatchObject({ appeared: 4, wentOn: 3, passedAll: 3 });
    await db.scheme.update({ where: { id: h.schemeId }, data: { passingRules: JSON.stringify(rules) } });
    await db.termResult.updateMany({ where: { schoolId: h.id, studentMembershipId: { in: [s(LEFT_MINOR), s(FAILED)] } }, data: { status: "ATKT" } });
  });

  it("a course of a minor barred for attendance, or not entered for, holds nobody back either (degree5)", async () => {
    const minor = (await db.studentTrack.findFirstOrThrow({ where: { studentMembershipId: s(LEFT_MINOR) } })).id;
    const [barred, unsent] = [await course(h.schemeId, "ZZB", 2, { kind: "ELECTIVE" }), await course(h.schemeId, "ZZU", 2, { kind: "ELECTIVE" })];
    const regs = [await register(LEFT_MINOR, await offer(barred), "ELECTIVE", { trackId: minor }), await register(LEFT_MINOR, await offer(unsent), "ELECTIVE", { trackId: minor })];
    const form = await db.examForm.findFirstOrThrow({ where: { studentMembershipId: s(LEFT_MINOR) } });
    await db.examForm.update({ where: { id: form.id }, data: { coursesJson: JSON.stringify([...JSON.parse(form.coursesJson), { courseId: barred, kind: "REGULAR", mark: "BARRED" }]) } });
    const old = await db.backlog.create({ data: { schoolId: h.id, studentMembershipId: s(LEFT_MINOR), courseId: unsent, firstFailedSessionId: form.sessionId, firstFailedAt: new Date(), missedJson: JSON.stringify([{ sessionId: form.sessionId, reason: "NOT_SENT", percent: null, threshold: null, on: "2026-10-20" }]) } });
    const read = async () => [(await resultsOfYears(h.id, [2026]))[0]!.finalists.find((f) => f.student === s(LEFT_MINOR))!.passed, (await yearsOfStudy(h.id, [{ id: h.term, academicYear: "2026-27" }], new Map([[h.c1, 2], [h.c2, 2]]))).get("2026|1")!.passedAll];
    expect(await read()).toEqual([true, 3]);
    // The same papers as electives of the degree do hold them back: one alone, then the other.
    await db.courseRegistration.update({ where: { id: regs[0]! }, data: { trackId: null } });
    expect(await read()).toEqual([false, 2]);
    await db.courseRegistration.update({ where: { id: regs[0]! }, data: { trackId: minor } });
    await db.courseRegistration.update({ where: { id: regs[1]! }, data: { trackId: null } });
    expect(await read()).toEqual([false, 2]);
    await db.backlog.delete({ where: { id: old.id } });
    await db.examForm.update({ where: { id: form.id }, data: { coursesJson: form.coursesJson } });
    await db.courseRegistration.deleteMany({ where: { id: { in: regs } } });
  });

  it("the head's and the principal's open backlogs are those of the degree (degree5)", async () => {
    expect((await resultsForDepartment(h.id, department, h.term)).openBacklogs).toBe(1);
  });

  it("the convocation list has them, and not whoever failed a paper of the degree (degree6)", async () => {
    await buildConvocation(h.ctx("ctrl"), { year: 2026, finalize: false });
    const on = (await listed(2026)).map(([n]) => n);
    expect(on).toContain(LEFT_MINOR);
    expect(on).toContain(PLAIN);
    expect(on).not.toContain(FAILED);
  });
});

describe("a minor marked as finished that has fallen short (degree9)", () => {
  it("is left off the list as the degree is refused, and the controller is told who and why; the next list takes them in once it is put right", async () => {
    const t = await db.studentTrack.findFirstOrThrow({ where: { studentMembershipId: s(SHORT) } });
    await buildConvocation(h.ctx("ctrl"), { year: 2026, finalize: false });
    expect(await listed(2026)).toEqual([[LEFT_MINOR, 2026], [PLAIN, 2026], [SHORT, 2026]]);
    await db.studentTrack.update({ where: { id: t.id }, data: { creditsTenths: 50 } });
    expect(await refusalOf(degree(SHORT))).toMatchObject({ key: "examCell.refuseDegreeTrack" });
    const built = convocationBuiltSchema.parse(await buildConvocation(h.ctx("ctrl"), { year: 2026, finalize: false }));
    expect(await listed(2026)).toEqual([[LEFT_MINOR, 2026], [PLAIN, 2026]]);
    expect(built).toMatchObject({ count: 2, leftOut: [{ studentMembershipId: s(SHORT), name: "ZZ TACEC s4", track: "ZZ Data Science", earned: 4, asked: 5 }] });
    // On the page the names stay: a message is gone in seconds.
    who.ctx = h.ctx("ctrl");
    const form = new FormData();
    for (const [k, v] of [["year", "2026"], ["finalize", "1"], ["back", "/exam-cell/after"]] as const) form.set(k, v);
    const said = await convocationAction(FORM_IDLE, form);
    expect(said).toMatchObject({ ok: true, message: "List drawn: 2 graduates." });
    expect(said.note).toContain("ZZ TACEC s4 (ZZ Data Science: 4/5)");
    // Put right with no new result: the list of 2026 is final, so the next one has them, once, with their year.
    await db.studentTrack.update({ where: { id: t.id }, data: { creditsTenths: 40 } });
    expect(await buildConvocation(h.ctx("ctrl"), { year: 2027, finalize: true })).toEqual({ ok: true, id: expect.any(String), count: 1 });
    expect(await listed(2027)).toEqual([[SHORT, 2026]]);
    await buildConvocation(h.ctx("ctrl"), { year: 2028, finalize: false });
    expect(await listed(2028)).toEqual([]);
  });
});

describe("once the degree is issued", () => {
  it("a course it counted is not moved to a minor, nor a minor's to it, until the exam cell withdraws it; a later course is free", async () => {
    expect((await degree(LEFT_MINOR)).ok).toBe(true);
    const paper = await db.examDocument.findFirstOrThrow({ where: { studentMembershipId: s(LEFT_MINOR), kind: "DEGREE" } });
    await db.examDocument.update({ where: { id: paper.id }, data: { issuedAt: new Date("2026-10-20T06:30:00Z") } });
    const reg = await db.courseRegistration.findFirstOrThrow({ where: { studentMembershipId: s(LEFT_MINOR), offeringId: h.o2 } });
    const minor = reg.trackId!;
    expect(await refusalOf(setTrackCourse(office, { registrationId: reg.id, trackId: null }))).toMatchObject({ key: "academics.refuseTrackDegreeIssued", status: 409, vars: { serial: paper.serial } });
    // Between two minors nothing of the degree changes.
    const other = await track(LEFT_MINOR, { name: "ZZ Statistics" });
    expect(await setTrackCourse(office, { registrationId: reg.id, trackId: other })).toEqual({ changed: true });
    // An elective the degree counted.
    const counted = await register(LEFT_MINOR, await offer(await course(h.schemeId, "ZZE", 2, { kind: "ELECTIVE" })), "ELECTIVE");
    expect(await refusalOf(setTrackCourse(office, { registrationId: counted, trackId: other }))).toMatchObject({ key: "academics.refuseTrackDegreeIssued" });
    const later = await register(LEFT_MINOR, await offer(await course(h.schemeId, "ZZF", 2, { kind: "ELECTIVE" })), "ELECTIVE", { registeredAt: new Date("2027-01-05T06:30:00Z") });
    expect(await setTrackCourse(office, { registrationId: later, trackId: other })).toEqual({ changed: true });
    // Finishing or leaving a minor moves no credit, so the degree stands in the way of neither.
    expect(await setTrackState(office, { id: other, status: "LEFT" })).toMatchObject({ changed: true });
    await db.examDocument.update({ where: { id: paper.id }, data: { revokedAt: new Date() } });
    expect(await setTrackCourse(office, { registrationId: reg.id, trackId: null })).toEqual({ changed: true });
    await db.courseRegistration.update({ where: { id: reg.id }, data: { trackId: minor } });
  });

  it("a course moved while the certificate is being made: none is issued from what was read before", async () => {
    // The move takes the student's row and commits while the certificate waits for it.
    const reg = await db.courseRegistration.findFirstOrThrow({ where: { studentMembershipId: s(PLAIN), offeringId: h.o1 } });
    const id = await track(PLAIN);
    let making: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "StudentProgramme" WHERE "studentMembershipId" = ${s(PLAIN)} FOR UPDATE`;
      making = refusalOf(degree(PLAIN));
      await vi.waitFor(async () => expect(await db.$queryRaw`SELECT 1 FROM pg_stat_activity WHERE "datname" = current_database() AND "wait_event_type" = 'Lock' AND "query" LIKE '%"StudentProgramme"%'`).not.toEqual([]), { timeout: 20_000, interval: 100 });
      await tx.courseRegistration.update({ where: { id: reg.id }, data: { trackId: id } });
    }, { timeout: 30_000 });
    expect(await making).toMatchObject({ key: "examCell.refuseTrackMeanwhile" });
    expect(await db.examDocument.count({ where: { studentMembershipId: s(PLAIN), kind: "DEGREE" } })).toBe(0);
    await db.courseRegistration.update({ where: { id: reg.id }, data: { trackId: null } });
  }, 60_000);
});

describe("a student moved to another programme", () => {
  let physicsCourse: string;
  beforeAll(async () => {
    const q = await makeProgramme("ZZPH", 1, { totalCredits: 6, headMinimums: { heads: { UGC_MAJOR: 60 } } });
    physicsCourse = await course(q.scheme, "ZZPHA", 2, { creditHead: "UGC_MAJOR" });
    // In the first programme: its major, and a course of a minor not finished. Then the seat moves, and the new one's major is passed.
    const minor = await track(MOVED);
    await register(MOVED, h.o1, "CORE");
    await register(MOVED, h.o2, "ELECTIVE", { trackId: minor });
    await passed(MOVED, [h.c1]);
    await passed(MOVED, [h.c2], 40);
    await db.studentProgramme.update({ where: { studentMembershipId: s(MOVED) }, data: { programmeId: q.programme, schemeId: q.scheme } });
    await register(MOVED, await offer(physicsCourse), "CORE");
    await passed(MOVED, [physicsCourse]);
  }, 60_000);

  it("the old programme's major is no major here until the office says so, and the office can (degree4)", async () => {
    const major = async () => (await studentCreditHeads(h.id, s(MOVED)))!.rows.find((r) => r.head === "UGC_MAJOR");
    expect(await major()).toMatchObject({ earnedTenths: 30, leastTenths: 60 });
    expect(await programmeCompletion(h.id, s(MOVED))).toMatchObject({ finished: false, earned: 6, heads: [{ head: "UGC_MAJOR", earnedTenths: 30, leastTenths: 60 }] });
    const rows = (await outsideCourses(office, s(MOVED)))!.rows;
    const old = rows.find((r) => r.code.startsWith("ZCA"))!;
    expect(old.head).not.toBe("UGC_MAJOR");
    expect(await setRegistrationHead(office, { registrationId: old.registrationId, head: "UGC_MAJOR" })).toEqual({ changed: true });
    expect(await programmeCompletion(h.id, s(MOVED))).toMatchObject({ finished: true, heads: [] });
  });

  it("moved back, a head typed for the time away is still the office's to change; one of another list says nothing (degree4)", async () => {
    const seat = await db.studentProgramme.findFirstOrThrow({ where: { studentMembershipId: s(MOVED) }, select: { programmeId: true, schemeId: true } });
    const reg = await db.courseRegistration.findFirstOrThrow({ where: { studentMembershipId: s(MOVED), offeringId: h.o1 } });
    const major = async () => (await studentCreditHeads(h.id, s(MOVED)))!.rows.find((r) => r.head === "UGC_MAJOR")!.earnedTenths;
    await setRegistrationHead(office, { registrationId: reg.id, head: "UGC_SKILL" });
    await db.studentProgramme.update({ where: { studentMembershipId: s(MOVED) }, data: { programmeId: h.programmeId, schemeId: h.schemeId } });
    // The course is the programme's own major again, but stands as typed: the office finds it and puts it right.
    expect(await major()).toBe(0);
    expect((await outsideCourses(office, s(MOVED)))!.rows.find((r) => r.registrationId === reg.id)).toMatchObject({ head: "UGC_SKILL" });
    expect(await setRegistrationHead(office, { registrationId: reg.id, head: null })).toEqual({ changed: true });
    expect(await major()).toBe(30);
    expect((await outsideCourses(office, s(MOVED)))!.rows.some((r) => r.registrationId === reg.id)).toBe(false);
    expect(await refusalOf(setRegistrationHead(office, { registrationId: reg.id, head: "UGC_SKILL" }))).toMatchObject({ key: "access.entryNotFound" });
    await db.courseRegistration.update({ where: { id: reg.id }, data: { creditHead: "MH_OPEN" } });
    expect(await major()).toBe(30);
    await db.studentProgramme.update({ where: { studentMembershipId: s(MOVED) }, data: seat });
    expect((await outsideCourses(office, s(MOVED)))!.rows.find((r) => r.registrationId === reg.id)).toMatchObject({ head: "UGC_MULTIDISCIPLINARY" });
    await db.courseRegistration.update({ where: { id: reg.id }, data: { creditHead: "UGC_MAJOR" } });
  });

  it("the transcript still says which credits are a minor's (degree8)", async () => {
    await issueDocument(h.ctx("ctrl"), { kind: "TRANSCRIPT", studentMembershipId: s(MOVED) });
    const paper = await db.examDocument.findFirstOrThrow({ where: { studentMembershipId: s(MOVED), kind: "TRANSCRIPT" }, orderBy: { issuedAt: "desc" } });
    expect(JSON.parse(paper.dataJson)).toMatchObject({ creditsEarned: 10, besideCredits: 4 });
  });

  it("an old programme's last semester makes nobody a graduate of the new one", async () => {
    // Only the former programme's results, the new one's last semester not sat.
    await db.courseResult.deleteMany({ where: { schoolId: h.id, studentMembershipId: s(MOVED), courseId: physicsCourse } });
    expect([...(await finalResults(h.id, [s(MOVED)])).noResult]).toEqual([s(MOVED)]);
  });
});

describe("which semesters have results (degree7)", () => {
  let own: string[];
  let outside: string;
  beforeAll(async () => {
    const long = await makeProgramme("ZZLG", 3, { totalCredits: 120 });
    own = [];
    for (let n = 1; n <= 6; n += 1) own.push(await course(long.scheme, `ZZL${n}`, n));
    const elsewhere = await makeProgramme("ZZEL", 3, {});
    outside = await course(elsewhere.scheme, "ZZELA", 1, { kind: "OPEN" });
    await db.studentProgramme.updateMany({ where: { studentMembershipId: { in: [s(LATE_START), s(YOUNG)] } }, data: { programmeId: long.programme, schemeId: long.scheme, semester: 6, yearOfStudy: 3 } });
    await passed(LATE_START, own.slice(1));
  }, 60_000);

  it("an elective of another programme's first semester does not answer for the student's own", async () => {
    const at = async () => ({ semesters: (await averageOfSemesters(h.id, s(LATE_START), 6)).semesters, state: (await completionState(h.id, s(LATE_START), "PROVISIONAL")).state });
    expect(await at()).toEqual({ semesters: 5, state: "EARLIER_TERMS" });
    await register(LATE_START, await offer(outside), "OPEN");
    await passed(LATE_START, [outside]);
    expect(await at()).toEqual({ semesters: 5, state: "EARLIER_TERMS" });
    // With a result of the first semester too nothing is missing: the credits are short, and nobody can answer for them.
    await passed(LATE_START, [own[0]!]);
    expect(await at()).toEqual({ semesters: 6, state: "SHORT" });
  });
});

describe("the engineering board's success without an old paper (4.2.1)", () => {
  it("a graduate with a failed paper of a minor alone is without one", async () => {
    for (const n of [LEFT_MINOR, PLAIN]) {
      await db.programmeEnrolment.create({ data: { schoolId: h.id, studentMembershipId: s(n), programmeId: h.programmeId, yearOfEntry: 2026, status: "COMPLETED", category: "GENERAL", quota: "GOVERNMENT", seatKind: "OPEN" } });
      await db.membership.update({ where: { id: s(n) }, data: { leftAt: new Date("2027-04-10T06:30:00Z") } });
    }
    expect((await nbaFacts(h.id, department, 2028)).batches).toMatchObject([{ entryYear: 2026, graduated: 2, withoutBacklog: 2 }]);
  });
});
