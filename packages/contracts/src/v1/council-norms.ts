import type { FACULTY_DESIGNATIONS } from "./iqac";
import type { PROGRAMME_LEVELS, RoomKind } from "./academics";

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
    place: "Annexure 5, printed pages 95 and 96 (teachers and ranks); Annexure 4.1, printed page 92 (computers); Annexure 4.3 and 4.4, printed pages 93 and 94, with Table 1.3, printed page 6 (library); clause 6.12, printed page 54 (few admissions); clause 6.14 d, printed page 55 (adjunct teachers)",
    address: "https://aicte.gov.in/sites/default/files/APH%20Final.pdf",
    readIn: "OWN_FILE",
    note: "Read in the copy saved from that address on 22 December 2026. The council's addendum for 2026-27 (V2, from aicte.gov.in) was searched and changes neither annexure. No norms for 2027-28 were found by 23 December 2026.",
  },
  AICTE_HANDBOOK_ROOMS: {
    title: "AICTE Approval Process Handbook 2024-25 to 2026-27",
    date: "file made 8 December 2023",
    place: "Annexure 3, clause 3.2.1 and its notes, printed pages 87 to 90 (rooms); clauses 3.3 and 3.4, printed page 90 (administrative and amenities area)",
    address: "https://aicte.gov.in/sites/default/files/APH%20Final.pdf",
    readIn: "OWN_FILE",
    note: "Read in the copy fetched from that address on 29 December 2026. The council's addendum for 2026-27 was not read for this annexure.",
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
/* The library: AICTE, Annexures 4.3 and 4.4                                   */
/* -------------------------------------------------------------------------- */

export type AicteLibraryNorm = {
  /** Which row of the table: `first` is asked once for all the courses of a row. */
  row: string;
  /** Titles at the start, once for the college. */
  first: number;
  /** Titles of each course from its first year on. */
  perCourse: number;
  /** Titles more for each course in each later year. */
  later: number;
  /** Volumes = this × titles × the divisions of the first year. */
  volumesPerTitle: number;
  /** Seats of one division (Table 1.3; the larger where two are printed). */
  division: number;
  /** Reading-room seats for this share of the students, and never more than `seatsMost`. */
  seatPercent: number;
  seatsMost: number;
};
const under = (row: string, first: number, division: number): AicteLibraryNorm => ({ row, first, perCourse: 0, later: 50, volumesPerTitle: 5, division, seatPercent: 15, seatsMost: 150 });
const post = (division: number): AicteLibraryNorm => ({ row: "PG", first: 0, perCourse: 50, later: 0, volumesPerTitle: 4, division, seatPercent: 25, seatsMost: 100 });
const master = (row: string): AicteLibraryNorm => ({ row, first: 100, perCourse: 0, later: 50, volumesPerTitle: 5, division: 60, seatPercent: 25, seatsMost: 100 });
/** A pair the handbook does not print is absent (a diploma in design has no row in 4.3). BBA and BCA share a row, and so do MBA, PGDM and MCA. */
export const AICTE_LIBRARY: Partial<Record<`${AicteField}_${Level}`, AicteLibraryNorm>> = {
  ENGINEERING_DIPLOMA: under("DIPLOMA", 50, 60),
  APPLIED_ARTS_DIPLOMA: under("DIPLOMA", 50, 30),
  HOTEL_MANAGEMENT_DIPLOMA: under("DIPLOMA", 50, 60),
  ENGINEERING_UG: under("ENGINEERING_UG", 100, 60),
  MANAGEMENT_UG: under("MANAGEMENT_UG", 50, 60),
  COMPUTER_APPLICATIONS_UG: under("MANAGEMENT_UG", 50, 60),
  PLANNING_UG: under("PLANNING_UG", 100, 40),
  APPLIED_ARTS_UG: under("ARTS_UG", 100, 30),
  DESIGN_UG: under("ARTS_UG", 100, 30),
  HOTEL_MANAGEMENT_UG: under("HOTEL_UG", 100, 60),
  ENGINEERING_PG: post(30),
  PLANNING_PG: post(30),
  APPLIED_ARTS_PG: post(30),
  DESIGN_PG: post(15),
  HOTEL_MANAGEMENT_PG: post(30),
  COMPUTER_APPLICATIONS_PG: master("MASTER"),
  MANAGEMENT_PG: master("MASTER"),
};
export const aicteLibraryNorm = (field: AicteField, level: Level): AicteLibraryNorm | null => AICTE_LIBRARY[rowOf(field, level)] ?? null;
/**
 * Note 1 of Annexure 4.3: "Total number of Titles and Volumes shall be increased in continuation till 10 years from the
 * starting of the course(s), which shall be the minimum stock of Books". So a course asks its yearly titles until its
 * tenth year. If the council means the length of the course instead (the table prints "2nd Year to 4th Year"), this one
 * number becomes the course's own years.
 */
export const AICTE_LIBRARY_YEARS = 10;
/** Indexed journals to each course of a degree or a postgraduate level (Annexure 4.4, "6 x N, for each level"); a diploma asks "an adequate number", which is no number. */
export const AICTE_JOURNALS_PER_COURSE = 6;

export type LibraryCourse = { key: string; field: AicteField; level: Level; /** Years since the course began, its first counted as 1. */ years: number; seatsFirstYear: number; students: number };
export type AicteLibraryAsked = {
  /** `shared` is the part asked once for the college; the whole college's number is that and every course's together. */
  shared: { titles: number; volumes: number };
  courses: { key: string; years: number; divisions: number; titles: number; volumes: number; journals: number }[];
  /** Null while no student is counted. */
  seats: number | null;
  notCompared: string[];
};
/** The books, journals and reading-room seats AICTE asks for these courses. */
export function aicteLibraryAsked(list: readonly LibraryCourse[]): AicteLibraryAsked {
  const out: AicteLibraryAsked = { shared: { titles: 0, volumes: 0 }, courses: [], seats: null, notCompared: [] };
  const rows = new Map<string, { norm: AicteLibraryNorm; divisions: number }>();
  const readers = new Map<number, { most: number; students: number }>();
  for (const c of list) {
    const norm = aicteLibraryNorm(c.field, c.level);
    if (!norm) { out.notCompared.push(c.key); continue; }
    const years = Math.min(AICTE_LIBRARY_YEARS, Math.max(1, c.years));
    const divisions = Math.max(1, Math.ceil(c.seatsFirstYear / norm.division));
    const titles = norm.perCourse + norm.later * (years - 1);
    out.courses.push({ key: c.key, years, divisions, titles, volumes: norm.volumesPerTitle * titles * divisions, journals: c.level === "DIPLOMA" ? 0 : AICTE_JOURNALS_PER_COURSE });
    const row = rows.get(norm.row) ?? { norm, divisions: 0 };
    rows.set(norm.row, { norm, divisions: row.divisions + divisions });
    const share = readers.get(norm.seatPercent) ?? { most: norm.seatsMost, students: 0 };
    readers.set(norm.seatPercent, { most: norm.seatsMost, students: share.students + c.students });
  }
  for (const { norm, divisions } of rows.values()) {
    out.shared.titles += norm.first;
    out.shared.volumes += norm.volumesPerTitle * norm.first * divisions;
  }
  const seats = [...readers].reduce((n, [percent, r]) => n + Math.min(r.most, Math.ceil((r.students * percent) / 100)), 0);
  out.seats = seats > 0 ? seats : null;
  return out;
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

/* -------------------------------------------------------------------------- */
/* Rooms and their carpet area: AICTE, Annexure 3                              */
/* -------------------------------------------------------------------------- */

/**
 * The tables held: A (engineering and technology), F (computer applications) and G (management). Those of planning,
 * applied arts, design and hotel management ask for studios, an art court, kitchens and restaurants, which the college's
 * list of rooms does not tell apart; their courses are named as not compared.
 */
export const AICTE_ROOM_FIELDS = ["ENGINEERING", "COMPUTER_APPLICATIONS", "MANAGEMENT"] as const;
export type AicteRoomField = (typeof AICTE_ROOM_FIELDS)[number];
/** The seats a year each table is printed for. Table A goes on in proportion above 1,200 (its last note); F and G say nothing above theirs. */
export const AICTE_ROOM_TABLE_SEATS: Record<AicteRoomField, number | null> = { ENGINEERING: null, COMPUTER_APPLICATIONS: 300, MANAGEMENT: 360 };

/** How the handbook says how many: a division is 60 seats, and "years" are the years the whole course takes. */
type HowMany =
  | "HALF_PER_DIVISION_AND_YEAR" // divisions a year × years × 0.5
  | "ONE_PER_DIVISION_AND_YEAR"
  | "QUARTER_OF_CLASSROOMS"
  | "FOUR_PER_600_SEATS" // first year of degree and diploma courses
  | "TWO_PER_COURSE_AND_LATER_YEAR" // up to 180 seats; above, in proportion
  | "ONE_PER_PG_COURSE"
  | "ONE_WITH_PG_COURSES"
  | "ONE_PER_600_SEATS"
  | "ONE_PER_X_DEGREE"
  | "ONE_PER_X_DIPLOMA"
  | "ONE"
  | "ONE_WITH_UG_COURSES";
export type AicteRoomRow = { code: string; kind: RoomKind; areaSqm: number; howMany: HowMany; page: number };

/** One room to 60 seats is of 66 square metres; the class left over, of up to 30, may sit in one of 33 (table A). */
export const AICTE_ROOMS = {
  ENGINEERING: [
    { code: "CLASSROOM_60", kind: "CLASSROOM", areaSqm: 66, howMany: "HALF_PER_DIVISION_AND_YEAR", page: 87 },
    { code: "CLASSROOM_30", kind: "CLASSROOM", areaSqm: 33, howMany: "HALF_PER_DIVISION_AND_YEAR", page: 87 },
    { code: "TUTORIAL", kind: "TUTORIAL", areaSqm: 33, howMany: "QUARTER_OF_CLASSROOMS", page: 87 },
    { code: "LAB_FIRST_YEAR", kind: "LAB", areaSqm: 66, howMany: "FOUR_PER_600_SEATS", page: 87 },
    { code: "LAB_LATER_YEARS", kind: "LAB", areaSqm: 66, howMany: "TWO_PER_COURSE_AND_LATER_YEAR", page: 87 },
    { code: "LAB_PG", kind: "LAB", areaSqm: 66, howMany: "ONE_PER_PG_COURSE", page: 87 },
    { code: "LAB_RESEARCH", kind: "LAB", areaSqm: 66, howMany: "ONE_WITH_PG_COURSES", page: 87 },
    { code: "WORKSHOP", kind: "WORKSHOP", areaSqm: 200, howMany: "ONE_PER_600_SEATS", page: 87 },
    { code: "WORKSHOP_X_DEGREE", kind: "WORKSHOP", areaSqm: 200, howMany: "ONE_PER_X_DEGREE", page: 87 },
    { code: "WORKSHOP_X_DIPLOMA", kind: "WORKSHOP", areaSqm: 150, howMany: "ONE_PER_X_DIPLOMA", page: 87 },
    { code: "DRAWING_HALL", kind: "DRAWING_HALL", areaSqm: 132, howMany: "ONE_PER_600_SEATS", page: 87 },
    { code: "COMPUTER_CENTRE", kind: "COMPUTER_CENTRE", areaSqm: 150, howMany: "ONE_PER_600_SEATS", page: 88 },
    { code: "SEMINAR", kind: "SEMINAR", areaSqm: 132, howMany: "ONE", page: 88 },
    { code: "LANGUAGE_LAB", kind: "LANGUAGE_LAB", areaSqm: 33, howMany: "ONE", page: 88 },
  ],
  COMPUTER_APPLICATIONS: [
    { code: "CLASSROOM_60", kind: "CLASSROOM", areaSqm: 66, howMany: "ONE_PER_DIVISION_AND_YEAR", page: 89 },
    { code: "TUTORIAL", kind: "TUTORIAL", areaSqm: 33, howMany: "QUARTER_OF_CLASSROOMS", page: 89 },
    { code: "COMPUTER_LAB_PG", kind: "COMPUTER_CENTRE", areaSqm: 66, howMany: "ONE_WITH_PG_COURSES", page: 89 },
    { code: "COMPUTER_CENTRE", kind: "COMPUTER_CENTRE", areaSqm: 150, howMany: "ONE", page: 89 },
    { code: "SEMINAR", kind: "SEMINAR", areaSqm: 132, howMany: "ONE", page: 89 },
    { code: "LANGUAGE_LAB", kind: "LANGUAGE_LAB", areaSqm: 33, howMany: "ONE", page: 89 },
  ],
  MANAGEMENT: [
    { code: "CLASSROOM_60", kind: "CLASSROOM", areaSqm: 66, howMany: "ONE_PER_DIVISION_AND_YEAR", page: 89 },
    { code: "TUTORIAL", kind: "TUTORIAL", areaSqm: 33, howMany: "QUARTER_OF_CLASSROOMS", page: 89 },
    { code: "COMPUTER_CENTRE", kind: "COMPUTER_CENTRE", areaSqm: 150, howMany: "ONE", page: 89 },
    { code: "SEMINAR", kind: "SEMINAR", areaSqm: 132, howMany: "ONE", page: 89 },
    // Printed twice, once "applicable only for UG" and once without: the first is taken.
    { code: "LANGUAGE_LAB", kind: "LANGUAGE_LAB", areaSqm: 33, howMany: "ONE_WITH_UG_COURSES", page: 89 },
  ],
} as const satisfies Record<AicteRoomField, readonly AicteRoomRow[]>;

/** One library whatever its rooms: its area, and 50 square metres more for each 60 seats (part of 60 counts as 60) beyond 420 (note 4). */
export const AICTE_LIBRARY_AREA: Record<AicteRoomField, { areaSqm: number; page: number }> = { ENGINEERING: { areaSqm: 400, page: 88 }, COMPUTER_APPLICATIONS: { areaSqm: 100, page: 89 }, MANAGEMENT: { areaSqm: 100, page: 89 } };
export const AICTE_LIBRARY_MORE = { beyondSeats: 420, perSeats: 60, areaSqm: 50 } as const;
/** All rooms of the administration, and all of the amenities (common rooms, cafeteria, first aid, toilets, stores), taken together: printed for up to 300 seats a year, with no figure above (clauses 3.3 and 3.4). */
export const AICTE_OTHER_AREAS = { administrationSqm: 750, amenitiesSqm: 500, printedUpToSeats: 300, page: 90 } as const;
/** At least one classroom to a course with a projector (note 10). */
export const AICTE_PROJECTOR_ROOMS_PER_COURSE = 1;

/**
 * Where a college runs courses of two of the tables, as an engineering college with an MBA does, the handbook does not
 * say whether each asks its own seminar hall, computer centre, language laboratory and library. True: one set for the
 * college, the largest any table asks. False: each table's own are added up.
 */
export const AICTE_HALLS_SHARED = true;
const SHARED_HALLS: readonly string[] = ["COMPUTER_CENTRE", "SEMINAR", "LANGUAGE_LAB"];

/** Whether the tables held here name a course of this field and level; doctorates, certificates and other diplomas after a degree are in none. */
export const aicteRoomsHeld = (field: AicteField, level: Level): field is AicteRoomField =>
  (AICTE_ROOM_FIELDS as readonly string[]).includes(field) && (level === "UG" || level === "PG" || level === "INTEGRATED" || (level === "DIPLOMA" && field === "ENGINEERING") || (level === "PG_DIPLOMA" && field === "MANAGEMENT"));

/** Courses of category X, which ask a workshop of their own: the names the handbook prints. It adds "allied" courses, which nobody can tell from a name. */
export const aicteCategoryX = (name: string): boolean => /\b(mechanical|production|civil|electrical|chemical|textile|marine|aeronautical)\b/i.test(name);

/** `seats`: approved for one year. `years`: the whole length of the course. */
export type AicteRoomCourse = { field: AicteRoomField; level: Level; seats: number; years: number; categoryX: boolean };
const isPg = (c: AicteRoomCourse) => c.level === "PG" || c.level === "PG_DIPLOMA";
const isX = (c: AicteRoomCourse) => c.field === "ENGINEERING" && c.categoryX && !isPg(c);
/** Divisions of 60, and in table A whether the last is one of up to 30. */
const divisionsOf = (c: AicteRoomCourse) => {
  const rest = c.seats % 60;
  const small = c.field === "ENGINEERING" && rest > 0 && rest <= 30 ? 1 : 0;
  return { all: Math.ceil(c.seats / 60), small };
};
/** Classrooms in halves, so that every sum stays whole. */
const halfRooms = (c: AicteRoomCourse, divisions: number) => divisions * c.years * (c.field === "ENGINEERING" ? 1 : 2);
const laterLabs = (c: AicteRoomCourse) => (c.field !== "ENGINEERING" || isPg(c) ? 0 : Math.ceil((2 * (c.years - 1) * Math.max(180, c.seats)) / 180));

/** What one course asks by itself: `classRooms` may end in a half, as two courses share a room; the college's sum is rounded up once. */
export function aicteRoomsOfCourse(c: AicteRoomCourse): { divisions: number; classRooms: number; laboratories: number; workshopSqm: number | null } {
  return { divisions: divisionsOf(c).all, classRooms: halfRooms(c, divisionsOf(c).all) / 2, laboratories: laterLabs(c) + (c.field === "ENGINEERING" && isPg(c) ? 1 : 0), workshopSqm: isX(c) ? (c.level === "DIPLOMA" ? 150 : 200) : null };
}

export type AicteRoomsNeeded = {
  intake: number;
  rooms: { code: string; kind: RoomKind; rooms: number; areaSqm: number; page: number }[];
  library: { areaSqm: number; page: number };
  projectorRooms: number;
};

/** The rooms these courses ask of a college together, on the approved seats of one year and the whole length of each course. */
export function aicteRoomsNeeded(courses: readonly AicteRoomCourse[]): AicteRoomsNeeded {
  const sum = (xs: readonly number[]) => xs.reduce((n, x) => n + x, 0);
  const intake = sum(courses.map((c) => c.seats));
  const half = (cs: readonly AicteRoomCourse[], small: boolean) => sum(cs.map((c) => halfRooms(c, small ? divisionsOf(c).small : divisionsOf(c).all)));
  const fields = AICTE_ROOM_FIELDS.map((field) => ({ field, of: courses.filter((c) => c.field === field) })).filter((f) => f.of.length > 0);
  const classRooms = sum(fields.map((f) => Math.ceil(half(f.of, false) / 2)));
  const found: AicteRoomsNeeded["rooms"] = [];
  for (const { field, of } of fields) {
    const seats = sum(of.map((c) => c.seats));
    const howMany = (row: AicteRoomRow): number => {
      switch (row.howMany) {
        case "HALF_PER_DIVISION_AND_YEAR": {
          // The large rooms first, rounded up; a room left half free takes a small class.
          const all = Math.ceil(half(of, false) / 2);
          const large = Math.ceil((half(of, false) - half(of, true)) / 2);
          return row.code === "CLASSROOM_30" ? all - large : large;
        }
        case "ONE_PER_DIVISION_AND_YEAR": return half(of, false) / 2;
        // Of all the college's classrooms, once: the first table that asks gives the line.
        case "QUARTER_OF_CLASSROOMS": return field === fields[0]!.field ? Math.ceil(classRooms / 4) : 0;
        case "FOUR_PER_600_SEATS": return 4 * Math.ceil(sum(of.filter((c) => !isPg(c)).map((c) => c.seats)) / 600);
        case "TWO_PER_COURSE_AND_LATER_YEAR": return sum(of.map(laterLabs));
        case "ONE_PER_PG_COURSE": return of.filter(isPg).length;
        case "ONE_WITH_PG_COURSES": return of.some(isPg) ? 1 : 0;
        case "ONE_PER_600_SEATS": return Math.ceil(seats / 600);
        case "ONE_PER_X_DEGREE": return of.filter((c) => isX(c) && c.level !== "DIPLOMA").length;
        case "ONE_PER_X_DIPLOMA": return of.filter((c) => isX(c) && c.level === "DIPLOMA").length;
        case "ONE": return field === "ENGINEERING" ? Math.ceil(seats / 1200) : 1;
        case "ONE_WITH_UG_COURSES": return of.some((c) => !isPg(c)) ? 1 : 0;
      }
    };
    for (const row of AICTE_ROOMS[field]) {
      const rooms = howMany(row);
      if (rooms === 0) continue;
      const same = found.find((x) => x.code === row.code);
      if (!same) found.push({ code: row.code, kind: row.kind, rooms, areaSqm: row.areaSqm, page: row.page });
      else same.rooms = AICTE_HALLS_SHARED && SHARED_HALLS.includes(row.code) ? Math.max(same.rooms, rooms) : same.rooms + rooms;
    }
  }
  const more = (seats: number) => Math.ceil(Math.max(0, seats - AICTE_LIBRARY_MORE.beyondSeats) / AICTE_LIBRARY_MORE.perSeats) * AICTE_LIBRARY_MORE.areaSqm;
  const libraries = fields.map((f) => AICTE_LIBRARY_AREA[f.field]);
  const largest = libraries.reduce((a, b) => (b.areaSqm > a.areaSqm ? b : a), { areaSqm: 0, page: 88 });
  return {
    intake,
    rooms: found,
    library: { areaSqm: (AICTE_HALLS_SHARED ? largest.areaSqm : sum(libraries.map((l) => l.areaSqm))) + more(intake), page: largest.page },
    projectorRooms: courses.length * AICTE_PROJECTOR_ROOMS_PER_COURSE,
  };
}
