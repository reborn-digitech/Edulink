import { z } from "zod";
import { isRealDateKey } from "./calendar-keys";

/**
 * THE ENGINEERING ACCREDITATION REPORT IN THE BOARD'S TWO PRESENT FORMATS (23 December 2026): every item with its
 * number, its words and its marks, the numbers its sums use, and the gate that keeps the new report shut until a person
 * has compared all of this with the Board's own files. "The Board" is the National Board of Accreditation, nbaind.org.
 *
 * WHAT WAS READ. nbaind.org refuses automated reading, so none of the Board's own files was opened. Every line below was
 * read SECOND-HAND, in copies on colleges' sites or in passages a search engine showed; NBA_FILES says which, item by
 * item `page` and `seen` say where, and NBA_OPEN_POINTS lists what the copies leave open. Two things follow:
 *   - No college is given the new report before a person has compared the tables: nbaReportOpen, at the end.
 *   - A page number is the printed page of the copy that was read. In Tier II that copy is a college's filled report, so
 *     its page numbers are not the Board's.
 *
 * THE FORMER FORMAT, ten criteria, stays where it was: NBA_SAR_CRITERIA and NBA_SAR_ITEMS in council-filings.ts, worked
 * out by apps/web/src/lib/council-rules.ts. Its item numbers mean other things (its 4.3 is the third year, 4.3 here the
 * first), so an item code is never read without its format.
 *
 * YEARS are counted back from the report's own academic year: 0 is that year (the Board's CAY), 1 the year before
 * (CAYm1), and so on. A batch is counted back from the last one that finished: 0 is the Board's LYG. In a report for
 * 2026-27 the batches 0, 1 and 2 finished in 2026, 2025 and 2024.
 *
 * Numbers and pure functions only, so that the phone can read them; the sums themselves are not here.
 */

export const NBA_FORMATS = ["TIER1_2024", "TIER2_2025"] as const;
export const nbaFormatSchema = z.enum(NBA_FORMATS);
/** TIER1_2024: colleges whose programme is autonomous, July 2024. TIER2_2025: affiliated colleges, January 2025. */
export type NbaFormat = (typeof NBA_FORMATS)[number];

/* -------------------------------------------------------------------------- */
/* What an item wears                                                          */
/* -------------------------------------------------------------------------- */

/**
 * WORKED: worked out from records. TYPED: figures typed by the college, put through the Board's rule. JUDGED: the
 * college's own mark and words. OPEN: nothing recorded, and never shown as 0.
 */
export const ITEM_LABELS = ["WORKED", "TYPED", "JUDGED", "OPEN"] as const;
export type ItemLabel = (typeof ITEM_LABELS)[number];
/** Who gives an item its mark, once there is something to go by. */
export type NbaMarkedBy = Exclude<ItemLabel, "OPEN">;

/** Why a teacher is taken off the report for a year. The code is asked for; free words are not enough. */
export const TAKE_OFF_REASONS = ["FIRST_YEAR_ONLY", "OTHER_PROGRAMME", "NO_TEACHING", "VISITING"] as const;
export const takeOffReasonSchema = z.enum(TAKE_OFF_REASONS);
export type TakeOffReason = (typeof TAKE_OFF_REASONS)[number];

/* -------------------------------------------------------------------------- */
/* Bands: marks that go in steps                                               */
/* -------------------------------------------------------------------------- */

/**
 * Steps from the best to the worst; the first step the figure reaches gives the marks, and a figure that reaches none
 * gives 0. AT_LEAST: the figure is the edge or more. AT_MOST: the edge or less. The edge itself is always inside.
 * PERCENT is out of 100, STUDENTS_PER_TEACHER is students to one teacher, PAISE is money in whole paise.
 * `outOf` is the marks the steps share when they are only a part of the item.
 */
export type NbaBands = {
  measure: "PERCENT" | "STUDENTS_PER_TEACHER" | "PAISE";
  reach: "AT_LEAST" | "AT_MOST";
  steps: readonly { edge: number; marks: number }[];
  outOf?: number;
};

/**
 * The marks of a figure. Hand in the figure as worked out, never rounded for print: 89.6 % is not 90 %. The very small
 * allowance is for the machine's own arithmetic, in which three years that average exactly 90 may come out a hair below.
 * It goes by the edge and not by the figure: students ÷ no teachers is Infinity, which must reach no step and give 0.
 */
export function bandMarks(bands: NbaBands, figure: number): number {
  const hair = (edge: number) => 1e-9 * Math.max(1, edge);
  const step = bands.steps.find((s) => (bands.reach === "AT_LEAST" ? figure >= s.edge - hair(s.edge) : figure <= s.edge + hair(s.edge)));
  return step ? step.marks : 0;
}

/** Table 4.1.2: Tier I page 23, Tier II page 183. */
const ENROLMENT_BANDS: NbaBands = {
  measure: "PERCENT",
  reach: "AT_LEAST",
  steps: [
    { edge: 90, marks: 20 },
    { edge: 80, marks: 17 },
    { edge: 70, marks: 14 },
    { edge: 60, marks: 11 },
    { edge: 50, marks: 8 },
    { edge: 40, marks: 5 },
  ],
};

/**
 * The note under table 5.1.2, Tier I page 32, where each step reads "15 or less", "17 or less" and so on: the line under
 * the sign is lost when the page is copied as text, so a copied "< 25" is not the rule. 25 students to a teacher give 10,
 * more than 25 give 0. Tier II's filled copies leave these steps out; NBA_OPEN_POINTS says why they are taken as the same.
 */
const STUDENTS_PER_TEACHER_BANDS: NbaBands = {
  measure: "STUDENTS_PER_TEACHER",
  reach: "AT_MOST",
  steps: [
    { edge: 15, marks: 30 },
    { edge: 17, marks: 26 },
    { edge: 19, marks: 22 },
    { edge: 21, marks: 18 },
    { edge: 23, marks: 14 },
    { edge: 25, marks: 10 },
  ],
};

/** The note under table 9.1.1, Tier I page 49. */
const TIER1_FIRST_YEAR_BANDS: NbaBands = {
  measure: "PERCENT",
  reach: "AT_LEAST",
  steps: [
    { edge: 90, marks: 5 },
    { edge: 80, marks: 4 },
    { edge: 70, marks: 3 },
    { edge: 60, marks: 2 },
    { edge: 50, marks: 1 },
  ],
};
/** The same note in Tier II, page 251: every step ten lower. Exactly 80 % has no step of its own there; it is read as 5, as Tier I reads its own first step. */
const TIER2_FIRST_YEAR_BANDS: NbaBands = {
  measure: "PERCENT",
  reach: "AT_LEAST",
  steps: [
    { edge: 80, marks: 5 },
    { edge: 70, marks: 4 },
    { edge: 60, marks: 3 },
    { edge: 50, marks: 2 },
    { edge: 40, marks: 1 },
  ],
};

/** One lakh rupees in paise: the Board prints these steps in lakhs. */
const LAKH = 100_000 * 100;
/** Money received over three years for research projects, and as much again for consultancy: Tier I pages 43 and 44. */
const TIER1_MONEY_BANDS: NbaBands = {
  measure: "PAISE",
  reach: "AT_LEAST",
  steps: [
    { edge: 20 * LAKH, marks: 15 },
    { edge: 16 * LAKH, marks: 12 },
    { edge: 12 * LAKH, marks: 9 },
    { edge: 8 * LAKH, marks: 6 },
    { edge: 4 * LAKH, marks: 3 },
    { edge: 1 * LAKH, marks: 1 },
  ],
};
/** The same in Tier II, pages 230 and 231: lower sums for the same marks. */
const TIER2_MONEY_BANDS: NbaBands = {
  measure: "PAISE",
  reach: "AT_LEAST",
  steps: [
    { edge: 15 * LAKH, marks: 15 },
    { edge: 12 * LAKH, marks: 12 },
    { edge: 9 * LAKH, marks: 9 },
    { edge: 6 * LAKH, marks: 6 },
    { edge: 3 * LAKH, marks: 3 },
    { edge: 1 * LAKH, marks: 1 },
  ],
};
/** The college's own research grants, the part for money RECEIVED: Tier I page 45, 3 of the 5 marks. No rule is printed for the part for money used. */
const TIER1_SEED_MONEY_BANDS: NbaBands = {
  measure: "PAISE",
  reach: "AT_LEAST",
  outOf: 3,
  steps: [
    { edge: 6 * LAKH, marks: 3 },
    { edge: 4 * LAKH, marks: 2 },
    { edge: 2 * LAKH, marks: 1 },
  ],
};
/** The same in Tier II, page 232: 6 of the 10 marks. */
const TIER2_SEED_MONEY_BANDS: NbaBands = {
  measure: "PAISE",
  reach: "AT_LEAST",
  outOf: 6,
  steps: [
    { edge: 6 * LAKH, marks: 6 },
    { edge: 4 * LAKH, marks: 4 },
    { edge: 2 * LAKH, marks: 2 },
  ],
};

/* -------------------------------------------------------------------------- */
/* The items                                                                   */
/* -------------------------------------------------------------------------- */

/** PROGRAMME: written for each programme. COLLEGE: written once a year for the whole college and used in every programme's report. */
export type NbaScope = "PROGRAMME" | "COLLEGE";
/** The `scopeKey` of the college's own part; a programme's part has the programme's id. */
export const NBA_COLLEGE_SCOPE = "COLLEGE";

export type NbaCriterion = { code: string; marks: number; scope: NbaScope; text: string };

/**
 * BLANK_COPY: read in the blank format itself, a copy on a college's site.
 * TWO_FILLED_COPIES: read in two colleges' filled reports, which print the same marks.
 * ONE_FILLED_COPY: rests on one college's filled report; the other college's prints `otherCopyMarks`.
 */
export type NbaSeen = "BLANK_COPY" | "TWO_FILLED_COPIES" | "ONE_FILLED_COPY";

export type NbaItem = {
  /** The Board's number, for example 6.1.2.2. Its first figure is the criterion. */
  code: string;
  /** The most marks the item can bring. */
  marks: number;
  markedBy: NbaMarkedBy;
  /** The Board's words, in English as it prints them. */
  text: string;
  /** The steps the Board prints for the item. A JUDGED item shows them beside it, and no mark is worked out from them. */
  bands?: NbaBands;
  /** The printed page of the copy read. */
  page: number;
  seen: NbaSeen;
  otherCopyMarks?: number;
};

/** A line that only gathers items under it: its marks are theirs added up. */
export type NbaHeading = { code: string; marks: number; text: string };

/** The nine criteria and their marks are the same in both formats: Tier I page 8, Tier II page 11. */
export const NBA_CRITERIA: readonly NbaCriterion[] = [
  { code: "1", marks: 120, scope: "PROGRAMME", text: "Outcome-Based Curriculum" },
  { code: "2", marks: 120, scope: "PROGRAMME", text: "Outcome-Based Teaching Learning" },
  { code: "3", marks: 120, scope: "PROGRAMME", text: "Outcome-Based Assessment" },
  { code: "4", marks: 120, scope: "PROGRAMME", text: "Students' Performance" },
  { code: "5", marks: 100, scope: "PROGRAMME", text: "Faculty Information" },
  { code: "6", marks: 120, scope: "PROGRAMME", text: "Faculty Contributions" },
  { code: "7", marks: 100, scope: "PROGRAMME", text: "Facilities and Technical Support" },
  { code: "8", marks: 80, scope: "PROGRAMME", text: "Continuous Improvement" },
  { code: "9", marks: 120, scope: "COLLEGE", text: "Student Support and Governance" },
];
export const NBA_FULL_MARKS = 1000;
/** Both formats list eleven programme outcomes, where the former format had twelve. */
export const NBA_PROGRAMME_OUTCOMES = 11;

export const NBA_HEADINGS: Record<NbaFormat, readonly NbaHeading[]> = {
  TIER1_2024: [
    { code: "1.1", marks: 35, text: "Vision, Mission and Program Educational Objectives (PEOs)" },
    { code: "1.2", marks: 30, text: "Curriculum Structure and Features" },
    { code: "1.3", marks: 20, text: "PO, PSO and their Mapping with Courses" },
    { code: "1.4", marks: 30, text: "Course Outcomes and Course Articulation Matrix" },
    { code: "3.7", marks: 25, text: "Attainment of Course Outcomes" },
    { code: "4.7", marks: 25, text: "Professional Activities" },
    { code: "6.1", marks: 60, text: "Professional Development Activities" },
    { code: "6.1.2", marks: 10, text: "Faculty as Resource Persons or Participants in STTPs/FDPs" },
    { code: "6.2", marks: 60, text: "Research and Development Activities" },
    { code: "8.1", marks: 40, text: "Actions Taken Based on the Results of Evaluation of the COs, POs, and PSOs" },
    { code: "9.3", marks: 10, text: "Feedback Analysis" },
    { code: "9.6", marks: 25, text: "Governance and Transparency" },
  ],
  TIER2_2025: [
    { code: "1.1", marks: 40, text: "Vision, Mission and Program Educational Objectives (PEOs)" },
    { code: "1.2", marks: 30, text: "Curriculum Structure and Features" },
    { code: "1.3", marks: 15, text: "PO, PSO and their Mapping with Courses" },
    { code: "1.4", marks: 25, text: "Course Outcomes and Course Articulation Matrix" },
    { code: "3.7", marks: 25, text: "Attainment of Course Outcomes" },
    { code: "4.7", marks: 25, text: "Professional Activities" },
    { code: "6.1", marks: 60, text: "Professional Development Activities" },
    { code: "6.1.2", marks: 15, text: "Faculty as Resource Persons or Participants in STTPs/FDPs" },
    { code: "6.2", marks: 60, text: "Research and Development Activities" },
    { code: "8.1", marks: 40, text: "Actions Taken Based on the Results of Evaluation of the COs, POs, and PSOs" },
    { code: "9.3", marks: 20, text: "Feedback Analysis" },
    { code: "9.6", marks: 15, text: "Governance and Transparency" },
  ],
};

export const NBA_ITEMS: Record<NbaFormat, readonly NbaItem[]> = {
  TIER1_2024: [
    { code: "1.1.1", marks: 5, markedBy: "JUDGED", page: 9, seen: "BLANK_COPY", text: "State the Vision and Mission of the Institute and the Department" },
    { code: "1.1.2", marks: 5, markedBy: "JUDGED", page: 9, seen: "BLANK_COPY", text: "State PEOs of the Program" },
    { code: "1.1.3", marks: 10, markedBy: "JUDGED", page: 9, seen: "BLANK_COPY", text: "Process of Defining Vision, Mission and PEOs" },
    { code: "1.1.4", marks: 5, markedBy: "JUDGED", page: 9, seen: "BLANK_COPY", text: "Dissemination of Vision, Mission and PEOs" },
    { code: "1.1.5", marks: 10, markedBy: "JUDGED", page: 9, seen: "BLANK_COPY", text: "Mapping of PEOs with Mission" },
    { code: "1.2.1", marks: 10, markedBy: "JUDGED", page: 10, seen: "BLANK_COPY", text: "State the Process for Developing/Revising the Program Curriculum" },
    { code: "1.2.2", marks: 10, markedBy: "JUDGED", page: 10, seen: "BLANK_COPY", text: "Curriculum Structure" },
    { code: "1.2.3", marks: 5, markedBy: "JUDGED", page: 11, seen: "BLANK_COPY", text: "Components of Curriculum" },
    { code: "1.2.4", marks: 5, markedBy: "JUDGED", page: 11, seen: "BLANK_COPY", text: "Strategies for Education Reforms" },
    { code: "1.3.1", marks: 5, markedBy: "JUDGED", page: 11, seen: "BLANK_COPY", text: "POs and PSOs" },
    { code: "1.3.2", marks: 15, markedBy: "JUDGED", page: 11, seen: "BLANK_COPY", text: "Mapping between the Courses and POs/PSOs" },
    { code: "1.4.1", marks: 15, markedBy: "JUDGED", page: 12, seen: "BLANK_COPY", text: "Course Outcome (Semester Wise)" },
    { code: "1.4.2", marks: 15, markedBy: "JUDGED", page: 12, seen: "BLANK_COPY", text: "Course Articulation Matrix" },
    { code: "1.5", marks: 5, markedBy: "JUDGED", page: 13, seen: "BLANK_COPY", text: "Program Articulation Matrix" },
    { code: "2.1", marks: 20, markedBy: "JUDGED", page: 14, seen: "BLANK_COPY", text: "Describe Processes Followed to Ensure Quality of Teaching & Learning" },
    { code: "2.2", marks: 25, markedBy: "JUDGED", page: 14, seen: "BLANK_COPY", text: "Quality of Student Capstone Project" },
    { code: "2.3", marks: 10, markedBy: "JUDGED", page: 14, seen: "BLANK_COPY", text: "Internship/Industrial Training" },
    { code: "2.4", marks: 10, markedBy: "JUDGED", page: 14, seen: "BLANK_COPY", text: "Seminar and Mini/Micro Projects" },
    { code: "2.5", marks: 10, markedBy: "JUDGED", page: 14, seen: "BLANK_COPY", text: "Case Studies and Real-Life Examples" },
    { code: "2.6", marks: 10, markedBy: "JUDGED", page: 14, seen: "BLANK_COPY", text: "SWAYAM/NPTEL/MOOC/Self Learning" },
    { code: "2.7", marks: 20, markedBy: "JUDGED", page: 14, seen: "BLANK_COPY", text: "Solving Complex Engineering Problems Incorporating Sustainability Goals" },
    { code: "2.8", marks: 15, markedBy: "JUDGED", page: 14, seen: "BLANK_COPY", text: "Steps Taken for Enhancing Industry Institute Partnerships" },
    { code: "3.1", marks: 10, markedBy: "JUDGED", page: 15, seen: "BLANK_COPY", text: "Evaluation of Continuous Assessment: Assignments, Unit Tests, Mid-Term, etc." },
    { code: "3.2", marks: 10, markedBy: "JUDGED", page: 15, seen: "BLANK_COPY", text: "Evaluation of the Semester End Exam (SEE) Question Paper" },
    { code: "3.3", marks: 10, markedBy: "JUDGED", page: 15, seen: "BLANK_COPY", text: "Evaluation of Laboratory Work and Workshop (Continuous and SEE)" },
    { code: "3.4", marks: 10, markedBy: "JUDGED", page: 15, seen: "BLANK_COPY", text: "Evaluation of Industrial Training/Internship (Continuous and SEE)" },
    { code: "3.5", marks: 20, markedBy: "JUDGED", page: 15, seen: "BLANK_COPY", text: "Evaluation of Projects" },
    { code: "3.6", marks: 10, markedBy: "JUDGED", page: 15, seen: "BLANK_COPY", text: "Evidence of Addressing Sustainable Development Goals (SDG)" },
    { code: "3.7.1", marks: 5, markedBy: "JUDGED", page: 15, seen: "BLANK_COPY", text: "Describe the Assessment Tools and Processes Used to Gather the Data for the Evaluation of Course Outcome" },
    { code: "3.7.2", marks: 20, markedBy: "JUDGED", page: 15, seen: "BLANK_COPY", text: "Record the Attainment of Course Outcomes of all Courses with Respect to Set Attainment Levels" },
    { code: "3.8", marks: 25, markedBy: "JUDGED", page: 16, seen: "BLANK_COPY", text: "Attainment of Program Outcomes and Program Specific Outcomes" },
    { code: "4.1", marks: 20, markedBy: "WORKED", page: 23, seen: "BLANK_COPY", text: "Enrolment Ratio in the First Year", bands: ENROLMENT_BANDS },
    { code: "4.2", marks: 15, markedBy: "WORKED", page: 24, seen: "BLANK_COPY", text: "Success Rate of the Students in the Stipulated Period of the Program" },
    { code: "4.3", marks: 10, markedBy: "WORKED", page: 24, seen: "BLANK_COPY", text: "Academic Performance of the First-Year Students of the Program" },
    { code: "4.4", marks: 10, markedBy: "WORKED", page: 25, seen: "BLANK_COPY", text: "Academic Performance of the Second Year Students of the Program" },
    { code: "4.5", marks: 10, markedBy: "WORKED", page: 25, seen: "BLANK_COPY", text: "Academic Performance of the Third Year Students of the Program" },
    { code: "4.6", marks: 30, markedBy: "WORKED", page: 26, seen: "BLANK_COPY", text: "Placement, Higher Studies and Entrepreneurship" },
    { code: "4.7.1", marks: 5, markedBy: "JUDGED", page: 26, seen: "BLANK_COPY", text: "Professional Societies/Bodies, Chapters, Clubs, and Professional Engineering Events Organized" },
    { code: "4.7.2", marks: 10, markedBy: "JUDGED", page: 27, seen: "BLANK_COPY", text: "Student's Participations in Professional Events" },
    { code: "4.7.3", marks: 5, markedBy: "JUDGED", page: 28, seen: "BLANK_COPY", text: "Publication of Journals, Magazines, Newsletters, etc. in the Department" },
    { code: "4.7.4", marks: 5, markedBy: "JUDGED", page: 28, seen: "BLANK_COPY", text: "Student Publications" },
    { code: "5.1", marks: 30, markedBy: "WORKED", page: 30, seen: "BLANK_COPY", text: "Student-Faculty Ratio", bands: STUDENTS_PER_TEACHER_BANDS },
    { code: "5.2", marks: 25, markedBy: "WORKED", page: 34, seen: "BLANK_COPY", text: "Faculty Qualification" },
    { code: "5.3", marks: 25, markedBy: "WORKED", page: 34, seen: "BLANK_COPY", text: "Faculty Cadre Proportion" },
    { code: "5.4", marks: 10, markedBy: "TYPED", page: 35, seen: "BLANK_COPY", text: "Visiting/Adjunct Faculty/Professor of Practice" },
    { code: "5.5", marks: 10, markedBy: "WORKED", page: 36, seen: "BLANK_COPY", text: "Faculty Retention" },
    { code: "6.1.1", marks: 5, markedBy: "JUDGED", page: 39, seen: "BLANK_COPY", text: "Memberships in Profession Societies at National/International Levels" },
    { code: "6.1.2.1", marks: 5, markedBy: "JUDGED", page: 39, seen: "BLANK_COPY", text: "Faculty as Resource Persons in STTPs/FDPs" },
    { code: "6.1.2.2", marks: 5, markedBy: "JUDGED", page: 39, seen: "BLANK_COPY", text: "Faculty Members' Participation in STTPs/FDPs" },
    { code: "6.1.3", marks: 5, markedBy: "JUDGED", page: 40, seen: "BLANK_COPY", text: "Faculty Contribution in Development of SWAYAM MOOCs and other E-Content" },
    { code: "6.1.4", marks: 10, markedBy: "JUDGED", page: 40, seen: "BLANK_COPY", text: "Faculty Certification of MOOCs through SWAYAM, etc." },
    { code: "6.1.5", marks: 10, markedBy: "JUDGED", page: 41, seen: "BLANK_COPY", text: "FDP/STTP Organized by the Department" },
    { code: "6.1.6", marks: 10, markedBy: "JUDGED", page: 41, seen: "BLANK_COPY", text: "Faculty Support in Student Innovative Projects" },
    { code: "6.1.7", marks: 10, markedBy: "JUDGED", page: 42, seen: "BLANK_COPY", text: "Faculty Internship/Training/Collaboration with Industry" },
    { code: "6.2.1", marks: 10, markedBy: "JUDGED", page: 42, seen: "BLANK_COPY", text: "Academic Research" },
    { code: "6.2.2", marks: 5, markedBy: "JUDGED", page: 43, seen: "BLANK_COPY", text: "Ph.D. Student Details" },
    { code: "6.2.3", marks: 10, markedBy: "JUDGED", page: 43, seen: "BLANK_COPY", text: "Development Activities" },
    { code: "6.2.4", marks: 15, markedBy: "JUDGED", page: 43, seen: "BLANK_COPY", text: "Sponsored Research Project", bands: TIER1_MONEY_BANDS },
    { code: "6.2.5", marks: 15, markedBy: "JUDGED", page: 44, seen: "BLANK_COPY", text: "Consultancy Work", bands: TIER1_MONEY_BANDS },
    { code: "6.2.6", marks: 5, markedBy: "JUDGED", page: 45, seen: "BLANK_COPY", text: "Institution Seed Money or Internal Research Grant to its Faculty for Research Work", bands: TIER1_SEED_MONEY_BANDS },
    { code: "7.1", marks: 40, markedBy: "JUDGED", page: 46, seen: "BLANK_COPY", text: "Adequate and Well-Equipped Laboratories, and Technical Manpower" },
    { code: "7.2", marks: 20, markedBy: "JUDGED", page: 46, seen: "BLANK_COPY", text: "Additional Facilities Created for Improving the Quality of Learning Experience in Laboratories" },
    { code: "7.3", marks: 10, markedBy: "JUDGED", page: 46, seen: "BLANK_COPY", text: "Maintenance of Laboratories and Overall Ambiance" },
    { code: "7.4", marks: 10, markedBy: "JUDGED", page: 46, seen: "BLANK_COPY", text: "Safety Measures in Laboratories" },
    { code: "7.5", marks: 20, markedBy: "JUDGED", page: 47, seen: "BLANK_COPY", text: "Project Laboratory/Research Laboratory/Centre of Excellence" },
    { code: "8.1.1", marks: 20, markedBy: "JUDGED", page: 48, seen: "BLANK_COPY", text: "Actions Taken Based on the Results of Evaluation of the COs Attainment" },
    { code: "8.1.2", marks: 20, markedBy: "JUDGED", page: 48, seen: "BLANK_COPY", text: "Actions Taken Based on the Results of Evaluation of the POs/PSOs Attainment" },
    { code: "8.2", marks: 15, markedBy: "JUDGED", page: 48, seen: "BLANK_COPY", text: "Academic Audit and Actions Taken thereof during the Period of Assessment" },
    { code: "8.3", marks: 15, markedBy: "JUDGED", page: 48, seen: "BLANK_COPY", text: "Improvement in Faculty Qualification/Contribution" },
    { code: "8.4", marks: 10, markedBy: "JUDGED", page: 48, seen: "BLANK_COPY", text: "Improvement in Academic Performance" },
    { code: "9.1", marks: 5, markedBy: "TYPED", page: 49, seen: "BLANK_COPY", text: "First Year Student-Faculty Ratio (FYSFR)", bands: TIER1_FIRST_YEAR_BANDS },
    { code: "9.2", marks: 5, markedBy: "JUDGED", page: 49, seen: "BLANK_COPY", text: "Mentoring System" },
    { code: "9.3.1", marks: 5, markedBy: "JUDGED", page: 50, seen: "BLANK_COPY", text: "Feedback on Teaching and Learning Process and Corrective Measures Taken, if any" },
    { code: "9.3.2", marks: 5, markedBy: "JUDGED", page: 50, seen: "BLANK_COPY", text: "Feedback on Academic Facilities" },
    { code: "9.4", marks: 10, markedBy: "JUDGED", page: 50, seen: "BLANK_COPY", text: "Training and Placement Support" },
    { code: "9.5", marks: 5, markedBy: "JUDGED", page: 50, seen: "BLANK_COPY", text: "Start-up and Entrepreneurship Activities" },
    { code: "9.6.1", marks: 10, markedBy: "JUDGED", page: 50, seen: "BLANK_COPY", text: "Availability of the Institutional Strategic Plan and its Effective Implementation and Monitoring" },
    { code: "9.6.2", marks: 10, markedBy: "JUDGED", page: 50, seen: "BLANK_COPY", text: "Governing Body, Administrative Setup, Functions of Various Bodies, Service Rules, Recruitment procedures and Promotion Policies" },
    { code: "9.6.3", marks: 5, markedBy: "JUDGED", page: 50, seen: "BLANK_COPY", text: "Transparency" },
    { code: "9.7", marks: 12, markedBy: "JUDGED", page: 51, seen: "BLANK_COPY", text: "Budget Allocation, Utilization, and Public Accounting at Institute Level" },
    { code: "9.8", marks: 8, markedBy: "JUDGED", page: 52, seen: "BLANK_COPY", text: "Program Specific Budget Allocation, Utilization" },
    { code: "9.9", marks: 5, markedBy: "JUDGED", page: 53, seen: "BLANK_COPY", text: "Quality of Learning Resources (Hard/Soft)" },
    { code: "9.10", marks: 5, markedBy: "JUDGED", page: 53, seen: "BLANK_COPY", text: "E-Governance" },
    { code: "9.11", marks: 10, markedBy: "JUDGED", page: 53, seen: "BLANK_COPY", text: "Initiatives and Implementation of Sustainable Development Goals (SDGs)" },
    { code: "9.12", marks: 5, markedBy: "JUDGED", page: 53, seen: "BLANK_COPY", text: "Innovative Educational Initiatives and Implementation" },
    { code: "9.13", marks: 10, markedBy: "JUDGED", page: 53, seen: "BLANK_COPY", text: "Faculty Performance Appraisal and Development System (FPADS)" },
    { code: "9.14", marks: 5, markedBy: "JUDGED", page: 54, seen: "BLANK_COPY", text: "Outreach Activities" },
  ],
  TIER2_2025: [
    { code: "1.1.1", marks: 5, markedBy: "JUDGED", page: 12, seen: "TWO_FILLED_COPIES", text: "State the Vision and Mission of the Institute and the Department" },
    { code: "1.1.2", marks: 5, markedBy: "JUDGED", page: 12, seen: "TWO_FILLED_COPIES", text: "State PEOs of the Program" },
    { code: "1.1.3", marks: 15, markedBy: "JUDGED", page: 13, seen: "TWO_FILLED_COPIES", text: "Process of Defining Vision, Mission and PEOs" },
    { code: "1.1.4", marks: 5, markedBy: "JUDGED", page: 16, seen: "TWO_FILLED_COPIES", text: "Dissemination of Vision, Mission and PEOs" },
    { code: "1.1.5", marks: 10, markedBy: "JUDGED", page: 20, seen: "TWO_FILLED_COPIES", text: "Mapping of PEOs with Mission" },
    { code: "1.2.1", marks: 5, markedBy: "JUDGED", page: 25, seen: "TWO_FILLED_COPIES", text: "Program Curriculum Structure" },
    { code: "1.2.2", marks: 5, markedBy: "JUDGED", page: 33, seen: "TWO_FILLED_COPIES", text: "Components of Program Curriculum" },
    { code: "1.2.3", marks: 10, markedBy: "JUDGED", page: 35, seen: "TWO_FILLED_COPIES", text: "State the Process Used to Identify Extent of Compliance of the University Curriculum for Attaining the Program Outcomes and Program Specific Outcomes as mentioned in Annexure II. Also Mention the Identified Curricular Gaps, if any" },
    { code: "1.2.4", marks: 10, markedBy: "JUDGED", page: 43, seen: "TWO_FILLED_COPIES", text: "State the Delivery Details of the Content beyond the Syllabus for the Attainment of Program Outcomes and Program Specific Outcomes" },
    { code: "1.3.1", marks: 5, markedBy: "JUDGED", page: 46, seen: "TWO_FILLED_COPIES", text: "POs and PSOs" },
    { code: "1.3.2", marks: 10, markedBy: "JUDGED", page: 49, seen: "TWO_FILLED_COPIES", text: "Mapping between the Courses and POs/PSOs" },
    { code: "1.4.1", marks: 15, markedBy: "JUDGED", page: 53, seen: "ONE_FILLED_COPY", otherCopyMarks: 10, text: "Course Outcome (Semester Wise)" },
    { code: "1.4.2", marks: 10, markedBy: "JUDGED", page: 59, seen: "ONE_FILLED_COPY", otherCopyMarks: 15, text: "Course Articulation Matrix" },
    { code: "1.5", marks: 10, markedBy: "JUDGED", page: 66, seen: "TWO_FILLED_COPIES", text: "Program Articulation Matrix" },
    { code: "2.1", marks: 20, markedBy: "JUDGED", page: 75, seen: "TWO_FILLED_COPIES", text: "Describe Processes Followed to Ensure Quality of Teaching & Learning" },
    { code: "2.2", marks: 25, markedBy: "JUDGED", page: 80, seen: "TWO_FILLED_COPIES", text: "Quality of Student Capstone Project" },
    { code: "2.3", marks: 10, markedBy: "JUDGED", page: 116, seen: "TWO_FILLED_COPIES", text: "Internship/Industrial Training" },
    { code: "2.4", marks: 10, markedBy: "JUDGED", page: 121, seen: "TWO_FILLED_COPIES", text: "Seminar and Mini/Micro Projects" },
    { code: "2.5", marks: 10, markedBy: "JUDGED", page: 125, seen: "TWO_FILLED_COPIES", text: "Case Studies and Real-Life Examples" },
    { code: "2.6", marks: 10, markedBy: "JUDGED", page: 128, seen: "TWO_FILLED_COPIES", text: "SWAYAM/NPTEL/MOOC/Self Learning" },
    { code: "2.7", marks: 20, markedBy: "JUDGED", page: 131, seen: "TWO_FILLED_COPIES", text: "Solving Complex Engineering Problems Incorporating Sustainability Goals" },
    { code: "2.8", marks: 15, markedBy: "JUDGED", page: 135, seen: "TWO_FILLED_COPIES", text: "Steps Taken for Enhancing Industry Institute Partnerships" },
    { code: "3.1", marks: 10, markedBy: "JUDGED", page: 140, seen: "TWO_FILLED_COPIES", text: "Evaluation of Continuous Assessment: Unit Tests, Mid-Term, Assignments, etc." },
    { code: "3.2", marks: 10, markedBy: "JUDGED", page: 143, seen: "TWO_FILLED_COPIES", text: "Evaluation of Semester End Exam (SEE) Question Paper" },
    { code: "3.3", marks: 10, markedBy: "JUDGED", page: 146, seen: "TWO_FILLED_COPIES", text: "Evaluation of Laboratory Work and Workshop (Continuous and SEE)" },
    { code: "3.4", marks: 10, markedBy: "JUDGED", page: 151, seen: "TWO_FILLED_COPIES", text: "Evaluation of Industrial Training/Internship (Continuous and SEE)" },
    { code: "3.5", marks: 20, markedBy: "JUDGED", page: 155, seen: "TWO_FILLED_COPIES", text: "Evaluation of Projects" },
    { code: "3.6", marks: 10, markedBy: "JUDGED", page: 161, seen: "TWO_FILLED_COPIES", text: "Evidence of Addressing Sustainable Development Goals (SDGs)" },
    { code: "3.7.1", marks: 5, markedBy: "JUDGED", page: 165, seen: "TWO_FILLED_COPIES", text: "Describe the Assessment Tools and Processes Used to Gather the Data for the Evaluation of Course Outcome" },
    { code: "3.7.2", marks: 20, markedBy: "JUDGED", page: 168, seen: "TWO_FILLED_COPIES", text: "Record the Attainment of Course Outcomes of all Courses with Respect to Set Attainment Levels" },
    { code: "3.8", marks: 25, markedBy: "JUDGED", page: 173, seen: "TWO_FILLED_COPIES", text: "Attainment of Program Outcomes and Program Specific Outcomes" },
    { code: "4.1", marks: 20, markedBy: "WORKED", page: 183, seen: "TWO_FILLED_COPIES", text: "Enrolment Ratio in the First Year", bands: ENROLMENT_BANDS },
    { code: "4.2", marks: 15, markedBy: "WORKED", page: 184, seen: "TWO_FILLED_COPIES", text: "Success Rate of the Students in the Stipulated Period of the Program" },
    { code: "4.3", marks: 10, markedBy: "WORKED", page: 184, seen: "TWO_FILLED_COPIES", text: "Academic Performance of the First-Year Students of the Program" },
    { code: "4.4", marks: 10, markedBy: "WORKED", page: 185, seen: "TWO_FILLED_COPIES", text: "Academic Performance of the Second Year Students of the Program" },
    { code: "4.5", marks: 10, markedBy: "WORKED", page: 185, seen: "TWO_FILLED_COPIES", text: "Academic Performance of the Third Year Students of the Program" },
    { code: "4.6", marks: 30, markedBy: "WORKED", page: 186, seen: "TWO_FILLED_COPIES", text: "Placement, Higher Studies and Entrepreneurship" },
    { code: "4.7.1", marks: 5, markedBy: "JUDGED", page: 186, seen: "TWO_FILLED_COPIES", text: "Professional Societies/Bodies, Chapters, Clubs, and Professional Engineering Events Organized" },
    { code: "4.7.2", marks: 10, markedBy: "JUDGED", page: 187, seen: "TWO_FILLED_COPIES", text: "Student's Participation in Professional Events" },
    { code: "4.7.3", marks: 5, markedBy: "JUDGED", page: 197, seen: "TWO_FILLED_COPIES", text: "Publication of Journals, Magazines, Newsletters, etc. in the Department" },
    { code: "4.7.4", marks: 5, markedBy: "JUDGED", page: 197, seen: "TWO_FILLED_COPIES", text: "Student Publications" },
    { code: "5.1", marks: 30, markedBy: "WORKED", page: 210, seen: "TWO_FILLED_COPIES", text: "Student-Faculty Ratio", bands: STUDENTS_PER_TEACHER_BANDS },
    { code: "5.2", marks: 25, markedBy: "WORKED", page: 212, seen: "TWO_FILLED_COPIES", text: "Faculty Qualification" },
    { code: "5.3", marks: 25, markedBy: "WORKED", page: 212, seen: "TWO_FILLED_COPIES", text: "Faculty Cadre Proportion" },
    { code: "5.4", marks: 10, markedBy: "TYPED", page: 213, seen: "TWO_FILLED_COPIES", text: "Visiting/Adjunct Faculty/Professor of Practice" },
    { code: "5.5", marks: 10, markedBy: "WORKED", page: 214, seen: "TWO_FILLED_COPIES", text: "Faculty Retention" },
    { code: "6.1.1", marks: 5, markedBy: "JUDGED", page: 216, seen: "TWO_FILLED_COPIES", text: "Memberships in Profession Societies at National/International Levels" },
    { code: "6.1.2.1", marks: 5, markedBy: "JUDGED", page: 216, seen: "TWO_FILLED_COPIES", text: "Faculty as Resource Persons in STTPs/FDPs" },
    { code: "6.1.2.2", marks: 10, markedBy: "JUDGED", page: 217, seen: "TWO_FILLED_COPIES", text: "Faculty Members' Participation in STTP/FDP events" },
    { code: "6.1.3", marks: 10, markedBy: "JUDGED", page: 218, seen: "TWO_FILLED_COPIES", text: "Faculty Certification of MOOCs through SWAYAM, etc." },
    { code: "6.1.4", marks: 10, markedBy: "JUDGED", page: 219, seen: "TWO_FILLED_COPIES", text: "FDP/STTP Organized by the Department" },
    { code: "6.1.5", marks: 10, markedBy: "JUDGED", page: 223, seen: "TWO_FILLED_COPIES", text: "Faculty Support in Student Innovative Projects" },
    { code: "6.1.6", marks: 10, markedBy: "JUDGED", page: 225, seen: "TWO_FILLED_COPIES", text: "Faculty Internship/Training/Collaboration with Industry" },
    { code: "6.2.1", marks: 10, markedBy: "JUDGED", page: 227, seen: "ONE_FILLED_COPY", otherCopyMarks: 15, text: "Academic Research" },
    { code: "6.2.2", marks: 10, markedBy: "JUDGED", page: 227, seen: "TWO_FILLED_COPIES", text: "Development Activities" },
    { code: "6.2.3", marks: 15, markedBy: "JUDGED", page: 229, seen: "TWO_FILLED_COPIES", text: "Sponsored Research Project", bands: TIER2_MONEY_BANDS },
    { code: "6.2.4", marks: 15, markedBy: "JUDGED", page: 230, seen: "TWO_FILLED_COPIES", text: "Consultancy Work", bands: TIER2_MONEY_BANDS },
    { code: "6.2.5", marks: 10, markedBy: "JUDGED", page: 232, seen: "ONE_FILLED_COPY", otherCopyMarks: 5, text: "Institution Seed Money or Internal Research Grant to its Faculty for Research Work", bands: TIER2_SEED_MONEY_BANDS },
    { code: "7.1", marks: 50, markedBy: "JUDGED", page: 233, seen: "ONE_FILLED_COPY", otherCopyMarks: 40, text: "Adequate and Well-Equipped Laboratories, and Technical Manpower" },
    { code: "7.2", marks: 20, markedBy: "JUDGED", page: 237, seen: "TWO_FILLED_COPIES", text: "Additional Facilities Created for Improving the Quality of Learning Experience in Laboratories" },
    { code: "7.3", marks: 10, markedBy: "JUDGED", page: 239, seen: "TWO_FILLED_COPIES", text: "Maintenance of Laboratories and Overall Ambiance" },
    { code: "7.4", marks: 10, markedBy: "JUDGED", page: 240, seen: "TWO_FILLED_COPIES", text: "Safety Measures in Laboratories" },
    { code: "7.5", marks: 10, markedBy: "JUDGED", page: 245, seen: "ONE_FILLED_COPY", otherCopyMarks: 20, text: "Project Laboratory/Research Laboratory" },
    { code: "8.1.1", marks: 20, markedBy: "JUDGED", page: 246, seen: "TWO_FILLED_COPIES", text: "Actions Taken Based on the Results of Evaluation of the COs Attainment" },
    { code: "8.1.2", marks: 20, markedBy: "JUDGED", page: 247, seen: "TWO_FILLED_COPIES", text: "Actions Taken Based on the Results of Evaluation of the POs/PSOs Attainment" },
    { code: "8.2", marks: 15, markedBy: "JUDGED", page: 248, seen: "TWO_FILLED_COPIES", text: "Academic Audit and Actions Taken thereof during the Period of Assessment" },
    { code: "8.3", marks: 10, markedBy: "JUDGED", page: 249, seen: "ONE_FILLED_COPY", otherCopyMarks: 15, text: "Improvement in Faculty Qualification/Contribution" },
    { code: "8.4", marks: 15, markedBy: "JUDGED", page: 250, seen: "ONE_FILLED_COPY", otherCopyMarks: 10, text: "Improvement in Academic Performance" },
    { code: "9.1", marks: 5, markedBy: "TYPED", page: 251, seen: "TWO_FILLED_COPIES", text: "First Year Student-Faculty Ratio (FYSFR)", bands: TIER2_FIRST_YEAR_BANDS },
    { code: "9.2", marks: 5, markedBy: "JUDGED", page: 252, seen: "TWO_FILLED_COPIES", text: "Mentoring System" },
    { code: "9.3.1", marks: 10, markedBy: "JUDGED", page: 258, seen: "TWO_FILLED_COPIES", text: "Feedback on Teaching and Learning Process and Corrective Measures Taken, if any" },
    { code: "9.3.2", marks: 10, markedBy: "JUDGED", page: 263, seen: "TWO_FILLED_COPIES", text: "Feedback on Academic Facilities" },
    { code: "9.4", marks: 10, markedBy: "JUDGED", page: 267, seen: "TWO_FILLED_COPIES", text: "Training and Placement Support" },
    { code: "9.5", marks: 5, markedBy: "JUDGED", page: 274, seen: "TWO_FILLED_COPIES", text: "Start-up and Entrepreneurship Activities" },
    { code: "9.6.1", marks: 10, markedBy: "JUDGED", page: 282, seen: "TWO_FILLED_COPIES", text: "Governing Body, Administrative Setup, Functions of Various Bodies, Service Rules, Recruitment procedures and Promotion Policies" },
    { code: "9.6.2", marks: 5, markedBy: "JUDGED", page: 289, seen: "TWO_FILLED_COPIES", text: "Transparency" },
    { code: "9.7", marks: 12, markedBy: "JUDGED", page: 295, seen: "TWO_FILLED_COPIES", text: "Budget Allocation, Utilization, and Public Accounting at Institute Level" },
    { code: "9.8", marks: 8, markedBy: "JUDGED", page: 297, seen: "TWO_FILLED_COPIES", text: "Program Specific Budget Allocation, Utilization" },
    { code: "9.9", marks: 5, markedBy: "JUDGED", page: 301, seen: "TWO_FILLED_COPIES", text: "Quality of Learning Resources (Hard/Soft)" },
    { code: "9.10", marks: 5, markedBy: "JUDGED", page: 309, seen: "TWO_FILLED_COPIES", text: "E-Governance" },
    { code: "9.11", marks: 10, markedBy: "JUDGED", page: 314, seen: "TWO_FILLED_COPIES", text: "Initiatives and Implementation of Sustainable Development Goals (SDGs)" },
    { code: "9.12", marks: 5, markedBy: "JUDGED", page: 316, seen: "TWO_FILLED_COPIES", text: "Innovative Educational Initiatives and Implementation" },
    { code: "9.13", marks: 10, markedBy: "JUDGED", page: 318, seen: "TWO_FILLED_COPIES", text: "Faculty Performance Appraisal and Development System (FPADS)" },
    { code: "9.14", marks: 5, markedBy: "JUDGED", page: 321, seen: "TWO_FILLED_COPIES", text: "Outreach Activities" },
  ],
};

export const nbaItem = (format: NbaFormat, code: string): NbaItem | null => NBA_ITEMS[format].find((i) => i.code === code) ?? null;
export const nbaCriterionOf = (code: string): NbaCriterion | null => NBA_CRITERIA.find((c) => c.code === code.split(".")[0]) ?? null;

/** The label an item wears. `marks` null is OPEN, whoever gives the mark; a WORKED item reads TYPED when a year behind it was typed by the college. */
export function itemLabel(item: Pick<NbaItem, "markedBy">, marks: number | null, aYearWasTyped = false): ItemLabel {
  if (marks === null) return "OPEN";
  return item.markedBy === "WORKED" && aYearWasTyped ? "TYPED" : item.markedBy;
}

/* -------------------------------------------------------------------------- */
/* The numbers behind the worked and typed items                               */
/* -------------------------------------------------------------------------- */

/** An item's own `marks` is the most it can bring, and its own `bands` are its steps: neither is repeated here. */
export type NbaRules = {
  /** 4.1. The mark follows the item's bands. The Board prints a second rule, 20 × the average ÷ 100, on the same page: its figure is only shown beside. */
  enrolment: { item: "4.1"; yearsBack: readonly number[]; shownBesideMarksAt100Percent: number };
  /** 4.2. Marks for each percent of the mean of the batches. The divisor is never below approved seats + lateral entrants, all of them. */
  passingInTime: { item: "4.2"; batchesBack: readonly number[]; marksPerPercent: number };
  /** 4.3, 4.4, 4.5: first, second and third year. Marks for each point of the ten-point mean × (went on ÷ appeared). */
  performance: { items: readonly ["4.3", "4.4", "4.5"]; yearsBack: readonly number[]; marksPerPoint: number };
  /** 4.6. Marks for each percent. The divisor is held up as in 4.2. */
  placement: { item: "4.6"; batchesBack: readonly number[]; marksPerPercent: number };
  /** 5.1. Approved seats, with lateral entrants up to this percent of the seats, of the years of study named. */
  studentsPerTeacher: { item: "5.1"; yearsBack: readonly number[]; lateralAtMostPercentOfSeats: number; ugYearsOfStudy: readonly number[]; pgYearsOfStudy: readonly number[] };
  /** The teachers required, which 5.2, 5.3, 5.5 and 9.1 divide by: students (or, in 9.1, first-year seats) ÷ this. */
  studentsToOneTeacherRequired: number;
  /** 5.2. factor × (perDoctorate × doctorates + perMasters × M.E. and M.Tech. degrees) ÷ teachers required. */
  qualification: { item: "5.2"; yearsBack: readonly number[]; perDoctorate: number; perMasters: number; factor: number };
  /** 5.3. Professors, associate and assistant professors, in that order: the shares required, and the weight of each. No professor and no associate professor gives 0. */
  ranks: { item: "5.3"; yearsBack: readonly number[]; sharesRequired: readonly [number, number, number]; weights: readonly [number, number, number]; factor: number };
  /** 5.4. One mark for having visiting teachers at all, and marksPerYear for each year with that many hours or more. */
  visiting: { item: "5.4"; yearsBack: readonly number[]; marksForHavingAny: number; marksPerYear: number; hoursAYear: number };
  /** 5.5. Weights for a teacher's service in this college: under 1 year, 1 to 2, 2 to 3, 3 to 4, over 4. Each year's figure is held at mostAYear before the mean. */
  stayingOn: { item: "5.5"; yearsBack: readonly number[]; weightsByService: readonly [number, number, number, number, number]; factor: number; mostAYear: number; countsAlliedDepartments: boolean };
  /** 9.1. Percent of the teachers required, teachers of science, humanities and management weighing one share and of engineering science the other. Then the item's bands. */
  firstYearTeachers: { item: "9.1"; yearsBack: readonly number[]; scienceWeight: number; engineeringScienceWeight: number };
  /**
   * The two rules printed beside a JUDGED item, from which no mark is worked out. Training attended outside the college:
   * points a teacher for a programme of 2 to 5 days and for a longer one, at most mostATeacher a year; the year's marks
   * are factor × the points ÷ (half the teachers the department alone requires), at most mostAYear.
   */
  trainingAttended: { item: "6.1.2.2"; yearsBack: readonly number[]; pointsShort: number; pointsLong: number; mostATeacher: number; factor: number; mostAYear: number };
  programmesHeld: { item: string; yearsBack: readonly number[]; fewestDays: number; marksEach: number; mostAYear: number };
};

const SAME_IN_BOTH = {
  enrolment: { item: "4.1", yearsBack: [0, 1, 2], shownBesideMarksAt100Percent: 20 },
  passingInTime: { item: "4.2", batchesBack: [0, 1, 2], marksPerPercent: 0.15 },
  performance: { items: ["4.3", "4.4", "4.5"], yearsBack: [1, 2, 3], marksPerPoint: 1 },
  placement: { item: "4.6", batchesBack: [0, 1, 2], marksPerPercent: 0.3 },
  studentsPerTeacher: { item: "5.1", yearsBack: [0, 1, 2], lateralAtMostPercentOfSeats: 10, ugYearsOfStudy: [2, 3, 4], pgYearsOfStudy: [1, 2] },
  studentsToOneTeacherRequired: 20,
  qualification: { item: "5.2", yearsBack: [0, 1, 2], perDoctorate: 10, perMasters: 4, factor: 2.5 },
  ranks: { item: "5.3", yearsBack: [0, 1, 2], sharesRequired: [1, 2, 6], weights: [1, 0.6, 0.4], factor: 12.5 },
  visiting: { item: "5.4", yearsBack: [1, 2, 3], marksForHavingAny: 1, marksPerYear: 3, hoursAYear: 50 },
  firstYearTeachers: { item: "9.1", yearsBack: [0, 1, 2], scienceWeight: 0.8, engineeringScienceWeight: 0.2 },
} as const;

/** Tier I pages 23 to 41 and 49; Tier II pages 183 to 219 and 251. */
export const NBA_RULES: Record<NbaFormat, NbaRules> = {
  TIER1_2024: {
    ...SAME_IN_BOTH,
    stayingOn: { item: "5.5", yearsBack: [1, 2, 3], weightsByService: [0, 1, 2, 3, 4], factor: 2.5, mostAYear: 10, countsAlliedDepartments: true },
    trainingAttended: { item: "6.1.2.2", yearsBack: [1, 2, 3], pointsShort: 3, pointsLong: 5, mostATeacher: 5, factor: 1, mostAYear: 5 },
    programmesHeld: { item: "6.1.5", yearsBack: [1, 2, 3], fewestDays: 5, marksEach: 2, mostAYear: 4 },
  },
  TIER2_2025: {
    ...SAME_IN_BOTH,
    // The two filled copies disagree on both the years and the allied departments: see NBA_OPEN_POINTS.
    stayingOn: { item: "5.5", yearsBack: [0, 1, 2], weightsByService: [0, 1, 2, 3, 4], factor: 2.5, mostAYear: 10, countsAlliedDepartments: false },
    trainingAttended: { item: "6.1.2.2", yearsBack: [1, 2, 3], pointsShort: 3, pointsLong: 5, mostATeacher: 5, factor: 2, mostAYear: 10 },
    programmesHeld: { item: "6.1.4", yearsBack: [1, 2, 3], fewestDays: 5, marksEach: 2, mostAYear: 4 },
  },
};

/**
 * DATES, SECOND-HAND: seen only in passages a search engine showed of the Board's "Guidelines for Faculty" of 25 August
 * 2025 and of its questions and answers; a second search did not show them again. A teacher counts for an academic year
 * when joined by the first day and still there on the second (of the next calendar year). A report that goes in by the
 * third day is made for the academic year before the running one. Months are 1 to 12.
 */
export const NBA_DATES = {
  teacherJoinedBy: { month: 8, day: 31 },
  teacherStillThereOn: { month: 4, day: 30 },
  reportForPreviousYearUntil: { month: 9, day: 30 },
} as const;

/**
 * Whether a student went on to the next year of study: passed, or allowed to keep terms. `lastTermStatus` is the
 * result of the LAST term of the year of study (TERM_RESULT_STATUSES); the first term's result does not say it. The
 * report, the exam cell's first-year index and the what-if all ask this one function, so that they give one number.
 * It is not "passed everything": a student who carries a subject has gone on.
 */
export const proceeded = (lastTermStatus: string | null | undefined): boolean => lastTermStatus === "PASS" || lastTermStatus === "ATKT";

/* -------------------------------------------------------------------------- */
/* What the college writes: set-up, answers, typed figures                      */
/* -------------------------------------------------------------------------- */

const id = z.string().trim().min(1).max(64);
/** An academic year by its first calendar year: 2026 is 2026-27. */
const firstCalendarYear = z.number().int().min(2000).max(2100);

/** What NbaReport.scopeJson holds: the coordinator's set-up of a programme's report. */
export const nbaSetUpSchema = z.object({
  /** Programmes counted as engineering, of this department and the allied ones: the platform cannot tell a BCA under the engineering stream from a B.E. */
  engineeringProgrammeIds: z.array(id).max(100).default([]),
  alliedDepartmentIds: z.array(id).max(50).default([]),
  /** Kinds of seat (SEAT_KINDS) the college holds above the approved seats, for the Board's separate line. As text, so that a kind added later is not refused. */
  seatKindsAboveApproved: z.array(z.string().trim().min(1).max(32)).max(40).default([]),
  /** One row for a teacher and a year; the teacher counts in every year that has no row. */
  teachersTakenOff: z.array(z.object({ membershipId: id, year: firstCalendarYear, reason: takeOffReasonSchema })).max(2000).default([]),
  /** The session in which a course admitted its first students, said of one that began within the years the report looks back on: before it the course had no seats and no students, and no letter names it. */
  firstSessions: z.array(z.object({ programmeId: id, year: firstCalendarYear })).max(100).default([]),
});
export type NbaSetUp = z.infer<typeof nbaSetUpSchema>;

/** One item's answer. The most it may be is checked against the format by nbaAnswerRefusal, as the format is not known here. */
export const nbaAnswerSchema = z.object({
  marks: z.number().min(0).max(NBA_FULL_MARKS).nullable().default(null),
  words: z.string().trim().max(8000).default(""),
});
/** What NbaReport.answersJson holds: answers by item code. */
export const nbaAnswersSchema = z.record(z.string().regex(/^\d(\.\d{1,2}){1,3}$/, "item"), nbaAnswerSchema);
export type NbaAnswer = z.infer<typeof nbaAnswerSchema>;
export type NbaAnswers = z.infer<typeof nbaAnswersSchema>;

/** Why an answer is refused, or null. Words may be written on any item; a mark only where the college judges. */
export const NBA_ANSWER_REFUSALS = ["NO_SUCH_ITEM", "MARK_NOT_TYPED_HERE", "ABOVE_THE_MOST"] as const;
export function nbaAnswerRefusal(format: NbaFormat, code: string, answer: Pick<NbaAnswer, "marks">): (typeof NBA_ANSWER_REFUSALS)[number] | null {
  const item = nbaItem(format, code);
  if (!item) return "NO_SUCH_ITEM";
  if (answer.marks === null) return null;
  if (item.markedBy !== "JUDGED") return "MARK_NOT_TYPED_HERE";
  return answer.marks > item.marks ? "ABOVE_THE_MOST" : null;
}

/**
 * The figures a college may type. `of` says what the year of the figure is: YEAR, an academic year; BATCH, the academic
 * year in which the batch entered its first year. `needsNoRecords` true: only for a year in which the platform holds no
 * records of the college, printed as typed by the college; false: the platform never holds the figure, so it is typed
 * for every year. Approved seats are not among them: a past session's seats come from its letter in the approvals register.
 */
export type NbaTypedFigure = { items: readonly string[]; of: "YEAR" | "BATCH"; unit: "STUDENTS" | "TEACHERS" | "HOURS" | "GRADE_POINT"; needsNoRecords: boolean };
export const NBA_TYPED_FIGURES = {
  /** Hours taught by visiting teachers in the year, all of them together. */
  VISITING_HOURS: { items: ["5.4"], of: "YEAR", unit: "HOURS", needsNoRecords: false },
  FIRST_YEAR_SCIENCE_TEACHERS: { items: ["9.1"], of: "YEAR", unit: "TEACHERS", needsNoRecords: false },
  FIRST_YEAR_ENGINEERING_SCIENCE_TEACHERS: { items: ["9.1"], of: "YEAR", unit: "TEACHERS", needsNoRecords: false },
  /** Moved to another programme or college from the first year. A seat says only that the student left. */
  MOVED_OUT: { items: ["4.1", "4.2"], of: "BATCH", unit: "STUDENTS", needsNoRecords: false },
  /** Left with a certificate or a diploma under multiple exit. */
  LEFT_WITH_CERTIFICATE: { items: ["4.2"], of: "BATCH", unit: "STUDENTS", needsNoRecords: false },
  /** First-year entrants on approved seats, with those who moved in. */
  FIRST_YEAR_ENTRANTS: { items: ["4.1", "4.2"], of: "BATCH", unit: "STUDENTS", needsNoRecords: true },
  SUPERNUMERARY_ENTRANTS: { items: ["4.1", "4.2"], of: "BATCH", unit: "STUDENTS", needsNoRecords: true },
  /** Second-year entrants of the batch, on left-over seats too. */
  LATERAL_ENTRANTS: { items: ["4.2", "4.6", "5.1"], of: "BATCH", unit: "STUDENTS", needsNoRecords: true },
  MULTIPLE_ENTRANTS: { items: ["4.2"], of: "BATCH", unit: "STUDENTS", needsNoRecords: true },
  GRADUATED_IN_TIME: { items: ["4.2"], of: "BATCH", unit: "STUDENTS", needsNoRecords: true },
  APPEARED: { items: ["4.3", "4.4", "4.5"], of: "YEAR", unit: "STUDENTS", needsNoRecords: true },
  WENT_ON: { items: ["4.3", "4.4", "4.5"], of: "YEAR", unit: "STUDENTS", needsNoRecords: true },
  /** The mean of those who went on, on ten points. */
  MEAN_GRADE_POINT: { items: ["4.3", "4.4", "4.5"], of: "YEAR", unit: "GRADE_POINT", needsNoRecords: true },
  FINAL_YEAR_STUDENTS: { items: ["4.6"], of: "BATCH", unit: "STUDENTS", needsNoRecords: true },
  PLACED: { items: ["4.6"], of: "BATCH", unit: "STUDENTS", needsNoRecords: true },
  HIGHER_STUDY: { items: ["4.6"], of: "BATCH", unit: "STUDENTS", needsNoRecords: true },
  OWN_BUSINESS: { items: ["4.6"], of: "BATCH", unit: "STUDENTS", needsNoRecords: true },
  /** Full-time teachers who count, without those of first-year courses only. */
  TEACHERS: { items: ["5.1"], of: "YEAR", unit: "TEACHERS", needsNoRecords: true },
  DOCTORATES: { items: ["5.2"], of: "YEAR", unit: "TEACHERS", needsNoRecords: true },
  /** The highest degree is an M.E. or M.Tech. */
  ENGINEERING_MASTERS: { items: ["5.2"], of: "YEAR", unit: "TEACHERS", needsNoRecords: true },
  PROFESSORS: { items: ["5.3"], of: "YEAR", unit: "TEACHERS", needsNoRecords: true },
  ASSOCIATE_PROFESSORS: { items: ["5.3"], of: "YEAR", unit: "TEACHERS", needsNoRecords: true },
  ASSISTANT_PROFESSORS: { items: ["5.3"], of: "YEAR", unit: "TEACHERS", needsNoRecords: true },
  /** Teachers by whole years of service in this college, in the order of stayingOn.weightsByService. */
  SERVICE_UNDER_1: { items: ["5.5"], of: "YEAR", unit: "TEACHERS", needsNoRecords: true },
  SERVICE_1_TO_2: { items: ["5.5"], of: "YEAR", unit: "TEACHERS", needsNoRecords: true },
  SERVICE_2_TO_3: { items: ["5.5"], of: "YEAR", unit: "TEACHERS", needsNoRecords: true },
  SERVICE_3_TO_4: { items: ["5.5"], of: "YEAR", unit: "TEACHERS", needsNoRecords: true },
  SERVICE_OVER_4: { items: ["5.5"], of: "YEAR", unit: "TEACHERS", needsNoRecords: true },
} as const satisfies Record<string, NbaTypedFigure>;
export type NbaTypedFigureCode = keyof typeof NBA_TYPED_FIGURES;
const typedFigureCodes = Object.keys(NBA_TYPED_FIGURES) as [NbaTypedFigureCode, ...NbaTypedFigureCode[]];

/** The three figures typed for each of 4.3, 4.4 and 4.5 by itself. Any other is typed once, under the first of its items, also where two items use it. */
const TYPED_FOR_EACH_ITEM: readonly NbaTypedFigureCode[] = ["APPEARED", "WENT_ON", "MEAN_GRADE_POINT"];
/** The one figure asked of the department's other courses too, for the students per teacher: their second-year entrants. */
export const NBA_TYPED_OF_OTHER_COURSES = { item: "5.1", figure: "LATERAL_ENTRANTS" } as const;
/** One typed figure of one item and year: of the report's own programme, or of the other one that is named. */
export const nbaFigureSchema = z
  .object({ item: z.string().min(1).max(10), year: firstCalendarYear, figure: z.enum(typedFigureCodes), value: z.number().min(0).max(100_000), programmeId: id.optional() })
  .superRefine((f, ctx) => {
    const spec: NbaTypedFigure = NBA_TYPED_FIGURES[f.figure];
    if (f.programmeId !== undefined && f.figure !== NBA_TYPED_OF_OTHER_COURSES.figure) ctx.addIssue({ code: "custom", path: ["programmeId"], message: "programme" });
    const under: readonly string[] = f.programmeId !== undefined ? [NBA_TYPED_OF_OTHER_COURSES.item] : TYPED_FOR_EACH_ITEM.includes(f.figure) ? spec.items : spec.items.slice(0, 1);
    if (!under.includes(f.item)) ctx.addIssue({ code: "custom", path: ["item"], message: "item" });
    if (spec.unit === "GRADE_POINT" && f.value > 10) ctx.addIssue({ code: "custom", path: ["value"], message: "gradePoint" });
    if ((spec.unit === "STUDENTS" || spec.unit === "TEACHERS") && !Number.isInteger(f.value)) ctx.addIssue({ code: "custom", path: ["value"], message: "whole" });
  });
/** What NbaReport.figuresJson holds. */
export const nbaFiguresSchema = z.array(nbaFigureSchema).max(600);
export type NbaFigure = z.infer<typeof nbaFigureSchema>;

/* What the report's doors take (24 Dec 2026, nba-report.ts); its answers go in through the councils' own worksheetSaveSchema. `programmeId` is the programme's id, or NBA_COLLEGE_SCOPE. */

const setUpParts = nbaSetUpSchema.shape;
/** POST /api/v1/iqac/council/nba/set-up. A part left out stands as it is; on the first save it is taken as suggested. */
export const nbaSetUpSaveSchema = z.object({
  programmeId: id,
  year: firstCalendarYear,
  format: nbaFormatSchema,
  engineeringProgrammeIds: setUpParts.engineeringProgrammeIds.removeDefault().optional(),
  alliedDepartmentIds: setUpParts.alliedDepartmentIds.removeDefault().optional(),
  seatKindsAboveApproved: setUpParts.seatKindsAboveApproved.removeDefault().optional(),
  teachersTakenOff: setUpParts.teachersTakenOff.removeDefault().optional(),
  firstSessions: setUpParts.firstSessions.removeDefault().optional(),
});
export type NbaSetUpSave = z.infer<typeof nbaSetUpSaveSchema>;

/** One typed figure as a form sends it; `value` null takes it back. The rules of nbaFigureSchema hold for both. */
export const nbaFigureSaveSchema = z
  .object({ item: z.string().min(1).max(10), year: firstCalendarYear, figure: z.enum(typedFigureCodes), value: z.number().nullable(), programmeId: id.optional() })
  .superRefine((f, ctx) => {
    const checked = nbaFigureSchema.safeParse({ ...f, value: f.value ?? 0 });
    if (!checked.success) for (const issue of checked.error.issues) ctx.addIssue(issue);
  });
/** POST /api/v1/iqac/council/nba/figures. The figures given replace those; the others stand. */
export const nbaFiguresSaveSchema = z.object({ programmeId: id, year: firstCalendarYear, figures: z.array(nbaFigureSaveSchema).min(1).max(600) });
export type NbaFiguresSave = z.infer<typeof nbaFiguresSaveSchema>;

/* -------------------------------------------------------------------------- */
/* Where the tables come from                                                  */
/* -------------------------------------------------------------------------- */

/** COPY: a copy on another site was read whole. PASSAGES: only lines a search engine showed. NOT_READ: nothing of it was seen. In no case was the Board's own file opened. */
export type NbaFile = { title: string; edition: string; fileName: string; readAs: "COPY" | "PASSAGES" | "NOT_READ"; copies: readonly { address: string; sha256: string; what: string }[] };

/** The Board's files that the tables must be compared with, by the names they have on nbaind.org. */
export const NBA_FILES = {
  FORMAT_TIER1: {
    title: "Self-Assessment Report (SAR) Format, Undergraduate Engineering Programs, GAPC Version 4.0 (TIER-I Institutions)",
    edition: "July 2024",
    fileName: "2-SAR-UG-EG-T1_1 August 2024_Format_20240801124948.pdf",
    readAs: "COPY",
    copies: [
      {
        address: "https://www.gmu.ac.in/assets/downloadmaterial/iqac/NBA%20TIER-1%20MANUAL.pdf",
        sha256: "eed92f4cc59e56ca5e6ee4da3cbdee8c0d1bd6604062752688b2e7cbc4208f6a",
        what: "The blank format, 62 pages, on a university's site.",
      },
    ],
  },
  FORMAT_TIER2: {
    title: "Self-Assessment Report (SAR) Format, Undergraduate Engineering Programs, GAPC Version 4.0 (TIER-II Institution Programs)",
    edition: "January 2025",
    fileName: "2-SAR-UG-EG-T2-14-1-2025_Format_20250115122255.pdf",
    readAs: "COPY",
    copies: [
      {
        address: "https://www.bcrec.ac.in/public/pdf/FinalSAR_29092026.pdf",
        sha256: "5b72a50b788a17ee838196b05a9359d6d45c660e3aa9319479fc4d6b829b47c5",
        what: "The format as filled in by one college, 401 pages, September 2026. The items, marks and rules of Tier II here follow this copy.",
      },
      {
        address: "https://www.lnjpitchapra.ac.in/wp-content/uploads/2026/03/e-NBA_SAR.pdf",
        sha256: "fd2d3a8b303812e028b94696aaae50292868258d585e1835c8a523bb63ce4eac",
        what: "Another college's report, printed from the Board's own e-NBA pages on 12 February 2026, 125 pages. It names no edition, prints other marks for eight items, and gives the marks it worked out, not the rules.",
      },
    ],
  },
  TEACHER_GUIDELINES: {
    title: "Guidelines for Faculty",
    edition: "25 August 2025",
    fileName: "Guidelines for Faculty Updated 25-08-2025_Format_20250827151314.pdf",
    readAs: "PASSAGES",
    copies: [],
  },
  QUESTIONS_AND_ANSWERS: { title: "Questions and answers", edition: "not known", fileName: "FAQ.pdf", readAs: "PASSAGES", copies: [] },
  MANUAL_TIER1: {
    title: "Manual for UG Engineering, Tier I, 2026 edition",
    edition: "21 May 2026, by the file's name",
    fileName: "Manual for UG Engineering Tier I- 2026 Edition_Format_20260521165316.pdf",
    readAs: "PASSAGES",
    copies: [],
  },
  EVALUATION_TIER2: {
    title: "Evaluation guidelines, UG engineering, Tier II",
    edition: "24 December 2025, by the file's name",
    fileName: "7-Evaluation Guidelines -UG-Eng-T2-24-12-25.pdf",
    readAs: "PASSAGES",
    copies: [],
  },
} as const satisfies Record<string, NbaFile>;
export type NbaFileKey = keyof typeof NBA_FILES;

/** The files a person must have compared before a format is opened. */
export const NBA_FORMAT_FILES: Record<NbaFormat, readonly NbaFileKey[]> = {
  TIER1_2024: ["FORMAT_TIER1", "TEACHER_GUIDELINES", "QUESTIONS_AND_ANSWERS", "MANUAL_TIER1"],
  TIER2_2025: ["FORMAT_TIER2", "TEACHER_GUIDELINES", "QUESTIONS_AND_ANSWERS", "EVALUATION_TIER2"],
};

/** What the copies leave open, for the person who compares: the item ("" for the whole format) and what to look for. */
export const NBA_OPEN_POINTS: readonly { format: NbaFormat; item: string; look: string }[] = [
  { format: "TIER1_2024", item: "4.1", look: "Page 23 prints two rules: 20 × the average, and a table in steps. The table is followed. A Tier II report printed by the Board's own pages in February 2026 follows the table too (63.33 % gave 11.00)." },
  { format: "TIER1_2024", item: "4.2", look: "No limit is printed for a batch above 100 %. In that Tier II report a batch of 104.55 % went into the mean as it was." },
  { format: "TIER1_2024", item: "5.2", look: "No limit is printed beside the formula; the mean is held at the item's 25 marks, and a single year is not held." },
  { format: "TIER1_2024", item: "6.2.6", look: "The steps for money received leave out 1 to 2 lakh; it is read as no marks. No rule is printed for the 2 marks for money used." },
  { format: "TIER1_2024", item: "9.1", look: "The third line of the worked example weighs engineering science at 0.3, all other lines and the formula at 0.2. 0.2 is followed." },
  { format: "TIER2_2025", item: "1.4.1", look: "15 marks here and 10 for 1.4.2 in the copy followed; the other copy prints 10 and 15." },
  { format: "TIER2_2025", item: "1.5", look: "10 marks in the copy followed; the other copy prints 5 in the heading and 10 under it. Only 10 brings Criterion 1 to 120." },
  { format: "TIER2_2025", item: "4.1", look: "Page 183 prints the second rule as 'Average ER * 100', which would give up to 100 marks; it is read as Tier I prints it, 20 × the average ÷ 100. The table in steps is followed, so no mark rests on it." },
  { format: "TIER2_2025", item: "4.2", look: "No limit is printed for a batch above 100 %; the other copy took 104.55 % into the mean as it was." },
  { format: "TIER2_2025", item: "5.1", look: "The steps are missing from both copies and taken from Tier I. A search engine's passage of the Board's own Tier II file shows the same first steps and the same limits, and the other copy gives 18 marks for 19.20 students to a teacher, as Tier I's steps do." },
  { format: "TIER2_2025", item: "5.2", look: "No limit is printed beside the formula. The copy followed took a year of 26.90 into its mean as it was." },
  { format: "TIER2_2025", item: "5.3", look: "The other copy prints 24.00 marks for averages of 0.67, 0.67 and 9.00 against 1, 2 and 6, where the printed formula gives 18.33: its pages seem to round the averages up first. The formula is followed." },
  { format: "TIER2_2025", item: "5.5", look: "The copy followed counts the running year and the two before it, in the department alone; the other copy counts the three years before the running one, with the allied departments, as Tier I does. The other copy also rounds each year to a whole number." },
  { format: "TIER2_2025", item: "6.2.1", look: "10 marks, and 10 for 6.2.5 (6 received, 4 used), in the copy followed; the other copy prints 15 and 5 (3 and 2)." },
  { format: "TIER2_2025", item: "6.2.5", look: "The steps for money received leave out 1 to 2 lakh; it is read as no marks. No rule is printed for the 4 marks for money used." },
  { format: "TIER2_2025", item: "7.1", look: "50 marks, and 10 for 7.5, in the copy followed; the other copy prints 40 and 20, as Tier I. A search engine's passage of the Board's own Tier II file gives 7.1 as 50." },
  { format: "TIER2_2025", item: "8.3", look: "10 marks, and 15 for 8.4, in the copy followed; the other copy prints 15 and 10, as Tier I." },
  { format: "TIER2_2025", item: "9.1", look: "The first step reads 'above 80 %' and the second '70 % to under 80': exactly 80 has no step. It is read as 5 marks." },
];

/* -------------------------------------------------------------------------- */
/* The gate                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * What a person writes down after opening one of the Board's files in a browser and comparing it with our table of one
 * format, line by line: the file's name as it was on the site, its sha256, the day, their own name, and the format's
 * nbaTableHash as it was when they had finished correcting the table.
 */
export type NbaComparison = { file: string; sha256: string; day: string; by: string; tableHash: string };

/**
 * THE RECORD OF COMPARISON. Empty: nobody has compared any of these files yet.
 * ⚠ ONLY A PERSON WHO HAS DONE THE COMPARISON FILLS A LINE IN, and a program that writes code never does. There is no
 * setting, no operator's switch and no date that opens the report instead. A file that serves both formats is compared,
 * and written down, once for each.
 */
export const NBA_COMPARISONS: Record<NbaFormat, Partial<Record<NbaFileKey, NbaComparison | null>>> = {
  TIER1_2024: { FORMAT_TIER1: null, TEACHER_GUIDELINES: null, QUESTIONS_AND_ANSWERS: null, MANUAL_TIER1: null },
  TIER2_2025: { FORMAT_TIER2: null, TEACHER_GUIDELINES: null, QUESTIONS_AND_ANSWERS: null, EVALUATION_TIER2: null },
};

/** All of a format that a person compares: numbers, words, marks, steps and rules. Pages, copies and open points are notes about the reading and are left out. */
export type NbaTable = { criteria: readonly NbaCriterion[]; headings: readonly NbaHeading[]; items: readonly NbaItem[]; rules: NbaRules; dates: typeof NBA_DATES };
export const nbaTable = (format: NbaFormat): NbaTable => ({ criteria: NBA_CRITERIA, headings: NBA_HEADINGS[format], items: NBA_ITEMS[format], rules: NBA_RULES[format], dates: NBA_DATES });

/** The value as text with every object's names in alphabetical order, so that moving a line of code about changes nothing. */
function steadyText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(steadyText).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${steadyText(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Sixteen characters that change when a table changes. It has only to notice a change, not to withstand anybody, so it
 * is a plain sum of the text (cyrb53's two halves) that needs no library on the phone.
 */
export function nbaTableHashOf(table: NbaTable): string {
  const text = steadyText({ ...table, items: table.items.map(({ page: _page, seen: _seen, otherCopyMarks: _other, ...compared }) => compared) });
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [b, a].map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
}
export const nbaTableHash = (format: NbaFormat): string => nbaTableHashOf(nbaTable(format));

/** Whether these records show every file of the format compared, with the table as it is now. The gate below asks it of the real record; only a test asks it of another. */
export function nbaComparisonsStand(format: NbaFormat, records: Partial<Record<NbaFileKey, NbaComparison | null>>, table: NbaTable): boolean {
  const hash = nbaTableHashOf(table);
  return NBA_FORMAT_FILES[format].every((key) => {
    const r = records[key];
    return !!r && r.file.trim() !== "" && r.by.trim() !== "" && /^[0-9a-f]{64}$/.test(r.sha256) && isRealDateKey(r.day) && r.tableHash === hash;
  });
}

/** True only when a person has compared every file of this format and nothing in its table has changed since. While it is false a college is given the former format. */
export const nbaReportOpen = (format: NbaFormat): boolean => nbaComparisonsStand(format, NBA_COMPARISONS[format], nbaTable(format));
