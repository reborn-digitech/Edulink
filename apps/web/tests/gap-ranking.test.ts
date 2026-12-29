/**
 * The estimate for the national ranking (NIRF), three faults of the college review of 22 December 2026, each held by
 * its entry's own example:
 *
 *   RANK-08    the graduation part read last-semester passes, not who finished in the stated time, and every teacher counted
 *   RANK-09    a management institute was scored, and given a band, by the Colleges list
 *   EXTRA-Q13  the pages read the accreditation cycle's five years, the sheet its three; no cycle, no figure at home
 *
 * Scratch ZZ colleges of this suite's own, removed after by the ids collected. The year read is over: 2025-26.
 */
import { randomUUID } from "node:crypto";
import * as React from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { renderToStaticMarkup } from "react-dom/server";
import { iqacOverviewSchema, naacSimulationSchema, nirfInsightsSchema, TEACHERS_COUNTED_KIND } from "@edulink/contracts";
import { NirfInsightsSection } from "@/components/iqac/insights-nirf";
import { finishedInTime } from "@/lib/final-year-results";
import { translator } from "@/lib/i18n/dictionary";
import { facultyRecords, iqacOverview } from "@/lib/iqac";
import { buildFiling } from "@/lib/iqac-filings";
import { listScenarios, nirfInsights, saveScenario, simulateNaacDoor } from "@/lib/iqac-insights";
import type { ActiveContext } from "@/lib/session";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
(globalThis as { React?: typeof React }).React = React;
const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const YEAR = 2025;
const schools: string[] = [];
const users: string[] = [];
const companies: string[] = [];
const id = () => `zzgr${randomUUID().replaceAll("-", "")}`;
const at = (day: string) => new Date(`${day}T12:00:00.000Z`);

async function college(name: string, nirfCategory: string | null): Promise<string> {
  const n = schools.length + 1;
  const s = await db.school.create({ data: { name: `ZZ Gap ranking ${name} ${STAMP}`, slug: `zz-gap-ranking-${n}-${STAMP}`, code: `ZGR${n}${TAIL}`, contactEmail: `zz-gap-ranking-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", nirfCategory, isTestFixture: true }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "PLACEMENT", "IQAC", "EXAMS"].map((module) => ({ schoolId: s.id, module })) });
  return s.id;
}
async function people(schoolId: string, role: string, count: number, leftOn?: string): Promise<string[]> {
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r) => ({ id: r.user, name: `ZZ Gap ${role} ${r.user.slice(-4)}`, email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId, role: role as never, status: "ACTIVE" as const, leftAt: leftOn ? at(leftOn) : null })) });
  return rows.map((r) => r.membership);
}
async function teachers(schoolId: string, count: number, o: { qualification?: string; appointment?: string; joinedOn?: string; leftOn?: string } = {}): Promise<string[]> {
  const made = await people(schoolId, "FACULTY", count, o.leftOn);
  await db.facultyRecord.createMany({ data: made.map((membershipId) => ({ schoolId, membershipId, designation: "ASSISTANT_PROFESSOR", appointment: o.appointment ?? "REGULAR", highestQualification: o.qualification ?? "PG", joinedOn: o.joinedOn ?? "2015-07-01" })) });
  return made;
}
async function programme(schoolId: string, code: string, data: { level?: string; durationYears: number; regulator: string; stream: string; intake: number }) {
  const departmentId = (await db.department.create({ data: { schoolId, code: `D${code}`, name: `ZZ Gap ${code} department` }, select: { id: true } })).id;
  const programmeId = (await db.programme.create({ data: { schoolId, departmentId, code, name: `ZZ Gap ${code}`, level: "UG", ...data }, select: { id: true } })).id;
  const schemeId = (await db.scheme.create({ data: { schoolId, programmeId, name: `ZZ Gap ${code} scheme`, effectiveYear: 2020 }, select: { id: true } })).id;
  return { programmeId, schemeId };
}
type Programme = Awaited<ReturnType<typeof programme>>;
const seat = (schoolId: string, p: Programme, students: string[], entryYear: number) => db.studentProgramme.createMany({ data: students.map((studentMembershipId) => ({ schoolId, studentMembershipId, programmeId: p.programmeId, schemeId: p.schemeId, entryYear })) });
const paper = async (schoolId: string, p: Programme, code: string, semester: number) => (await db.course.create({ data: { schoolId, schemeId: p.schemeId, code, name: `ZZ ${code}`, semester }, select: { id: true } })).id;
/** The results of one examination of an academic year, published: each student's paper and how it ended. */
async function results(schoolId: string, year: number, name: string, rows: [student: string, course: string, status: string][], outOn = `${year + 1}-06-20`): Promise<string> {
  const term = (await db.academicTerm.findFirst({ where: { schoolId, academicYear: `${year}-${String(year + 1).slice(2)}` }, select: { id: true } })) ?? (await db.academicTerm.create({ data: { schoolId, name: `ZZ Gap even ${year}`, academicYear: `${year}-${String(year + 1).slice(2)}`, startsOn: `${year + 1}-01-05`, endsOn: `${year + 1}-05-31`, registrationOpensOn: `${year + 1}-01-05`, registrationClosesOn: `${year + 1}-01-05` }, select: { id: true } }));
  const sessionId = (await db.examSession.create({ data: { schoolId, name: `ZZ ${name}`, termId: term.id, status: "PUBLISHED" }, select: { id: true } })).id;
  const runId = (await db.resultRun.create({ data: { schoolId, sessionId, number: 1, status: "PUBLISHED", publishedAt: at(outOn), computedByUserId: "zz" }, select: { id: true } })).id;
  await db.courseResult.createMany({ data: rows.map(([studentMembershipId, courseId, status]) => ({ schoolId, runId, studentMembershipId, courseId, creditsTenths: 40, totalMilli: 50_000, maxMilli: 100_000, grade: status === "PASS" ? "B" : "F", pointsTenths: status === "PASS" ? 70 : 0, status })) });
  return sessionId;
}
async function placed(schoolId: string, students: string[]) {
  const company = await db.company.create({ data: { name: `ZZ Gap Ranking Works ${companies.length} ${STAMP}`, identifier: `ZZGR${companies.length}${STAMP}`, pointOfContact: "ZZ" }, select: { id: true } });
  companies.push(company.id);
  const drive = await db.drive.create({ data: { schoolId, companyId: company.id, kind: "ON_CAMPUS", title: "ZZ Gap drive", packageMinRupees: 600_000, packageMaxRupees: 600_000, createdByUserId: "zz" }, select: { id: true } });
  await db.offer.createMany({ data: students.map((studentMembershipId) => ({ schoolId, driveId: drive.id, studentMembershipId, packageRupees: 600_000, kind: "JOB", byUserId: "zz" })) });
}
const cycle = (schoolId: string) => db.accreditationCycle.create({ data: { schoolId, framework: "AFFILIATED_UG", institutionType: "AFFILIATED_UG", windowFrom: "2021-06-01", windowTo: "2026-05-31", status: "OPEN" }, select: { id: true } });
const desk = async (schoolId: string, role = "IQAC"): Promise<ActiveContext> => {
  const [membershipId] = await people(schoolId, role, 1);
  return { user: { id: (await db.membership.findUniqueOrThrow({ where: { id: membershipId }, select: { userId: true } })).userId, name: "ZZ Gap", preferredName: null }, schoolId, membershipId, role } as unknown as ActiveContext;
};
/** A line of the sheet: what stands after these words. */
const said = (body: string, words: string) => body.split("\r\n").filter((l) => l.includes(words));
const t = translator("en");

afterAll(async () => {
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (companies.length) await db.company.deleteMany({ where: { id: { in: companies } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("RANK-08: who finished in the stated time, and which teachers count", () => {
  const c = {} as { school: string; iqac: ActiveContext; office: ActiveContext; ba: Programme; last: string; batch: Record<number, string[]>; regular: string[] };

  beforeAll(async () => {
    c.school = await college("arts", "COLLEGE");
    c.iqac = await desk(c.school);
    c.office = await desk(c.school, "ADMIN");
    c.ba = await programme(c.school, "BA", { durationYears: 3, regulator: "UGC", stream: "ARTS", intake: 80 });
    const early = await paper(c.school, c.ba, "ZZ301", 3);
    c.last = await paper(c.school, c.ba, "ZZ601", 6);
    c.batch = {};
    // Of each batch: finished; passed the last semester and still owes an old paper; failed the last semester; left on the way.
    for (const [passing, finished, owing, failed, left] of [[2024, 42, 6, 8, 14], [2025, 42, 6, 8, 14], [2026, 36, 4, 8, 12]] as const) {
      const all = await people(c.school, "STUDENT", finished + owing + failed);
      const gone = await people(c.school, "STUDENT", left, `${passing - 2}-08-10`);
      c.batch[passing] = [...all, ...gone];
      await seat(c.school, c.ba, c.batch[passing]!, passing - 3);
      await results(c.school, passing - 2, `sem 3 for ${passing}`, all.map((s, i) => [s, early, i >= finished && i < finished + owing ? "FAIL" : "PASS"]));
      await results(c.school, passing - 1, `sem 6 of ${passing}`, all.map((s, i) => [s, c.last, i < finished + owing ? "PASS" : "FAIL"]));
    }
    c.regular = [...(await teachers(c.school, 4, { qualification: "PHD" })), ...(await teachers(c.school, 5))];
  }, 240_000);

  it("RANK-08: of 200 admitted 120 finished on time, so 60 per cent and 30 marks, not 85 per cent of the last semester's passes and 40", async () => {
    const f = await buildFiling(c.school, "NIRF", YEAR, null);
    expect(f.figures.GUE).toBe(30);
    expect(said(f.body, "GUE").join("\n")).toContain("60");
    expect(await finishedInTime(c.school, [2024, 2025, 2026], "Asia/Kolkata")).toMatchObject([{ batchYear: 2024, admitted: 70, finished: 42 }, { batchYear: 2025, admitted: 70, finished: 42 }, { batchYear: 2026, admitted: 60, finished: 36 }]);
    expect(said(f.body, "Admitted / finished in the stated time").map((l) => l.split(",").at(-1))).toEqual(["70 / 42", "70 / 42", "60 / 36"]);
    expect(f.body).toContain("3 of 3 years counted");
    const page = await nirfInsights(c.iqac);
    expect(page.inputs.passInTimePct).toBe(60);
    expect(page.parameters.find((p) => p.code === "GO")?.marks).toBe(30);
  }, 60_000);

  it("RANK-08: teachers without a master's degree or a qualification on record, and contract teachers of one semester, are not counted and are said", async () => {
    await teachers(c.school, 2, { qualification: "UG" });
    await teachers(c.school, 1, { qualification: "OTHER" });
    await people(c.school, "FACULTY", 3);
    await teachers(c.school, 1, { appointment: "CONTRACT" });
    await teachers(c.school, 1, { appointment: "CONTRACT", joinedOn: "2025-07-01", leftOn: "2025-11-15" });
    await teachers(c.school, 1, { appointment: "ADHOC", joinedOn: "2026-01-10" });
    // A regular teacher who came in January is no contract teacher, and counts.
    await teachers(c.school, 1, { joinedOn: "2026-01-10" });
    const f = await buildFiling(c.school, "NIRF", YEAR, null);
    expect(f.figures.faculty).toBe(11);
    const page = await nirfInsights(c.iqac);
    expect(page.inputs.faculty).toBe(11);
    expect(page.inputs.phdPct).toBeCloseTo((4 / 11) * 100, 6);
    expect(said(f.body, "not counted").map((l) => l.replace(/^TLR,FSR,"?|"$/g, "").replace(/"?,(\d+)$/, ": $1"))).toEqual(["Teachers not counted, no master's degree on record: 3", "Teachers not counted, no qualification on record: 3", "Contract teachers not counted, on the staff for one semester only: 2"]);
    expect(f.body).not.toContain("counted as full-time");
    // The sheet names no teacher as counted whom it has just said it does not count: of these, the regular one of January alone.
    expect(said(f.body, "Teachers counted who served part of a year")).toHaveLength(1);
    expect(f.body).not.toContain("Teachers with no joining date on record");
    // The marks are out of 30, 40, 20 and 30, never out of 4.
    expect(f.body).not.toContain("0–4");
    expect(page.basis?.lines.filter((l) => l.includes("eachers not counted"))).toEqual(["Teachers not counted, no master's degree on record: 3.", "Teachers not counted, no qualification on record: 3. Fill in their faculty records.", "Contract teachers not counted, on the staff for one semester of the year only: 2."]);
    const html = renderToStaticMarkup(NirfInsightsSection({ t, insights: page, role: "IQAC" }));
    expect(html).toContain("no qualification on record: 3");
    expect(html).toContain("2023-24, 2024-25 and 2025-26");
  }, 60_000);

  it("RANK-08: a teacher taken off the year is counted nowhere, and the ratio on the faculty records reads the same teachers", async () => {
    const ratio = async () => (await facultyRecords(c.office)).ratio.fullTime;
    const before = (await nirfInsights(c.iqac)).inputs.faculty!;
    const today = await ratio();
    const now = new Date().getUTCFullYear() - (new Date().getUTCMonth() < 5 ? 1 : 0);
    const off = (year: number) => db.filingWorksheet.create({ data: { schoolId: c.school, kind: TEACHERS_COUNTED_KIND, departmentId: "", year, itemsJson: JSON.stringify({ [c.regular[0]!]: "LISTED_ELSEWHERE" }) } });
    await off(YEAR);
    expect((await nirfInsights(c.iqac)).inputs.faculty).toBe(before - 1);
    expect(await ratio()).toBe(today);
    await off(now);
    expect(await ratio()).toBe(today - 1);
  }, 60_000);

  it("RANK-08: with one batch's results on record the average is over that one, and the page says so; with none there is no figure and no estimate for that part", async () => {
    const runs = (year: number) => db.resultRun.deleteMany({ where: { schoolId: c.school, courses: { some: { studentMembershipId: { in: c.batch[year]! }, courseId: c.last } } } });
    await runs(2024);
    await runs(2025);
    const one = await nirfInsights(c.iqac);
    expect(one.inputs.passInTimePct).toBe(60);
    expect(one.basis?.lines.join("\n")).toContain("1 of 3 years counted");
    await runs(2026);
    const none = await buildFiling(c.school, "NIRF", YEAR, null);
    expect(none.figures).not.toHaveProperty("GUE");
    expect(none.body).toContain("0 of 3 years counted");
    const page = await nirfInsights(c.iqac);
    expect(page.inputs.passInTimePct).toBeNull();
    expect(page.parameters.find((p) => p.code === "GO")).toMatchObject({ covered: 40 }); // the placement marks alone, of the 100
    // The college's own record of the graduations speaks where the university's results are not kept here.
    await db.programmeEnrolment.createMany({ data: c.batch[2026]!.map((studentMembershipId, i) => ({ schoolId: c.school, studentMembershipId, programmeId: c.ba.programmeId, yearOfEntry: 2023, category: "OPEN", quota: "CAP", status: i < 45 ? "COMPLETED" : "LEFT" })) });
    await db.membership.updateMany({ where: { id: { in: c.batch[2026]!.slice(0, 40) } }, data: { leftAt: at("2026-07-10") } });
    await db.membership.updateMany({ where: { id: { in: c.batch[2026]!.slice(40, 45) } }, data: { leftAt: at("2026-12-10") } });
    expect((await finishedInTime(c.school, [2026], "Asia/Kolkata"))[0]).toMatchObject({ admitted: 60, finished: 40, notKnown: 0, noFinals: [] });
  }, 120_000);
});

describe("RANK-08: one batch, student by student", () => {
  it("RANK-08: a paper passed in the same year's repeat is in time, one passed a year later is not; a lateral entrant belongs to the batch joined, a graduate now in the master's still counts, a cancelled admission does not", async () => {
    const s = await college("students", "COLLEGE");
    const bsc = await programme(s, "BSC", { durationYears: 3, regulator: "UGC", stream: "SCIENCE", intake: 60 });
    const msc = await programme(s, "MSC", { level: "PG", durationYears: 2, regulator: "UGC", stream: "SCIENCE", intake: 20 });
    const last = await paper(s, bsc, "ZZ602", 6);
    const [clean, repeated, late, lateral, gone, cancelled, master] = await people(s, "STUDENT", 7);
    await seat(s, bsc, [clean!, repeated!, late!, cancelled!], 2022);
    // The lateral entrant sat with the second year in 2023-24, so passes out with those admitted in 2022.
    const room = await db.class.create({ data: { schoolId: s, name: "ZZ Gap SY", gradeLevel: "2", joinCode: `ZGR${TAIL}` }, select: { id: true } });
    const second = await db.division.create({ data: { schoolId: s, classId: room.id, programmeId: bsc.programmeId, yearOfStudy: 2, academicYear: "2023-24" }, select: { id: true } });
    await seat(s, msc, [master!], 2025);
    await db.studentProgramme.create({ data: { schoolId: s, programmeId: bsc.programmeId, studentMembershipId: lateral!, schemeId: bsc.schemeId, entryYear: 2023, divisionId: second.id } });
    const enrol = (who: string, status: string) => ({ schoolId: s, studentMembershipId: who, programmeId: bsc.programmeId, yearOfEntry: 2022, category: "OPEN", quota: "CAP", status });
    // The one who left on the way holds no seat any more; the enrolment alone says so.
    await db.programmeEnrolment.createMany({ data: [enrol(gone!, "LEFT"), enrol(cancelled!, "CANCELLED"), enrol(master!, "COMPLETED")] });
    await results(s, 2024, "summer 2025", [[clean!, last, "PASS"], [repeated!, last, "FAIL"], [late!, last, "FAIL"], [lateral!, last, "PASS"], [master!, last, "PASS"]]);
    await results(s, 2024, "summer 2025 repeat", [[repeated!, last, "PASS"], [late!, last, "FAIL"]], "2025-08-01");
    await results(s, 2025, "winter 2025 repeat", [[late!, last, "PASS"]]);
    expect(await finishedInTime(s, [2025, 2027], "Asia/Kolkata")).toEqual([
      { batchYear: 2025, admitted: 6, finished: 4, notKnown: 0, heldBack: 0, noFinals: [] },
      { batchYear: 2027, admitted: 0, finished: 0, notKnown: 0, heldBack: 0, noFinals: [{ code: "MSC", students: 1 }] },
    ]);
  }, 60_000);

  it("RANK-08: a student moved to another programme is of that programme's batch alone, before and after leaving; one admitted afresh, or gone on to the master's, was admitted twice; one who finished a year late has a final result on record", async () => {
    const s = await college("moved", "COLLEGE");
    const [ba, bcom] = [await programme(s, "BAM", { durationYears: 3, regulator: "UGC", stream: "ARTS", intake: 60 }), await programme(s, "BCM", { durationYears: 3, regulator: "UGC", stream: "COMMERCE", intake: 60 })];
    const msc = await programme(s, "MAM", { level: "PG", durationYears: 2, regulator: "UGC", stream: "ARTS", intake: 20 });
    const last = await paper(s, ba, "ZZ603", 6);
    const [stayed, movedOn, afresh, master, late] = await people(s, "STUDENT", 5);
    await seat(s, ba, [stayed!, late!], 2022);
    await seat(s, bcom, [movedOn!], 2022);
    await seat(s, bcom, [afresh!], 2023);
    await seat(s, msc, [master!], 2025);
    const enrol = (who: string, p: Programme, yearOfEntry: number, status: string) => ({ schoolId: s, studentMembershipId: who, programmeId: p.programmeId, yearOfEntry, category: "OPEN", quota: "CAP", status });
    await db.programmeEnrolment.createMany({ data: [enrol(movedOn!, ba, 2022, "ACTIVE"), enrol(afresh!, ba, 2022, "LEFT"), enrol(afresh!, bcom, 2023, "ACTIVE"), enrol(master!, ba, 2022, "ACTIVE")] });
    await results(s, 2024, "summer 2025", [[stayed!, last, "PASS"], [master!, last, "PASS"]]);
    await results(s, 2025, "summer 2026", [[late!, last, "PASS"]]);
    const ofBa = { batchYear: 2025, admitted: 4, finished: 2, notKnown: 0 };
    expect((await finishedInTime(s, [2025], "Asia/Kolkata"))[0]).toMatchObject({ ...ofBa, noFinals: [{ code: "BCM", students: 1 }] });
    // The leaving closes every enrolment still open (college-records.ts), the old programme's too: no second graduate comes of it.
    await db.programmeEnrolment.updateMany({ where: { studentMembershipId: movedOn!, status: "ACTIVE" }, data: { status: "COMPLETED" } });
    await db.membership.update({ where: { id: movedOn! }, data: { leftAt: at("2025-07-10") } });
    expect((await finishedInTime(s, [2025], "Asia/Kolkata"))[0]).toMatchObject(ofBa);
  }, 60_000);
});

describe("RANK-09: the marks held are the Colleges list's alone", () => {
  it("RANK-09: a management institute of 600 seats and 30 teachers gets its facts and one sentence, no mark, no estimate and no band", async () => {
    const s = await college("management", "MANAGEMENT");
    const iqac = await desk(s);
    await programme(s, "MBA", { level: "PG", durationYears: 2, regulator: "AICTE", stream: "MANAGEMENT", intake: 300 });
    await teachers(s, 30);
    const f = await buildFiling(s, "NIRF", YEAR, null);
    for (const mark of ["FSR", "FQE", "GUE", "GPH", "WD"]) expect(f.figures).not.toHaveProperty(mark);
    expect(f.figures.faculty).toBe(30);
    expect(f.body).not.toMatch(/Provisional marks/);
    expect(said(f.body, "Sanctioned")[0] ?? said(f.body, "600")[0]).toContain("600");
    expect(f.body).toContain("No estimate is made");
    const page = nirfInsightsSchema.parse(await nirfInsights(iqac));
    expect(page).toMatchObject({ partial: 0, coveredMarks: 0, projected: null, band: null, nextBand: null, parameters: [], ranked: [], inputs: { faculty: 30, intake: 600 } });
    expect(page.basis?.noEstimate).toContain("Management");
    const html = renderToStaticMarkup(NirfInsightsSection({ t, insights: page, role: "IQAC" }));
    expect(html).toContain("the category “Management”, which has its own list.");
    expect(html).toContain("600");
    expect(html).not.toMatch(/Projected|%<\/td>/);
    const { id: cycleId } = await cycle(s);
    const home = iqacOverviewSchema.parse(await iqacOverview(iqac)).nirf;
    expect(home).toMatchObject({ partial: 0, coveredMarks: 0, parameters: [], basis: { noEstimate: page.basis!.noEstimate } });
    const sim = naacSimulationSchema.parse(await simulateNaacDoor(iqac, { cycleId }));
    expect(sim.nirf).toBeNull();
    expect(sim.inputs.nirf).toBeNull();
    expect(sim.nirfBasis?.noEstimate).toBe(page.basis!.noEstimate);
    // A scenario saved while the marks were still given opens without them.
    const { items } = await saveScenario(iqac, { kind: "NAAC", cycleId, name: "ZZ old", inputs: { facts: {}, ql: {}, nirf: page.inputs } });
    expect((await simulateNaacDoor(iqac, { scenarioId: items[0]!.id })).nirf).toBeNull();
  }, 60_000);

  it("RANK-09: a college that has chosen no category is asked for it, and gets no estimate until then", async () => {
    const s = await college("unnamed", null);
    const iqac = await desk(s);
    await teachers(s, 3);
    const page = await nirfInsights(iqac);
    expect(page.projected).toBeNull();
    expect(page.basis?.noEstimate).toContain("category");
    await db.school.update({ where: { id: s }, data: { nirfCategory: "COLLEGE" } });
    expect((await nirfInsights(iqac)).basis?.noEstimate).toBeNull();
  }, 60_000);
});

describe("EXTRA-Q13: the pages read the three years of the sheet", () => {
  it("EXTRA-Q13: five batches of 200, the first two with 100 placed and the last three with 160, give 32 marks everywhere, with a five-year cycle and without one", async () => {
    const s = await college("years", "COLLEGE");
    const iqac = await desk(s);
    const ba = await programme(s, "BAY", { durationYears: 3, regulator: "UGC", stream: "ARTS", intake: 200 });
    const got: string[] = [];
    for (const batch of [2022, 2023, 2024, 2025, 2026]) {
      const students = await people(s, "STUDENT", 200);
      await seat(s, ba, students, batch - 3);
      got.push(...students.slice(0, batch < 2024 ? 100 : 160));
    }
    await placed(s, got);
    const sheet = await buildFiling(s, "NIRF", YEAR, null);
    expect(sheet.figures.GPH).toBe(32);
    const go = (x: { parameters: { code: string; marks: number | null }[] }) => x.parameters.find((p) => p.code === "GO")?.marks;
    const { id: cycleId } = await cycle(s);
    const page = await nirfInsights(iqac);
    expect(go(page)).toBe(32);
    expect(page).toMatchObject({ windowFrom: "2023-06-01", windowTo: "2026-05-31", basis: { years: [2023, 2024, 2025], noEstimate: null } });
    const home = await iqacOverview(iqac);
    expect(go(home.nirf)).toBe(32);
    expect(home.nirf.basis?.lines[0]).toContain("2023-24, 2024-25 and 2025-26");
    const sim = await simulateNaacDoor(iqac, { cycleId });
    expect(sim.nirf?.subs.GPH).toBe(32);

    // With no accreditation cycle open the home gives the same marks as the page.
    await db.accreditationCycle.update({ where: { id: cycleId }, data: { status: "CLOSED" } });
    expect(go(await nirfInsights(iqac))).toBe(32);
    expect(go((await iqacOverview(iqac)).nirf)).toBe(32);
    await db.accreditationCycle.update({ where: { id: cycleId }, data: { status: "OPEN" } });

    // A saved scenario keeps its own figures and its own result.
    const saved = await saveScenario(iqac, { kind: "NAAC", cycleId, name: "ZZ kept", inputs: { ...sim.inputs, nirf: { ...sim.inputs.nirf!, placedPct: 68 } } });
    const again = await simulateNaacDoor(iqac, { scenarioId: saved.items[0]!.id });
    expect(again.nirf?.subs.GPH).toBe(27.2);
    expect((await listScenarios(iqac, { cycleId })).items[0]!.savedResult).toBe(saved.items[0]!.savedResult);
  }, 240_000);
});
