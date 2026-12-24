import type { FACULTY_DESIGNATIONS } from "./iqac";
import type { PROGRAMME_LEVELS } from "./academics";

/**
 * THE COUNCILS' NORMS FOR TEACHERS, RANKS, COMPUTERS AND TEACHING HOURS (23 December 2026): the one list that the
 * working sheet for AICTE, the teaching-hours card and the engineering report read. Numbers and pure sums only; nothing
 * here is a council's form, and what a page makes of it is the college's own reckoning.
 *
 * UNITS. A seat is an approved seat of one year of a course; "seats of all years" adds up every year of study now
 * running, as AICTE counts (60 seats a year in a four-year course are 240). Hours are clock hours a week of lectures and
 * laboratory work together. Percentages are whole numbers out of 100.
 *
 * SOURCES are in COUNCIL_NORM_SOURCES, each with its page and whether the council's own file was read.
 *
 * NOT HERE, because no rule was read: students per teacher for arts, science and commerce, and both rules for pharmacy,
 * law, architecture, teacher education and the health councils. The functions answer null there, and the college's own
 * setting stays in use.
 */

type Designation = (typeof FACULTY_DESIGNATIONS)[number];
type Level = (typeof PROGRAMME_LEVELS)[number];

/** OWN_FILE: the council's own file, from its own site. SECOND_HAND: a copy whose address is not on record. */
export type CouncilNormSource = { title: string; date: string; place: string; address: string | null; readIn: "OWN_FILE" | "SECOND_HAND"; note: string };

export const COUNCIL_NORM_SOURCES = {
  AICTE_HANDBOOK: {
    title: "AICTE Approval Process Handbook 2024-25 to 2026-27",
    date: "file made 8 December 2023",
    place: "Annexure 5, printed pages 95 and 96 (teachers and ranks); Annexure 4.1, printed page 92 (computers); clause 6.12, printed page 54 (few admissions); clause 6.14 d, printed page 55 (adjunct teachers)",
    address: "https://aicte.gov.in/sites/default/files/APH%20Final.pdf",
    readIn: "OWN_FILE",
    note: "Read in the copy saved from that address on 22 December 2026. The council's addendum for 2026-27 (V2, from aicte.gov.in) was searched and changes neither annexure. No norms for 2027-28 were found by 23 December 2026.",
  },
  AICTE_REGULATION_2019: {
    title: "AICTE Regulation on pay scales, service conditions and minimum qualifications of teachers (Degree), 2019, F. No. 61-1/RIFD/7th CPC/2016-17",
    date: "1 March 2019",
    place: "clause 2.16, table 3, printed page 6",
    address: null,
    readIn: "SECOND_HAND",
    note: "Read in a copy of the Gazette of India's print; the address it was saved from is not on record, and the council's own file was not opened. Slides by a college principal (3 April 2022) give 18, 14 and 12 hours for the same clause; the Gazette's print is followed.",
  },
  UGC_REGULATION_2018: {
    title: "UGC Regulations on minimum qualifications for appointment of teachers and other measures for the maintenance of standards, 2018",
    date: "18 July 2018",
    place: "clauses 15.1 and 15.2, printed page 95",
    address: "https://www.ugc.gov.in/oldpdf/regulations/4033931_UGC-Regulation_min_Qualification_Jul2018.pdf",
    readIn: "OWN_FILE",
    note: "Read in the copy of the Gazette of India's print saved on 22 December 2026.",
  },
} as const satisfies Record<string, CouncilNormSource>;

/** The academic years AICTE's edition covers, by their first calendar year. A page for a later year says that the norms must be checked. */
export const AICTE_NORM_YEARS = { from: 2024, to: 2026 } as const;
export const aicteNormsCover = (year: number): boolean => year >= AICTE_NORM_YEARS.from && year <= AICTE_NORM_YEARS.to;

/* -------------------------------------------------------------------------- */
/* Teachers and ranks: AICTE, Annexure 5                                       */
/* -------------------------------------------------------------------------- */

/** The kinds of course AICTE's tables name. MANAGEMENT holds BBA, MBA and PGDM; COMPUTER_APPLICATIONS holds BCA and MCA. */
export const AICTE_FIELDS = ["ENGINEERING", "PLANNING", "APPLIED_ARTS", "DESIGN", "HOTEL_MANAGEMENT", "COMPUTER_APPLICATIONS", "MANAGEMENT"] as const;
export type AicteField = (typeof AICTE_FIELDS)[number];

/** Professors, associate professors and assistant professors, in that order, as shares of the teachers needed. */
export type RankShares = readonly [professor: number, associate: number, assistant: number];
const RANKS_1_2_6: RankShares = [1, 2, 6];
const RANKS_1_1_1: RankShares = [1, 1, 1];

export type AicteTeacherNorm = {
  /** Approved seats of all years to one teacher. */
  seatsPerTeacher: number;
  /** Null for a diploma: the handbook gives it no ranks. */
  ranks: RankShares | null;
  /** The table prints one principal or director for this kind of course. The total it prints is still seats ÷ ratio, so the principal is shown beside the teachers and never added. */
  onePrincipal: boolean;
};

/**
 * Annexure 5 whole: 5.1 diploma, 5.2 degree, 5.3 postgraduate. A pair the handbook does not print is absent.
 * An integrated planning course asks 16 seats a teacher in its first three years and 10 in the next two; the platform
 * cannot tell such a course from another, so a page must not work it out from these rows alone.
 * The table marks "1 : 1 : 1" for postgraduate engineering and hotel management only; planning, applied arts and design
 * print three equal shares without the mark, which is the same.
 */
export const AICTE_TEACHER_NORMS: Partial<Record<`${AicteField}_${Level}`, AicteTeacherNorm>> = {
  ENGINEERING_DIPLOMA: { seatsPerTeacher: 25, ranks: null, onePrincipal: true },
  APPLIED_ARTS_DIPLOMA: { seatsPerTeacher: 25, ranks: null, onePrincipal: true },
  DESIGN_DIPLOMA: { seatsPerTeacher: 25, ranks: null, onePrincipal: true },
  HOTEL_MANAGEMENT_DIPLOMA: { seatsPerTeacher: 25, ranks: null, onePrincipal: true },
  ENGINEERING_UG: { seatsPerTeacher: 20, ranks: RANKS_1_2_6, onePrincipal: true },
  PLANNING_UG: { seatsPerTeacher: 16, ranks: RANKS_1_2_6, onePrincipal: true },
  APPLIED_ARTS_UG: { seatsPerTeacher: 15, ranks: RANKS_1_2_6, onePrincipal: true },
  DESIGN_UG: { seatsPerTeacher: 15, ranks: RANKS_1_2_6, onePrincipal: true },
  HOTEL_MANAGEMENT_UG: { seatsPerTeacher: 20, ranks: RANKS_1_2_6, onePrincipal: true },
  COMPUTER_APPLICATIONS_UG: { seatsPerTeacher: 25, ranks: RANKS_1_2_6, onePrincipal: true },
  MANAGEMENT_UG: { seatsPerTeacher: 25, ranks: RANKS_1_2_6, onePrincipal: true },
  ENGINEERING_PG: { seatsPerTeacher: 15, ranks: RANKS_1_1_1, onePrincipal: false },
  PLANNING_PG: { seatsPerTeacher: 10, ranks: RANKS_1_1_1, onePrincipal: false },
  APPLIED_ARTS_PG: { seatsPerTeacher: 15, ranks: RANKS_1_1_1, onePrincipal: false },
  DESIGN_PG: { seatsPerTeacher: 15, ranks: RANKS_1_1_1, onePrincipal: false },
  HOTEL_MANAGEMENT_PG: { seatsPerTeacher: 12, ranks: RANKS_1_1_1, onePrincipal: false },
  COMPUTER_APPLICATIONS_PG: { seatsPerTeacher: 20, ranks: RANKS_1_2_6, onePrincipal: true },
  MANAGEMENT_PG: { seatsPerTeacher: 20, ranks: RANKS_1_2_6, onePrincipal: true },
};
/** A PGDM is AICTE's postgraduate management course, whose rows it reads; the postgraduate diplomas of the other fields have none. */
const rowOf = (field: AicteField, level: Level): `${AicteField}_${Level}` => (field === "MANAGEMENT" && level === "PG_DIPLOMA" ? "MANAGEMENT_PG" : `${field}_${level}`);
export const aicteTeacherNorm = (field: AicteField, level: Level): AicteTeacherNorm | null => AICTE_TEACHER_NORMS[rowOf(field, level)] ?? null;

/**
 * "In case the average admission during last 3 years is less than or equal to 50 %" of the average approved seats, a
 * quarter fewer teachers (Annexure 5, printed page 96). The handbook's own example: 60 teachers become 45.
 */
export const AICTE_FEWER_TEACHERS = { atMostPercentFilled: 50, years: 3, percentFewer: 25 } as const;

/** The seats of one intake and the students admitted to them, for one of the last three academic years. */
export type YearOfAdmission = { seats: number; admitted: number };

/** Null when the last three years are not all known, or had no seats: the page says so and asks the full number. */
export function aicteQuarterFewer(lastThreeYears: readonly YearOfAdmission[] | null): boolean | null {
  if (!lastThreeYears || lastThreeYears.length !== AICTE_FEWER_TEACHERS.years) return null;
  // Sums, not averages: three years divide both sides alike, and whole numbers keep "exactly half" exact.
  const seats = lastThreeYears.reduce((n, y) => n + y.seats, 0);
  const admitted = lastThreeYears.reduce((n, y) => n + y.admitted, 0);
  return seats > 0 ? admitted * 100 <= seats * AICTE_FEWER_TEACHERS.atMostPercentFilled : null;
}

export type AicteTeachersNeeded = {
  seatsPerTeacher: number;
  /** Whole teachers, rounded up once at the end: the handbook prints no rounding, and part of a teacher is one more. */
  teachers: number;
  /** By rank, each worked from the seats and rounded up by itself, so the three can add up to more than `teachers`. Null for a diploma. */
  byRank: { professor: number; associate: number; assistant: number } | null;
  /** The quarter less was given (true), not due (false), or cannot be judged (null; the full number is asked). */
  quarterFewer: boolean | null;
};

/** The teachers AICTE asks for one course on its approved seats of all years. Null where the handbook has no row. */
export function aicteTeachersNeeded(course: { field: AicteField; level: Level; seatsOfAllYears: number; lastThreeYears: readonly YearOfAdmission[] | null }): AicteTeachersNeeded | null {
  const norm = aicteTeacherNorm(course.field, course.level);
  if (!norm) return null;
  const quarterFewer = aicteQuarterFewer(course.lastThreeYears);
  // One division of whole numbers, so that a sum that comes out even is never rounded up by a stray fraction.
  const percentAsked = quarterFewer ? 100 - AICTE_FEWER_TEACHERS.percentFewer : 100;
  const roundedUp = (share: number, shares: number) => Math.ceil((course.seatsOfAllYears * percentAsked * share) / (norm.seatsPerTeacher * 100 * shares));
  const shares = norm.ranks ? norm.ranks[0] + norm.ranks[1] + norm.ranks[2] : 1;
  return {
    seatsPerTeacher: norm.seatsPerTeacher,
    teachers: roundedUp(1, 1),
    byRank: norm.ranks ? { professor: roundedUp(norm.ranks[0], shares), associate: roundedUp(norm.ranks[1], shares), assistant: roundedUp(norm.ranks[2], shares) } : null,
    quarterFewer,
  };
}

/**
 * How many of the teachers needed may be adjunct teachers and professors of practice, in percent (clause 6.14 d):
 * planning 30, design 20, every other course 15. The clause adds that professors of practice shall not be less than
 * 10 %; no sum here holds that.
 */
export const AICTE_ADJUNCT_PERCENT: Record<AicteField, number> = { ENGINEERING: 15, PLANNING: 30, APPLIED_ARTS: 15, DESIGN: 20, HOTEL_MANAGEMENT: 15, COMPUTER_APPLICATIONS: 15, MANAGEMENT: 15 };
/** Rounded down: 15 % of 18 is 2.7, so two count and a third does not. */
export const aicteAdjunctsCounted = (field: AicteField, present: number, teachersNeeded: number): number => Math.min(present, Math.floor((teachersNeeded * AICTE_ADJUNCT_PERCENT[field]) / 100));

/**
 * Clause 6.12 a: a course filled below 30 % for five years running, and then not above 50 % with lateral entrants, has
 * its seats halved. Only the line is here; the council works out the rest from the college's own yearly data.
 */
export const AICTE_FEW_ADMISSIONS = { belowPercent: 30, yearsRunning: 5 } as const;
export const aicteFewAdmissions = (admitted: number, seats: number): boolean => seats > 0 && admitted * 100 < seats * AICTE_FEW_ADMISSIONS.belowPercent;

/* -------------------------------------------------------------------------- */
/* Computers: AICTE, Annexure 4.1                                              */
/* -------------------------------------------------------------------------- */

/** Students to one computer or laptop. A pair the handbook does not print is absent. */
export const AICTE_STUDENTS_PER_COMPUTER: Partial<Record<`${AicteField}_${Level}`, number>> = {
  ENGINEERING_DIPLOMA: 10,
  ENGINEERING_UG: 10,
  ENGINEERING_PG: 4,
  PLANNING_UG: 6,
  PLANNING_PG: 4,
  APPLIED_ARTS_DIPLOMA: 6,
  APPLIED_ARTS_UG: 6,
  APPLIED_ARTS_PG: 4,
  DESIGN_UG: 6,
  DESIGN_PG: 4,
  HOTEL_MANAGEMENT_DIPLOMA: 6,
  HOTEL_MANAGEMENT_UG: 6,
  COMPUTER_APPLICATIONS_UG: 10,
  COMPUTER_APPLICATIONS_PG: 4,
  MANAGEMENT_UG: 10,
  MANAGEMENT_PG: 6,
};
export const aicteStudentsPerComputer = (field: AicteField, level: Level): number | null => AICTE_STUDENTS_PER_COMPUTER[rowOf(field, level)] ?? null;
/** The least a college has, whatever its students; and the least in each department's own computer laboratory (note 10). */
export const AICTE_FEWEST_COMPUTERS = { college: 20, departmentLaboratory: 20 } as const;

/**
 * The computers for students that these courses ask together: STUDENTS, not seats, unlike the teachers above. The parts
 * of the courses are added first and rounded up once. Machines of the library, the office and the teachers are over
 * and above (note 8), so a college's own figure must leave them out. `notCompared` counts the courses with no row.
 */
export function aicteComputersNeeded(courses: readonly { field: AicteField; level: Level; students: number }[]): { computers: number; notCompared: number } {
  // Every ratio divides 60, so the sum is kept in sixtieths of a computer, in whole numbers.
  let sixtieths = 0;
  let notCompared = 0;
  for (const c of courses) {
    const ratio = aicteStudentsPerComputer(c.field, c.level);
    if (ratio === null) notCompared += 1;
    else sixtieths += (c.students * 60) / ratio;
  }
  const compared = courses.length - notCompared;
  return { computers: compared === 0 ? 0 : Math.max(AICTE_FEWEST_COMPUTERS.college, Math.ceil(sixtieths / 60)), notCompared };
}

/* -------------------------------------------------------------------------- */
/* Teaching hours a week, by rank                                              */
/* -------------------------------------------------------------------------- */

/**
 * AICTE: teachers of courses under AICTE. UGC: teachers of every other college course, arts, science and commerce
 * included. A rank a council does not name is absent, and its teacher keeps the college's own band.
 * LECTURER is absent on purpose: AICTE's notification for diploma colleges of the same day has hours of its own
 * (lecturer 18, head 16, principal 6), read in the same way as the degree one and not asked for yet.
 */
export const TEACHING_HOURS_COUNCILS = ["AICTE", "UGC"] as const;
export type TeachingHoursCouncil = (typeof TEACHING_HOURS_COUNCILS)[number];
export const TEACHING_HOURS_A_WEEK: Record<TeachingHoursCouncil, Partial<Record<Designation, number>>> = {
  AICTE: { ASSISTANT_PROFESSOR: 16, ASSOCIATE_PROFESSOR: 14, PROFESSOR: 14, PRINCIPAL: 6 },
  UGC: { ASSISTANT_PROFESSOR: 16, ASSOCIATE_PROFESSOR: 14, PROFESSOR: 14 },
};
/** Two hours less, once: AICTE to a head, a dean and the like, UGC to a teacher in administration or extension work. A principal's six hours are not lowered. */
export const TEACHING_HOURS_LESS_FOR_OTHER_DUTIES = 2;

/** The fewest teaching hours a week asked of a teacher; null where the council names no hours for the rank. `otherDuties` is true for a head of department without anybody ticking it. */
export function teachingHoursAsked(council: TeachingHoursCouncil, designation: Designation | null, otherDuties: boolean): number | null {
  const hours = designation ? TEACHING_HOURS_A_WEEK[council][designation] : undefined;
  if (hours === undefined) return null;
  return otherDuties && designation !== "PRINCIPAL" ? hours - TEACHING_HOURS_LESS_FOR_OTHER_DUTIES : hours;
}
