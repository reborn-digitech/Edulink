import { z } from "zod";
import { naacFrameworkSchema, naacFormulaIdSchema, NAAC_METRIC_KINDS, NAAC_WINDOWS } from "./naac";
import { realDateKey } from "./calendar-keys";
import { activityMoreSave, activityMoreView, activityPersonSchema } from "./activity-detail";
import { citationSourceSchema, researchDetailKindSchema, researchDetailSchema, researcherIdsSchema } from "./research";

/**
 * iqac: the IQAC module's coded lists and the shapes of its doors (module
 * IQAC, role IQAC; 4 October 2026). The framework itself is ./naac.ts.
 *
 * Every list a filing or a metric reads is coded here and refused as free
 * text: a research item's kind and indexing, an activity's kind, a
 * committee's kind, a survey's kind, a grievance's kind, a faculty member's
 * highest qualification and designation, a filing's kind.
 */

/* -------------------------------------------------------------------------- */
/* Coded lists                                                                 */
/* -------------------------------------------------------------------------- */

export const RESEARCH_KINDS = ["PUBLICATION", "PATENT", "PROJECT", "CONSULTANCY", "BOOK", "CONFERENCE", "PHD_GUIDED", "AWARD", "MOU", "SEED_MONEY"] as const;
export const researchKindSchema = z.enum(RESEARCH_KINDS);
export type ResearchKind = z.infer<typeof researchKindSchema>;
/** Where a publication is indexed; NONE for every other kind of item. */
export const RESEARCH_INDEXING = ["UGC_CARE", "SCOPUS", "WEB_OF_SCIENCE", "PEER_REVIEWED", "NONE"] as const;
export const researchIndexingSchema = z.enum(RESEARCH_INDEXING);

/**
 * What the activity register records. The brief's fourteen kinds, and eight
 * more that NAAC metrics count and the brief's list had no home for
 * (value-added courses 1.2.1, capacity building 5.1.2, career guidance 5.1.3,
 * students qualifying in competitive examinations 5.2.2, students' awards
 * 5.3.1, awards for extension 3.3.2, collaborative activities 3.4.1, IPR
 * workshops 3.3.2 autonomous).
 */
export const ACTIVITY_KINDS = [
  "FDP", "WORKSHOP", "EXTENSION", "NSS", "NCC", "CULTURAL", "SPORTS", "GUEST_LECTURE", "INDUSTRIAL_VISIT", "FIELD_PROJECT",
  "AUDIT_GREEN", "AUDIT_ENERGY", "AUDIT_GENDER", "AUDIT_ACADEMIC",
  "VALUE_ADDED_COURSE", "CAPACITY_BUILDING", "CAREER_GUIDANCE", "COMPETITIVE_EXAM", "STUDENT_AWARD", "EXTENSION_AWARD", "COLLABORATION", "IPR_WORKSHOP",
] as const;
export const activityKindSchema = z.enum(ACTIVITY_KINDS);
export type ActivityKind = z.infer<typeof activityKindSchema>;
/** NAAC 5.1.2's four skills, for a CAPACITY_BUILDING activity. */
export const CAPACITY_THEMES = ["SOFT_SKILLS", "LANGUAGE", "LIFE_SKILLS", "ICT"] as const;
export const capacityThemeSchema = z.enum(CAPACITY_THEMES);

/** STUDENT_COUNCIL (risks batch 5A, 5 Oct 2026): the students' council, kept by the office on the council page (council-notices.ts) with its members' accounts, which posts council notices on the bulletin. */
export const COMMITTEE_KINDS = ["GRIEVANCE", "ANTI_RAGGING", "ICC", "CDC", "GOVERNING_BODY", "IQAC", "ADVISORY", "OTHER", "STUDENT_COUNCIL"] as const;
export const committeeKindSchema = z.enum(COMMITTEE_KINDS);
export type CommitteeKind = z.infer<typeof committeeKindSchema>;

/**
 * Surveys. SSS is NAAC's Student Satisfaction Survey (twenty questions,
 * each answered 4 to 0, anonymous); COURSE_FEEDBACK is a student's feedback
 * on one course offering (the teacher-review questions of the school
 * version, plus whether the course met its outcomes — read back as the
 * offering's indirect attainment); EXIT is the outgoing student's survey of
 * the programme outcomes; ALUMNI, EMPLOYER, PARENT and TEACHER are the other
 * stakeholders NAAC 1.4.1 names. An EMPLOYER has no account: the desk
 * transcribes the employer's form.
 */
export const SURVEY_KINDS = ["SSS", "COURSE_FEEDBACK", "EXIT", "ALUMNI", "EMPLOYER", "PARENT", "TEACHER"] as const;
export const surveyKindSchema = z.enum(SURVEY_KINDS);
export type SurveyKind = z.infer<typeof surveyKindSchema>;

/** NAAC's SSS, twenty questions; the words are dictionary keys `iqac.sss.<code>`. */
export const SSS_QUESTIONS = ["Q01", "Q02", "Q03", "Q04", "Q05", "Q06", "Q07", "Q08", "Q09", "Q10", "Q11", "Q12", "Q13", "Q14", "Q15", "Q16", "Q17", "Q18", "Q19", "Q20"] as const;
/** The other surveys' questions, by kind; words at `iqac.q.<code>`. Every answer is 4 (best) to 0. */
export const SURVEY_QUESTIONS: Record<SurveyKind, readonly string[]> = {
  SSS: SSS_QUESTIONS,
  COURSE_FEEDBACK: ["CLARITY", "SUPPORT", "FAIRNESS", "ENGAGEMENT", "RESPECT", "SYLLABUS", "OUTCOMES"],
  EXIT: ["PO_KNOWLEDGE", "PO_PROBLEM", "PO_TOOLS", "PO_ETHICS", "PO_TEAM", "PO_COMMUNICATION", "PO_LIFELONG"],
  ALUMNI: ["CURRICULUM", "EMPLOYABILITY", "FACULTY", "INFRASTRUCTURE", "CONNECT"],
  EMPLOYER: ["KNOWLEDGE", "SKILLS", "ATTITUDE", "COMMUNICATION", "CURRICULUM"],
  PARENT: ["CURRICULUM", "FACULTY", "SAFETY", "COMMUNICATION", "INFRASTRUCTURE"],
  TEACHER: ["CURRICULUM", "SYLLABUS_LOAD", "RESOURCES", "AUTONOMY", "INFRASTRUCTURE"],
};
export const SURVEY_SCALE = [4, 3, 2, 1, 0] as const;

export const GRIEVANCE_KINDS = ["ACADEMIC", "EXAMINATION", "ADMISSION", "FEES", "HOSTEL", "HARASSMENT", "RAGGING", "DISCRIMINATION", "OTHER"] as const;
export const grievanceKindSchema = z.enum(GRIEVANCE_KINDS);
export const GRIEVANCE_STATUSES = ["OPEN", "ACKNOWLEDGED", "RESOLVED", "ESCALATED"] as const;
export const grievanceStatusSchema = z.enum(GRIEVANCE_STATUSES);
/**
 * THE UGC'S TIME LIMITS (UGC (Redress of Grievances of Students)
 * Regulations, 2023): the Students' Grievance Redressal Committee decides
 * within fifteen working days of receiving a grievance; an appeal to the
 * Ombudsperson is decided within thirty days. Working days here are Monday to
 * Saturday, as a college in Maharashtra works.
 */
export const GRIEVANCE_LIMIT_WORKING_DAYS = 15;
export const OMBUDSPERSON_LIMIT_DAYS = 30;
/**
 * Two kinds of complaint have a law of their own, in calendar days: the inquiry into ragging ends within 7 days (UGC,
 * ragging regulations 2009, 9.1; Maharashtra Prohibition of Ragging Act 1999), and the Internal Committee's inquiry into
 * sexual harassment within 90 (UGC regulations 2015, 8). Neither is appealed to the Ombudsperson.
 */
export const RAGGING_INQUIRY_DAYS = 7;
export const HARASSMENT_INQUIRY_DAYS = 90;
/** The days an inquiry has under its own law, or null for an ordinary grievance. */
export const grievanceInquiryDays = (kind: string): number | null => (kind === "RAGGING" ? RAGGING_INQUIRY_DAYS : kind === "HARASSMENT" ? HARASSMENT_INQUIRY_DAYS : null);
/** Who hears the appeal. */
export const grievanceAppealTo = (kind: string): "OMBUDSPERSON" | "VICE_CHANCELLOR" | "EXECUTIVE_AUTHORITY" => (kind === "RAGGING" ? "VICE_CHANCELLOR" : kind === "HARASSMENT" ? "EXECUTIVE_AUTHORITY" : "OMBUDSPERSON");
/** Whether the student may appeal now: once it is decided, and for an ordinary grievance also once its time is past. */
export const grievanceMayAppeal = (g: { kind: string; status: string; overdue: boolean }): boolean => g.status === "RESOLVED" || (g.status !== "ESCALATED" && g.overdue && grievanceInquiryDays(g.kind) === null);

export const FACULTY_QUALIFICATIONS = ["PHD", "MPHIL", "PG", "UG", "OTHER"] as const;
export const facultyQualificationSchema = z.enum(FACULTY_QUALIFICATIONS);
export const FACULTY_DESIGNATIONS = ["PRINCIPAL", "PROFESSOR", "ASSOCIATE_PROFESSOR", "ASSISTANT_PROFESSOR", "LECTURER", "VISITING_FACULTY"] as const;
export const facultyDesignationSchema = z.enum(FACULTY_DESIGNATIONS);
export const FACULTY_APPOINTMENTS = ["REGULAR", "CONTRACT", "ADHOC", "VISITING"] as const;
export const facultyAppointmentSchema = z.enum(FACULTY_APPOINTMENTS);
/** The office's own list, with part-time. An installed phone reads the whole faculty list by the four above, so a part-time teacher goes out as one of the four there and by the exact word in `appointmentExact`. */
export const FACULTY_APPOINTMENTS_EXACT = [...FACULTY_APPOINTMENTS, "PART_TIME"] as const;
export const facultyAppointmentExactSchema = z.enum(FACULTY_APPOINTMENTS_EXACT);
export type FacultyAppointmentExact = z.infer<typeof facultyAppointmentExactSchema>;
/** Why the college takes a teacher off a year's count, as a code; nothing medical is asked. */
export const TEACHER_LEFT_OUT_REASONS = ["NOT_FULL_TIME", "ON_LEAVE_ALL_YEAR", "PART_OF_YEAR", "LISTED_ELSEWHERE"] as const;
export const teacherLeftOutReasonSchema = z.enum(TEACHER_LEFT_OUT_REASONS);
export type TeacherLeftOutReason = z.infer<typeof teacherLeftOutReasonSchema>;
/** The FilingWorksheet row, one a year, that keeps who was taken off. It is the quality desk's and stays out of the councils' WORKSHEET_KINDS (council-filings.ts). */
export const TEACHERS_COUNTED_KIND = "TEACHERS_COUNTED";
/** The FilingWorksheet row, one a year, that keeps what the college types for its yearly report to NAAC. It too stays out of WORKSHEET_KINDS. */
export const AQAR_PART_A_KIND = "AQAR_PART_A";
/** The purpose under which a letter, a reply, a receipt or a visit's report is stored (IqacFile.purpose). Like a complaint's paper it is never evidence. */
export const APPROVAL_FILE_PURPOSE = "APPROVAL";
/** The committee whose subject an awareness programme was about: a fact beside the activity's kind, whose list an installed phone reads strictly. */
export const AWARENESS_SUBJECTS = ["HARASSMENT", "RAGGING"] as const;
export const awarenessSubjectSchema = z.enum(AWARENESS_SUBJECTS);
/** What a return or a report still lacks, in the reader's language, with the page that fills it. */
export const missingLineSchema = z.object({ text: z.string(), href: z.string().nullable() });
export type MissingLine = z.infer<typeof missingLineSchema>;
/** The Income Tax Department's PAN: five letters, four digits, a letter. */
export const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/**
 * The college's filings. The first seven are every college's (the NAAC
 * documents, NIRF, AISHE) or an AICTE college's (the disclosure and the
 * affiliation return); the four after them (5 Oct 2026) are a council's own:
 * the PCI inspection data for pharmacy, the BCI return for law, the NCTE
 * return for teacher education, and NBA's self-assessment report for an
 * engineering department. Which apply to a college is read from its streams
 * (`applicableFilings` in v1/council-filings.ts).
 */
export const COLLEGE_FILING_KINDS = ["SSR", "AQAR", "IIQA", "NIRF", "AISHE", "AICTE_DISCLOSURE", "AFFILIATION_RETURN", "PCI_INSPECTION", "BCI_RETURN", "NCTE_RETURN", "NBA_SAR"] as const;
export const collegeFilingKindSchema = z.enum(COLLEGE_FILING_KINDS);
export type CollegeFilingKind = z.infer<typeof collegeFilingKindSchema>;
export const COLLEGE_FILING_STATUSES = ["DRAFT", "AWAITING_SIGNOFF", "SIGNED_OFF", "RETURNED", "FILED"] as const;
export const collegeFilingStatusSchema = z.enum(COLLEGE_FILING_STATUSES);
/** Which filings the principal signs off before they go: the NAAC documents, and an engineering department's NBA SAR (5 Oct 2026). */
export const SIGNED_FILINGS: readonly CollegeFilingKind[] = ["SSR", "AQAR", "IIQA", "NBA_SAR"];

export const CYCLE_STATUSES = ["OPEN", "SUBMITTED", "CLOSED"] as const;

/**
 * THE FIGURES THE PLATFORM DOES NOT HOLD, which the coordinator enters for a
 * cycle with evidence (a sanctioned-post letter, the ISP's bill, the audited
 * statement): each is read by the metrics that name it, and the predictor
 * shows "entered by the IQAC" beside it.
 */
export const IQAC_ENTERED_INPUTS = [
  "SANCTIONED_POSTS",
  "BANDWIDTH_MBPS",
  "COMPUTERS",
  "NON_SALARY_EXPENDITURE_LAKHS",
  "INFRA_EXPENDITURE_LAKHS",
  "MAINTENANCE_EXPENDITURE_LAKHS",
  "RESERVED_SEATS_EARMARKED",
  "GREEN_OPTIONS",
  "QA_CERTIFICATIONS",
  "EMPLOYABILITY_COURSES",
  "NEW_COURSES",
  "TOTAL_COURSES",
] as const;
export const iqacEnteredInputSchema = z.enum(IQAC_ENTERED_INPUTS);
export type IqacEnteredInput = z.infer<typeof iqacEnteredInputSchema>;

/**
 * THE TICKS: what a college says it does, each with its document or its link, where the platform holds no row for it
 * (AccreditationCycle.enteredJson). By the NAAC manuals of 2023: the steps of the feedback (1.4.1); the awareness of the
 * rules and the undertakings, and the way a complaint is handed in (5.1.4); quality work done jointly with other
 * institutions and what followed an academic audit (6.5); the areas run electronically in other software (6.2); and the
 * green campus, whose five kinds were one typed number. The affiliated colleges' manual grades the five together
 * (7.1.2); the autonomous one and the yearly report grade the kinds of energy, water, grounds and access facility by
 * themselves (7.1.2, 7.1.4, 7.1.5, 7.1.7), so those four have lists of their own.
 */
export const FEEDBACK_STEPS = ["COLLECTED", "ANALYSED", "ACTION_TAKEN", "ON_WEBSITE"] as const;
export const GREEN_FACILITIES = ["ENERGY", "WASTE", "WATER", "GREEN_CAMPUS", "ACCESS"] as const;
export const IQAC_OPTION_LISTS = {
  FEEDBACK: FEEDBACK_STEPS,
  RULES: ["AWARENESS", "WAY_TO_SUBMIT"],
  QUALITY: ["JOINT_WORK", "AUDIT_FOLLOWED_UP"],
  EGOVERNANCE: ["ADMINISTRATION", "FINANCE", "ADMISSION", "EXAMINATION"],
  GREEN: GREEN_FACILITIES,
  GREEN_ENERGY: ["SOLAR", "BIOGAS", "WHEELING", "SENSORS", "LED", "OTHER_CLEAN"],
  GREEN_WATER: ["RAIN_WATER", "WELL_RECHARGE", "TANKS_BUNDS", "WASTE_WATER", "WATER_BODIES"],
  GREEN_GROUNDS: ["FEWER_VEHICLES", "BICYCLES", "PATHWAYS", "NO_PLASTIC", "PLANTING"],
  GREEN_ACCESS: ["RAMPS_LIFTS", "WASHROOMS", "SIGNS", "ASSISTIVE", "HELP"],
} as const;
export type IqacOptionList = keyof typeof IQAC_OPTION_LISTS;
export const iqacOptionListSchema = z.enum(["FEEDBACK", "RULES", "QUALITY", "EGOVERNANCE", "GREEN", "GREEN_ENERGY", "GREEN_WATER", "GREEN_GROUNDS", "GREEN_ACCESS"]);
/** One tick: the list, its code, and the file or the link that shows it. A tick set needs one of the two; one taken off needs neither. */
export const iqacOptionSaveSchema = z
  .object({ list: iqacOptionListSchema, code: z.string().max(40), on: z.boolean(), fileId: z.string().min(1).max(200).nullable().default(null), link: z.string().trim().url().max(500).refine((u) => u.startsWith("https://"), "https").nullable().default(null) })
  .refine((o) => (IQAC_OPTION_LISTS[o.list] as readonly string[]).includes(o.code), { message: "code", path: ["code"] })
  .refine((o) => !o.on || o.fileId !== null || o.link !== null, { message: "evidence", path: ["fileId"] })
  // "On the college's website" is shown by the page itself, never by a document.
  .refine((o) => !o.on || o.code !== "ON_WEBSITE" || o.link !== null, { message: "link", path: ["link"] });
export type IqacOptionSave = z.infer<typeof iqacOptionSaveSchema>;

/* -------------------------------------------------------------------------- */
/* Shapes                                                                      */
/* -------------------------------------------------------------------------- */

const id = z.string().min(1).max(64);
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** A day a caller sends (TA-071): one that exists, so "2031-13-01" cannot walk around the cycle's five-year cap or make a joining date NaN. */
const dayIn = realDateKey;
const fileRef = z.object({ fileId: z.string(), title: z.string() });

export const iqacMetricInputSchema = z.object({
  key: z.string(),
  label: z.string(),
  value: z.number().nullable(),
  /** ROWS: counted from the platform's rows; ENTERED: typed by the IQAC with evidence; MISSING: the rows do not exist (yet). */
  source: z.enum(["ROWS", "ENTERED", "MISSING"]),
  reason: z.string().nullable(),
});
export const iqacMetricViewSchema = z.object({
  code: z.string(),
  ki: z.string(),
  kind: z.enum(NAAC_METRIC_KINDS),
  weight: z.number(),
  text: z.string(),
  formula: naacFormulaIdSchema.nullable(),
  window: z.enum(NAAC_WINDOWS),
  value: z.number().nullable(),
  /** 0–4: the platform's reading for QN, the coordinator's provisional score for QL; null when not scored yet. */
  score: z.number().nullable(),
  provisional: z.boolean(),
  /** One sentence in the reader's language: how the value came out of the rows. */
  why: z.string(),
  inputs: z.array(iqacMetricInputSchema),
  evidence: z.array(z.object({ type: z.string(), id: z.string(), label: z.string() })),
  files: z.array(fileRef),
  note: z.string(),
  computedAt: z.string().datetime().nullable(),
  /** CGPA the college would gain with one more unit of this metric's lever (a QL: one step of score). */
  gainPerUnit: z.number(),
  unit: z.string(),
});
export type IqacMetricView = z.infer<typeof iqacMetricViewSchema>;

export const iqacCycleSchema = z.object({
  id: z.string(),
  framework: naacFrameworkSchema,
  institutionType: z.string(),
  windowFrom: dateKey,
  windowTo: dateKey,
  status: z.enum(CYCLE_STATUSES),
  cgpa: z.number().nullable(),
  grade: z.string().nullable(),
  computedAt: z.string().datetime().nullable(),
  metricCount: z.number().int(),
  scoredCount: z.number().int(),
  /** The metric list the cycle is read by (NaacFramework.edition); absent on the list the platform began with. */
  edition: z.string().optional(),
  /** The list itself (NAAC_LIST_CODES) where it is not `framework`: an installed phone knows only the older codes. */
  list: z.string().optional(),
  /** How many of the window's years the figures count, "3 of 5 years counted". Absent from older servers. */
  years: z.object({ counted: z.number().int(), of: z.number().int() }).optional(),
  /** The sentence that stands in place of a score at a college NAAC grades by a manual of its own (law, teacher education, health sciences); `cgpa` and `grade` are then null. */
  ownManual: z.string().optional(),
});
export type IqacCycle = z.infer<typeof iqacCycleSchema>;
export const iqacCyclesSchema = z.object({ items: z.array(iqacCycleSchema), canEdit: z.boolean() });
/** `fromCycleId`: the earlier cycle whose written answers, their scores and typed figures the new one starts with. */
export const iqacCycleCreateSchema = z.object({ windowFrom: dayIn, windowTo: dayIn, fromCycleId: z.string().min(1).max(60).optional() });
export const iqacCycleDatesSchema = z.object({ windowFrom: dayIn, windowTo: dayIn });
export const iqacCycleReopenSchema = z.object({ reason: z.string().trim().min(3).max(300) });

/** A described question of the yearly report that has no place among the cycle's metrics: what the coordinator wrote, with no score. */
export const iqacYearlyQuestionSchema = z.object({
  /** Its number on the older list, which the yearly report keeps: the cycle's own list may use the same number for another metric. */
  code: z.string(),
  text: z.string(),
  note: z.string(),
  evidence: z.array(z.object({ type: z.string(), id: z.string(), label: z.string() })),
  files: z.array(fileRef),
});
export type IqacYearlyQuestion = z.infer<typeof iqacYearlyQuestionSchema>;

export const iqacPredictorSchema = z.object({
  cycle: iqacCycleSchema,
  criteria: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      weight: z.number(),
      score: z.number(),
      /** `noScore`: none of its metrics can have a score, so `score` is 0 and says nothing. */
      kis: z.array(z.object({ code: z.string(), name: z.string(), weight: z.number(), score: z.number(), noScore: z.boolean().optional(), metrics: z.array(iqacMetricViewSchema) })),
    }),
  ),
  nextBand: z.object({ grade: z.string(), min: z.number(), distance: z.number() }).nullable(),
  cheapest: z.array(z.object({ code: z.string(), text: z.string(), gainPerUnit: z.number(), unit: z.string() })),
  trend: z.array(z.object({ term: z.string(), cgpa: z.number(), computedAt: z.string().datetime() })),
  entered: z.array(z.object({ key: iqacEnteredInputSchema, label: z.string(), value: z.number().nullable() })),
  /** The college's own figures without a score, where `cycle.ownManual` stands; `criteria` is then empty. */
  records: z.array(iqacMetricInputSchema).optional(),
  /** The described questions written for the yearly report alone: all of them where `cycle.ownManual` stands, else those the cycle's list has no place for. Absent where there are none. */
  yearly: z.array(iqacYearlyQuestionSchema).optional(),
  /** The same figures typed a year at a time, and the ticks: each absent where the cycle holds none. */
  enteredByYear: z.array(z.object({ key: iqacEnteredInputSchema, year: z.number().int(), value: z.number().nullable() })).optional(),
  /** The financial years of the window that are over, by the year their April falls in, each with the bills recorded in it (₹ lakh): a help beside the audited amounts, which are typed. */
  spendingYears: z.array(z.object({ year: z.number().int(), billsLakhs: z.number().nullable() })).optional(),
  options: z.array(z.object({ list: iqacOptionListSchema, code: z.string(), on: z.boolean(), fileId: z.string().nullable(), link: z.string().nullable() })).optional(),
  canEdit: z.boolean(),
});
export type IqacPredictor = z.infer<typeof iqacPredictorSchema>;

/** POST …/metrics/{code}: a qualitative score with evidence (at least one file or row), or a note. */
export const iqacScoreSchema = z.object({
  score: z.number().min(0).max(4).multipleOf(0.25),
  note: z.string().trim().max(4000).default(""),
  fileIds: z.array(z.string().min(1).max(200)).max(20).default([]),
  evidence: z.array(z.object({ type: z.enum(["ResearchItem", "Activity", "CommitteeMeeting", "Survey", "ActionTakenReport", "Filing"]), id })).max(50).default([]),
});
/** POST …/yearly/{code}: what the yearly report prints for one of its described questions. With no file and no row, those cited before stay. */
export const iqacYearlyAnswerSchema = iqacScoreSchema.omit({ score: true }).extend({ note: z.string().trim().min(1).max(4000) });
/** POST …/inputs: the figures the platform does not hold, each with a file. */
export const iqacInputsSaveSchema = z.object({ values: z.array(z.object({ key: iqacEnteredInputSchema, value: z.number().min(0).max(1e9).nullable() })).max(IQAC_ENTERED_INPUTS.length), fileIds: z.array(z.string().min(1).max(200)).max(5).default([]),
  /** The same figures a year at a time: `year` is the year it begins in, 2025 for 2025-26. What was spent goes by the financial year, 2025 for April 2025 to March 2026. */
  byYear: z.array(z.object({ key: iqacEnteredInputSchema, year: z.number().int().min(2000).max(2100), value: z.number().min(0).max(1e9).nullable() })).max(IQAC_ENTERED_INPUTS.length * 6).optional(),
  options: z.array(iqacOptionSaveSchema).max(20).optional(),
}).refine((b) => b.values.length > 0 || Boolean(b.byYear?.length) || Boolean(b.options?.length), { message: "values", path: ["values"] });

export const iqacEvidenceUploadSchema = z.object({ fileId: z.string().min(1).max(200), title: z.string().trim().min(2).max(200) });
export const iqacFileSchema = z.object({ fileId: z.string(), title: z.string(), uploadedAt: z.string().datetime(), by: z.string() });
export const iqacEvidenceQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1) });
/** `notShown`: how many older ones follow; `page` in the address asks for the next 200. */
export const iqacFilesSchema = z.object({ items: z.array(iqacFileSchema), notShown: z.number().int().optional() });

/* Registers ----------------------------------------------------------------- */

export const researchItemSaveSchema = z.object({
  kind: researchKindSchema,
  title: z.string().trim().min(3).max(400),
  indexing: researchIndexingSchema.default("NONE"),
  year: z.number().int().min(1950).max(2100),
  amountLakhs: z.number().min(0).max(100000).nullable().default(null),
  facultyMembershipId: id.nullable().default(null),
  departmentId: z.string().max(64).nullable().default(null),
  fileId: z.string().max(200).nullable().default(null),
  /** An agreement's last day; kind MOU only. Null or left out: no end is said. */
  endsOn: dayIn.nullable().optional(),
  /** One of the kinds that came later (RESEARCH_DETAIL_KINDS); it is the one kept, and `kind` is then the nearest old one. */
  detailKind: researchDetailKindSchema.nullable().optional(),
  /** A paper's journal, authors and identifiers, a patent's numbers and days, citations, a grant's agency. */
  detail: researchDetailSchema.optional(),
  /** The other teachers of the college on the entry. It counts once for the college and once for each of them. */
  facultyIds: z.array(id).max(50).optional(),
  /** Where the register holds this DOI already: put the teacher on that entry instead of refusing. */
  joinDoi: z.boolean().optional(),
});
/** POST …/research/{itemId}: what is left out stays as it is; `detail` replaces the whole of what was said. */
export const researchItemUpdateSchema = z.object({
  kind: researchKindSchema.optional(),
  detailKind: researchDetailKindSchema.nullable().optional(),
  title: z.string().trim().min(3).max(400).optional(),
  indexing: researchIndexingSchema.optional(),
  year: z.number().int().min(1950).max(2100).optional(),
  amountLakhs: z.number().min(0).max(100000).nullable().optional(),
  departmentId: z.string().max(64).nullable().optional(),
  /** A new file in the place of the old one. */
  fileId: z.string().max(200).nullable().optional(),
  endsOn: dayIn.nullable().optional(),
  detail: researchDetailSchema.optional(),
  /** Every teacher on the entry, the first one first. */
  facultyIds: z.array(id).max(50).optional(),
  /** The day the paper was retracted; null takes the mark off. */
  retractedOn: dayIn.nullable().optional(),
  /** The entry's `updatedAt` as it was read: a change made by somebody else since then is then refused (409) and not written over. */
  seen: z.string().max(40).optional(),
});
export const researchItemCheckSchema = z.object({ checked: z.boolean(), seen: z.string().max(40).optional() });
export const researchItemSchema = z.object({
  id: z.string(),
  kind: researchKindSchema,
  title: z.string(),
  indexing: researchIndexingSchema,
  year: z.number().int(),
  amountLakhs: z.number().nullable(),
  facultyMembershipId: z.string().nullable(),
  facultyName: z.string().nullable(),
  departmentId: z.string().nullable(),
  fileId: z.string().nullable(),
  mine: z.boolean(),
  endsOn: dateKey.nullable().optional(),
  /** How many activities were done under an agreement; kind MOU only. */
  activities: z.number().int().optional(),
  /** The exact kind where it is one that came later; `kind` is then the nearest old one. */
  detailKind: researchDetailKindSchema.optional(),
  detail: researchDetailSchema.optional(),
  /** Every teacher of the college on the entry, the first one first. */
  faculty: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
  /** The day the quality desk last checked the entry as it stands; null: not checked since its last change. */
  checkedOn: dateKey.nullable().optional(),
  /** The paper was retracted that day: it stays on the list and leaves every count. */
  retractedOn: dateKey.nullable().optional(),
  canEdit: z.boolean().optional(),
  canRemove: z.boolean().optional(),
  updatedAt: z.string().datetime().optional(),
});
export const researchRegisterSchema = z.object({
  items: z.array(researchItemSchema),
  /** Per teacher: every item by kind over the teachers of today, and the first and last year on the register (null with no item). */
  perTeacher: z.object({ teachers: z.number().int(), publications: z.number(), books: z.number(), fromYear: z.number().int().nullable().optional(), toYear: z.number().int().nullable().optional() }),
  scope: z.enum(["MINE", "DEPARTMENT", "COLLEGE"]),
  /** The agreements among the items with no activity under them: NAAC counts none of these. */
  agreementsNotCounted: z.number().int().optional(),
  /** Whether the caller is the quality desk, which checks entries. */
  canCheck: z.boolean().optional(),
  notChecked: z.number().int().optional(),
  retracted: z.number().int().optional(),
  /** Patents by the calendar year of each step, from the days written on them. */
  patentYears: z.array(z.object({ year: z.number().int(), filed: z.number().int(), published: z.number().int(), granted: z.number().int() })).optional(),
  /** The latest count of each paper, added up by who counted; hIndex: so many papers were each cited at least that often. */
  citations: z.array(z.object({ source: citationSourceSchema, papers: z.number().int(), count: z.number().int(), hIndex: z.number().int() })).optional(),
});

/** What an activity was besides its kind: a national day kept, which NAAC does not count as extension work, or work for inclusion, which has no kind of its own. There is no column for it: Activity.theme holds it, which only a capacity-building activity fills otherwise. It goes out in `mark` alone, never in `theme`, which an installed phone reads by the list of themes. */
export const ACTIVITY_MARKS = ["NATIONAL_DAY", "INCLUSION"] as const;
export const activityMarkSchema = z.enum(ACTIVITY_MARKS);
export type ActivityMark = z.infer<typeof activityMarkSchema>;
export const activitySaveSchema = z.object({
  kind: activityKindSchema,
  title: z.string().trim().min(3).max(300),
  at: dayIn,
  participants: z.number().int().min(0).max(100000).default(0),
  // Large cap on purpose (item 16, 2 Nov 2026): a college-wide activity (a convocation, an NSS camp) names most of the roll; `participants` carries the count beyond it.
  participantMembershipIds: z.array(id).max(2000).default([]),
  theme: capacityThemeSchema.nullable().default(null),
  departmentId: z.string().max(64).nullable().default(null),
  fileId: z.string().max(200).nullable().default(null),
  /** The college's own agreement (a research item of kind MOU) the activity was done under. */
  agreementId: z.string().min(1).max(64).nullable().optional(),
  mark: activityMarkSchema.nullable().optional(),
  awareness: awarenessSubjectSchema.nullable().optional(),
  /** How long a course ran; asked of a VALUE_ADDED_COURSE, and of nothing else. */
  hours: z.number().min(0.5).max(5000).nullable().optional(),
  ...activityMoreSave,
});
/** A correction carries the whole activity. The document, the department and what else was said of it stay as they are where they are left out. */
export const activityChangeSchema = activitySaveSchema.extend({ version: z.string().min(1).max(100), fileId: z.string().min(1).max(200).nullable().optional(), departmentId: z.string().min(1).max(64).nullable().optional() });
export const activitySchema = z.object({ id: z.string(), kind: activityKindSchema, title: z.string(), at: dateKey, participants: z.number().int(), staffParticipants: z.number().int(), theme: capacityThemeSchema.nullable(), departmentId: z.string().nullable(), fileId: z.string().nullable(), agreementId: z.string().nullable().optional(), mark: activityMarkSchema.nullable().optional(), hours: z.number().nullable().optional(), awareness: z.string().nullable().optional(), /** Who took part, by name. */ people: z.array(activityPersonSchema).optional(), ...activityMoreView });
export const activitiesSchema = z.object({
  items: z.array(activitySchema),
  canEdit: z.boolean(),
  /** What an activity may be recorded under: the college's agreements. Only for one who may add an activity. */
  agreements: z.array(z.object({ id: z.string(), title: z.string(), year: z.number().int(), endsOn: dateKey.nullable() })).optional(),
  /** Whom a head of department may name as taking part: the department's own staff. */
  staff: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
  /** The courses among the items that NAAC does not count, as no run of them is known to have lasted 30 hours. */
  coursesNotCounted: z.number().int().optional(),
  /** The faculty development programmes on the register said to have lasted fewer than five days: NAAC counts nobody for them. */
  trainingsNotCounted: z.number().int().optional(),
  /** The academic years with an activity, newest first; `year` in the address asks for one of them. */
  years: z.array(z.number().int()).optional(),
  /** How many older ones of what was asked are not among the items. */
  notShown: z.number().int().optional(),
});

const committeeName = z.string().trim().min(3).max(200);
const committeeNames = z.array(z.object({ name: z.string().trim().min(2).max(120), role: z.string().trim().max(120).default(""), membershipId: id.nullable().default(null) })).max(40);
/** The internal committee and the anti-ragging committee may be saved without a member: theirs are picked one at a time (POST /api/v1/committees/{committeeId}/members). */
export const committeeSaveSchema = z.object({ kind: committeeKindSchema, name: committeeName, members: committeeNames.default([]) }).refine((c) => c.members.length > 0 || c.kind === "ICC" || c.kind === "ANTI_RAGGING", { path: ["members"], message: "members" });
export const committeeMeetingSaveSchema = z.object({ at: dayIn, minutesFileId: z.string().max(200).nullable().default(null), actionTaken: z.string().trim().max(4000).default("") });
/** A committee's kind stays as it was made: it decides who may read its minutes. */
export const committeeChangeSchema = z.object({ name: committeeName, /** The whole new list; left out, the members stay. Refused for the two committees whose members are picked one at a time. */ members: committeeNames.min(1).optional() });
/** `minutesFileId` left out keeps the minutes already there. */
export const committeeMeetingChangeSchema = z.object({ at: dayIn, minutesFileId: z.string().max(200).nullable().optional(), actionTaken: z.string().trim().max(4000).default("") });
export const committeeSchema = z.object({
  id: z.string(),
  kind: committeeKindSchema,
  name: z.string(),
  /** `seat` is one of COMMITTEE_SEAT_CODES (./cases.ts), as a plain string; `account`: picked from the staff and not typed; `confirmed`: by the principal. */
  members: z.array(z.object({ name: z.string(), role: z.string(), membershipId: z.string().nullable(), memberId: z.string().optional(), seat: z.string().optional(), /** The day the seat begins, where it has not begun yet. */ startsOn: dateKey.nullable().optional(), termEndsOn: dateKey.nullable().optional(), confirmed: z.boolean().optional(), account: z.boolean().optional() })),
  meetings: z.array(z.object({ id: z.string(), at: dateKey, minutesFileId: z.string().nullable(), actionTaken: z.string() })),
  /** Whether the reader may record and change this committee's meetings. */
  canMinute: z.boolean().optional(),
  /** What was decided and the minutes are kept from this reader: only the days are here. */
  minutesShut: z.boolean().optional(),
  /** ICC_WARNINGS (./cases.ts), for the office and the principal: whom it is about, or how many of how many. */
  warnings: z.array(z.object({ code: z.string(), names: z.array(z.string()).optional(), n: z.number().int().optional(), of: z.number().int().optional() })).optional(),
});
export const committeesSchema = z.object({ items: z.array(committeeSchema), canEdit: z.boolean() });

/* Surveys -------------------------------------------------------------------- */

export const surveySaveSchema = z.object({
  kind: surveyKindSchema,
  title: z.string().trim().min(3).max(200),
  opensOn: dayIn,
  closesOn: dayIn,
  /** COURSE_FEEDBACK only: the academics builder's CourseOffering id. */
  offeringId: z.string().max(64).nullable().default(null),
  termId: z.string().max(64).nullable().default(null),
});
export const surveySchema = z.object({
  id: z.string(),
  kind: surveyKindSchema,
  title: z.string(),
  opensOn: dateKey,
  closesOn: dateKey,
  offeringId: z.string().nullable(),
  status: z.enum(["UPCOMING", "OPEN", "CLOSED"]),
  responses: z.number().int(),
  anonymous: z.boolean(),
  atrPublishedAt: z.string().datetime().nullable(),
  /** An exit survey's answers from students who are not in the last year: still inside `responses` while it is open, left out of it once it is closed. Absent where there are none. */
  leftOut: z.number().int().optional(),
});
export const surveysSchema = z.object({ items: z.array(surveySchema), canEdit: z.boolean() });
export const surveyResultsSchema = z.object({
  survey: surveySchema,
  /** Aggregates only, never a respondent: mean (0–4) and the count of each answer per question. Hidden below five responses. */
  questions: z.array(z.object({ code: z.string(), label: z.string(), mean: z.number().nullable(), counts: z.array(z.number().int()) })),
  overall: z.number().nullable(),
  suppressed: z.boolean(),
  atr: z.object({ text: z.string(), fileId: z.string().nullable(), publishedAt: z.string().datetime().nullable() }).nullable(),
});
export const surveyAnswerSchema = z.object({ answers: z.record(z.string().max(40), z.number().int().min(0).max(4)) });
export const surveyTranscribeSchema = z.object({ answers: z.record(z.string().max(40), z.number().int().min(0).max(4)), source: z.string().trim().min(2).max(200) });
export const actionTakenSaveSchema = z.object({ text: z.string().trim().min(10).max(8000), fileId: z.string().max(200).nullable().default(null), publish: z.boolean().default(false) });

/* The student's voice ------------------------------------------------------- */

export const voiceSchema = z.object({
  surveys: z.array(z.object({ id: z.string(), kind: surveyKindSchema, title: z.string(), closesOn: dateKey, answered: z.boolean(), questions: z.array(z.object({ code: z.string(), label: z.string() })) })),
  grievances: z.array(z.object({ id: z.string(), kind: grievanceKindSchema, text: z.string(), status: grievanceStatusSchema, filedAt: z.string().datetime(), /** The day it was filed, in the college's own time. */ filedOn: dateKey.optional(), dueOn: dateKey, overdue: z.boolean(), response: z.string(), escalatedAt: z.string().datetime().nullable() })),
  canFileGrievance: z.boolean(),
});
/** G-5: a signed link for one respondent of an employer's or a parent's survey, and what a signed-out respondent reads through it. */
export const surveyLinkSchema = z.object({ token: z.string(), path: z.string() });
export const publicSurveySchema = z.object({ title: z.string(), kind: surveyKindSchema, closesOn: dateKey, answered: z.boolean(), questions: z.array(z.object({ code: z.string(), label: z.string() })) });
export const grievanceFileSchema = z.object({ kind: grievanceKindSchema, text: z.string().trim().min(10).max(4000), fileId: z.string().max(200).nullable().default(null), anonymousToStaff: z.boolean().default(false),
  /** Harassment and ragging: when it (last) happened, and whom it is about — the committee's members, the principal and the office are offered; whoever is ticked is shut out before anybody is told. `noneOfThese` says that none of them was meant. */
  incidentOn: realDateKey.nullable().optional(),
  about: z.array(z.object({ membershipId: id.nullable().default(null), name: z.string().trim().max(120).default("") })).max(20).optional(),
  noneOfThese: z.boolean().optional(),
});
export const grievanceActionSchema = z.object({ action: z.enum(["ACKNOWLEDGE", "RESOLVE", "ESCALATE"]), note: z.string().trim().min(2).max(4000) });
export const grievanceDeskSchema = z.object({
  items: z.array(z.object({ id: z.string(), kind: grievanceKindSchema, text: z.string(), by: z.string(), status: grievanceStatusSchema, filedAt: z.string().datetime(), /** The day it was filed, in the college's own time. */ filedOn: dateKey.optional(), dueOn: dateKey, overdue: z.boolean(), response: z.string(), ombudspersonNote: z.string(), committee: committeeKindSchema, fileId: z.string().nullable(), /** Harassment and ragging: the case's own reference, and its next legal day. */ caseReference: z.string().nullable().optional(), nextOn: dateKey.nullable().optional(), /** False where whoever complained has no account here, and so is told nothing. */ hasAccount: z.boolean().optional() })),
  summary: z.object({ month: z.string(), filed: z.number().int(), resolved: z.number().int(), withinLimit: z.number().int(), overdue: z.number().int(), escalated: z.number().int(), open: z.number().int() }),
  /** Ragging and harassment, counted apart: `summary` counts the ordinary grievances only. */
  apart: z.array(z.object({ kind: grievanceKindSchema, filed: z.number().int(), resolved: z.number().int(), withinLimit: z.number().int(), overdue: z.number().int(), escalated: z.number().int(), open: z.number().int() })).optional(),
  canAct: z.boolean(),
});

/* Faculty records ------------------------------------------------------------ */

export const facultyRecordSaveSchema = z.object({
  membershipId: id,
  designation: facultyDesignationSchema,
  appointment: facultyAppointmentSchema,
  /** The exact appointment, which wins over the four of `appointment`; left out by a phone in use. */
  appointmentExact: facultyAppointmentExactSchema.optional(),
  highestQualification: facultyQualificationSchema,
  netSetQualified: z.boolean().default(false),
  experienceBeforeYears: z.number().min(0).max(60).default(0),
  /** Left out, it stays as it stands; null takes it away, from the staff record too where both had the same day. */
  joinedOn: dayIn.nullable().optional(),
  /** Left out, it stays as it stands: the office's form does not ask it. */
  departmentId: z.string().max(64).nullable().optional(),
  apaarFacultyId: z.string().trim().max(40).nullable().default(null),
  /** Typed once and sealed; omitted keeps the one on file. */
  pan: z.string().trim().toUpperCase().regex(PAN_PATTERN).nullable().optional(),
  apiScoreInputs: z.object({ teaching: z.number().min(0).max(1000).default(0), research: z.number().min(0).max(1000).default(0), service: z.number().min(0).max(1000).default(0) }).default({}),
  /** Whether the master's degree is an M.E. or M.Tech, and whether other duties lower the teaching hours: which duties is never asked. Null: not said; left out: as it stands. */
  masterInEngineering: z.boolean().nullable().optional(),
  loadRelief: z.boolean().nullable().optional(),
});
export const facultyRecordSchema = z.object({
  membershipId: z.string(),
  name: z.string(),
  role: z.string(),
  designation: facultyDesignationSchema.nullable(),
  appointment: facultyAppointmentSchema.nullable(),
  appointmentExact: facultyAppointmentExactSchema.nullable().optional(),
  highestQualification: facultyQualificationSchema.nullable(),
  netSetQualified: z.boolean(),
  experienceYears: z.number().nullable(),
  /** The faculty record's day, or the staff record's where it has none. */
  joinedOn: dateKey.nullable(),
  /** What the office's staff record says of the same things, for the office to see where the two differ; null with no staff record, and for a reader outside the office. */
  staffRecord: z.object({ designation: z.string().nullable(), qualification: z.string().nullable(), joinedOn: dateKey.nullable(), appointmentType: z.string().nullable() }).nullable().optional(),
  departmentId: z.string().nullable(),
  apaarFacultyId: z.string().nullable(),
  panLast4: z.string().nullable(),
  apiScore: z.number(),
  experienceBeforeYears: z.number(),
  apiScoreInputs: z.object({ teaching: z.number(), research: z.number(), service: z.number() }),
  fdps: z.number().int(),
  publications: z.number().int(),
  complete: z.boolean(),
  masterInEngineering: z.boolean().nullable().optional(),
  loadRelief: z.boolean().nullable().optional(),
  /** The teacher's public researcher numbers (ORCID, Scopus…). */
  researcherIds: researcherIdsSchema.optional(),
});
export const facultyRecordsSchema = z.object({ items: z.array(facultyRecordSchema), canEdit: z.boolean(), ratio: z.object({ students: z.number().int(), fullTime: z.number().int() }), /** A line for each teacher whose staff record and faculty record give a different designation or joining day, in the reader's language. */ recordsDiffer: z.array(missingLineSchema).optional() });

/* The teachers counted in a year --------------------------------------------- */

export const teachersCountedQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });
/** A reason takes the teacher off the year's count, null counts them again; whoever is not named stays as they were. */
export const teachersCountedSaveSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  items: z.array(z.object({ membershipId: id, reason: teacherLeftOutReasonSchema.nullable() })).min(1).max(1000),
});
/** Every full-time teacher on the staff at any time in the year: those who served part of it first, with the day they joined and, where it falls in the year, the day they left. */
export const teachersCountedSchema = z.object({
  year: z.number().int(),
  canEdit: z.boolean(),
  counted: z.number().int(),
  items: z.array(z.object({ membershipId: z.string(), name: z.string(), designation: facultyDesignationSchema.nullable(), partOfYear: z.boolean(), joinedOn: dateKey.nullable(), leftOn: dateKey.nullable(), reason: teacherLeftOutReasonSchema.nullable() })),
});
export type TeachersCountedView = z.infer<typeof teachersCountedSchema>;

/* What the college types for its yearly report to NAAC (AQAR) ------------------ */

/** The statement on the education policy: six heads, in the form's order, and 500 words in all. */
export const AQAR_POLICY_HEADS = ["disciplines", "creditBank", "skills", "indianKnowledge", "outcomes", "distance"] as const;
export type AqarPolicyHead = (typeof AQAR_POLICY_HEADS)[number];
export const AQAR_POLICY_WORDS = 500;
/** A described question is answered in 100 to 200 words. */
export const AQAR_ANSWER_WORDS = { least: 100, most: 200 } as const;
export const AQAR_CONTRIBUTIONS = 5;
/** The items of the form that ask for a page of the college's website: the item's own number, and for 3 the report of the year before. */
export const AQAR_LINK_ITEMS = ["3", "3-AQAR", "4", "8", "9", "1.4.2", "2.7.1"] as const;
export type AqarLinkItem = (typeof AQAR_LINK_ITEMS)[number];
export const wordsIn = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;

const aqarLine = (most: number) => z.string().trim().min(1).max(most);
const aqarLinkSchema = z.string().trim().max(500).url().regex(/^https?:\/\//i);
const aqarPolicyText = z.string().trim().max(4000).optional();
export const aqarPartASchema = z.object({
  plan: z.array(z.object({ action: aqarLine(1000), /** Empty until the year has shown what came of it. */ outcome: z.string().trim().max(1000) })).max(40).optional(),
  contributions: z.array(aqarLine(1000)).max(AQAR_CONTRIBUTIONS).optional(),
  funds: z.array(z.object({ scheme: aqarLine(200), agency: aqarLine(200), year: z.number().int().min(1950).max(2100), amountPaise: z.number().int().min(0).max(1_000_000_000_000) })).max(60).optional(),
  links: z.object({ "3": aqarLinkSchema, "3-AQAR": aqarLinkSchema, "4": aqarLinkSchema, "8": aqarLinkSchema, "9": aqarLinkSchema, "1.4.2": aqarLinkSchema, "2.7.1": aqarLinkSchema }).partial().optional(),
  approvedBy: z.object({ body: aqarLine(200), on: realDateKey }).nullable().optional(),
  /** Items 6 and 10 of the form: the day the quality cell was set up, and whether an agency paid for its work in the year. */
  establishedOn: realDateKey.nullable().optional(),
  cellFunds: z.object({ received: z.boolean(), amountPaise: z.number().int().min(0).max(1_000_000_000_000).nullable() }).nullable().optional(),
  policy: z.object({ disciplines: aqarPolicyText, creditBank: aqarPolicyText, skills: aqarPolicyText, indianKnowledge: aqarPolicyText, outcomes: aqarPolicyText, distance: aqarPolicyText }).optional(),
});
export type AqarPartA = z.infer<typeof aqarPartASchema>;
/**
 * Each part sent replaces that part whole and the others stand; an empty text takes the year's answer back. `was` is the
 * part, or the answer, as the writer had it on the screen: where it has changed since, nothing is saved (409).
 */
export const aqarSaveSchema = z
  .object({ year: z.number().int().min(2000).max(2100), partA: aqarPartASchema.optional(), was: aqarPartASchema.optional(), answers: z.array(z.object({ code: z.string().trim().min(5).max(12), text: z.string().trim().max(4000), was: z.string().trim().max(4000).optional() })).max(130).optional() })
  .refine((v) => Object.keys(v.partA ?? {}).length > 0 || (v.answers?.length ?? 0) > 0, { path: ["partA"] });
export const aqarQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });
const aqarLineOfReport = z.object({ label: z.string(), value: z.string() });
export const aqarViewSchema = z.object({
  year: z.number().int(),
  canEdit: z.boolean(),
  /** Why nothing can be changed: the year's report is signed off or filed, or waits for the principal. */
  locked: z.enum(["SIGNED_OFF", "WITH_PRINCIPAL"]).nullable(),
  /** No accreditation cycle holds the year, so what is typed with a cycle's figures has no place for it. */
  noCycle: z.boolean().optional(),
  partA: aqarPartASchema,
  policyWords: z.number().int(),
  members: z.array(z.object({ name: z.string(), as: z.string() })),
  meetings: z.array(dateKey),
  /** What the records count for the statement on the education policy, and the extended profile: the report's own lines, in the reader's language. */
  policyCounts: z.array(aqarLineOfReport),
  profile: z.array(aqarLineOfReport),
  questions: z.array(
    z.object({
      code: z.string(),
      criterion: z.string(),
      kind: z.enum(["QnM", "QlM"]),
      text: z.string(),
      /** The year's own numbers behind the figure, in the reader's language, and the figure (a share with its %, an amount with its share beside it) or the answer the report prints now; empty where there is none. */
      numbers: z.string(),
      value: z.string(),
      /** This year's own typed answer; empty: none. */
      answer: z.string(),
      /** The value is the records' and the typed answer is printed beside it. */
      beside: z.boolean(),
      /** With no answer of its own the year prints what was written for the cycle, which may be another year's. */
      fromCycle: z.boolean(),
    }),
  ),
});
export type AqarView = z.infer<typeof aqarViewSchema>;

/* Filings -------------------------------------------------------------------- */

/** `departmentId`: the engineering department an NBA SAR is for (one SAR per department per year); every other kind is the college's and ignores it. */
/** `again`: make it although that year's is already filed (audit of 5 Oct 2026, A3-journeys-35); without it that is refused with the warning. */
export const collegeFilingGenerateSchema = z.object({ kind: collegeFilingKindSchema, year: z.number().int().min(2000).max(2100), cycleId: z.string().max(64).nullable().default(null), departmentId: z.string().max(64).nullable().default(null), again: z.boolean().default(false), /** The engineering programme a report of the Accreditation Board is for. */ programmeId: z.string().max(64).nullable().optional() });
export const collegeFilingSchema = z.object({
  id: z.string(),
  kind: collegeFilingKindSchema,
  year: z.number().int(),
  format: z.enum(["PDF", "CSV"]),
  generatedAt: z.string().datetime(),
  hash: z.string(),
  status: collegeFilingStatusSchema,
  checked: z.boolean(),
  principalNote: z.string(),
  signedOffAt: z.string().datetime().nullable(),
  figures: z.record(z.string(), z.number()),
  /** Each figure's name in the reader's language, by its key; one that has none is left out. */
  figureNames: z.record(z.string(), z.string()).optional(),
  /** An NBA SAR's department; null for a college-wide filing (5 Oct 2026). */
  departmentId: z.string().nullable().default(null),
  /** The day the college filed it on the council's portal and the day the council approved it; `signedOffAt` is our principal's. Null: not recorded. */
  filedOn: dateKey.nullable().optional(),
  approvedOn: dateKey.nullable().optional(),
  /** The portal's receipt, opened through the file door. */
  receiptFileId: z.string().nullable().optional(),
  /** The engineering report (./nba-formats.ts): its programme, the Board's format, the label of each item by its number, and what it lacks. `format` above is the file's. */
  programmeId: z.string().nullable().optional(),
  reportFormat: z.string().nullable().optional(),
  itemLabels: z.record(z.string(), z.string()).optional(),
  missing: z.array(missingLineSchema).optional(),
  /** What an NBA report is of, in the reader's language: its course, or its department with the former format's name. */
  subject: z.string().optional(),
});
export const collegeFilingsSchema = z.object({ items: z.array(collegeFilingSchema), canGenerate: z.boolean(), canSignOff: z.boolean(), /** As on the faculty records: read before a return is made or signed. */ recordsDiffer: z.array(missingLineSchema).optional() });
export const collegeFilingSignoffSchema = z.object({ decision: z.enum(["SIGN", "RETURN"]), note: z.string().trim().max(4000).default("") });

/* The national survey's typed answers (AISHE) --------------------------------- */

/** The FilingWorksheet row, one a year, that keeps what the national survey asks and no record holds. It is the quality desk's and stays out of the councils' WORKSHEET_KINDS. */
export const AISHE_ANSWERS_KIND = "AISHE_ANSWERS";
/** The countries of ISO 3166-1, by their two letters; their names are the reader's own (Intl.DisplayNames). */
export const COUNTRY_CODES: readonly string[] = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ " +
  "DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM " +
  "PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
  "UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");
/** The survey's blocks that this sheet fills beside its programmes, teachers and scholarships, in the form's own order. */
export const AISHE_BLOCKS = ["ENROLMENT", "CORPS", "HOSTELS", "FOREIGN_STUDENTS", "RESULTS", "PLACEMENT", "DIGITAL", "POLICY", "RESEARCH", "INTERNS", "APPRENTICES", "FOREIGN_COLLABORATIONS"] as const;
export type AisheBlockCode = (typeof AISHE_BLOCKS)[number];
/**
 * The questions the college answers itself. `needs`: asked only where that other one is not answered No. A question of a
 * block that the records can answer (an NCC roll, a hostel) is asked only where the records hold nothing.
 */
export const AISHE_QUESTIONS: readonly { code: string; kind: "YES_NO" | "NUMBER"; block: AisheBlockCode; needs?: string; fromRecords?: true }[] = [
  { code: "ncc", kind: "YES_NO", block: "CORPS", fromRecords: true },
  { code: "nss", kind: "YES_NO", block: "CORPS", fromRecords: true },
  { code: "hostel", kind: "YES_NO", block: "HOSTELS", fromRecords: true },
  { code: "foreignStudents", kind: "YES_NO", block: "FOREIGN_STUDENTS", fromRecords: true },
  { code: "placementCell", kind: "YES_NO", block: "PLACEMENT" },
  { code: "digitalPayment", kind: "YES_NO", block: "DIGITAL" },
  { code: "digitalLibrary", kind: "YES_NO", block: "DIGITAL" },
  { code: "erp", kind: "YES_NO", block: "DIGITAL" },
  { code: "rfid", kind: "YES_NO", block: "DIGITAL" },
  { code: "rfidAttendance", kind: "YES_NO", block: "DIGITAL", needs: "rfid" },
  { code: "rfidAssets", kind: "YES_NO", block: "DIGITAL", needs: "rfid" },
  { code: "rfidAccess", kind: "YES_NO", block: "DIGITAL", needs: "rfid" },
  { code: "nepFollowed", kind: "YES_NO", block: "POLICY" },
  { code: "nheqf", kind: "YES_NO", block: "POLICY" },
  { code: "creditFramework", kind: "YES_NO", block: "POLICY" },
  { code: "fourYearUg", kind: "YES_NO", block: "POLICY" },
  { code: "developmentPlan", kind: "YES_NO", block: "POLICY" },
  { code: "industryAgreements", kind: "NUMBER", block: "POLICY" },
  { code: "swayam", kind: "YES_NO", block: "POLICY" },
  { code: "swayamStudents", kind: "NUMBER", block: "POLICY", needs: "swayam" },
  { code: "creditBank", kind: "YES_NO", block: "POLICY" },
  { code: "creditBankStudents", kind: "NUMBER", block: "POLICY", needs: "creditBank" },
  { code: "entryExit", kind: "YES_NO", block: "POLICY" },
  { code: "nirf", kind: "YES_NO", block: "POLICY" },
  { code: "otherRankings", kind: "YES_NO", block: "POLICY" },
  { code: "electives", kind: "YES_NO", block: "POLICY" },
  { code: "multidisciplinary", kind: "YES_NO", block: "POLICY" },
  { code: "dualProgramme", kind: "YES_NO", block: "POLICY" },
  { code: "jointProgramme", kind: "YES_NO", block: "POLICY" },
  { code: "indianKnowledge", kind: "YES_NO", block: "POLICY" },
  { code: "industryCourse", kind: "YES_NO", block: "POLICY" },
  { code: "internshipDegree", kind: "YES_NO", block: "POLICY" },
  { code: "researchCell", kind: "YES_NO", block: "RESEARCH" },
  { code: "projectsGovernment", kind: "NUMBER", block: "RESEARCH", needs: "researchCell" },
  { code: "projectsIndustry", kind: "NUMBER", block: "RESEARCH", needs: "researchCell" },
  { code: "startUps", kind: "NUMBER", block: "RESEARCH", needs: "researchCell" },
  { code: "internshipCell", kind: "YES_NO", block: "INTERNS" },
  { code: "apprenticeshipCell", kind: "YES_NO", block: "APPRENTICES" },
  { code: "apprenticesMen", kind: "NUMBER", block: "APPRENTICES", needs: "apprenticeshipCell" },
  { code: "apprenticesWomen", kind: "NUMBER", block: "APPRENTICES", needs: "apprenticeshipCell" },
  { code: "apprenticeshipProgramme", kind: "YES_NO", block: "APPRENTICES" },
  { code: "foreignCollaborations", kind: "YES_NO", block: "FOREIGN_COLLABORATIONS", fromRecords: true },
];
/** Whether an answer fits its question: YES or NO, or a whole number. Empty takes the answer back. */
export const aisheAnswerFits = (code: string, value: string): boolean => {
  const kind = AISHE_QUESTIONS.find((q) => q.code === code)?.kind;
  return !!kind && (value === "" || (kind === "YES_NO" ? value === "YES" || value === "NO" : /^\d{1,6}$/.test(value)));
};
const countryCode = z.string().refine((v) => COUNTRY_CODES.includes(v), "country");
const abroad = countryCode.refine((v) => v !== "IN", "aisheSurvey.refuseIndia");
const oncePerCountry = (rows: readonly { country: string }[]) => new Set(rows.map((r) => r.country)).size === rows.length;
export const aisheIndustryPartnerSchema = z.object({ name: z.string().trim().min(2).max(200), since: z.number().int().min(1900).max(2100).optional(), programme: z.string().trim().max(200).optional() });
export const aisheForeignCollaborationSchema = z.object({ name: z.string().trim().min(2).max(200), country: abroad, area: z.string().trim().max(200).optional(), students: z.number().int().min(0).max(100_000).optional() });
export const aisheForeignStudentsSchema = z.object({ country: abroad, men: z.number().int().min(0).max(100_000), women: z.number().int().min(0).max(100_000) }).refine((r) => r.men + r.women > 0, { message: "aisheSurvey.refuseNoStudents", path: ["men"] });
/** The stored answers of a year: counts and names of institutions only, never of a person, and nothing on religion or disability. */
export const aisheAnswersSchema = z.object({
  industryPartners: z.array(aisheIndustryPartnerSchema).max(300).optional(),
  foreignCollaborations: z.array(aisheForeignCollaborationSchema).max(300).optional(),
  foreignStudents: z.array(aisheForeignStudentsSchema).max(COUNTRY_CODES.length).refine(oncePerCountry, "aisheSurvey.refuseCountryTwice").optional(),
  policy: z.record(z.string().max(40), z.string().max(200)).optional(),
});
export type AisheAnswers = z.infer<typeof aisheAnswersSchema>;
export const aisheAnswersQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });
/** `policy` is joined to what stands, question by question, an empty answer taking one back. A list sent replaces the whole list, so it carries the `listsVersion` it was read with. */
export const aisheAnswersSaveSchema = aisheAnswersSchema.extend({ year: z.number().int().min(2000).max(2100), listsVersion: z.string().max(64).optional() });
/** One line of the sheet, in English as the survey prints it. */
export const aisheLineSchema = z.object({ field: z.string(), fact: z.string(), value: z.string() });
export const aisheSurveySchema = z.object({
  year: z.number().int(),
  canEdit: z.boolean(),
  /** The year's survey is marked filed: its answers no longer change. */
  filed: z.boolean(),
  answers: aisheAnswersSchema,
  listsVersion: z.string(),
  /** Each block with the lines the sheet prints of it and what it still lacks; none lacking: complete. */
  blocks: z.array(z.object({ code: z.enum(AISHE_BLOCKS), lines: z.array(aisheLineSchema), missing: z.array(missingLineSchema) })),
  /** The form's own checks that these records would not pass. */
  warnings: z.array(missingLineSchema),
  /** The last sheet made for the year, and whether answers were saved after it. */
  sheet: z.object({ generatedAt: z.string().datetime(), behind: z.boolean() }).nullable(),
});
export type AisheSurvey = z.infer<typeof aisheSurveySchema>;

/* The home ------------------------------------------------------------------- */

/** What the ranking's figures were read from (23 Dec 2026), its words in the reader's language. */
export const rankingBasisSchema = z.object({
  /** The three academic years of the ranking's sheet, by the year each begins in. */
  years: z.array(z.number().int()),
  /** Why no marks, no estimate and no band are given: the marks held are the Colleges list's alone. Null: an estimate is made. */
  noEstimate: z.string().nullable(),
  /** The years by name, how many batches the graduation share counts, and the teachers and students left out. */
  lines: z.array(z.string()),
});
export type RankingBasis = z.infer<typeof rankingBasisSchema>;

export const iqacOverviewSchema = z.object({
  cycle: iqacCycleSchema.nullable(),
  nextBand: z.object({ grade: z.string(), min: z.number(), distance: z.number() }).nullable(),
  cheapest: z.array(z.object({ code: z.string(), text: z.string(), gainPerUnit: z.number(), unit: z.string() })),
  counts: z.object({ research: z.number().int(), activities: z.number().int(), committees: z.number().int(), openSurveys: z.number().int(), openGrievances: z.number().int(), overdueGrievances: z.number().int(), filings: z.number().int(), awaitingSignoff: z.number().int() }),
  /** Each row's open or next window; `filedThisYear`: the return that window is for is marked filed (22 Dec 2026; the name is the released phone's). */
  /** `noticed`: the dates are those of the regulator's notice, with the operator's `note` on it (23 Dec 2026). */
  calendar: z.array(z.object({ code: z.string(), label: z.string(), from: dateKey, to: dateKey, filing: collegeFilingKindSchema, filedThisYear: z.boolean(), noticed: z.boolean().optional(), note: z.string().optional(), /** The day the college applied, where the register has it: the row then reads so and its reminders are silent. */ appliedOn: dateKey.nullable().optional() })),
  nirf: z.object({ partial: z.number(), coveredMarks: z.number(), parameters: z.array(z.object({ code: z.string(), name: z.string(), weight: z.number(), marks: z.number().nullable(), note: z.string() })), /** Absent from older servers. */ basis: rankingBasisSchema.optional() }),
  disclosurePublishedAt: z.string().datetime().nullable(),
});
export type IqacOverview = z.infer<typeof iqacOverviewSchema>;

/** `finance`: print each year's totals from the college's own ledger, as not audited; asked at every publishing, and left out unless true. */
export const disclosureSetSchema = z.object({ publish: z.boolean(), finance: z.boolean().optional() });
/** A letter of AICTE as the public page lists it. The page prints no `fileId`: its door opens the paper by the letter. */
export const disclosedLetterSchema = z.object({ id: z.string(), kind: z.string(), fromSession: z.number().int().nullable(), toSession: z.number().int().nullable(), letterNumber: z.string().nullable(), letterDate: z.string().nullable(), fileId: z.string().nullable() });
export type DisclosedLetter = z.infer<typeof disclosedLetterSchema>;
/** Names and seats: no account, no phone or email, and not whether a member is confirmed. */
export const disclosedCommitteeSchema = z.object({ kind: z.string(), name: z.string(), members: z.array(z.object({ name: z.string(), seat: z.string(), role: z.string() })) });
export type DisclosedCommittee = z.infer<typeof disclosedCommitteeSchema>;
/** What the page would list if it were published now, for the college to read first; `behind`: the page now up lists something else. `lettersFound` is above the letters given where the list was cut. */
export const disclosureGoesOutSchema = z.object({ letters: z.array(disclosedLetterSchema), lettersFound: z.number().int(), committees: z.array(disclosedCommitteeSchema), behind: z.boolean() });
export type DisclosureGoesOut = z.infer<typeof disclosureGoesOutSchema>;
export const disclosureSchema = z.object({ publishedAt: z.string().datetime().nullable(), slug: z.string(), url: z.string(), /** Whether the page now up shows the yearly ledger totals. */ finance: z.boolean().optional(), goesOut: disclosureGoesOutSchema.optional() });

export const filingFiledSchema = z.object({ fileId: z.string().max(200).nullable().default(null), filedOn: realDateKey.nullable().optional(), approvedOn: realDateKey.nullable().optional() });
export const grievanceEscalateSchema = z.object({ note: z.string().trim().min(2).max(4000) });
/** GET /api/v1/iqac/faculty-records/mine — a teacher's own record as the office keeps it; null until it does. */
export const myFacultyProfileSchema = z
  .object({ membershipId: z.string(), name: z.string(), role: z.string(), designation: z.string().nullable(), highestQualification: z.string().nullable(), netSetQualified: z.boolean(), apiScore: z.number(), fdps: z.number().int(), publications: z.number().int(), masterInEngineering: z.boolean().nullable().optional(), loadRelief: z.boolean().nullable().optional(), /** The teacher's public researcher numbers (ORCID, Scopus…). */ researcherIds: researcherIdsSchema.optional() })
  .nullable();

export type Voice = z.infer<typeof voiceSchema>;

/**
 * A FACULTY MEMBER'S PUBLIC PROFILE (5 Oct 2026; integration decision 10): the snapshot a teacher publishes for the
 * college's website, linked from the published disclosure. Codes, not words — the page says them in its reader's
 * language. No contact detail, no PAN, no student.
 */
export const facultyProfileSnapshotSchema = z.object({
  name: z.string(),
  collegeName: z.string(),
  departmentName: z.string().nullable(),
  designation: z.string(),
  qualification: z.string(),
  netSetQualified: z.boolean(),
  experienceYears: z.number(),
  research: z.array(z.object({ kind: z.string(), title: z.string(), year: z.number().int(), indexing: z.string(), /** The exact kind where it is one that came later. */ detailKind: z.string().optional() })),
});
export type FacultyProfileSnapshot = z.infer<typeof facultyProfileSnapshotSchema>;
/**
 * GET /api/v1/faculty/profile — my record's public page: whether there is a record to publish, the preview, and whether it is up.
 * website-three (17 Oct 2026): `photo`, my own public photo with when I ticked my consent (null: none), shown on the college
 * website's Faculty page and the public faculty page while the website is live; set and removed on the web.
 */
export const myFacultyPublicProfileSchema = z.object({
  hasRecord: z.boolean(),
  publishedAt: z.string().datetime().nullable(),
  preview: facultyProfileSnapshotSchema.nullable(),
  url: z.string().nullable(),
  photo: z.object({ fileId: z.string(), consentAt: z.string().datetime() }).nullable().optional(),
});
/** POST /api/v1/faculty/profile — publish (or refresh) my page, or take it down. */
export const facultyProfilePublishSchema = z.object({ publish: z.boolean() });
/** GET /api/v1/public/faculty/{slug} — a college's published profiles, signed out. */
export const publicFacultySchema = z.object({
  collegeName: z.string().nullable(),
  /** website-three (17 Oct 2026): `photoFileId` only while the college's website is live (the file is public through it then). */
  profiles: z.array(facultyProfileSnapshotSchema.extend({ id: z.string(), publishedAt: z.string().datetime(), photoFileId: z.string().nullable().optional() })),
});
