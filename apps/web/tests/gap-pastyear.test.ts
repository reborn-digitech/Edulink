/**
 * Returns and accreditation figures for a past year count that year's students and teachers, not today's:
 *
 *   RANK-01     The AISHE sheet, the return to the university and the technical council's disclosure.
 *   NAAC-03     Students on the rolls are read from the admission, not from the day the account was made.
 *   NAAC-04     A teacher who left still counts in the years they taught.
 *   NAAC-07     Part-time teachers are not full-time ones, and a head invited to the place is one person.
 *   COUNCIL-04  The pharmacy, law and teacher education returns.
 *
 * Four scratch ZZ colleges of this suite's own, their rows written straight to the tables and removed after by the ids
 * collected here. Every year read is over, so the figures do not move with the day the suite runs.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { councilDocument, nbaFacts } from "@/lib/council-filings";
import { gatherFacts, nirfFacts } from "@/lib/iqac-facts";
import { buildFiling, disclosureDocument } from "@/lib/iqac-filings";
import { evaluate } from "@/lib/iqac-rules";
import { facultyRecords } from "@/lib/iqac";
import { onRolls, rollOf, sessionsOf, staffOf, onStaff, yearOfStudyIn, yearSpan } from "@/lib/on-the-rolls";
import type { ActiveContext } from "@/lib/session";

const db = new PrismaClient();
const STAMP = Date.now();
const TAIL = String(STAMP).slice(-6);
const schools: string[] = [];
const users: string[] = [];
let n = 0;
const at = (day: string) => new Date(`${day}T12:00:00.000Z`);
const id = () => `zzgpy${randomUUID().replaceAll("-", "")}`;

async function college(name: string, kind = "COLLEGE", streams: string[] = []): Promise<string> {
  n += 1;
  const s = await db.school.create({ data: { name: `ZZ Gap Pastyear ${name} ${STAMP}`, slug: `zz-gap-pastyear-${n}-${STAMP}`, code: `ZGP${n}${TAIL}`, contactEmail: `zz-gap-pastyear-${n}-${STAMP}@test.invalid`, timezone: "Asia/Kolkata", kind, isTestFixture: true, streamsJson: JSON.stringify(streams) }, select: { id: true } });
  schools.push(s.id);
  await db.schoolModule.createMany({ data: [{ schoolId: s.id, module: "ACADEMICS" }, { schoolId: s.id, module: "IQAC" }] });
  return s.id;
}
async function programme(schoolId: string, code: string, durationYears: number, intake: number, extra: { level?: string; regulator?: string; stream?: string } = {}) {
  const department = (await db.department.create({ data: { schoolId, code: `D${code}`, name: `ZZ Department ${code}` }, select: { id: true } })).id;
  const id_ = (await db.programme.create({ data: { schoolId, departmentId: department, code, name: `ZZ ${code}`, level: extra.level ?? "UG", durationYears, intake, regulator: extra.regulator ?? "UGC", stream: extra.stream ?? null }, select: { id: true } })).id;
  const scheme = (await db.scheme.create({ data: { schoolId, programmeId: id_, name: `ZZ scheme ${code}`, effectiveYear: 2020 }, select: { id: true } })).id;
  return { id: id_, scheme, department };
}
/** `count` people of one role; the same joining and leaving for all. */
async function people(schoolId: string, role: string, count: number, name: string, m: { joinedAt?: string; leftOn?: string } = {}) {
  const rows = Array.from({ length: count }, () => ({ user: id(), membership: id() }));
  await db.user.createMany({ data: rows.map((r, i) => ({ id: r.user, name: `ZZ Gap ${name} ${i + 1}`, email: `${r.user}@test.invalid`, prefs: "{}" })) });
  users.push(...rows.map((r) => r.user));
  await db.membership.createMany({ data: rows.map((r) => ({ id: r.membership, userId: r.user, schoolId, role, status: "ACTIVE", ...(m.joinedAt ? { joinedAt: at(m.joinedAt) } : {}), leftAt: m.leftOn ? at(m.leftOn) : null })) });
  return rows;
}
async function seats(schoolId: string, p: { id: string; scheme: string }, count: number, entryYear: number, yearOfStudy: number, o: { leftOn?: string; graduated?: boolean; name?: string } = {}) {
  const rows = await people(schoolId, "STUDENT", count, o.name ?? `student ${entryYear}`, { joinedAt: `${entryYear}-07-01`, leftOn: o.leftOn });
  await db.studentProgramme.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId: p.id, schemeId: p.scheme, entryYear, yearOfStudy })) });
  await db.programmeEnrolment.createMany({ data: rows.map((r) => ({ schoolId, studentMembershipId: r.membership, programmeId: p.id, yearOfEntry: entryYear, category: "OPEN", quota: "CAP", status: o.graduated ? "COMPLETED" : o.leftOn ? "LEFT" : "ACTIVE" })) });
  return rows;
}
async function teachers(schoolId: string, count: number, name: string, o: { joinedOn?: string | null; leftOn?: string; appointment?: string; qualification?: string; netSet?: boolean; department?: string; role?: string } = {}) {
  const rows = await people(schoolId, o.role ?? "FACULTY", count, name, { leftOn: o.leftOn });
  await db.facultyRecord.createMany({ data: rows.map((r) => ({ schoolId, membershipId: r.membership, designation: "ASSISTANT_PROFESSOR", appointment: o.appointment ?? "REGULAR", highestQualification: o.qualification ?? "PG", netSetQualified: o.netSet ?? false, joinedOn: o.joinedOn === undefined ? "2015-07-01" : o.joinedOn })) });
  if (o.department) await db.departmentFaculty.createMany({ data: rows.map((r) => ({ schoolId, departmentId: o.department!, membershipId: r.membership })) });
  return rows;
}
const cells = (csv: string) => csv.trim().split("\r\n").map((l) => l.split(","));

const c = { rank: "", naac: "", ratio: "", pharm: "" };
let naacLeft: { user: string; membership: string }[] = [];

beforeAll(async () => {
  // RANK-01: 60, 50 and 40 students in 2025-26; the 40 have graduated since, 5 of the 60 have left and 80 have joined.
  c.rank = await college("Rank", "COLLEGE", ["ENGINEERING"]);
  const be = await programme(c.rank, "ZZBSC", 3, 60, { regulator: "AICTE", stream: "ENGINEERING" });
  await db.academicTerm.create({ data: { schoolId: c.rank, name: "ZZ Odd 2026", academicYear: "2026-27", startsOn: "2026-08-01", endsOn: "2026-12-10", registrationOpensOn: "2026-08-01", registrationClosesOn: "2026-08-15" } });
  await seats(c.rank, be, 55, 2025, 2);
  await seats(c.rank, be, 5, 2025, 1, { leftOn: "2026-07-20" });
  await seats(c.rank, be, 50, 2024, 3);
  await seats(c.rank, be, 40, 2023, 3, { leftOn: "2026-08-20", graduated: true });
  await seats(c.rank, be, 80, 2026, 1);
  // Six teachers through both years, one who left in March 2026, one who joined in August 2026 and one with no joining day.
  await teachers(c.rank, 6, "stays", { department: be.department });
  await teachers(c.rank, 1, "left", { department: be.department, leftOn: "2026-03-10" });
  await teachers(c.rank, 1, "newcomer", { department: be.department, joinedOn: "2026-08-01" });
  await teachers(c.rank, 1, "undated", { department: be.department, joinedOn: null });
  // The quality coordinator, and two of the office: one of whom left before the day the survey counts.
  await people(c.rank, "IQAC", 1, "coordinator");
  await people(c.rank, "ACCOUNTS", 1, "accounts");
  await people(c.rank, "LIBRARIAN", 1, "librarian", { leftOn: "2025-09-30" });

  // NAAC-03 and NAAC-04: 600 students admitted in 2021 whose accounts were all made in July 2025, and 40 teachers for 45
  // posts in each of the five years to May 2026, ten of whom left after them.
  c.naac = await college("Naac");
  const ba = await programme(c.naac, "ZZLAW", 6, 600);
  const roll = await people(c.naac, "STUDENT", 600, "roll", { joinedAt: "2025-07-01" });
  await db.pupilRecord.createMany({ data: roll.map((r) => ({ schoolId: c.naac, studentMembershipId: r.membership, admissionDate: new Date("2021-07-05T00:00:00.000Z") })) });
  expect(ba.id).toBeTruthy();
  await db.activity.create({ data: { schoolId: c.naac, kind: "VALUE_ADDED_COURSE", title: "ZZ courses", at: "2025-08-01", participants: 900, hours: 30 } });
  await teachers(c.naac, 20, "doctor", { qualification: "PHD" });
  await teachers(c.naac, 10, "eligible", { netSet: true });
  naacLeft = await teachers(c.naac, 10, "gone", { leftOn: "2026-11-15" });
  // Support: Rs 4,000 and Rs 5,000 for one teacher each, in 2024-25 alone.
  await db.researchItem.createMany({ data: [[naacLeft[0]!.membership, 0.04], [naacLeft[1]!.membership, 0.05]].map(([m, lakhs]) => ({ schoolId: c.naac, kind: "CONFERENCE", title: "ZZ conference", year: 2024, facultyMembershipId: m as string, amountLakhs: lakhs as number })) });

  // NAAC-07: 500 students; 20 regular teachers, one of them invited as head of department, and 5 part-time teachers.
  c.ratio = await college("Ratio", "AUTONOMOUS_COLLEGE");
  const bcom = await programme(c.ratio, "ZZBCOM", 3, 200);
  const diploma = await programme(c.ratio, "ZZDIP", 1, 30, { level: "DIPLOMA" });
  await seats(c.ratio, bcom, 500, 2025, 1);
  await seats(c.ratio, diploma, 12, 2022, 1, { leftOn: "2023-05-20", graduated: true });
  const regular = await teachers(c.ratio, 20, "regular");
  const headAgain = id();
  await db.membership.create({ data: { id: headAgain, userId: regular[0]!.user, schoolId: c.ratio, role: "HOD", status: "ACTIVE" } });
  const partTime = await people(c.ratio, "FACULTY", 5, "part-time");
  await db.staffRecord.createMany({ data: partTime.map((r) => ({ schoolId: c.ratio, membershipId: r.membership, appointmentType: "PART_TIME", joinedOn: new Date("2020-07-01T00:00:00.000Z") })) });

  // COUNCIL-04: a two-year pharmacy course with 60 first years and 55 second years in 2025-26 and 48 new students since.
  c.pharm = await college("Pharmacy", "COLLEGE", ["PHARMACY"]);
  const dp = await programme(c.pharm, "ZZDPH", 2, 60, { level: "DIPLOMA", regulator: "PCI", stream: "PHARMACY" });
  await seats(c.pharm, dp, 60, 2025, 2);
  await seats(c.pharm, dp, 55, 2024, 2, { leftOn: "2026-06-30", graduated: true });
  await seats(c.pharm, dp, 48, 2026, 1);
  await teachers(c.pharm, 4, "stays", { department: dp.department });
  await teachers(c.pharm, 1, "leaver", { department: dp.department, leftOn: "2026-06-30" });
  await teachers(c.pharm, 1, "newcomer", { department: dp.department, joinedOn: "2026-08-01" });
}, 240_000);

afterAll(async () => {
  if (schools.length) await db.school.deleteMany({ where: { id: { in: schools } } });
  if (users.length) await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
  // Some 1,600 people go one by one through every table that names a person: slow while other suites run.
}, 600_000);

describe("RANK-01: a return for a past year counts that year", () => {
  it("RANK-01: the survey sheet for 2025-26 has 150 students, not today's 185", async () => {
    const built = await buildFiling(c.rank, "AISHE", 2025, null);
    expect(built.figures.enrolled).toBe(150);
  });
  it("RANK-01: the survey sheet for 2026-27 has 185: neither the graduates nor those who left before the term began", async () => {
    const built = await buildFiling(c.rank, "AISHE", 2026, null);
    expect(built.figures.enrolled).toBe(185);
  });
  it("RANK-01: the return to the university has 60 admitted, 150 enrolled and the teachers of 31 December 2025", async () => {
    const built = await buildFiling(c.rank, "AFFILIATION_RETURN", 2025, null);
    expect(built.figures.admitted).toBe(60);
    expect(cells(built.body).find((r) => r[0] === "ZZBSC")).toEqual(["ZZBSC", "ZZ ZZBSC", "60", "60", "150", "8"]);
    // The next year's has the newcomer and not the teacher who left.
    expect(cells((await buildFiling(c.rank, "AFFILIATION_RETURN", 2026, null)).body).find((r) => r[0] === "ZZBSC")![5]).toBe("8");
  });
  it("RANK-01: the survey's teachers and staff are those of 31 December 2025, and the undated teacher is named as such", async () => {
    const built = await buildFiling(c.rank, "AISHE", 2025, null);
    expect(built.figures.teachers).toBe(8);
    expect(built.body).toContain("Teachers with no joining date on record");
    // NAAC-07: the quality coordinator is one of the non-teaching staff; the librarian had left by December.
    expect(built.figures.nonTeaching).toBe(2);
  });
  it("RANK-01: the disclosure for 2025-26 names the teacher who left that March and not the one who joined after it", async () => {
    const filed = JSON.stringify((await buildFiling(c.rank, "AICTE_DISCLOSURE", 2025, null)).body);
    expect(filed).toContain("ZZ Gap left 1");
    expect(filed).not.toContain("ZZ Gap newcomer 1");
    // The page anyone can read is of the day it is published: nobody who has left is on it.
    const published = JSON.stringify((await disclosureDocument(c.rank, 2026)).document);
    expect(published).not.toContain("ZZ Gap left 1");
    expect(published).toContain("ZZ Gap newcomer 1");
  });
});

describe("NAAC-03: students on the rolls, from their admission", () => {
  it("NAAC-03: 600 students in each of five years are 3,000, and 900 places in extra courses are 30 per cent", async () => {
    const g = await gatherFacts(c.naac, "2021-06-01", "2026-05-31", {});
    expect(g.facts.studentYears).toBe(3000);
    expect(evaluate("VALUE_ADDED_ENROLMENT_PCT", g.facts).value).toBe(30);
    // The yearly numbers are printed, for the university or the principal to approve.
    expect((await buildFiling(c.naac, "AQAR", 2023, null)).body).toContain('["2023-24",600,40,20,40]');
  });
  it("NAAC-03: a student with nothing but an account counts from the day it was made, and the figure says so", async () => {
    const [extra] = await people(c.naac, "STUDENT", 1, "account only", { joinedAt: "2025-07-01" });
    try {
      const g = await gatherFacts(c.naac, "2021-06-01", "2026-05-31", {});
      expect(g.facts.studentYears).toBe(3001);
      expect(g.unsure.studentsNoAdmissionDay).toBe(1);
      const aqar = await buildFiling(c.naac, "AQAR", 2025, null);
      expect(aqar.body).toContain("Students with no admission date or year of entry on record");
    } finally {
      await db.membership.deleteMany({ where: { id: extra!.membership } });
    }
  });
  it("NAAC-03: a student who left after the odd semester counts in that year, one admitted after it does not, and an autonomous college's diploma students are left out", async () => {
    const p = await db.programme.findFirstOrThrow({ where: { schoolId: c.ratio, code: "ZZBCOM" }, select: { id: true, schemes: { select: { id: true } } } });
    const [left] = await seats(c.ratio, { id: p.id, scheme: p.schemes[0]!.id }, 1, 2024, 1, { leftOn: "2025-01-15", name: "left in January" });
    const [late] = await people(c.ratio, "STUDENT", 1, "admitted in January");
    await db.pupilRecord.create({ data: { schoolId: c.ratio, studentMembershipId: late!.membership, admissionDate: new Date("2025-01-20T00:00:00.000Z") } });
    try {
      expect((await gatherFacts(c.ratio, "2022-06-01", "2023-05-31", {})).facts.studentYears).toBeNull();
      expect((await gatherFacts(c.ratio, "2024-06-01", "2025-05-31", {})).facts.studentYears).toBe(1);
      expect((await gatherFacts(c.ratio, "2025-06-01", "2026-05-31", {})).facts.studentYears).toBe(501);
    } finally {
      await db.membership.deleteMany({ where: { id: { in: [left!.membership, late!.membership] } } });
    }
  });
});

describe("NAAC-04: the teachers of each year", () => {
  const five = () => gatherFacts(c.naac, "2021-06-01", "2026-05-31", { SANCTIONED_POSTS: { value: 45 } });
  it("NAAC-04: 40 teachers for 45 posts in each of five years are 88.9 per cent, though ten have left since", async () => {
    const g = await five();
    expect(Math.round(evaluate("FULLTIME_VS_SANCTIONED_PCT", g.facts).value! * 10) / 10).toBe(88.9);
    expect(g.byYear.map((y) => y.teachers)).toEqual([40, 40, 40, 40, 40]);
    expect((await nirfFacts(c.naac, g, new Date("2026-05-31T23:59:59Z"))).faculty).toBe(40);
  });
  it("NAAC-04: NET and SET count for an affiliated college's self-study and only doctorates in the yearly report", async () => {
    expect(evaluate("PHD_NET_PCT", (await five()).facts).value).toBe(75);
    expect((await buildFiling(c.naac, "AQAR", 2025, null)).figures["2.4.2"]).toBe(50);
  });
  it("NAAC-04: Rs 4,500 to a teacher in a year is under Rs 5,000 and does not count", async () => {
    const row = await db.researchItem.create({ data: { schoolId: c.naac, kind: "CONFERENCE", title: "ZZ small support", year: 2023, facultyMembershipId: naacLeft[2]!.membership, amountLakhs: 0.045 }, select: { id: true } });
    try {
      expect(evaluate("TEACHER_SUPPORT_PCT", (await five()).facts).value).toBe(0.5);
    } finally {
      await db.researchItem.delete({ where: { id: row.id } });
    }
  });
  it("NAAC-04: a self-study whose window ends after today still has this year's students and teachers", async () => {
    // As buildFiling asks for it: `now` is the window's last day, which is ahead.
    const y = new Date().getUTCFullYear();
    const g = await gatherFacts(c.ratio, `${y - 1}-06-01`, `${y + 3}-05-31`, {}, new Date(`${y + 3}-05-31T23:59:59.999Z`));
    expect(g.facts.studentsLatest).toBe(500);
    expect(g.facts.teachersLatest).toBe(20);
  });
  it("NAAC-04: support counts by the year and from Rs 5,000: one teacher of 40 in one year of five", async () => {
    expect(evaluate("TEACHER_SUPPORT_PCT", (await five()).facts).value).toBe(0.5);
  });
});

describe("NAAC-07: who is a full-time teacher", () => {
  it("NAAC-07: 20 teachers, the invited head once and the five part-time ones left out: 25 students to a teacher, not 19.2", async () => {
    const g = await gatherFacts(c.ratio, "2025-06-01", "2026-05-31", {});
    expect(evaluate("STUDENT_TEACHER_RATIO", g.facts).value).toBe(25);
    expect(g.facts.teachersLatest).toBe(20);
    expect((await nirfFacts(c.ratio, g, new Date("2026-05-31T23:59:59Z"))).faculty).toBe(20);
  });
});

describe("NAAC-07: the other places the count shows", () => {
  it("NAAC-07: the faculty records page counts the same 20", async () => {
    const [desk] = await people(c.ratio, "IQAC", 1, "desk");
    const ctx: ActiveContext = {
      sessionId: "test",
      membershipId: desk!.membership,
      schoolId: c.ratio,
      role: "IQAC" as ActiveContext["role"],
      user: { id: desk!.user, name: "ZZ Gap desk", preferredName: null, email: null, avatarKey: null, isMinor: false, isSuperuser: false, isAppAdmin: false, prefs: { theme: "system", contrast: "normal", font: "default", motion: "full", locale: "en", channels: { push: false, email: false }, quietHours: null } },
    };
    expect((await facultyRecords(ctx)).ratio.fullTime).toBe(20);
  });
  it("NAAC-07: the engineering report counts a contract teacher only with both semesters on the staff, and no part-time one", async () => {
    const d = await db.department.findFirstOrThrow({ where: { schoolId: c.rank }, select: { id: true } });
    const f = async () => (await nbaFacts(c.rank, d.id, 2025)).F;
    const before = await f();
    const both = await teachers(c.rank, 1, "contract both", { department: d.id, appointment: "CONTRACT", joinedOn: "2025-06-15" });
    const one = await teachers(c.rank, 2, "contract one", { department: d.id, appointment: "CONTRACT", joinedOn: "2026-01-05" });
    const part = await teachers(c.rank, 1, "part", { department: d.id });
    await db.staffRecord.create({ data: { schoolId: c.rank, membershipId: part[0]!.membership, appointmentType: "PART_TIME" } });
    try {
      expect(await f()).toBe(before + 1);
    } finally {
      await db.membership.deleteMany({ where: { id: { in: [...both, ...one, ...part].map((r) => r.membership) } } });
    }
  });
});

describe("NAAC-07: a contract for one semester", () => {
  it("NAAC-07: a contract that ended with the odd semester's last day is not in the even one", async () => {
    // The odd term of 2026-27 at this college ends on 10 December 2026.
    const rows = await teachers(c.rank, 1, "one semester", { appointment: "CONTRACT", joinedOn: "2026-08-01", leftOn: "2026-12-10" });
    try {
      const { odd, even } = (await sessionsOf(c.rank, [2026])).get(2026)!;
      expect(even.from).toBe("2026-12-11");
      const p = (await staffOf(c.rank, ["FACULTY"], "Asia/Kolkata")).find((x) => x.id === rows[0]!.membership)!;
      expect([onStaff(p, odd), onStaff(p, even)]).toEqual([true, false]);
    } finally {
      await db.membership.deleteMany({ where: { id: { in: rows.map((r) => r.membership) } } });
    }
  });
});

describe("COUNCIL-04: a council's return for a past year", () => {
  it("COUNCIL-04: a student admitted straight to the second year was in the last year in the year before they graduated, and one who took a year longer is on the rolls of it", async () => {
    const dp = await db.programme.findFirstOrThrow({ where: { schoolId: c.ratio, code: "ZZBCOM" }, select: { id: true, schemes: { select: { id: true } } } });
    const p = { id: dp.id, scheme: dp.schemes[0]!.id };
    // Three-year course. Entered the second year in 2023, graduated in July 2025; and entered in 2021, graduated in July 2025.
    const [direct] = await seats(c.ratio, p, 1, 2023, 3, { leftOn: "2025-07-20", graduated: true, name: "direct" });
    const [slow] = await seats(c.ratio, p, 1, 2021, 3, { leftOn: "2025-07-20", graduated: true, name: "slow" });
    try {
      const roll = await rollOf(c.ratio, "Asia/Kolkata");
      const of = (r: { membership: string }) => roll.find((x) => x.id === r.membership)!;
      const years = (r: { membership: string }) => [2021, 2022, 2023, 2024, 2025].filter((y) => onRolls(of(r), yearSpan(y)));
      expect(years(direct!)).toEqual([2023, 2024]);
      expect([2023, 2024].map((y) => yearOfStudyIn(of(direct!), y, "2026-12-22").year)).toEqual([2, 3]);
      expect(years(slow!)).toEqual([2021, 2022, 2023, 2024]);
      expect(yearOfStudyIn(of(slow!), 2024, "2026-12-22").year).toBe(3);
    } finally {
      await db.membership.deleteMany({ where: { id: { in: [direct!.membership, slow!.membership] } } });
    }
  });
  it("COUNCIL-04: in June, before the seats are moved up, the year just ended is read from the division the seat is in", () => {
    const seat = { programmeId: "p", entryYear: 2025, yearOfStudy: 3, durationYears: 4, level: "UG", heldIn: 2026 };
    const s = { id: "s", joined: "2025-06-01", joinedKnown: true, left: null, gender: null, cancelled: false, closedWithNoDay: false, graduatedBy: null, seat };
    expect(yearOfStudyIn(s, 2026, "2027-06-10")).toEqual({ year: 3, sure: true });
    expect(yearOfStudyIn(s, 2025, "2027-06-10")).toEqual({ year: 2, sure: true });
    // A seat left behind for two years: a year on for each, and the return says it is worked out.
    expect(yearOfStudyIn({ ...s, seat: { ...seat, yearOfStudy: 1, heldIn: 2025 } }, 2026, "2027-12-10")).toEqual({ year: 2, sure: false });
  });
  it("COUNCIL-04: the pharmacy return for 2025-26 has 60 first years and 55 second years, not 48 and 60", async () => {
    const built = await councilDocument(c.pharm, "PCI_INSPECTION", 2025, null, { snapshot: "live" });
    const row = built.document.sections.find((s) => s.table?.rows[0]?.[0] === "ZZDPH")!.table!.rows[0]!;
    expect(row.slice(4)).toEqual([60, 55]);
    expect(built.figures.enrolled).toBe(115);
  });
  it("COUNCIL-04: its teachers are that year's: the one who left after it is there and the newcomer is not", async () => {
    const text = JSON.stringify((await councilDocument(c.pharm, "PCI_INSPECTION", 2025, null, { snapshot: "live" })).document);
    expect(text).toContain("ZZ Gap leaver 1");
    expect(text).not.toContain("ZZ Gap newcomer 1");
    const next = JSON.stringify((await councilDocument(c.pharm, "PCI_INSPECTION", 2026, null, { snapshot: "live" })).document);
    expect(next).toContain("ZZ Gap newcomer 1");
  });
});
