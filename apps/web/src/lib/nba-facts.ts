import "server-only";
import {
  NBA_COLLEGE_SCOPE,
  NBA_DATES,
  NBA_RULES,
  NBA_TYPED_FIGURES,
  NBA_TYPED_OF_OTHER_COURSES,
  nbaAnswerSchema,
  nbaFigureSchema,
  nbaFormatSchema,
  nbaSetUpSchema,
  type ApprovalBody,
  type NbaAnswers,
  type NbaFigure,
  type NbaFormat,
  type NbaSetUp,
  type NbaTypedFigure,
  type NbaTypedFigureCode,
  type SeatsFrom,
  type TakeOffReason,
} from "@edulink/contracts";
import { approvedSeats, type SeatsIn } from "./approval-seats";
import { streamProgrammes } from "./council-filings";
import { todayKey } from "./dates";
import { db } from "./db";
import { yearsOfStudy } from "./exam-cell-marks";
import { everyAdmission, judgedInTime, type Admission } from "./final-year-results";
import { readJson } from "./json";
import { nbaSeatYears, nbaYearsRead, type NbaByYear, type NbaPerformanceItem, type NbaProgramme, type NbaProgrammeFigures, type NbaProgrammeItem, type NbaYearFigures } from "./nba-rules";
import { collegeZone, daySpan, isFullTime, onStaff, serviceIn, staffOf, yearSpan, type StaffPerson } from "./on-the-rolls";
import { placedBy } from "./teachers-there";
import { recordsThatDiffer, type RecordsDiffer } from "./joining-day";
import { placementTable } from "./placement-analytics";
import { batchStudents } from "./placement-record";

/**
 * WHAT THE COLLEGE'S RECORDS SAY FOR THE ENGINEERING ACCREDITATION REPORT: the figures nba-rules.ts works the marks from,
 * by programme and year, and what is missing. Nothing is stored and no mark is worked out here.
 *
 * YEARS are academic years by their first calendar year. A batch is named by the year it entered the first year, also for
 * a student who joined it in the second (placement-record.ts).
 *
 * A FIGURE THE RECORDS DO NOT HOLD IS null, NEVER 0. The records hold a year when a term of it is kept here and the batch
 * (or, for teachers, the department) has somebody on record. A college that joined later has its present students and
 * teachers on record in those earlier years too, but not whoever left before it came, so for a year without a term they
 * are not counted. That is the year for which the college may type its totals (the owner's question of 23 December 2026;
 * `needsNoRecords` in NBA_TYPED_FIGURES says of which figures): `typable` names them, and any other typed figure is not read.
 *
 * APPROVED SEATS are a letter's or not known: the number typed on the course is today's and is only shown beside the year.
 * A course that began within these years has no letter for the ones before it: the coordinator names its first session
 * (`firstSessions` of the set-up), and before that it had no seats and no students, which is known.
 *
 * NOT IN THE RECORDS: a "separate division" (the Board's own line in 4.2). Nothing here says of a division that it was
 * approved apart, so it is never handed in and `separateDivisionNotKept` has the page say so.
 */

/* -------------------------------------------------------------------------- */
/* The report's row                                                            */
/* -------------------------------------------------------------------------- */

export type NbaReportRow = {
  id: string;
  year: number;
  /** The programme's id, or NBA_COLLEGE_SCOPE. */
  scopeKey: string;
  programmeId: string | null;
  format: NbaFormat;
  setUp: NbaSetUp;
  answers: NbaAnswers;
  figures: NbaFigure[];
  updatedByUserId: string | null;
  updatedAt: Date;
};

const valid = <T>(xs: unknown[], schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false } }): T[] =>
  xs.flatMap((x) => {
    const r = schema.safeParse(x);
    return r.success ? [r.data] : [];
  });

/**
 * THE ONE READER OF AN NbaReport ROW. `reader.departmentIds`: the departments a head heads; null for the coordinator, the
 * office, the principal and a job. A head reads the reports of their own programmes and the college's part; any other
 * row is null to them, as one that does not exist. `client`: the caller's transaction, where the row is read to be written.
 */
export async function readNbaReport(reader: { schoolId: string; departmentIds: readonly string[] | null }, which: { year: number; scopeKey: string } | { id: string }, client: Pick<typeof db, "nbaReport"> = db): Promise<NbaReportRow | null> {
  const row = await client.nbaReport.findFirst({ where: { schoolId: reader.schoolId, ...which }, include: { programme: { select: { departmentId: true } } } });
  if (!row) return null;
  if (reader.departmentIds !== null && row.scopeKey !== NBA_COLLEGE_SCOPE && !(row.programme && reader.departmentIds.includes(row.programme.departmentId))) return null;
  const setUp = nbaSetUpSchema.safeParse(readJson<unknown>(row.scopeJson, {}));
  const answers = Object.entries(readJson<Record<string, unknown>>(row.answersJson, {})).flatMap(([code, a]) => valid([a], nbaAnswerSchema).map((x) => [code, x] as const));
  const figures = readJson<unknown>(row.figuresJson, []);
  return {
    id: row.id,
    year: row.year,
    scopeKey: row.scopeKey,
    programmeId: row.programmeId,
    format: nbaFormatSchema.parse(row.format),
    setUp: setUp.success ? setUp.data : nbaSetUpSchema.parse({}),
    answers: Object.fromEntries(answers),
    // The column's own default is an empty object.
    figures: Array.isArray(figures) ? valid(figures, nbaFigureSchema) : [],
    updatedByUserId: row.updatedByUserId,
    updatedAt: row.updatedAt,
  };
}

/* -------------------------------------------------------------------------- */
/* What the page suggests: the year, the format, the set-up                     */
/* -------------------------------------------------------------------------- */

const two = (n: number) => String(n).padStart(2, "0");
const dayIn = (year: number, d: { month: number; day: number }) => `${year}-${two(d.month)}-${two(d.day)}`;

/** The earliest year a first session may be typed as. */
export const FIRST_YEAR_TYPED = 2000;

/** The year a report going in on this day is for: up to 30 September the one before the running year, after it the running one. */
export function nbaReportYear(day: string): number {
  const year = Number(day.slice(0, 4));
  return day <= dayIn(year, NBA_DATES.reportForPreviousYearUntil) ? year - 1 : year;
}

/**
 * Tier I when the students in their final year entered while the college was autonomous, by its letters. Null where no
 * letter of autonomy names its first session: the coordinator then chooses.
 */
export function nbaFormatFor(letters: readonly { fromSession: number | null; toSession: number | null; validUntil: string | null }[], reportYear: number, durationYears: number): NbaFormat | null {
  const dated = letters.filter((l) => l.fromSession !== null);
  if (!dated.length) return null;
  const batch = reportYear - (durationYears - 1);
  const covered = dated.some((l) => l.fromSession! <= batch && (l.toSession === null || l.toSession >= batch) && (l.validUntil === null || l.validUntil >= yearSpan(batch).from));
  return covered ? "TIER1_2024" : "TIER2_2025";
}

/** Fee-waiver seats stand above the approved ones; the college says which others do. */
const ABOVE_APPROVED_SUGGESTED = ["TFWS"];

/** What a new report starts from. `format` null: no letter of autonomy is on file. Null for a programme that is not the college's. */
export async function nbaSuggested(schoolId: string, programmeId: string, reportYear: number): Promise<{ format: NbaFormat | null; setUp: NbaSetUp } | null> {
  const programme = await db.programme.findFirst({ where: { id: programmeId, schoolId }, select: { departmentId: true, durationYears: true } });
  if (!programme) return null;
  const [letters, { programmes }] = await Promise.all([
    db.collegeApproval.findMany({ where: { schoolId, kind: "AUTONOMY", state: "GRANTED" }, select: { fromSession: true, toSession: true, validUntil: true } }),
    streamProgrammes(schoolId, "ENGINEERING", new Date(`${yearSpan(reportYear).to}T23:59:59.999Z`)),
  ]);
  const own = programmes.filter((p) => p.departmentId === programme.departmentId && (p.level === "UG" || p.level === "PG")).map((p) => p.id);
  return { format: nbaFormatFor(letters, reportYear, programme.durationYears), setUp: nbaSetUpSchema.parse({ engineeringProgrammeIds: own, seatKindsAboveApproved: ABOVE_APPROVED_SUGGESTED }) };
}

/* -------------------------------------------------------------------------- */
/* Which years the records hold, and what may be typed                         */
/* -------------------------------------------------------------------------- */

/** The academic years of which a term is kept here. */
async function yearsKept(schoolId: string): Promise<Set<number>> {
  const terms = await db.academicTerm.findMany({ where: { schoolId }, select: { academicYear: true }, distinct: ["academicYear"] });
  return new Set(terms.map((t) => Number(t.academicYear.slice(0, 4))));
}

export type NbaTypable = Pick<NbaFigure, "item" | "year" | "figure" | "programmeId">;
const isTyped = (x: NbaFigure, f: NbaTypable) => x.item === f.item && x.figure === f.figure && x.year === f.year && x.programmeId === f.programmeId;

/** Every figure the report's items read that a college could type at all, once, under the item it is typed under. */
function figuresAsked(format: NbaFormat, reportYear: number): NbaTypable[] {
  const read = nbaYearsRead(format, reportYear);
  const out = new Map<string, NbaTypable>();
  for (const item of Object.keys(read) as (NbaProgrammeItem | "9.1")[])
    for (const [code, spec] of Object.entries(NBA_TYPED_FIGURES) as [NbaTypedFigureCode, NbaTypedFigure][]) {
      if (!spec.items.includes(item)) continue;
      const years = item === "5.1" && spec.of === "BATCH" ? read[item].flatMap((y) => nbaSeatYears(format, "UG", y)) : read[item];
      const under = PERFORMANCE_ITEMS.includes(spec.items[0] as NbaPerformanceItem) ? item : spec.items[0]!;
      for (const year of years) out.set(`${under}|${code}|${year}`, { item: under, year, figure: code });
    }
  return [...out.values()];
}
const PERFORMANCE_ITEMS: readonly NbaPerformanceItem[] = ["4.3", "4.4", "4.5"];

/** The academic year whose records a batch's figure comes from. */
const yearOfFigure = (code: NbaTypedFigureCode, batch: number, durationYears: number): number => {
  if (code === "FIRST_YEAR_ENTRANTS" || code === "SUPERNUMERARY_ENTRANTS") return batch;
  if (code === "LATERAL_ENTRANTS" || code === "MULTIPLE_ENTRANTS") return batch + 1;
  return batch + durationYears - 1;
};

/* -------------------------------------------------------------------------- */
/* Teachers by the Board's dates                                               */
/* -------------------------------------------------------------------------- */

export type NbaLeftOutReason = TakeOffReason | "JOINED_LATE" | "LEFT_EARLY" | "NOT_FULL_TIME";

/**
 * Whether a teacher counts for a year: joined by 31 August and still there on 30 April. While 30 April is ahead, there
 * today. One with no joining day counts, and is listed. Somebody on contract is so here in both semesters, which the Board
 * asks as well. (The owner's question of 23 December 2026; for NAAC anybody on the staff in the year counts, on-the-rolls.ts.)
 */
export function outByDates(p: StaffPerson, year: number, today: string): "JOINED_LATE" | "LEFT_EARLY" | null {
  const joinedBy = dayIn(year, NBA_DATES.teacherJoinedBy);
  // The place held in the year speaks: whoever left years ago and came back in October joined late.
  const { joined } = serviceIn(p, year, yearSpan(year));
  if (joined !== null && joined > joinedBy) return "JOINED_LATE";
  return onStaff(p, daySpan(joinedBy)) && onStaff(p, daySpan(boardDays(year, today).stillThere)) ? null : "LEFT_EARLY";
}
function boardDays(year: number, today: string): { stillThere: string; finished: boolean } {
  const last = dayIn(year + 1, NBA_DATES.teacherStillThereOn);
  return { stillThere: today < last ? today : last, finished: today >= last };
}

export type NbaTeacher = { membershipId: string; name: string; departmentId: string; designation: string | null; qualification: string | null; joined: string | null; left: string | null };
export type NbaTeacherYear = {
  year: number;
  /** False while 30 April of the year is ahead: those there now are counted, and the page says "year not finished". */
  finished: boolean;
  /** False: no term of the year is kept here, so nobody is counted and the college may type its totals. */
  held: boolean;
  counted: NbaTeacher[];
  /** On the staff in the year and not counted, with the reason. */
  leftOut: (NbaTeacher & { why: NbaLeftOutReason })[];
  /** Counted teachers the timetable suggests taking off. The coordinator decides: it shows no project work. */
  suggested: { membershipId: string; reason: Exclude<TakeOffReason, "VISITING"> }[];
};

/** The days of the place held in that year, which its list shows: somebody who came back has earlier ones too. */
const datesIn = (p: StaffPerson, year: number) => {
  const { joined, left } = serviceIn(p, year, yearSpan(year));
  return { joined, left };
};

/** Whole years from one day to another. */
const wholeYears = (from: string, to: string) => Math.max(0, Number(to.slice(0, 4)) - Number(from.slice(0, 4)) - (to.slice(5) < from.slice(5) ? 1 : 0));

type Gaps = { joiningDay: Set<string>; masters: Set<string>; qualification: Set<string>; rank: Set<string> };

async function teachersByYear(schoolId: string, zone: string, today: string, years: readonly number[], of: { departmentIds: readonly string[]; ownDepartmentId: string; ownServiceOnly: boolean; setUp: NbaSetUp; engineering: ReadonlySet<string>; kept: ReadonlySet<number> }) {
  const [people, links, headed, offerings] = await Promise.all([
    // The principal too: the Board counts a post-holder who teaches in the department.
    staffOf(schoolId, ["FACULTY", "HOD", "PRINCIPAL"], zone),
    db.departmentFaculty.findMany({ where: { schoolId }, select: { membershipId: true, departmentId: true } }),
    db.department.findMany({ where: { schoolId, hodMembershipId: { not: null } }, orderBy: { code: "asc" }, select: { id: true, hodMembershipId: true } }),
    db.courseOffering.findMany({ where: { schoolId, facultyMembershipId: { not: null }, term: { OR: years.map((y) => ({ academicYear: { startsWith: String(y) } })) } }, select: { facultyMembershipId: true, term: { select: { academicYear: true } }, course: { select: { semester: true, scheme: { select: { programmeId: true, programme: { select: { level: true } } } } } } } }),
  ]);
  const departmentOf = placedBy(links, headed);
  const here = people.flatMap((p) => {
    const departmentId = departmentOf(p);
    return departmentId && of.departmentIds.includes(departmentId) ? [{ p, departmentId }] : [];
  });
  const degrees = new Map((here.length ? await db.facultyRecord.findMany({ where: { schoolId, membershipId: { in: here.flatMap((x) => x.p.ids) } }, select: { membershipId: true, masterInEngineering: true } }) : []).map((r) => [r.membershipId, r.masterInEngineering]));
  const gaps: Gaps = { joiningDay: new Set(), masters: new Set(), qualification: new Set(), rank: new Set() };
  const figures: Record<number, NbaYearFigures> = {};
  const list = years.map((year): NbaTeacherYear => {
    const { stillThere, finished } = boardDays(year, today);
    const line = ({ p, departmentId }: (typeof here)[number]): NbaTeacher => ({ membershipId: p.id, name: p.name, departmentId, designation: p.designation, qualification: p.qualification, joined: p.joined, left: p.left });
    const inYear = here.filter(({ p }) => onStaff(p, yearSpan(year)));
    const held = of.kept.has(year) && inYear.length > 0;
    if (!held) return { year, finished, held, counted: [], leftOut: [], suggested: [] };
    const why = ({ p }: (typeof here)[number]): NbaLeftOutReason | null => (!isFullTime(p) ? "NOT_FULL_TIME" : (outByDates(p, year, today) ?? of.setUp.teachersTakenOff.find((t) => t.year === year && p.ids.includes(t.membershipId))?.reason ?? null));
    const counted = inYear.filter((x) => why(x) === null);
    const count = (f: (p: StaffPerson) => boolean, among = counted) => among.filter((x) => f(x.p)).length;
    const isMaster = (p: StaffPerson) => p.qualification === "PG" || p.qualification === "MPHIL";
    // A master's nobody has described, and a rank or a joining day not recorded, bring no points and are listed.
    const inEngineering = (p: StaffPerson) => degrees.get(p.id) ?? null;
    const ranked = ["PROFESSOR", "ASSOCIATE_PROFESSOR", "ASSISTANT_PROFESSOR", "LECTURER"];
    for (const { p } of counted) {
      if (p.joined === null) gaps.joiningDay.add(p.id);
      if (p.qualification === null) gaps.qualification.add(p.id);
      if (isMaster(p) && inEngineering(p) === null) gaps.masters.add(p.id);
      if (!ranked.includes(p.designation ?? "")) gaps.rank.add(p.id);
    }
    const serving = of.ownServiceOnly ? counted.filter((x) => x.departmentId === of.ownDepartmentId) : counted;
    const served = (n: number) => count((p) => Math.min(4, p.joined === null ? 0 : wholeYears(p.joined, stillThere)) === n, serving);
    figures[year] = {
      TEACHERS: counted.length,
      DOCTORATES: count((p) => p.qualification === "PHD"),
      ENGINEERING_MASTERS: count((p) => isMaster(p) && inEngineering(p) === true),
      MASTERS_NOT_SAID: count((p) => isMaster(p) && inEngineering(p) === null),
      PROFESSORS: count((p) => p.designation === "PROFESSOR"),
      ASSOCIATE_PROFESSORS: count((p) => p.designation === "ASSOCIATE_PROFESSOR"),
      ASSISTANT_PROFESSORS: count((p) => p.designation === "ASSISTANT_PROFESSOR" || p.designation === "LECTURER"),
      SERVICE_UNDER_1: served(0),
      SERVICE_1_TO_2: served(1),
      SERVICE_2_TO_3: served(2),
      SERVICE_3_TO_4: served(3),
      SERVICE_OVER_4: served(4),
    };
    const taught = offerings.filter((o) => o.term.academicYear.startsWith(String(year)));
    const suggested = counted.flatMap(({ p }): NbaTeacherYear["suggested"] => {
      if (!taught.length) return [];
      const mine = taught.filter((o) => p.ids.includes(o.facultyMembershipId!)).map((o) => o.course);
      const engineering = mine.filter((c) => of.engineering.has(c.scheme.programmeId));
      const reason = !mine.length ? "NO_TEACHING" : !engineering.length ? "OTHER_PROGRAMME" : engineering.every((c) => c.scheme.programme.level === "UG" && c.semester <= 2) ? "FIRST_YEAR_ONLY" : null;
      return reason ? [{ membershipId: p.id, reason }] : [];
    });
    return { year, finished, held, counted: counted.map(line), leftOut: inYear.flatMap((x) => (why(x) === null ? [] : [{ ...line(x), ...datesIn(x.p, year), why: why(x)! }])), suggested };
  });
  const named = (ids: ReadonlySet<string>) => here.filter((x) => ids.has(x.p.id)).map((x) => ({ membershipId: x.p.id, name: x.p.name }));
  return { figures, years: list, gaps: { joiningDay: named(gaps.joiningDay), masters: named(gaps.masters), qualification: named(gaps.qualification), rank: named(gaps.rank), differ: await recordsThatDiffer(schoolId, [...new Set(list.flatMap((y) => y.counted.map((c) => c.membershipId)))]) } };
}

/* -------------------------------------------------------------------------- */
/* Results by year of study                                                    */
/* -------------------------------------------------------------------------- */

/**
 * The students of the programme by the year of study whose own papers they sat in the main examinations of an academic
 * year: how many appeared, how many went on and the mean of those, by `yearsOfStudy`, which the exam cell's first-year
 * index reads too. A year of study whose last semester has no published result is left out.
 */
async function resultsByYearOfStudy(schoolId: string, programmeId: string, students: ReadonlySet<string>, years: readonly number[]): Promise<Map<string, NbaYearFigures>> {
  const [terms, courses] = await Promise.all([
    db.academicTerm.findMany({ where: { schoolId, OR: years.map((y) => ({ academicYear: { startsWith: String(y) } })) }, orderBy: [{ startsOn: "asc" }, { id: "asc" }], select: { id: true, academicYear: true } }),
    db.course.findMany({ where: { schoolId, scheme: { programmeId } }, select: { id: true, semester: true } }),
  ]);
  const by = await yearsOfStudy(schoolId, terms, new Map(courses.map((c) => [c.id, c.semester])), students);
  return new Map([...by].flatMap(([key, y]): [string, NbaYearFigures][] => (y.wentOn === null ? [] : [[key, { APPEARED: y.appeared, WENT_ON: y.wentOn, MEAN_GRADE_POINT: y.mean }]])));
}

/* -------------------------------------------------------------------------- */
/* The programme's report                                                      */
/* -------------------------------------------------------------------------- */

/** One year's approved seats as the page shows them: `known` false leaves the year open, with the typed number beside it; `notBegun`, that the course began later, by the first session the coordinator named or the first year on the course, so that it had none. */
export type NbaSeatsLine = { programmeId: string; year: number; seats: number; from: SeatsFrom; known: boolean; notBegun: boolean; missing: ApprovalBody[] };
type ByYear = { year: number; students: number };

export type NbaFacts = {
  programmeId: string;
  departmentId: string;
  reportYear: number;
  format: NbaFormat;
  /** What nbaProgrammeMarks (nba-rules.ts) asks. */
  figures: NbaProgrammeFigures;
  seats: NbaSeatsLine[];
  teachers: NbaTeacherYear[];
  /** The figures the college may type, those typed already too; and of the typed ones, those the sums read. */
  typable: NbaTypable[];
  typed: NbaFigure[];
  /** Items for which a whole year's totals were typed: they are labelled as typed by the college and never as worked out. */
  itemsWithTypedYears: string[];
  missing: {
    /** With no way of entry on record: counted in the first year, but for `asLater`, whose class shows that they joined a later one. */
    entryNotSaid: { students: number; asLater: number };
    /** First-year entrants with no kind of seat on record, counted on the approved seats. */
    seatKindNotSaid: number;
    /** Of the batches that finished: nothing on record says how these students' course ended. They are not among the graduates. */
    endNotKnown: ByYear[];
    /** Offers not marked as a job or an internship: they are counted as jobs. */
    offersNotMarked: { year: number; offers: number }[];
    teachers: { joiningDay: { membershipId: string; name: string }[]; masters: { membershipId: string; name: string }[]; qualification: { membershipId: string; name: string }[]; rank: { membershipId: string; name: string }[]; /** Not kept with a report sent before 23 December 2026. */ differ?: RecordsDiffer[] };
    separateDivisionNotKept: true;
  };
  /** Students admitted to the programme who moved to another course of this college: they are in none of the figures, so the college types as moved out only those who went elsewhere. */
  movedToOtherCourse: ByYear[];
};

/** Which of the Board's three lines a student is entered on. A transfer into the second year stands with the other second-year entrants. */
const entryLine = (a: Admission): "FIRST" | "LATERAL" | "MULTIPLE" => (a.entryKind === "MULTIPLE_ENTRY" || a.joinedYear > 2 ? "MULTIPLE" : a.joinedYear === 2 ? "LATERAL" : "FIRST");
const tally = (xs: readonly number[]): ByYear[] => [...new Set(xs)].sort((a, b) => b - a).map((year) => ({ year, students: xs.filter((x) => x === year).length }));

/**
 * A programme's report for a year. The marks come from the figures by nbaProgrammeMarks. Null for a programme that is not
 * this college's or not an undergraduate one. Which programmes are engineering is the college's word (`setUp`).
 */
export async function nbaReportFacts(schoolId: string, programmeId: string, report: { year: number; format: NbaFormat; setUp: NbaSetUp; figures: readonly NbaFigure[] }, asOf?: string): Promise<NbaFacts | null> {
  const { year: reportYear, format, setUp } = report;
  const own = await db.programme.findFirst({ where: { id: programmeId, schoolId, level: "UG" }, select: { id: true, departmentId: true, durationYears: true } });
  if (!own) return null;
  const zone = await collegeZone(schoolId);
  const today = asOf ?? todayKey(zone);
  const departmentIds = [...new Set([own.departmentId, ...setUp.alliedDepartmentIds])];
  const [counted, { admissions, movedOn }, seatsIn, kept] = await Promise.all([
    db.programme.findMany({ where: { schoolId, departmentId: { in: departmentIds }, id: { in: [...new Set([programmeId, ...setUp.engineeringProgrammeIds])] }, level: { in: ["UG", "PG"] } }, orderBy: { code: "asc" }, select: { id: true, level: true, departmentId: true, durationYears: true, intake: true, startYear: true } }),
    everyAdmission(schoolId),
    approvedSeats(schoolId),
    yearsKept(schoolId),
  ]);
  const read = nbaYearsRead(format, reportYear);
  const asked = figuresAsked(format, reportYear).filter((f) => f.item !== "9.1");
  const batchesOf = (p: { id: string }) => admissions.filter((a) => a.programmeId === p.id && a.status !== "CANCELLED").map((a) => ({ ...a, batch: a.entryYear - (a.joinedYear - 1) }));

  /* The programme's own students. */
  const students = batchesOf(own);
  const inBatch = (year: number) => students.filter((a) => a.batch === year);
  const finished = await judgedInTime(schoolId, admissions, students.filter((a) => read["4.2"].includes(a.batch)), zone);
  const results = await resultsByYearOfStudy(schoolId, own.id, new Set([...students, ...movedOn.filter((m) => m.programmeId === own.id)].map((a) => a.student)), read["4.3"]);
  const placed = new Map(await Promise.all(read["4.6"].map(async (year) => [year, await placedOf(schoolId, own, year)] as const)));

  /* The teachers. */
  const teacherYears = [...new Set([...read["5.1"], ...read["5.2"], ...read["5.3"], ...read["5.5"]])].sort((a, b) => b - a);
  const staff = await teachersByYear(schoolId, zone, today, teacherYears, { departmentIds, ownDepartmentId: own.departmentId, ownServiceOnly: !NBA_RULES[format].stayingOn.countsAlliedDepartments, setUp, engineering: new Set(counted.map((p) => p.id)), kept });

  /* What the records hold, figure by figure; then what the college typed for the rest. */
  const held = (f: NbaTypable): boolean => {
    if (NBA_TYPED_FIGURES[f.figure].of === "BATCH") return kept.has(yearOfFigure(f.figure, f.year, own.durationYears)) && inBatch(f.year).length > 0;
    const k = PERFORMANCE_ITEMS.indexOf(f.item as NbaPerformanceItem);
    return k >= 0 ? kept.has(f.year) && (inBatch(f.year - k).length > 0 || results.has(`${f.year}|${k + 1}`)) : staff.years.some((y) => y.year === f.year && y.held);
  };
  const begunBy = beganBefore(setUp, counted);
  // A batch before the course's own first session had nobody, which is known: nothing is asked of it. A student on record speaks first.
  const notBegun = (f: NbaTypable): boolean => {
    const k = PERFORMANCE_ITEMS.indexOf(f.item as NbaPerformanceItem);
    if (k < 0 && NBA_TYPED_FIGURES[f.figure].of !== "BATCH") return false;
    const batch = k >= 0 ? f.year - k : f.year;
    return !begunBy(own.id, batch) && inBatch(batch).length === 0 && !held(f);
  };
  // Of the department's other courses only the second-year entrants are asked: 5.1 counts them beside the approved seats.
  const seatYearsOf = (p: { level: string }) => [...new Set(teacherYears.flatMap((y) => nbaSeatYears(format, p.level as NbaProgramme["level"], y)))].sort((a, b) => b - a);
  const lateralOfOthers = new Map<string, number | null>();
  for (const p of counted.filter((x) => x.id !== own.id && x.level === "UG")) {
    const theirs = batchesOf(p);
    for (const year of seatYearsOf(p)) {
      const batch = theirs.filter((a) => a.batch === year);
      lateralOfOthers.set(`${p.id}|${year}`, kept.has(year + 1) && batch.length > 0 ? batch.filter((a) => entryLine(a) === "LATERAL").length : begunBy(p.id, year) ? null : 0);
    }
  }
  const typable: NbaTypable[] = [
    ...asked.filter((f) => !notBegun(f) && (!NBA_TYPED_FIGURES[f.figure].needsNoRecords || !held(f))),
    ...[...lateralOfOthers].filter(([, n]) => n === null).map(([key]) => ({ ...NBA_TYPED_OF_OTHER_COURSES, programmeId: key.slice(0, key.lastIndexOf("|")), year: Number(key.slice(key.lastIndexOf("|") + 1)) })),
  ];
  const typed: NbaFigure[] = typable.flatMap((f) => report.figures.find((x) => isTyped(x, f)) ?? []);
  const typedValue = (item: string, code: NbaTypedFigureCode, year: number, of?: string): number | null => typed.find((x) => isTyped(x, { item, figure: code, year, programmeId: of }))?.value ?? null;

  const worked = (code: NbaTypedFigureCode, year: number): number | null => {
    const line = (l: ReturnType<typeof entryLine>) => inBatch(year).filter((a) => entryLine(a) === l);
    const above = (a: Admission) => a.seatKind !== null && setUp.seatKindsAboveApproved.includes(a.seatKind);
    if (code === "FIRST_YEAR_ENTRANTS") return line("FIRST").filter((a) => !above(a)).length;
    if (code === "SUPERNUMERARY_ENTRANTS") return line("FIRST").filter(above).length;
    if (code === "LATERAL_ENTRANTS") return line("LATERAL").length;
    if (code === "MULTIPLE_ENTRANTS") return line("MULTIPLE").length;
    if (code === "GRADUATED_IN_TIME") {
      const batch = finished.filter((a) => a.entryYear - (a.joinedYear - 1) === year);
      // No final result and no graduation recorded for anybody: not known, not nobody.
      return batch.some((a) => a.satLast || a.graduate) ? batch.filter((a) => a.finished).length : null;
    }
    return placed.get(year)?.figures[code] ?? null;
  };
  const batches: Record<number, NbaYearFigures> = {};
  const performance: Record<NbaPerformanceItem, Record<number, NbaYearFigures>> = { "4.3": {}, "4.4": {}, "4.5": {} };
  const teachers: Record<number, NbaYearFigures> = {};
  for (const f of asked) {
    const of = NBA_TYPED_FIGURES[f.figure].of;
    const k = PERFORMANCE_ITEMS.indexOf(f.item as NbaPerformanceItem);
    const into = k >= 0 ? performance[f.item as NbaPerformanceItem] : of === "BATCH" ? batches : teachers;
    const fromRecords = !held(f) || !NBA_TYPED_FIGURES[f.figure].needsNoRecords ? null : k >= 0 ? (results.get(`${f.year}|${k + 1}`)?.[f.figure] ?? null) : of === "BATCH" ? worked(f.figure, f.year) : (staff.figures[f.year]?.[f.figure] ?? null);
    into[f.year] = { ...into[f.year], [f.figure]: notBegun(f) ? 0 : (fromRecords ?? typedValue(f.item, f.figure, f.year)) };
  }
  for (const y of teacherYears) if (staff.figures[y]) teachers[y] = { ...teachers[y], MASTERS_NOT_SAID: staff.figures[y].MASTERS_NOT_SAID };

  /* The approved seats of every counted programme, and the second-year entrants of the others. */
  const seats: NbaSeatsLine[] = [];
  const programmes = counted.map((p): NbaProgramme => {
    const isOwn = p.id === own.id;
    const level = p.level as NbaProgramme["level"];
    const years = [...new Set([...(isOwn ? [...read["4.1"], ...read["4.2"], ...read["4.6"]] : []), ...seatYearsOf(p)])].sort((a, b) => b - a);
    const of: Record<number, NbaYearFigures> = isOwn ? batches : {};
    for (const year of years) {
      const line = seatsLine(seatsIn, p, year, begunBy);
      seats.push(line);
      const lateral = lateralOfOthers.get(`${p.id}|${year}`) ?? typedValue(NBA_TYPED_OF_OTHER_COURSES.item, NBA_TYPED_OF_OTHER_COURSES.figure, year, p.id);
      of[year] = { ...of[year], APPROVED_SEATS: line.known ? line.seats : null, ...(isOwn || level === "PG" ? {} : { LATERAL_ENTRANTS: lateral }) };
    }
    return { id: p.id, level, allied: p.departmentId !== own.departmentId, batches: of };
  });

  const yearsOfEntry = new Set([...read["4.1"], ...read["4.2"]]);
  const entrants = students.filter((a) => yearsOfEntry.has(a.batch));
  const notSaid = entrants.filter((a) => a.entryKind === null);
  return {
    programmeId,
    departmentId: own.departmentId,
    reportYear,
    format,
    figures: { programmeId, programmes, performance, teachers },
    seats,
    teachers: staff.years,
    typable,
    typed,
    itemsWithTypedYears: [...new Set(typed.filter((f) => NBA_TYPED_FIGURES[f.figure].needsNoRecords).flatMap((f) => itemsReading(format, reportYear, f, programmes)))].sort(),
    missing: {
      entryNotSaid: { students: notSaid.length, asLater: notSaid.filter((a) => a.joinedYear > 1).length },
      seatKindNotSaid: entrants.filter((a) => entryLine(a) === "FIRST" && a.seatKind === null).length,
      endNotKnown: tally(finished.filter((a) => !a.known).map((a) => a.entryYear - (a.joinedYear - 1))),
      offersNotMarked: [...placed].flatMap(([year, p]) => (p && p.notMarked > 0 ? [{ year, offers: p.notMarked }] : [])),
      teachers: staff.gaps,
      separateDivisionNotKept: true,
    },
    movedToOtherCourse: tally(movedOn.filter((m) => m.programmeId === own.id && yearsOfEntry.has(m.entryYear)).map((m) => m.entryYear)),
  };
}

/** Whether a course had begun by a year, by the first sessions the coordinator named and the first year the office typed on the course, the later of the two; one with neither had. */
const beganBefore = (setUp: Pick<NbaSetUp, "firstSessions">, programmes: readonly { id: string; startYear: number | null }[]) => {
  const first = new Map(programmes.flatMap((p) => (p.startYear === null ? [] : [[p.id, p.startYear] as const])));
  for (const f of setUp.firstSessions) first.set(f.programmeId, Math.max(f.year, first.get(f.programmeId) ?? f.year));
  return (programmeId: string, year: number): boolean => year >= (first.get(programmeId) ?? year);
};
/** A letter speaks first, also for a year before the session named: the college is then asked about nothing it has on file. */
const seatsLine = (seatsIn: SeatsIn, p: { id: string; intake: number }, year: number, begunBy: (programmeId: string, year: number) => boolean): NbaSeatsLine => {
  const a = seatsIn(p, year);
  if (a.from !== "letter" && !begunBy(p.id, year)) return { programmeId: p.id, year, seats: 0, from: a.from, known: true, notBegun: true, missing: [] };
  return { programmeId: p.id, year, seats: a.seats, from: a.from, known: a.from === "letter", notBegun: false, missing: a.missing };
};

/**
 * The items that read a typed figure in that very year. Second-year entrants stand in 4.2 and 4.6, and in the students
 * counted by the seats, from which 5.1 has its ratio and 5.2, 5.3 and 5.5 their teachers required.
 */
export function itemsReading(format: NbaFormat, reportYear: number, f: NbaTypable, programmes: readonly Pick<NbaProgramme, "id" | "allied">[]): string[] {
  if (PERFORMANCE_ITEMS.includes(f.item as NbaPerformanceItem)) return [f.item];
  const read = nbaYearsRead(format, reportYear);
  const spec: NbaTypedFigure = NBA_TYPED_FIGURES[f.figure];
  const bySeats = f.figure === "LATERAL_ENTRANTS";
  const inService = NBA_RULES[format].stayingOn.countsAlliedDepartments || !programmes.find((p) => p.id === f.programmeId)?.allied;
  const throughSeats = bySeats ? (["5.1", "5.2", "5.3", ...(inService ? (["5.5"] as const) : [])] as const).filter((item) => read[item].some((y) => nbaSeatYears(format, "UG", y).includes(f.year))) : [];
  if (f.programmeId !== undefined) return throughSeats;
  return [...spec.items.filter((item) => !(bySeats && item === "5.1") && read[item as NbaProgrammeItem].includes(f.year)), ...throughSeats];
}

/** The item a typed figure stands under, on the page and on the paper: the first that reads its year. Entrants of a batch long finished move 4.2, and nothing in 4.1. */
export const itemOfTyped = (format: NbaFormat, reportYear: number, f: NbaTypable, programmes: readonly Pick<NbaProgramme, "id" | "allied">[]): string => itemsReading(format, reportYear, f, programmes).sort()[0] ?? f.item;

/**
 * The three counts of a batch, by the placement cell's own table, so that its sheet and the report count the same students
 * alike; an internship is not a job there. Null counts where no student of the batch has an offer or a word on record.
 */
async function placedOf(schoolId: string, p: { id: string; durationYears: number }, batch: number): Promise<{ figures: NbaYearFigures; notMarked: number } | null> {
  const t = await placementTable(schoolId, batch + p.durationYears, { programmeIds: [p.id] });
  if (t.finalYear === 0) return null;
  if (t.placed + t.higherStudies + t.entrepreneurs === 0) {
    const ids = (await batchStudents(schoolId, batch + p.durationYears)).filter((s) => s.programmeId === p.id).map((s) => s.id);
    const [offer, profile] = await Promise.all([db.offer.findFirst({ where: { schoolId, studentMembershipId: { in: ids } }, select: { id: true } }), db.placementProfile.findFirst({ where: { schoolId, studentMembershipId: { in: ids } }, select: { id: true } })]);
    if (!offer && !profile) return { figures: { FINAL_YEAR_STUDENTS: t.finalYear }, notMarked: 0 };
  }
  return { figures: { FINAL_YEAR_STUDENTS: t.finalYear, PLACED: t.placed, HIGHER_STUDY: t.higherStudies, OWN_BUSINESS: t.entrepreneurs }, notMarked: t.unmarkedOffers ?? 0 };
}

/* -------------------------------------------------------------------------- */
/* The college's part: 9.1                                                     */
/* -------------------------------------------------------------------------- */

/** What firstYearTeachers (nba-rules.ts) asks: the first-year seats of every undergraduate engineering programme, and the teachers the college types. */
export async function nbaCollegeFacts(schoolId: string, report: { year: number; format: NbaFormat; engineeringProgrammeIds: readonly string[]; firstSessions: NbaSetUp["firstSessions"]; figures: readonly NbaFigure[] }): Promise<{ programmes: NbaProgramme[]; teachers: NbaByYear; seats: NbaSeatsLine[]; typable: NbaTypable[] }> {
  const [programmes, seatsIn] = await Promise.all([
    db.programme.findMany({ where: { schoolId, id: { in: [...report.engineeringProgrammeIds] }, level: "UG" }, orderBy: { code: "asc" }, select: { id: true, intake: true, startYear: true } }),
    approvedSeats(schoolId),
  ]);
  const years = nbaYearsRead(report.format, report.year)["9.1"];
  const begunBy = beganBefore(report, programmes);
  const seats = programmes.flatMap((p) => years.map((y) => seatsLine(seatsIn, p, y, begunBy)));
  const typable = figuresAsked(report.format, report.year).filter((f) => f.item === "9.1");
  const typed = (year: number) => Object.fromEntries(typable.filter((f) => f.year === year).map((f) => [f.figure, report.figures.find((x) => isTyped(x, f))?.value ?? null]));
  return {
    programmes: programmes.map((p) => ({ id: p.id, level: "UG", allied: false, batches: Object.fromEntries(seats.filter((s) => s.programmeId === p.id).map((s) => [s.year, { APPROVED_SEATS: s.known ? s.seats : null }])) })),
    teachers: Object.fromEntries(years.map((y) => [y, typed(y)])),
    seats,
    typable,
  };
}
