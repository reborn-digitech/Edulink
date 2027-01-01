/**
 * THE GROUND OF THE SECOND WAVE, QUALITY (26 Dec 2026, migration college_wave_two_quality): what the database itself
 * holds, whatever the functions written on it do. Two of these rules are partial unique indexes written by hand, which
 * Prisma neither shows nor compares, so only a case can say that they are there.
 *
 * One ZZ college of this file's own, removed after with everything under it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const STAMP = Date.now();
const id = { school: "", user: "", student: "", second: "", staff: "", programme: "", course: "", offering: "", cycle: "", item: "" };
const taken = { code: "P2002" };
const pick = { select: { id: true } } as const;

beforeAll(async () => {
  id.school = (await db.school.create({ data: { name: `ZZ Ground Q ${STAMP}`, slug: `zz-groundq-${STAMP}`, code: `ZQ${String(STAMP).slice(-6)}`, contactEmail: `zz-groundq-${STAMP}@test.invalid`, kind: "COLLEGE", isTestFixture: true }, ...pick })).id;
  const schoolId = id.school;
  const person = async (who: string, role: string) => {
    id.user = (await db.user.create({ data: { name: `ZZ Ground Q ${who}`, email: `zz-groundq-${who}-${STAMP}@test.invalid`, isTestFixture: true }, ...pick })).id;
    return (await db.membership.create({ data: { userId: id.user, schoolId, role, status: "ACTIVE" }, ...pick })).id;
  };
  id.student = await person("one", "STUDENT");
  id.second = await person("two", "STUDENT");
  id.staff = await person("staff", "FACULTY");
  const department = await db.department.create({ data: { schoolId, code: "ZZ", name: "ZZ Department" }, ...pick });
  id.programme = (await db.programme.create({ data: { schoolId, departmentId: department.id, code: "ZZ", name: "ZZ Programme", level: "UG", durationYears: 3, regulator: "UGC" }, ...pick })).id;
  const scheme = await db.scheme.create({ data: { schoolId, programmeId: id.programme, name: "ZZ 2026", effectiveYear: 2026 }, ...pick });
  id.course = (await db.course.create({ data: { schoolId, schemeId: scheme.id, code: "ZZ1", name: "ZZ Course", semester: 1 }, ...pick })).id;
  const term = await db.academicTerm.create({ data: { schoolId, name: "ZZ Term", academicYear: "2026-27", startsOn: "2026-07-01", endsOn: "2026-12-01", registrationOpensOn: "2026-06-01", registrationClosesOn: "2026-06-30" }, ...pick });
  id.offering = (await db.courseOffering.create({ data: { schoolId, termId: term.id, courseId: id.course }, ...pick })).id;
  id.cycle = (await db.accreditationCycle.create({ data: { schoolId, framework: "AFFILIATED_UG", institutionType: "COLLEGE", windowFrom: "2021-06-01", windowTo: "2026-05-31" }, ...pick })).id;
  id.item = (await db.researchItem.create({ data: { schoolId, kind: "PROJECT", title: "ZZ Project", year: 2026 }, ...pick })).id;
});

afterAll(async () => {
  if (id.school) await db.school.deleteMany({ where: { id: id.school } });
  await db.user.deleteMany({ where: { email: { startsWith: "zz-groundq-", endsWith: `-${STAMP}@test.invalid` } } });
  await db.$disconnect();
});

describe("what the database refuses", () => {
  it("the same proof twice on one metric; the same file stands beside it on another metric, another list, or as a link", async () => {
    const proof = (over: Record<string, unknown> = {}) => db.metricProof.create({ data: { schoolId: id.school, cycleId: id.cycle, framework: "AFFILIATED_UG", metricCode: "2.2.1", title: "ZZ", fileId: "zz-proof", byUserId: id.user, ...over } });
    await proof();
    await expect(proof()).rejects.toMatchObject(taken);
    await proof({ metricCode: "2.2.2" });
    await proof({ framework: "AFFILIATED_2023" });
    await proof({ fileId: null, link: "https://example.test/a" });
    await expect(proof({ fileId: null, link: "https://example.test/a" })).rejects.toMatchObject(taken);
    await proof({ fileId: null, link: "https://example.test/b" });
    expect(await db.metricProof.count({ where: { schoolId: id.school } })).toBe(5);
  });

  it("the same outside job, batch total, line of a project's money, and examination twice", async () => {
    const schoolId = id.school;
    const job = () => db.outsideJob.create({ data: { schoolId, studentMembershipId: id.student, employer: "ZZ Office", role: "Clerk", source: "GOVERNMENT", recordedByUserId: id.user } });
    await job();
    await expect(job()).rejects.toMatchObject(taken);
    const total = () => db.placementBatchTotal.create({ data: { schoolId, programmeId: id.programme, batchYear: 2022, outgoing: 60, placed: 30, higherStudies: 10, proofFileId: "zz-total", enteredByUserId: id.user } });
    await total();
    await expect(total()).rejects.toMatchObject(taken);
    // A grant past the 32-bit limit of about two crore rupees is held whole.
    const money = (reference: string) => db.researchMoney.create({ data: { schoolId, researchItemId: id.item, kind: "RECEIVED", year: 2026, onDay: "2026-06-01", amountPaise: 5_000_000_000n, reference, createdByUserId: id.user } });
    expect((await money("ZZ/1")).amountPaise).toBe(5_000_000_000n);
    await expect(money("ZZ/1")).rejects.toMatchObject(taken);
    await money("ZZ/2");
    const passed = (studentMembershipId: string) => db.studentAchievement.create({ data: { schoolId, studentMembershipId, kind: "EXAMINATION", code: "NET", event: "June 2026", year: 2026, createdByUserId: id.user } });
    await passed(id.student);
    await expect(passed(id.student)).rejects.toMatchObject(taken);
    await passed(id.second);
  });

  it("one student placed twice by one press, and a second row for one week", async () => {
    const schoolId = id.school;
    const agencyId = (await db.fieldAgency.create({ data: { schoolId, name: "ZZ Agency", city: "ZZ City" }, ...pick })).id;
    const place = () => db.fieldPlacement.create({ data: { schoolId, offeringId: id.offering, studentMembershipId: id.student, agencyId, fromKey: "2026-07-06", toKey: "2026-11-30", createdByUserId: id.user }, ...pick });
    const placementId = (await place()).id;
    await expect(place()).rejects.toMatchObject(taken);
    const week = () => db.fieldWeek.create({ data: { schoolId, placementId, weekOf: "2026-07-06", hours: 7.5 } });
    await week();
    await expect(week()).rejects.toMatchObject(taken);
  });

  it("a cadet's number twice in one unit; students with no number yet stand side by side", async () => {
    const schoolId = id.school;
    const join = (studentMembershipId: string, enrolmentNumber: string | null) => db.corpsEnrolment.create({ data: { schoolId, studentMembershipId, corps: "NCC", enrolledOn: "2026-07-01", enrolmentNumber }, ...pick });
    const first = await join(id.student, null);
    const second = await join(id.second, null);
    await db.corpsEnrolment.update({ where: { id: first.id }, data: { enrolmentNumber: "ZZ/1" } });
    await expect(db.corpsEnrolment.update({ where: { id: second.id }, data: { enrolmentNumber: "ZZ/1" } })).rejects.toMatchObject(taken);
  });

  it("a counsellor named twice while the first stands, one of the staff and an outside one; once ended, named again", async () => {
    const schoolId = id.school;
    const name = (over: Record<string, unknown>) => db.counsellor.create({ data: { schoolId, qualification: "ZZ", sinceDay: "2026-07-01", createdByUserId: id.user, ...over }, ...pick });
    for (const who of [{ membershipId: id.staff }, { outsideName: "ZZ Outside" }]) {
      const first = await name(who);
      await expect(name(who)).rejects.toMatchObject(taken);
      await db.counsellor.update({ where: { id: first.id }, data: { endedDay: "2026-12-01" } });
      await name(who);
    }
    await name({ outsideName: "ZZ Another" });
    expect(await db.counsellor.count({ where: { schoolId, endedDay: null } })).toBe(3);
  });

  it("a second claim for one injury on one policy, the same policy twice for one period; the college's other policy has its own claim", async () => {
    const schoolId = id.school;
    const cover = (fromOn: string) => db.insuranceCover.create({ data: { schoolId, insurer: "ZZ Insurer", policyNumber: "ZZ-1", fromOn, toOn: "2027-06-30", createdByUserId: id.user }, ...pick });
    const coverId = (await cover("2026-07-01")).id;
    await expect(cover("2026-07-01")).rejects.toMatchObject(taken);
    const other = (await cover("2027-07-01")).id;
    const incidentId = (await db.incident.create({ data: { schoolId, studentMembershipId: id.student, reportedByMembershipId: id.staff, kind: "INJURY", severity: "MINOR", occurredAt: new Date(), title: "ZZ", body: "ZZ" }, ...pick })).id;
    const claim = (status: string, on = coverId) => db.insuranceClaim.create({ data: { schoolId, coverId: on, incidentId, status, createdByUserId: id.user } });
    await claim("TOLD");
    await expect(claim("NOT_NEEDED")).rejects.toMatchObject(taken);
    await claim("CLAIMED", other);
  });

  it("one number for two letters of a year, a case, a request, a gate pass and a camera's place", async () => {
    const schoolId = id.school;
    const letter = (direction: string, year: number) => db.letter.create({ data: { schoolId, direction, year, number: 1, onDay: `${year}-01-02`, party: "ZZ", subject: "ZZ", createdByUserId: id.user } });
    await letter("IN", 2026);
    await expect(letter("IN", 2026)).rejects.toMatchObject(taken);
    await letter("OUT", 2026);
    await letter("IN", 2027);
    const court = () => db.courtCase.create({ data: { schoolId, court: "ZZ High Court", number: "ZZ 1/2026", subject: "ZZ", createdByUserId: id.user } });
    await court();
    await expect(court()).rejects.toMatchObject(taken);
    const request = () => db.informationRequest.create({ data: { schoolId, year: 2026, number: 1, receivedOn: "2026-12-01", applicant: "ZZ", subject: "ZZ", createdByUserId: id.user } });
    await request();
    await expect(request()).rejects.toMatchObject(taken);
    const pass = () => db.gateEntry.create({ data: { schoolId, dayKey: "2026-12-01", passNumber: 1, kind: "VISITOR", byUserId: id.user } });
    await pass();
    await expect(pass()).rejects.toMatchObject(taken);
    // Goods that only went out have no hour of coming in, and nothing makes one up.
    const out = await db.gateEntry.create({ data: { schoolId, dayKey: "2026-12-01", passNumber: 2, kind: "GOODS", goods: "ZZ", outAt: new Date(), byUserId: id.user } });
    expect(out.inAt).toBeNull();
    const camera = () => db.camera.create({ data: { schoolId, place: "ZZ Gate" } });
    await camera();
    await expect(camera()).rejects.toMatchObject(taken);
  });
});

describe("what stays when what it hangs on goes", () => {
  it("what an accreditation board asked outlives the programme it was asked of, and is then tied to none", async () => {
    const schoolId = id.school;
    const department = await db.department.create({ data: { schoolId, code: "ZQ", name: "ZZ Second" }, ...pick });
    const programmeId = (await db.programme.create({ data: { schoolId, departmentId: department.id, code: "ZQ", name: "ZZ Second", level: "UG", durationYears: 4, regulator: "AICTE" }, ...pick })).id;
    const award = await db.collegeApproval.create({ data: { schoolId, kind: "NBA_AWARD", body: "NBA", createdByUserId: id.user }, ...pick });
    const point = await db.collegeApprovalPoint.create({ data: { schoolId, approvalId: award.id, kind: "DEFICIENCY", text: "ZZ", receivedOn: "2026-12-01", programmeId, criterion: "5", grade: "W", createdByUserId: id.user }, ...pick });
    await db.programme.delete({ where: { id: programmeId } });
    expect(await db.collegeApprovalPoint.findUnique({ where: { id: point.id }, select: { programmeId: true, criterion: true } })).toEqual({ programmeId: null, criterion: "5" });
  });

  it("a letter outlives its case, its request and the letter it answers; a project outlives its course", async () => {
    const schoolId = id.school;
    const day = { onDay: "2026-12-02", party: "ZZ", subject: "ZZ", createdByUserId: id.user };
    const courtCase = await db.courtCase.create({ data: { schoolId, court: "ZZ", number: "2", subject: "ZZ", createdByUserId: id.user }, ...pick });
    const request = await db.informationRequest.create({ data: { schoolId, year: 2025, number: 9, receivedOn: "2025-12-01", applicant: "ZZ", subject: "ZZ", createdByUserId: id.user }, ...pick });
    const asked = await db.letter.create({ data: { schoolId, direction: "IN", year: 2025, number: 90, ...day }, ...pick });
    const answer = await db.letter.create({ data: { schoolId, direction: "OUT", year: 2025, number: 91, answersId: asked.id, courtCaseId: courtCase.id, informationRequestId: request.id, ...day }, ...pick });
    await db.letter.delete({ where: { id: asked.id } });
    await db.courtCase.delete({ where: { id: courtCase.id } });
    await db.informationRequest.delete({ where: { id: request.id } });
    expect(await db.letter.findUnique({ where: { id: answer.id }, select: { answersId: true, courtCaseId: true, informationRequestId: true } })).toEqual({ answersId: null, courtCaseId: null, informationRequestId: null });
    const project = await db.project.create({ data: { schoolId, title: "ZZ", guideMembershipId: id.staff, courseId: id.course, createdByUserId: id.user }, ...pick });
    await db.courseOffering.deleteMany({ where: { id: id.offering } });
    await db.course.delete({ where: { id: id.course } });
    expect(await db.project.findUnique({ where: { id: project.id }, select: { courseId: true } })).toEqual({ courseId: null });
  });
});
