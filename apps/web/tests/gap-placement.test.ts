/**
 * Placement and internships of a college and the sheets made from them: six faults of the college review of
 * 22 December 2026, each held by its entry's own example.
 *
 *   RESEARCH-02  the NAAC progression share of an affiliated college divided by every final-year student, passed or not
 *   RANK-12      the NIRF file and the AICTE disclosure left out a batch nobody had published, and said nothing
 *   ACAD-11      a diploma holder who joined the second year fell in the batch after their own
 *   NBA-10       the placement cell's NBA sheet named no programme and used the general index for an MBA
 *   RESEARCH-08  500 older internships hid ten new proposals; a small department's old project hid behind 300 newer ones
 *   RESEARCH-09  an engineering internship after semester 3 was refused
 *
 * Scratch ZZ colleges of this suite's own, removed after by the ids collected.
 */
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { ActiveContext } from "@/lib/session";
import { gatherFacts, naacFacts } from "@/lib/iqac-facts";
import { evaluate } from "@/lib/iqac-rules";
import { holdParts, NAAC_WHOLES } from "@/lib/accreditation-insights";
import { buildFiling, disclosureDocument } from "@/lib/iqac-filings";
import { batchStudents, placementRecords } from "@/lib/placement-record";
import { placementExport, placementTable } from "@/lib/placement-analytics";
import { listInternships, proposeInternship } from "@/lib/placement-internships";
import { listProjects } from "@/lib/placement-projects";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const schools: string[] = [];
const users: string[] = [];
let n = 0;

async function college(name: string, kind = "COLLEGE"): Promise<string> {
  n += 1;
  const s = await db.school.create({ data: { name: `ZZ Gap placement ${name} ${STAMP}`, slug: `zz-gap-placement-${n}-${STAMP}`, code: `ZG${n}${TAIL}`, contactEmail: `zz-gap-placement-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: ["ACADEMICS", "PLACEMENT", "IQAC", "EXAMS"].map((module) => ({ schoolId: s.id, module })) });
  return s.id;
}
/** `count` people of one role at a college; their membership ids in order. */
async function people(schoolId: string, role: string, count: number, leftAt: Date | null = null): Promise<string[]> {
  const made: string[] = [];
  for (let i = 0; i < count; i += 1) {
    n += 1;
    made.push(`zzgp${STAMP}${n}`);
  }
  users.push(...made);
  await db.user.createMany({ data: made.map((id) => ({ id, name: `ZZ Gap ${role} ${id.slice(-4)}`, email: `${id}@test.invalid`, prefs: "{}" })) });
  await db.membership.createMany({ data: made.map((id) => ({ id: `${id}m`, userId: id, schoolId, role: role as never, status: "ACTIVE" as const, leftAt })) });
  return made.map((id) => `${id}m`);
}
const ctxOf = (schoolId: string, membershipId: string, role: string) => ({ user: { id: membershipId.slice(0, -1), name: "ZZ Gap", preferredName: null }, schoolId, membershipId, role }) as unknown as ActiveContext;

async function programme(schoolId: string, code: string, data: { level?: string; durationYears: number; regulator: string; stream: string }) {
  const departmentId = (await db.department.create({ data: { schoolId, code: `D${code}`, name: `ZZ Gap ${code} department` }, select: { id: true } })).id;
  const programmeId = (await db.programme.create({ data: { schoolId, departmentId, code, name: `ZZ Gap ${code}`, level: "UG", ...data }, select: { id: true } })).id;
  const schemeId = (await db.scheme.create({ data: { schoolId, programmeId, name: `ZZ Gap ${code} scheme`, effectiveYear: 2022 }, select: { id: true } })).id;
  return { departmentId, programmeId, schemeId };
}
const seat = (schoolId: string, p: { programmeId: string; schemeId: string }, students: string[], entryYear: number, more: Record<string, unknown> = {}) =>
  db.studentProgramme.createMany({ data: students.map((studentMembershipId) => ({ schoolId, studentMembershipId, programmeId: p.programmeId, schemeId: p.schemeId, entryYear, ...more })) });
async function drive(schoolId: string): Promise<string> {
  n += 1;
  const company = await db.company.create({ data: { name: `ZZ Gap Works ${n} ${STAMP}`, identifier: `ZZGAP${n}${STAMP}`, pointOfContact: "ZZ" }, select: { id: true } });
  companies.push(company.id);
  return (await db.drive.create({ data: { schoolId, companyId: company.id, kind: "ON_CAMPUS", title: "ZZ Gap drive", packageMinRupees: 600_000, packageMaxRupees: 600_000, createdByUserId: "zz" }, select: { id: true } })).id;
}
const companies: string[] = [];
const offer = (schoolId: string, driveId: string, students: string[], packageRupees = 600_000) => db.offer.createMany({ data: students.map((studentMembershipId) => ({ schoolId, driveId, studentMembershipId, packageRupees, byUserId: "zz" })) });
const profile = (schoolId: string, students: string[], data: { higherStudies?: boolean; entrepreneur?: boolean }) => db.placementProfile.createMany({ data: students.map((studentMembershipId) => ({ schoolId, studentMembershipId, ...data })) });

afterAll(async () => {
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (companies.length) await db.company.deleteMany({ where: { id: { in: companies } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("RESEARCH-02: an affiliated college's progression is counted among the final-year students who passed", () => {
  it("RESEARCH-02: 100 in the final year, 80 passed, 50 of them placed or in higher study is 62.5 per cent, and a student without a final result is said", async () => {
    const s = await college("affiliated");
    const ba = await programme(s, "BA", { durationYears: 3, regulator: "UGC", stream: "ARTS" });
    const students = await people(s, "STUDENT", 100);
    await seat(s, ba, students, 2023);
    const d = await drive(s);
    await offer(s, d, students.slice(0, 40));
    await profile(s, students.slice(40, 50), { higherStudies: true });
    const early = (await db.course.create({ data: { schoolId: s, schemeId: ba.schemeId, code: "ZZ101", name: "ZZ First", semester: 1 }, select: { id: true } })).id;
    const final = (await db.course.create({ data: { schoolId: s, schemeId: ba.schemeId, code: "ZZ601", name: "ZZ Last", semester: 6 }, select: { id: true } })).id;
    const term = (await db.academicTerm.create({ data: { schoolId: s, name: "ZZ Gap sem 6", academicYear: "2025–26", startsOn: "2026-01-05", endsOn: "2026-05-31", registrationOpensOn: "2026-01-05", registrationClosesOn: "2026-01-05" }, select: { id: true } })).id;
    const session = (await db.examSession.create({ data: { schoolId: s, name: "ZZ Gap summer 2026", termId: term, status: "PUBLISHED" }, select: { id: true } })).id;
    const run = (await db.resultRun.create({ data: { schoolId: s, sessionId: session, number: 1, status: "PUBLISHED", publishedAt: new Date("2026-05-25T06:00:00Z"), computedByUserId: "zz" }, select: { id: true } })).id;
    const row = (studentMembershipId: string, courseId: string, status: string) => ({ schoolId: s, runId: run, studentMembershipId, courseId, creditsTenths: 40, totalMilli: 50_000, maxMilli: 100_000, grade: status === "PASS" ? "B" : "F", pointsTenths: status === "PASS" ? 70 : 0, status });
    await db.courseResult.createMany({ data: students.flatMap((id, i) => [row(id, early, "PASS"), row(id, final, i < 80 ? "PASS" : "FAIL")]) });

    // The report first, as the college reads it.
    expect((await buildFiling(s, "AQAR", 2025, null)).figures["5.2.1"]).toBe(62.5);
    const g = naacFacts("AFFILIATED_UG", await gatherFacts(s, "2025-06-01", "2026-05-31", {}));
    expect(evaluate("PROGRESSION_PCT", g.facts).value).toBe(62.5);
    expect(g.facts.outgoingPassed).toBe(80);
    expect(g.reasons.outgoingPassed).toBeUndefined();
    // The table of the final year itself, which the engineering board asks for, stays all 100.
    expect((await placementTable(s, 2026)).finalYear).toBe(100);
    expect(g.facts.outgoing).toBe(100);
    expect(evaluate("PROGRESSION_PCT", naacFacts("AUTONOMOUS", await gatherFacts(s, "2025-06-01", "2026-05-31", {})).facts).value).toBe(50);

    // The simulator holds the students placed to those who passed, as it holds them to the final year elsewhere.
    expect(holdParts(NAAC_WHOLES, { placed: 95, higherStudies: 0, outgoing: 100, outgoingPassed: 80 }, "placed").placed).toBe(80);

    // Two of those who passed have no result of the last semester on the platform: still counted, and said.
    await db.courseResult.deleteMany({ where: { runId: run, courseId: final, studentMembershipId: { in: students.slice(78, 80) } } });
    const missing = naacFacts("AFFILIATED_UG", await gatherFacts(s, "2025-06-01", "2026-05-31", {}));
    expect(missing.facts.outgoingPassed).toBe(80);
    expect(missing.reasons.outgoingPassed).toBe("results:2");
    const aqar = await buildFiling(s, "AQAR", 2025, null);
    expect(aqar.figures["5.2.1"]).toBe(62.5);
    expect(aqar.body).toContain("Final-year students with no final result on the platform, counted as passed: 2");
  }, 120_000);
});

describe("RANK-12: every batch is in the ranking file and the disclosure, published or not", () => {
  it("RANK-12: 2025 published with 60 of 100 and 2026 unpublished with 80 of 100 are both printed, the second marked, beside a score of 28", async () => {
    const s = await college("ranking");
    // A mark is given in the Colleges category alone (RANK-09).
    await db.school.update({ where: { id: s }, data: { nirfCategory: "COLLEGE" } });
    const ba = await programme(s, "MBAR", { level: "PG", durationYears: 2, regulator: "AICTE", stream: "MANAGEMENT" });
    const b2025 = await people(s, "STUDENT", 100);
    const b2026 = await people(s, "STUDENT", 100);
    await seat(s, ba, b2025, 2023);
    await seat(s, ba, b2026, 2024);
    const d = await drive(s);
    await offer(s, d, b2025.slice(0, 60));
    await offer(s, d, b2026.slice(0, 80));
    await db.placementSeason.create({ data: { schoolId: s, batchYear: 2025, finalYear: 100, placed: 60, higherStudies: 0, entrepreneurs: 0, offers: 60, medianSalaryRupees: 600_000, computedByUserId: "zz" } });

    const nirf = await buildFiling(s, "NIRF", 2025, null);
    expect(nirf.figures.GPH).toBe(28);
    const ofBatches = nirf.body.split("\r\n").filter((l) => l.includes("Batch 20"));
    const lines = ofBatches.filter((l) => l.includes("Graduating students"));
    expect(lines).toHaveLength(2);
    // These offers carry no mark (RESEARCH-01): counted, and said beside each batch.
    expect(ofBatches.filter((l) => l.includes("has not marked as a job or an internship")).map((l) => l.split(",").at(-1))).toEqual(["60", "80"]);
    expect(lines[0]).toContain("100 / 60 / 0 / 600000");
    expect(lines[0]).not.toContain("not yet published");
    expect(lines[1]).toContain("100 / 80 / 0 / 600000");
    expect(lines[1]).toContain("not yet published by the placement cell");

    const rows = async () => (await disclosureDocument(s, 2025)).document.sections.find((x) => x.heading === "Placement and higher studies")!.table!.rows;
    expect(await rows()).toEqual([["2025", 100, 60, 0, 600_000], ["2026 (not yet published by the placement cell)", 100, 80, 0, 600_000]]);
    // Offers after the publishing: the figures as they stand, and the line says that they changed.
    await offer(s, d, b2025.slice(60, 65));
    expect((await rows())[0]).toEqual(["2025 (changed since the placement cell published it)", 100, 65, 0, 600_000]);
  }, 120_000);

  it("RANK-12: a college without the placement module is not said to have placed nobody of a batch", async () => {
    const s = await college("no module");
    await db.schoolModule.deleteMany({ where: { schoolId: s, module: "PLACEMENT" } });
    const mba = await programme(s, "MBAN", { level: "PG", durationYears: 2, regulator: "AICTE", stream: "MANAGEMENT" });
    await seat(s, mba, await people(s, "STUDENT", 3), 2024);
    // The paper says so in words, where it had a table's head with nothing under it.
    const said = (await disclosureDocument(s, 2025)).document.sections.find((x) => x.heading === "Placement and higher studies")!;
    expect([said.table, said.paragraphs]).toEqual([undefined, ["Not recorded in the platform"]]);
    expect((await buildFiling(s, "NIRF", 2025, null)).body).not.toContain("Batch 2026");
  }, 60_000);
});

describe("ACAD-11: a student who joined the second year is of the batch they finish with", () => {
  it("ACAD-11: joined year two of a four-year degree in 2026: the batch of 2029, this year and the next", async () => {
    const s = await college("lateral");
    const be = await programme(s, "BE", { durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" });
    const [lateral, regular, second] = (await people(s, "STUDENT", 3)) as [string, string, string];
    const division = async (yearOfStudy: number, academicYear: string) => {
      const klass = await db.class.create({ data: { schoolId: s, name: `ZZ Gap Y${yearOfStudy}`, gradeLevel: String(yearOfStudy), joinCode: `ZG${TAIL}${yearOfStudy}${academicYear.slice(2, 4)}` }, select: { id: true } });
      return (await db.division.create({ data: { schoolId: s, classId: klass.id, programmeId: be.programmeId, yearOfStudy, academicYear }, select: { id: true } })).id;
    };
    const y2 = await division(2, "2026–27");
    await seat(s, be, [lateral], 2026, { yearOfStudy: 2, semester: 3, divisionId: y2 });
    await seat(s, be, [regular], 2026, { divisionId: await division(1, "2026–27") });
    await seat(s, be, [second], 2025, { yearOfStudy: 2, semester: 3, divisionId: y2 });
    const batch = async (y: number) => (await batchStudents(s, y)).map((x) => x.id).sort();
    expect(await batch(2029)).toEqual([lateral, second].sort());
    expect(await batch(2030)).toEqual([regular]);
    const records = await placementRecords(s, [lateral, regular, second]);
    expect([lateral, regular, second].map((id) => records.get(id)!.batchYear)).toEqual([2029, 2030, 2029]);
    // The NBA sheet of 2030 has one student admitted to the first year in 2026, not two.
    const [tpo] = (await people(s, "TPO", 1)) as [string];
    const sheet = (await placementExport(ctxOf(s, tpo, "TPO"), "NBA", 2030)).csv.split("\n").map((l) => l.split(","));
    expect(sheet.find((r) => r[0] === "2030" && r[1] === "ZZ Gap BE")!.slice(2, 4)).toEqual(["1", "1"]);
    // Moved up to the third year a year later: still 2029.
    await db.studentProgramme.update({ where: { studentMembershipId: lateral }, data: { yearOfStudy: 3, semester: 5, divisionId: await division(3, "2027–28") } });
    expect(await batch(2029)).toEqual([lateral, second].sort());
  }, 60_000);
});

describe("NBA-10: the NBA sheet names each programme, and an MBA's index follows the management formula", () => {
  it("NBA-10: 60 admitted, 50 in the final year, 30 placed, 4 in higher studies, 6 with own ventures is 0.687, not 0.80", async () => {
    const s = await college("management");
    const mba = await programme(s, "MBA", { level: "PG", durationYears: 2, regulator: "AICTE", stream: "MANAGEMENT" });
    const be = await programme(s, "BEN", { durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" });
    const stayed = await people(s, "STUDENT", 50);
    const left = await people(s, "STUDENT", 10, new Date("2024-12-01T06:00:00Z"));
    await seat(s, mba, [...stayed, ...left], 2024);
    const engineers = await people(s, "STUDENT", 10);
    await seat(s, be, engineers, 2022);
    const d = await drive(s);
    await offer(s, d, stayed.slice(0, 29));
    await offer(s, d, [stayed[29]!], 1_800_000);
    await offer(s, d, engineers.slice(0, 5));
    await profile(s, stayed.slice(30, 34), { higherStudies: true });
    await profile(s, [...stayed.slice(34, 40), engineers[5]!], { entrepreneur: true });
    const [tpo] = (await people(s, "TPO", 1)) as [string];
    const sheet = (await placementExport(ctxOf(s, tpo, "TPO"), "NBA", 2026)).csv.trim().split("\n").map((l) => l.split(","));
    const at = (row: string[], col: string) => row[sheet[0]!.indexOf(col)];
    const of2026 = sheet.slice(1).filter((r) => r[0] === "2026");
    expect(of2026.map((r) => at(r, "programme"))).toEqual(["ZZ Gap BEN", "ZZ Gap MBA", "ALL PROGRAMMES (whole college)"]);
    const [ben, mbaRow, whole] = of2026 as [string[], string[], string[]];
    expect(at(mbaRow, "admitted_first_year")).toBe("60");
    expect(at(mbaRow, "final_year_students_N")).toBe("50");
    // 30 + 4 + 1.2 x 6 = 41.2, over the 60 admitted.
    expect(at(mbaRow, "placement_index")).toBe("0.687");
    expect(at(mbaRow, "highest_salary_rupees")).toBe("1800000");
    // Engineering keeps its own: 5 placed and 1 venture over the 10 in the final year.
    expect(at(ben, "placement_index")).toBe("0.6");
    expect(at(whole, "final_year_students_N")).toBe("60");
    expect(at(whole, "placed_X")).toBe("35");
  }, 60_000);
});

describe("RESEARCH-08: what waits for an approver is never behind what is done", () => {
  it("RESEARCH-08: 505 older internships and 10 new proposals: the ten come first, the count is 515 and the rest is on the next page", async () => {
    const s = await college("long list");
    const [student] = (await people(s, "STUDENT", 1)) as [string];
    const [tpo] = (await people(s, "TPO", 1)) as [string];
    const row = (status: string, i: number) => ({ schoolId: s, studentMembershipId: student, companyName: `ZZ Gap Co ${status} ${i}`, kind: "INDUSTRY", fromKey: "2026-05-01", toKey: "2026-06-30", hours: 240, windowSemester: 4, supervisorName: "ZZ", status });
    await db.internship.createMany({ data: [...Array.from({ length: 505 }, (_, i) => row(["APPROVED", "CREDITED", "EVALUATED"][i % 3]!, i)), ...Array.from({ length: 10 }, (_, i) => row("PROPOSED", i))] });
    const first = await listInternships(ctxOf(s, tpo, "TPO"));
    expect(first.internships.filter((i) => i.status === "PROPOSED")).toHaveLength(10);
    expect(first.internships.slice(0, 10).every((i) => i.status === "PROPOSED")).toBe(true);
    expect(first).toMatchObject({ total: 515, page: 1, pages: 2 });
    const second = await listInternships(ctxOf(s, tpo, "TPO"), 2);
    expect(second.internships).toHaveLength(15);
    expect(new Set([...first.internships, ...second.internships].map((i) => i.id)).size).toBe(515);
    // A head who supervises one of them finds it on the first page of their own supervision list, however long the college's is.
    const [hod] = (await people(s, "HOD", 1)) as [string];
    const own = await db.internship.create({ data: { ...row("REFUSED", 999), facultyMembershipId: hod } });
    const supervised = await listInternships(ctxOf(s, hod, "HOD"), 1, true);
    expect(supervised.internships.map((i) => i.id)).toEqual([own.id]);
    expect(supervised).toMatchObject({ total: 1, pages: 1 });
  }, 60_000);

  it("RESEARCH-08: a head of a small department still reads its project once the college has 300 newer ones", async () => {
    const s = await college("projects");
    const small = await programme(s, "SM", { durationYears: 3, regulator: "UGC", stream: "SCIENCE" });
    const big = await programme(s, "BG", { durationYears: 3, regulator: "UGC", stream: "ARTS" });
    const [mine, other] = (await people(s, "STUDENT", 2)) as [string, string];
    const [hod, guide] = (await people(s, "HOD", 2)) as [string, string];
    await seat(s, small, [mine], 2024);
    await seat(s, big, [other], 2024);
    await db.department.update({ where: { id: small.departmentId }, data: { hodMembershipId: hod } });
    const project = (title: string, student: string, createdAt: Date) => ({ schoolId: s, title, guideMembershipId: guide, studentMembershipIds: JSON.stringify([student]), createdByUserId: "zz", createdAt });
    await db.project.createMany({ data: [project("ZZ Gap old project", mine, new Date("2024-08-01T06:00:00Z")), ...Array.from({ length: 300 }, (_, i) => project(`ZZ Gap newer ${i}`, other, new Date(Date.UTC(2026, 0, 1, 0, i))))] });
    expect((await listProjects(ctxOf(s, hod, "HOD"))).projects.map((p) => p.title)).toEqual(["ZZ Gap old project"]);
  }, 60_000);
});

describe("RESEARCH-09: the council's internship schedule is a suggestion", () => {
  it("RESEARCH-09: an engineering student's internship after semester 3 is taken, and one past the programme's last semester is not", async () => {
    const s = await college("schedule");
    const be = await programme(s, "BET", { durationYears: 4, regulator: "AICTE", stream: "ENGINEERING" });
    const [student] = (await people(s, "STUDENT", 1)) as [string];
    await seat(s, be, [student], 2024);
    const after = (windowSemester: number) => proposeInternship(ctxOf(s, student, "STUDENT"), { companyName: "ZZ Gap Works", kind: "INDUSTRY", from: "2025-12-01", to: "2025-12-31", hours: 160, windowSemester, supervisorName: "ZZ Sup" });
    expect(await after(3)).toMatchObject({ windowSemester: 3, rule: "AICTE", creditsMax: 20 });
    await expect(after(9)).rejects.toMatchObject({ key: "placement.refuseInternshipSemester" });
  }, 60_000);
});
