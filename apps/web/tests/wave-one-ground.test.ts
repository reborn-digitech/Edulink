/**
 * THE GROUND OF THE FIRST WAVE (25 Dec 2026, migration college_wave_one): what the database itself holds, whatever the
 * functions written on it do. Two of these rules are partial unique indexes written by hand, which Prisma neither shows
 * nor compares, so only a case can say that they are there.
 *
 * One ZZ college of this file's own, removed after with everything under it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const STAMP = Date.now();
const id = { school: "", user: "", student: "", second: "", session: "", schedule: "", offering: "", component: "" };
const taken = { code: "P2002" };

beforeAll(async () => {
  const pick = { select: { id: true } } as const;
  id.school = (await db.school.create({ data: { name: `ZZ Ground ${STAMP}`, slug: `zz-ground-${STAMP}`, code: `ZG${String(STAMP).slice(-6)}`, contactEmail: `zz-ground-${STAMP}@test.invalid`, kind: "COLLEGE", isTestFixture: true }, ...pick })).id;
  const schoolId = id.school;
  const person = async (who: string) => {
    const user = await db.user.create({ data: { name: `ZZ Ground ${who}`, email: `zz-ground-${who}-${STAMP}@test.invalid`, isTestFixture: true }, ...pick });
    id.user = user.id;
    return (await db.membership.create({ data: { userId: user.id, schoolId, role: "STUDENT", status: "ACTIVE" }, ...pick })).id;
  };
  id.student = await person("one");
  id.second = await person("two");
  id.session = (await db.examSession.create({ data: { schoolId, name: "ZZ Winter", termId: "zz" }, ...pick })).id;
  id.schedule = (await db.examSchedule.create({ data: { schoolId, sessionId: id.session, courseId: "zz", courseCode: "ZZ1", courseName: "ZZ Course", at: new Date() }, ...pick })).id;
  const department = await db.department.create({ data: { schoolId, code: "ZZ", name: "ZZ Department" }, ...pick });
  const programme = await db.programme.create({ data: { schoolId, departmentId: department.id, code: "ZZ", name: "ZZ Programme", level: "UG", durationYears: 3, regulator: "UGC" }, ...pick });
  const scheme = await db.scheme.create({ data: { schoolId, programmeId: programme.id, name: "ZZ 2026", effectiveYear: 2026 }, ...pick });
  const course = await db.course.create({ data: { schoolId, schemeId: scheme.id, code: "ZZ1", name: "ZZ Course", semester: 1 }, ...pick });
  const term = await db.academicTerm.create({ data: { schoolId, name: "ZZ Term", academicYear: "2026-27", startsOn: "2026-07-01", endsOn: "2026-12-01", registrationOpensOn: "2026-06-01", registrationClosesOn: "2026-06-30" }, ...pick });
  id.offering = (await db.courseOffering.create({ data: { schoolId, termId: term.id, courseId: course.id }, ...pick })).id;
  id.component = (await db.internalComponent.create({ data: { schoolId, offeringId: id.offering, name: "ZZ Test 2", kind: "UNIT_TEST", maxMarks: 30, weight: 30 }, ...pick })).id;
});

afterAll(async () => {
  if (id.school) await db.school.deleteMany({ where: { id: id.school } });
  await db.user.deleteMany({ where: { email: { startsWith: "zz-ground-", endsWith: `-${STAMP}@test.invalid` } } });
  await db.$disconnect();
});

describe("what the database refuses", () => {
  it("a second hold on a result that is held already; after a release it may be held again, and both rows stay", async () => {
    const hold = () => db.examWithheld.create({ data: { schoolId: id.school, sessionId: id.session, studentMembershipId: id.student, reasonCode: "MARK_MISSING", byUserId: id.user } });
    const first = await hold();
    await expect(hold()).rejects.toMatchObject(taken);
    await db.examWithheld.update({ where: { id: first.id }, data: { releasedAt: new Date(), releasedByUserId: id.user } });
    await hold();
    expect(await db.examWithheld.count({ where: { sessionId: id.session, studentMembershipId: id.student } })).toBe(2);
  });

  it("a second waiting request on one test of one student; after an answer another may be asked", async () => {
    const ask = () => db.internalCorrection.create({ data: { schoolId: id.school, offeringId: id.offering, componentId: id.component, studentMembershipId: id.student, fromTenths: 120, toTenths: 210, reason: "ZZ typed 12 for 21", askedByUserId: id.user } });
    const first = await ask();
    await expect(ask()).rejects.toMatchObject(taken);
    await db.internalCorrection.update({ where: { id: first.id }, data: { status: "REFUSED", decidedAt: new Date(), decidedByUserId: id.user } });
    await ask();
  });

  it("one squad visit opening two cases for one student, and one case number given twice; cases with neither stand side by side", async () => {
    const visit = await db.examSquadVisit.create({ data: { schoolId: id.school, scheduleId: id.schedule, at: new Date(), byMembershipId: id.second, flagged: true }, select: { id: true } });
    const open = (studentMembershipId: string, more: { squadVisitId?: string; number?: string } = {}) =>
      db.malpractice.create({ data: { schoolId: id.school, sessionId: id.session, scheduleId: id.schedule, studentMembershipId, note: "ZZ", reportedByUserId: id.user, ...more }, select: { id: true } });
    const flagged = await open(id.student, { squadVisitId: visit.id, number: "ZZ-1" });
    await expect(open(id.student, { squadVisitId: visit.id })).rejects.toMatchObject(taken);
    await expect(open(id.second, { number: "ZZ-1" })).rejects.toMatchObject(taken);
    await open(id.second, { squadVisitId: visit.id });
    await open(id.second);
    await open(id.second);
    // The case outlives the visit it came from.
    await db.examSquadVisit.delete({ where: { id: visit.id } });
    expect(await db.malpractice.findUniqueOrThrow({ where: { id: flagged.id }, select: { squadVisitId: true } })).toEqual({ squadVisitId: null });
  });

  it("a second registration of one student, and one cycle of an accreditation entered twice; a re-assessment inside it is a row of its own", async () => {
    const register = () => db.universityRegistration.create({ data: { schoolId: id.school, studentMembershipId: id.student, sentOn: "2026-09-01", updatedByUserId: id.user } });
    await register();
    await expect(register()).rejects.toMatchObject(taken);
    const cycle = (cycleNumber: number, reassessment = false) => db.accreditationRecord.create({ data: { schoolId: id.school, body: "NAAC", cycleNumber, reassessment, createdByUserId: id.user } });
    await cycle(1);
    await cycle(2);
    await expect(cycle(2)).rejects.toMatchObject(taken);
    await cycle(2, true);
    await expect(cycle(2, true)).rejects.toMatchObject(taken);
  });
});
