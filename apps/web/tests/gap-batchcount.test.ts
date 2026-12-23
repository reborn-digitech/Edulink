/**
 * The figures of the engineering accreditation report, read from the college's records (gaps of the college side, the
 * piece "batchcount", 23 December 2026). The cases of the paper: 1, 13, 14, 23, 24, 25 and 26, and with them who is
 * counted where, what the college may type, and who may read a report's row.
 *
 * Two scratch ZZ colleges of this suite's own, their rows written straight to the tables and removed after by the ids
 * collected here. The day is handed in, so the figures do not move with the day the suite runs. The seats' answers are
 * stood in for: a letter's number where LETTERS names the course and the year, else the number typed on the course.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import type { NbaFigure, NbaFormat, NbaSetUp } from "@edulink/contracts";
import { NBA_COLLEGE_SCOPE, nbaSetUpSchema } from "@edulink/contracts";
import { nbaCollegeFacts, nbaFormatFor, nbaReportFacts, nbaReportYear, nbaSuggested, readNbaReport } from "@/lib/nba-facts";
import { firstYearTeachers, nbaProgrammeMarks } from "@/lib/nba-rules";
import { everyAdmission } from "@/lib/final-year-results";
import { passedOutcome, placementTable } from "@/lib/placement-analytics";
import { batchStudents, finishedBefore, passingYear, yearJoined } from "@/lib/placement-record";

const letters = vi.hoisted(() => new Map<string, number>());
vi.mock("@/lib/approval-seats", async (original) => ({
  ...(await original<typeof import("@/lib/approval-seats")>()),
  approvedSeats: async () => (p: { id: string; intake: number }, year: number) => {
    const seats = letters.get(`${p.id}|${year}`);
    return { seats: seats ?? p.intake, letter: null, letterOn: null, typed: false, from: seats === undefined ? "typed" : "letter", approvalId: null, body: null, missing: seats === undefined ? ["AICTE"] : [] };
  },
}));

const db = new PrismaClient();
const STAMP = Date.now();
const schools: string[] = [];
const users: string[] = [];
const companies: string[] = [];
const id = () => `zzgbc${randomUUID().replaceAll("-", "").slice(0, 20)}`;
const at = (day: string) => new Date(`${day}T09:00:00.000Z`);
const TODAY = "2026-12-15";
const YEAR = 2026;

async function college(name: string): Promise<string> {
  const s = await db.school.create({ data: { name: `ZZ Gap batchcount ${name} ${STAMP}`, slug: `zz-gap-batchcount-${name.toLowerCase()}-${STAMP}`, code: `ZBC${name.slice(0, 1)}${String(STAMP).slice(-6)}`, contactEmail: `zz-gap-batchcount-${name.toLowerCase()}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind: "COLLEGE", isTestFixture: true, streamsJson: JSON.stringify(["ENGINEERING", "SCIENCE"]) }, select: { id: true } });
  schools.push(s.id);
  return s.id;
}
async function person(schoolId: string, role: string, name: string, leftOn: string | null = null): Promise<string> {
  const user = id();
  const membership = id();
  users.push(user);
  await db.user.create({ data: { id: user, name: `ZZ ${name}`, email: `${user}@test.invalid`, prefs: "{}" } });
  await db.membership.create({ data: { id: membership, userId: user, schoolId, role: role as never, status: "ACTIVE", leftAt: leftOn ? at(leftOn) : null } });
  return membership;
}
type Course = { id: string; scheme: string; department: string };
async function programme(schoolId: string, department: string, code: string, level: string, durationYears: number, intake: number): Promise<Course> {
  const p = await db.programme.create({ data: { schoolId, departmentId: department, code, name: `ZZ ${code}`, level, durationYears, intake, regulator: "AICTE", stream: "ENGINEERING" }, select: { id: true } });
  const scheme = await db.scheme.create({ data: { schoolId, programmeId: p.id, name: `ZZ scheme ${code}`, effectiveYear: 2018 }, select: { id: true } });
  return { id: p.id, scheme: scheme.id, department };
}
const c = { school: "", mech: "", civil: "", be: {} as Course, mtech: {} as Course, bca: {} as Course, dip: {} as Course, allied: {} as Course };
type Entry = { kind?: string | null; joined?: number | null; seatKind?: string | null; status?: string; leftOn?: string; divisionId?: string; enrolledIn?: Course };
async function student(p: Course, entryYear: number, name: string, o: Entry = {}): Promise<string> {
  const m = await person(c.school, "STUDENT", name, o.leftOn ?? null);
  await db.studentProgramme.create({ data: { schoolId: c.school, studentMembershipId: m, programmeId: p.id, schemeId: p.scheme, entryYear, entryKind: o.kind === undefined ? "FIRST_YEAR" : o.kind, entryYearOfStudy: o.joined ?? null, divisionId: o.divisionId ?? null } });
  await db.programmeEnrolment.create({ data: { schoolId: c.school, studentMembershipId: m, programmeId: (o.enrolledIn ?? p).id, yearOfEntry: entryYear, category: "OPEN", quota: "CAP", seatKind: o.seatKind === undefined ? "OPEN" : o.seatKind, status: o.status ?? "ACTIVE" } });
  return m;
}
async function teacher(name: string, o: { joinedOn?: string | null; leftOn?: string; department?: string | null; designation?: string; qualification?: string; master?: boolean | null; appointment?: string; role?: string } = {}): Promise<string> {
  const m = await person(c.school, o.role ?? "FACULTY", name, o.leftOn ?? null);
  const departmentId = o.department === undefined ? c.mech : o.department;
  await db.facultyRecord.create({ data: { schoolId: c.school, membershipId: m, designation: o.designation ?? "ASSISTANT_PROFESSOR", appointment: o.appointment ?? "REGULAR", highestQualification: o.qualification ?? "PG", masterInEngineering: o.master === undefined ? true : o.master, joinedOn: o.joinedOn === undefined ? "2015-07-01" : o.joinedOn, departmentId } });
  return m;
}
const setUp = (o: Partial<NbaSetUp> = {}): NbaSetUp => nbaSetUpSchema.parse({ engineeringProgrammeIds: [c.be.id, c.mtech.id], seatKindsAboveApproved: ["TFWS"], ...o });
const facts = async (o: { setUp?: Partial<NbaSetUp>; figures?: NbaFigure[]; format?: NbaFormat; year?: number; today?: string } = {}) =>
  (await nbaReportFacts(c.school, c.be.id, { year: o.year ?? YEAR, format: o.format ?? "TIER2_2025", setUp: setUp(o.setUp), figures: o.figures ?? [] }, o.today ?? TODAY))!;
const own = (f: Awaited<ReturnType<typeof facts>>) => f.figures.programmes.find((p) => p.id === c.be.id)!.batches;

const T: Record<string, string> = {};
const S: Record<string, string> = {};
const terms = new Map<string, string>();
const papers = new Map<number, string>();
/** A published main examination of one semester's paper: each student's status and grade point. */
async function result(year: number, half: "ODD" | "EVEN", publishedOn: string, rows: [student: string, semester: number, status: string, sgpa: number | null][], kind = "REGULAR") {
  const session = await db.examSession.create({ data: { schoolId: c.school, name: `ZZ ${year} ${half} ${kind} ${publishedOn}`, termId: terms.get(`${year}|${half}`)!, kind, status: "PUBLISHED" }, select: { id: true } });
  const run = await db.resultRun.create({ data: { schoolId: c.school, sessionId: session.id, number: 1, status: "PUBLISHED", computedByUserId: users[0]!, publishedAt: at(publishedOn) }, select: { id: true } });
  for (const [m, semester, status, sgpa] of rows) {
    await db.courseResult.create({ data: { schoolId: c.school, runId: run.id, studentMembershipId: m, courseId: papers.get(semester)!, creditsTenths: 40, totalMilli: 60_000, maxMilli: 100_000, grade: "B", pointsTenths: 70, status: status === "PASS" ? "PASS" : "FAIL" } });
    await db.termResult.create({ data: { schoolId: c.school, runId: run.id, termId: terms.get(`${year}|${half}`)!, studentMembershipId: m, sgpaHundredths: sgpa === null ? null : sgpa * 100, creditsAttemptedTenths: 40, creditsEarnedTenths: 40, status } });
  }
}

beforeAll(async () => {
  c.school = await college("Main");
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT"].map((module) => ({ schoolId: c.school, module })) });
  c.mech = (await db.department.create({ data: { schoolId: c.school, code: "MECH", name: "ZZ Mechanical" }, select: { id: true } })).id;
  c.civil = (await db.department.create({ data: { schoolId: c.school, code: "CIV", name: "ZZ Civil" }, select: { id: true } })).id;
  c.be = await programme(c.school, c.mech, "BE", "UG", 4, 120);
  c.mtech = await programme(c.school, c.mech, "MTECH", "PG", 2, 30);
  c.bca = await programme(c.school, c.mech, "BCA", "UG", 3, 60);
  c.dip = await programme(c.school, c.mech, "DIP", "DIPLOMA", 3, 60);
  c.allied = await programme(c.school, c.civil, "BECIV", "UG", 4, 60);
  // The college keeps its records here from 2022-23.
  for (const y of [2022, 2023, 2024, 2025, 2026])
    for (const [half, from, to] of [["ODD", `${y}-07-15`, `${y}-12-10`], ["EVEN", `${y + 1}-01-10`, `${y + 1}-05-31`]] as const)
      terms.set(`${y}|${half}`, (await db.academicTerm.create({ data: { schoolId: c.school, name: `ZZ ${half} ${y}`, academicYear: `${y}–${String(y + 1).slice(2)}`, startsOn: from, endsOn: to, registrationOpensOn: from, registrationClosesOn: from }, select: { id: true } })).id);
  for (let semester = 1; semester <= 8; semester += 1) papers.set(semester, (await db.course.create({ data: { schoolId: c.school, schemeId: c.be.scheme, code: `ZB${semester}`, name: `ZZ paper ${semester}`, semester, creditsL: 4 }, select: { id: true } })).id);
  for (const y of [2025, 2026]) letters.set(`${c.be.id}|${y}`, 60);

  /* The batch of 2025. */
  S.first = await student(c.be, 2025, "First");
  S.kept = await student(c.be, 2025, "Kept terms");
  S.failed = await student(c.be, 2025, "Failed");
  S.away = await student(c.be, 2025, "Left in the first year", { status: "LEFT", leftOn: "2025-11-20" });
  S.waiver = await student(c.be, 2025, "Fee waiver", { seatKind: "TFWS" });
  await student(c.be, 2025, "Cancelled", { status: "CANCELLED" });
  await student(c.be, 2025, "No kind of seat", { seatKind: null });
  await student(c.be, 2025, "No way of entry", { kind: null });
  await student(c.be, 2025, "Transferred in", { kind: "TRANSFER", joined: 1 });
  // Of the same batch, a year later: a diploma holder, one on a left-over seat, one transferred, one of multiple entry.
  S.lateral = await student(c.be, 2026, "Diploma holder", { kind: "LATERAL", joined: 2 });
  await student(c.be, 2026, "Left-over seat", { kind: "SECOND_YEAR_VACANT" });
  await student(c.be, 2026, "Transferred to second", { kind: "TRANSFER", joined: 2 });
  await student(c.be, 2026, "Multiple entry", { kind: "MULTIPLE_ENTRY", joined: 2 });
  // Nothing recorded, but the class of 2026-27 is a second-year one.
  const klass = await db.class.create({ data: { schoolId: c.school, name: `ZZ SY ${STAMP}`, joinCode: `ZBC${STAMP}` }, select: { id: true } });
  const division = await db.division.create({ data: { schoolId: c.school, classId: klass.id, programmeId: c.be.id, yearOfStudy: 2, academicYear: "2026–27" }, select: { id: true } });
  S.shown = await student(c.be, 2026, "Shown by the class", { kind: null, divisionId: division.id });
  // Admitted to the B.E. and since moved to the civil course.
  S.moved = await student(c.allied, 2025, "Moved to civil");
  await db.programmeEnrolment.create({ data: { schoolId: c.school, studentMembershipId: S.moved, programmeId: c.be.id, yearOfEntry: 2025, category: "OPEN", quota: "CAP" } });
  /* The batch of 2026: one student. The batch of 2023: one, with no offer and no word on record. */
  await student(c.be, 2026, "Newcomer");
  S.running = await student(c.be, 2023, "Final year now");

  /* The batch of 2022, which finished in 2026. */
  S.job = await student(c.be, 2022, "Job", { status: "COMPLETED", leftOn: "2026-07-20" });
  S.intern = await student(c.be, 2022, "Intern", { status: "COMPLETED", leftOn: "2026-07-20" });
  S.higher = await student(c.be, 2022, "Higher study", { status: "COMPLETED", leftOn: "2026-07-20" });
  S.late = await student(c.be, 2022, "A year late", { status: "COMPLETED", leftOn: "2027-08-01" });
  S.quiet = await student(c.be, 2022, "Nothing on record");
  /* A batch of 2021: on record, though the college kept no term of 2021-22. */
  S.before = await student(c.be, 2021, "Before the college joined", { status: "COMPLETED", leftOn: "2025-07-10" });

  /* The first year of 2025-26. May's result came out on 10 July 2026. */
  await result(2025, "ODD", "2026-01-20", [[S.first, 1, "PASS", 8], [S.kept, 1, "PASS", 7], [S.failed, 1, "FAIL", 3], [S.away, 1, "FAIL", 2], [S.moved, 1, "PASS", 6]]);
  await result(2025, "EVEN", "2026-07-10", [[S.first, 2, "PASS", 9], [S.kept, 2, "ATKT", 6], [S.failed, 2, "FAIL", 4]]);
  // The second year of 2025-26 has its odd semester alone.
  await result(2024, "EVEN", "2025-07-01", [[S.running, 4, "PASS", 7]]);
  await result(2025, "ODD", "2026-01-21", [[S.running, 5, "PASS", 7]]);

  const company = await db.company.create({ data: { name: `ZZ Company ${STAMP}`, identifier: `zz-gap-batchcount-${STAMP}`, pointOfContact: "ZZ" }, select: { id: true } });
  companies.push(company.id);
  const drive = await db.drive.create({ data: { schoolId: c.school, companyId: company.id, kind: "CAMPUS", title: "ZZ drive", packageMinRupees: 0, packageMaxRupees: 0, createdByUserId: users[0]! }, select: { id: true } });
  await db.offer.createMany({ data: [[S.job, null], [S.intern, "INTERNSHIP"]].map(([m, kind]) => ({ schoolId: c.school, driveId: drive.id, studentMembershipId: m!, packageRupees: 500_000, kind, byUserId: users[0]! })) });
  await db.placementProfile.create({ data: { schoolId: c.school, studentMembershipId: S.higher, higherStudies: true } });

  /* The teachers. */
  T.long = await teacher("Professor", { designation: "PROFESSOR", qualification: "PHD" });
  T.onTime = await teacher("Joined on 31 August", { joinedOn: "2025-08-31" });
  T.late = await teacher("Joined on 1 October", { joinedOn: "2025-10-01", master: null });
  T.marched = await teacher("Left on 15 March", { leftOn: "2026-03-15" });
  T.undated = await teacher("No joining day", { joinedOn: null, designation: "ASSOCIATE_PROFESSOR", master: false });
  T.fresh = await teacher("Joined in July 2026", { joinedOn: "2026-07-01" });
  T.visiting = await teacher("Visiting", { appointment: "VISITING" });
  T.civil = await teacher("Civil", { department: c.civil, joinedOn: "2022-07-01" });
  T.principal = await teacher("Principal of the college", { role: "PRINCIPAL", designation: "PRINCIPAL", qualification: "PHD" });
}, 240_000);

afterAll(async () => {
  for (const s of schools) await db.school.delete({ where: { id: s } });
  if (companies.length) await db.company.deleteMany({ where: { id: { in: companies } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
}, 120_000);

describe("the year, and the format", () => {
  it("a report going in on 15 September 2026 is for 2025-26, one of 15 October for 2026-27", () => {
    expect(["2026-09-15", "2026-09-30", "2026-10-01", "2026-10-15", "2027-03-01", "2027-07-01"].map(nbaReportYear)).toEqual([2025, 2025, 2026, 2026, 2026, 2026]);
  });

  it("autonomous since 2024-25: Tier I from 2027-28; no letter with a first session: the coordinator chooses", () => {
    const since = [{ fromSession: 2024, toSession: null, validUntil: null }];
    expect([2025, 2026, 2027, 2030].map((y) => nbaFormatFor(since, y, 4))).toEqual(["TIER2_2025", "TIER2_2025", "TIER1_2024", "TIER1_2024"]);
    expect(nbaFormatFor([], 2027, 4)).toBeNull();
    expect(nbaFormatFor([{ fromSession: null, toSession: null, validUntil: null }], 2027, 4)).toBeNull();
    // Autonomy that ended before the batch entered, by its last session or its last day.
    expect(nbaFormatFor([{ fromSession: 2014, toSession: 2023, validUntil: null }], 2027, 4)).toBe("TIER2_2025");
    expect(nbaFormatFor([{ fromSession: 2014, toSession: null, validUntil: "2024-05-31" }], 2027, 4)).toBe("TIER2_2025");
  });

  it("a new report starts from the department's engineering courses and the college's letter", async () => {
    expect(await nbaSuggested(c.school, c.be.id, 2027)).toMatchObject({ format: null });
    const letter = await db.collegeApproval.create({ data: { schoolId: c.school, kind: "AUTONOMY", body: "UGC", state: "APPLIED", fromSession: 2024, createdByUserId: users[0]! }, select: { id: true } });
    expect((await nbaSuggested(c.school, c.be.id, 2027))!.format).toBeNull();
    await db.collegeApproval.update({ where: { id: letter.id }, data: { state: "GRANTED" } });
    const s = (await nbaSuggested(c.school, c.be.id, 2027))!;
    expect(s.format).toBe("TIER1_2024");
    // A BCA under the engineering stream cannot be told from a B.E.: the coordinator takes it off. No diploma, no other department.
    expect([...s.setUp.engineeringProgrammeIds].sort()).toEqual([c.be.id, c.mtech.id, c.bca.id].sort());
    expect(s.setUp.seatKindsAboveApproved).toEqual(["TFWS"]);
    expect(await nbaSuggested(schools[1] ?? "another", c.be.id, 2027)).toBeNull();
  });
});

describe("a student's batch", () => {
  const seat = (o: Partial<Parameters<typeof passingYear>[0]> = {}) => ({ entryYear: 2026, divisionId: null, entryKind: null, entryYearOfStudy: null, programme: { durationYears: 4 }, ...o });

  it("a diploma holder who joins the second year in 2026 finishes in 2029", async () => {
    expect(passingYear(seat({ entryKind: "LATERAL" }), new Map())).toBe(2029);
    expect(passingYear(seat({ entryKind: "TRANSFER", entryYearOfStudy: 2 }), new Map())).toBe(2029);
    expect(passingYear(seat({ entryKind: "FIRST_YEAR" }), new Map())).toBe(2030);
    const ids = async (y: number) => (await batchStudents(c.school, y)).map((s) => s.id);
    expect(await ids(2029)).toContain(S.lateral);
    expect(await ids(2030)).not.toContain(S.lateral);
  });

  it("the recorded way in goes before what the class shows", () => {
    const divisions = new Map([["d", { yearOfStudy: 2, academicYear: "2026–27" }]]);
    expect(yearJoined(seat({ divisionId: "d" }), divisions)).toBe(2);
    expect(yearJoined(seat({ divisionId: "d", entryKind: "FIRST_YEAR" }), divisions)).toBe(1);
    // A transfer whose year nobody recorded is read from the class.
    expect(yearJoined(seat({ divisionId: "d", entryKind: "TRANSFER" }), divisions)).toBe(2);
  });

  it("with no way of entry on record the year is the one it was before", () => {
    // The rule as it stood before the way of entry was recorded.
    const before = (s: { entryYear: number; divisionId: string | null; programme: { durationYears: number } }, d: { yearOfStudy: number; academicYear: string } | undefined) => {
      const year = d ? Number(d.academicYear.slice(0, 4)) : NaN;
      const skipped = d && year >= s.entryYear ? Math.max(0, d.yearOfStudy - (year - s.entryYear + 1)) : 0;
      return s.entryYear + s.programme.durationYears - skipped;
    };
    for (const yearOfStudy of [1, 2, 3, 4, 5])
      for (const academicYear of ["2023–24", "2025-26", "2026–27", "2027-28", "2029–30", "none"])
        for (const divisionId of ["d", "gone", null]) {
          const d = { yearOfStudy, academicYear };
          expect(passingYear(seat({ divisionId }), new Map([["d", d]]))).toBe(before(seat({ divisionId }), divisionId === "d" ? d : undefined));
        }
  });
});

describe("the students of a batch", () => {
  it("each stands on one line; a cancelled admission on none", async () => {
    const f = await facts();
    // First, kept terms, failed, left in the first year, no kind of seat, no way of entry, transferred in.
    expect(own(f)[2025]).toMatchObject({ FIRST_YEAR_ENTRANTS: 7, SUPERNUMERARY_ENTRANTS: 1, LATERAL_ENTRANTS: 4 });
    expect(f.missing.seatKindNotSaid).toBe(1);
    // The one whose class shows the second year is not among the first-year entrants.
    expect(f.missing.entryNotSaid).toEqual({ students: 2, asLater: 1 });
    expect(f.movedToOtherCourse).toEqual([{ year: 2025, students: 1 }]);
    expect(own(f)[2026]).toMatchObject({ FIRST_YEAR_ENTRANTS: 1, SUPERNUMERARY_ENTRANTS: 0 });
    // Multiple entry is read with the batch's passing in time: the report for the year after this batch finishes.
    expect(own(await facts({ year: 2030 }))[2025]!.MULTIPLE_ENTRANTS).toBe(1);
  });

  it("no letter for 2024: the year stays open, with the typed 120 beside it", async () => {
    const f = await facts();
    expect(f.seats.find((s) => s.programmeId === c.be.id && s.year === 2024)).toMatchObject({ seats: 120, from: "typed", known: false, missing: ["AICTE"] });
    const m = nbaProgrammeMarks("TIER2_2025", YEAR, f.figures)["4.1"];
    expect(m.marks).toBeNull();
    expect(m.missing).toContainEqual({ year: 2024, figure: "APPROVED_SEATS", why: "NOT_RECORDED" });
    expect(own(f)[2025]!.APPROVED_SEATS).toBe(60);
  });

  it("graduates in time: not the one a year late, nor the one of whom nothing is on record", async () => {
    const f = await facts();
    expect(own(f)[2022]).toMatchObject({ FIRST_YEAR_ENTRANTS: 5, GRADUATED_IN_TIME: 3 });
    expect(f.missing.endNotKnown).toEqual([{ year: 2022, students: 1 }]);
  });

  it("a batch with no final result and no graduate on record is not known, and not nought", async () => {
    // The batch of 2023 finishes in 2026-27: read in the report of 2027-28.
    expect(own(await facts({ year: 2027 }))[2023]).toMatchObject({ FIRST_YEAR_ENTRANTS: 1, GRADUATED_IN_TIME: null });
  });

  it("an internship is not a job; a batch with nothing on record is not known", async () => {
    const f = await facts();
    expect(own(f)[2022]).toMatchObject({ FINAL_YEAR_STUDENTS: 5, PLACED: 1, HIGHER_STUDY: 1, OWN_BUSINESS: 0 });
    expect(f.missing.offersNotMarked).toEqual([{ year: 2022, offers: 1 }]);
    expect(own(await facts({ year: 2027 }))[2023]).toMatchObject({ FINAL_YEAR_STUDENTS: 1, PLACED: null, HIGHER_STUDY: null });
  });
});

describe("the department's other courses", () => {
  const withBca = { engineeringProgrammeIds: [] as string[] };
  const bca = (f: Awaited<ReturnType<typeof facts>>) => f.figures.programmes.find((p) => p.id === c.bca.id)!.batches;
  const ofBca = (f: Awaited<ReturnType<typeof facts>>) => f.typable.filter((x) => x.programmeId === c.bca.id);
  beforeAll(() => {
    withBca.engineeringProgrammeIds = [c.be.id, c.mtech.id, c.bca.id];
  });

  it("the second-year entrants of a course with no records of its own are typed for that course, and read for it alone", async () => {
    const f = await facts({ setUp: withBca });
    const years = ofBca(f).map((x) => x.year);
    expect(years.length).toBeGreaterThan(2);
    expect(ofBca(f).every((x) => x.item === "5.1" && x.figure === "LATERAL_ENTRANTS")).toBe(true);
    expect(bca(f)[2024]!.LATERAL_ENTRANTS).toBeNull();
    // A master's has none, and the programme's own are typed under 4.2 with no course named.
    expect(f.typable.filter((x) => x.programmeId !== undefined).every((x) => x.programmeId === c.bca.id)).toBe(true);

    const typed: NbaFigure[] = [{ item: "5.1", figure: "LATERAL_ENTRANTS", year: 2024, value: 6, programmeId: c.bca.id }];
    const g = await facts({ setUp: withBca, figures: typed });
    expect(bca(g)[2024]!.LATERAL_ENTRANTS).toBe(6);
    expect(g.typed).toEqual(typed);
    // The teachers required, which 5.2, 5.3 and 5.5 divide by, come from the same students.
    expect(g.itemsWithTypedYears).toEqual(["5.1", "5.2", "5.3", "5.5"]);
    // Another course's number, and one that names no course, are not taken for it.
    const wrong = await facts({ setUp: withBca, figures: [{ ...typed[0]!, programmeId: c.allied.id }, { item: "4.2", figure: "LATERAL_ENTRANTS", year: 2024, value: 9 }] });
    expect(bca(wrong)[2024]!.LATERAL_ENTRANTS).toBeNull();
  });

  it("a course that began in 2025 had no seats and no students before, and nothing is asked of those years", async () => {
    const o = { setUp: { ...withBca, firstSessions: [{ programmeId: c.bca.id, year: 2025 }] } };
    const f = await facts(o);
    const line = (year: number, of = f) => of.seats.find((s) => s.programmeId === c.bca.id && s.year === year)!;
    expect(line(2024)).toMatchObject({ seats: 0, known: true, notBegun: true, missing: [] });
    expect(bca(f)[2024]).toMatchObject({ APPROVED_SEATS: 0, LATERAL_ENTRANTS: 0 });
    // From its first session on it stands as any other: open until a letter is on file.
    expect(line(2025)).toMatchObject({ seats: 60, known: false, notBegun: false, missing: ["AICTE"] });
    expect(ofBca(f).map((x) => x.year).every((y) => y >= 2025)).toBe(true);
    expect(line(2024, await facts({ setUp: withBca }))).toMatchObject({ seats: 60, known: false, notBegun: false });
    // What is on record goes before what the coordinator says: a letter, and a student who joined.
    letters.set(`${c.bca.id}|2024`, 30);
    const early = await student(c.bca, 2025, "Joined the second year in 2025", { kind: "LATERAL", joined: 2 });
    try {
      const g = await facts(o);
      expect(line(2024, g)).toMatchObject({ seats: 30, from: "letter", known: true, notBegun: false });
      expect(bca(g)[2024]!.LATERAL_ENTRANTS).toBe(1);
    } finally {
      letters.delete(`${c.bca.id}|2024`);
      await db.membership.delete({ where: { id: early } });
    }
  });

  it("the college's part reads the first sessions too", async () => {
    const of = async (firstSessions: NbaSetUp["firstSessions"]) => (await nbaCollegeFacts(c.school, { year: YEAR, format: "TIER2_2025", engineeringProgrammeIds: [c.bca.id], firstSessions, figures: [] })).programmes[0]!.batches;
    expect(Object.values(await of([])).map((b) => b!.APPROVED_SEATS)).toEqual([null, null, null]);
    expect((await of([{ programmeId: c.bca.id, year: 2026 }]))[2025]!.APPROVED_SEATS).toBe(0);
    expect((await of([{ programmeId: c.bca.id, year: 2026 }]))[2026]!.APPROVED_SEATS).toBeNull();
  });
});

describe("a graduate who went on to the college's own master's", () => {
  it("is read back from the enrolment; a change of course is no course finished", () => {
    expect(finishedBefore({ yearOfEntry: 2022 }, 4, { entryYear: 2026 })).toEqual({ batchYear: 2026, joinedYear: 1 });
    // A gap of a year between the two courses moves nothing.
    expect(finishedBefore({ yearOfEntry: 2022 }, 4, { entryYear: 2027 })).toEqual({ batchYear: 2026, joinedYear: 1 });
    // In the master's after three years: joined the B.E. in its second year.
    expect(finishedBefore({ yearOfEntry: 2023 }, 4, { entryYear: 2026 })).toEqual({ batchYear: 2026, joinedYear: 2 });
    expect(finishedBefore({ yearOfEntry: 2025 }, 4, { entryYear: 2026 })).toBeNull();
    expect(finishedBefore({ yearOfEntry: 2026 }, 1, { entryYear: 2026 })).toBeNull();
    expect(finishedBefore({ yearOfEntry: 2025 }, 1, { entryYear: 2026 })).toEqual({ batchYear: 2026, joinedYear: 1 });
  });

  it("is a final-year student of the B.E. and gone on to higher study, unless placed in its time; the master's counts its own time alone", async () => {
    const before = { be: await placementTable(c.school, 2026, { programmeIds: [c.be.id] }), mtech: await placementTable(c.school, 2028, { programmeIds: [c.mtech.id] }), passed: await passedOutcome(c.school, 2026) };
    const made: string[] = [];
    const graduate = async (name: string) => {
      const m = await student(c.mtech, 2026, name);
      made.push(m);
      await db.programmeEnrolment.create({ data: { schoolId: c.school, studentMembershipId: m, programmeId: c.be.id, yearOfEntry: 2022, category: "OPEN", quota: "CAP", status: "COMPLETED" } });
      return m;
    };
    const quiet = await graduate("B.E. and now M.Tech");
    const placed = await graduate("Placed from the B.E., now M.Tech");
    const drive = (await db.drive.findFirstOrThrow({ where: { schoolId: c.school }, select: { id: true } })).id;
    await db.offer.create({ data: { schoolId: c.school, driveId: drive, studentMembershipId: placed, packageRupees: 700_000, kind: "JOB", byUserId: users[0]!, createdAt: at("2026-02-10") } });
    // Said while in the B.E.: it is no word on what comes after the master's.
    await db.$executeRaw`INSERT INTO "PlacementProfile" (id, "schoolId", "studentMembershipId", "higherStudies", "updatedAt") VALUES (${id()}, ${c.school}, ${quiet}, true, ${at("2026-03-01")})`;
    try {
      const be = await placementTable(c.school, 2026, { programmeIds: [c.be.id] });
      expect([be.finalYear, be.placed, be.higherStudies]).toEqual([before.be.finalYear + 2, before.be.placed + 1, before.be.higherStudies + 1]);
      const mtech = await placementTable(c.school, 2028, { programmeIds: [c.mtech.id] });
      expect([mtech.finalYear, mtech.placed, mtech.higherStudies]).toEqual([before.mtech.finalYear + 2, before.mtech.placed, before.mtech.higherStudies]);
      expect((await batchStudents(c.school, 2026)).filter((s) => made.includes(s.id)).map((s) => s.programmeId)).toEqual([c.be.id, c.be.id]);
      expect(own(await facts())[2022]).toMatchObject({ FINAL_YEAR_STUDENTS: 7, PLACED: 2, HIGHER_STUDY: 2, FIRST_YEAR_ENTRANTS: 7, GRADUATED_IN_TIME: 5 });
      // They passed the B.E., and are not among those whose result is not on the platform.
      const passed = await passedOutcome(c.school, 2026);
      expect([passed.passed - before.passed.passed, passed.noResult - before.passed.noResult]).toEqual([2, 0]);
      // An offer of the master's own time counts there, and not in the B.E.
      await db.offer.updateMany({ where: { studentMembershipId: placed }, data: { createdAt: at("2027-12-10") } });
      expect((await placementTable(c.school, 2026, { programmeIds: [c.be.id] })).placed).toBe(before.be.placed);
      expect((await placementTable(c.school, 2028, { programmeIds: [c.mtech.id] })).placed).toBe(before.mtech.placed + 1);
      // One who came to the B.E. in its second year, by the years alone, is of the same batch.
      await db.programmeEnrolment.updateMany({ where: { studentMembershipId: quiet, programmeId: c.be.id }, data: { yearOfEntry: 2023 } });
      expect((await batchStudents(c.school, 2026)).map((s) => s.id)).toContain(quiet);
      expect((await everyAdmission(c.school)).admissions.find((a) => a.student === quiet && a.programmeId === c.be.id)).toMatchObject({ batchYear: 2026, joinedYear: 2 });
    } finally {
      await db.membership.deleteMany({ where: { id: { in: made }, schoolId: c.school } });
    }
  });
});

describe("the results of a year", () => {
  it("May's result, published on 10 July 2026, is of 2025-26; who kept terms went on", async () => {
    const first = (await facts()).figures.performance["4.3"];
    // Five appeared, with the one who has since moved to the civil course; one passed and one kept terms: means 8.5 and 6.5.
    expect(first[2025]).toEqual({ APPEARED: 5, WENT_ON: 2, MEAN_GRADE_POINT: 7.5 });
    expect((await facts({ year: 2027 })).figures.performance["4.3"][2026]).toEqual({ APPEARED: null, WENT_ON: null, MEAN_GRADE_POINT: null });
  });

  it("a year of study whose last semester is not out is not known", async () => {
    const f = await facts();
    expect(f.figures.performance["4.4"][2024]).toEqual({ APPEARED: 1, WENT_ON: 1, MEAN_GRADE_POINT: 7 });
    expect(f.figures.performance["4.5"][2025]).toEqual({ APPEARED: null, WENT_ON: null, MEAN_GRADE_POINT: null });
  });
});

describe("the teachers, by the Board's dates", () => {
  const year = async (y: number, o: Parameters<typeof facts>[0] = {}) => (await facts(o)).teachers.find((t) => t.year === y)!;
  const why = (t: Awaited<ReturnType<typeof year>>) => Object.fromEntries(t.leftOut.map((x) => [x.membershipId, x.why]));

  it("2025-26: joined by 31 August and there on 30 April; the others are listed with their dates", async () => {
    const t = await year(2025);
    expect(t.finished).toBe(true);
    expect(t.counted.map((x) => x.membershipId).sort()).toEqual([T.long, T.onTime, T.undated, T.principal].sort());
    expect(why(t)).toEqual({ [T.late!]: "JOINED_LATE", [T.marched!]: "LEFT_EARLY", [T.visiting!]: "NOT_FULL_TIME" });
    expect(t.leftOut.find((x) => x.membershipId === T.marched)).toMatchObject({ joined: "2015-07-01", left: "2026-03-15" });
    expect(t.leftOut.find((x) => x.membershipId === T.late)).toMatchObject({ joined: "2025-10-01", left: null });
  });

  it("the running year counts who is there now, and says it is not finished", async () => {
    const t = await year(2026);
    expect(t.finished).toBe(false);
    expect(t.counted.map((x) => x.membershipId)).toContain(T.fresh);
    expect(t.counted.map((x) => x.membershipId)).toContain(T.late);
    expect(t.counted.map((x) => x.membershipId)).not.toContain(T.marched);
  });

  it("the last day itself counts, the day before does not", async () => {
    await db.membership.update({ where: { id: T.marched! }, data: { leftAt: at("2026-04-30") } });
    expect((await year(2025)).counted.map((x) => x.membershipId)).toContain(T.marched);
    await db.membership.update({ where: { id: T.marched! }, data: { leftAt: at("2026-04-29") } });
    expect(why(await year(2025))[T.marched!]).toBe("LEFT_EARLY");
    await db.membership.update({ where: { id: T.marched! }, data: { leftAt: at("2026-03-15") } });
  });

  it("one who left years ago and came back on 1 October joined late, by the day of coming back", async () => {
    const old = await teacher("Came back", { joinedOn: "2016-07-01", leftOn: "2019-05-31" });
    const { userId } = await db.membership.findUniqueOrThrow({ where: { id: old }, select: { userId: true } });
    const back = await db.membership.create({ data: { userId, schoolId: c.school, role: "HOD", status: "ACTIVE" }, select: { id: true } });
    try {
      await db.facultyRecord.create({ data: { schoolId: c.school, membershipId: back.id, designation: "ASSISTANT_PROFESSOR", appointment: "REGULAR", highestQualification: "PG", joinedOn: "2025-10-01", departmentId: c.mech } });
      expect((await year(2025)).leftOut.find((x) => x.membershipId === back.id)).toMatchObject({ why: "JOINED_LATE", joined: "2025-10-01", left: null });
      expect((await year(2026)).counted.map((x) => x.membershipId)).toContain(back.id);
    } finally {
      await db.membership.deleteMany({ where: { id: { in: [old, back.id] } } });
    }
  });

  it("degrees, ranks and service, with what nobody has said", async () => {
    const f = await facts();
    // 2025-26: a doctorate for the professor and for the principal; one M.E.; the undated teacher's master's is not one.
    expect(f.figures.teachers[2025]).toMatchObject({ TEACHERS: 4, DOCTORATES: 2, ENGINEERING_MASTERS: 1, MASTERS_NOT_SAID: 0, PROFESSORS: 1, ASSOCIATE_PROFESSORS: 1, ASSISTANT_PROFESSORS: 1 });
    // Under a year: the one of 31 August, and the undated one, who brings no points.
    expect(f.figures.teachers[2025]).toMatchObject({ SERVICE_UNDER_1: 2, SERVICE_1_TO_2: 0, SERVICE_2_TO_3: 0, SERVICE_3_TO_4: 0, SERVICE_OVER_4: 2 });
    // The late joiner counts from 2026-27, a year and two months in, the degree not described.
    expect(f.figures.teachers[2026]).toMatchObject({ TEACHERS: 6, MASTERS_NOT_SAID: 1, SERVICE_UNDER_1: 2, SERVICE_1_TO_2: 2 });
    expect(f.missing.teachers.joiningDay.map((x) => x.membershipId)).toEqual([T.undated]);
    expect(f.missing.teachers.masters.map((x) => x.membershipId)).toEqual([T.late]);
    expect(f.missing.teachers.rank.map((x) => x.membershipId)).toEqual([T.principal]);
  });

  it("whom the college took off is off for that year alone, with the reason", async () => {
    const o = { setUp: { teachersTakenOff: [{ membershipId: T.principal!, year: 2025, reason: "NO_TEACHING" as const }] } };
    expect(why(await year(2025, o))[T.principal!]).toBe("NO_TEACHING");
    expect((await year(2026, o)).counted.map((x) => x.membershipId)).toContain(T.principal);
  });

  it("an allied department's teachers count, but for the length of service in Tier II", async () => {
    const o = { alliedDepartmentIds: [c.civil], engineeringProgrammeIds: [c.be.id, c.mtech.id, c.allied.id] };
    const service = (y: Record<string, number | null | undefined>) => ["SERVICE_UNDER_1", "SERVICE_1_TO_2", "SERVICE_2_TO_3", "SERVICE_3_TO_4", "SERVICE_OVER_4"].reduce((n, k) => n + (y[k] ?? 0), 0);
    const two = (await facts({ setUp: o })).figures.teachers[2025]!;
    expect([two.TEACHERS, service(two), two.SERVICE_3_TO_4]).toEqual([5, 4, 0]);
    const one = (await facts({ setUp: o, format: "TIER1_2024" })).figures.teachers[2025]!;
    expect([one.TEACHERS, service(one), one.SERVICE_3_TO_4]).toEqual([5, 5, 1]);
  });

  it("suggests whom the timetable shows teaching nothing, first-year papers alone or another course", async () => {
    const bca = await db.course.create({ data: { schoolId: c.school, schemeId: c.bca.scheme, code: "ZBCA5", name: "ZZ BCA paper", semester: 5, creditsL: 4 }, select: { id: true } });
    const made = [[papers.get(5)!, T.long], [papers.get(1)!, T.onTime], [bca.id, T.undated]] as const;
    await db.courseOffering.createMany({ data: made.map(([courseId, m]) => ({ schoolId: c.school, termId: terms.get("2025|ODD")!, courseId, facultyMembershipId: m! })) });
    const t = await year(2025);
    expect(Object.fromEntries(t.suggested.map((x) => [x.membershipId, x.reason]))).toEqual({ [T.onTime!]: "FIRST_YEAR_ONLY", [T.undated!]: "OTHER_PROGRAMME", [T.principal!]: "NO_TEACHING" });
    // A suggestion takes nobody off, and a year with no timetable suggests nothing.
    expect(t.counted).toHaveLength(4);
    expect((await year(2024)).suggested).toEqual([]);
  });
});

describe("what the college may type", () => {
  const typed: NbaFigure[] = [
    { item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2021, value: 118 },
    { item: "4.1", figure: "FIRST_YEAR_ENTRANTS", year: 2025, value: 60 },
    { item: "4.1", figure: "MOVED_OUT", year: 2025, value: 2 },
    { item: "5.4", figure: "VISITING_HOURS", year: 2025, value: 60 },
  ];

  it("a year with no records here takes the typed total; a year with records does not", async () => {
    const f = await facts({ figures: typed });
    // One student of 2021 is on record, but the college kept no term of that year: whoever left before it joined is not here.
    expect(own(await facts())[2021]!.FIRST_YEAR_ENTRANTS).toBeNull();
    expect(own(f)[2021]!.FIRST_YEAR_ENTRANTS).toBe(118);
    expect(own(f)[2025]).toMatchObject({ FIRST_YEAR_ENTRANTS: 7, MOVED_OUT: 2 });
    expect(f.figures.teachers[2025]!.VISITING_HOURS).toBe(60);
    const may = (item: string, figure: string, year: number) => f.typable.some((x) => x.item === item && x.figure === figure && x.year === year);
    expect([may("4.1", "FIRST_YEAR_ENTRANTS", 2021), may("4.1", "FIRST_YEAR_ENTRANTS", 2022), may("4.1", "FIRST_YEAR_ENTRANTS", 2025), may("4.1", "FIRST_YEAR_ENTRANTS", 2026)]).toEqual([true, false, false, false]);
    expect([may("4.1", "MOVED_OUT", 2025), may("5.4", "VISITING_HOURS", 2025), may("5.1", "TEACHERS", 2025), may("9.1", "FIRST_YEAR_SCIENCE_TEACHERS", 2026)]).toEqual([true, true, false, false]);
    // The batch of 2021 finished in 2024-25, a year kept here: its graduates come from the records.
    expect(may("4.2", "GRADUATED_IN_TIME", 2021)).toBe(false);
    expect(own(f)[2021]!.GRADUATED_IN_TIME).toBe(1);
    expect(f.typed.map((x) => `${x.figure} ${x.year}`).sort()).toEqual(["FIRST_YEAR_ENTRANTS 2021", "MOVED_OUT 2025", "VISITING_HOURS 2025"]);
    expect(f.itemsWithTypedYears).toEqual(["4.2"]);
  });

  it("teachers of a year before the college joined are not counted from those still here", async () => {
    const f = await facts({ year: 2023 });
    expect(f.teachers.find((t) => t.year === 2021)).toMatchObject({ held: false, counted: [] });
    expect(f.figures.teachers[2021]!.TEACHERS).toBeNull();
    expect(f.typable).toContainEqual({ item: "5.1", figure: "TEACHERS", year: 2021 });
  });
});

describe("the marks from the records", () => {
  it("B.E. of 60 and M.Tech of 30 seats, eight teachers: 30 students to a teacher, no marks; the B.E. alone, 14", async () => {
    for (const y of [2020, 2021, 2022, 2023, 2024, 2025, 2026]) {
      letters.set(`${c.be.id}|${y}`, 60);
      letters.set(`${c.mtech.id}|${y}`, 30);
    }
    const lateral: NbaFigure[] = [2021, 2022, 2023, 2024, 2025].map((year) => ({ item: "4.2", figure: "LATERAL_ENTRANTS", year, value: 0 }));
    // Eight teachers in each year; the batch of 2025's own four lateral entrants are taken out of the sum by hand.
    const f = await facts({ figures: lateral });
    const eight = Object.fromEntries([2024, 2025, 2026].map((y) => [y, { ...f.figures.teachers[y], TEACHERS: 8 }]));
    const none = f.figures.programmes.map((p) => ({ ...p, batches: Object.fromEntries(Object.entries(p.batches).map(([y, b]) => [y, { ...b, LATERAL_ENTRANTS: 0 }])) }));
    const with_ = nbaProgrammeMarks("TIER2_2025", YEAR, { ...f.figures, programmes: none, teachers: eight })["5.1"];
    expect([with_.figure, with_.marks]).toEqual([30, 0]);
    const alone = nbaProgrammeMarks("TIER2_2025", YEAR, { ...f.figures, programmes: none.filter((p) => p.level === "UG"), teachers: eight })["5.1"];
    expect([alone.figure, alone.marks]).toEqual([22.5, 14]);
    // The BCA is in the department and not in the set-up: its seats and the diploma's are in no sum.
    expect(f.figures.programmes.map((p) => [p.id, p.level, p.allied])).toEqual([[c.be.id, "UG", false], [c.mtech.id, "PG", false]]);
  });

  it("9.1 is of every first-year seat of the engineering courses, from the teachers the college types", async () => {
    letters.set(`${c.allied.id}|2024`, 240).set(`${c.allied.id}|2025`, 240).set(`${c.allied.id}|2026`, 240);
    const figures: NbaFigure[] = [2024, 2025, 2026].flatMap((year) => [{ item: "9.1", figure: "FIRST_YEAR_SCIENCE_TEACHERS" as const, year, value: 12 }, { item: "9.1", figure: "FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS" as const, year, value: 6 }]);
    const f = await nbaCollegeFacts(c.school, { year: YEAR, format: "TIER2_2025", engineeringProgrammeIds: [c.be.id, c.allied.id, c.mtech.id], firstSessions: [], figures });
    // 300 seats, 15 teachers required, 10.8 counted: 72 %.
    expect([firstYearTeachers("TIER2_2025", YEAR, f.programmes, f.teachers).marks, firstYearTeachers("TIER1_2024", YEAR, f.programmes, f.teachers).marks]).toEqual([4, 3]);
    const without = await nbaCollegeFacts(c.school, { year: YEAR, format: "TIER2_2025", engineeringProgrammeIds: [c.be.id], firstSessions: [], figures: [] });
    expect(without.teachers[2026]).toEqual({ FIRST_YEAR_SCIENCE_TEACHERS: null, FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS: null });
  });
});

describe("whose report", () => {
  it("a diploma, an M.Tech and another college's programme have none", async () => {
    const other = await college("Other");
    const ask = (school: string, p: string) => nbaReportFacts(school, p, { year: YEAR, format: "TIER2_2025", setUp: setUp(), figures: [] }, TODAY);
    expect([await ask(c.school, c.dip.id), await ask(c.school, c.mtech.id), await ask(other, c.be.id)]).toEqual([null, null, null]);
  });

  it("a head reads their own programme's row and the college's part, and no other", async () => {
    const make = (scopeKey: string, programmeId: string | null, more: Record<string, string> = {}) => db.nbaReport.create({ data: { schoolId: c.school, year: YEAR, scopeKey, programmeId, format: "TIER2_2025", ...more }, select: { id: true } });
    const mine = await make(c.be.id, c.be.id, {
      scopeJson: JSON.stringify({ engineeringProgrammeIds: [c.be.id] }),
      answersJson: JSON.stringify({ "1.1": { marks: 4, words: "ZZ words" }, "1.2": "not an answer" }),
      figuresJson: JSON.stringify([{ item: "5.4", figure: "VISITING_HOURS", year: 2025, value: 55 }, { item: "5.4", figure: "TEACHERS", year: 2025, value: 9 }]),
    });
    await make(NBA_COLLEGE_SCOPE, null);
    const theirs = await make(c.allied.id, c.allied.id);
    const head = { schoolId: c.school, departmentIds: [c.mech] };
    const desk = { schoolId: c.school, departmentIds: null };
    expect(await readNbaReport(head, { year: YEAR, scopeKey: c.be.id })).toMatchObject({ id: mine.id, format: "TIER2_2025", setUp: { engineeringProgrammeIds: [c.be.id], teachersTakenOff: [] }, answers: { "1.1": { marks: 4, words: "ZZ words" } }, figures: [{ figure: "VISITING_HOURS", value: 55 }] });
    expect(Object.keys((await readNbaReport(head, { id: mine.id }))!.answers)).toEqual(["1.1"]);
    expect(await readNbaReport(head, { year: YEAR, scopeKey: NBA_COLLEGE_SCOPE })).toMatchObject({ programmeId: null, figures: [] });
    expect(await readNbaReport(head, { year: YEAR, scopeKey: c.allied.id })).toBeNull();
    expect(await readNbaReport(head, { id: theirs.id })).toBeNull();
    // A head of no department, and another college's desk.
    expect(await readNbaReport({ ...head, departmentIds: [] }, { id: mine.id })).toBeNull();
    expect(await readNbaReport({ schoolId: schools[1]!, departmentIds: null }, { id: mine.id })).toBeNull();
    expect(await readNbaReport(desk, { id: theirs.id })).toMatchObject({ programmeId: c.allied.id });
    expect(await readNbaReport(desk, { year: YEAR - 1, scopeKey: c.be.id })).toBeNull();
  });
});
