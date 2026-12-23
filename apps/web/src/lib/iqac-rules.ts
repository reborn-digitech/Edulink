import { NAAC_BANDS, NAAC_FORMULA_IDS, NAAC_FRAMEWORKS, NAAC_SCALES, NIRF_BANDS, type NaacFormulaId, type NaacFramework, type NaacListCode, type NaacMetric, type NaacStep } from "@edulink/contracts";

/**
 * THE PREDICTOR'S ARITHMETIC (the IQAC module, 4 October 2026) — pure, so a
 * test can hold every formula against a hand computation and the page, the
 * filings and the data audit all share one reading.
 *
 * A QUANTITATIVE METRIC is a formula over named facts (lib/iqac-facts.ts
 * gathers them from the rows) and a SCALE that turns its value into 0–4:
 *   percent / count — value ÷ benchmark × 4, capped at 4;
 *   lowBetter       — a ratio where less is better: 4 × benchmark ÷ value;
 *   linearLow       — a share where none is best: 4 × (1 − value ÷ zeroAt);
 *   options         — how many of NAAC's four options are met (A = 4 … E = 0);
 *   bands, steps    — NAAC's own bands;
 *   direct          — already on 0–4 (the satisfaction survey's mean).
 * WHOSE BENCHMARKS. On the lists of 2023 they are the five bands of NAAC's own
 * sheets (contracts NAAC_SCALES); on the older lists, and in `scale` below,
 * they are the platform's. A fact the rows do not hold makes the value null and
 * the page says why: the score is then 0 on an older list and none on one of
 * 2023, which counts as 0 in the CGPA like every metric not scored yet. A metric
 * that can have no score there (nothing here holds its figure, or the sheet does
 * not say its band) takes no part in the CGPA at all (`countedIn`).
 *
 * THE CGPA is Σ(score × weight) ÷ Σ(weight) over every metric of the
 * framework — an unscored metric counts 0 — and its grade is NAAC_BANDS'.
 */

export type Scale =
  | { type: "percent"; benchmark: number }
  | { type: "count"; benchmark: number }
  | { type: "lowBetter"; benchmark: number; /** 0 is the best value, not an empty side (TA-571: results on the day of the last paper). */ zeroBest?: true }
  | { type: "linearLow"; zeroAt: number }
  | { type: "options" }
  | { type: "bands"; bands: readonly (readonly [number, number])[] }
  | { type: "steps"; steps: readonly NaacStep[] }
  | { type: "direct" };

export type Facts = Record<string, number | null>;

export type FormulaSpec = {
  /** The facts the formula reads, in the order the page lists them. */
  inputs: readonly string[];
  /** Facts the formula reads in place of another where the college's manual asks for them; absent elsewhere, and never missing. */
  extra?: readonly string[];
  compute: (f: Record<string, number>) => number | null;
  scale: Scale;
  /** The fact one more of which the college could add, and by how much (−1: one fewer is better); `most` where the platform counts no more than so many, so that no advice asks for another. */
  lever: { fact: string; step: number; most?: number };
  /** What one unit of the lever is called: a dictionary key's last part, `iqac.unit.<unit>`. */
  unit: string;
  /**
   * A PART AND ITS WHOLE (audit of 5 Oct 2026, A3-journeys-13): the facts that
   * are, by NAAC's definition, a subset of another the formula reads — passed
   * of appeared, PhD teachers of full-time teachers — so their sum is never
   * above it. The simulator holds a part to its whole and a stored scenario
   * that breaks one is refused. A percentage of two figures without one is
   * in MAY_EXCEED with the reason.
   */
  whole?: { parts: readonly string[]; of: string };
};

const pct = (num: number, den: number) => (den > 0 ? (num / den) * 100 : null);
const per = (num: number, den: number) => (den > 0 ? num / den : null);
/**
 * A share of students counted by head (participants of every course, camp or
 * guidance session over the window, over the student-years on the roll): one
 * student in two courses is two heads, so the share is capped at 100 % — the
 * most NAAC's "percentage of students" can be.
 */
const share = (num: number, den: number) => (den > 0 ? Math.min(100, (num / den) * 100) : null);

/*
 * THE FORMULAS, IN THE GROUPS THE FACTS ARE GATHERED IN (lib/iqac-facts/): a formula stands with the group whose figure
 * moves it. `scale` is the platform's own reading; a manual that brings its own gives it in NAAC_SCALES (scaleOf below),
 * as it does for every formula only the lists of 2023 ask for.
 */
type Formulas = Partial<Record<NaacFormulaId, FormulaSpec>>;

/** The students and the teachers (lib/iqac-facts/people.ts). */
const PEOPLE_FORMULAS = {
  STUDENT_TEACHER_RATIO: { inputs: ["studentsLatest", "teachersLatest"], compute: (f) => per(f.studentsLatest!, f.teachersLatest!), scale: { type: "lowBetter", benchmark: 20 }, lever: { fact: "teachersLatest", step: 1 }, unit: "teacher" },
  FULLTIME_VS_SANCTIONED_PCT: { inputs: ["fullTimeTeachers", "sanctionedPosts"], compute: (f) => pct(f.fullTimeTeachers!, f.sanctionedPosts!), scale: { type: "percent", benchmark: 100 }, lever: { fact: "fullTimeTeachers", step: 1 }, unit: "teacher" },
  PHD_NET_PCT: { inputs: ["phdNetTeachers", "fullTimeTeachers"], compute: (f) => pct(f.phdNetTeachers!, f.fullTimeTeachers!), scale: { type: "percent", benchmark: 75 }, lever: { fact: "phdNetTeachers", step: 1 }, unit: "teacher", whole: { parts: ["phdNetTeachers"], of: "fullTimeTeachers" } },
  PHD_PCT: { inputs: ["doctoratesOnce", "teachersOnce"], compute: (f) => pct(f.doctoratesOnce!, f.teachersOnce!), scale: { type: "percent", benchmark: 75 }, lever: { fact: "doctoratesOnce", step: 1 }, unit: "teacher", whole: { parts: ["doctoratesOnce"], of: "teachersOnce" } },
  TEACHERS_STAYED_PCT: { inputs: ["teachersStayed", "teachersFirstYear"], compute: (f) => pct(f.teachersStayed!, f.teachersFirstYear!), scale: { type: "percent", benchmark: 100 }, lever: { fact: "teachersStayed", step: 1 }, unit: "teacher", whole: { parts: ["teachersStayed"], of: "teachersFirstYear" } },
  TEACHING_EXPERIENCE: { inputs: ["experienceTotalYears", "teachersLatest"], compute: (f) => per(f.experienceTotalYears!, f.teachersLatest!), scale: { type: "count", benchmark: 15 }, lever: { fact: "experienceTotalYears", step: 1 }, unit: "year" },
} satisfies Formulas;

/** The mentors (mentors.ts). */
const MENTORS_FORMULAS = {
  MENTOR_RATIO: { inputs: ["studentsLatest", "mentors"], compute: (f) => per(f.studentsLatest!, f.mentors!), scale: { type: "lowBetter", benchmark: 20 }, lever: { fact: "mentors", step: 1 }, unit: "mentor" },
} satisfies Formulas;

/** The research register (research.ts). */
const RESEARCH_FORMULAS = {
  TEACHER_AWARDS_PCT: { inputs: ["teachersAwarded", "fullTimeTeachers"], compute: (f) => pct(f.teachersAwarded!, f.fullTimeTeachers!), scale: { type: "percent", benchmark: 50 }, lever: { fact: "teachersAwarded", step: 1 }, unit: "teacher", whole: { parts: ["teachersAwarded"], of: "fullTimeTeachers" } },
  SEED_MONEY: { inputs: ["seedLakhs"], compute: (f) => f.seedLakhs!, scale: { type: "count", benchmark: 10 }, lever: { fact: "seedLakhs", step: 1 }, unit: "lakh" },
  RESEARCH_GRANTS: { inputs: ["grantLakhs"], compute: (f) => f.grantLakhs!, scale: { type: "count", benchmark: 50 }, lever: { fact: "grantLakhs", step: 1 }, unit: "lakh" },
  PAPERS_PER_TEACHER: { inputs: ["papers", "fullTimeTeachers"], compute: (f) => per(f.papers!, f.fullTimeTeachers!), scale: { type: "count", benchmark: 1 }, lever: { fact: "papers", step: 1 }, unit: "paper" },
  BOOKS_PER_TEACHER: { inputs: ["books", "fullTimeTeachers"], compute: (f) => per(f.books!, f.fullTimeTeachers!), scale: { type: "count", benchmark: 1 }, lever: { fact: "books", step: 1 }, unit: "book" },
  // The manuals of 2023 count each teacher of the period once here ("without repeat count"), and seed money from one lakh to a teacher.
  SEED_GRANTS: { inputs: ["seedGrantLakhs"], compute: (f) => f.seedGrantLakhs!, scale: { type: "count", benchmark: 10 }, lever: { fact: "seedGrantLakhs", step: 1 }, unit: "lakh" },
  PAPERS_PER_TEACHER_ONCE: { inputs: ["papers", "teachersOnce"], compute: (f) => per(f.papers!, f.teachersOnce!), scale: { type: "count", benchmark: 1 }, lever: { fact: "papers", step: 1 }, unit: "paper" },
  BOOKS_PER_TEACHER_ONCE: { inputs: ["books", "teachersOnce"], compute: (f) => per(f.books!, f.teachersOnce!), scale: { type: "count", benchmark: 1 }, lever: { fact: "books", step: 1 }, unit: "book" },
  BOOK_CHAPTERS_PER_TEACHER: { inputs: ["bookChapters", "teachersOnce"], compute: (f) => per(f.bookChapters!, f.teachersOnce!), scale: { type: "count", benchmark: 1 }, lever: { fact: "bookChapters", step: 1 }, unit: "book" },
  CONSULTANCY_REVENUE: { inputs: ["consultancyLakhs"], compute: (f) => f.consultancyLakhs!, scale: { type: "count", benchmark: 10 }, lever: { fact: "consultancyLakhs", step: 1 }, unit: "lakh" },
  MOUS: { inputs: ["mous"], compute: (f) => f.mous!, scale: { type: "count", benchmark: 10 }, lever: { fact: "mous", step: 1 }, unit: "mou" },
  TEACHER_SUPPORT_PCT: { inputs: ["teachersSupported", "fullTimeTeachers"], compute: (f) => pct(f.teachersSupported!, f.fullTimeTeachers!), scale: { type: "percent", benchmark: 50 }, lever: { fact: "teachersSupported", step: 1 }, unit: "teacher", whole: { parts: ["teachersSupported"], of: "fullTimeTeachers" } },
} satisfies Formulas;

/** The activity register (activities.ts). */
const ACTIVITIES_FORMULAS = {
  VALUE_ADDED_COURSES: { inputs: ["valueAddedCourses"], compute: (f) => f.valueAddedCourses!, scale: { type: "count", benchmark: 20 }, lever: { fact: "valueAddedCourses", step: 1 }, unit: "course" },
  VALUE_ADDED_ENROLMENT_PCT: { inputs: ["valueAddedParticipants", "studentYears"], compute: (f) => share(f.valueAddedParticipants!, f.studentYears!), scale: { type: "percent", benchmark: 50 }, lever: { fact: "valueAddedParticipants", step: 1 }, unit: "student" },
  IPR_WORKSHOPS: { inputs: ["iprWorkshops"], compute: (f) => f.iprWorkshops!, scale: { type: "count", benchmark: 10 }, lever: { fact: "iprWorkshops", step: 1 }, unit: "workshop" },
  EXTENSION_AWARDS: { inputs: ["extensionAwards"], compute: (f) => f.extensionAwards!, scale: { type: "count", benchmark: 5 }, lever: { fact: "extensionAwards", step: 1 }, unit: "award" },
  EXTENSION_PROGRAMMES: { inputs: ["extensionProgrammes"], compute: (f) => f.extensionProgrammes!, scale: { type: "count", benchmark: 50 }, lever: { fact: "extensionProgrammes", step: 1 }, unit: "programme" },
  EXTENSION_STUDENT_PCT: { inputs: ["extensionParticipants", "studentYears"], compute: (f) => share(f.extensionParticipants!, f.studentYears!), scale: { type: "percent", benchmark: 50 }, lever: { fact: "extensionParticipants", step: 1 }, unit: "student" },
  COLLABORATIONS: { inputs: ["collaborations"], compute: (f) => f.collaborations!, scale: { type: "count", benchmark: 20 }, lever: { fact: "collaborations", step: 1 }, unit: "activity" },
  CAPACITY_BUILDING: { inputs: ["capacityThemes"], compute: (f) => f.capacityThemes!, scale: { type: "options" }, lever: { fact: "capacityThemes", step: 1 }, unit: "skill" },
  CAREER_GUIDANCE_PCT: { inputs: ["careerGuidanceParticipants", "studentYears"], compute: (f) => share(f.careerGuidanceParticipants!, f.studentYears!), scale: { type: "percent", benchmark: 50 }, lever: { fact: "careerGuidanceParticipants", step: 1 }, unit: "student" },
  COMPETITIVE_EXAMS_PCT: { inputs: ["competitiveQualified", "outgoing"], compute: (f) => share(f.competitiveQualified!, f.outgoing!), scale: { type: "percent", benchmark: 20 }, lever: { fact: "competitiveQualified", step: 1 }, unit: "student" },
  STUDENT_AWARDS: { inputs: ["studentAwards"], compute: (f) => f.studentAwards!, scale: { type: "count", benchmark: 20 }, lever: { fact: "studentAwards", step: 1 }, unit: "award" },
  EVENTS_PER_YEAR: { inputs: ["sportsCulturalEvents", "windowYears"], compute: (f) => per(f.sportsCulturalEvents!, f.windowYears!), scale: { type: "count", benchmark: 10 }, lever: { fact: "sportsCulturalEvents", step: 1 }, unit: "event" },
  // Affiliated colleges, 2023: of the students who passed and were neither placed nor went on to study further.
  EXAMS_OF_THE_REST_PCT: { inputs: ["competitiveQualified", "outgoingPassed", "placed", "higherStudies"], compute: (f) => share(f.competitiveQualified!, f.outgoingPassed! - f.placed! - f.higherStudies!), scale: { type: "percent", benchmark: 20 }, lever: { fact: "competitiveQualified", step: 1 }, unit: "student" },
  WORKSHOPS_HELD: { inputs: ["workshops"], compute: (f) => f.workshops!, scale: { type: "count", benchmark: 40 }, lever: { fact: "workshops", step: 1 }, unit: "workshop" },
  // Sports and cultural events are the two of the manual's four kinds the register tells apart.
  EVENT_KINDS: { inputs: ["eventKinds"], compute: (f) => f.eventKinds!, scale: { type: "options" }, lever: { fact: "eventKinds", step: 1, most: 2 }, unit: "option" },
  TEACHERS_IN_FDP_PCT: { inputs: ["teachersInFdp", "fullTimeTeachers"], compute: (f) => pct(f.teachersInFdp!, f.fullTimeTeachers!), scale: { type: "percent", benchmark: 50 }, lever: { fact: "teachersInFdp", step: 1 }, unit: "teacher", whole: { parts: ["teachersInFdp"], of: "fullTimeTeachers" } },
  FDP_PCT: { inputs: ["staffInFdp", "staffTotal"], compute: (f) => pct(f.staffInFdp!, f.staffTotal!), scale: { type: "percent", benchmark: 50 }, lever: { fact: "staffInFdp", step: 1 }, unit: "person", whole: { parts: ["staffInFdp"], of: "staffTotal" } },
} satisfies Formulas;

/** The committees and the grievances (committees.ts). */
const COMMITTEES_FORMULAS = {
  GRIEVANCE_MECHANISM: { inputs: ["grievanceOptions"], compute: (f) => f.grievanceOptions!, scale: { type: "options" }, lever: { fact: "grievanceOptions", step: 1 }, unit: "option" },
} satisfies Formulas;

/** The surveys (surveys.ts). */
const SURVEYS_FORMULAS = {
  FEEDBACK_STAKEHOLDERS: { inputs: ["feedbackStakeholders"], compute: (f) => f.feedbackStakeholders!, scale: { type: "options" }, lever: { fact: "feedbackStakeholders", step: 1 }, unit: "stakeholder" },
  FEEDBACK_PROCESS: { inputs: ["feedbackProcess"], compute: (f) => f.feedbackProcess!, scale: { type: "options" }, lever: { fact: "feedbackProcess", step: 1 }, unit: "step" },
  SSS: { inputs: ["sssMean"], compute: (f) => f.sssMean!, scale: { type: "direct" }, lever: { fact: "sssMean", step: 0.1 }, unit: "tenth" },
} satisfies Formulas;

/** The quality cell, the audits and e-governance (governance.ts). */
const GOVERNANCE_FORMULAS = {
  EGOVERNANCE: { inputs: ["egovOptions"], compute: (f) => f.egovOptions!, scale: { type: "options" }, lever: { fact: "egovOptions", step: 1 }, unit: "area" },
  QA_INITIATIVES: { inputs: ["qaOptions"], compute: (f) => f.qaOptions!, scale: { type: "options" }, lever: { fact: "qaOptions", step: 1 }, unit: "option" },
  // Four of the six the autonomous manual of 2023 lists: a conference and an orientation on quality are not told apart here.
  QUALITY_INITIATIVES: { inputs: ["qualityOptions"], compute: (f) => f.qualityOptions!, scale: { type: "options" }, lever: { fact: "qualityOptions", step: 1, most: 4 }, unit: "option" },
  QUALITY_AUDITS: { inputs: ["auditOptions"], compute: (f) => f.auditOptions!, scale: { type: "options" }, lever: { fact: "auditOptions", step: 1, most: 2 }, unit: "audit" },
} satisfies Formulas;

/** The programmes and their courses (courses.ts). */
const COURSES_FORMULAS = {
  SYLLABUS_REVISION_PCT: { inputs: ["programmesRevised", "programmes"], compute: (f) => pct(f.programmesRevised!, f.programmes!), scale: { type: "percent", benchmark: 100 }, lever: { fact: "programmesRevised", step: 1 }, unit: "programme", whole: { parts: ["programmesRevised"], of: "programmes" } },
  EMPLOYABILITY_COURSES_PCT: { inputs: ["employabilityCourses", "totalCourses"], compute: (f) => pct(f.employabilityCourses!, f.totalCourses!), scale: { type: "percent", benchmark: 100 }, lever: { fact: "employabilityCourses", step: 1 }, unit: "course", whole: { parts: ["employabilityCourses"], of: "totalCourses" } },
  NEW_COURSES_PCT: { inputs: ["newCourses", "totalCourses"], compute: (f) => pct(f.newCourses!, f.totalCourses!), scale: { type: "percent", benchmark: 50 }, lever: { fact: "newCourses", step: 1 }, unit: "course", whole: { parts: ["newCourses"], of: "totalCourses" } },
  CBCS_PCT: { inputs: ["cbcsProgrammes", "programmes"], compute: (f) => pct(f.cbcsProgrammes!, f.programmes!), scale: { type: "percent", benchmark: 100 }, lever: { fact: "cbcsProgrammes", step: 1 }, unit: "programme", whole: { parts: ["cbcsProgrammes"], of: "programmes" } },
} satisfies Formulas;

/** The seats and the admissions (seats.ts). */
const SEATS_FORMULAS = {
  ENROLMENT_PCT: { inputs: ["admitted", "sanctionedSeats"], compute: (f) => pct(f.admitted!, f.sanctionedSeats!), scale: { type: "percent", benchmark: 100 }, lever: { fact: "admitted", step: 1 }, unit: "student" },
  RESERVED_SEATS_PCT: { inputs: ["reservedAdmitted", "reservedEarmarked"], compute: (f) => pct(f.reservedAdmitted!, f.reservedEarmarked!), scale: { type: "percent", benchmark: 100 }, lever: { fact: "reservedAdmitted", step: 1 }, unit: "student", whole: { parts: ["reservedAdmitted"], of: "reservedEarmarked" } },
} satisfies Formulas;

/** The project work (projects.ts). */
const PROJECTS_FORMULAS = {
  PROJECT_PROGRAMMES_PCT: { inputs: ["projectProgrammes", "programmes"], compute: (f) => pct(f.projectProgrammes!, f.programmes!), scale: { type: "percent", benchmark: 100 }, lever: { fact: "projectProgrammes", step: 1 }, unit: "programme", whole: { parts: ["projectProgrammes"], of: "programmes" } },
  PROJECT_WORK_PCT: { inputs: ["projectStudents", "studentsLatest"], compute: (f) => share(f.projectStudents!, f.studentsLatest!), scale: { type: "percent", benchmark: 100 }, lever: { fact: "projectStudents", step: 1 }, unit: "student" },
} satisfies Formulas;

/** The examinations (exams.ts). */
const EXAMS_FORMULAS = {
  RESULT_DAYS: { inputs: ["resultDaysAvg"], compute: (f) => f.resultDaysAvg!, scale: { type: "lowBetter", benchmark: 30, zeroBest: true }, lever: { fact: "resultDaysAvg", step: -1 }, unit: "day" },
  EVAL_GRIEVANCE_PCT: { inputs: ["evalGrievances", "examAppeared"], compute: (f) => pct(f.evalGrievances!, f.examAppeared!), scale: { type: "linearLow", zeroAt: 10 }, lever: { fact: "evalGrievances", step: -1 }, unit: "complaint" },
  PASS_PCT: { inputs: ["passed", "appeared"], compute: (f) => pct(f.passed!, f.appeared!), scale: { type: "percent", benchmark: 100 }, lever: { fact: "passed", step: 1 }, unit: "student", whole: { parts: ["passed"], of: "appeared" } },
} satisfies Formulas;

/** The placements (placement.ts). */
const PLACEMENT_FORMULAS = {
  PROGRESSION_PCT: { inputs: ["placed", "higherStudies", "outgoing"], extra: ["outgoingPassed"], compute: (f) => share(f.placed! + f.higherStudies!, f.outgoingPassed ?? f.outgoing!), scale: { type: "percent", benchmark: 75 }, lever: { fact: "placed", step: 1 }, unit: "student", whole: { parts: ["placed", "higherStudies"], of: "outgoing" } },
} satisfies Formulas;

/** The scholarships (aid.ts). */
const AID_FORMULAS = {
  SCHOLARSHIP_PCT: { inputs: ["scholarshipBeneficiaries", "studentYears"], compute: (f) => share(f.scholarshipBeneficiaries!, f.studentYears!), scale: { type: "percent", benchmark: 50 }, lever: { fact: "scholarshipBeneficiaries", step: 1 }, unit: "student" },
} satisfies Formulas;

/** The campus and what is spent on it (campus.ts). */
const CAMPUS_FORMULAS = {
  INFRA_EXPENDITURE_PCT: { inputs: ["infraLakhs", "nonSalaryLakhs"], compute: (f) => pct(f.infraLakhs!, f.nonSalaryLakhs!), scale: { type: "percent", benchmark: 50 }, lever: { fact: "infraLakhs", step: 1 }, unit: "lakh", whole: { parts: ["infraLakhs"], of: "nonSalaryLakhs" } },
  STUDENT_COMPUTER_RATIO: { inputs: ["studentsLatest", "computers"], compute: (f) => per(f.studentsLatest!, f.computers!), scale: { type: "lowBetter", benchmark: 20 }, lever: { fact: "computers", step: 1 }, unit: "computer" },
  BANDWIDTH: { inputs: ["bandwidthMbps"], compute: (f) => f.bandwidthMbps!, scale: { type: "bands", bands: [[50, 4], [35, 3], [20, 2], [5, 1]] }, lever: { fact: "bandwidthMbps", step: 1 }, unit: "mbps" },
  MAINTENANCE_EXPENDITURE_PCT: { inputs: ["maintenanceLakhs", "nonSalaryLakhs"], compute: (f) => pct(f.maintenanceLakhs!, f.nonSalaryLakhs!), scale: { type: "percent", benchmark: 30 }, lever: { fact: "maintenanceLakhs", step: 1 }, unit: "lakh", whole: { parts: ["maintenanceLakhs"], of: "nonSalaryLakhs" } },
} satisfies Formulas;

/** The college's own answers (entered.ts). */
const ENTERED_FORMULAS = {
  GREEN_FACILITIES: { inputs: ["greenOptions"], compute: (f) => f.greenOptions!, scale: { type: "options" }, lever: { fact: "greenOptions", step: 1 }, unit: "option" },
  ENERGY_FACILITIES: { inputs: ["energyFacilities"], compute: (f) => f.energyFacilities!, scale: { type: "options" }, lever: { fact: "energyFacilities", step: 1 }, unit: "option" },
  WATER_FACILITIES: { inputs: ["waterFacilities"], compute: (f) => f.waterFacilities!, scale: { type: "options" }, lever: { fact: "waterFacilities", step: 1 }, unit: "option" },
} satisfies Formulas;

export const FORMULAS: Record<NaacFormulaId, FormulaSpec> = {
  ...PEOPLE_FORMULAS,
  ...MENTORS_FORMULAS,
  ...RESEARCH_FORMULAS,
  ...ACTIVITIES_FORMULAS,
  ...COMMITTEES_FORMULAS,
  ...SURVEYS_FORMULAS,
  ...GOVERNANCE_FORMULAS,
  ...COURSES_FORMULAS,
  ...SEATS_FORMULAS,
  ...PROJECTS_FORMULAS,
  ...EXAMS_FORMULAS,
  ...PLACEMENT_FORMULAS,
  ...AID_FORMULAS,
  ...CAMPUS_FORMULAS,
  ...ENTERED_FORMULAS,
};

/** The scale a formula is read on: the manual's own where NAAC_SCALES gives one for that metric list, else the platform's. */
export function scaleOf(formula: NaacFormulaId, framework?: NaacListCode): Scale {
  return (framework && NAAC_SCALES[framework]?.[formula]) ?? FORMULAS[formula].scale;
}

/**
 * The percentages of two figures whose numerator may honestly pass its
 * denominator, and so declare no `whole` (a test holds that every percentage
 * of two or more figures has one or the other).
 */
export const MAY_EXCEED: Partial<Record<NaacFormulaId, true>> = {
  // Participants are counted by head across courses; share() caps the value at 100 %.
  VALUE_ADDED_ENROLMENT_PCT: true,
  // Students in projects are counted by head across projects; share() caps the value at 100 %.
  PROJECT_WORK_PCT: true,
  // Students put on the roll from a list pass no seat check. The principal's extra seats are not in the figure.
  ENROLMENT_PCT: true,
  // A college may employ teachers beyond its sanctioned posts.
  FULLTIME_VS_SANCTIONED_PCT: true,
  // Participants are counted by head across programmes; share() caps the value at 100 %.
  EXTENSION_STUDENT_PCT: true,
  // Beneficiaries are counted per student per year over the student-years; share() caps the value at 100 %.
  SCHOLARSHIP_PCT: true,
  // Participants are counted by head across sessions; share() caps the value at 100 %.
  CAREER_GUIDANCE_PCT: true,
  // Qualifiers are counted by head across examinations; share() caps the value at 100 %.
  COMPETITIVE_EXAMS_PCT: true,
  EXAMS_OF_THE_REST_PCT: true,
};

/** What a share cut to 100 came to before the cut, in per cent; null where nothing was cut. A page that shows the 100 says so. */
export function shareBeforeCut(formula: NaacFormulaId, facts: Facts): number | null {
  const [heads, all, ...more] = FORMULAS[formula].inputs;
  if (!MAY_EXCEED[formula] || more.length || evaluate(formula, facts).value !== 100) return null;
  const raw = pct(facts[heads!] ?? 0, facts[all!] ?? 0);
  return raw !== null && raw > 100 ? round2(raw) : null;
}

/** NIRF's figures that are parts of a whole: the three experience fractions of one, placed and higher-studies shares of a hundred. */
export const NIRF_WHOLES: readonly { metric: string; parts: readonly (keyof NirfFacts)[]; of: number }[] = [
  { metric: "FQE", parts: ["f1", "f2", "f3"], of: 1 },
  { metric: "GPH", parts: ["placedPct", "higherPct"], of: 100 },
];

const clamp4 = (x: number) => Math.max(0, Math.min(4, x));
/** Two decimals, as NAAC prints a CGPA. */
export const round2 = (x: number) => Math.round(x * 100) / 100;

const inStep = (s: NaacStep, value: number) => (s.from === undefined || value >= s.from) && (s.over === undefined || value > s.over) && (s.to === undefined || value <= s.to) && (s.under === undefined || value < s.under);

/** The score of a value; null only where the scale's own steps leave the value out. */
export function scoreOf(scale: Scale, value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return 0;
  switch (scale.type) {
    case "percent":
    case "count":
      return clamp4((value / scale.benchmark) * 4);
    case "lowBetter":
      return value <= 0 ? (scale.zeroBest ? 4 : 0) : clamp4((4 * scale.benchmark) / value);
    case "linearLow":
      return clamp4(4 * (1 - value / scale.zeroAt));
    case "options":
      return clamp4(Math.floor(value));
    case "bands":
      for (const [min, s] of scale.bands) if (value >= min) return s;
      return 0;
    case "steps":
      return scale.steps.find((s) => inStep(s, value))?.score ?? null;
    case "direct":
      return clamp4(value);
  }
}

/** Where a scale leaves a value out, the lesser of the two scores beside it; else the value's own. For counting steps upward, never for a score. */
export function atLeastScore(scale: Scale, value: number | null): number {
  const own = scoreOf(scale, value);
  if (own !== null || scale.type !== "steps" || value === null) return own ?? 0;
  const below = scale.steps.filter((s) => (s.to ?? s.under ?? Infinity) <= value).sort((a, b) => (b.to ?? b.under!) - (a.to ?? a.under!))[0];
  const above = scale.steps.filter((s) => (s.from ?? s.over ?? -Infinity) >= value).sort((a, b) => (a.from ?? a.over!) - (b.from ?? b.over!))[0];
  return Math.min(below?.score ?? 4, above?.score ?? 4);
}

/** What stands on the sheet for one score of a banded scale, "≥ 60, < 80"; empty for a scale without bands. */
export function bandText(scale: Scale, score: number): string {
  if (scale.type === "steps") {
    const s = scale.steps.find((x) => x.score === score);
    return s ? [s.from === undefined ? "" : `≥ ${s.from}`, s.over === undefined ? "" : `> ${s.over}`, s.to === undefined ? "" : `≤ ${s.to}`, s.under === undefined ? "" : `< ${s.under}`].filter(Boolean).join(", ") : "";
  }
  if (scale.type !== "bands") return "";
  const from = scale.bands.find(([, s]) => s === score)?.[0];
  const under = scale.bands.find(([, s]) => s === score + 1)?.[0];
  return [from === undefined ? "" : `≥ ${from}`, under === undefined ? "" : `< ${under}`].filter(Boolean).join(", ");
}

/** A figure just beside an edge keeps as many decimals as show it in the band it is in: 2.9967 is 2.997, where "3" beside the score under 3 reads as a mistake. */
function shownInItsBand(scale: Scale, two: number, read: number): number {
  const score = scoreOf(scale, read);
  let shown = two;
  for (let places = 3; places <= 9 && scoreOf(scale, shown) !== score; places += 1) shown = Math.round(read * 10 ** places) / 10 ** places;
  return shown;
}

/** `score` is null only on a list of 2023: the records give no figure (`value` null too), or the council's sheet does not say its band. */
export type Evaluation = { value: number | null; score: number | null; missing: string[] };

/** Figures and scenarios stored before 22 December 2026 hold one number of teachers, for the window and its latest year alike. */
export function withTeachersLatest(facts: Facts): Facts {
  return facts.teachersLatest === undefined && facts.fullTimeTeachers !== undefined ? { ...facts, teachersLatest: facts.fullTimeTeachers } : facts;
}

/** One quantitative metric over the facts: null facts are named in `missing`, and there is then no score to give: 0 on an older list, null on one of 2023. `framework`: the metric list whose scale it is read on. */
export function evaluate(formula: NaacFormulaId, given: Facts, framework?: NaacListCode): Evaluation {
  const facts = withTeachersLatest(given);
  const spec = FORMULAS[formula];
  const missing = spec.inputs.filter((k) => facts[k] === null || facts[k] === undefined);
  const none = framework && NAAC_FRAMEWORKS[framework].edition ? null : 0;
  if (missing.length) return { value: null, score: none, missing };
  const raw = spec.compute(facts as Record<string, number>);
  const two = raw === null || !Number.isFinite(raw) ? null : Math.round(raw * 100) / 100;
  const scale = scaleOf(formula, framework);
  // A band is read from the figure as computed; two decimals are for showing it. Nine take off only what the division left, so that 7 of 20 is 35 per cent.
  const read = two !== null && (scale.type === "bands" || scale.type === "steps") ? Math.round(raw! * 1e9) / 1e9 : two;
  const value = two ? shownInItsBand(scale, two, read!) : two;
  const score = value === null ? none : scoreOf(scale, read);
  return { value, score: score === null ? null : round2(score), missing: value === null ? [...spec.inputs.filter((k) => facts[k] === 0)] : [] };
}

/** Whether a figure above 0 is shown as 0, two decimals being too few for it. */
export function shownAsNone(formula: NaacFormulaId, facts: Facts): boolean {
  if (evaluate(formula, facts).value !== 0) return false;
  return (FORMULAS[formula].compute(withTeachersLatest(facts) as Record<string, number>) ?? 0) > 0;
}

/** The CGPA one more unit of the metric's lever would add (0 when the lever is missing or the metric is at 4). */
export function gainPerUnit(metric: NaacMetric, facts: Facts, current: number | null, totalWeight: number, framework?: NaacListCode): number {
  if (totalWeight <= 0) return 0;
  if (metric.kind === "QL") return round4((Math.min(1, 4 - (current ?? 0)) * metric.weight) / totalWeight);
  if (!metric.formula) return 0;
  const spec = FORMULAS[metric.formula];
  const lever = facts[spec.lever.fact];
  if (lever === null || lever === undefined || lever >= (spec.lever.most ?? Infinity)) return 0;
  const before = evaluate(metric.formula, facts, framework).score;
  const after = evaluate(metric.formula, { ...facts, [spec.lever.fact]: Math.max(0, lever + spec.lever.step) }, framework).score;
  if (before === null || after === null) return 0;
  return round4(((after - before) * metric.weight) / totalWeight);
}
const round4 = (x: number) => Math.round(x * 10000) / 10000;

export const totalWeight = (fw: Pick<NaacFramework, "metrics">) => fw.metrics.reduce((a, m) => a + m.weight, 0);

/** Whether a metric's figure stands and the council's sheet does not say its band: it has no score, as opposed to one not given yet. */
export const leftOutBySheet = (m: Pick<NaacMetric, "kind">, value: number | null, score: number | null) => m.kind === "QN" && value !== null && score === null;

/** The list without the metrics that can have no score: those `without` one, and those named (`leftOutBySheet`). They stand in neither sum of the CGPA. */
export function countedIn(fw: NaacFramework, leftOut: ReadonlySet<string> = new Set()): NaacFramework {
  return { ...fw, metrics: fw.metrics.filter((m) => !m.without && !leftOut.has(m.code)) };
}

/** Σ(score × weight) ÷ Σ(weight); an unscored metric is 0. */
export function cgpaOf(fw: Pick<NaacFramework, "metrics">, scores: Map<string, number | null>): number {
  const total = totalWeight(fw);
  if (total <= 0) return 0;
  return round2(fw.metrics.reduce((a, m) => a + (scores.get(m.code) ?? 0) * m.weight, 0) / total);
}

/** A weighted mean of the metrics given (a KI's or a criterion's score on 0–4). */
export function weightedScore(metrics: Pick<NaacMetric, "code" | "weight">[], scores: Map<string, number | null>): number {
  const w = metrics.reduce((a, m) => a + m.weight, 0);
  return w > 0 ? round2(metrics.reduce((a, m) => a + (scores.get(m.code) ?? 0) * m.weight, 0) / w) : 0;
}

export function gradeOf(cgpa: number): string {
  return NAAC_BANDS.find((b) => cgpa >= b.min)?.grade ?? "D";
}

/** The band above, and how far the CGPA is from it; null at A++. */
export function nextBand(cgpa: number): { grade: string; min: number; distance: number } | null {
  const above = [...NAAC_BANDS].reverse().find((b) => b.min > cgpa);
  return above ? { grade: above.grade, min: above.min, distance: round2(above.min - cgpa) } : null;
}

/** The ten metrics where one unit of effort adds the most CGPA. */
export function cheapest<T extends { code: string; gainPerUnit: number }>(rows: T[], n = 10): T[] {
  return rows.filter((r) => r.gainPerUnit > 0).sort((a, b) => b.gainPerUnit - a.gainPerUnit || a.code.localeCompare(b.code)).slice(0, n);
}

/* -------------------------------------------------------------------------- */
/* Grievance time limit                                                        */
/* -------------------------------------------------------------------------- */

/** `days` working days after `fromKey` (a date key), Monday to Saturday; Sunday is skipped. */
export function addWorkingDays(fromKey: string, days: number, calendar: WorkingCalendar = {}): string {
  // THE COLLEGE'S OWN CALENDAR (G4-17, risks batch 5 Oct 2026; 08's recommended option): a working day is one of the
  // school's teaching days (School.teachingDays, 0 Sunday … 6 Saturday) that no closing holiday covers. Without a
  // calendar, Monday to Saturday as before. A week with no teaching day at all is read as the default, never as none.
  const teaching = calendar.teachingDays?.length ? calendar.teachingDays : [1, 2, 3, 4, 5, 6];
  const closed = calendar.closed ?? new Set<string>();
  const [y, m, d] = fromKey.split("-").map(Number) as [number, number, number];
  const at = new Date(Date.UTC(y, m - 1, d));
  let left = days;
  // Ten years of days at most: a calendar closed for longer is a mistake, not a due date.
  for (let guard = 0; left > 0 && guard < 3660; guard++) {
    at.setUTCDate(at.getUTCDate() + 1);
    if (teaching.includes(at.getUTCDay()) && !closed.has(at.toISOString().slice(0, 10))) left -= 1;
  }
  return at.toISOString().slice(0, 10);
}

/** A school's working week and its closed days (holiday keys YYYY-MM-DD), for `addWorkingDays`. */
export type WorkingCalendar = { teachingDays?: readonly number[]; closed?: ReadonlySet<string> };

/**
 * THE BENCHMARK LIST A COORDINATOR SIGNS (G4-15, risks batch 5 Oct 2026). The platform's NAAC benchmarks (each
 * quantitative formula's scale and benchmark above), the bands of NAAC's own sheets and the NIRF band minimums (contracts
 * NIRF_BANDS) are what the figures are read against, so every figure built on them is "provisional" until the college's
 * IQAC coordinator signs the list. The list's version is a hash of exactly those numbers and of the metric list the
 * college is read by: change one and the signature lapses, and the figures read provisional again until the list is
 * signed anew. FNV-1a, pure, so the browser bundle that ships this file needs no crypto.
 */
export function benchmarkList(framework?: NaacListCode): { naac: { formula: string; type: string; benchmark: number }[]; nirfBands: { code: string; min: number }[]; list?: string; bands?: { code: string; text: string; bands: string[] }[] } {
  // The formulas only the lists of 2023 ask for are never read on the platform's own scale, so no benchmark of theirs is shown.
  const naac = [...NAAC_FORMULA_IDS].sort().map((formula) => {
    const scale = FORMULAS[formula].scale as { type: string; benchmark?: number; zeroAt?: number };
    return { formula, type: scale.type, benchmark: scale.benchmark ?? scale.zeroAt ?? 0 };
  });
  const own = framework && NAAC_FRAMEWORKS[framework].edition ? framework : null;
  const bands = own ? NAAC_FRAMEWORKS[own].metrics.flatMap((m) => {
    const scale = m.formula ? NAAC_SCALES[own]?.[m.formula] : undefined;
    return scale ? [{ code: m.code, text: m.text, bands: [4, 3, 2, 1, 0].map((s) => bandText(scale, s)) }] : [];
  }) : [];
  return { naac, nirfBands: NIRF_BANDS.map((b) => ({ code: b.code, min: b.min })), ...(own ? { list: own, bands } : {}) };
}

export function benchmarkListVersion(framework?: NaacListCode): string {
  const text = JSON.stringify([benchmarkList(framework), NAAC_SCALES]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/* -------------------------------------------------------------------------- */
/* Surveys                                                                     */
/* -------------------------------------------------------------------------- */

/** On SurveyResponse.source: an exit survey's answer from a student who was not in the last year. Kept, and counted nowhere. */
export const NOT_LAST_YEAR = "NOT_LAST_YEAR";
/** The answers of a survey that count, as a filter on its responses. */
export const COUNTED_ANSWERS = { OR: [{ source: null }, { source: { not: NOT_LAST_YEAR } }] };

/** Below this many responses a survey's aggregates are not shown to anyone but the desk's count, so no answer can be traced to a person. */
export const SURVEY_MIN_RESPONSES = 5;

export function aggregate(questions: readonly string[], answers: Record<string, number>[]): { code: string; mean: number | null; counts: number[] }[] {
  return questions.map((code) => {
    const counts = [0, 0, 0, 0, 0];
    let sum = 0;
    let n = 0;
    for (const a of answers) {
      const v = a[code];
      if (typeof v !== "number" || v < 0 || v > 4) continue;
      counts[4 - v]! += 1;
      sum += v;
      n += 1;
    }
    return { code, mean: n ? round2(sum / n) : null, counts };
  });
}

/** The mean of every answer of every response, 0–4. */
export function overallMean(answers: Record<string, number>[]): number | null {
  const all = answers.flatMap((a) => Object.values(a).filter((v): v is number => typeof v === "number" && v >= 0 && v <= 4));
  return all.length ? round2(all.reduce((a, b) => a + b, 0) / all.length) : null;
}

/* -------------------------------------------------------------------------- */
/* NIRF (the sub-parameters whose formulas NIRF publishes)                      */
/* -------------------------------------------------------------------------- */

export type NirfFacts = {
  /** F and N: full-time faculty with a PhD or master's, and the sanctioned seats of every year of study. */
  faculty: number | null;
  intake: number | null;
  /** FRA: % of faculty with a PhD; F1–F3: fractions by experience (≤ 8, 8–15, > 15 years). */
  phdPct: number | null;
  f1: number | null;
  f2: number | null;
  f3: number | null;
  /** Np, Nhs: % of graduates placed and gone to higher studies; Ng: % of an admitted batch passing in the stated time, averaged over three years. */
  placedPct: number | null;
  higherPct: number | null;
  passInTimePct: number | null;
  /** NWS, NWF: % women students and faculty. */
  womenStudentsPct: number | null;
  womenFacultyPct: number | null;
};

/** The marks NIRF's published formulas give (NIRF 2025, Colleges, and no other category's); null where a fact is missing. */
export function nirfSubs(f: NirfFacts): Record<"FSR" | "FQE" | "GPH" | "GUE" | "WD", number | null> {
  const fsr = f.faculty !== null && f.intake ? (f.faculty / f.intake < 1 / 70 ? 0 : Math.min(30, 30 * 20 * (f.faculty / f.intake))) : null;
  const fq = f.phdPct !== null ? 10 * Math.min(f.phdPct, 75) / 75 : null;
  const fe = f.f1 !== null && f.f2 !== null && f.f3 !== null ? 3 * Math.min(3 * f.f1, 1) + 3 * Math.min(3 * f.f2, 1) + 4 * Math.min(3 * f.f3, 1) : null;
  const fqe = fq !== null && fe !== null ? fq + fe : null;
  const gph = f.placedPct !== null && f.higherPct !== null ? Math.min(40, 40 * (f.placedPct / 100 + f.higherPct / 100)) : null;
  const gue = f.passInTimePct !== null ? 40 * Math.min(f.passInTimePct / 80, 1) : null;
  const wd = f.womenStudentsPct !== null && f.womenFacultyPct !== null ? 15 * Math.min(f.womenStudentsPct / 50, 1) + 15 * Math.min(f.womenFacultyPct / 20, 1) : null;
  const r = (x: number | null) => (x === null ? null : round2(x));
  return { FSR: r(fsr), FQE: r(fqe), GPH: r(gph), GUE: r(gue), WD: r(wd) };
}
