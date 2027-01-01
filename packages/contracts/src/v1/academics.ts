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
/** The kinds of room the councils' tables ask for by name (29 December 2026 took the last nine). OFFICE and COMMON_ROOM are asked for by area, all together, and not by number. */
export const ROOM_KINDS = ["CLASSROOM", "TUTORIAL", "SEMINAR", "LAB", "LANGUAGE_LAB", "COMPUTER_CENTRE", "WORKSHOP", "DRAWING_HALL", "STUDIO", "LIBRARY", "OFFICE", "COMMON_ROOM", "OTHER"] as const;
export const roomKindSchema = z.enum(ROOM_KINDS);
export type RoomKind = z.infer<typeof roomKindSchema>;
/** A phone installed before then knows four kinds and refuses a list that holds another: it is sent the nearest one, and the kind itself goes in `kindNow`. */
export const ROOM_KIND_FOR_OLD_PHONES: Record<RoomKind, "CLASSROOM" | "LAB" | "SEMINAR" | "OTHER"> = { CLASSROOM: "CLASSROOM", TUTORIAL: "CLASSROOM", SEMINAR: "SEMINAR", LAB: "LAB", LANGUAGE_LAB: "LAB", COMPUTER_CENTRE: "LAB", WORKSHOP: "LAB", DRAWING_HALL: "OTHER", STUDIO: "OTHER", LIBRARY: "OTHER", OFFICE: "OTHER", COMMON_ROOM: "OTHER", OTHER: "OTHER" };
/** What a "laboratory" is to the lab in-charge's desk, a council's list of laboratories and the engineering report: a workshop or a computer centre was entered as one before it had a kind of its own. */
export const LAB_ROOM_KINDS: RoomKind[] = ["LAB", "LANGUAGE_LAB", "COMPUTER_CENTRE", "WORKSHOP"];
/** What NAAC's report counts under "classrooms and seminar halls": a tutorial room was entered as a classroom before it had a kind of its own. */
export const CLASS_ROOM_KINDS: RoomKind[] = ["CLASSROOM", "TUTORIAL", "SEMINAR"];
/** Not offered where a class is given its room. */
export const NO_CLASS_ROOM_KINDS: RoomKind[] = ["OFFICE", "COMMON_ROOM"];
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
/**
 * THE HEADS CREDITS ARE COUNTED UNDER, a list for each paper that splits them: the UGC's undergraduate framework of 2022
 * (Table 2), Maharashtra's six (State orders of 2023), and the technical council's categories as the accreditation board's
 * table of curriculum components names them. A code is in one list alone, so the list is read from the code, and a scheme
 * uses one of them. How many credits a head needs is in no list here: the university's scheme says it and the office types it.
 */
export const CREDIT_HEAD_LISTS = {
  UGC: ["UGC_MAJOR", "UGC_MINOR", "UGC_MULTIDISCIPLINARY", "UGC_ABILITY", "UGC_SKILL", "UGC_VALUE", "UGC_INTERNSHIP", "UGC_RESEARCH"],
  MAHARASHTRA: ["MH_MAJOR", "MH_MINOR", "MH_OPEN", "MH_SKILL", "MH_ABILITY", "MH_FIELD"],
  AICTE: ["AICTE_BASIC_SCIENCE", "AICTE_ENGINEERING_SCIENCE", "AICTE_HUMANITIES", "AICTE_CORE", "AICTE_ELECTIVE", "AICTE_OPEN_ELECTIVE", "AICTE_PROJECT", "AICTE_INTERNSHIP", "AICTE_MANDATORY"],
} as const;
export const CREDIT_HEAD_LIST_CODES = ["UGC", "MAHARASHTRA", "AICTE"] as const satisfies readonly (keyof typeof CREDIT_HEAD_LISTS)[];
export const creditHeadListSchema = z.enum(CREDIT_HEAD_LIST_CODES);
export type CreditHeadList = z.infer<typeof creditHeadListSchema>;
export const CREDIT_HEADS = [...CREDIT_HEAD_LISTS.UGC, ...CREDIT_HEAD_LISTS.MAHARASHTRA, ...CREDIT_HEAD_LISTS.AICTE] as const;
export const creditHeadSchema = z.enum(CREDIT_HEADS);
export type CreditHead = z.infer<typeof creditHeadSchema>;
export const listOfCreditHead = (head: string): CreditHeadList | null => CREDIT_HEAD_LIST_CODES.find((l) => (CREDIT_HEAD_LISTS[l] as readonly string[]).includes(head)) ?? null;
/** Where the credits of an internship done through the platform stand in each list. */
export const INTERNSHIP_HEAD: Record<CreditHeadList, CreditHead> = { UGC: "UGC_INTERNSHIP", MAHARASHTRA: "MH_FIELD", AICTE: "AICTE_INTERNSHIP" };
/** Where a course of another programme stands for a student from outside (ACAD-08): a major of physics is no major of commerce. A head that is of no one discipline stays as it is. */
const HEAD_FROM_OUTSIDE: Record<CreditHeadList, { open: CreditHead; ofNoDiscipline: readonly CreditHead[] }> = {
  UGC: { open: "UGC_MULTIDISCIPLINARY", ofNoDiscipline: ["UGC_ABILITY", "UGC_SKILL", "UGC_VALUE"] },
  MAHARASHTRA: { open: "MH_OPEN", ofNoDiscipline: ["MH_SKILL", "MH_ABILITY"] },
  AICTE: { open: "AICTE_OPEN_ELECTIVE", ofNoDiscipline: ["AICTE_HUMANITIES", "AICTE_MANDATORY"] },
};
export const headFromOutside = (list: CreditHeadList, courseHead: string | null): CreditHead => HEAD_FROM_OUTSIDE[list].ofNoDiscipline.find((h) => h === courseHead) ?? HEAD_FROM_OUTSIDE[list].open;
/** The least credits a scheme asks under each head, in tenths; a head left out asks none. */
export const headLeastSchema = z.record(creditHeadSchema, z.number().int().min(1).max(4000));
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
  /** Read here and written by its own door (creditHeadsSaveSchema). */
  headMinimums: z.object({ heads: headLeastSchema }).optional(),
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
/** The hours prescribed for the whole course, by kind of class; a kind left out: none prescribed. */
export const prescribedHoursSchema = z.object({ LECTURE: z.number().int().min(1).max(3000).optional(), TUTORIAL: z.number().int().min(1).max(3000).optional(), LAB: z.number().int().min(1).max(3000).optional() });
export type PrescribedHours = z.infer<typeof prescribedHoursSchema>;
/** Credits as they are read out: `creditsTenths` where it is said (15 is one and a half), else the whole number an older phone reads. */
export const exactCredits = (x: { credits: number; creditsTenths?: number | null }): number => (x.creditsTenths ?? x.credits * 10) / 10;
export const courseSchema = z.object({ id: cuid, schemeId: cuid, code: z.string(), name: z.string(), semester: z.number().int(), creditsL: z.number().int(), creditsT: z.number().int(), creditsP: z.number().int(), credits: z.number().int(), kind: courseKindSchema, outcomes: z.array(outcomeSchema), mapping: z.array(z.object({ coCode: z.string(), poCode: z.string(), level: z.number().int().min(1).max(3) })), /** The course's own parts and pass marks; null: as the scheme. */ marksPlan: marksPlanSchema.nullable().optional(), /** It carries no credit: it must be passed and does not touch the average. */ noCredit: z.boolean().optional(), /** The exact credits, in tenths, as the office typed them; null: lecture, tutorial and practical together. `credits` is then the nearest whole number. */ creditsTenths: z.number().int().nullable().optional(), /** The hours prescribed for the course; null: not said. */ hours: prescribedHoursSchema.nullable().optional(), /** The head its credits count under, a value of CREDIT_HEADS as text; null: not said. */ creditHead: z.string().nullable().optional(), /** The course to be passed before a student may choose this one; null: none. */ neededCourseId: cuid.nullable().optional() });
export const termSchema = z.object({ id: cuid, name: z.string(), academicYear: z.string(), startsOn: dateKey, endsOn: dateKey, registrationOpensOn: dateKey, registrationClosesOn: dateKey, registrationOpen: z.boolean(), /** The last day a course may be given up once registration has closed; null: none. */ withdrawBy: dateKey.nullable().optional() });
export const roomSchema = z.object({ id: cuid, name: z.string(), capacity: z.number().int(), kind: roomKindSchema, /** The kind itself, where `kind` is the nearest one an older phone knows. */ kindNow: roomKindSchema.optional(), /** The room as it was read: a save that sends it is refused where the room has changed since. */ version: z.string().optional() });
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
  // Without the least credits by head: a copy read before somebody changed them would put the old ones back.
  passingRules: passingRulesSchema.omit({ headMinimums: true }),
});
/** POST /api/v1/academics/courses/heads: the credit head of many courses of one scheme at once, and the least credits it asks under each. */
export const creditHeadsSaveSchema = z.object({
  schemeId: cuid,
  /** A course left out keeps its head; null takes it away. */
  courses: z.array(z.object({ courseId: cuid, head: creditHeadSchema.nullable() })).max(600),
  /** Replaced whole; an empty one asks nothing; left out it stays. */
  least: headLeastSchema.optional(),
  /** The heads as the form showed them; a save over what somebody changed since is refused. */
  version: z.string().max(64).optional(),
});
export type CreditHeadsSave = z.infer<typeof creditHeadsSaveSchema>;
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
  /** The exact credits, in tenths: 15 is one and a half, 0 a course without credits, null lecture, tutorial and practical together. Left out it stays. */
  creditsTenths: z.number().int().min(0).max(360).nullable().optional(),
  /** The hours prescribed for the whole course; null takes them away, left out they stay. */
  hours: prescribedHoursSchema.nullable().optional(),
  /** The course to be passed before a student may choose this one; null takes it away, left out it stays. */
  neededCourseId: cuid.nullable().optional(),
  /** The course as the form showed it; a save over what somebody changed since is refused. */
  version: z.string().max(64).optional(),
});
export const programmeOutcomesSaveSchema = z.object({ programmeId: cuid, outcomes: z.array(outcomeSchema).max(20) });
export const courseMappingSaveSchema = z.object({ rows: z.array(z.object({ coCode: z.string().trim().min(1).max(8), poCode: z.string().trim().min(1).max(8), level: z.number().int().min(1).max(3) })).max(240) });
export const termSaveSchema = z.object({ id: cuid.optional(), name: z.string().trim().min(2).max(80), academicYear: z.string().trim().regex(/^\d{4}[–-]\d{2}$/, "year"), startsOn: dateKey, endsOn: dateKey, registrationOpensOn: dateKey, registrationClosesOn: dateKey, /** The last day to give a course up after registration has closed; null takes it away, left out it stays. */ withdrawBy: dateKey.nullable().optional() });
/** Each of the councils' facts left out stays as it is; null empties it. `photoFileId` is a fresh upload of the caller's own, or the room's present one. */
export const roomSaveSchema = z.object({
  id: cuid.optional(),
  name: z.string().trim().min(1).max(60),
  capacity: z.number().int().min(1).max(2000),
  kind: roomKindSchema,
  areaSqm: z.number().positive().max(20_000).nullable().optional(),
  building: z.string().trim().max(80).nullable().optional(),
  floor: z.string().trim().max(40).nullable().optional(),
  departmentId: cuid.nullable().optional(),
  projector: z.boolean().nullable().optional(),
  photoFileId: z.string().trim().min(1).max(200).nullable().optional(),
  version: z.string().max(64).optional(),
});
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

/** Who else may register on an offering (ACAD-08): students of these programmes and years of study, an empty list being all of them, and at most `seats` of them from a programme that is not the course's own. */
export const offeringOpenSchema = z.object({ programmeIds: z.array(cuid).max(200), years: z.array(z.number().int().min(1).max(6)).max(6), seats: z.number().int().min(1).max(2000).nullable() });
export type OfferingOpen = z.infer<typeof offeringOpenSchema>;
export const offeringSchema = z.object({
  id: cuid,
  termId: cuid,
  courseId: cuid,
  courseCode: z.string(),
  courseName: z.string(),
  kind: courseKindSchema,
  credits: z.number().int(),
  /** The exact credits, in tenths, where they are not whole; `credits` is then the nearest whole number. */
  creditsTenths: z.number().int().optional(),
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
  /** Who else may register; null or absent: only the course's own scheme, semester and division. `outside`: those registered from other programmes. */
  openTo: offeringOpenSchema.nullable().optional(),
  outside: z.number().int().optional(),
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
  /** Who else may register; null closes it to others, left out it stays. */
  openTo: offeringOpenSchema.nullable().optional(),
});
/** Who taught an offering before its teacher of today and the last day of each, the oldest first (CourseOffering.teachersBeforeJson). */
export const teachersBeforeSchema = z.array(z.object({ membershipId: cuid, until: dateKey })).max(60);
export type TeacherBefore = z.infer<typeof teachersBeforeSchema>[number];
/** The same of one weekly hour with a teacher of its own (OfferingSlot.teachersBeforeJson); null is the course's teacher. */
export const hourTeachersBeforeSchema = z.array(z.object({ membershipId: cuid.nullable(), until: dateKey })).max(60);
export type HourTeacherBefore = z.infer<typeof hourTeachersBeforeSchema>[number];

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
export const timetableSlotSaveSchema = z.object({ offeringId: cuid, weekday: z.number().int().min(0).max(6), periodId: cuid, kind: lectureKindSchema, roomId: cuid.nullable(), /** A LAB hour for one of the division's batches (stream records, 5 Oct 2026); null or absent is the whole division. */ labBatchId: cuid.nullable().optional(), /** Who teaches this hour where it is not the course's own teacher; null is the course's, absent leaves what stands. */ facultyMembershipId: cuid.nullable().optional() });

/** An hour of a week that was not written, and why, in the reader's language. */
export const weekHourLeftSchema = z.object({ courseCode: z.string(), divisionName: z.string().nullable(), batchName: z.string().nullable(), weekday: z.number().int().min(0).max(6), periodName: z.string(), reason: z.string() });
export type WeekHourLeft = z.infer<typeof weekHourLeftSchema>;
/** POST /api/v1/academics/timetable/copy: one term's week into another, course by course (the code and the division). */
export const weekCopySchema = z.object({ fromTermId: cuid, toTermId: cuid });
const weekCourseSchema = z.object({ courseCode: z.string(), divisionName: z.string().nullable(), hours: z.number().int() });
export const weekCopiedSchema = z.object({ copied: z.number().int(), /** Hours that stood there already just as they would be copied. */ already: z.number().int(), left: z.array(weekHourLeftSchema), /** Courses of the term copied from that the other term does not have, with their hours. */ unmatched: z.array(weekCourseSchema), /** Courses of the term copied into that still have no hour. */ noHours: z.array(weekCourseSchema.omit({ hours: true })) });
export type WeekCopied = z.infer<typeof weekCopiedSchema>;
/** POST /api/v1/academics/timetable/sheet: a pasted sheet, one line an hour; read and answered line by line, and written only with `save`. */
export const WEEK_SHEET_MAX_LINES = 3000;
export const weekSheetSchema = z.object({ termId: cuid, text: z.string().min(1).max(500_000), save: z.boolean().optional() });
export const weekSheetLineSchema = z.object({ line: z.number().int(), text: z.string(), /** SAME: it stands so already. */ state: z.enum(["NEW", "CHANGED", "SAME", "REFUSED"]), reason: z.string().nullable() });
export const weekSheetResultSchema = z.object({ saved: z.boolean(), fresh: z.number().int(), changed: z.number().int(), same: z.number().int(), refused: z.number().int(), lines: z.array(weekSheetLineSchema) });
export type WeekSheetResult = z.infer<typeof weekSheetResultSchema>;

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
export const registrationOfferingSchema = z.object({ offeringId: cuid, courseCode: z.string(), courseName: z.string(), kind: courseKindSchema, credits: z.number().int(), facultyName: z.string().nullable(), divisionName: z.string().nullable(), seatsLeft: z.number().int().nullable(), chosen: z.boolean(), required: z.boolean(), /** A class of a subject to be attended again, of any division: never required, and outside the credits of the term. `semester` is that class's own. */ again: z.boolean().optional(), semester: z.number().int().optional(), /** The exact credits, in tenths, where they are not whole. */ creditsTenths: z.number().int().optional(), /** A course opened to the student though it is not of their scheme and semester: the programme it belongs to. */ openFrom: z.string().optional(), /** The course to be passed first, where one is asked, and whether a published result here says so. */ needs: z.object({ code: z.string(), name: z.string(), passed: z.boolean() }).optional(), /** It may be given up now, registration having closed. */ mayWithdraw: z.boolean().optional(), /** The student's minor, honours or research year it is taken for: its credits are outside the term's and count to that one. On a course not chosen, the one it was taken for before. */ trackId: cuid.optional(), /** An earlier examination passed it though they are registered on it again: it may be left off. */ passed: z.boolean().optional() });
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
  /** Both sums exactly, in tenths, each where it is not whole. */
  chosenCreditsTenths: z.number().int().optional(),
  againCreditsTenths: z.number().int().optional(),
  attendAgain: z.array(attendAgainSchema).optional(),
  offerings: z.array(registrationOfferingSchema),
  exitPoints: z.array(exitPointSchema),
  /** Every exit, where `exitPoints` leaves one out that an older phone does not know. */
  exits: z.array(exitPointSchema).optional(),
  /** From published results and credited internships, each course once. */
  creditsEarned: z.number().int(),
  creditsEarnedTenths: z.number().int().optional(),
  /** The minors and honours the student may take a course for now, and the credits of the chosen courses taken for one, in tenths, which are not among `chosenCredits`. */
  tracks: z.array(z.object({ id: cuid, kind: z.string(), name: z.string() })).optional(),
  trackCreditsTenths: z.number().int().optional(),
  /** The courses given up after registration had closed, with the day. */
  withdrawn: z.array(z.object({ offeringId: cuid, courseCode: z.string(), courseName: z.string(), on: dateKey })).optional(),
  /** The courses of the semester passed already: none is asked again, none is among `offerings`, and `minCredits` is less by theirs. */
  passedAlready: z.array(z.object({ courseCode: z.string(), courseName: z.string() })).optional(),
});
export type RegistrationView = z.infer<typeof registrationViewSchema>;
/**
 * The credits of a term's courses, in tenths: those of the term, those of the classes attended again, and those of a minor or
 * honours, which stand beside the degree (`beside`). One count for the page, the phone and the refusal of too few or too many.
 * While registration is `open`, a course the student must take is counted before it is saved, once where two classes of it are listed.
 */
export function registrationTenths<C extends { courseCode: string; credits: number; creditsTenths?: number; chosen: boolean; required: boolean; again?: boolean }>(courses: readonly C[], open: boolean, beside: (course: C) => boolean): { term: number; again: number; beside: number } {
  const sums = { term: 0, again: 0, beside: 0 };
  const waits = (x: C) => open && x.required && !x.chosen;
  courses.forEach((x, i) => {
    if (x.chosen || (waits(x) && !courses.some((y, j) => y.courseCode === x.courseCode && Boolean(y.again) === Boolean(x.again) && (y.chosen || (waits(y) && j < i))))) sums[beside(x) ? "beside" : x.again ? "again" : "term"] += x.creditsTenths ?? x.credits * 10;
  });
  return sums;
}
export const registrationSaveSchema = z.object({ termId: cuid, offeringIds: z.array(cuid).max(40), studentMembershipId: cuid.optional(), /** The office alone: the course asked for first was passed, though no result of it is kept here. */ neededPassed: z.boolean().optional(), /** The courses of the list taken for a minor or honours of the student's; the others are taken for none. Left out, each stays as it was. */ forTracks: z.array(z.object({ offeringId: cuid, trackId: cuid })).max(40).optional() });
/** POST /api/v1/academics/registration/withdraw: a course given up after registration has closed, by the term's last day for it. */
export const registrationWithdrawSchema = z.object({ offeringId: cuid, studentMembershipId: cuid.optional() });
/** The head one student's course of another programme counts under; null goes back to what the lists give. */
export const registrationHeadSaveSchema = z.object({ registrationId: cuid, head: creditHeadSchema.nullable() });
/** GET /api/v1/academics/registration/missing: the students whose semester is taught this term and who are registered on nothing. */
export const notRegisteredQuerySchema = z.object({ termId: cuid.optional(), programmeId: cuid.optional(), page: z.coerce.number().int().min(1).max(10_000).optional() });
export const notRegisteredSchema = z.object({
  term: termSchema.nullable(),
  /** False until registration has opened: nobody is late before that. */
  begun: z.boolean(),
  items: z.array(z.object({ studentMembershipId: cuid, name: z.string(), studentCode: z.string().nullable(), programmeCode: z.string(), semester: z.number().int(), divisionName: z.string().nullable() })),
  total: z.number().int(),
  /** Students left out because no course of their semester is offered to them this term. */
  notOffered: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type NotRegistered = z.infer<typeof notRegisteredSchema>;
export const lateRegistrationAskSchema = z.object({ studentMembershipId: cuid, termId: cuid, reason: z.string().trim().min(4).max(400), openUntil: dateKey });
export const lateRegistrationDecideSchema = z.object({ approve: z.boolean() });
export const lateRegistrationSchema = z.object({ id: cuid, studentMembershipId: cuid, studentName: z.string(), termId: cuid, termName: z.string(), reason: z.string(), openUntil: dateKey, status: z.enum(["ASKED", "APPROVED", "REFUSED"]), askedAt: iso, decidedAt: iso.nullable() });
export const lateRegistrationsSchema = z.object({ items: z.array(lateRegistrationSchema), canDecide: z.boolean() });

/* --------------------------------------------------------------- lectures */

export const lecturesQuerySchema = z.object({ date: dateKey.optional() });
/**
 * What a class exactly is. An installed phone reads `kind` and `classKind` strictly and knows no kind added since, which
 * therefore goes out as TUTORIAL in `kind` and by its own name in `exactKind` (`exactKindOf` reads the three); a moot court
 * and a training day it knows, in `classKind`. All but LAB count with the lectures.
 */
export const CLASS_KINDS = ["LECTURE", "LAB", "TUTORIAL", "MOOT_COURT", "TRAINING_DAY", "SEMINAR", "TUTORIAL_TEST", "FIELD_VISIT"] as const;
export const classKindSchema = z.enum(CLASS_KINDS);
export type ClassKind = z.infer<typeof classKindSchema>;
/** The classes a law course's teacher adds to the register by hand, one at a time: the Bar Council counts them with the lectures (Rules of Legal Education 2008, rule 12). */
export const SINGLE_CLASS_KINDS = ["MOOT_COURT", "TRAINING_DAY"] as const satisfies readonly ClassKind[];
/** The kinds that `classKind` has carried from the first; a kind added later never joins them. */
const knownKindSchema = z.enum(["LECTURE", "LAB", "TUTORIAL", "MOOT_COURT", "TRAINING_DAY"]);
/** A class's kind in an answer, beside its `kind`. */
export const classKindFields = { classKind: knownKindSchema.optional(), exactKind: z.string().optional() };
/** The kind of a class by its exact name, as an answer tells it. A name this phone does not know is read as the kind beside it. */
export const exactKindOf = (c: { kind: string; classKind?: string; exactKind?: string }): ClassKind => ([c.exactKind, c.classKind, c.kind].find((k) => (CLASS_KINDS as readonly (string | undefined)[]).includes(k)) ?? "LECTURE") as ClassKind;
/** The extra classes any course's teacher adds by hand (ACAD-14), beside the two above. */
export const EXTRA_CLASS_KINDS = ["LECTURE", "TUTORIAL", "LAB", "SEMINAR", "TUTORIAL_TEST", "FIELD_VISIT"] as const satisfies readonly ClassKind[];
/** What an hour of theory may turn out to have been, said when it is marked; none of these changes whose percentage it counts in. */
export const TAUGHT_AS_KINDS = ["LECTURE", "TUTORIAL", "SEMINAR", "TUTORIAL_TEST", "FIELD_VISIT"] as const satisfies readonly ClassKind[];
export const singleClassSaveSchema = z
  .object({ offeringId: cuid, dateKey: dateKey, startMinute: z.number().int().min(0).max(1439), endMinute: z.number().int().min(1).max(1440), classKind: z.enum([...EXTRA_CLASS_KINDS, ...SINGLE_CLASS_KINDS]), /** Null or absent: the course's own room, or none for a field visit. */ roomId: cuid.nullable().optional(), /** An extra practical for one batch of the course's division. */ labBatchId: cuid.nullable().optional() })
  .refine((x) => x.endMinute > x.startMinute, { path: ["endMinute"], message: "order" });
/** Why a class was not held, in plain words: never a student's name, nor why a teacher was away. */
export const lectureCancelSchema = z.object({ reason: z.string().trim().min(3).max(200) });
export const TOPIC_MAX = 200;
/** What was taught, with what the form was drawn with: where somebody else wrote another topic since, theirs stays. */
export const lectureTaughtSchema = z.object({
  topic: z.string().trim().max(TOPIC_MAX).nullable(),
  classKind: classKindSchema,
  was: z.object({ topic: z.string().max(TOPIC_MAX).nullable(), classKind: classKindSchema }),
});
export type LectureTaught = z.infer<typeof lectureTaughtSchema>;
export const lectureRowSchema = z.object({ lectureId: cuid, offeringId: cuid, dateKey: dateKey, startMinute: z.number().int(), endMinute: z.number().int(), kind: lectureKindSchema, courseCode: z.string(), courseName: z.string(), divisionName: z.string().nullable(), roomName: z.string().nullable(), registered: z.number().int(), marked: z.number().int(), substitute: z.boolean(), /** The batch a LAB lecture is for (stream records, 5 Oct 2026); `registered` is then the batch's students. Absent from an older server. */ labBatchName: z.string().nullable().optional(), ...classKindFields, /** What was taught; null until it is written. */ topic: z.string().nullable().optional(), /** Added by hand, not of the weekly timetable. */ added: z.boolean().optional(), /** Why it was not held; only on a class that was not. */ cancelReason: z.string().nullable().optional() });
export type LectureRow = z.infer<typeof lectureRowSchema>;
export const lecturesSchema = z.object({ dateKey: dateKey, closed: z.boolean(), lectures: z.array(lectureRowSchema), /** The day's classes recorded as not held, which count for nobody; in a field of their own so that an older phone does not offer to mark them. */ notHeld: z.array(lectureRowSchema).optional() });
export const lectureSheetSchema = z.object({
  lecture: lectureRowSchema,
  threshold: z.number().int(),
  canMark: z.boolean(),
  /** Every student of the lecture has already sent their exam form (A3-journeys-7; one student's form closes only their own marks since 22 December 2026): no Save, and the page says why. Absent from an older server. */
  frozen: z.boolean().optional(),
  /** The class was recorded as not held; its reason is in `lecture.cancelReason`. */
  cancelled: z.boolean().optional(),
  /** This reader may say that the class is not held, or put it back; and may write its topic. */
  canCancel: z.boolean().optional(),
  canWriteTopic: z.boolean().optional(),
  entries: z.array(z.object({ studentMembershipId: cuid, name: z.string(), rollNumber: z.number().int().nullable(), status: lectureMarkSchema.nullable(), percent: z.number().nullable(), /** This student's exam form was sent on that day (null: the day is not known), on or after the lecture's: their mark stays as it is. */ closed: z.object({ sentOn: dateKey.nullable() }).optional(), /** What the student or their family said ahead of this day away, for whoever takes the register; it marks nobody. Absent where there is none, and for a reader who only looks. */ absenceNote: registerAbsenceNoteSchema.optional() })),
});
export type LectureSheet = z.infer<typeof lectureSheetSchema>;
/** A lecture's marks, replay-safe: the same clientId a second time writes nothing (the phone's outbox). */
export const lectureMarkSaveSchema = z.object({ clientId: z.string().trim().min(6).max(80), entries: z.array(z.object({ studentMembershipId: cuid, status: lectureMarkSchema })).min(1).max(400), taught: lectureTaughtSchema.optional() });
export const lectureMarkResultSchema = z.object({ lectureId: cuid, present: z.number().int(), absent: z.number().int(), late: z.number().int(), replay: z.boolean(), noticesSent: z.number().int(), /** Marks sent and not written, their students' exam forms being in already; absent when there is none. */ closedKept: z.number().int().optional(), /** The marks are written and the topic is not: somebody else had written this one since the form was drawn. */ topicKept: z.string().optional() });
export const lectureTopicResultSchema = z.object({ changed: z.boolean(), topicKept: z.string().optional() });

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
/** GET /api/v1/academics/hours: the hours held in a term's courses against the hours prescribed (ACAD-05). */
export const courseHoursQuerySchema = z.object({ termId: cuid.optional(), offeringId: cuid.optional(), departmentId: cuid.optional(), shortOnly: z.enum(["0", "1"]).optional() });
/** One kind of class: the hours of its marked classes, those the timetable still has to the term's end, and how many are missing with all of those held. */
export const courseHoursPartSchema = z.object({ kind: lectureKindSchema, prescribed: z.number().int(), held: z.number(), toCome: z.number(), short: z.number(), /** The batch the figures are of, the one furthest behind, where a practical is held batch by batch. */ batchName: z.string().optional() });
export const courseHoursRowSchema = z.object({ offeringId: cuid, courseCode: z.string(), courseName: z.string(), divisionName: z.string().nullable(), facultyName: z.string().nullable(), parts: z.array(courseHoursPartSchema) });
export type CourseHoursRow = z.infer<typeof courseHoursRowSchema>;
export const courseHoursSchema = z.object({ termId: cuid.nullable(), rows: z.array(courseHoursRowSchema), /** Courses of the term, of those the reader sees, with no hours prescribed: they are in no row. */ notPrescribed: z.number().int() });
export type CourseHours = z.infer<typeof courseHoursSchema>;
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
  /** Null for one course shared by all divisions; absent from an older server. */
  divisionName: z.string().nullable().optional(),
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
  toModerate: z.array(z.object({ componentId: cuid, offeringId: cuid, courseCode: z.string(), name: z.string(), /** Absent from an older server. */ divisionName: z.string().nullable().optional(), facultyName: z.string().nullable() })),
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
/* ----------------------------------------- a minor, honours, the research year */

export const TRACK_KINDS = ["MINOR", "HONOURS", "HONOURS_RESEARCH"] as const;
/** A minor's and honours' credits stand beside the ordinary degree; the research year is the degree's own fourth year, whose project is among the credits it asks. */
export const besideDegree = (kind: string): boolean => kind !== "HONOURS_RESEARCH";
export const trackKindSchema = z.enum(TRACK_KINDS);
export type TrackKind = z.infer<typeof trackKindSchema>;
export const TRACK_STATES = ["ACTIVE", "FINISHED", "LEFT"] as const;
export const trackStateSchema = z.enum(TRACK_STATES);
export type TrackState = z.infer<typeof trackStateSchema>;
/** The extra credits of a minor or honours under the technical council: approval handbook 2024-27, clause 6.7(b), with item 38 of the 2026-27 addendum. */
export const TRACK_EXTRA_CREDITS = { DEGREE: { from: 18, to: 20 }, DIPLOMA: { from: 9, to: 12 } } as const;
export const trackExtraCredits = (programme: { regulator: string; level: string }) => (programme.regulator !== "AICTE" ? null : programme.level === "DIPLOMA" ? TRACK_EXTRA_CREDITS.DIPLOMA : FIRST_DEGREE_LEVELS.includes(programme.level) ? TRACK_EXTRA_CREDITS.DEGREE : null);
/** The research fourth year, by Maharashtra's order of 6 April 2026: the average over the first six semesters, the project's credits, and the students of one guide. */
export const RESEARCH_YEAR = { minPercent: 75, semesters: 6, projectCredits: 12, studentsPerGuide: 5 } as const;
/** `averagePercent`: the average of the first six semesters from the mark sheets, asked only where the results kept here do not cover them. */
export const trackSaveSchema = z.object({ id: cuid.optional(), studentMembershipId: cuid, kind: trackKindSchema, name: z.string().trim().min(2).max(120), fromSemester: z.number().int().min(1).max(12), creditsTenths: z.number().int().min(10).max(1000), guideMembershipId: cuid.nullable().optional(), averagePercent: z.number().min(0).max(100).optional(), /** Of the track as the form was drawn. */ version: z.string().max(40).optional() });
export type TrackSave = z.infer<typeof trackSaveSchema>;
export const trackStateSaveSchema = z.object({ id: cuid, status: trackStateSchema });
/** `guideGone`: taken up again, and its guide has left or has no place for one more: the office names another. */
export const trackStateResultSchema = z.object({ changed: z.boolean(), guideGone: z.boolean() });
export const trackSavedSchema = z.object({ id: cuid, changed: z.boolean() });
/** The track a registered course is taken for; null: it counts to the ordinary degree. */
export const trackCourseSaveSchema = z.object({ registrationId: cuid, trackId: cuid.nullable() });
/** A track as it is read out; `kind` and `status` as text, so that a phone in use reads one added since. */
export const trackSchema = z.object({ id: cuid, kind: z.string(), name: z.string(), fromSemester: z.number().int(), creditsTenths: count, earnedTenths: count, status: z.string(), finishedOn: dateKey.nullable(), guideName: z.string().nullable() });
export type Track = z.infer<typeof trackSchema>;
export const trackRowSchema = trackSchema.extend({ studentMembershipId: cuid, studentName: z.string(), studentCode: z.string().nullable(), left: z.boolean(), programmeId: cuid, programmeCode: z.string(), guideMembershipId: cuid.nullable(), version: z.string(), /** The student is in another programme now: the track is of an earlier one and takes no place of its guide. */ moved: z.boolean().optional(), /** The guide of a track under way has left the college, and the student is here and in its programme: another is to be named. */ guideLeft: z.boolean().optional() });
export type TrackRow = z.infer<typeof trackRowSchema>;
export const TRACKS_PAGE = 25;
export const tracksQuerySchema = z.object({ studentMembershipId: cuid.optional(), programmeId: cuid.optional(), status: trackStateSchema.optional(), page: z.coerce.number().int().min(1).max(10_000).optional() });
export const tracksSchema = z.object({ items: z.array(trackRowSchema), total: count, page: z.number().int(), pageSize: z.number().int() });
export type Tracks = z.infer<typeof tracksSchema>;
/** GET /api/v1/academics/tracks/guided: the students of honours with research whom the reader guides. `semester`: the one they are in now, null once they have left the programme. */
export const guidedStudentSchema = z.object({ trackId: cuid, studentName: z.string(), studentCode: z.string().nullable(), left: z.boolean(), programmeCode: z.string(), name: z.string(), registeredOn: dateKey, semester: z.number().int().nullable(), status: z.string(), finishedOn: dateKey.nullable() });
export type GuidedStudent = z.infer<typeof guidedStudentSchema>;
export const guidedStudentsSchema = z.object({ students: z.array(guidedStudentSchema) });
export type GuidedStudents = z.infer<typeof guidedStudentsSchema>;

/** `head` is a value of CREDIT_HEADS, sent as text so that a phone in use reads a list with a head added since. `least` is null where the scheme asks none. */
export const studentCreditHeadsSchema = z.object({ hasResult: z.boolean(), rows: z.array(z.object({ head: z.string(), earnedTenths: count, leastTenths: count.nullable() })), noHeadTenths: count });
export type StudentCreditHeads = z.infer<typeof studentCreditHeadsSchema>;
export const studentAcademicsSchema = z.object({
  registration: registrationViewSchema,
  today: z.array(timetableCellSchema.extend(classKindFields)),
  week: academicsTimetableSchema,
  attendance: z.array(courseAttendanceSchema),
  condonations: z.array(condonationSchema),
  marks: z.array(z.object({ offeringId: cuid, courseCode: z.string(), courseName: z.string(), components: z.array(z.object({ name: z.string(), kind: internalKindSchema, maxMarks: z.number().int(), weight: z.number().int(), marks: z.number().nullable(), /** The part of the course's own table it counts to, by name, where the table has several. */ part: z.string().optional(), /** The last correction agreed to: the mark before it (null: absent, or none) and when. */ corrected: z.object({ from: z.number().nullable(), at: iso }).optional() })) })),
  mentor: z.object({ groupName: z.string(), facultyName: z.string() }).nullable(),
  /** The credits earned under each head of the student's scheme; left out where the scheme uses none. */
  creditHeads: studentCreditHeadsSchema.optional(),
  /** The minors, honours and research year of the student's programme, with what is earned for each; left out where there is none. */
  tracks: z.array(trackSchema).optional(),
  /** This year's senior of a student in their first year here, and the freshers a senior guides; absent for everybody else. */
  firstYear: z.object({ senior: z.string().nullable(), freshers: z.array(z.string()) }).optional(),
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

/* Rooms beside what the council asks (29 December 2026) ----------------------- */

/** `session`: the first calendar year of the academic year, this one or the next. Any other is answered with this one. */
export const collegeRoomsQuerySchema = z.object({ session: z.coerce.number().int().min(2000).max(2100).optional() });
/** One line of the council's table: how many rooms of which least size. */
const roomNeedLineSchema = z.object({ code: z.string(), rooms: z.number().int(), areaSqm: z.number(), page: z.number().int() });
/** Rooms of one kind against the number asked. `largeEnough` are matched one to one with the sizes asked; `short` counts only what no unmeasured room could fill, and `toMeasure` what one could. */
const roomCountSchema = z.object({ asked: z.number().int(), there: z.number().int(), largeEnough: z.number().int(), tooSmall: z.number().int(), notMeasured: z.number().int(), toMeasure: z.number().int(), short: z.number().int() });
export const collegeRoomsSchema = z.object({
  session: z.number().int(),
  sessions: z.array(z.number().int()),
  canWrite: z.boolean(),
  departments: z.array(z.object({ id: cuid, code: z.string(), name: z.string() })),
  rooms: z.array(z.object({ id: cuid, name: z.string(), capacity: z.number().int(), kind: roomKindSchema, areaSqm: z.number().nullable(), building: z.string().nullable(), floor: z.string().nullable(), departmentId: cuid.nullable(), projector: z.boolean().nullable(), photoFileId: z.string().nullable(), /** The day the photograph was put here. */ photoOn: dateKey.nullable(), version: z.string() })),
  /** AICTE's table for the session's programmes; null where the college runs none under it. */
  council: z
    .object({
      /** False: the handbook held here is of other years. */
      normsCover: z.boolean(),
      intake: z.number().int(),
      /** Programmes under AICTE left out: their kind has no table held here, or nobody has given their seats. */
      notCompared: z.array(z.object({ code: z.string(), name: z.string(), why: z.enum(["NO_TABLE", "NO_SEATS"]) })),
      /** The seats of a kind of course beyond those its table is printed for. */
      beyondTable: z.array(z.object({ field: z.string(), seats: z.number().int(), printedUpTo: z.number().int() })),
      kinds: z.array(roomCountSchema.extend({ kind: roomKindSchema, lines: z.array(roomNeedLineSchema) })),
      /** Asked by area, all rooms of the kind together. `shortSqm` is null while one of them is not measured and the others do not reach the area. */
      areas: z.array(z.object({ kind: roomKindSchema, askedSqm: z.number(), page: z.number().int(), measuredSqm: z.number(), there: z.number().int(), notMeasured: z.number().int(), shortSqm: z.number().nullable() })),
      /** Laboratories after the first year, by the department that keeps the programmes. */
      departments: z.array(roomCountSchema.extend({ departmentId: cuid, code: z.string(), name: z.string(), courses: z.array(z.object({ code: z.string(), seats: z.number().int(), years: z.number().int(), divisions: z.number().int(), classRooms: z.number(), laboratories: z.number().int(), workshopSqm: z.number().nullable() })) })),
      /** Laboratories on record that name no department, and so are in none of the lines above. */
      labsNoDepartment: z.number().int(),
      /** One classroom with a projector to a course. */
      projectors: z.object({ asked: z.number().int(), there: z.number().int(), notSaid: z.number().int() }),
    })
    .nullable(),
});
export type CollegeRooms = z.infer<typeof collegeRoomsSchema>;
export type RoomCount = z.infer<typeof roomCountSchema>;
