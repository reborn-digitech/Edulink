import { z } from "zod";

/**
 * THE NAAC FRAMEWORK AS DATA (the IQAC module, 4 October 2026).
 *
 * WHAT THIS FILE IS. The National Assessment and Accreditation Council's
 * Revised Accreditation Framework as a college is graded on it: seven
 * criteria, their key indicators (KIs) and the metrics under each, every
 * metric quantitative (QN: a figure the college's own rows yield) or
 * qualitative (QL: a write-up the peer team reads, which the IQAC
 * coordinator scores 0–4 here with evidence attached). The predictor
 * (apps/web/src/lib/iqac-rules.ts) reads it; nothing else decides a weight.
 *
 * TWO EDITIONS (23 December 2026). `AFFILIATED_2023` and `AUTONOMOUS_2023` are the council's own lists, entered from its
 * manuals of 2023 (their sources stand above them, below): the estimate and the self-study read these for every cycle
 * opened from now on. `AFFILIATED_UG` and `AUTONOMOUS` are the older lists the platform began with: the yearly report
 * (AQAR) keeps their numbers and words, and a cycle opened on one keeps it until the coordinator moves it.
 *
 * SOURCES OF THE OLDER LISTS, DATED.
 *   - Criterion and KI weights per institution type: the tabulation of the
 *     revised NAAC manuals of 21 December 2022 (AKS University IQAC,
 *     "Distribution of Weightages across KIs of all 7 NAAC Criteria", read
 *     4 October 2026). Affiliated UG college 100/350/110/100/140/100/100;
 *     autonomous college 150/300/150/100/100/100/100; both total 1,000.
 *     That tabulation prints 19 for the affiliated UG college's research
 *     publications KI, which does not add up to its own criterion total of
 *     110; this file uses 15, which does.
 *   - Metric texts and metric weights inside a KI: the affiliated/constituent
 *     college manual (as reduced in January 2022) and the autonomous college
 *     manual, as reconstructed by the builder from the published SSR and AQAR
 *     formats. The KI totals are exact; THE SPLIT OF A KI'S WEIGHT BETWEEN ITS
 *     METRICS MUST BE CHECKED AGAINST THE MANUAL by the coordinator before
 *     the figures are relied on (the report of 4 October 2026 lists this as
 *     untested). The brief counted 55 affiliated metrics and 107 autonomous;
 *     this file carries the metrics a college is scored on that the builder
 *     could source, and `NAAC_FRAMEWORKS[...].metrics.length` is the honest
 *     count.
 *   - The grading table: the Revised Accreditation Framework's CGPA ranges
 *     (A++ 3.51–4.00 … D ≤ 1.50, not accredited).
 *   - The binary and maturity-based levels: NAAC's public notice of
 *     22 April 2026 says the framework is not yet launched and its manuals
 *     are unpublished. `BINARY_MATURITY` is a slot with no metrics until they
 *     are.
 *
 * WORDING. A metric's `text` is NAAC's own wording in English, printed the
 * way the SSR and the AQAR print it, so the coordinator matches it to the
 * portal's field word for word — the same reason the ESIC and EPFO column
 * names stay as those bodies print them. Every sentence the app says ABOUT a
 * metric is a dictionary key.
 *
 * NEVER A PROMISE. The platform does not score for NAAC. On the lists of 2023 a
 * quantitative metric's 0–4 is read on the five bands of the council's own
 * benchmark sheet (NAAC_SCALES); on the older lists it is the platform's
 * reading against a benchmark of its own. The qualitative ones are the
 * coordinator's own provisional judgement.
 */

export const NAAC_FRAMEWORK_CODES = ["AFFILIATED_UG", "AUTONOMOUS", "BINARY_MATURITY"] as const;
export const naacFrameworkSchema = z.enum(NAAC_FRAMEWORK_CODES);
export type NaacFrameworkCode = z.infer<typeof naacFrameworkSchema>;
/**
 * The metric lists a cycle can hold (AccreditationCycle.framework). An installed phone parses `framework` by the three
 * codes above, so a list of 2023 goes out under its older code with `edition` beside it (OLDER_LIST).
 */
export const NAAC_LIST_CODES = [...NAAC_FRAMEWORK_CODES, "AFFILIATED_2023", "AUTONOMOUS_2023"] as const;
export type NaacListCode = (typeof NAAC_LIST_CODES)[number];
/** The older list of the same kind of college: the yearly report's, and the code an installed phone knows. */
export const OLDER_LIST: Record<NaacListCode, NaacFrameworkCode> = { AFFILIATED_UG: "AFFILIATED_UG", AUTONOMOUS: "AUTONOMOUS", BINARY_MATURITY: "BINARY_MATURITY", AFFILIATED_2023: "AFFILIATED_UG", AUTONOMOUS_2023: "AUTONOMOUS" };
/** The list of 2023 a cycle on an older one can be moved to. */
export const NEWER_LIST: Partial<Record<NaacListCode, NaacListCode>> = { AFFILIATED_UG: "AFFILIATED_2023", AUTONOMOUS: "AUTONOMOUS_2023" };

export const NAAC_METRIC_KINDS = ["QN", "QL"] as const;
export type NaacMetricKind = (typeof NAAC_METRIC_KINDS)[number];

/** Over which years a metric's figure is read: the assessment's five years, the latest completed year, or as things stand now. */
export const NAAC_WINDOWS = ["FIVE_YEARS", "LATEST_YEAR", "CURRENT"] as const;
export type NaacWindow = (typeof NAAC_WINDOWS)[number];

/**
 * Every quantitative metric's formula, by id. The function behind each is in
 * apps/web/src/lib/iqac-rules.ts (`FORMULAS`), a pure function of the inputs
 * named there; where the inputs come from is apps/web/src/lib/iqac-facts.ts.
 */
export const NAAC_FORMULA_IDS = [
  "VALUE_ADDED_COURSES",
  "VALUE_ADDED_ENROLMENT_PCT",
  "PROJECT_WORK_PCT",
  "FEEDBACK_STAKEHOLDERS",
  "FEEDBACK_PROCESS",
  "SYLLABUS_REVISION_PCT",
  "EMPLOYABILITY_COURSES_PCT",
  "NEW_COURSES_PCT",
  "CBCS_PCT",
  "ENROLMENT_PCT",
  "RESERVED_SEATS_PCT",
  "STUDENT_TEACHER_RATIO",
  "MENTOR_RATIO",
  "FULLTIME_VS_SANCTIONED_PCT",
  "PHD_NET_PCT",
  "TEACHING_EXPERIENCE",
  "TEACHER_AWARDS_PCT",
  "RESULT_DAYS",
  "EVAL_GRIEVANCE_PCT",
  "PASS_PCT",
  "SSS",
  "SEED_MONEY",
  "RESEARCH_GRANTS",
  "IPR_WORKSHOPS",
  "PAPERS_PER_TEACHER",
  "BOOKS_PER_TEACHER",
  "CONSULTANCY_REVENUE",
  "EXTENSION_AWARDS",
  "EXTENSION_PROGRAMMES",
  "EXTENSION_STUDENT_PCT",
  "COLLABORATIONS",
  "MOUS",
  "INFRA_EXPENDITURE_PCT",
  "STUDENT_COMPUTER_RATIO",
  "BANDWIDTH",
  "MAINTENANCE_EXPENDITURE_PCT",
  "SCHOLARSHIP_PCT",
  "CAPACITY_BUILDING",
  "CAREER_GUIDANCE_PCT",
  "GRIEVANCE_MECHANISM",
  "PROGRESSION_PCT",
  "COMPETITIVE_EXAMS_PCT",
  "STUDENT_AWARDS",
  "EVENTS_PER_YEAR",
  "EGOVERNANCE",
  "TEACHER_SUPPORT_PCT",
  "FDP_PCT",
  "QA_INITIATIVES",
  "GREEN_FACILITIES",
  "QUALITY_AUDITS",
] as const;
export const naacFormulaIdSchema = z.enum(NAAC_FORMULA_IDS);
/** The formulas only the lists of 2023 ask for. An installed phone parses a metric's `formula` by the ids above, so these never go out in it. */
export const NAAC_FORMULA_IDS_2023 = [
  "WORKSHOPS_HELD",
  "PROJECT_PROGRAMMES_PCT",
  "PHD_PCT",
  "TEACHERS_STAYED_PCT",
  "SEED_GRANTS",
  "PAPERS_PER_TEACHER_ONCE",
  "BOOKS_PER_TEACHER_ONCE",
  "BOOK_CHAPTERS_PER_TEACHER",
  "EXAMS_OF_THE_REST_PCT",
  "EVENT_KINDS",
  "TEACHERS_IN_FDP_PCT",
  "QUALITY_INITIATIVES",
  "ENERGY_FACILITIES",
  "WATER_FACILITIES",
] as const;
export type NaacFormulaId = z.infer<typeof naacFormulaIdSchema> | (typeof NAAC_FORMULA_IDS_2023)[number];

export type NaacCriterion = { code: string; name: string };
export type NaacKeyIndicator = { code: string; criterion: string; name: string; weight: number };
export type NaacMetric = { code: string; ki: string; kind: NaacMetricKind; weight: number; text: string; formula: NaacFormulaId | null; window: NaacWindow;
  /** A QL metric of 2023 whose write-up is the same question as this one of the older list: a score given there is carried over when a cycle is moved. */
  was?: string;
  /** The older list's questions this write-up answers in the yearly report, where that is not `was` alone: 2023 joined some and cut others in two. */
  yearly?: readonly string[];
  /** A QN metric that can have no score, and why: the platform does not hold the figure, or the benchmark sheet's bands are for another figure than the manual's. */
  without?: "NOT_HELD" | "OTHER_FIGURE";
};
export type NaacFramework = { code: NaacListCode; criteria: (NaacCriterion & { weight: number })[]; keyIndicators: NaacKeyIndicator[]; metrics: NaacMetric[]; note: string | null; /** Which of NAAC's metric lists this is, as the manual dates it ("2023"); absent on the list the platform began with. */ edition?: string };

/**
 * How a metric's value becomes 0 to 4: the shapes apps/web/src/lib/iqac-rules.ts reads (`Scale`), here so that a
 * framework can carry its own. `count` and `percent` are the value over the benchmark; `bands` are NAAC's own steps,
 * each from its lowest value up. `steps` are bands with both their edges, for a scale that falls or leaves something
 * out: `from` and `to` belong to the band, `over` and `under` do not. A value in no band has no score.
 */
export type NaacStep = { from?: number; over?: number; to?: number; under?: number; score: number };
export type NaacScale =
  | { type: "percent" | "count"; benchmark: number }
  | { type: "lowBetter"; benchmark: number; zeroBest?: true }
  | { type: "linearLow"; zeroAt: number }
  | { type: "options" }
  | { type: "bands"; bands: readonly (readonly [number, number])[] }
  | { type: "steps"; steps: readonly NaacStep[] }
  | { type: "direct" };
/** The five bands of a figure where more is better: what 4, 3, 2 and 1 begin at; below the last, 0. Two bands share an edge on the sheet, and its ends (">= 80", "< 30") put the edge in the upper one. */
const rising = (four: number, three: number, two: number, one: number): NaacScale => ({ type: "bands", bands: [[four, 4], [three, 3], [two, 2], [one, 1]] });
/** The same where the sheet gives 1 for any figure above 0 ("> 0"), however small. */
const risingFromNone = (four: number, three: number, two: number): NaacScale => ({ type: "steps", steps: [{ from: four, score: 4 }, { from: three, under: four, score: 3 }, { from: two, under: three, score: 2 }, { over: 0, under: two, score: 1 }, { to: 0, score: 0 }] });

/**
 * THE COUNCIL'S OWN BANDS, by metric list. A metric with no line here keeps the platform's reading (iqac-rules.ts), as
 * every metric of the older lists does; the options (A = 4 to E = 0) and the survey's mean need none.
 *   AFFILIATED_2023: "Appendix-B, Recommended Benchmark along with the earlier Benchmarks for the QnMs of
 *     Affiliated/Constituent College Manual", file of 5 December 2022.
 *   AUTONOMOUS_2023: "Benchmark Document – Autonomous Colleges", which prints no date; used with the manual of 2023.
 * Read by eye in both sheets on 23 December 2026. Left without a band on purpose, because the sheet does not say:
 *   - 3.5.1 autonomous, consultancy above 30 and under 35 lakh: the sheet goes from "25-30" to ">=35", so 30 itself stands in one band alone;
 *   - 2.2.1 affiliated, exactly 30 or exactly 40 students a teacher: each stands in two bands, and the sheet's two ends
 *     ("< 20", "> 50") put a shared edge on opposite sides.
 * 2.7.1, the students' survey, is on neither sheet: its questions are answered 4 to 0, and the mean is read as it stands.
 */
export const NAAC_SCALES: Partial<Record<NaacListCode, Partial<Record<NaacFormulaId, NaacScale>>>> = {
  AFFILIATED_2023: {
    VALUE_ADDED_COURSES: rising(25, 15, 5, 1),
    VALUE_ADDED_ENROLMENT_PCT: rising(50, 35, 20, 10),
    PROJECT_WORK_PCT: rising(35, 20, 10, 5),
    ENROLMENT_PCT: rising(80, 60, 40, 30),
    RESERVED_SEATS_PCT: rising(80, 60, 50, 40),
    STUDENT_TEACHER_RATIO: { type: "steps", steps: [{ under: 20, score: 4 }, { from: 20, under: 30, score: 3 }, { over: 30, under: 40, score: 2 }, { over: 40, to: 50, score: 1 }, { over: 50, score: 0 }] },
    FULLTIME_VS_SANCTIONED_PCT: rising(75, 65, 50, 40),
    PHD_NET_PCT: rising(75, 60, 50, 30),
    PASS_PCT: rising(90, 80, 70, 60),
    RESEARCH_GRANTS: rising(15, 10, 5, 1),
    WORKSHOPS_HELD: rising(40, 30, 20, 5),
    PAPERS_PER_TEACHER_ONCE: risingFromNone(10, 5, 3),
    BOOKS_PER_TEACHER_ONCE: risingFromNone(10, 5, 3),
    EXTENSION_PROGRAMMES: rising(40, 20, 10, 5),
    MOUS: rising(20, 15, 10, 1),
    INFRA_EXPENDITURE_PCT: rising(25, 10, 5, 1),
    STUDENT_COMPUTER_RATIO: { type: "steps", steps: [{ to: 5, score: 4 }, { over: 5, to: 15, score: 3 }, { over: 15, to: 30, score: 2 }, { over: 30, to: 40, score: 1 }, { over: 40, score: 0 }] },
    MAINTENANCE_EXPENDITURE_PCT: rising(25, 20, 10, 1),
    SCHOLARSHIP_PCT: rising(70, 60, 50, 40),
    CAREER_GUIDANCE_PCT: rising(40, 30, 20, 5),
    PROGRESSION_PCT: rising(60, 40, 30, 10),
    EXAMS_OF_THE_REST_PCT: rising(10, 7, 4, 1),
    STUDENT_AWARDS: rising(30, 20, 10, 5),
    EVENTS_PER_YEAR: rising(30, 20, 10, 5),
    TEACHER_SUPPORT_PCT: rising(50, 40, 20, 5),
    FDP_PCT: rising(50, 40, 30, 10),
  },
  AUTONOMOUS_2023: {
    NEW_COURSES_PCT: rising(20, 15, 10, 5),
    VALUE_ADDED_COURSES: rising(50, 40, 20, 5),
    PROJECT_PROGRAMMES_PCT: rising(80, 60, 40, 20),
    ENROLMENT_PCT: rising(90, 80, 70, 50),
    RESERVED_SEATS_PCT: rising(80, 70, 50, 40),
    STUDENT_TEACHER_RATIO: { type: "steps", steps: [{ under: 20, score: 4 }, { from: 20, under: 30, score: 3 }, { from: 30, under: 50, score: 2 }, { from: 50, under: 60, score: 1 }, { from: 60, score: 0 }] },
    FULLTIME_VS_SANCTIONED_PCT: rising(90, 80, 70, 50),
    PHD_PCT: rising(70, 60, 50, 40),
    TEACHING_EXPERIENCE: rising(15, 12, 9, 6),
    TEACHERS_STAYED_PCT: rising(80, 70, 60, 50),
    RESULT_DAYS: { type: "steps", steps: [{ under: 20, score: 4 }, { from: 20, under: 30, score: 3 }, { from: 30, under: 40, score: 2 }, { from: 40, under: 50, score: 1 }, { from: 50, score: 0 }] },
    EVAL_GRIEVANCE_PCT: { type: "steps", steps: [{ under: 1, score: 4 }, { from: 1, under: 5, score: 3 }, { from: 5, under: 10, score: 2 }, { from: 10, under: 15, score: 1 }, { from: 15, score: 0 }] },
    PASS_PCT: rising(90, 80, 70, 60),
    SEED_GRANTS: rising(20, 10, 5, 1),
    RESEARCH_GRANTS: rising(50, 40, 20, 10),
    PAPERS_PER_TEACHER_ONCE: rising(5, 3, 2, 1),
    BOOK_CHAPTERS_PER_TEACHER: rising(8, 5, 3, 1),
    CONSULTANCY_REVENUE: { type: "steps", steps: [{ from: 35, score: 4 }, { from: 25, to: 30, score: 3 }, { from: 15, under: 25, score: 2 }, { from: 5, under: 15, score: 1 }, { under: 5, score: 0 }] },
    EXTENSION_PROGRAMMES: rising(75, 60, 40, 10),
    MOUS: rising(30, 20, 10, 5),
    INFRA_EXPENDITURE_PCT: rising(35, 25, 15, 5),
    STUDENT_COMPUTER_RATIO: { type: "steps", steps: [{ to: 5, score: 4 }, { over: 5, to: 10, score: 3 }, { over: 10, to: 15, score: 2 }, { over: 15, to: 25, score: 1 }, { over: 25, score: 0 }] },
    MAINTENANCE_EXPENDITURE_PCT: rising(30, 20, 10, 5),
    SCHOLARSHIP_PCT: rising(60, 50, 40, 20),
    PROGRESSION_PCT: rising(80, 60, 40, 20),
    COMPETITIVE_EXAMS_PCT: rising(1, 0.8, 0.6, 0.4),
    STUDENT_AWARDS: rising(50, 40, 20, 5),
    TEACHER_SUPPORT_PCT: rising(50, 40, 25, 10),
    TEACHERS_IN_FDP_PCT: rising(50, 40, 25, 10),
    // 6.5.3 is graded by the manual's six options, any five or more being A and one alone E; the sheet lists five.
    QUALITY_INITIATIVES: rising(5, 4, 3, 2),
  },
};

export const NAAC_CRITERIA: NaacCriterion[] = [
  { code: "1", name: "Curricular Aspects" },
  { code: "2", name: "Teaching-Learning and Evaluation" },
  { code: "3", name: "Research, Innovations and Extension" },
  { code: "4", name: "Infrastructure and Learning Resources" },
  { code: "5", name: "Student Support and Progression" },
  { code: "6", name: "Governance, Leadership and Management" },
  { code: "7", name: "Institutional Values and Best Practices" },
];

const QL = (code: string, weight: number, text: string, window: NaacWindow = "CURRENT"): Omit<NaacMetric, "ki"> => ({ code, kind: "QL", weight, text, formula: null, window });
const QN = (code: string, weight: number, formula: NaacFormulaId, text: string, window: NaacWindow = "FIVE_YEARS"): Omit<NaacMetric, "ki"> => ({ code, kind: "QN", weight, text, formula, window });

/** A QL metric of 2023 that asks what an older one asked (`was`). */
const SAME = (was: string, code: string, weight: number, text: string): Omit<NaacMetric, "ki"> => ({ ...QL(code, weight, text), was });
/** A QN metric of 2023 that takes no score here. */
const NONE = (code: string, weight: number, text: string, window: NaacWindow = "FIVE_YEARS", without: NaacMetric["without"] = "NOT_HELD"): Omit<NaacMetric, "ki"> => ({ code, kind: "QN", weight, text, formula: null, window, without });

type KiSpec = { code: string; name: string; metrics: Omit<NaacMetric, "ki">[] };

function build(code: NaacListCode, kis: KiSpec[]): NaacFramework {
  const keyIndicators = kis.map((k) => ({ code: k.code, criterion: k.code.split(".")[0]!, name: k.name, weight: k.metrics.reduce((a, m) => a + m.weight, 0) }));
  const criteria = NAAC_CRITERIA.map((c) => ({ ...c, weight: keyIndicators.filter((k) => k.criterion === c.code).reduce((a, k) => a + k.weight, 0) }));
  return { code, criteria, keyIndicators, metrics: kis.flatMap((k) => k.metrics.map((m) => ({ ...m, ki: k.code }))), note: null };
}

/* Shared wording: the same metric in both manuals. */
const T = {
  crossCutting: "Institution integrates crosscutting issues relevant to Professional Ethics, Gender, Human Values, Environment and Sustainability into the Curriculum",
  valueAdded: "Number of Certificate/Value added courses offered and online courses of MOOCs, SWAYAM, NPTEL etc. where the students of the institution have enrolled and successfully completed during the last five years",
  valueAddedPct: "Percentage of students enrolled in Certificate/Value added courses and also completed online courses of MOOCs, SWAYAM, NPTEL etc. as against the total number of students during the last five years",
  projects: "Percentage of students undertaking project work/field work/internships (data for the latest completed academic year)",
  feedback: "Institution obtains feedback on the syllabus and its transaction at the institution from the following stakeholders: Students, Teachers, Employers, Alumni",
  feedbackProcess: "Feedback process of the Institution: collected, analysed, action taken and made available on the website",
  enrolment: "Enrolment percentage (average during the last five years)",
  reserved: "Percentage of seats filled against seats reserved for various categories (SC, ST, OBC, Divyangjan, etc.) as per applicable reservation policy (average during the last five years)",
  learners: "The institution assesses the learning levels of the students and organises special programmes for advanced learners and slow learners",
  ratio: "Student – Full time teacher ratio (data for the latest completed academic year)",
  studentCentric: "Student centric methods, such as experiential learning, participative learning and problem solving methodologies are used for enhancing learning experiences",
  ict: "Teachers use ICT enabled tools including online resources for effective teaching and learning process",
  mentor: "Ratio of students to mentor for academic and other related issues (data for the latest completed academic year)",
  sanctioned: "Percentage of full-time teachers against sanctioned posts (average during the last five years)",
  phd: "Percentage of full-time teachers with NET/SET/SLET/Ph.D./D.M./M.Ch./D.N.B Superspeciality/D.Sc./D.Litt. (average during the last five years)",
  experience: "Average teaching experience of full time teachers in the same institution (data for the latest completed academic year in number of years)",
  outcomesStated: "Programme Outcomes (POs) and Course Outcomes (COs) for all Programmes offered by the institution are stated and displayed on website and attainment of POs and COs are evaluated",
  outcomesAttained: "Attainment of POs and COs are evaluated; the institution describes the method of measuring the level of attainment",
  pass: "Pass percentage of students during the last five years (excluding backlog students)",
  sss: "Online Student Satisfaction Survey regarding teaching learning process",
  grants: "Grants received from Government and non-governmental agencies for research projects / endowments in the institution during the last five years (INR in lakhs)",
  papers: "Number of research papers published per teacher in the Journals notified on UGC CARE list during the last five years",
  books: "Number of books and chapters in edited volumes/books published and papers published in national/international conference proceedings per teacher during the last five years",
  extensionQl: "Extension activities are carried out in the neighbourhood community, sensitising students to social issues, for their holistic development, and the impact thereof during the last five years",
  extensionAwards: "Awards and recognitions received for extension activities from government / government recognised bodies during the last five years",
  extensionProgrammes: "Number of extension and outreach programmes conducted by the institution through NSS/NCC/Red Cross/YRC etc. (including Government initiated programmes) during the last five years",
  extensionStudents: "Average percentage of students participating in extension activities at 3.3.3 above during the last five years",
  collaborations: "Number of collaborative activities for research, faculty exchange, student exchange/internship, on-the-job training, project work during the last five years",
  mous: "Number of functional MoUs with national/international institutions, universities, industries, corporate houses etc. during the last five years",
  facilities: "The Institution has adequate infrastructure and physical facilities for teaching-learning, viz., classrooms, laboratories, computing equipment, sports, games and cultural activities",
  infra: "Percentage of expenditure, excluding salary, for infrastructure augmentation during the last five years",
  library: "Library is automated using Integrated Library Management System (ILMS), subscription to e-journals, e-books, e-ShodhSindhu, Shodhganga, and the library is optimally used by faculty and students",
  it: "Institution has an IT policy, makes appropriate budgetary provision and updates its IT facilities including Wi-Fi facility",
  computers: "Student – Computer ratio (data for the latest completed academic year)",
  bandwidth: "Bandwidth of internet connection in the Institution (in MBPS)",
  maintenance: "Percentage of expenditure incurred on maintenance of physical and academic support facilities, excluding salary component, during the last five years",
  maintenanceQl: "There are established systems and procedures for maintaining and utilising physical, academic and support facilities",
  scholarships: "Percentage of students benefited by scholarships and freeships provided by the Government and non-government agencies during the last five years",
  capacity: "Capacity building and skills enhancement initiatives taken by the institution: soft skills, language and communication skills, life skills, ICT/computing skills",
  guidance: "Percentage of students benefited by guidance for competitive examinations and career counselling offered by the institution during the last five years",
  grievance: "The Institution has a transparent mechanism for timely redressal of student grievances including sexual harassment and ragging cases",
  progression: "Percentage of placement of outgoing students and students progressing to higher education during the last five years",
  competitive: "Percentage of students qualifying in state/national/international level examinations (NET/SLET/GATE/GMAT/CAT/GRE/TOEFL/Civil Services/State government examinations) during the last five years",
  awards: "Number of awards/medals for outstanding performance in sports/cultural activities at University/State/National/International level during the last five years",
  events: "Average number of sports and cultural events/competitions organised by the institution per year during the last five years",
  alumni: "There is a registered Alumni Association that contributes significantly to the development of the institution through financial and other support services",
  vision: "The governance of the institution is reflective of and in tune with the vision and mission of the institution, with decentralisation and participative management",
  strategic: "The institutional bodies are effective and efficient as visible from policies, administrative setup, appointment and service rules, and the deployment of the strategic plan",
  egov: "Implementation of e-governance in areas of operation: Administration, Finance and Accounts, Student Admission and Support, Examination",
  welfare: "The institution has effective welfare measures and performance appraisal system for teaching and non-teaching staff",
  support: "Percentage of teachers provided with financial support to attend conferences/workshops and towards membership fee of professional bodies during the last five years",
  fdp: "Percentage of teaching and non-teaching staff participating in Faculty Development Programmes (FDP), professional development/administrative training programmes during the last five years",
  finance: "Institutional strategies for mobilisation of funds and the optimal utilisation of resources; regular internal and external financial audits",
  iqac: "Internal Quality Assurance Cell (IQAC) has contributed significantly for institutionalising the quality assurance strategies and processes",
  qa: "Quality assurance initiatives of the institution include: regular IQAC meetings and follow-up action, collaborative quality initiatives, participation in NIRF and other rankings, any other quality audit or accreditation (ISO, NBA)",
  gender: "Measures initiated by the Institution for the promotion of gender equity and the gender audit during the last five years",
  green: "The Institution has facilities and initiatives for alternate sources of energy and energy conservation, waste management, water conservation, green campus initiatives and a disabled-friendly, barrier-free environment",
  audits: "Quality audits on environment and energy regularly undertaken by the institution: green audit, energy audit, environment audit, clean and green campus recognitions",
  inclusive: "Institution's efforts and initiatives in providing an inclusive environment, and sensitisation of students and employees to the constitutional obligations",
  best: "Describe two best practices successfully implemented by the Institution as per NAAC format",
  distinct: "Portray the performance of the Institution in one area distinctive to its priority and thrust",
};

const C4: KiSpec[] = [
  { code: "4.1", name: "Physical Facilities", metrics: [QL("4.1.1", 15, T.facilities), QN("4.1.2", 15, "INFRA_EXPENDITURE_PCT", T.infra)] },
  { code: "4.2", name: "Library as a Learning Resource", metrics: [QL("4.2.1", 20, T.library)] },
  { code: "4.3", name: "IT Infrastructure", metrics: [QL("4.3.1", 15, T.it), QN("4.3.2", 10, "STUDENT_COMPUTER_RATIO", T.computers, "LATEST_YEAR"), QN("4.3.3", 5, "BANDWIDTH", T.bandwidth, "CURRENT")] },
  { code: "4.4", name: "Maintenance of Campus Infrastructure", metrics: [QN("4.4.1", 10, "MAINTENANCE_EXPENDITURE_PCT", T.maintenance), QL("4.4.2", 10, T.maintenanceQl)] },
];
const C6: KiSpec[] = [
  { code: "6.1", name: "Institutional Vision and Leadership", metrics: [QL("6.1.1", 10, T.vision)] },
  { code: "6.2", name: "Strategy Development and Deployment", metrics: [QL("6.2.1", 5, T.strategic), QN("6.2.2", 5, "EGOVERNANCE", T.egov, "CURRENT")] },
  { code: "6.3", name: "Faculty Empowerment Strategies", metrics: [QL("6.3.1", 10, T.welfare), QN("6.3.2", 10, "TEACHER_SUPPORT_PCT", T.support), QN("6.3.3", 10, "FDP_PCT", T.fdp)] },
  { code: "6.4", name: "Financial Management and Resource Mobilization", metrics: [QL("6.4.1", 20, T.finance)] },
  { code: "6.5", name: "Internal Quality Assurance System", metrics: [QL("6.5.1", 15, T.iqac), QN("6.5.2", 15, "QA_INITIATIVES", T.qa, "CURRENT")] },
];
const C7: KiSpec[] = [
  { code: "7.1", name: "Institutional Values and Social Responsibilities", metrics: [QL("7.1.1", 20, T.gender), QN("7.1.2", 10, "GREEN_FACILITIES", T.green, "CURRENT"), QN("7.1.3", 10, "QUALITY_AUDITS", T.audits), QL("7.1.4", 10, T.inclusive)] },
  { code: "7.2", name: "Best Practices", metrics: [QL("7.2.1", 30, T.best)] },
  { code: "7.3", name: "Institutional Distinctiveness", metrics: [QL("7.3.1", 20, T.distinct)] },
];

/** The affiliated / constituent UG college (the manual as reduced in January 2022; KI weights of 21 Dec 2022). */
const AFFILIATED_UG = build("AFFILIATED_UG", [
  { code: "1.1", name: "Curricular Planning and Implementation", metrics: [QL("1.1.1", 20, "The Institution ensures effective curriculum planning and delivery through a well-planned and documented process including Academic calendar and conduct of continuous internal assessment")] },
  { code: "1.2", name: "Academic Flexibility", metrics: [QN("1.2.1", 15, "VALUE_ADDED_COURSES", T.valueAdded), QN("1.2.2", 15, "VALUE_ADDED_ENROLMENT_PCT", T.valueAddedPct)] },
  { code: "1.3", name: "Curriculum Enrichment", metrics: [QL("1.3.1", 10, T.crossCutting), QN("1.3.2", 20, "PROJECT_WORK_PCT", T.projects, "LATEST_YEAR")] },
  { code: "1.4", name: "Feedback System", metrics: [QN("1.4.1", 10, "FEEDBACK_STAKEHOLDERS", T.feedback, "CURRENT"), QN("1.4.2", 10, "FEEDBACK_PROCESS", T.feedbackProcess, "CURRENT")] },
  { code: "2.1", name: "Student Enrollment and Profile", metrics: [QN("2.1.1", 20, "ENROLMENT_PCT", T.enrolment), QN("2.1.2", 20, "RESERVED_SEATS_PCT", T.reserved)] },
  { code: "2.2", name: "Catering to Student Diversity", metrics: [QL("2.2.1", 20, T.learners), QN("2.2.2", 30, "STUDENT_TEACHER_RATIO", T.ratio, "LATEST_YEAR")] },
  { code: "2.3", name: "Teaching-Learning Process", metrics: [QL("2.3.1", 20, T.studentCentric), QL("2.3.2", 20, T.ict), QN("2.3.3", 10, "MENTOR_RATIO", T.mentor, "LATEST_YEAR")] },
  { code: "2.4", name: "Teacher Profile and Quality", metrics: [QN("2.4.1", 20, "FULLTIME_VS_SANCTIONED_PCT", T.sanctioned), QN("2.4.2", 20, "PHD_NET_PCT", T.phd), QN("2.4.3", 20, "TEACHING_EXPERIENCE", T.experience, "LATEST_YEAR")] },
  { code: "2.5", name: "Evaluation Process and Reforms", metrics: [QL("2.5.1", 30, "Mechanism of internal/external assessment is transparent and the grievance redressal system is time-bound and efficient")] },
  { code: "2.6", name: "Student Performance and Learning Outcomes", metrics: [QL("2.6.1", 10, T.outcomesStated), QL("2.6.2", 20, T.outcomesAttained), QN("2.6.3", 30, "PASS_PCT", T.pass)] },
  { code: "2.7", name: "Student Satisfaction Survey", metrics: [QN("2.7.1", 60, "SSS", T.sss, "LATEST_YEAR")] },
  { code: "3.1", name: "Resource Mobilization for Research", metrics: [QN("3.1.1", 15, "RESEARCH_GRANTS", T.grants)] },
  { code: "3.2", name: "Research Publications and Awards", metrics: [QN("3.2.1", 8, "PAPERS_PER_TEACHER", T.papers), QN("3.2.2", 7, "BOOKS_PER_TEACHER", T.books)] },
  { code: "3.3", name: "Extension Activities", metrics: [QL("3.3.1", 20, T.extensionQl), QN("3.3.2", 10, "EXTENSION_AWARDS", T.extensionAwards), QN("3.3.3", 15, "EXTENSION_PROGRAMMES", T.extensionProgrammes), QN("3.3.4", 15, "EXTENSION_STUDENT_PCT", T.extensionStudents)] },
  { code: "3.4", name: "Collaboration", metrics: [QN("3.4.1", 10, "COLLABORATIONS", T.collaborations), QN("3.4.2", 10, "MOUS", T.mous)] },
  ...C4,
  { code: "5.1", name: "Student Support", metrics: [QN("5.1.1", 15, "SCHOLARSHIP_PCT", T.scholarships), QN("5.1.2", 10, "CAPACITY_BUILDING", T.capacity, "CURRENT"), QN("5.1.3", 10, "CAREER_GUIDANCE_PCT", T.guidance), QN("5.1.4", 15, "GRIEVANCE_MECHANISM", T.grievance, "CURRENT")] },
  { code: "5.2", name: "Student Progression", metrics: [QN("5.2.1", 15, "PROGRESSION_PCT", T.progression), QN("5.2.2", 15, "COMPETITIVE_EXAMS_PCT", T.competitive)] },
  { code: "5.3", name: "Student Participation and Activities", metrics: [QN("5.3.1", 25, "STUDENT_AWARDS", T.awards), QN("5.3.2", 25, "EVENTS_PER_YEAR", T.events)] },
  { code: "5.4", name: "Alumni Engagement", metrics: [QL("5.4.1", 10, T.alumni)] },
  ...C6,
  ...C7,
]);

/** The autonomous college (its own manual; KI weights of 21 Dec 2022). */
const AUTONOMOUS = build("AUTONOMOUS", [
  { code: "1.1", name: "Curriculum Design and Development", metrics: [QL("1.1.1", 20, "Curricula developed and implemented have relevance to the local, national, regional and global developmental needs, which is reflected in Programme outcomes (POs), Programme Specific Outcomes (PSOs) and Course Outcomes (COs)"), QN("1.1.2", 15, "SYLLABUS_REVISION_PCT", "Percentage of Programmes where syllabus revision was carried out during the last five years"), QN("1.1.3", 15, "EMPLOYABILITY_COURSES_PCT", "Average percentage of courses having focus on employability/entrepreneurship/skill development offered by the institution during the last five years")] },
  { code: "1.2", name: "Academic Flexibility", metrics: [QN("1.2.1", 20, "NEW_COURSES_PCT", "Percentage of new courses introduced of the total number of courses across all programmes offered during the last five years"), QN("1.2.2", 20, "CBCS_PCT", "Percentage of Programmes in which Choice Based Credit System (CBCS)/elective course system has been implemented", "CURRENT")] },
  { code: "1.3", name: "Curriculum Enrichment", metrics: [QL("1.3.1", 10, T.crossCutting), QN("1.3.2", 10, "VALUE_ADDED_COURSES", "Number of value-added courses for imparting transferable and life skills offered during the last five years"), QN("1.3.3", 10, "VALUE_ADDED_ENROLMENT_PCT", "Average percentage of students enrolled in the value-added courses during the last five years"), QN("1.3.4", 10, "PROJECT_WORK_PCT", "Percentage of students undertaking field projects / research projects / internships (data for the latest completed academic year)", "LATEST_YEAR")] },
  { code: "1.4", name: "Feedback System", metrics: [QN("1.4.1", 10, "FEEDBACK_STAKEHOLDERS", T.feedback, "CURRENT"), QN("1.4.2", 10, "FEEDBACK_PROCESS", T.feedbackProcess, "CURRENT")] },
  { code: "2.1", name: "Student Enrollment and Profile", metrics: [QN("2.1.1", 10, "ENROLMENT_PCT", T.enrolment), QN("2.1.2", 10, "RESERVED_SEATS_PCT", T.reserved)] },
  { code: "2.2", name: "Catering to Student Diversity", metrics: [QL("2.2.1", 15, T.learners), QN("2.2.2", 15, "STUDENT_TEACHER_RATIO", T.ratio, "LATEST_YEAR")] },
  { code: "2.3", name: "Teaching-Learning Process", metrics: [QL("2.3.1", 20, T.studentCentric), QL("2.3.2", 20, T.ict), QN("2.3.3", 10, "MENTOR_RATIO", T.mentor, "LATEST_YEAR")] },
  { code: "2.4", name: "Teacher Profile and Quality", metrics: [QN("2.4.1", 15, "FULLTIME_VS_SANCTIONED_PCT", T.sanctioned), QN("2.4.2", 15, "PHD_NET_PCT", T.phd), QN("2.4.3", 10, "TEACHING_EXPERIENCE", T.experience, "LATEST_YEAR"), QN("2.4.4", 10, "TEACHER_AWARDS_PCT", "Percentage of full time teachers who received awards, recognition, fellowships at State, National, International level from Government/recognised bodies during the last five years")] },
  { code: "2.5", name: "Evaluation Process and Reforms", metrics: [QN("2.5.1", 15, "RESULT_DAYS", "Average number of days from the date of last semester-end/year-end examination till the declaration of results during the last five years"), QN("2.5.2", 15, "EVAL_GRIEVANCE_PCT", "Percentage of student complaints/grievances about evaluation against the total number of students appeared in the examinations during the last five years"), QL("2.5.3", 10, "IT integration and reforms in the examination procedures and processes including Continuous Internal Assessment (CIA) have brought in considerable improvement in the Examination Management System (EMS) of the Institution"), QL("2.5.4", 10, "Status of automation of Examination division along with approved examination manual")] },
  { code: "2.6", name: "Student Performance and Learning Outcomes", metrics: [QL("2.6.1", 10, T.outcomesStated), QL("2.6.2", 15, T.outcomesAttained), QN("2.6.3", 25, "PASS_PCT", T.pass)] },
  { code: "2.7", name: "Student Satisfaction Survey", metrics: [QN("2.7.1", 50, "SSS", T.sss, "LATEST_YEAR")] },
  { code: "3.1", name: "Promotion of Research and Facilities", metrics: [QL("3.1.1", 10, "The institution's research facilities are frequently updated and there is a well defined policy for promotion of research which is uploaded on the institutional website and implemented"), QN("3.1.2", 10, "SEED_MONEY", "The institution provides seed money to its teachers for research (amount in INR lakhs during the last five years)")] },
  { code: "3.2", name: "Resource Mobilization for Research", metrics: [QN("3.2.1", 10, "RESEARCH_GRANTS", T.grants)] },
  { code: "3.3", name: "Innovation Ecosystem", metrics: [QL("3.3.1", 5, "Institution has created an ecosystem for innovations, creation and transfer of knowledge supported by dedicated centres for research, entrepreneurship, community orientation, incubation, etc."), QN("3.3.2", 5, "IPR_WORKSHOPS", "Number of workshops/seminars conducted on Intellectual Property Rights (IPR) and Industry-Academia Innovative practices during the last five years")] },
  { code: "3.4", name: "Research Publications and Awards", metrics: [QN("3.4.1", 15, "PAPERS_PER_TEACHER", T.papers), QN("3.4.2", 15, "BOOKS_PER_TEACHER", T.books)] },
  { code: "3.5", name: "Consultancy", metrics: [QN("3.5.1", 10, "CONSULTANCY_REVENUE", "Revenue generated from consultancy and corporate training during the last five years (INR in lakhs)")] },
  { code: "3.6", name: "Extension Activities", metrics: [QL("3.6.1", 15, T.extensionQl), QN("3.6.2", 10, "EXTENSION_AWARDS", T.extensionAwards), QN("3.6.3", 15, "EXTENSION_PROGRAMMES", T.extensionProgrammes), QN("3.6.4", 10, "EXTENSION_STUDENT_PCT", "Average percentage of students participating in extension activities at 3.6.3 above during the last five years")] },
  { code: "3.7", name: "Collaboration", metrics: [QN("3.7.1", 10, "COLLABORATIONS", T.collaborations), QN("3.7.2", 10, "MOUS", T.mous)] },
  ...C4,
  { code: "5.1", name: "Student Support", metrics: [QN("5.1.1", 10, "SCHOLARSHIP_PCT", T.scholarships), QN("5.1.2", 5, "CAPACITY_BUILDING", T.capacity, "CURRENT"), QN("5.1.3", 5, "CAREER_GUIDANCE_PCT", T.guidance), QN("5.1.4", 10, "GRIEVANCE_MECHANISM", T.grievance, "CURRENT")] },
  { code: "5.2", name: "Student Progression", metrics: [QN("5.2.1", 15, "PROGRESSION_PCT", T.progression), QN("5.2.2", 15, "COMPETITIVE_EXAMS_PCT", T.competitive)] },
  { code: "5.3", name: "Student Participation and Activities", metrics: [QN("5.3.1", 15, "STUDENT_AWARDS", T.awards), QN("5.3.2", 15, "EVENTS_PER_YEAR", T.events)] },
  { code: "5.4", name: "Alumni Engagement", metrics: [QL("5.4.1", 10, T.alumni)] },
  ...C6,
  ...C7,
]);

/*
 * THE LISTS OF 2023. Every number, kind and weight was read in the council's own manual on 23 December 2026:
 *   - "Institutional Accreditation Manual for Self-Study Report, Affiliated/Constituent Colleges", July 2023 (file of
 *     20 July 2023): 56 metrics, 34 QnM and 22 QlM, under 32 key indicators (tables 1 and 2, pp. 23-24; the metrics,
 *     pp. 48-74);
 *   - the same for Autonomous Colleges, 29 March 2023, updated 9 August 2023: 85 metrics, 50 QnM and 35 QlM, under 34 key
 *     indicators (tables 1 and 2; the metrics, pp. 55-95). Its heading of 6.5 prints 35, but table 2 gives 30, which is
 *     what the three metrics add up to.
 * tests/gap-manuals.test.ts adds the weights up to the manuals' own tables. A long question is shortened here.
 */
const T23 = {
  crossCutting: "Institution integrates crosscutting issues relevant to Professional Ethics, Gender, Human Values, Environment and Sustainability in transacting the Curriculum",
  feedback: "Feedback on the academic performance and ambience of the institution from its stakeholders, and the action taken report on it on the institutional website (steps A to E)",
  enrolment: "Enrolment percentage",
  reserved: "Percentage of seats filled against reserved categories (SC, ST, OBC etc.) for the first year admission during the last five years",
  teaching: "Student centric methods are used for enhancing learning experiences, and teachers use ICT-enabled tools including online resources for effective teaching and learning",
  sanctioned: "Percentage of full time teachers against sanctioned posts during the last five years",
  ecosystem: "Institution has created an ecosystem for innovations and Indian Knowledge System, including awareness about IPR, an IPR cell and an incubation centre, and its outcomes are evident",
  extensionQl: "Outcomes of extension activities in the neighbourhood community, in terms of impact and sensitising the students to social issues, during the last five years",
  extensionProgrammes: "Number of extension and outreach programs conducted through organised forums including NSS/NCC with involvement of community during the last five years",
  mous: "Number of functional MoUs/linkages with institutions/industries for internship, on-the-job training, project work, student/faculty exchange and collaborative research during the last five years",
  facilities: "The Institution has adequate infrastructure and other facilities for teaching-learning, ICT-enabled facilities, and facilities for cultural and sports activities",
  infra: "Percentage of expenditure for infrastructure development and augmentation, excluding salary, during the last five years",
  library: "Library is automated using an Integrated Library Management System (ILMS), subscribes to e-resources and journals, and is optimally used by the faculty and students",
  it: "Institution frequently updates its IT facilities and provides sufficient bandwidth for internet connection",
  maintenance: "Percentage of expenditure incurred on maintenance of physical and academic support facilities, excluding salary component, during the last five years",
  scholarships: "Percentage of students benefited by scholarships and freeships provided by the institution, government and non-government bodies, industries, individuals and philanthropists during the last five years",
  capacity: "Capacity development and skills enhancement activities: soft skills, language and communication skills, life skills, awareness of trends in technology",
  grievance: "Redressal of student grievances including sexual harassment and ragging cases: statutory guidelines, awareness and undertakings, ways to submit a grievance, timely redressal by committees",
  vision: "The institutional governance and leadership are in accordance with the vision and mission of the Institution, visible in its practices and its short term and long term Perspective Plan",
  strategic: "The institutional perspective plan is effectively deployed, and the institutional bodies function effectively as visible from policies, administrative setup, appointment and service rules and procedures",
  egov: "Institution implements e-governance in its operations: administration including complaint management, finance and accounts, student admission and support, examinations",
  welfare: "The institution has a performance appraisal system, effective welfare measures for teaching and non-teaching staff and avenues for career development",
  gender: "Institution has initiated the Gender Audit and measures for the promotion of gender equity during the last five years",
  audits: "Quality audits on environment and energy regularly undertaken by the Institution: green or environment audit, energy audit, clean and green campus, environmental work beyond the campus",
};

const C7_LAST: KiSpec[] = [
  { code: "7.2", name: "Best Practices", metrics: [SAME("7.2.1", "7.2.1", 30, T.best)] },
  { code: "7.3", name: "Institutional Distinctiveness", metrics: [SAME("7.3.1", "7.3.1", 20, T.distinct)] },
];

const AFFILIATED_2023: NaacFramework = {
  ...build("AFFILIATED_2023", [
    { code: "1.1", name: "Curricular Planning and Implementation", metrics: [SAME("1.1.1", "1.1.1", 20, "The Institution ensures effective curriculum planning and delivery through a well-planned and documented process including Academic calendar and conduct of continuous internal assessment")] },
    { code: "1.2", name: "Academic Flexibility", metrics: [QN("1.2.1", 15, "VALUE_ADDED_COURSES", T.valueAdded), QN("1.2.2", 15, "VALUE_ADDED_ENROLMENT_PCT", T.valueAddedPct)] },
    { code: "1.3", name: "Curriculum Enrichment", metrics: [SAME("1.3.1", "1.3.1", 10, T23.crossCutting), QN("1.3.2", 20, "PROJECT_WORK_PCT", T.projects, "LATEST_YEAR")] },
    { code: "1.4", name: "Feedback System", metrics: [QN("1.4.1", 20, "FEEDBACK_PROCESS", T23.feedback, "CURRENT")] },
    { code: "2.1", name: "Student Enrolment and Profile", metrics: [QN("2.1.1", 20, "ENROLMENT_PCT", T23.enrolment), QN("2.1.2", 20, "RESERVED_SEATS_PCT", T23.reserved)] },
    { code: "2.2", name: "Student Teacher Ratio", metrics: [QN("2.2.1", 40, "STUDENT_TEACHER_RATIO", T.ratio, "LATEST_YEAR")] },
    { code: "2.3", name: "Teaching-Learning Process", metrics: [{ ...QL("2.3.1", 40, T23.teaching), yearly: ["2.3.1", "2.3.2"] }] },
    { code: "2.4", name: "Teacher Profile and Quality", metrics: [QN("2.4.1", 15, "FULLTIME_VS_SANCTIONED_PCT", T23.sanctioned), QN("2.4.2", 25, "PHD_NET_PCT", "Percentage of full time teachers with NET/SET/SLET/Ph.D./D.Sc./D.Litt./L.L.D. during the last five years")] },
    { code: "2.5", name: "Evaluation Process and Reforms", metrics: [SAME("2.5.1", "2.5.1", 40, "Mechanism of internal/external assessment is transparent and the grievance redressal system is time-bound and efficient")] },
    { code: "2.6", name: "Student Performance and Learning Outcome", metrics: [SAME("2.6.1", "2.6.1", 25, "Programme Outcomes (POs) and Course Outcomes (COs) for all Programmes offered by the institution are stated and displayed on website"), SAME("2.6.2", "2.6.2", 20, "Attainment of POs and COs are evaluated"), QN("2.6.3", 45, "PASS_PCT", T.pass)] },
    { code: "2.7", name: "Student Satisfaction Survey", metrics: [QN("2.7.1", 60, "SSS", T.sss, "LATEST_YEAR")] },
    { code: "3.1", name: "Resource Mobilization for Research", metrics: [QN("3.1.1", 10, "RESEARCH_GRANTS", T.grants)] },
    { code: "3.2", name: "Innovation Ecosystem", metrics: [QL("3.2.1", 10, T23.ecosystem), QN("3.2.2", 5, "WORKSHOPS_HELD", "Number of workshops/seminars/conferences including programs on Research Methodology, Intellectual Property Rights (IPR) and entrepreneurship during the last five years")] },
    { code: "3.3", name: "Research Publication and Awards", metrics: [QN("3.3.1", 10, "PAPERS_PER_TEACHER_ONCE", T.papers), QN("3.3.2", 15, "BOOKS_PER_TEACHER_ONCE", T.books)] },
    { code: "3.4", name: "Extension Activities", metrics: [SAME("3.3.1", "3.4.1", 15, T23.extensionQl), QL("3.4.2", 5, "Awards and recognitions received for extension activities from government / government recognised bodies"), QN("3.4.3", 20, "EXTENSION_PROGRAMMES", T23.extensionProgrammes)] },
    { code: "3.5", name: "Collaboration", metrics: [QN("3.5.1", 20, "MOUS", T23.mous)] },
    { code: "4.1", name: "Physical Facilities", metrics: [SAME("4.1.1", "4.1.1", 20, T23.facilities), QN("4.1.2", 10, "INFRA_EXPENDITURE_PCT", T23.infra)] },
    { code: "4.2", name: "Library as a Learning Resource", metrics: [SAME("4.2.1", "4.2.1", 20, T23.library)] },
    { code: "4.3", name: "IT Infrastructure", metrics: [SAME("4.3.1", "4.3.1", 20, T23.it), QN("4.3.2", 10, "STUDENT_COMPUTER_RATIO", T.computers, "LATEST_YEAR")] },
    { code: "4.4", name: "Maintenance of Campus Infrastructure", metrics: [QN("4.4.1", 20, "MAINTENANCE_EXPENDITURE_PCT", T23.maintenance)] },
    { code: "5.1", name: "Student Support", metrics: [QN("5.1.1", 20, "SCHOLARSHIP_PCT", T23.scholarships), QN("5.1.2", 10, "CAPACITY_BUILDING", T23.capacity, "CURRENT"), QN("5.1.3", 10, "CAREER_GUIDANCE_PCT", T.guidance), QN("5.1.4", 10, "GRIEVANCE_MECHANISM", T23.grievance, "CURRENT")] },
    { code: "5.2", name: "Student Progression", metrics: [QN("5.2.1", 25, "PROGRESSION_PCT", T.progression), QN("5.2.2", 10, "EXAMS_OF_THE_REST_PCT", "Percentage of students qualifying in state/national/international level examinations during the last five years, of the outgoing students neither placed nor progressed to higher education")] },
    { code: "5.3", name: "Student Participation and Activities", metrics: [QN("5.3.1", 20, "STUDENT_AWARDS", T.awards), QN("5.3.2", 25, "EVENTS_PER_YEAR", "Average number of sports and cultural programs in which students of the Institution participated during the last five years")] },
    { code: "5.4", name: "Alumni Engagement", metrics: [SAME("5.4.1", "5.4.1", 10, T.alumni)] },
    { code: "6.1", name: "Institutional Vision and Leadership", metrics: [SAME("6.1.1", "6.1.1", 15, T23.vision)] },
    { code: "6.2", name: "Strategy Development and Deployment", metrics: [SAME("6.2.1", "6.2.1", 8, T23.strategic), QN("6.2.2", 4, "EGOVERNANCE", T23.egov, "CURRENT")] },
    { code: "6.3", name: "Faculty Empowerment Strategies", metrics: [SAME("6.3.1", "6.3.1", 6, T23.welfare), QN("6.3.2", 12, "TEACHER_SUPPORT_PCT", T.support), QN("6.3.3", 15, "FDP_PCT", T.fdp)] },
    { code: "6.4", name: "Financial Management and Resource Mobilization", metrics: [SAME("6.4.1", "6.4.1", 10, "Institution has strategies for mobilisation and optimal utilisation of resources and funds from various sources, and conducts financial audits regularly (internal and external)")] },
    { code: "6.5", name: "Internal Quality Assurance System", metrics: [SAME("6.5.1", "6.5.1", 15, T.iqac), QN("6.5.2", 15, "QA_INITIATIVES", "Quality assurance initiatives: regular IQAC meetings, Academic and Administrative Audit with follow-up, collaborative quality initiatives, participation in NIRF and other rankings, any other recognised quality audit/accreditation", "CURRENT")] },
    { code: "7.1", name: "Institutional Values and Social Responsibilities", metrics: [SAME("7.1.1", "7.1.1", 10, T23.gender), QN("7.1.2", 20, "GREEN_FACILITIES", T.green, "CURRENT"), QN("7.1.3", 10, "QUALITY_AUDITS", T23.audits), SAME("7.1.4", "7.1.4", 10, T.inclusive)] },
    ...C7_LAST,
  ]),
  edition: "2023",
};

const AUTONOMOUS_2023: NaacFramework = {
  ...build("AUTONOMOUS_2023", [
    { code: "1.1", name: "Curriculum Design and Development", metrics: [SAME("1.1.1", "1.1.1", 20, "Curricula developed and implemented have relevance to the local, regional, national and global developmental needs, reflected in the Programme outcomes (POs) and Course Outcomes (COs)"), QL("1.1.2", 30, "The programmes offered focus on employability, entrepreneurship and skill development, and their course syllabi are adequately revised to incorporate contemporary requirements")] },
    { code: "1.2", name: "Academic Flexibility", metrics: [QN("1.2.1", 30, "NEW_COURSES_PCT", "Percentage of new courses introduced out of the total number of courses across all programmes offered during the last five years")] },
    { code: "1.3", name: "Curriculum Enrichment", metrics: [SAME("1.3.1", "1.3.1", 15, T23.crossCutting), QN("1.3.2", 25, "VALUE_ADDED_COURSES", "Number of certificate/value added courses/Diploma Programmes offered and online courses of recognised platforms where the students have enrolled and successfully completed during the last five years"), QN("1.3.3", 10, "PROJECT_PROGRAMMES_PCT", "Percentage of programmes that have components of field projects / research projects / internships during the last five years")] },
    { code: "1.4", name: "Feedback System", metrics: [QN("1.4.1", 20, "FEEDBACK_PROCESS", "Structured feedback for curriculum and its transaction is regularly obtained from stakeholders, analysed, acted on and hosted on the institutional website (steps A to E)", "CURRENT")] },
    { code: "2.1", name: "Student Enrolment and Profile", metrics: [QN("2.1.1", 10, "ENROLMENT_PCT", T23.enrolment), QN("2.1.2", 10, "RESERVED_SEATS_PCT", T23.reserved)] },
    { code: "2.2", name: "Catering to Student Diversity", metrics: [SAME("2.2.1", "2.2.1", 15, "The institution assesses the learning levels of the students and organises special programmes to cater to their differential learning needs"), QN("2.2.2", 15, "STUDENT_TEACHER_RATIO", T.ratio, "LATEST_YEAR")] },
    { code: "2.3", name: "Teaching-Learning Process", metrics: [{ ...QL("2.3.1", 30, T23.teaching), yearly: ["2.3.1", "2.3.2"] }, QL("2.3.2", 10, "The institution adopts effective Mentor-Mentee Schemes to address academics and student-psychological issues"), QL("2.3.3", 10, "Preparation and adherence of Academic Calendar and Teaching plans by the institution")] },
    { code: "2.4", name: "Teacher Profile and Quality", metrics: [QN("2.4.1", 15, "FULLTIME_VS_SANCTIONED_PCT", T23.sanctioned), QN("2.4.2", 25, "PHD_PCT", "Percentage of full time teachers with Ph.D./D.Sc./D.Litt./L.L.D. during the last five years"), QN("2.4.3", 5, "TEACHING_EXPERIENCE", "Average teaching experience of full time teachers (data for the latest completed academic year, in number of years)", "LATEST_YEAR"), QN("2.4.4", 5, "TEACHERS_STAYED_PCT", "Percentage of full time teachers working in the institution throughout during the last five years")] },
    { code: "2.5", name: "Evaluation Process and Reforms", metrics: [QN("2.5.1", 20, "RESULT_DAYS", "Average number of days from the date of last semester-end/year-end examination till the last date of declaration of results during the last five years"), QN("2.5.2", 15, "EVAL_GRIEVANCE_PCT", "Percentage of student complaints/grievances about evaluation against total number appeared in the examinations during the last five years"), SAME("2.5.3", "2.5.3", 15, "IT integration and reforms in the examination procedures and processes, including Continuous Internal Assessment, have brought considerable improvement in the Examination Management System")] },
    { code: "2.6", name: "Student Performance and Learning Outcomes", metrics: [{ ...QL("2.6.1", 30, "Learning outcomes and graduate attributes are stated, integrated into the assessment process and widely publicised, and their attainment is evaluated by the institution"), yearly: ["2.6.1", "2.6.2"] }, QN("2.6.2", 20, "PASS_PCT", "Pass percentage of students, excluding backlog students (data for the latest completed academic year)", "LATEST_YEAR")] },
    { code: "2.7", name: "Student Satisfaction Survey", metrics: [QN("2.7.1", 50, "SSS", T.sss, "LATEST_YEAR")] },
    { code: "3.1", name: "Promotion of Research and Facilities", metrics: [SAME("3.1.1", "3.1.1", 6, "The institution's research facilities are frequently updated and there is a well defined policy for promotion of research, uploaded on the institutional website and implemented"), QN("3.1.2", 8, "SEED_GRANTS", "The institution provides seed money to its teachers for research (INR in lakhs, during the last five years)"), NONE("3.1.3", 6, "Percentage of teachers receiving national/international fellowship/financial support for advanced studies/research during the last five years")] },
    { code: "3.2", name: "Resource Mobilization for Research", metrics: [QN("3.2.1", 5, "RESEARCH_GRANTS", "Research funding received through Government and non-government sources for research projects and endowment research chairs during the last five years (INR in lakhs)"), NONE("3.2.2", 2, "Number of research projects per teacher funded by government, non-government, industry, corporate houses and international bodies during the last five years", "FIVE_YEARS", "OTHER_FIGURE"), NONE("3.2.3", 3, "Percentage of teachers recognised as research guides as in the latest completed academic year", "LATEST_YEAR")] },
    { code: "3.3", name: "Innovation Ecosystem", metrics: [SAME("3.3.1", "3.3.1", 10, T23.ecosystem)] },
    { code: "3.4", name: "Research Publications and Awards", metrics: [NONE("3.4.1", 5, "The Institution ensures implementation of its stated Code of Ethics for research: ethics in course work, ethics committee, plagiarism check, Research Advisory Committee", "CURRENT"), NONE("3.4.2", 5, "Number of candidates registered for Ph.D. per teacher (recognised guide) during the last five years"), QN("3.4.3", 5, "PAPERS_PER_TEACHER_ONCE", T.papers), QN("3.4.4", 5, "BOOK_CHAPTERS_PER_TEACHER", "Number of books and chapters in edited volumes published per teacher during the last five years"), NONE("3.4.5", 5, "Bibliometrics of the publications during the last five years based on average Citation index in Scopus/Web of Science"), NONE("3.4.6", 5, "Bibliometrics of the publications during the last five years based on Scopus/Web of Science: h-index of the Institution")] },
    { code: "3.5", name: "Consultancy", metrics: [QN("3.5.1", 10, "CONSULTANCY_REVENUE", "Revenue generated from consultancy and corporate training during the last five years (INR in lakhs)")] },
    { code: "3.6", name: "Extension Activities", metrics: [SAME("3.6.1", "3.6.1", 30, T23.extensionQl), QN("3.6.2", 20, "EXTENSION_PROGRAMMES", T23.extensionProgrammes)] },
    { code: "3.7", name: "Collaboration", metrics: [QN("3.7.1", 20, "MOUS", T23.mous)] },
    { code: "4.1", name: "Physical Facilities", metrics: [SAME("4.1.1", "4.1.1", 20, T23.facilities), QN("4.1.2", 10, "INFRA_EXPENDITURE_PCT", T23.infra)] },
    { code: "4.2", name: "Library as a Learning Resource", metrics: [SAME("4.2.1", "4.2.1", 15, T23.library), NONE("4.2.2", 5, "Percentage of expenditure for purchase of books/e-books and subscription to journals/e-journals during the last five years")] },
    { code: "4.3", name: "IT Infrastructure", metrics: [SAME("4.3.1", "4.3.1", 12, T23.it), QN("4.3.2", 10, "STUDENT_COMPUTER_RATIO", T.computers, "LATEST_YEAR"), QL("4.3.3", 8, "Institution has a dedicated audio visual centre, media studio, lecture capturing system and related hardware and software for e-content development")] },
    { code: "4.4", name: "Maintenance of Campus Infrastructure", metrics: [QN("4.4.1", 10, "MAINTENANCE_EXPENDITURE_PCT", T23.maintenance), SAME("4.4.2", "4.4.2", 10, T.maintenanceQl)] },
    { code: "5.1", name: "Student Support", metrics: [QN("5.1.1", 11, "SCHOLARSHIP_PCT", T23.scholarships), QL("5.1.2", 6, "Efforts taken by the institution to provide career counselling including e-counselling and guidance for competitive examinations during the last five years"), QN("5.1.3", 8, "CAPACITY_BUILDING", T23.capacity, "CURRENT"), QN("5.1.4", 5, "GRIEVANCE_MECHANISM", T23.grievance, "CURRENT")] },
    { code: "5.2", name: "Student Progression", metrics: [QN("5.2.1", 20, "PROGRESSION_PCT", T.progression), QN("5.2.2", 10, "COMPETITIVE_EXAMS_PCT", "Percentage of students qualifying in state/national/international level examinations out of the graduated students during the last five years")] },
    { code: "5.3", name: "Student Participation and Activities", metrics: [QN("5.3.1", 15, "STUDENT_AWARDS", T.awards), QL("5.3.2", 10, "Presence of an active Student Council and representation of students on academic and administrative bodies/committees of the institution"), QN("5.3.3", 5, "EVENT_KINDS", "The institution conducts sports events, cultural events, a technical or academic fest, and other events through active clubs and forums")] },
    { code: "5.4", name: "Alumni Engagement", metrics: [NONE("5.4.1", 5, "Alumni contribution during the last five years to the institution through registered Alumni association (INR in lakhs)"), SAME("5.4.1", "5.4.2", 5, "Alumni contributes and engages significantly to the development of institution through academic and other support system")] },
    { code: "6.1", name: "Institutional Vision and Leadership", metrics: [SAME("6.1.1", "6.1.1", 15, T23.vision)] },
    { code: "6.2", name: "Strategy Development and Deployment", metrics: [SAME("6.2.1", "6.2.1", 6, T23.strategic), QN("6.2.2", 4, "EGOVERNANCE", T23.egov, "CURRENT")] },
    { code: "6.3", name: "Faculty Empowerment Strategies", metrics: [SAME("6.3.1", "6.3.1", 5, T23.welfare), QN("6.3.2", 15, "TEACHER_SUPPORT_PCT", T.support), QN("6.3.3", 10, "TEACHERS_IN_FDP_PCT", "Percentage of teachers undergoing online/face-to-face Faculty Development Programmes (FDPs)/Management Development Programmes (MDPs) during the last five years")] },
    { code: "6.4", name: "Financial Management and Resource Mobilization", metrics: [{ ...QL("6.4.1", 5, "Institutional strategies for mobilisation of funds other than salary and fees and the optimal utilisation of resources"), yearly: ["6.4.1"] }, NONE("6.4.2", 5, "Funds/Grants received from government bodies, non-government bodies and philanthropists during the last five years, not covered in Criterion III and V (INR in lakhs)"), { ...QL("6.4.3", 5, "Institution regularly conducts internal and external financial audits"), yearly: ["6.4.1"] }] },
    { code: "6.5", name: "Internal Quality Assurance System", metrics: [SAME("6.5.1", "6.5.1", 10, T.iqac), QL("6.5.2", 10, "The institution reviews its teaching learning process, structures, methodologies of operations and learning outcomes at periodic intervals through its IQAC"), QN("6.5.3", 10, "QUALITY_INITIATIVES", "Quality assurance: Academic and Administrative Audit with follow-up, conferences and workshops on quality, collaborative quality initiatives, orientation on quality, participation in NIRF and other rankings, any other recognised quality audit", "CURRENT")] },
    { code: "7.1", name: "Institutional Values and Social Responsibilities", metrics: [SAME("7.1.1", "7.1.1", 5, T23.gender), QN("7.1.2", 6, "ENERGY_FACILITIES", "Facilities for alternate sources of energy and energy conservation: solar, biogas, wheeling to the grid, sensors, LED or power efficient equipment, wind or other clean energy", "CURRENT"), QL("7.1.3", 6, "Facilities in the Institution for the management of degradable and non-degradable waste"), QN("7.1.4", 5, "WATER_FACILITIES", "Water conservation facilities: rain water harvesting, borewell/open well recharge, tanks and bunds, waste water recycling, maintenance of water bodies", "CURRENT"), QL("7.1.5", 4, "Green campus initiatives: restricted entry of automobiles, bicycles, pedestrian friendly pathways, ban on plastic, landscaping"), QN("7.1.6", 5, "QUALITY_AUDITS", T23.audits), QL("7.1.7", 5, "The Institution has a disabled-friendly, barrier-free environment"), { ...QL("7.1.8", 5, "Institutional efforts in providing an inclusive environment: tolerance and harmony towards cultural, regional, linguistic, communal and socioeconomic diversities"), yearly: ["7.1.4"] }, { ...QL("7.1.9", 4, "Sensitisation of students and employees to the constitutional obligations: values, rights, duties and responsibilities of citizens"), yearly: ["7.1.4"] }, NONE("7.1.10", 5, "The Institution has a prescribed code of conduct for students, teachers, administrators and other staff and conducts periodic programmes in this regard", "CURRENT")] },
    ...C7_LAST,
  ]),
  edition: "2023",
};

const BINARY_MATURITY: NaacFramework = {
  code: "BINARY_MATURITY",
  criteria: NAAC_CRITERIA.map((c) => ({ ...c, weight: 0 })),
  keyIndicators: [],
  metrics: [],
  note: "NAAC's binary accreditation and maturity-based graded levels: not launched, manuals unpublished (NAAC public notice of 22 April 2026). No metric is scored under this slot until they are.",
};

export const NAAC_FRAMEWORKS: Record<NaacListCode, NaacFramework> = { AFFILIATED_UG, AUTONOMOUS, BINARY_MATURITY, AFFILIATED_2023, AUTONOMOUS_2023 };

/** Which older list a college's yearly report follows, by its kind: an autonomous college its own, every other college the affiliated one. The list its next cycle opens on is NEWER_LIST of this. */
export function frameworkForKind(kind: string): NaacFrameworkCode {
  return kind === "AUTONOMOUS_COLLEGE" ? "AUTONOMOUS" : "AFFILIATED_UG";
}

/**
 * THE GRADING TABLE: CGPA on a four-point scale to the grade NAAC awards
 * (the Revised Accreditation Framework). Below 1.51 is D: not accredited.
 * Ordered from the top; `min` is the lowest CGPA in the band.
 */
export const NAAC_BANDS = [
  { grade: "A++", min: 3.51 },
  { grade: "A+", min: 3.26 },
  { grade: "A", min: 3.01 },
  { grade: "B++", min: 2.76 },
  { grade: "B+", min: 2.51 },
  { grade: "B", min: 2.01 },
  { grade: "C", min: 1.51 },
  { grade: "D", min: 0 },
] as const;

/**
 * NIRF's college framework (NIRF 2025, Colleges): five parameters, their
 * weights, and the sub-parameters whose formulas NIRF publishes in full —
 * FSR, FQE, GPH, GUE, WD and RD. SS, FRU, PU, QP, GMS, ESCS and PR use
 * functions NIRF determines and does not publish ("f(…)"), so the estimate
 * carries the data for them and no marks.
 */
export const NIRF_PARAMETERS = [
  { code: "TLR", name: "Teaching, Learning & Resources", weight: 0.4, subs: [{ code: "SS", marks: 20, published: false }, { code: "FSR", marks: 30, published: true }, { code: "FQE", marks: 20, published: true }, { code: "FRU", marks: 30, published: false }] },
  { code: "RP", name: "Research and Professional Practice", weight: 0.15, subs: [{ code: "PU", marks: 70, published: false }, { code: "QP", marks: 30, published: false }] },
  { code: "GO", name: "Graduation Outcomes", weight: 0.25, subs: [{ code: "GPH", marks: 40, published: true }, { code: "GUE", marks: 40, published: true }, { code: "GMS", marks: 20, published: false }] },
  { code: "OI", name: "Outreach and Inclusivity", weight: 0.1, subs: [{ code: "RD", marks: 30, published: true }, { code: "WD", marks: 30, published: true }, { code: "ESCS", marks: 20, published: false }, { code: "PCS", marks: 20, published: true }] },
  { code: "PR", name: "Perception", weight: 0.1, subs: [{ code: "PR", marks: 100, published: false }] },
] as const;

/**
 * When a return is expected: a range that repeats every year, from the first
 * of `fromMonth` (or `fromDay`) to the last of `toMonth` (or `toDay`), and the
 * windows a notice has fixed, each in place of the usual one of its `year`: the
 * calendar year in which the usual window opens, whatever day the notice names.
 * `entered` marks one the operator typed in (RegulatorNotice), which stands
 * before one written here.
 */
export type RegulatorWindow = {
  fromMonth: number;
  toMonth: number;
  fromDay?: number;
  toDay?: number;
  /** `lateUntil`: the last day with a late charge, where the notice gives one. */
  noticed?: readonly { year: number; from: string; to: string; entered?: boolean; note?: string; lateUntil?: string | null }[];
  /** No usual days are known (29 December 2026): the months say nothing, and a year has a window only by its notice. */
  noticeOnly?: boolean;
};

const REGULATOR_CALENDAR_CODES = ["AQAR", "AISHE", "NIRF", "AICTE_EOA", "AFFILIATION"] as const;
export type RegulatorCalendarCode = (typeof REGULATOR_CALENDAR_CODES)[number];

/**
 * THE REGULATORS' CALENDAR: when each body expects a college's return (dates
 * move each year by notice; the calendar says "check the regulator's notice").
 * Sources: the AQAR of the year just ended is due by 31 December (NAAC, Info
 * for Institutions, and the IQAC guidelines of 2022; the plan of October 2026
 * read the AQAR FAQ as September); AISHE's data-capture window opens after the
 * reference year (AISHE 2022-23 report, §1.8), and this winter's closes on 10
 * January 2027; NIRF's data capture runs in the winter before the ranking;
 * AICTE's extension of approval has the days of its last notices (26 November
 * 2025 and 12 January 2026, for the session 2026-27: 28 November to 17
 * January without a late fee). These dates stand until the operator enters a
 * council's own notice for a year (RegulatorNotice, 23 December 2026), which
 * every college then reads.
 *
 * `filing` is the filing whose streams bring the row. It is also the return the
 * row's "Filed" mark is read from, except for the AICTE extension: that is an
 * application, and the yearly public disclosure is another paper.
 */
export const REGULATOR_CALENDAR: readonly (RegulatorWindow & { code: RegulatorCalendarCode; filing: "AQAR" | "AISHE" | "NIRF" | "AICTE_DISCLOSURE" | "AFFILIATION_RETURN" })[] = [
  { code: "AQAR", fromMonth: 7, toMonth: 12, filing: "AQAR" },
  { code: "AISHE", fromMonth: 11, toMonth: 1, noticed: [{ year: 2026, from: "2026-11-01", to: "2027-01-10" }], filing: "AISHE" },
  { code: "NIRF", fromMonth: 11, toMonth: 1, filing: "NIRF" },
  { code: "AICTE_EOA", fromMonth: 11, fromDay: 28, toMonth: 1, toDay: 17, filing: "AICTE_DISCLOSURE" },
  { code: "AFFILIATION", fromMonth: 3, toMonth: 5, filing: "AFFILIATION_RETURN" },
];

/**
 * KEY INDICATOR 7.1 AS THE YEARLY REPORT ASKS IT (NAAC-35). The older list above holds the five facilities of 7.1.2 as one
 * metric; the yearly report has an item for each. Numbers, kinds and words read on 24 December 2026 in NAAC's "Guidelines
 * for the Creation of the IQAC and Submission of AQAR", affiliated/constituent (PG) colleges, with effect from the year
 * 2020-21, pp. 50-53 (the copy at jdm.du.ac.in/pdf/policy-documents/IQAC-Guidelines-2022.pdf). The guidelines give the
 * items options and no weight. `facility`: the coordinator's tick for the whole group; `kinds`: the ticks kind by kind,
 * with the item's own words; an item with neither is printed from the metric of the older list that it is.
 */
export const YEARLY_GREEN_ITEMS = [
  { code: "7.1.2", kind: "QnM", text: "The Institution has facilities for alternate sources of energy and energy conservation measures", facility: "ENERGY", list: "GREEN_ENERGY", kinds: { SOLAR: "Solar energy", BIOGAS: "Biogas plant", WHEELING: "Wheeling to the grid", SENSORS: "Sensor-based energy conservation", LED: "Use of LED bulbs / power efficient equipment" } },
  { code: "7.1.3", kind: "QlM", text: "Facilities in the Institution for the management of degradable and non-degradable waste", facility: "WASTE", list: null, kinds: {} },
  { code: "7.1.4", kind: "QnM", text: "Water conservation facilities available in the Institution", facility: "WATER", list: "GREEN_WATER", kinds: { RAIN_WATER: "Rain water harvesting", WELL_RECHARGE: "Bore well / open well recharge", TANKS_BUNDS: "Construction of tanks and bunds", WASTE_WATER: "Waste water recycling", WATER_BODIES: "Maintenance of water bodies and distribution system in the campus" } },
  { code: "7.1.5", kind: "QnM", text: "Green campus initiatives", facility: "GREEN_CAMPUS", list: "GREEN_GROUNDS", kinds: { FEWER_VEHICLES: "Restricted entry of automobiles", BICYCLES: "Use of bicycles / battery powered vehicles", PATHWAYS: "Pedestrian friendly pathways", NO_PLASTIC: "Ban on use of plastic", PLANTING: "Landscaping with trees and plants" } },
  { code: "7.1.7", kind: "QnM", text: "The Institution has a disabled-friendly, barrier-free environment", facility: "ACCESS", list: "GREEN_ACCESS", kinds: { RAMPS_LIFTS: "Ramps or lifts", WASHROOMS: "Disabled-friendly washrooms", SIGNS: "Signage including tactile path, lights, display boards and signposts", ASSISTIVE: "Assistive technology and facilities", HELP: "Human assistance, reader, scribe, soft copies of reading material" } },
] as const;
/** The older list's written metrics whose number on the yearly form is another whatever the form. */
const YEARLY_NUMBERS: Record<string, string> = { "2.5.4": "2.5.3", "7.1.3": "7.1.6", "7.1.4": "7.1.8, 7.1.9" };
export const yearlyNumber = (code: string): string => YEARLY_NUMBERS[code] ?? code;
