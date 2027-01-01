/**
 * THE GROUND OF THE SECOND WAVE, THE COURSES' PART (26 Dec 2026, migration college_wave_two_courses): what the database
 * itself holds, whatever the functions written on it do; and the one function whose old key it took away.
 *
 * One ZZ college of this file's own, removed after with everything under it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { inUse } from "@/lib/academics-remove";
import { db as appDb } from "@/lib/db";

const db = new PrismaClient();
const STAMP = Date.now();
const id = { school: "", user: "", student: "", teacher: "", programme: "", other: "", scheme: "", course: "", term: "", offering: "", period: "", division: "" };
const taken = { code: "P2002" };
const pick = { select: { id: true } } as const;

/** A college with one course, taught to one division. Its own function, so that one can be made to be thrown away. */
async function college(tag: string) {
  const schoolId = (await db.school.create({ data: { name: `ZZ Ground Two ${tag} ${STAMP}`, slug: `zz-ground-two-${tag}-${STAMP}`, code: `Z${tag}${String(STAMP).slice(-6)}`, contactEmail: `zz-ground-two-${tag}-${STAMP}@test.invalid`, kind: "COLLEGE", isTestFixture: true }, ...pick })).id;
  const department = await db.department.create({ data: { schoolId, code: "ZZ", name: "ZZ Department" }, ...pick });
  const programme = async (code: string) => (await db.programme.create({ data: { schoolId, departmentId: department.id, code, name: `ZZ ${code}`, level: "UG", durationYears: 4, regulator: "AICTE" }, ...pick })).id;
  const [first, second] = [await programme("ZZ1"), await programme("ZZ2")];
  const scheme = (await db.scheme.create({ data: { schoolId, programmeId: first, name: "ZZ 2026", effectiveYear: 2026 }, ...pick })).id;
  const course = (await db.course.create({ data: { schoolId, schemeId: scheme, code: "ZZ101", name: "ZZ Course", semester: 1 }, ...pick })).id;
  const term = (await db.academicTerm.create({ data: { schoolId, name: "ZZ Term", academicYear: "2026-27", startsOn: "2026-07-01", endsOn: "2026-12-01", registrationOpensOn: "2026-06-01", registrationClosesOn: "2026-06-30" }, ...pick })).id;
  const klass = await db.class.create({ data: { schoolId, name: "ZZ FY A", joinCode: `ZZ2${tag}${String(STAMP).slice(-7)}` }, ...pick });
  const division = (await db.division.create({ data: { schoolId, classId: klass.id, programmeId: first, yearOfStudy: 1, academicYear: "2026-27" }, ...pick })).id;
  const offering = (await db.courseOffering.create({ data: { schoolId, termId: term, courseId: course, divisionId: division }, ...pick })).id;
  const period = (await db.timetablePeriod.create({ data: { schoolId, name: "ZZ 1", startMinute: 540, endMinute: 600, kind: "LESSON", position: 1 }, ...pick })).id;
  const batch = async (name: string) => (await db.labBatch.create({ data: { schoolId, divisionId: division, name }, ...pick })).id;
  return { schoolId, programme: first, other: second, scheme, course, term, division, offering, period, a: await batch("A"), b: await batch("B") };
}

let made: Awaited<ReturnType<typeof college>>;

beforeAll(async () => {
  made = await college("A");
  Object.assign(id, { school: made.schoolId, programme: made.programme, other: made.other, scheme: made.scheme, course: made.course, term: made.term, offering: made.offering, period: made.period, division: made.division });
  const person = async (who: string, role: "STUDENT" | "FACULTY") => {
    id.user = (await db.user.create({ data: { name: `ZZ Ground Two ${who}`, email: `zz-ground-two-${who}-${STAMP}@test.invalid`, isTestFixture: true }, ...pick })).id;
    return (await db.membership.create({ data: { userId: id.user, schoolId: id.school, role, status: "ACTIVE" }, ...pick })).id;
  };
  id.student = await person("student", "STUDENT");
  id.teacher = await person("teacher", "FACULTY");
});

afterAll(async () => {
  await db.school.deleteMany({ where: { slug: { startsWith: "zz-ground-two-", endsWith: `-${STAMP}` } } });
  await db.user.deleteMany({ where: { email: { startsWith: "zz-ground-two-", endsWith: `-${STAMP}@test.invalid` } } });
  await db.$disconnect();
});

describe("an hour of a course", () => {
  const hour = (c: typeof made, labBatchId: string | null) => db.offeringSlot.create({ data: { schoolId: c.schoolId, offeringId: c.offering, weekday: 1, periodId: c.period, kind: "LAB", labBatchId }, ...pick });

  it("holds one entry for each batch, side by side, and refuses a batch's second", async () => {
    await hour(made, made.a);
    await hour(made, made.b);
    await expect(hour(made, made.a)).rejects.toMatchObject(taken);
    expect(await db.offeringSlot.count({ where: { offeringId: made.offering } })).toBe(2);
  });

  it("⚠ both batches gone leave two whole-class entries, which the database does not refuse: whoever takes a batch away must see to its hour", async () => {
    await db.labBatch.deleteMany({ where: { id: { in: [made.a, made.b] } } });
    expect(await db.offeringSlot.findMany({ where: { offeringId: made.offering }, select: { labBatchId: true } })).toEqual([{ labBatchId: null }, { labBatchId: null }]);
  });

  it("a college with two batches at one hour can be removed whole", async () => {
    const gone = await college("B");
    await hour(gone, gone.a);
    await hour(gone, gone.b);
    await db.school.delete({ where: { id: gone.schoolId } });
    expect(await db.offeringSlot.count({ where: { schoolId: gone.schoolId } })).toBe(0);
  });
});

describe("what the database refuses twice", () => {
  it("a track, a claim for points, a mark at an induction session, an opening step, a date, a layout, a request's number", async () => {
    const at = { schoolId: id.school, createdByUserId: id.user };
    const plan = await db.inductionPlan.create({ data: { ...at, year: 2026, name: "ZZ Induction" }, ...pick });
    const twice: Record<string, () => Promise<unknown>> = {
      track: () => db.studentTrack.create({ data: { ...at, studentMembershipId: id.student, programmeId: id.programme, kind: "MINOR", name: "ZZ Robotics", fromSemester: 3, creditsTenths: 180 } }),
      points: () => db.activityPoint.create({ data: { schoolId: id.school, studentMembershipId: id.student, programmeId: id.programme, kind: "ZZ", title: "ZZ Tree planting", onDay: "2026-08-15", asked: 10 } }),
      plan: () => db.inductionPlan.create({ data: { ...at, year: 2026, name: "ZZ Induction, diploma" } }),
      mark: () => db.inductionMark.create({ data: { schoolId: id.school, planId: plan.id, sessionKey: "d1", studentMembershipId: id.student, present: true, markedByUserId: id.user } }),
      step: () => db.openingStep.create({ data: { schoolId: id.school, year: 2026, code: "ORIENTATION" } }),
      date: () => db.collegeDate.create({ data: { ...at, title: "ZZ Fire drill", dueOn: "2027-01-15" } }),
      layout: () => db.fileLayout.create({ data: { ...at, purpose: "RESULTS_OUT", name: "ZZ University", columnsJson: "[]" } }),
      number: () => db.certificateRequest.create({ data: { schoolId: id.school, studentMembershipId: id.student, requestedByUserId: id.user, kind: "BONAFIDE", purpose: "ZZ", number: "ZZ-1" } }),
    };
    for (const [name, make] of Object.entries(twice)) {
      await make();
      await expect(make(), name).rejects.toMatchObject(taken);
    }
    // Requests from before the numbers stand side by side.
    for (let i = 0; i < 2; i += 1) await db.certificateRequest.create({ data: { schoolId: id.school, studentMembershipId: id.student, requestedByUserId: id.user, kind: "BONAFIDE", purpose: "ZZ" } });
  });
});

describe("what stays when something goes", () => {
  it("a registration outlives its track, a course the one needed before it, a claim and a goal the person named", async () => {
    const teacherUser = await db.user.create({ data: { name: "ZZ Ground Two leaver", email: `zz-ground-two-leaver-${STAMP}@test.invalid`, isTestFixture: true }, ...pick });
    const leaver = (await db.membership.create({ data: { userId: teacherUser.id, schoolId: id.school, role: "FACULTY", status: "ACTIVE" }, ...pick })).id;
    const track = await db.studentTrack.create({ data: { schoolId: id.school, createdByUserId: id.user, studentMembershipId: id.student, programmeId: id.programme, kind: "HONOURS_RESEARCH", name: "ZZ Physics", fromSemester: 7, creditsTenths: 440, guideMembershipId: leaver }, ...pick });
    const registration = await db.courseRegistration.create({ data: { schoolId: id.school, studentMembershipId: id.student, offeringId: id.offering, termId: id.term, kind: "MINOR", trackId: track.id }, ...pick });
    const claim = await db.activityPoint.create({ data: { schoolId: id.school, studentMembershipId: id.student, programmeId: id.programme, kind: "ZZ", title: "ZZ Blood camp", onDay: "2026-09-01", asked: 10, teacherMembershipId: leaver }, ...pick });
    const goal = await db.qualityAction.create({ data: { schoolId: id.school, createdByUserId: id.user, source: "GOAL", title: "ZZ More placements", ownerMembershipId: leaver }, ...pick });
    const needed = await db.course.create({ data: { schoolId: id.school, schemeId: id.scheme, code: "ZZ100", name: "ZZ Needed", semester: 1 }, ...pick });
    await db.course.update({ where: { id: id.course }, data: { neededCourseId: needed.id } });

    await db.membership.delete({ where: { id: leaver } });
    expect(await db.studentTrack.findUniqueOrThrow({ where: { id: track.id }, select: { guideMembershipId: true } })).toEqual({ guideMembershipId: null });
    expect(await db.activityPoint.findUniqueOrThrow({ where: { id: claim.id }, select: { teacherMembershipId: true } })).toEqual({ teacherMembershipId: null });
    expect(await db.qualityAction.findUniqueOrThrow({ where: { id: goal.id }, select: { ownerMembershipId: true } })).toEqual({ ownerMembershipId: null });
    await db.studentTrack.delete({ where: { id: track.id } });
    expect(await db.courseRegistration.findUniqueOrThrow({ where: { id: registration.id }, select: { trackId: true } })).toEqual({ trackId: null });
    // The office cannot take off a course that another one needs; the database itself would only forget the need.
    expect(await inUse(appDb, "COURSE", needed.id)).toBe(true);
    await db.course.delete({ where: { id: needed.id } });
    expect(await db.course.findUniqueOrThrow({ where: { id: id.course }, select: { neededCourseId: true } })).toEqual({ neededCourseId: null });
  });

  it("a finding and what was done about it outlive the audit's own line on the register", async () => {
    const audit = await db.activity.create({ data: { schoolId: id.school, kind: "AUDIT_ACADEMIC", title: "ZZ Audit", at: "2026-10-01", createdByUserId: id.user }, ...pick });
    const finding = await db.qualityAction.create({ data: { schoolId: id.school, createdByUserId: id.user, source: "AUDIT", activityId: audit.id, title: "ZZ Fewer books than asked", action: "ZZ Bought" }, ...pick });
    await db.activity.delete({ where: { id: audit.id } });
    expect(await db.qualityAction.findUniqueOrThrow({ where: { id: finding.id }, select: { source: true, activityId: true, action: true } })).toEqual({ source: "AUDIT", activityId: null, action: "ZZ Bought" });
  });

  it("a programme named in a course's opening to others, or in an induction plan, is in use", async () => {
    expect(await inUse(appDb, "PROGRAMME", id.other)).toBe(false);
    await db.courseOffering.update({ where: { id: id.offering }, data: { openToJson: JSON.stringify({ programmeIds: [id.other], years: [2], seats: 10 }) } });
    expect(await inUse(appDb, "PROGRAMME", id.other)).toBe(true);
    await db.courseOffering.update({ where: { id: id.offering }, data: { openToJson: null } });
    await db.inductionPlan.create({ data: { schoolId: id.school, year: 2027, name: "ZZ Induction", programmesJson: JSON.stringify([id.other]), createdByUserId: id.user } });
    expect(await inUse(appDb, "PROGRAMME", id.other)).toBe(true);
  });
});

describe("practice set to a course", () => {
  it("stands without a class and goes with its offering", async () => {
    const topic = await db.quizTopic.findFirstOrThrow(pick);
    const other = await db.courseOffering.create({ data: { schoolId: id.school, termId: id.term, courseId: id.course }, ...pick });
    const set = await db.practiceAssignment.create({ data: { schoolId: id.school, offeringId: other.id, topicId: topic.id, targetLevel: 1, questions: 10, createdById: id.teacher }, select: { id: true, classId: true } });
    expect(set.classId).toBeNull();
    await db.courseOffering.delete({ where: { id: other.id } });
    expect(await db.practiceAssignment.count({ where: { id: set.id } })).toBe(0);
  });
});
