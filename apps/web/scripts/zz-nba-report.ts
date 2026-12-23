/**
 * THE ENGINEERING ACCREDITATION REPORT'S SAMPLES, in the Board's present formats (23 December 2026). ZZ schools and
 * @demo.relay.test colleges only, which see the report before a person has compared it with the Board's files.
 *
 * ZZ VISVESVARAYA COLLEGE OF ENGINEERING (zz-visvesvaraya-college) is a college of its own, as its 750 students at ZZ
 * Shastri would change every other figure there. One department, Civil: a B.E. of 120 seats and an M.Tech of 60, records of
 * seven years, sixteen teachers who count in each year, and the 2026-27 report of the B.E. in Tier II as a draft. Its page
 * reads the figures the design worked by hand (tests/gap-rehearse.test.ts holds them):
 *   4.1  106, 90 and 125 entrants of 120 seats        89.17 %    17 marks
 *   4.2  103 of 132, 96 of 148, 137 of 137            80.96 %    12.14
 *   4.6  68 of 132, 53 of 148, 96 of 137              52.47 %    15.74
 *   5.1  360 students to 16 teachers, in all three years  22.5   14
 * To have 360 in each year, the batch of 2023 has 90 seats and 6 diploma entrants, and the two after it 12.
 * The M.Tech is left out of the count as the report stands. Tick it in the set-up, as the Board asks: 480 students, 30 to a
 * teacher, no marks.
 *
 * Everybody's way of entry is on record but one's (zz.nbs.2026.106), to show the line for 'not said'. No one has a
 * password: `npm run zz:token -- IQAC zz.iqac.e@zz.test` signs in.
 *
 * Re-run safe: rows go by fixed ids, and a report or paper that already says the same is not written again. One that is
 * with the principal or signed is left as it stands.
 */
import type { PrismaClient } from "@prisma/client";
import { NBA_COLLEGE_SCOPE, NBA_ITEMS, nbaAnswersSchema, nbaCriterionOf, nbaFiguresSchema, nbaSetUpSchema, type CouncilView, type NbaAnswers, type NbaFigure, type NbaFormat, type NbaScope, type NbaSetUp, type NbaTypedFigureCode } from "@edulink/contracts";
import { STREAM_RECORDS_FIXTURE as SR } from "../src/lib/api-catalog/stream-records-fixture";
import { schoolCode } from "../src/lib/codes";
import { iqacHash } from "../src/lib/iqac";
import { buildFiling } from "../src/lib/iqac-filings";
import { nbaReportFacts, type NbaTypable } from "../src/lib/nba-facts";
import type { ActiveContext } from "../src/lib/session";

const DOMAIN = "zz.test";
const YEAR = 2026;
/** Where the college stands: the fixture's own place, or a test's copy of it. `ids` are five letters that begin every id, `tag` tells its people's addresses from the fixture's. */
export type NbaPlace = { slug: string; name: string; ids: string; tag: string };
const HOME: NbaPlace = { slug: "zz-visvesvaraya-college", name: "ZZ Visvesvaraya College of Engineering", ids: "czznr", tag: "" };
const idIn = (at: NbaPlace) => (kind: string, n = 0) => `${at.ids}${kind.padEnd(5, "x")}${String(n).padStart(15, "0")}`;
const mail = (at: NbaPlace, local: string) => `${local}${at.tag}@${DOMAIN}`;

export const nbaCollege = (at: NbaPlace = HOME) => {
  const id = idIn(at);
  return {
    slug: at.slug, school: id("coll"), department: id("dept"), be: id("prog", 1), mtech: id("prog", 2), company: id("compy", 1), year: YEAR,
    /** The one student whose way of entry nobody has said. */
    notSaid: id("memb", 2026106),
    iqac: mail(at, "zz.iqac.e"), hod: mail(at, "zz.hod.e1"), principal: mail(at, "zz.cprincipal.e"), office: mail(at, "zz.cadmin.e"),
  };
};
export const NBA_COLLEGE = nbaCollege();

/* -------------------------------------------------------------------------- */
/* A report and its draft paper, at any sample college                         */
/* -------------------------------------------------------------------------- */

/** The judged items of a part, each with a mark and a line, but for those left open. */
export const sampleAnswers = (format: NbaFormat, scope: NbaScope, mark: string, open: readonly string[] = []): NbaAnswers =>
  nbaAnswersSchema.parse(Object.fromEntries(NBA_ITEMS[format].filter((i) => i.markedBy === "JUDGED" && nbaCriterionOf(i.code)!.scope === scope && !open.includes(i.code)).map((i, n) => [i.code, { marks: Math.round(i.marks * (0.55 + (n % 4) * 0.08)), words: `${mark}${i.text}: written by the ${scope === "COLLEGE" ? "quality cell" : "department"}, with its papers in the file for the visit.` }])));

/** What a college of 60 seats would type for a year of which no records are kept here. */
const TOTALS: Record<NbaTypedFigureCode, number> = {
  VISITING_HOURS: 54, FIRST_YEAR_SCIENCE_TEACHERS: 5, FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS: 2, MOVED_OUT: 1, LEFT_WITH_CERTIFICATE: 0,
  FIRST_YEAR_ENTRANTS: 54, SUPERNUMERARY_ENTRANTS: 3, LATERAL_ENTRANTS: 6, MULTIPLE_ENTRANTS: 0, GRADUATED_IN_TIME: 48,
  APPEARED: 58, WENT_ON: 52, MEAN_GRADE_POINT: 7.4, FINAL_YEAR_STUDENTS: 55, PLACED: 34, HIGHER_STUDY: 8, OWN_BUSINESS: 2,
  TEACHERS: 9, DOCTORATES: 3, ENGINEERING_MASTERS: 6, PROFESSORS: 1, ASSOCIATE_PROFESSORS: 2, ASSISTANT_PROFESSORS: 6,
  SERVICE_UNDER_1: 1, SERVICE_1_TO_2: 1, SERVICE_2_TO_3: 1, SERVICE_3_TO_4: 2, SERVICE_OVER_4: 4,
};
export const sampleTotals = (asked: readonly NbaTypable[]): NbaFigure[] => nbaFiguresSchema.parse(asked.map((f) => ({ item: f.item, year: f.year, figure: f.figure, value: TOTALS[f.figure], ...(f.programmeId === undefined ? {} : { programmeId: f.programmeId }) })));
const collegeFigures = (year: number): NbaFigure[] => sampleTotals([year, year - 1, year - 2].flatMap((y) => (["FIRST_YEAR_SCIENCE_TEACHERS", "FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS"] as const).map((figure) => ({ item: "9.1", year: y, figure }))));

type Sample = { schoolId: string; programmeId: string; departmentId: string; year: number; format: NbaFormat; setUp: Partial<NbaSetUp> & Pick<NbaSetUp, "engineeringProgrammeIds">; /** Every engineering degree course of the college, for its part. */ degrees: string[]; /** Not given: a plausible total wherever one may be typed. */ figures?: NbaFigure[]; open?: readonly string[]; byUserId: string | null; /** What a line written for a fixture begins with. */ mark: string };
export type SampleReport = { reportId: string; filingId: string; all: number; worked: number; openItems: number };

/** The programme's report, the college's part and the draft paper made of them. */
export async function writeNbaReport(db: PrismaClient, s: Sample): Promise<SampleReport> {
  const { schoolId, programmeId, year, format } = s;
  const paper = await db.collegeFiling.findFirst({ where: { schoolId, kind: "NBA_SAR", nbaReport: { schoolId, year, scopeKey: programmeId } }, orderBy: { generatedAt: "desc" }, select: { id: true, status: true, hash: true, figuresJson: true, nbaReportId: true } });
  const told = (reportId: string, filingId: string, figures: Record<string, number>): SampleReport => ({ reportId, filingId, all: figures.totalMarks ?? 0, worked: figures.workedMarks ?? 0, openItems: figures.openItems ?? 0 });
  if (paper && paper.status !== "DRAFT") return told(paper.nbaReportId!, paper.id, JSON.parse(paper.figuresJson) as Record<string, number>);
  const setUp = nbaSetUpSchema.parse(s.setUp);
  const figures = s.figures ?? sampleTotals((await nbaReportFacts(schoolId, programmeId, { year, format, setUp, figures: [] }))?.typable ?? []);
  let changed = false;
  const row = async (scopeKey: string, ofProgramme: string | null, part: { setUp: NbaSetUp; answers: NbaAnswers; figures: NbaFigure[] }): Promise<string> => {
    const data = { format, scopeJson: JSON.stringify(part.setUp), answersJson: JSON.stringify(part.answers), figuresJson: JSON.stringify(part.figures) };
    const key = { schoolId_year_scopeKey: { schoolId, year, scopeKey } };
    const before = await db.nbaReport.findUnique({ where: key });
    if (before && (Object.keys(data) as (keyof typeof data)[]).every((k) => before[k] === data[k])) return before.id;
    changed = true;
    return (await db.nbaReport.upsert({ where: key, create: { schoolId, year, scopeKey, programmeId: ofProgramme, updatedByUserId: s.byUserId, ...data }, update: { updatedByUserId: s.byUserId, ...data }, select: { id: true } })).id;
  };
  await row(NBA_COLLEGE_SCOPE, null, { setUp: nbaSetUpSchema.parse({ engineeringProgrammeIds: s.degrees }), answers: sampleAnswers(format, "COLLEGE", s.mark), figures: collegeFigures(year) });
  const reportId = await row(programmeId, programmeId, { setUp, answers: sampleAnswers(format, "PROGRAMME", s.mark, s.open), figures });
  const built = await buildFiling(schoolId, "NBA_SAR", year, null, s.departmentId, { snapshot: "live", programmeId });
  const hash = iqacHash(built.body);
  if (paper && !changed && paper.hash === hash) return told(reportId, paper.id, built.figures);
  // The hour comes after the rows', or the paper would be taken for one older than its answers.
  const data = { format: built.format, body: built.body, hash, figuresJson: JSON.stringify(built.figures), snapshotJson: built.snapshot ?? "{}", nbaReportId: reportId, generatedAt: new Date() };
  const filing = paper ? await db.collegeFiling.update({ where: { id: paper.id }, data, select: { id: true } }) : await db.collegeFiling.create({ data: { schoolId, kind: "NBA_SAR", year, departmentId: s.departmentId, generatedByUserId: s.byUserId, ...data }, select: { id: true } });
  return told(reportId, filing.id, built.figures);
}

/** The way of entry of a sample college's students, all of whom joined the first year. */
export async function sayWayOfEntry(db: PrismaClient, schoolId: string): Promise<void> {
  await db.studentProgramme.updateMany({ where: { schoolId, entryKind: null }, data: { entryKind: "FIRST_YEAR", entryYearOfStudy: 1 } });
}

/** Every present-format sample of the ZZ colleges: the college below, and ZZ Shastri's B.Tech in Tier I, nearly all of it typed. */
export async function buildNbaReports(db: PrismaClient): Promise<{ college: SampleReport; shastri: SampleReport | null }> {
  const college = await buildReportCollege(db);
  const shastri = await db.programme.findFirst({ where: { id: SR.shastri.programme, school: { slug: "zz-shastri-college" } }, select: { id: true, schoolId: true, departmentId: true } });
  if (!shastri) return { college, shastri: null };
  const admin = await db.membership.findFirst({ where: { schoolId: shastri.schoolId, role: "ADMIN", status: "ACTIVE" }, select: { userId: true } });
  return { college, shastri: await writeNbaReport(db, { schoolId: shastri.schoolId, programmeId: shastri.id, departmentId: shastri.departmentId, year: YEAR, format: "TIER1_2024", setUp: { engineeringProgrammeIds: [shastri.id] }, degrees: [shastri.id], byUserId: admin?.userId ?? null, mark: "ZZ " }) };
}

/** The demonstration engineering college: its first programme's report of the running year, autonomous and so in Tier I. */
export async function buildDemoNbaReport(db: PrismaClient, of: { schoolId: string; programmeId: string; departmentId: string; degrees: string[]; year: number; byUserId: string }): Promise<SampleReport> {
  await sayWayOfEntry(db, of.schoolId);
  return writeNbaReport(db, { ...of, format: "TIER1_2024", setUp: { engineeringProgrammeIds: [of.programmeId] }, mark: "" });
}

/* -------------------------------------------------------------------------- */
/* From set-up to signature, by the desks' own doors (zz-lifecycle.ts)          */
/* -------------------------------------------------------------------------- */

type Step = <T>(role: string, op: string, fn: () => Promise<T>) => Promise<T | null>;
/** A year's report of a programme: the coordinator sets it up, the head writes and types, the principal signs, and it is noted as filed. Null where a step was refused. */
export async function walkNbaReport(step: Step, by: { iqac: ActiveContext; hod: ActiveContext; principal: ActiveContext }, of: { programmeId: string; year: number; mark: string }): Promise<{ filingId: string; view: CouncilView } | null> {
  const [report, filings] = [await import("../src/lib/nba-report"), await import("../src/lib/iqac-filings")];
  const { programmeId, year } = of;
  const none = { answer: null };
  const items = (scope: NbaScope) => Object.entries(sampleAnswers("TIER2_2025", scope, of.mark)).map(([code, a]) => ({ code, ...none, score: a.marks, note: a.words }));
  // Nobody moved out: the records have a batch of which every student graduated, and more than entered cannot be accounted for.
  const typed = (v: CouncilView) => sampleTotals((v.report?.typable ?? []).filter((f) => f.value === null) as NbaTypable[]).map((f) => (f.figure === "MOVED_OUT" ? { ...f, value: 0 } : f));
  const nine = await step("IQAC", "nbaReport.saveNbaSetUp (the college's part)", () => report.saveNbaSetUp(by.iqac, { programmeId: NBA_COLLEGE_SCOPE, year, format: "TIER2_2025" }));
  const set = nine && (await step("IQAC", "nbaReport.saveNbaSetUp", () => report.saveNbaSetUp(by.iqac, { programmeId, year, format: "TIER2_2025" })));
  if (!nine || !set) return null;
  await step("IQAC", "nbaReport.saveNbaAnswers (the college's part)", () => report.saveNbaAnswers(by.iqac, { departmentId: null, programmeId: NBA_COLLEGE_SCOPE, year, items: items("COLLEGE") }));
  await step("IQAC", "nbaReport.saveNbaFigures (the college's part)", () => report.saveNbaFigures(by.iqac, { programmeId: NBA_COLLEGE_SCOPE, year, figures: typed(nine) }));
  await step("HOD", "nbaReport.saveNbaAnswers", () => report.saveNbaAnswers(by.hod, { departmentId: null, programmeId, year, items: items("PROGRAMME") }));
  await step("HOD", "nbaReport.saveNbaFigures", () => report.saveNbaFigures(by.hod, { programmeId, year, figures: typed(set) }));
  await step("IQAC", "iqacFilings.generateFiling NBA_SAR (a programme's)", () => filings.generateFiling(by.iqac, { kind: "NBA_SAR", year, cycleId: null, programmeId }));
  const made = (await step("IQAC", "nbaReport.nbaReportView (the draft)", () => report.nbaReportView(by.iqac, { programmeId, year })))?.report?.paper;
  if (!made) return null;
  await step("IQAC", "iqacFilings.submitFiling NBA_SAR (a programme's)", () => filings.submitFiling(by.iqac, made.id));
  await step("PRINCIPAL", "iqacFilings.signOffFiling NBA_SAR (a programme's)", () => filings.signOffFiling(by.principal, made.id, { decision: "SIGN", note: "Signed." }));
  await step("IQAC", "iqacFilings.markFiled NBA_SAR (a programme's)", () => filings.markFiled(by.iqac, made.id, {}));
  const view = await step("IQAC", "nbaReport.nbaReportView", () => report.nbaReportView(by.iqac, { programmeId, year }));
  return view && { filingId: made.id, view };
}

/* -------------------------------------------------------------------------- */
/* The college                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * A batch by the year it entered its first year: the entrants of the first year (`above`: of them, on fee-waiver seats) and
 * of the second, with a diploma; those who went on from years 1, 2 and 3, where that is over; how many finished in time and
 * in all; and where the finished ones went.
 */
type Batch = { year: number; seats: number; first: number; above?: number; lateral: number; wentOn: number[]; finished?: number; placed?: number; higher?: number; own?: number };
const BATCHES: Batch[] = [
  { year: 2026, seats: 120, first: 106, lateral: 0, wentOn: [] },
  { year: 2025, seats: 120, first: 90, lateral: 12, wentOn: [72] },
  { year: 2024, seats: 120, first: 125, above: 5, lateral: 12, wentOn: [100, 104] },
  { year: 2023, seats: 90, first: 85, lateral: 6, wentOn: [68, 70, 66] },
  { year: 2022, seats: 120, first: 114, lateral: 12, wentOn: [106, 110, 106], finished: 103, placed: 50, higher: 14, own: 4 },
  { year: 2021, seats: 120, first: 76, lateral: 28, wentOn: [72, 98, 96], finished: 96, placed: 40, higher: 10, own: 3 },
  { year: 2020, seats: 120, first: 125, above: 5, lateral: 12, wentOn: [125, 137, 137], finished: 137, placed: 70, higher: 20, own: 6 },
];
const MTECH_SEATS = 60;
/** The years whose results the report reads. Those of the first-year students of 2025-26 who went on: twelve carry a paper, and count as gone on. */
const RESULT_YEARS = [2023, 2024, 2025];
const CARRYING = 12;

type Teacher = { /** The part of the address before the @. */ email: string; name: string; designation: string; degree: "PHD" | "PG"; engineering: boolean | null; joined: string; left?: string; appointment?: string; off?: true };
const asst = (n: number, name: string, joined: string, more: Partial<Teacher> = {}): Teacher => ({ email: `zz.faculty.e${n}`, name, designation: "ASSISTANT_PROFESSOR", degree: "PG", engineering: true, joined, ...more });
const HEAD = "zz.hod.e1";
/** Fifteen who count throughout, and one more in each of the three years; the rest are on the staff and not counted. */
const TEACHERS: Teacher[] = [
  { email: HEAD, name: "ZZ Dr Madhura Sapre", designation: "PROFESSOR", degree: "PHD", engineering: null, joined: "2010-07-01" },
  asst(1, "ZZ Dr Anil Barve", "2012-07-01", { designation: "PROFESSOR", degree: "PHD", engineering: null }),
  asst(2, "ZZ Dr Seema Joglekar", "2014-07-01", { designation: "ASSOCIATE_PROFESSOR", degree: "PHD", engineering: null }),
  asst(3, "ZZ Dr Prakash Dhage", "2015-07-01", { designation: "ASSOCIATE_PROFESSOR", degree: "PHD", engineering: null }),
  asst(4, "ZZ Prof Nandini Gore", "2016-07-01", { designation: "ASSOCIATE_PROFESSOR" }),
  asst(5, "ZZ Prof Sachin Mohite", "2017-07-01", { designation: "ASSOCIATE_PROFESSOR" }),
  asst(6, "ZZ Prof Rupali Shete", "2018-07-01"),
  asst(7, "ZZ Prof Amol Thorat", "2019-07-01"),
  asst(8, "ZZ Prof Ketaki Bendre", "2019-07-01"),
  asst(9, "ZZ Prof Yogesh Salvi", "2020-07-01"),
  asst(10, "ZZ Prof Tejal Ghule", "2021-07-01"),
  asst(11, "ZZ Prof Mandar Oak", "2022-07-01"),
  asst(12, "ZZ Prof Shilpa Kamble", "2022-07-01"),
  // Nobody has said whether these two master's degrees are an M.E. or M.Tech.
  asst(13, "ZZ Prof Ganesh Lande", "2023-07-01", { engineering: null }),
  asst(14, "ZZ Prof Vaishali Unde", "2023-07-01", { engineering: null }),
  asst(15, "ZZ Prof Deepak Raskar", "2021-07-01", { left: "2026-03-15" }),
  asst(16, "ZZ Prof Aparna Limaye", "2025-07-01", { left: "2026-05-31" }),
  asst(17, "ZZ Prof Rahul Zende", "2025-10-01"),
  asst(18, "ZZ Prof Smita Vaze", "2019-07-01", { off: true }),
  asst(19, "ZZ Er Vinod Pathak", "2024-07-01", { designation: "VISITING_FACULTY", appointment: "VISITING" }),
];
const VISITING_HOURS: [number, number][] = [[2025, 60], [2024, 52], [2023, 40]];

const noon = (day: string) => new Date(`${day}T06:30:00Z`);
const inYear = (year: number) => `${year}–${String((year + 1) % 100).padStart(2, "0")}`;

type Student = { n: number; batch: Batch; lateral: boolean; nth: number; /** The year of study after which the student left, and how the course ended. */ leftAfter: number | null; finished: boolean };
/** Of a batch those who left after a year of study are the last of its list; a diploma entrant never leaves before the second year ends. */
function studentsOf(b: Batch): Student[] {
  const first = Array.from({ length: b.first }, (_, i) => ({ lateral: false, nth: i + 1 }));
  const all = [...first, ...Array.from({ length: b.lateral }, (_, i) => ({ lateral: true, nth: b.first + i + 1 }))];
  let here = all;
  const leftAfter = new Map<number, number>();
  b.wentOn.forEach((n, k) => {
    // In the first year only its own entrants sit; the diploma entrants come after it.
    const sitting = k === 0 ? here.filter((s) => !s.lateral) : [...here].sort((x, y) => Number(y.lateral) - Number(x.lateral) || x.nth - y.nth);
    for (const s of sitting.slice(n)) leftAfter.set(s.nth, k + 1);
    here = here.filter((s) => !leftAfter.has(s.nth));
  });
  const done = new Set(here.slice(0, b.finished ?? 0).map((s) => s.nth));
  return all.map((s) => ({ n: b.year * 1000 + s.nth, batch: b, ...s, leftAfter: leftAfter.get(s.nth) ?? null, finished: done.has(s.nth) }));
}

export async function buildReportCollege(db: PrismaClient, at: NbaPlace = HOME): Promise<SampleReport> {
  const N = nbaCollege(at);
  const id = idIn(at);
  const s = N.school;
  const streamsJson = JSON.stringify(["ENGINEERING"]);
  const existing = await db.school.findUnique({ where: { id: s }, select: { id: true } });
  if (!existing) await db.school.create({ data: { id: s, slug: N.slug, name: at.name, code: schoolCode(at.name.replace("ZZ ", "")), kind: "AUTONOMOUS_COLLEGE", isTestFixture: true, streamsJson, city: "Pune", region: "Maharashtra", country: "India", contactEmail: `office.${N.slug}@${DOMAIN}`, timezone: "Asia/Kolkata", brandPrimary: "#0f766e", verifiedAt: new Date(), affiliatingUniversity: "Savitribai Phule Pune University", aisheCode: "C-99004", nirfCategory: "ENGINEERING" } });
  await db.schoolModule.createMany({ data: ["ACADEMICS", "IQAC", "EXAMS", "PLACEMENT"].map((module) => ({ schoolId: s, module })), skipDuplicates: true });

  /* The people. */
  const person = async (email: string, name: string, role: string, title: string, joined: string, left?: string) => {
    const user = await db.user.upsert({ where: { email }, create: { email, name, isTestFixture: true, emailVerifiedAt: new Date(), isMinor: false, birthdate: new Date("1980-04-12T00:00:00Z") }, update: {}, select: { id: true } });
    const m = await db.membership.upsert({ where: { userId_schoolId_role: { userId: user.id, schoolId: s, role } }, create: { userId: user.id, schoolId: s, role, status: "ACTIVE", title, joinedAt: noon(joined), leftAt: left ? noon(left) : null }, update: {}, select: { id: true } });
    return { userId: user.id, id: m.id };
  };
  const office = await person(N.office, "ZZ Vaijayanti Karve", "ADMIN", "Registrar", "2010-07-01");
  await person(N.principal, "ZZ Dr Ashok Gadre", "PRINCIPAL", "Principal", "2010-07-01");
  const iqac = await person(N.iqac, "ZZ Dr Leena Phatak", "IQAC", "Quality coordinator", "2012-07-01");
  const teachers: { t: Teacher; id: string }[] = [];
  for (const t of TEACHERS) teachers.push({ t, id: (await person(mail(at, t.email), t.name, t.email === HEAD ? "HOD" : "FACULTY", t.email === HEAD ? "Head, Department of Civil Engineering" : "Civil Engineering", t.joined, t.left)).id });

  /* The courses, and their letters: the council's by the year, the university's and the one of autonomy without an end. */
  await db.department.upsert({ where: { id: N.department }, create: { id: N.department, schoolId: s, code: "CIVIL", name: "ZZ Civil Engineering", hodMembershipId: teachers[0]!.id }, update: {} });
  await db.facultyRecord.createMany({ data: teachers.map(({ t, id: membershipId }) => ({ schoolId: s, membershipId, designation: t.designation, appointment: t.appointment ?? "REGULAR", highestQualification: t.degree, masterInEngineering: t.engineering, joinedOn: t.joined, departmentId: N.department, updatedByUserId: office.userId })), skipDuplicates: true });
  const rules = JSON.stringify({ minPercentPerCourse: 40, atktLimit: 4, totalCredits: 160, internalMax: 40, externalMax: 60, minTermCredits: 4, maxTermCredits: 26 });
  for (const p of [
    { id: N.be, code: "BECIVIL", name: "ZZ B.E. Civil Engineering", level: "UG", durationYears: 4, intake: 120 },
    { id: N.mtech, code: "MTSTRUCT", name: "ZZ M.Tech Structural Engineering", level: "PG", durationYears: 2, intake: MTECH_SEATS },
  ]) await db.programme.upsert({ where: { id: p.id }, create: { ...p, schoolId: s, departmentId: N.department, regulator: "AICTE", stream: "ENGINEERING" }, update: {} });
  const scheme = id("schem", 1);
  await db.scheme.createMany({ data: [{ id: scheme, schoolId: s, programmeId: N.be, name: "ZZ B.E. 2020", effectiveYear: 2020, passingRules: rules }], skipDuplicates: true });
  const letters = [
    ...BATCHES.map((b) => ({ n: b.year, kind: "COUNCIL_YEARLY", body: "AICTE", from: b.year, to: b.year, seats: b.seats, on: `${b.year}-05-15` })),
    { n: 1, kind: "AFFILIATION_PERMANENT", body: "UNIVERSITY", from: 2010, to: null, seats: 120, on: "2010-05-20" },
    // Autonomous since 2024-25: its first autonomous batch is in its final year in 2027-28, so a report for 2026-27 is in Tier II.
    { n: 2, kind: "AUTONOMY", body: "UGC", from: 2024, to: null, seats: null, on: "2024-04-10" },
  ];
  await db.collegeApproval.createMany({ data: letters.map((l) => ({ id: id("lettr", l.n), schoolId: s, kind: l.kind, body: l.body, state: "GRANTED", letterNumber: `ZZ/${l.body}/${l.from}`, letterDate: l.on, fromSession: l.from, toSession: l.to, createdByUserId: office.userId })), skipDuplicates: true });
  await db.collegeApprovalSeat.createMany({ data: letters.flatMap((l) => (l.seats === null ? [] : [{ programmeId: N.be, seats: l.seats }, { programmeId: N.mtech, seats: MTECH_SEATS }].map((x) => ({ schoolId: s, approvalId: id("lettr", l.n), ...x })))), skipDuplicates: true });

  /* The students. */
  const students = BATCHES.flatMap(studentsOf);
  const member = (n: number) => id("memb", n);
  const user = (n: number) => id("user", n);
  const entered = (x: Student) => x.batch.year + (x.lateral ? 1 : 0);
  // The day after the results of the year; whoever finished left on the day of the last one.
  const leftOn = (x: Student): string | null => (x.finished ? `${x.batch.year + 4}-05-20` : x.leftAfter ? `${x.batch.year + x.leftAfter}-07-15` : null);
  const studyYear = (x: Student) => x.leftAfter ?? Math.min(4, YEAR - x.batch.year + 1);
  const prn = (x: Student) => `ZZE${x.batch.year}${String(x.nth).padStart(3, "0")}`;
  const seatKind = (x: Student) => (!x.lateral && x.nth <= (x.batch.above ?? 0) ? "TFWS" : "OPEN");
  await db.user.createMany({ data: students.map((x) => ({ id: user(x.n), email: mail(at, `zz.nbs.${x.batch.year}.${String(x.nth).padStart(3, "0")}`), name: `ZZ Student ${x.batch.year}-${String(x.nth).padStart(3, "0")}`, isTestFixture: true, emailVerifiedAt: new Date(), isMinor: false, birthdate: new Date(`${x.batch.year - 18}-04-12T00:00:00Z`) })), skipDuplicates: true });
  await db.membership.createMany({ data: students.map((x) => ({ id: member(x.n), userId: user(x.n), schoolId: s, role: "STUDENT", status: "ACTIVE", joinedAt: noon(`${entered(x)}-07-15`), leftAt: leftOn(x) ? noon(leftOn(x)!) : null })), skipDuplicates: true });
  await db.studentProgramme.createMany({ data: students.map((x) => ({ schoolId: s, studentMembershipId: member(x.n), programmeId: N.be, schemeId: scheme, entryYear: entered(x), ...(member(x.n) === N.notSaid ? {} : { entryKind: x.lateral ? "LATERAL" : "FIRST_YEAR", entryYearOfStudy: x.lateral ? 2 : 1 }), yearOfStudy: studyYear(x), semester: studyYear(x) * 2 - 1, prn: prn(x), status: x.finished ? "COMPLETED" : x.leftAfter ? "EXITED" : "ACTIVE" })), skipDuplicates: true });
  await db.programmeEnrolment.createMany({ data: students.map((x) => ({ schoolId: s, studentMembershipId: member(x.n), programmeId: N.be, yearOfEntry: entered(x), category: "OPEN", quota: "CAP", seatKind: seatKind(x), status: x.finished ? "COMPLETED" : x.leftAfter ? "LEFT" : "ACTIVE" })), skipDuplicates: true });
  await db.pupilRecord.createMany({ data: students.map((x) => ({ schoolId: s, studentMembershipId: member(x.n), prn: prn(x), yearOfEntry: entered(x) })), skipDuplicates: true });

  /* The terms of seven years, and the even semesters' results of the three that the report reads, out in the July after. */
  const term = (year: number, half: 1 | 2) => id("term", year * 10 + half);
  await db.academicTerm.createMany({ data: BATCHES.flatMap(({ year }) => [
    { id: term(year, 1), schoolId: s, name: `ZZ Odd ${inYear(year)}`, academicYear: inYear(year), startsOn: `${year}-07-15`, endsOn: `${year}-11-30`, registrationOpensOn: `${year}-07-01`, registrationClosesOn: `${year}-07-31` },
    { id: term(year, 2), schoolId: s, name: `ZZ Even ${inYear(year)}`, academicYear: inYear(year), startsOn: `${year + 1}-01-02`, endsOn: `${year + 1}-05-31`, registrationOpensOn: `${year}-12-15`, registrationClosesOn: `${year + 1}-01-15` },
  ]), skipDuplicates: true });
  const courses = [[2, 1, "Engineering Mechanics", 8], [2, 2, "Building Drawing", 2], [4, 1, "Theory of Structures", 4], [6, 1, "Design of Concrete Structures", 4]] as const;
  const course = (semester: number, nth: number) => id("cours", semester * 10 + nth);
  await db.course.createMany({ data: courses.map(([semester, nth, name, credits]) => ({ id: course(semester, nth), schoolId: s, schemeId: scheme, code: `CE${semester}0${nth}`, name: `ZZ ${name}`, semester, creditsL: credits })), skipDuplicates: true });
  const [session, run] = [(y: number) => id("sessn", y), (y: number) => id("rsrun", y)];
  await db.examSession.createMany({ data: RESULT_YEARS.map((y) => ({ id: session(y), schoolId: s, name: `ZZ Summer ${y + 1}`, termId: term(y, 2), status: "PUBLISHED", createdByUserId: office.userId })), skipDuplicates: true });
  await db.resultRun.createMany({ data: RESULT_YEARS.map((y) => ({ id: run(y), schoolId: s, sessionId: session(y), number: 1, status: "PUBLISHED", computedAt: noon(`${y + 1}-07-08`), computedByUserId: office.userId, publishedAt: noon(`${y + 1}-07-10`), publishedByUserId: office.userId })), skipDuplicates: true });
  // Of those who went on, half have 7 and half 8 points, so the mean is 7.5; whoever carries a paper has 10 in the large course and none in the small one, which is 8.
  const sat = RESULT_YEARS.flatMap((y) => [1, 2, 3].flatMap((k) => {
    const here = students.filter((x) => x.batch.year === y - k + 1 && !(x.lateral && k === 1) && (x.leftAfter === null || x.leftAfter >= k));
    let on = 0;
    return here.map((x) => {
      const wentOn = x.leftAfter !== k;
      const eight = wentOn && on++ % 2 === 0;
      return { x, y, k, wentOn, eight, carries: eight && y === 2025 && k === 1 && on <= CARRYING * 2 };
    });
  }));
  const GRADE: Record<number, string> = { 100: "O", 80: "A", 70: "B+", 0: "F" };
  const results = sat.flatMap((r) => courses.filter(([semester]) => semester === r.k * 2).map(([semester, nth, , credits]) => {
    const points = !r.wentOn ? 0 : r.carries ? (nth === 1 ? 100 : 0) : r.eight ? 80 : 70;
    return { schoolId: s, runId: run(r.y), studentMembershipId: member(r.x.n), courseId: course(semester, nth), creditsTenths: credits * 10, totalMilli: points === 0 ? 25_000 : points * 800, maxMilli: 100_000, grade: GRADE[points]!, pointsTenths: points, status: points === 0 ? "FAIL" : "PASS" };
  }));
  await db.courseResult.createMany({ data: results, skipDuplicates: true });
  await db.termResult.createMany({ data: sat.map((r) => {
    const attempted = courses.filter(([semester]) => semester === r.k * 2).reduce((n, c) => n + c[3] * 10, 0);
    return { schoolId: s, runId: run(r.y), termId: term(r.y, 2), studentMembershipId: member(r.x.n), sgpaHundredths: r.wentOn ? (r.eight ? 800 : 700) : 0, creditsAttemptedTenths: attempted, creditsEarnedTenths: !r.wentOn ? 0 : r.carries ? 80 : attempted, status: !r.wentOn ? "FAIL" : r.carries ? "ATKT" : "PASS" };
  }), skipDuplicates: true });
  await db.backlog.createMany({ data: sat.filter((r) => r.carries).map((r) => ({ schoolId: s, studentMembershipId: member(r.x.n), courseId: course(2, 2), firstFailedSessionId: session(r.y), firstFailedAt: noon(`${r.y + 1}-07-10`), lastSessionId: session(r.y) })), skipDuplicates: true });

  /* Where the last three batches went. One student holds an internship alone, which is not a job. */
  await db.company.createMany({ data: [{ id: N.company, name: "ZZ Bhima Infrastructure", identifier: `ZZ-NBA-${at.ids.toUpperCase()}`, pointOfContact: "ZZ Meghna Lele, hr@bhima.zz.test", createdByUserId: office.userId, createdBySchoolId: s, verifiedAt: new Date() }], skipDuplicates: true });
  for (const b of BATCHES.filter((x) => x.finished)) {
    const drive = id("drive", b.year);
    const out = b.year + 4;
    await db.drive.createMany({ data: [{ id: drive, schoolId: s, companyId: N.company, kind: "ON_CAMPUS", title: `ZZ Site engineer ${out}`, packageMinRupees: 420_000, packageMaxRupees: 540_000, status: "CLOSED", closedAt: noon(`${out}-03-10`), createdByUserId: office.userId }], skipDuplicates: true });
    const finished = students.filter((x) => x.batch === b && x.finished);
    const [placed, rest] = [finished.slice(0, b.placed), finished.slice(b.placed)];
    const offer = (x: Student, kind: string, rupees: number) => ({ schoolId: s, driveId: drive, studentMembershipId: member(x.n), packageRupees: rupees, kind, acceptedAt: noon(`${out}-02-20`), byUserId: office.userId, createdAt: noon(`${out}-02-10`) });
    await db.offer.createMany({ data: [...placed.map((x, i) => offer(x, "JOB", 420_000 + (i % 5) * 30_000)), ...(b.year === 2022 ? [offer(rest.at(-1)!, "INTERNSHIP", 180_000)] : [])], skipDuplicates: true });
    await db.placementProfile.createMany({ data: rest.slice(0, b.higher! + b.own!).map((x, i) => ({ schoolId: s, studentMembershipId: member(x.n), higherStudies: i < b.higher!, entrepreneur: i >= b.higher! })), skipDuplicates: true });
  }

  const off = teachers.filter((x) => x.t.off).map((x) => x.id);
  return writeNbaReport(db, {
    schoolId: s, programmeId: N.be, departmentId: N.department, year: YEAR, format: "TIER2_2025", degrees: [N.be],
    setUp: { engineeringProgrammeIds: [N.be], seatKindsAboveApproved: ["TFWS"], teachersTakenOff: off.flatMap((membershipId) => [YEAR, YEAR - 1, YEAR - 2].map((year) => ({ membershipId, year, reason: "FIRST_YEAR_ONLY" as const }))) },
    figures: nbaFiguresSchema.parse(VISITING_HOURS.map(([year, value]) => ({ item: "5.4", year, figure: "VISITING_HOURS", value }))),
    open: ["4.7.4", "6.2.2"], byUserId: iqac.userId, mark: "ZZ ",
  });
}
