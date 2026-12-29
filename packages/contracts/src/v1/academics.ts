import { z } from "zod";
import { attendAgainSchema, RESULT_CLASSES, resultClassSchema } from "./college-exams";
import { seatKindSchema, seatShareSchema, socialCategorySchema } from "./college-office";
import { registerAbsenceNoteSchema } from "./family-care";
import { marksPlanSchema, partRateSchema } from "./marks-plan";
import { programmeFactsShape } from "./programme-facts";
import { streamSchema } from "./streams";

/**
 * THE COLLEGE'S ACADEMICS (module ACADEMICS, roles FACULTY and HOD; the
 * owner's plan of 4 October 2026). The office sets the college up —
 * departments, programmes, the university's scheme with its grading table
 * and passing rules, courses with outcomes, terms with a registration window,
 * divisions, rooms — and offers each course in a term to a division or as a
 * shared elective, with a faculty member and a weekly load. Students register
 * within the window and the scheme's credits; faculty mark each lecture, keep
 * the course file, and enter internal marks a colleague countersigns and the
 * HOD releases and locks. Attendance percentages and outcome attainment are
 * computed on read and never stored; the one stored derived value is the
 * internal total frozen at the lock (InternalLock, with a data:audit check).
 *
 * Coded lists here, never free text where a code is meant.
 */
const count = z.number().int().min(0);
const cuid = z.string().regex(/^c[a-z0-9]{20,}$/, "id");
const iso = z.string().datetime();
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date");
const code = z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9][A-Za-z0-9\-/.]*$/, "code");

export const PROGRAMME_LEVELS = ["UG", "PG", "DIPLOMA", "CERTIFICATE", "PG_DIPLOMA", "INTEGRATED", "DOCTORATE"] as const;
export const programmeLevelSchema = z.enum(PROGRAMME_LEVELS);
export type ProgrammeLevel = z.infer<typeof programmeLevelSchema>;
/** A phone installed before December 2026 knows three levels and refuses a list that holds another: it is sent the nearest one, and the level itself goes in `levelNow`. */
export const LEVEL_FOR_OLD_PHONES: Record<ProgrammeLevel, "UG" | "PG" | "DIPLOMA"> = { UG: "UG", PG: "PG", DIPLOMA: "DIPLOMA", CERTIFICATE: "DIPLOMA", PG_DIPLOMA: "PG", INTEGRATED: "UG", DOCTORATE: "PG" };
/** A first degree, by itself or with a second one in the same course, as a five-year law course is. */
export const FIRST_DEGREE_LEVELS: readonly string[] = ["UG", "INTEGRATED"] satisfies ProgrammeLevel[];
/**
 * The regulator a programme answers to; its attendance rule follows (AICTE and UGC 75 %, PCI 80 %, BCI 70 %).
 * The streams (5 Oct 2026, ./streams.ts) added the Council of Architecture (COA), the National Medical
 * Commission (NMC), the Indian Council of Agricultural Research (ICAR), the Dental Council of India (DCI)
 * and the Indian Nursing Council (INC); a new programme defaults to its stream's first regulator.
 */
export const REGULATORS = ["AICTE", "UGC", "PCI", "BCI", "NCTE", "COA", "NMC", "ICAR", "DCI", "INC", "OTHER"] as const;
export const regulatorSchema = z.enum(REGULATORS);
export type Regulator = z.infer<typeof regulatorSchema>;
/**
 * The attendance threshold a new programme starts with, by regulator: pharmacy 80, nursing 80 (INC's
 * syllabus asks 80 % in theory and practical), NCTE 80, law 70, everyone else 75 (UGC, AICTE, COA, NMC,
 * ICAR, DCI). The office may change it per programme, and a programme that exists keeps its own.
 * NCTE (the owner's decision on TA-266, 14 Nov 2026): clause 2.2(c) of NCTE's 2014 regulations asks 80 %
 * in the course work of the B.Ed. (Appendix 4) and the four-year integrated B.Ed. (Appendix 13) and 90 % in
 * the school internship. The 80 is a starting figure for every NCTE programme (the D.El.Ed., the M.Ed. and
 * ITEP included, whose texts were not read); the internship's 90 % is not tracked (one figure per programme
 * covers every course), and an excused shortfall below 80 still lets a student sit, a known gap.
 * By level and State (22 Dec 2026), where the text read asks a figure of its own: a pharmacy diploma 75 (Education
 * Regulations 2020, regulation 10), postgraduate dentistry 80 (the National Dental Commission's circular of November
 * 2026) and an agriculture degree in Maharashtra 70 (the State's agricultural universities, 2024-25, clause 17).
 */
export function defaultAttendanceThreshold(regulator: string, programme: { level?: string | null; state?: string | null } = {}): number {
  if (regulator === "PCI") return programme.level === "DIPLOMA" ? 75 : 80;
  if (regulator === "DCI") return programme.level === "PG" ? 80 : 75;
  if (regulator === "ICAR") return programme.level === "UG" && programme.state?.trim().toLowerCase() === "maharashtra" ? 70 : 75;
  return regulator === "INC" || regulator === "NCTE" ? 80 : regulator === "BCI" ? 70 : 75;
}
/**
 * The councils that judge theory and practical classes apart in each course (22 Dec 2026); null where all of a
 * course's classes are judged together. The programme's own figure holds for each, and medicine asks 80 in practical
 * whatever the figure for theory (CBME curriculum guidelines 2024). The others: B.Sc. Nursing (regulations 2020), the
 * BDS (regulations 2007) and the pharmacy diploma (regulations 2020): only the levels those texts are about.
 */
export function attendanceByKind(programme: { regulator: string; level: string }, threshold: number): { theory: number; practical: number } | null {
  if (programme.regulator === "NMC" && programme.level === "UG") return { theory: threshold, practical: Math.max(threshold, 80) };
  if ((programme.regulator === "INC" || programme.regulator === "DCI") && programme.level === "UG") return { theory: threshold, practical: threshold };
  if (programme.regulator === "PCI" && programme.level === "DIPLOMA") return { theory: threshold, practical: threshold };
  return null;
}
/**
 * What a council asks before a shortage may be excused; null where none was read. The Bar Council of India (Rules of
 * Legal Education 2008, rule 12): 65 in the subject and 70 over all subjects together.
 */
export function condoneRule(programme: { regulator: string; level: string }): { subject: number; overall: number } | null {
  return programme.regulator === "BCI" && FIRST_DEGREE_LEVELS.includes(programme.level) ? { subject: 65, overall: 70 } : null;
}
export const COURSE_KINDS = ["CORE", "ELECTIVE", "MINOR", "HONOURS", "OPEN"] as const;
export const courseKindSchema = z.enum(COURSE_KINDS);
export type CourseKind = z.infer<typeof courseKindSchema>;
export const LECTURE_KINDS = ["LECTURE", "LAB", "TUTORIAL"] as const;
export const lectureKindSchema = z.enum(LECTURE_KINDS);
export const LECTURE_MARKS = ["PRESENT", "ABSENT", "LATE"] as const;
export const lectureMarkSchema = z.enum(LECTURE_MARKS);
export type LectureMark = z.infer<typeof lectureMarkSchema>;
export const ROOM_KINDS = ["CLASSROOM", "LAB", "SEMINAR", "OTHER"] as const;
export const roomKindSchema = z.enum(ROOM_KINDS);
export const CONDONATION_GROUNDS = ["MEDICAL", "SPORTS", "NCC_NSS", "CULTURAL", "BEREAVEMENT", "OTHER"] as const;
export const condonationGroundSchema = z.enum(CONDONATION_GROUNDS);
/** ASKED → (HOD) HOD_APPROVED, FORWARDED or REFUSED; FORWARDED → (principal) PRINCIPAL_APPROVED or REFUSED. */
export const CONDONATION_STATUSES = ["ASKED", "HOD_APPROVED", "FORWARDED", "PRINCIPAL_APPROVED", "REFUSED"] as const;
export const condonationStatusSchema = z.enum(CONDONATION_STATUSES);
export const INTERNAL_KINDS = ["UNIT_TEST", "ASSIGNMENT", "PRACTICAL", "VIVA", "PROJECT"] as const;
export const internalKindSchema = z.enum(INTERNAL_KINDS);
export const MENTOR_FLAGS = ["NONE", "SLOW", "ADVANCED", "COUNSELLING"] as const;
export const mentorFlagSchema = z.enum(MENTOR_FLAGS);
export const COURSE_FILE_ITEM_KINDS = ["RESOURCE", "NOTES", "QUESTION_PAPER", "MODEL_ANSWER", "LINK"] as const;
export const courseFileItemKindSchema = z.enum(COURSE_FILE_ITEM_KINDS);
/**
 * The awards of NEP's multiple exits (UGC curriculum and credit framework): a certificate after a year, a diploma after two, the degree after three, honours after four.
 * ADVANCED_DIPLOMA is the B.Voc's second step (TA-496): diploma after year 1, advanced diploma after year 2, the degree after year 3.
 * PG_DIPLOMA is for a master's student who leaves after the first year (UGC's framework for postgraduate programmes).
 */
export const EXIT_AWARDS = ["CERTIFICATE", "DIPLOMA", "DEGREE", "HONOURS_DEGREE", "ADVANCED_DIPLOMA", "PG_DIPLOMA"] as const;
export const exitAwardSchema = z.enum(EXIT_AWARDS);
/** The UGC's ten-point letter grades; a scheme's table maps each to its points and lowest percentage. */
export const GRADE_LETTERS = ["O", "A+", "A", "B+", "B", "C", "P", "F", "AB"] as const;
/** A scheme's own letter: a university may use others than the UGC's (pharmacy's D, an RA for a fail), so any short one is taken. */
export const gradeLetterSchema = z.string().trim().regex(/^[A-Za-z][A-Za-z0-9+-]{0,4}$/, "grade");
export const SEAT_STATUSES = ["ACTIVE", "EXITED", "COMPLETED"] as const;
export const seatStatusSchema = z.enum(SEAT_STATUSES);
/**
 * The way a student came into the programme (24 Dec 2026). LATERAL: a diploma holder into the second year.
 * SECOND_YEAR_VACANT: into a place left empty in the second year. Null is "not said": an answer of its own, never read as
 * first year.
 */
export const ENTRY_KINDS = ["FIRST_YEAR", "LATERAL", "SECOND_YEAR_VACANT", "MULTIPLE_ENTRY", "TRANSFER"] as const;
export const entryKindSchema = z.enum(ENTRY_KINDS);
export type EntryKind = z.infer<typeof entryKindSchema>;
/** The year of study that a way of entry says by itself; the others can lead into any year. */
export const ENTRY_KIND_YEAR: Partial<Record<EntryKind, number>> = { FIRST_YEAR: 1, LATERAL: 2, SECOND_YEAR_VACANT: 2 };
/** Seats on one page of the list of those whose way of entry is not said, and the most that one save answers. */
export const ENTRY_LIST_PAGE = 100;
/** So many seats a page of the list of students holds, where the caller asks for a page. */
export const SEATS_PAGE = 50;
/** Whether a course's seats are those of an approval letter or the number typed on the course. */
export const SEATS_FROM = ["letter", "typed"] as const;
export const seatsFromSchema = z.enum(SEATS_FROM);
export type SeatsFrom = z.infer<typeof seatsFromSchema>;

/* ------------------------------------------------------------- the scheme */

/** `extraCredits`: what the scheme asks over and above `credits` of a student who leaves here (skill courses under the UGC's 2025 regulations, 11.1 and 11.2); 0 where it asks none. */
export const exitPointSchema = z.object({ afterYear: z.number().int().min(1).max(5), award: exitAwardSchema, credits: z.number().int().min(1).max(400), extraCredits: z.number().int().min(0).max(100).optional() });
export type ExitPoint = z.infer<typeof exitPointSchema>;
/** The exits as an answer to a phone carries them: one installed before December 2026 does not know the postgraduate diploma, so where there is one the whole list goes in `exits` beside those it knows. */
export const exitsForPhones = (exits: readonly ExitPoint[]): { exitPoints: ExitPoint[]; exits?: ExitPoint[] } => {
  const known = exits.filter((e) => e.award !== "PG_DIPLOMA");
  return { exitPoints: known, ...(known.length < exits.length ? { exits: [...exits] } : {}) };
};
/**
 * Whether an exit's credits are a figure somebody entered. Until 22 December 2026 the web form wrote 40 times the year by
 * itself, whatever the scheme asked: such a figure, with no extra credits beside it, is not shown until the office enters it.
 */
export const exitCreditsEntered = (e: ExitPoint): boolean => e.extraCredits !== undefined || e.credits !== e.afterYear * 40;
export const gradeRowSchema = z.object({ grade: gradeLetterSchema, points: z.number().min(0).max(10), minPercent: z.number().int().min(0).max(100) });
export type GradeRow = z.infer<typeof gradeRowSchema>;
/** A class and the lowest average (SGPA or CGPA) that earns it. A class a university does not give is left out of the list. */
export const classBandSchema = z.object({ cls: resultClassSchema, minSgpa: z.number().min(0).max(10) });
/** What a result's class is worked out from: the grade average, as before, or the percentage of marks. */
export const CLASS_BY = ["AVERAGE", "PERCENT"] as const;
export const classBySchema = z.enum(CLASS_BY);
/** A class and the lowest percentage of marks that earns it, where the class goes by marks. */
export const percentBandSchema = z.object({ cls: resultClassSchema, minPercent: z.number().int().min(0).max(100) });
/** When a programme is finished: once its credits are earned, as before, or once its courses are passed, for a college that counts no credits. `totalCredits` keeps its least of 1 for the phones in use, and is then not read. */
export const FINISH_BY = ["CREDITS", "COURSES"] as const;
export const finishBySchema = z.enum(FINISH_BY);
/** How far a course's outcomes were attained is worked out by these figures, the college's own (NBA-02, 22 December 2026). */
export const attainmentRulesSchema = z.object({
  /** The final examination's share of the marks' part, in per cent, the internal marks having the rest. Null until the college sets it: the final examination is not counted. */
  finalPercent: z.number().int().min(0).max(100).nullable(),
  /** The share of the marks a student must reach to count as attaining an outcome. */
  targetPercent: z.number().int().min(1).max(100),
  /** The share of the students, in per cent, who must reach it for level 3, 2 and 1. */
  level3: z.number().int().min(1).max(100),
  level2: z.number().int().min(1).max(100),
  level1: z.number().int().min(1).max(100),
  /** The exit survey's share of the level, in per cent, the marks having the rest. */
  surveyPercent: z.number().int().min(0).max(100),
});
export type AttainmentRules = z.infer<typeof attainmentRulesSchema>;
/** A scheme's passing rules: what the exams builder grades by, and what registration counts credits against. */
export const passingRulesSchema = z.object({
  /** The lowest percentage that passes a course. */
  minPercentPerCourse: z.number().int().min(0).max(100),
  /** How many courses a student may carry forward and still keep terms (ATKT). */
  atktLimit: z.number().int().min(0).max(20),
  /** The credits the whole programme needs (UGC: 40 a year — 120 for three, 160 for four). */
  totalCredits: z.number().int().min(1).max(400),
  /** The internal assessment's share of a course, in marks: the components' weights must add to this. */
  internalMax: z.number().int().min(1).max(200),
  /** The university's share, in marks. */
  externalMax: z.number().int().min(0).max(200),
  /** The credits a student registers for in one term, at least and at most. */
  minTermCredits: z.number().int().min(0).max(60),
  maxTermCredits: z.number().int().min(1).max(60),
  /** The lowest percentage of the internal and of the university's part by itself; 0 asks nothing of the part. Left out: the course's own percentage. */
  minInternalPercent: z.number().int().min(0).max(100).optional(),
  minExternalPercent: z.number().int().min(0).max(100).optional(),
  /** The most grace marks in one course, and in one exam session; 0 allows none. Left out: 5 and 10. */
  graceMaxPerCourse: z.number().min(0).max(20).optional(),
  graceMaxPerSession: z.number().min(0).max(100).optional(),
  /** The classes the university gives. Left out: DEFAULT_PASSING_RULES' own. */
  classBands: z.array(classBandSchema).max(RESULT_CLASSES.length).optional(),
  /** Left out: AVERAGE. PERCENT reads `percentBands`; a subject at `subjectDistinctionPercent` or more has a distinction of its own. */
  classBy: classBySchema.optional(),
  percentBands: z.array(percentBandSchema).max(RESULT_CLASSES.length).optional(),
  subjectDistinctionPercent: z.number().int().min(1).max(100).optional(),
  /** Left out: CREDITS. */
  finishBy: finishBySchema.optional(),
  /** Absent in a save: what is stored stays. */
  attainment: attainmentRulesSchema.optional(),
});
export type PassingRules = z.infer<typeof passingRulesSchema>;
export const outcomeSchema = z.object({ code: z.string().trim().regex(/^[A-Z]{1,4}\d{1,2}$/, "code"), text: z.string().trim().min(2).max(400) });
export type Outcome = z.infer<typeof outcomeSchema>;

/* --------------------------------------------------------------- reads */

/** What a shortage of attendance in one subject bars: the whole examination form, as before, or that subject alone. */
export const SHORTAGE_BARS = ["FORM", "SUBJECT"] as const;
export const shortageBarsSchema = z.enum(SHORTAGE_BARS);
export type ShortageBars = z.infer<typeof shortageBarsSchema>;
export const academicsSettingsSchema = z.object({
  loadMinHours: z.number().int().min(0).max(60),
  loadMaxHours: z.number().int().min(1).max(60),
  studentsPerFaculty: z.number().int().min(1).max(200),
  menteesPerMentor: z.number().int().min(1).max(200),
  /** Never answered as null: a college that has not chosen reads FORM. A save that leaves it out keeps it. */
  shortageBars: shortageBarsSchema.optional(),
});
export type AcademicsSettings = z.infer<typeof academicsSettingsSchema>;

export const departmentSchema = z.object({ id: cuid, code: z.string(), name: z.string(), hodMembershipId: cuid.nullable(), hodName: z.string().nullable(), condoneFloorPercent: z.number().int(), faculty: z.number().int(), students: z.number().int() });
export const programmeSchema = z.object({ id: cuid, departmentId: cuid, code: z.string(), name: z.string(), level: programmeLevelSchema, durationYears: z.number().int(), intake: z.number().int(), regulator: regulatorSchema, attendanceThreshold: z.number().int(), exitPoints: z.array(exitPointSchema), /** The college stream the programme belongs to (5 Oct 2026); null until the registrar picks one. Optional so an older server's answer still parses. */ stream: streamSchema.nullable().default(null), /** The most years from the day of admission to the end; null: none set. */ maxYears: z.number().int().nullable().optional(), /** Where `intake` comes from, for the running session. */ seatsFrom: seatsFromSchema.optional(), /** The level itself, where `level` is the nearest one an older phone knows. */ levelNow: programmeLevelSchema.optional(), /** Every exit, where `exitPoints` leaves one out for the same reason. */ exits: z.array(exitPointSchema).optional(), ...programmeFactsShape });
export const schemeSchema = z.object({ id: cuid, programmeId: cuid, name: z.string(), effectiveYear: z.number().int(), gradingTable: z.array(gradeRowSchema), passingRules: passingRulesSchema, /** The whole table (22 Dec 2026): over the API, `gradingTable` holds only the rows with the UGC's letters, since a phone built before any letter was taken refuses the answer over another. */ grades: z.array(gradeRowSchema).optional() });
export const courseSchema = z.object({ id: cuid, schemeId: cuid, code: z.string(), name: z.string(), semester: z.number().int(), creditsL: z.number().int(), creditsT: z.number().int(), creditsP: z.number().int(), credits: z.number().int(), kind: courseKindSchema, outcomes: z.array(outcomeSchema), mapping: z.array(z.object({ coCode: z.string(), poCode: z.string(), level: z.number().int().min(1).max(3) })), /** The course's own parts and pass marks; null: as the scheme. */ marksPlan: marksPlanSchema.nullable().optional(), /** It carries no credit: it must be passed and does not touch the average. */ noCredit: z.boolean().optional() });
export const termSchema = z.object({ id: cuid, name: z.string(), academicYear: z.string(), startsOn: dateKey, endsOn: dateKey, registrationOpensOn: dateKey, registrationClosesOn: dateKey, registrationOpen: z.boolean() });
export const roomSchema = z.object({ id: cuid, name: z.string(), capacity: z.number().int(), kind: roomKindSchema });
export const divisionSchema = z.object({ id: cuid, classId: cuid, programmeId: cuid, name: z.string(), yearOfStudy: z.number().int(), academicYear: z.string(), students: z.number().int() });
export const periodSchema = z.object({ id: cuid, name: z.string(), startMinute: z.number().int(), endMinute: z.number().int() });
export const facultyRowSchema = z.object({ membershipId: cuid, name: z.string(), role: z.enum(["FACULTY", "HOD"]), departmentId: cuid.nullable() });

/** GET /api/v1/academics/structure — the college's academic structure in one read. */
export const academicsStructureSchema = z.object({
  settings: academicsSettingsSchema,
  departments: z.array(departmentSchema),
  programmes: z.array(programmeSchema),
  programmeOutcomes: z.array(z.object({ programmeId: cuid, code: z.string(), text: z.string() })),
  schemes: z.array(schemeSchema),
  courses: z.array(courseSchema),
  terms: z.array(termSchema),
  rooms: z.array(roomSchema),
  divisions: z.array(divisionSchema),
  periods: z.array(periodSchema),
  faculty: z.array(facultyRowSchema),
  /** Programmes the college has closed, for the office to open again: they, their schemes, courses and divisions are in none of the lists above. */
  closedProgrammes: z.array(z.object({ id: cuid, code: z.string(), name: z.string(), closedOn: dateKey })).optional(),
  canEdit: z.boolean(),
});
export type AcademicsStructure = z.infer<typeof academicsStructureSchema>;

/* -------------------------------------------------------------- writes */

export const academicsSettingsSaveSchema = academicsSettingsSchema.refine((s) => s.loadMinHours <= s.loadMaxHours, { message: "range", path: ["loadMinHours"] });
export const departmentSaveSchema = z.object({ id: cuid.optional(), code, name: z.string().trim().min(2).max(120), hodMembershipId: cuid.nullable(), condoneFloorPercent: z.number().int().min(0).max(100) });
export const facultyDepartmentSaveSchema = z.object({ membershipId: cuid, departmentId: cuid.nullable() });
export const programmeSaveSchema = z.object({
  id: cuid.optional(),
  departmentId: cuid,
  code,
  name: z.string().trim().min(2).max(160),
  level: programmeLevelSchema,
  durationYears: z.number().int().min(1).max(6),
  intake: z.number().int().min(0).max(5000),
  /** Left out: the stream's default regulator (defaultRegulatorFor in ./streams.ts); one of the two must be given. */
  // TA-538 (14 Nov 2026): a stream that lists more than one council (regulatorChoiceNeeded) has no default; leaving it out is refused.
  regulator: regulatorSchema.optional(),
  /** The college stream (5 Oct 2026): one of the college's own; null clears it. */
  stream: streamSchema.nullable().optional(),
  /** Left out: the regulator's default (defaultAttendanceThreshold). */
  attendanceThreshold: z.number().int().min(1).max(100).optional(),
  exitPoints: z.array(exitPointSchema).max(6),
  /** The most years from the day of admission; null takes it away, left out it stays. */
  maxYears: z.number().int().min(1).max(20).nullable().optional(),
  ...programmeFactsShape,
});
/** THE SEATS OF A YEAR (RANK-05): a FilingWorksheet row a year holds them, by programme (approval-seats.ts of the web app). Like TEACHERS_COUNTED it stays out of the councils' WORKSHEET_KINDS. */
export const APPROVED_SEATS_KIND = "APPROVED_SEATS";
/** How many years back the office types: this year and the five before it, which holds the years an assessment or a six-year course reads. */
export const APPROVED_SEATS_YEARS = 6;
export const approvedSeatsYearSchema = z.object({ year: z.number().int().min(1990).max(2100), seats: z.number().int().min(0).max(5000), letter: z.string().trim().min(1).max(80).nullable(), letterOn: dateKey.nullable() });
export type ApprovedSeatsYear = z.infer<typeof approvedSeatsYearSchema>;
export const programmeSeatsSaveSchema = z.object({ programmeId: cuid, years: z.array(approvedSeatsYearSchema).min(1).max(APPROVED_SEATS_YEARS) });
export const schemeSaveSchema = z.object({
  id: cuid.optional(),
  programmeId: cuid,
  name: z.string().trim().min(2).max(120),
  effectiveYear: z.number().int().min(2000).max(2100),
  gradingTable: z.array(gradeRowSchema).min(2).max(20),
  passingRules: passingRulesSchema,
});
export const courseSaveSchema = z.object({
  id: cuid.optional(),
  schemeId: cuid,
  code,
  name: z.string().trim().min(2).max(160),
  semester: z.number().int().min(1).max(12),
  creditsL: z.number().int().min(0).max(12),
  creditsT: z.number().int().min(0).max(12),
  creditsP: z.number().int().min(0).max(12),
  kind: courseKindSchema,
  outcomes: z.array(outcomeSchema).max(12),
  /** The course's own table; null goes back to the scheme's; left out, as a phone in use sends it, it stays. */
  marksPlan: marksPlanSchema.nullable().optional(),
  /** Other courses of the same scheme that take the same table. */
  copyTo: z.array(cuid).max(100).optional(),
  /** Says that the hours are nought on purpose: the course carries no credit. */
  noCredit: z.boolean().optional(),
});
export const programmeOutcomesSaveSchema = z.object({ programmeId: cuid, outcomes: z.array(outcomeSchema).max(20) });
export const courseMappingSaveSchema = z.object({ rows: z.array(z.object({ coCode: z.string().trim().min(1).max(8), poCode: z.string().trim().min(1).max(8), level: z.number().int().min(1).max(3) })).max(240) });
export const termSaveSchema = z.object({ id: cuid.optional(), name: z.string().trim().min(2).max(80), academicYear: z.string().trim().regex(/^\d{4}[–-]\d{2}$/, "year"), startsOn: dateKey, endsOn: dateKey, registrationOpensOn: dateKey, registrationClosesOn: dateKey });
export const roomSaveSchema = z.object({ id: cuid.optional(), name: z.string().trim().min(1).max(60), capacity: z.number().int().min(1).max(2000), kind: roomKindSchema });
export const divisionSaveSchema = z.object({ programmeId: cuid, yearOfStudy: z.number().int().min(1).max(6), name: z.string().trim().min(1).max(60), academicYear: z.string().trim().regex(/^\d{4}[–-]\d{2}$/, "year") });

/** A student's seat in a programme, as the office records it. */
export const seatSaveSchema = z.object({
  studentMembershipId: cuid,
  programmeId: cuid,
  schemeId: cuid,
  entryYear: z.number().int().min(2000).max(2100),
  yearOfStudy: z.number().int().min(1).max(6),
  semester: z.number().int().min(1).max(12),
  divisionId: cuid.nullable(),
  rollNumber: z.number().int().min(1).max(9999).nullable(),
  /** The university's permanent registration number, as it issues it. */
  prn: z.string().trim().regex(/^[A-Za-z0-9]{4,20}$/, "prn").nullable(),
  /** The student's social category and the kind of seat (college-office.ts), where the form asks them; left out: as they stand. */
  socialCategory: socialCategorySchema.optional(),
  seatKind: seatKindSchema.optional(),
  seatShare: seatShareSchema.nullable().optional(),
  /** The way of entry and the year of study joined; null is "not said"; left out: as they stand. */
  entryKind: entryKindSchema.nullable().optional(),
  entryYearOfStudy: z.number().int().min(1).max(6).nullable().optional(),
});
export const seatSchema = z.object({ studentMembershipId: cuid, name: z.string(), studentCode: z.string().nullable(), programmeId: cuid, programmeCode: z.string(), schemeId: cuid, entryYear: z.number().int(), yearOfStudy: z.number().int(), semester: z.number().int(), divisionId: cuid.nullable(), divisionName: z.string().nullable(), rollNumber: z.number().int().nullable(), prn: z.string().nullable(), status: seatStatusSchema, /** As the record and the enrolment have them; null while not on record. */ socialCategory: z.string().nullable().optional(), seatKind: z.string().nullable().optional(), seatShare: z.string().nullable().optional(), /** One of ENTRY_KINDS, as a plain string; null: not said. */ entryKind: z.string().nullable().optional(), entryYearOfStudy: z.number().int().nullable().optional() });
export const seatsSchema = z.object({ seats: z.array(seatSchema), unseated: z.array(z.object({ studentMembershipId: cuid, name: z.string(), studentCode: z.string().nullable() })), /** Seats of the reader's reach whose way of entry is not said, a cancelled admission left out. */ entryNotSaid: z.number().int().optional(), /** How many there are in all, where a list above stops short of it. */ seatsTotal: z.number().int().optional(), unseatedTotal: z.number().int().optional(), /** The page answered, where one was asked for: past the end it is the last. */ page: z.number().int().optional() });
/**
 * `entry=NOT_SAID`: only the seats whose way of entry is not said, ENTRY_LIST_PAGE to a page. Otherwise `q` (every word of
 * it in the name, the student's code or the PRN), `divisionId` and `studentMembershipId` narrow the list, and with `page`
 * it comes SEATS_PAGE at a time.
 */
export const seatsQuerySchema = z.object({ programmeId: cuid.optional(), divisionId: cuid.optional(), studentMembershipId: cuid.optional(), q: z.string().trim().max(80).optional(), entry: z.literal("NOT_SAID").optional(), page: z.coerce.number().int().min(1).max(10_000).optional() });
/** One way of entry for the students named. It fills in what is not said and changes no answer that is on record. */
export const seatEntriesSaveSchema = z.object({ studentMembershipIds: z.array(cuid).min(1).max(ENTRY_LIST_PAGE), entryKind: entryKindSchema, entryYearOfStudy: z.number().int().min(1).max(6).nullable().optional() });
export const seatEntriesSavedSchema = z.object({ /** Filled in now. */ saved: z.number().int(), /** Answered already, and left as they stood. */ kept: z.number().int() });

/* ------------------------------------------- category and seat, filled in */

/**
 * WHAT IS NOT ON RECORD OF A STUDENT WHO WAS HERE BEFORE THE PLATFORM (RANK-03, 23 December 2026): the social category,
 * the kind of seat and, for whom there is none, the enrolment in the programme itself. The coded words are read as plain
 * strings, so that a list which grows does not close the page on a client in use.
 */
export const PLACING_SHOW = ["MISSING", "DIFFERS", "ALL"] as const;
export const placingQuerySchema = z.object({
  /** The academic year whose students are listed, by the year it starts in; left out: the running one. */
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  programmeId: cuid.optional(),
  /** MISSING (the default): something is not on record. DIFFERS: the category on record is not the one the fee group is of. */
  show: z.enum(PLACING_SHOW).optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional(),
});
export const placingRowSchema = z.object({
  studentMembershipId: cuid,
  name: z.string(),
  studentCode: z.string().nullable(),
  /** The programme and the year of entry: the enrolment's, or the academic seat's while there is no enrolment. */
  programmeCode: z.string().nullable(),
  yearOfEntry: z.number().int().nullable(),
  yearOfStudy: z.number().int().nullable(),
  /** The student has left; the category and the seat are still filled in for a past year's return. */
  left: z.boolean(),
  /** There is an enrolment in the programme that has not been closed by a leaving. */
  enrolled: z.boolean(),
  /** Left and on the roll again: a seat said here opens the enrolment that the leaving closed, with the fee group it had. */
  back: z.boolean().optional(),
  /** No application brought them in, so the office may correct the fee group (`feeGroupToo`). */
  feeGroupOpen: z.boolean().optional(),
  /** There is an academic seat, which a new enrolment is made from. */
  hasSeat: z.boolean(),
  /** The programme of the academic seat, where the enrolment is in another one. */
  seatProgrammeCode: z.string().nullable(),
  socialCategory: z.string().nullable(),
  /** What the record says where it is no category of the list. */
  recordedAs: z.string().nullable(),
  /** The record says yes to the weaker section and holds no category. */
  ewsYes: z.boolean(),
  seatKind: z.string().nullable(),
  seatShare: z.string().nullable(),
  quota: z.string().nullable(),
  /** An admission round says who gave the seat, so it is not asked. */
  quotaOfRound: z.boolean(),
  /** Which fee structure the student is asked: written with the enrolment and never changed here. */
  feeGroup: z.string().nullable(),
  /** The category on record is of another fee group than the enrolment's, and the office has not looked at it here. */
  differs: z.boolean(),
  missing: z.array(z.string()),
});
export const placingSchema = z.object({
  year: z.number().int(),
  years: z.array(z.number().int()),
  /** The categories this college picks from; null until the State is in its address. */
  categories: z.array(z.string()).nullable(),
  seatKinds: z.array(z.string()),
  counts: z.object({ students: count, noEnrolment: count, noCategory: count, noSeatKind: count, differs: count }),
  rows: z.array(placingRowSchema),
  total: count,
  page: z.number().int(),
  pages: z.number().int(),
});
const placingAnswers = {
  /** For a student with no enrolment, checked against the academic seat; left out: taken from it. */
  programmeId: cuid.optional(),
  yearOfEntry: z.number().int().min(1990).max(2100).optional(),
  socialCategory: socialCategorySchema.optional(),
  seatKind: seatKindSchema.optional(),
  seatShare: seatShareSchema.nullable().optional(),
  /** Who gave an open or a reserved seat, the State's rounds or the college: asked for a new enrolment, and corrected for one student where no round says it. */
  quota: z.enum(["CAP", "INSTITUTE"]).optional(),
  /** The fee group was wrong too: it follows the category and the seat as they will stand. For one student alone, whom no application brought in. */
  feeGroupToo: z.boolean().optional(),
};
/** POST /api/v1/academics/placing: for one student an answer already given may be corrected; for several only blanks are filled. */
export const placingSaveSchema = z.object({ students: z.array(z.object({ studentMembershipId: cuid, ...placingAnswers })).min(1).max(500), preview: z.boolean().optional() });
/** POST /api/v1/academics/placing/sheet: the downloaded list, filled in and pasted back. It fills blanks only. */
export const placingSheetSchema = z.object({ text: z.string().trim().min(1).max(600_000), preview: z.boolean().optional() });
export const placingResultSchema = z.object({
  /** Nothing was written: this is what saving would do. */
  preview: z.boolean(),
  /** Enrolments made, students for whom something was filled in or corrected, and students as they were. */
  placed: count,
  changed: count,
  unchanged: count,
  lines: z.array(
    z.object({
      studentMembershipId: cuid,
      line: z.number().int().nullable(),
      name: z.string(),
      studentCode: z.string().nullable(),
      /** ENROLMENT, CATEGORY, SEAT, FEE_GROUP. */
      changes: z.array(z.string()),
      /** As they will stand, or stand now. */
      socialCategory: z.string().nullable(),
      seatKind: z.string().nullable(),
      seatShare: z.string().nullable(),
      feeGroup: z.string().nullable(),
      /** This year's fee: the plan the student is on, or else the published structure of their programme, year and fee group. */
      feeName: z.string().nullable(),
      feePaise: z.number().int().nullable(),
      /** No fee can be told, as the student has no seat in the academics and so no year of study. */
      seatFirst: z.boolean().optional(),
      /** The student was already asked another structure's fee this year: it stays, and the new fee group counts from next year. */
      feeStays: z.boolean(),
      /** The fee group is corrected and another structure's fee was asked this year: raising the demands again moves it, where nothing is paid on it. */
      feeMoves: z.boolean().optional(),
      /** The seat is reserved for another group than the student's own. */
      otherGroup: z.boolean(),
    }),
  ),
  refused: z.array(z.object({ line: z.number().int().nullable(), studentMembershipId: z.string().nullable(), name: z.string().nullable(), /** In the reader's language. */ reason: z.string() })),
});
export type PlacingRow = z.infer<typeof placingRowSchema>;
export type Placing = z.infer<typeof placingSchema>;
export type PlacingResult = z.infer<typeof placingResultSchema>;

/* ------------------------------------------------------------- offerings */

export const offeringSchema = z.object({
  id: cuid,
  termId: cuid,
  courseId: cuid,
  courseCode: z.string(),
  courseName: z.string(),
  kind: courseKindSchema,
  credits: z.number().int(),
  semester: z.number().int(),
  departmentId: cuid,
  divisionId: cuid.nullable(),
  divisionName: z.string().nullable(),
  facultyMembershipId: cuid.nullable(),
  facultyName: z.string().nullable(),
  lectureHours: z.number().int(),
  tutorialHours: z.number().int(),
  practicalHours: z.number().int(),
  roomId: cuid.nullable(),
  capacity: z.number().int().nullable(),
  registered: z.number().int(),
});
export type Offering = z.infer<typeof offeringSchema>;
export const offeringsQuerySchema = z.object({ termId: cuid.optional(), departmentId: cuid.optional() });
export const offeringsSchema = z.object({
  termId: cuid.nullable(),
  offerings: z.array(offeringSchema),
  /** Each faculty member's weekly hours this term against the college's load limits. */
  load: z.array(z.object({ membershipId: cuid, name: z.string(), departmentId: cuid.nullable(), hours: z.number().int(), state: z.enum(["UNDER", "WITHIN", "OVER"]), /** The hours the council asks of the rank; null: the college's own band holds. */ norm: z.number().int().nullable().optional(), /** Hours short of it. */ short: z.number().int().optional(), /** Other duties lower the hours; which ones is never said. */ otherDuties: z.boolean().optional() })),
  /** Students per faculty member by department, against the AICTE ratio (shown, never enforced). */
  ratios: z.array(z.object({ departmentId: cuid, name: z.string(), students: z.number().int(), faculty: z.number().int(), perFaculty: z.number().nullable(), norm: z.number().int(), withinNorm: z.boolean(), /** Teachers short of the council's norm. */ short: z.number().int().optional(), /** With AICTE's courses judged by their approved seats: those seats, all years; the teachers needed; and whether a quarter fewer were asked after three years of few admissions (null: not all on record, so the full number). Absent: students against the college's own number. */ seats: z.number().int().optional(), needed: z.number().int().optional(), quarterFewer: z.boolean().nullable().optional(), /** Beside `needed`, `faculty` is those who count: full-time teachers, and of the visiting ones `counted`, up to AICTE's share. */ visiting: z.object({ all: z.number().int(), counted: z.number().int(), percent: z.number().int() }).optional() })),
  settings: academicsSettingsSchema,
});
export const offeringSaveSchema = z.object({
  id: cuid.optional(),
  termId: cuid,
  courseId: cuid,
  divisionId: cuid.nullable(),
  facultyMembershipId: cuid.nullable(),
  lectureHours: z.number().int().min(0).max(20),
  tutorialHours: z.number().int().min(0).max(20),
  practicalHours: z.number().int().min(0).max(20),
  roomId: cuid.nullable(),
  capacity: z.number().int().min(1).max(2000).nullable(),
  /** Where the teacher changes: the first day the new one teaches, today when left out, never later than today. The lectures before it stay with whoever taught them. */
  teacherFrom: dateKey.optional(),
});
/** Who taught an offering before its teacher of today and the last day of each, the oldest first (CourseOffering.teachersBeforeJson). */
export const teachersBeforeSchema = z.array(z.object({ membershipId: cuid, until: dateKey })).max(60);
export type TeacherBefore = z.infer<typeof teachersBeforeSchema>[number];

/** An entry of the college's structure made by mistake, taken off while nothing uses it. */
export const ACADEMIC_ENTRY_KINDS = ["PROGRAMME", "SCHEME", "COURSE", "TERM", "ROOM", "DIVISION", "OFFERING"] as const;
export type AcademicEntryKind = (typeof ACADEMIC_ENTRY_KINDS)[number];
export const academicEntryRemoveSchema = z.object({ kind: z.enum(ACADEMIC_ENTRY_KINDS), id: cuid });
export const programmeCloseSchema = z.object({ closed: z.boolean() });

/* ------------------------------------------------------------- timetable */

export const timetableQuerySchema = z.object({ termId: cuid.optional(), divisionId: cuid.optional(), facultyMembershipId: cuid.optional(), roomId: cuid.optional() });
export const timetableCellSchema = z.object({ slotId: cuid, offeringId: cuid, weekday: z.number().int().min(0).max(6), periodId: cuid, kind: lectureKindSchema, courseCode: z.string(), courseName: z.string(), divisionName: z.string().nullable(), facultyName: z.string().nullable(), roomName: z.string().nullable(), startMinute: z.number().int(), endMinute: z.number().int(), /** A LAB hour one batch does (stream records, 5 Oct 2026); absent from an older server. */ labBatchName: z.string().nullable().optional() });
export type TimetableCell = z.infer<typeof timetableCellSchema>;
export const academicsTimetableSchema = z.object({ termId: cuid.nullable(), termName: z.string().nullable(), weekdays: z.array(z.number().int()), periods: z.array(periodSchema), cells: z.array(timetableCellSchema) });
export const timetableSlotSaveSchema = z.object({ offeringId: cuid, weekday: z.number().int().min(0).max(6), periodId: cuid, kind: lectureKindSchema, roomId: cuid.nullable(), /** A LAB hour for one of the division's batches (stream records, 5 Oct 2026); null or absent is the whole division. */ labBatchId: cuid.nullable().optional() });

export const lectureSubstitutionsQuerySchema = z.object({ date: dateKey.optional() });
export const lectureSubstitutionsSchema = z.object({
  dateKey: dateKey,
  lectures: z.array(z.object({ lectureId: cuid, courseCode: z.string(), courseName: z.string(), divisionName: z.string().nullable(), startMinute: z.number().int(), endMinute: z.number().int(), facultyName: z.string().nullable(), reason: z.enum(["ON_LEAVE", "ABSENT"]), substituteMembershipId: cuid.nullable(), substituteName: z.string().nullable(), /** The colleague named on the approved leave, a suggestion and not an assignment; absent from an older server. */ suggestedMembershipId: cuid.nullable().optional(), suggestedName: z.string().nullable().optional(), /** The candidates who have a lecture at this hour; naming one is refused. */ busyMembershipIds: z.array(cuid).optional() })),
  candidates: z.array(z.object({ membershipId: cuid, name: z.string(), departmentId: cuid.nullable(), /** Their lectures that day; the list is in this order. */ lectures: z.number().int().optional() })),
});
export const lectureSubstituteSaveSchema = z.object({ lectureId: cuid, substituteMembershipId: cuid.nullable() });

/* ----------------------------------------------------------- registration */

export const registrationQuerySchema = z.object({ termId: cuid.optional(), studentMembershipId: cuid.optional() });
/** GET /api/v1/academics/attend-again: the same for every student of the college, by name, a page at a time. */
export const attendAgainQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(10_000).optional() });
export const attendAgainListSchema = z.object({ termName: z.string().nullable(), items: z.array(attendAgainSchema.extend({ studentMembershipId: z.string(), studentName: z.string(), studentCode: z.string().nullable() })), total: z.number().int(), page: z.number().int(), pageSize: z.number().int() });
export type AttendAgainList = z.infer<typeof attendAgainListSchema>;
export const registrationOfferingSchema = z.object({ offeringId: cuid, courseCode: z.string(), courseName: z.string(), kind: courseKindSchema, credits: z.number().int(), facultyName: z.string().nullable(), divisionName: z.string().nullable(), seatsLeft: z.number().int().nullable(), chosen: z.boolean(), required: z.boolean(), /** A class of a subject to be attended again, of any division: never required, and outside the credits of the term. `semester` is that class's own. */ again: z.boolean().optional(), semester: z.number().int().optional() });
export const registrationViewSchema = z.object({
  studentMembershipId: cuid,
  name: z.string(),
  /** Null when the office has not given the student a seat in a programme yet. */
  programme: z.object({ code: z.string(), name: z.string(), schemeName: z.string(), semester: z.number().int(), yearOfStudy: z.number().int(), divisionName: z.string().nullable(), rollNumber: z.number().int().nullable(), prn: z.string().nullable() }).nullable(),
  term: termSchema.nullable(),
  /** Open by the window, or by a late registration the principal approved. */
  open: z.boolean(),
  lateUntil: dateKey.nullable(),
  minCredits: z.number().int(),
  maxCredits: z.number().int(),
  chosenCredits: z.number().int(),
  /** The credits of the chosen classes attended again, which are not among `chosenCredits`; absent where there are none. */
  againCredits: z.number().int().optional(),
  attendAgain: z.array(attendAgainSchema).optional(),
  offerings: z.array(registrationOfferingSchema),
  exitPoints: z.array(exitPointSchema),
  /** Every exit, where `exitPoints` leaves one out that an older phone does not know. */
  exits: z.array(exitPointSchema).optional(),
  creditsEarned: z.number().int(),
});
export type RegistrationView = z.infer<typeof registrationViewSchema>;
export const registrationSaveSchema = z.object({ termId: cuid, offeringIds: z.array(cuid).max(40), studentMembershipId: cuid.optional() });
export const lateRegistrationAskSchema = z.object({ studentMembershipId: cuid, termId: cuid, reason: z.string().trim().min(4).max(400), openUntil: dateKey });
export const lateRegistrationDecideSchema = z.object({ approve: z.boolean() });
export const lateRegistrationSchema = z.object({ id: cuid, studentMembershipId: cuid, studentName: z.string(), termId: cuid, termName: z.string(), reason: z.string(), openUntil: dateKey, status: z.enum(["ASKED", "APPROVED", "REFUSED"]), askedAt: iso, decidedAt: iso.nullable() });
export const lateRegistrationsSchema = z.object({ items: z.array(lateRegistrationSchema), canDecide: z.boolean() });

/* --------------------------------------------------------------- lectures */

export const lecturesQuerySchema = z.object({ date: dateKey.optional() });
/**
 * What a class exactly is. An installed phone knows LECTURE_KINDS alone, so a moot court or a training day goes out as
 * TUTORIAL in `kind` and by its own name in `classKind`.
 */
export const CLASS_KINDS = ["LECTURE", "LAB", "TUTORIAL", "MOOT_COURT", "TRAINING_DAY"] as const;
export const classKindSchema = z.enum(CLASS_KINDS);
export type ClassKind = z.infer<typeof classKindSchema>;
/** The classes a law course's teacher adds to the register by hand, one at a time: the Bar Council counts them with the lectures (Rules of Legal Education 2008, rule 12). */
export const SINGLE_CLASS_KINDS = ["MOOT_COURT", "TRAINING_DAY"] as const satisfies readonly ClassKind[];
export const singleClassSaveSchema = z
  .object({ offeringId: cuid, dateKey: dateKey, startMinute: z.number().int().min(0).max(1439), endMinute: z.number().int().min(1).max(1440), classKind: z.enum(SINGLE_CLASS_KINDS) })
  .refine((x) => x.endMinute > x.startMinute, { path: ["endMinute"], message: "order" });
export const lectureRowSchema = z.object({ lectureId: cuid, offeringId: cuid, dateKey: dateKey, startMinute: z.number().int(), endMinute: z.number().int(), kind: lectureKindSchema, courseCode: z.string(), courseName: z.string(), divisionName: z.string().nullable(), roomName: z.string().nullable(), registered: z.number().int(), marked: z.number().int(), substitute: z.boolean(), /** The batch a LAB lecture is for (stream records, 5 Oct 2026); `registered` is then the batch's students. Absent from an older server. */ labBatchName: z.string().nullable().optional(), classKind: classKindSchema.optional() });
export type LectureRow = z.infer<typeof lectureRowSchema>;
export const lecturesSchema = z.object({ dateKey: dateKey, closed: z.boolean(), lectures: z.array(lectureRowSchema) });
export const lectureSheetSchema = z.object({
  lecture: lectureRowSchema,
  threshold: z.number().int(),
  canMark: z.boolean(),
  /** Every student of the lecture has already sent their exam form (A3-journeys-7; one student's form closes only their own marks since 22 December 2026): no Save, and the page says why. Absent from an older server. */
  frozen: z.boolean().optional(),
  entries: z.array(z.object({ studentMembershipId: cuid, name: z.string(), rollNumber: z.number().int().nullable(), status: lectureMarkSchema.nullable(), percent: z.number().nullable(), /** This student's exam form was sent on that day (null: the day is not known), on or after the lecture's: their mark stays as it is. */ closed: z.object({ sentOn: dateKey.nullable() }).optional(), /** What the student or their family said ahead of this day away, for whoever takes the register; it marks nobody. Absent where there is none, and for a reader who only looks. */ absenceNote: registerAbsenceNoteSchema.optional() })),
});
export type LectureSheet = z.infer<typeof lectureSheetSchema>;
/** A lecture's marks, replay-safe: the same clientId a second time writes nothing (the phone's outbox). */
export const lectureMarkSaveSchema = z.object({ clientId: z.string().trim().min(6).max(80), entries: z.array(z.object({ studentMembershipId: cuid, status: lectureMarkSchema })).min(1).max(400) });
export const lectureMarkResultSchema = z.object({ lectureId: cuid, present: z.number().int(), absent: z.number().int(), late: z.number().int(), replay: z.boolean(), noticesSent: z.number().int(), /** Marks sent and not written, their students' exam forms being in already; absent when there is none. */ closedKept: z.number().int().optional() });

/* ------------------------------------------------------------- attendance */

/** One student on one offering: lectures held for them, attended (late counts), the percentage, the rule, and how many more they may miss. */
/** One kind of class of a course, where the council judges theory and practical apart (attendanceByKind): tutorials count as theory. */
export const attendancePartSchema = z.object({ kind: z.enum(["THEORY", "PRACTICAL"]), held: z.number().int(), attended: z.number().int(), percent: z.number().nullable(), threshold: z.number().int(), remaining: z.number().int(), canMiss: z.number().int() });
export type AttendancePart = z.infer<typeof attendancePartSchema>;
/** Where theory and practical are judged apart, the figures are those of the kind that decides (the one furthest under its rule, or nearest to it), and `parts` holds each. */
export const courseAttendanceSchema = z.object({
  offeringId: cuid,
  courseCode: z.string(),
  courseName: z.string(),
  held: z.number().int(),
  attended: z.number().int(),
  /** One decimal; null before any lecture is marked. */
  percent: z.number().nullable(),
  threshold: z.number().int(),
  remaining: z.number().int(),
  /** Lectures still to come this term that may be missed with the percentage kept at the threshold; negative is how many short even with full attendance. */
  canMiss: z.number().int(),
  condoned: z.boolean(),
  eligible: z.boolean(),
  parts: z.array(attendancePartSchema).optional(),
});
export type CourseAttendance = z.infer<typeof courseAttendanceSchema>;
export const attendanceReportQuerySchema = z.object({ termId: cuid.optional(), offeringId: cuid.optional(), departmentId: cuid.optional(), defaultersOnly: z.enum(["0", "1"]).optional() });
export const attendanceReportSchema = z.object({
  termId: cuid.nullable(),
  rows: z.array(courseAttendanceSchema.extend({ studentMembershipId: cuid, name: z.string(), departmentId: cuid, lastNoticeAt: iso.nullable() })),
  noticesSent: z.number().int(),
});
export const eligibilityQuerySchema = z.object({ termId: cuid });
export const eligibilitySchema = z.object({ termId: cuid, rows: z.array(z.object({ studentMembershipId: cuid, name: z.string(), offeringId: cuid, courseCode: z.string(), percent: z.number().nullable(), threshold: z.number().int(), condoned: z.boolean(), eligible: z.boolean() })) });

export const condonationSchema = z.object({ id: cuid, studentMembershipId: cuid, studentName: z.string(), termId: cuid, termName: z.string(), offeringId: cuid.nullable(), courseCode: z.string().nullable(), ground: condonationGroundSchema, note: z.string(), hasDocument: z.boolean(), documentFileId: z.string().nullable(), status: condonationStatusSchema, percent: z.number().nullable(), floor: z.number().int(), /** Where the council has a rule for excusing a shortage (condoneRule): what it asks, the student's percentage over all subjects, and whether both are met. */ council: z.object({ subject: z.number().int(), overall: z.number().int(), overallPercent: z.number().nullable(), met: z.boolean() }).optional(), createdAt: iso, decidedAt: iso.nullable(), decisionNote: z.string().nullable() });
export type Condonation = z.infer<typeof condonationSchema>;
export const condonationsQuerySchema = z.object({ status: z.enum(["OPEN", "ALL"]).optional() });
export const condonationsSchema = z.object({ items: z.array(condonationSchema), canDecide: z.boolean() });
export const condonationAskSchema = z.object({ termId: cuid, offeringId: cuid.nullable(), ground: condonationGroundSchema, note: z.string().trim().min(4).max(600), documentFileId: z.string().trim().min(8).max(80).nullable() });
export const condonationDecideSchema = z.object({ decision: z.enum(["APPROVE", "FORWARD", "REFUSE"]), note: z.string().trim().max(400) });

/* ---------------------------------------------------- internal assessment */

export const internalComponentSchema = z.object({ id: cuid, name: z.string(), kind: internalKindSchema, maxMarks: z.number().int(), weight: z.number().int(), coCodes: z.array(z.string()), enteredCount: z.number().int(), moderated: z.boolean(), moderatedByName: z.string().nullable(), released: z.boolean(), /** The college part of the course's own table it counts to; null: it is in none yet. Absent where the course has no table. */ partKey: z.string().nullable().optional() });
export const internalSheetSchema = z.object({
  offeringId: cuid,
  courseCode: z.string(),
  courseName: z.string(),
  internalMax: z.number().int(),
  weightTotal: z.number().int(),
  components: z.array(internalComponentSchema),
  /** The college parts of the course's own table, with the marks its components place in each. */
  parts: z.array(z.object({ key: z.string(), name: z.string(), short: z.string(), kind: z.string(), max: z.number().int(), placed: z.number().int() })).optional(),
  students: z.array(z.object({ studentMembershipId: cuid, name: z.string(), rollNumber: z.number().int().nullable(), marks: z.record(z.string(), z.number().nullable()), total: z.number().nullable(), /** The student's figure by the key of each part. */ parts: z.record(z.string(), z.number()).optional() })),
  locked: z.object({ at: iso, byName: z.string().nullable() }).nullable(),
  canEnter: z.boolean(),
  canModerate: z.boolean(),
  canRelease: z.boolean(),
  canLock: z.boolean(),
});
export type InternalSheet = z.infer<typeof internalSheetSchema>;
export const internalComponentSaveSchema = z.object({ id: cuid.optional(), name: z.string().trim().min(2).max(80), kind: internalKindSchema, maxMarks: z.number().int().min(1).max(500), weight: z.number().int().min(1).max(200), coCodes: z.array(z.string().trim().min(1).max(8)).max(12), /** Asked for where the course has more than one college part. */ partKey: z.string().trim().max(16).nullable().optional() });
/** Marks for one component: a list, or a pasted sheet of "roll or code, marks" lines ("AB" for absent). */
export const internalMarksSaveSchema = z.object({
  componentId: cuid,
  entries: z.array(z.object({ studentMembershipId: cuid, marks: z.number().min(0).max(500).nullable() })).max(400).optional(),
  sheet: z.string().max(40_000).optional(),
});
export const internalMarksResultSchema = z.object({ saved: z.number().int(), skipped: z.array(z.object({ line: z.number().int(), reason: z.enum(["UNKNOWN_STUDENT", "AMBIGUOUS_STUDENT", "BAD_MARKS", "OVER_MAX"]) })) });

/** A correction of one student's mark in one test, once the test is released or the marks are locked: asked with a reason, agreed or refused by somebody else. */
export const INTERNAL_CORRECTION_STATUSES = ["PENDING", "AGREED", "REFUSED", "WITHDRAWN"] as const;
export const internalCorrectionStatusSchema = z.enum(INTERNAL_CORRECTION_STATUSES);
export const internalCorrectionSchema = z.object({
  id: cuid,
  offeringId: cuid,
  courseCode: z.string(),
  courseName: z.string(),
  divisionName: z.string().nullable(),
  test: z.string(),
  maxMarks: z.number().int(),
  studentMembershipId: cuid,
  studentName: z.string(),
  /** The mark as it stood when it was asked; null: absent, or none typed. */
  from: z.number().nullable(),
  /** The mark asked for; null: absent. */
  to: z.number().nullable(),
  reason: z.string(),
  status: internalCorrectionStatusSchema,
  askedAt: iso,
  askedByName: z.string().nullable(),
  /** Whose answer it waits for; null once it is answered. */
  waitsFor: z.enum(["HOD", "EXAM_CONTROLLER", "PRINCIPAL"]).nullable(),
  canDecide: z.boolean(),
  canWithdraw: z.boolean(),
  decidedAt: iso.nullable(),
  decidedByName: z.string().nullable(),
  decisionNote: z.string().nullable(),
  /** The published results worked out before an agreed correction. RERUN: a corrected run will bring it in. UNIVERSITY: the figure in the university's own file stands there. */
  results: z.array(z.object({ sessionId: cuid, sessionName: z.string(), state: z.enum(["RERUN", "UNIVERSITY"]), /** The corrected run is computed and waits to be published. */ computed: z.boolean().optional() })),
});
export type InternalCorrection = z.infer<typeof internalCorrectionSchema>;
export const internalCorrectionsQuerySchema = z.object({ offeringId: cuid.optional() });
export const internalCorrectionsSchema = z.object({
  items: z.array(internalCorrectionSchema),
  /** Of one course, for its teacher and the head: the tests whose marks are closed, and the students with the marks they have there. */
  ask: z.object({ tests: z.array(z.object({ componentId: cuid, name: z.string(), maxMarks: z.number().int() })), students: z.array(z.object({ studentMembershipId: cuid, name: z.string(), rollNumber: z.number().int().nullable(), marks: z.record(z.string(), z.number().nullable()) })) }).nullable(),
});
export type InternalCorrections = z.infer<typeof internalCorrectionsSchema>;
/** `marks` null: absent. */
export const internalCorrectionAskSchema = z.object({ componentId: cuid, studentMembershipId: cuid, marks: z.number().min(0).max(500).multipleOf(0.1).nullable(), reason: z.string().trim().min(4).max(400) });
export const internalCorrectionDecideSchema = z.object({ approve: z.boolean(), note: z.string().trim().max(400).optional() });

/* ------------------------------------------------------------ course file */

export const coursePlanWeekSchema = z.object({ week: z.number().int().min(1).max(30), topic: z.string().trim().min(1).max(200), coCodes: z.array(z.string().trim().min(1).max(8)).max(12), taughtOn: dateKey.nullable() });
export const courseFileSaveSchema = z.object({ plan: z.array(coursePlanWeekSchema).max(30) });
export const courseFileItemSaveSchema = z.object({ kind: courseFileItemKindSchema, title: z.string().trim().min(2).max(160), url: z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u), "http").nullable(), fileId: z.string().trim().min(8).max(80).nullable(), coCodes: z.array(z.string().trim().min(1).max(8)).max(12) });
export const courseFileReviewSchema = z.object({ note: z.string().trim().max(400) });
/**
 * What a level is made of: UNSET, internal marks, the college having set no share for the final examination; INTERNAL, internal
 * marks by the college's choice; WAITING, a share is set and no final result is published; BOTH, internal and final marks.
 */
export const attainmentBasisSchema = z.enum(["UNSET", "INTERNAL", "WAITING", "BOTH"]);
export type AttainmentBasis = z.infer<typeof attainmentBasisSchema>;
/** Course-outcome attainment, computed on read: direct from internal marks, final from the final examination, indirect from the exit survey (the IQAC module; null until it is filled). */
export const attainmentSchema = z.object({
  /** The share of the marks a student must reach to count as attaining (60 % unless the college sets another). */
  targetPercent: z.number().int(),
  cos: z.array(z.object({ code: z.string(), text: z.string(), assessed: z.number().int(), reached: z.number().int(), direct: z.number().int().nullable(), indirect: z.number().nullable(), level: z.number().nullable(), final: z.number().int().nullable().optional(), finalAssessed: z.number().int().optional(), finalReached: z.number().int().optional() })),
  pos: z.array(z.object({ code: z.string(), attainment: z.number().nullable() })),
  basis: attainmentBasisSchema.optional(),
  /** The course's own table has no examination part, so there is no final examination to count. */
  noFinal: z.boolean().optional(),
  rules: attainmentRulesSchema.optional(),
});
export type Attainment = z.infer<typeof attainmentSchema>;
export const courseFileSchema = z.object({
  offeringId: cuid,
  courseCode: z.string(),
  courseName: z.string(),
  facultyName: z.string().nullable(),
  outcomes: z.array(outcomeSchema),
  plan: z.array(coursePlanWeekSchema),
  taught: z.number().int(),
  expected: z.number().int(),
  behind: z.boolean(),
  termElapsedPercent: z.number().int(),
  items: z.array(z.object({ id: cuid, kind: courseFileItemKindSchema, title: z.string(), url: z.string().nullable(), fileId: z.string().nullable(), coCodes: z.array(z.string()), createdAt: iso })),
  review: z.object({ at: iso, byName: z.string().nullable(), note: z.string() }).nullable(),
  attainment: attainmentSchema,
  canEdit: z.boolean(),
  canReview: z.boolean(),
});
export type CourseFile = z.infer<typeof courseFileSchema>;

/* -------------------------------------------------------------- mentoring */

export const mentoringSchema = z.object({
  groups: z.array(z.object({
    id: cuid,
    name: z.string(),
    termId: cuid,
    facultyMembershipId: cuid,
    facultyName: z.string(),
    members: z.array(z.object({ studentMembershipId: cuid, name: z.string(), flag: mentorFlagSchema })),
    notes: z.array(z.object({ id: cuid, studentMembershipId: cuid, studentName: z.string(), note: z.string(), flag: mentorFlagSchema, at: iso })),
  })),
  canOrganise: z.boolean(),
});
export type Mentoring = z.infer<typeof mentoringSchema>;
export const mentoringGroupSaveSchema = z.object({ id: cuid.optional(), termId: cuid, facultyMembershipId: cuid, name: z.string().trim().min(2).max(80), studentMembershipIds: z.array(cuid).max(60) });
export const mentoringNoteSaveSchema = z.object({ groupId: cuid, studentMembershipId: cuid, note: z.string().trim().min(2).max(1000), flag: mentorFlagSchema });

/* ------------------------------------------------------------------ homes */

export const facultyOfferingSchema = z.object({ offeringId: cuid, courseCode: z.string(), courseName: z.string(), divisionName: z.string().nullable(), registered: z.number().int(), planned: z.number().int(), taught: z.number().int(), behind: z.boolean(), components: z.number().int(), moderated: z.number().int(), released: z.number().int(), locked: z.boolean(), defaulters: z.number().int() });
export const facultyHomeSchema = z.object({
  name: z.string(),
  departmentName: z.string().nullable(),
  term: termSchema.nullable(),
  today: lecturesSchema,
  offerings: z.array(facultyOfferingSchema),
  hours: z.number().int(),
  /** My hours against what is asked of me, by the rule of the head's and the office's list; absent from an older server. */
  load: offeringsSchema.shape.load.element.pick({ state: true, norm: true, short: true, otherDuties: true }).optional(),
  settings: academicsSettingsSchema,
  mentoringGroups: z.number().int(),
  /** The components of colleagues in the department waiting for a second signature. */
  toModerate: z.array(z.object({ componentId: cuid, offeringId: cuid, courseCode: z.string(), name: z.string(), facultyName: z.string().nullable() })),
});
export type FacultyHome = z.infer<typeof facultyHomeSchema>;
const deptResultsSchema = z.object({
  termName: z.string(),
  appeared: z.number().int(),
  passed: z.number().int(),
  passRatePercent: z.number(),
  byCourse: z.array(z.object({ key: z.string(), label: z.string(), appeared: z.number().int(), passed: z.number().int(), passRatePercent: z.number(), parts: z.array(partRateSchema).optional() })),
  toppers: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), sgpa: z.number() })),
  openBacklogs: z.number().int(),
  /** Papers sat again in a repeat examination of the term, counted apart from the figures above; null when none was. Absent from an older server. */
  repeat: z.object({ appeared: z.number().int(), passed: z.number().int() }).nullable().optional(),
});

export const hodHomeSchema = z.object({
  /** The first of the departments they head; `departments` names them all, and every list and figure here is of all of them. */
  department: z.object({ id: cuid, code: z.string(), name: z.string() }).nullable(),
  departments: z.array(z.object({ id: cuid, code: z.string(), name: z.string() })).optional(),
  term: termSchema.nullable(),
  load: offeringsSchema.shape.load,
  ratio: offeringsSchema.shape.ratios,
  offerings: z.array(facultyOfferingSchema.extend({ facultyName: z.string().nullable(), departmentId: cuid.optional() })),
  /** Students below the rule and not condoned, each counted once; `defaulterCourses` counts them course by course. */
  defaulters: z.number().int(),
  defaulterCourses: z.number().int().optional(),
  condonationsWaiting: z.number().int(),
  mentoringGroups: z.number().int(),
  mentees: z.number().int(),
  /** Results come from the exams module; until it publishes them nothing is read here. */
  resultsAvailable: z.boolean(),
  /** Students' projects and internships are the placement module's; listed when it has them. */
  projects: z.array(z.object({ title: z.string(), studentName: z.string() })),
  /** Whether PLACEMENT is on at this college (DS-7, 10 Oct 2026): the projects card is drawn only then. Absent in older readers' fixtures. */
  placementOn: z.boolean().optional(),
  /**
   * The department's results for the latest term the exam cell published (the exams module's
   * `resultsForDepartment`, wired by the integration builder, 4 Oct 2026); null before any publication.
   */
  results: deptResultsSchema.nullable().optional(),
  /** Each department's results apart, where they head more than one (`results` is then the first that has any). */
  resultsBy: z.array(z.object({ departmentId: cuid, name: z.string(), results: deptResultsSchema.nullable() })).optional(),
});
export type HodHome = z.infer<typeof hodHomeSchema>;
export const studentAcademicsSchema = z.object({
  registration: registrationViewSchema,
  today: z.array(timetableCellSchema),
  week: academicsTimetableSchema,
  attendance: z.array(courseAttendanceSchema),
  condonations: z.array(condonationSchema),
  marks: z.array(z.object({ offeringId: cuid, courseCode: z.string(), courseName: z.string(), components: z.array(z.object({ name: z.string(), kind: internalKindSchema, maxMarks: z.number().int(), weight: z.number().int(), marks: z.number().nullable(), /** The part of the course's own table it counts to, by name, where the table has several. */ part: z.string().optional(), /** The last correction agreed to: the mark before it (null: absent, or none) and when. */ corrected: z.object({ from: z.number().nullable(), at: iso }).optional() })) })),
  mentor: z.object({ groupName: z.string(), facultyName: z.string() }).nullable(),
});
export type StudentAcademics = z.infer<typeof studentAcademicsSchema>;
export const familyAcademicsQuerySchema = z.object({ childId: cuid.optional() });
export const familyAcademicsSchema = z.object({
  children: z.array(z.object({ studentMembershipId: cuid, name: z.string() })),
  childId: cuid.nullable(),
  /** False when an adult student has not let their guardians see attendance (the consent record). */
  allowed: z.boolean(),
  attendance: z.array(courseAttendanceSchema),
});
export type FamilyAcademics = z.infer<typeof familyAcademicsSchema>;

/* -------------------------------------------------------- small answers */

export const academicsIdResultSchema = z.object({ id: cuid });
export const academicsChangedResultSchema = z.object({ changed: z.boolean() });
const movedRegistrationSchema = z.object({ offeringId: z.string(), courseCode: z.string(), courseName: z.string() });
/** Why a course stayed with the old division: the new one is not offered it, its class is full, its hour meets another course of the student's, or its internal marks are locked while the old class's are not. */
export const REGISTRATION_LEFT_REASONS = ["NOT_OFFERED", "FULL", "CLASH", "LOCKED"] as const;
/** A seat saved. Where the student changed division: the subjects whose registration went along to the new division's class, and those that stay behind for the office to settle, and the tests whose marks could not go along. */
export const seatSavedSchema = academicsChangedResultSchema.extend({ registrations: z.object({ carried: z.array(movedRegistrationSchema), left: z.array(movedRegistrationSchema.extend({ reason: z.enum(REGISTRATION_LEFT_REASONS).optional() })), marksLeft: z.array(movedRegistrationSchema.extend({ test: z.string() })).optional() }).optional() });
export type SeatSaved = z.infer<typeof seatSavedSchema>;
export const academicsCountResultSchema = z.object({ count: z.number().int() });
export const divisionMadeSchema = z.object({ id: cuid, classId: cuid });
export const coursePlanResultSchema = z.object({ weeks: z.number().int() });
