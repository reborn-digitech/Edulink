import { z } from "zod";
import { courseFiguresSchema, partRateSchema, resultHeadSchema, resultPartSchema, sheetPartSchema } from "./marks-plan";

/**
 * college-exams: the college's exam cell (module EXAMS, role EXAM_CONTROLLER;
 * the owner's plan of 4 October 2026). Sessions with a form window, forms
 * checked against attendance eligibility and no-dues, hall tickets, seating,
 * invigilation, malpractice, remuneration; external marks by double entry or
 * the university's result file; grace with the principal's approval; result
 * runs under the scheme's grading table and passing rules; revaluation,
 * backlogs, grade cards, transcripts, credits for the Academic Bank; and, for
 * an autonomous college alone, question papers in a sealed store, printing
 * lists, central assessment and the convocation.
 *
 * MARKS ARE THOUSANDTHS (`…Milli`, 45.5 → 45500) as everywhere in this
 * codebase; money is paise; credits are tenths on the wire as plain numbers
 * (`credits: 3.5`), SGPA and CGPA plain numbers with two places.
 */
const cuid = z.string().regex(/^c[a-z0-9]{20,}$/, "id");
const iso = z.string().datetime();
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date");
const paise = z.number().int().min(0).max(10_000_000);
const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const EXAM_SESSION_KINDS = ["REGULAR", "SUPPLEMENTARY"] as const;
export const examSessionKindSchema = z.enum(EXAM_SESSION_KINDS);
/** DRAFT → FORMS (the window) → CONDUCT (forms locked, the sittings) → ASSESSMENT (marks) → PUBLISHED (a run published) → CLOSED. */
export const EXAM_SESSION_STATUSES = ["DRAFT", "FORMS", "CONDUCT", "ASSESSMENT", "PUBLISHED", "CLOSED"] as const;
export const examSessionStatusSchema = z.enum(EXAM_SESSION_STATUSES);
export type ExamSessionStatus = z.infer<typeof examSessionStatusSchema>;
export const EXAM_FORM_STATUSES = ["DRAFT", "SUBMITTED", "APPROVED", "REFUSED"] as const;
export const examFormStatusSchema = z.enum(EXAM_FORM_STATUSES);
export const EXAM_COURSE_KINDS = ["REGULAR", "BACKLOG"] as const;
export const examCourseKindSchema = z.enum(EXAM_COURSE_KINDS);
export const INVIGILATION_STATUSES = ["ASSIGNED", "SWAPPED", "DONE"] as const;
export const invigilationStatusSchema = z.enum(INVIGILATION_STATUSES);
/** What the unfair-means committee may decide. */
export const MALPRACTICE_DECISIONS = ["NO_ACTION", "WARNING", "CANCEL_PAPER", "CANCEL_SESSION", "DEBAR_NEXT"] as const;
export const malpracticeDecisionSchema = z.enum(MALPRACTICE_DECISIONS);
/** What was found, as a code beside the words of the report. */
export const UNFAIR_OFFENCES = ["CHIT", "DEVICE", "COPYING", "TALKING", "IMPERSONATION", "BOOK_TAMPERED", "MISCONDUCT", "OTHER"] as const;
export const unfairOffenceSchema = z.enum(UNFAIR_OFFENCES);
export type UnfairOffence = z.infer<typeof unfairOffenceSchema>;
export const REMUNERATION_KINDS = ["SETTER", "MODERATOR", "INVIGILATOR", "ASSESSOR"] as const;
export const remunerationKindSchema = z.enum(REMUNERATION_KINDS);
/** Where a row of external marks came from. Every row after the first is a new version, never an edit. */
export const EXAM_MARK_SOURCES = ["IMPORT", "DOUBLE_ENTRY", "GRACE", "REVALUATION", "CORRECTION"] as const;
export const examMarkSourceSchema = z.enum(EXAM_MARK_SOURCES);
export const GRACE_STATUSES = ["PROPOSED", "APPROVED", "REFUSED"] as const;
export const graceStatusSchema = z.enum(GRACE_STATUSES);
/** The ordinance a grace proposal stands on: to pass a course, or to reach the next class. */
export const GRACE_RULES = ["TO_PASS", "TO_CLASS"] as const;
export const graceRuleSchema = z.enum(GRACE_RULES);
export const RESULT_RUN_STATUSES = ["DRAFT", "PUBLISHED", "SUPERSEDED"] as const;
export const resultRunStatusSchema = z.enum(RESULT_RUN_STATUSES);
/** A course's outcome: ATKT is a failed course the student may carry ("allowed to keep terms") within the scheme's limit. */
export const COURSE_RESULT_STATUSES = ["PASS", "FAIL", "ATKT", "ABSENT"] as const;
export const courseResultStatusSchema = z.enum(COURSE_RESULT_STATUSES);
export const TERM_RESULT_STATUSES = ["PASS", "ATKT", "FAIL"] as const;
export const termResultStatusSchema = z.enum(TERM_RESULT_STATUSES);
export const RESULT_CLASSES = ["DISTINCTION", "FIRST", "HIGHER_SECOND", "SECOND", "PASS"] as const;
export const resultClassSchema = z.enum(RESULT_CLASSES);
export const REVALUATION_KINDS = ["PHOTOCOPY", "REVAL"] as const;
export const revaluationKindSchema = z.enum(REVALUATION_KINDS);
export const REVALUATION_STATUSES = ["ASKED", "DECIDED", "WITHDRAWN"] as const;
export const revaluationStatusSchema = z.enum(REVALUATION_STATUSES);
/** PROVIDED is a photocopy's; UNCHANGED and CHANGED a revaluation's. */
export const REVALUATION_OUTCOMES = ["PROVIDED", "UNCHANGED", "CHANGED"] as const;
export const revaluationOutcomeSchema = z.enum(REVALUATION_OUTCOMES);
export const BACKLOG_STATUSES = ["OPEN", "CLEARED", "LAPSED"] as const;
export const backlogStatusSchema = z.enum(BACKLOG_STATUSES);
export const CREDIT_PUSH_STATUSES = ["PENDING", "SENT", "FAILED"] as const;
export const creditPushStatusSchema = z.enum(CREDIT_PUSH_STATUSES);
export const QUESTION_PAPER_STATUSES = ["ASSIGNED", "SUBMITTED", "MODERATED"] as const;
export const questionPaperStatusSchema = z.enum(QUESTION_PAPER_STATUSES);
export const ALLOCATION_STATUSES = ["ALLOTTED", "RETURNED"] as const;
export const allocationStatusSchema = z.enum(ALLOCATION_STATUSES);
/** The papers the exam cell issues with a serial and a public check; DEGREE is an autonomous college's alone. */
export const EXAM_DOCUMENT_KINDS = ["GRADE_CARD", "TRANSCRIPT", "DEGREE"] as const;
export const examDocumentKindSchema = z.enum(EXAM_DOCUMENT_KINDS);
export const CONVOCATION_STATUSES = ["DRAFT", "FINAL"] as const;
export const convocationStatusSchema = z.enum(CONVOCATION_STATUSES);

/**
 * THE BACKLOG LIMIT: a course failed may be carried and sat again for seven
 * years from the first failure, and is refused after (the owner's plan: "the
 * 7-year limit tracked"; most affiliating universities in Maharashtra allow a
 * degree within twice its length or N + 3 years — the owner confirms which).
 */
export const BACKLOG_LIMIT_YEARS = 7;
/** Days after a result is published within which a photocopy or revaluation may be asked. */
export const REVALUATION_WINDOW_DAYS = 15;

/**
 * THE FALLBACK GRADING TABLE, used only for a scheme that carries none: the
 * UGC's ten-point letter grades (Guidelines on adoption of CBCS, 2015), each
 * from its minimum percentage of the course's total.
 */
export const DEFAULT_GRADING_TABLE: readonly { grade: string; points: number; minPercent: number }[] = [
  { grade: "O", points: 10, minPercent: 90 },
  { grade: "A+", points: 9, minPercent: 80 },
  { grade: "A", points: 8, minPercent: 70 },
  { grade: "B+", points: 7, minPercent: 60 },
  { grade: "B", points: 6, minPercent: 55 },
  { grade: "C", points: 5, minPercent: 50 },
  { grade: "P", points: 4, minPercent: 40 },
  { grade: "F", points: 0, minPercent: 0 },
];

/**
 * THE FALLBACK PASSING RULES for a scheme that names none: 30 internal and 70
 * external on a hundred, 40 % in each head and overall, three failed courses
 * carried (ATKT), grace of at most 5 marks a course and 10 a session, and the
 * class bands by SGPA after the SPPU 2019 credit pattern (the scheme's own
 * `classBands` win). The owner confirms them against the university's
 * ordinance; nothing here is the university's text.
 */
export const DEFAULT_PASSING_RULES = {
  internalMax: 30,
  externalMax: 70,
  minInternalPercent: 40,
  minExternalPercent: 40,
  minTotalPercent: 40,
  atktLimit: 3,
  graceMaxPerCourse: 5,
  graceMaxPerSession: 10,
  classBands: [
    { cls: "DISTINCTION", minSgpa: 7.75 },
    { cls: "FIRST", minSgpa: 6.75 },
    { cls: "HIGHER_SECOND", minSgpa: 6.25 },
    { cls: "SECOND", minSgpa: 5.5 },
    { cls: "PASS", minSgpa: 4 },
  ] as { cls: (typeof RESULT_CLASSES)[number]; minSgpa: number }[],
} as const;

/** A late fee from a day on: the last slab whose day has come applies. */
export const examLateFeeSlabSchema = z.object({ fromDateKey: dateKey, paise });
export type ExamLateFeeSlab = z.infer<typeof examLateFeeSlabSchema>;

/* -------------------------------------------------------------------------- */
/* The controller's home and sessions                                          */
/* -------------------------------------------------------------------------- */

export const examSessionRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: examSessionKindSchema,
  termId: z.string(),
  termName: z.string(),
  status: examSessionStatusSchema,
  formOpensAt: iso.nullable(),
  formClosesAt: iso.nullable(),
  forms: z.number().int(),
  submitted: z.number().int(),
  approved: z.number().int(),
  publishedAt: iso.nullable(),
  /** From the last paper on the date sheet to the day the result first came out, or to today; absent before the last paper and where the date sheet has none. */
  resultDays: z.object({ lastPaperOn: dateKey, days: z.number().int(), outOn: dateKey.nullable(), /** Why it came late, in the controller's words. */ reason: z.string().nullable() }).optional(),
  /** How many students' results are held back now. */
  heldBack: z.number().int().optional(),
});
export type ExamSessionRow = z.infer<typeof examSessionRowSchema>;

/** GET /api/v1/exam-cell — the exam cell's home. */
export const examCellHomeSchema = z.object({
  autonomous: z.boolean(),
  canWrite: z.boolean(),
  canApproveGrace: z.boolean(),
  signatureSet: z.boolean(),
  terms: z.array(z.object({ id: z.string(), name: z.string() })),
  feeHeads: z.array(z.object({ id: z.string(), name: z.string() })),
  sessions: z.array(examSessionRowSchema),
  graceWaiting: z.array(z.object({ id: z.string(), sessionName: z.string(), courseCode: z.string(), studentName: z.string(), marks: z.number(), reason: z.string(), rule: graceRuleSchema, /** The examination part it is for, in a course with its own table. */ partName: z.string().optional() })),
});
export type ExamCellHome = z.infer<typeof examCellHomeSchema>;

/** POST /api/v1/exam-cell/sessions — a new session; POST /api/v1/exam-cell/sessions/{sessionId} rewrites one (DRAFT or FORMS). */
export const examSessionSaveSchema = z.object({
  name: text(2, 120),
  kind: examSessionKindSchema.default("REGULAR"),
  termId: cuid,
  formOpensAt: iso.nullable().optional(),
  formClosesAt: iso.nullable().optional(),
  feePerCoursePaise: paise.default(0),
  feePerBacklogPaise: paise.default(0),
  photocopyFeePaise: paise.default(0),
  revalFeePaise: paise.default(0),
  lateFeeSlabs: z.array(examLateFeeSlabSchema).max(10).default([]),
  feeHeadId: cuid.nullable().optional(),
});
export type ExamSessionSave = z.infer<typeof examSessionSaveSchema>;

/** POST /api/v1/exam-cell/sessions/{sessionId}/status — forward through the session's steps. */
export const examSessionStatusSetSchema = z.object({ status: z.enum(["FORMS", "CONDUCT", "ASSESSMENT", "CLOSED"]) });

/** The university's written order by which a paper is sat after its last day. */
export const lateOrderSchema = z.object({ number: z.string().trim().min(1).max(80), day: dateKey });
export const examFormCourseSchema = z.object({ courseId: z.string(), code: z.string(), name: z.string(), kind: examCourseKindSchema, order: lateOrderSchema.optional() });
/** A late paper added to one student's form: the order binds the college, so nothing else is asked. */
export const latePaperAddSchema = z.object({ studentMembershipId: cuid, courseId: cuid, order: lateOrderSchema });
/** An order put on the wrong student's form: which paper comes off it again. */
export const latePaperBackSchema = z.object({ studentMembershipId: cuid, courseId: cuid });
/** What became of one paper of a form: the student left it for a later examination, or the college barred it for a shortage of attendance. A paper on neither list is sat. */
export const PAPER_MARKS = ["LEFT", "BARRED"] as const;
export const paperMarkSchema = z.enum(PAPER_MARKS);
export type PaperMark = z.infer<typeof paperMarkSchema>;
/** Why a student was not entered for a paper of the term: the form was never sent or was refused, attendance in it was short (its classes are attended again first), or the unfair-means committee had debarred the student. */
export const MISSED_REASONS = ["NOT_SENT", "REFUSED", "SHORT", "DEBARRED"] as const;
export const missedReasonSchema = z.enum(MISSED_REASONS);
export type MissedReason = z.infer<typeof missedReasonSchema>;
/** Backlog.missedJson: one entry for each session the paper was missed in, the newest last; `on` is the day that session's results first came out. */
export const missedPapersSchema = z.array(z.object({ sessionId: z.string(), reason: missedReasonSchema, percent: z.number().nullable(), threshold: z.number().nullable(), on: dateKey }));
export type MissedPaper = z.infer<typeof missedPapersSchema>[number];
/** Why one student's result is held back while the others' come out. Unpaid fees are no reason and never on this list. */
export const WITHHELD_REASONS = ["MARK_MISSING", "INTERNAL_MISSING", "BOOK_LOST", "UNFAIR_MEANS_OPEN", "RECORD_CHECK"] as const;
export const withheldReasonSchema = z.enum(WITHHELD_REASONS);
export type WithheldReason = z.infer<typeof withheldReasonSchema>;
/** Maharashtra Public Universities Act 2016, sections 88 and 89: a result within 30 days of the examination, at most 45, with the reason for any delay. */
export const RESULT_DUE_DAYS = 30;
export const RESULT_LIMIT_DAYS = 45;
/** The day the exam cell is first told, and then at the two days above. */
export const RESULT_NOTICE_DAYS = [25, RESULT_DUE_DAYS, RESULT_LIMIT_DAYS] as const;
const paperMarksSchema = z.array(z.object({ courseId: z.string(), mark: paperMarkSchema, code: z.string().optional(), name: z.string().optional() })).optional();
/** The charges raised after the form's first one, which `feeDemandId` stays: an old paper added later. */
const moreChargesSchema = z.array(z.object({ demandId: z.string(), feePaise: z.number().int(), demandStatus: z.string().nullable() })).optional();
export const examFormRowSchema = z.object({
  id: z.string(),
  studentMembershipId: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  status: examFormStatusSchema,
  eligible: z.boolean(),
  noDues: z.boolean(),
  courses: z.array(examFormCourseSchema),
  feePaise: z.number().int(),
  lateFeePaise: z.number().int(),
  feeDemandId: z.string().nullable(),
  /** The demand's own status (OPEN | PART | PAID | WAIVED …), read from the ledger. */
  demandStatus: z.string().nullable(),
  submittedAt: iso.nullable(),
  lockedAt: iso.nullable(),
  refusalReason: z.string().nullable(),
  waiverReason: z.string().nullable(),
  hallTicket: z.object({ id: z.string(), number: z.string(), /** The seat number the university gave; absent where none was pasted. */ universitySeatNo: z.string().optional() }).nullable(),
  paperMarks: paperMarksSchema,
  moreCharges: moreChargesSchema,
});
export type ExamFormRow = z.infer<typeof examFormRowSchema>;

export const examRoomViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  capacity: z.number().int(),
  seated: z.number().int(),
  invigilators: z.array(z.object({ id: z.string(), membershipId: z.string(), name: z.string(), status: invigilationStatusSchema })),
});
export const examScheduleViewSchema = z.object({
  id: z.string(),
  courseId: z.string(),
  code: z.string(),
  name: z.string(),
  at: iso,
  durationMin: z.number().int(),
  expected: z.number().int(),
  rooms: z.array(examRoomViewSchema),
});
export type ExamScheduleView = z.infer<typeof examScheduleViewSchema>;

export const examRunViewSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  status: resultRunStatusSchema,
  computedAt: iso,
  publishedAt: iso.nullable(),
  reason: z.string().nullable(),
  students: z.number().int(),
  passed: z.number().int(),
  atkt: z.number().int(),
  failed: z.number().int(),
  /** Of those who `appeared`: an absent student has not, nor in a regular session one who sat only old papers. */
  passRatePercent: z.number(),
  appeared: z.number().int().optional(),
});

/** GET /api/v1/exam-cell/sessions/{sessionId} — one session, every part the cell works on. */
export const examSessionViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: examSessionKindSchema,
  termId: z.string(),
  termName: z.string(),
  status: examSessionStatusSchema,
  formOpensAt: iso.nullable(),
  formClosesAt: iso.nullable(),
  feePerCoursePaise: z.number().int(),
  feePerBacklogPaise: z.number().int(),
  photocopyFeePaise: z.number().int(),
  revalFeePaise: z.number().int(),
  lateFeeSlabs: z.array(examLateFeeSlabSchema),
  feeHeadId: z.string().nullable(),
  autonomous: z.boolean(),
  canWrite: z.boolean(),
  published: z.boolean(),
  courses: z.array(z.object({ courseId: z.string(), code: z.string(), name: z.string(), credits: z.number(), registered: z.number().int() })),
  forms: z.array(examFormRowSchema),
  schedule: z.array(examScheduleViewSchema),
  malpractice: z.array(z.object({ id: z.string(), scheduleId: z.string(), courseCode: z.string(), studentMembershipId: z.string(), studentName: z.string(), note: z.string(), decision: malpracticeDecisionSchema.nullable(), decisionNote: z.string().nullable(), decidedAt: iso.nullable(), /** From an older server none of these three. */ number: z.string().nullable().optional(), offenceCode: z.string().nullable().optional(), /** From the report to its first decision, or to today. */ days: z.number().int().optional() })),
  remuneration: z.array(z.object({ id: z.string(), staffMembershipId: z.string(), name: z.string(), kind: remunerationKindSchema, count: z.number().int(), ratePaise: z.number().int(), amountPaise: z.number().int(), duties: z.number().int() })),
  staff: z.array(z.object({ membershipId: z.string(), name: z.string(), role: z.string(), /** No longer at the college: listed only to be paid for what they did for this session, and given no new duty. */ left: z.boolean().optional() })),
  runs: z.array(examRunViewSchema),
  graces: z.array(z.object({ id: z.string(), courseId: z.string(), courseCode: z.string(), studentMembershipId: z.string(), studentName: z.string(), marks: z.number(), rule: graceRuleSchema, reason: z.string(), status: graceStatusSchema, decisionNote: z.string().nullable(), decidedAt: iso.nullable(), partName: z.string().optional() })),
  notes: z.array(z.object({ id: z.string(), courseCode: z.string().nullable(), note: z.string(), at: iso, by: z.string() })),
  marks: z.array(z.object({ courseId: z.string(), code: z.string(), expected: z.number().int(), matched: z.number().int(), mismatched: z.number().int(), pending: z.number().int(), /** The number of examination parts of a course with its own table, whose counts are then of parts and not of students; 0 where all its marks come from the college. Left out where it has no table. */ parts: z.number().int().optional() })),
});
export type ExamSessionView = z.infer<typeof examSessionViewSchema>;

/** What most of the cell's writes answer: done, and the row they made or touched. */
export const examActionResultSchema = z.object({ ok: z.literal(true), id: z.string().nullable(), count: z.number().int().nullable() });
export type ExamActionResult = z.infer<typeof examActionResultSchema>;

/* -------------------------------------------------------------------------- */
/* Forms                                                                        */
/* -------------------------------------------------------------------------- */

/** POST /api/v1/exam-cell/forms/{formId}/decide — approve (the fee waived with a reason, if so) or refuse with one. */
export const examFormDecideSchema = z
  .object({ approve: z.boolean(), waiveFee: z.boolean().default(false), reason: z.string().trim().max(300).optional() })
  .refine((v) => (v.approve && !v.waiveFee) || (v.reason ?? "").length >= 3, { message: "reason", path: ["reason"] });

/* -------------------------------------------------------------------------- */
/* Logistics                                                                    */
/* -------------------------------------------------------------------------- */

export const examScheduleSaveSchema = z.object({ courseId: cuid, at: iso, durationMin: z.number().int().min(30).max(360).default(180) });
/** One member of staff on two duties at once: the paper and hall of each, and when each begins. */
export const examDutyClashSchema = z.object({ membershipId: z.string(), name: z.string(), courseCode: z.string(), hall: z.string(), at: iso, otherCourseCode: z.string(), otherHall: z.string(), otherAt: iso });
export type ExamDutyClash = z.infer<typeof examDutyClashSchema>;
/** POST /api/v1/exam-cell/sessions/{sessionId}/schedule: `clashes` are the moved paper's invigilators who watch another hall at its new hours; left out where there is none. */
export const examScheduleSavedSchema = examActionResultSchema.extend({ clashes: z.array(examDutyClashSchema).optional() });
export type ExamScheduleSaved = z.infer<typeof examScheduleSavedSchema>;
export const examRoomSaveSchema = z.object({ scheduleId: cuid, name: text(1, 60), capacity: z.number().int().min(2).max(500), roomId: cuid.nullable().optional() });
export const examSeatingBuildSchema = z.object({ scheduleId: cuid.optional() });
/** GET /api/v1/exam-cell/schedules/{scheduleId}/seating — who sits where. */
export const examSeatingSchema = z.object({
  scheduleId: z.string(),
  code: z.string(),
  name: z.string(),
  at: iso,
  rooms: z.array(z.object({ id: z.string(), name: z.string(), capacity: z.number().int(), seats: z.array(z.object({ seatNo: z.number().int(), studentMembershipId: z.string(), name: z.string(), ticket: z.string().nullable() })) })),
  unseated: z.array(z.object({ studentMembershipId: z.string(), name: z.string() })),
});
export type ExamSeating = z.infer<typeof examSeatingSchema>;
export const invigilationAssignSchema = z.object({ examRoomId: cuid, staffMembershipId: cuid });
export const invigilationSwapSchema = z.object({ staffMembershipId: cuid, note: text(3, 300) });
/** A case. Opened from a flying squad's visit it takes the visit's own words, and the squad's member is who reported it. */
export const malpracticeReportSchema = z
  .object({ scheduleId: cuid, studentMembershipId: cuid, note: z.string().trim().max(1000).default(""), offenceCode: unfairOffenceSchema.optional(), squadVisitId: cuid.optional() })
  .superRefine((v, ctx) => !v.squadVisitId && v.note.length < 5 && ctx.addIssue({ code: z.ZodIssueCode.too_small, minimum: 5, type: "string", inclusive: true, path: ["note"], message: "required" }));
/** `again` puts a new decision in the place of a wrong one; `onAppeal` is the decision on an appeal that is running. */
export const malpracticeDecideSchema = z.object({ decision: malpracticeDecisionSchema, note: text(3, 4000), onDay: dateKey.optional(), fileId: z.string().min(1).max(200).nullable().optional(), again: z.boolean().optional(), onAppeal: z.boolean().optional() });
export const remunerationSaveSchema = z.object({ staffMembershipId: cuid, kind: remunerationKindSchema, count: z.number().int().min(0).max(1000), ratePaise: paise });

/* -------------------------------------------------------------------------- */
/* Marks                                                                        */
/* -------------------------------------------------------------------------- */

const marksPartKey = z.string().trim().min(1).max(16).nullable().optional();
const entrySchema = z.object({ milli: z.number().int().nullable(), absent: z.boolean(), by: z.string() }).nullable();
/** GET /api/v1/exam-cell/sessions/{sessionId}/marks?courseId= — one course's sheet. */
export const examMarksSheetSchema = z.object({
  courseId: z.string(),
  code: z.string(),
  name: z.string(),
  externalMaxMilli: z.number().int(),
  internalMaxMilli: z.number().int(),
  published: z.boolean(),
  canEnter: z.boolean(),
  /** The examination parts of a course that has a table of its own; left out where it has none. */
  parts: z.array(sheetPartSchema).optional(),
  rows: z.array(
    z.object({
      studentMembershipId: z.string(),
      name: z.string(),
      code: z.string().nullable(),
      ticket: z.string().nullable(),
      internalMilli: z.number().int().nullable(),
      internalLocked: z.boolean(),
      entry1: entrySchema,
      entry2: entrySchema,
      externalMilli: z.number().int().nullable(),
      absent: z.boolean(),
      matched: z.boolean(),
      graceMilli: z.number().int(),
      version: z.number().int(),
      source: examMarkSourceSchema.nullable(),
      /** After a publication: this student's result was held back and is not out, so the mark is still typed here, by two people. */
      open: z.boolean().optional(),
      /** What the hall's own sheet says of this paper, once marked there: it is shown beside the mark and refuses nothing. */
      hall: z.object({ present: z.boolean(), answerBook: z.string().nullable() }).optional(),
      /** One for each of the sheet's parts; a carried mark names its session and cannot be typed over. */
      parts: z.array(z.object({ key: z.string(), entry1: entrySchema, entry2: entrySchema, milli: z.number().int().nullable(), absent: z.boolean(), matched: z.boolean(), graceMilli: z.number().int(), carried: z.object({ milli: z.number().int(), sessionName: z.string() }).nullable() })).optional(),
    }),
  ),
  mismatches: z.number().int(),
});
export type ExamMarksSheet = z.infer<typeof examMarksSheetSchema>;
export const examMarksQuerySchema = z.object({ courseId: cuid });

/** POST /api/v1/exam-cell/sessions/{sessionId}/marks — one person's entry of a course's external marks. The first person's is entry one, a second person's entry two; they must agree. */
export const examMarksEntrySchema = z.object({
  courseId: cuid,
  /** `partKey`: the examination part. A course with one needs none; with more, an entry without one is refused by name. */
  entries: z.array(z.object({ studentMembershipId: cuid, marks: z.number().min(0).max(1000).nullable(), absent: z.boolean().default(false), partKey: marksPartKey })).min(1).max(500),
});
export const examMarksEntryResultSchema = z.object({ matched: z.number().int(), mismatched: z.number().int(), pending: z.number().int() });
/** POST /api/v1/exam-cell/sessions/{sessionId}/marks/import — the university's result file, pasted. */
export const examMarksImportSchema = z.object({ text: z.string().min(10).max(500_000) });
export const examMarksImportResultSchema = z.object({
  created: z.number().int(),
  updated: z.number().int(),
  unchanged: z.number().int(),
  unmatched: z.array(z.object({ line: z.number().int(), key: z.string(), reason: z.string() })),
  /** Of how many results the file's own total or grade was kept, to be compared once the results are worked out; absent where the file gave none. */
  universityKept: z.number().int().optional(),
  /** The lines whose TOTAL is no plain number ("70/100"): the marks are read, the total is not kept. */
  totalsUnread: z.array(z.number().int()).optional(),
  /** The lines whose INTERNAL is the college's own total from before an agreed correction: the corrected total stands. */
  internalsKept: z.array(z.number().int()).optional(),
});
/** POST /api/v1/exam-cell/sessions/{sessionId}/seat-numbers: the university's seat numbers, a line for each student: PRN, then the number. A PRN with nothing after it takes the number off. */
export const examSeatNumbersSchema = z.object({ text: z.string().trim().min(3).max(200_000) });
export const examSeatNumbersResultSchema = z.object({
  /** Written new or changed, and taken off. */
  saved: z.number().int(),
  cleared: z.number().int(),
  unchanged: z.number().int(),
  refused: z.array(z.object({ line: z.number().int(), key: z.string(), reason: z.string() })),
});
export type ExamSeatNumbersResult = z.infer<typeof examSeatNumbersResultSchema>;
/** GET /api/v1/exam-cell/sessions/{sessionId}/results/differences: where the total or the grade in the university's file is not the one worked out here. Nothing is changed by it. */
export const examDifferencesQuerySchema = z.object({ runId: cuid.optional(), page: z.coerce.number().int().min(1).max(10_000).optional() });
export const examDifferencesSchema = z.object({
  /** The run compared; null while no result has been worked out. */
  run: z.object({ id: z.string(), number: z.number().int() }).nullable(),
  /** Results of the file whose total or grade is kept; of those, how many the run holds, and how many it has no result for. */
  kept: z.number().int(),
  compared: z.number().int(),
  notInRun: z.number().int(),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  rows: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), code: z.string().nullable(), courseId: z.string(), courseCode: z.string(), totalMilli: z.number().int(), grade: z.string(), universityTotalMilli: z.number().int().nullable(), universityGrade: z.string().nullable(), totalDiffers: z.boolean(), gradeDiffers: z.boolean() })),
});
export type ExamDifferences = z.infer<typeof examDifferencesSchema>;
/** POST /api/v1/exam-cell/sessions/{sessionId}/marks/correct — after publication, a new row with a reason, never an edit. */
export const examMarkCorrectSchema = z.object({ courseId: cuid, studentMembershipId: cuid, marks: z.number().min(0).max(1000).nullable(), absent: z.boolean().default(false), reason: text(5, 300), partKey: marksPartKey });
export const graceProposeSchema = z.object({ courseId: cuid, studentMembershipId: cuid, marks: z.number().min(0.5).max(20), rule: graceRuleSchema, reason: text(5, 300), partKey: marksPartKey });
export const graceDecideSchema = z.object({ approve: z.boolean(), note: z.string().trim().max(300).optional() });
export const moderationNoteSchema = z.object({ courseId: cuid.nullable().optional(), note: text(5, 2000) });

/* -------------------------------------------------------------------------- */
/* Results                                                                      */
/* -------------------------------------------------------------------------- */

export const examResultRunSchema = z.object({ reason: z.string().trim().max(300).optional() });
/** `confirmed`: the courses' maximum and pass marks were read and are the ordinance's. Asked of a first publication (`toConfirm` of the results); a run with no course that has its own table is taken without it, as an installed phone sends none. */
export const examResultPublishSchema = z.object({ runId: cuid, confirmed: z.boolean().optional() });
export const courseResultViewSchema = z.object({
  courseId: z.string(),
  code: z.string(),
  name: z.string(),
  credits: z.number(),
  internalMilli: z.number().int().nullable(),
  externalMilli: z.number().int().nullable(),
  graceMilli: z.number().int(),
  totalMilli: z.number().int(),
  maxMilli: z.number().int(),
  grade: z.string(),
  points: z.number(),
  status: courseResultStatusSchema,
  /** The parts and heads of a course judged by its own table, as they stood when the run was made. */
  parts: z.array(resultPartSchema).optional(),
  heads: z.array(resultHeadSchema).optional(),
  /** With them: the pass mark the course's total was held to, and whether it was reached. */
  total: z.object({ minPercent: z.number().int(), met: z.boolean() }).optional(),
  /** In place of the three: the paper was cancelled for unfair means, so its marks count for nothing and are not shown. */
  cancelled: z.boolean().optional(),
  /** A distinction in this subject alone, at a programme that gives its classes by the percentage of marks. */
  distinction: z.boolean().optional(),
});
export type CourseResultView = z.infer<typeof courseResultViewSchema>;
export const termResultViewSchema = z.object({
  studentMembershipId: z.string(),
  name: z.string(),
  code: z.string().nullable(),
  sgpa: z.number().nullable(),
  creditsAttempted: z.number(),
  creditsEarned: z.number(),
  status: termResultStatusSchema,
  cls: resultClassSchema.nullable(),
  /** Marks got of marks possible, in thousandths of a per cent, at a programme that gives its classes by it; absent at every other. */
  percentMilli: z.number().int().optional(),
  /** Where the examination held old papers beside the term's own courses, which the credits above are of: the credits of the old ones passed. */
  oldPaperCredits: z.number().optional(),
  /** The term's subjects a shortage of attendance kept the student from sitting; absent where none, and for a guardian without that grant. */
  barred: z.array(z.object({ code: z.string(), name: z.string() })).optional(),
  /** The term's other papers the student was not entered for, which count as not passed; without a reason. Absent where none. */
  notEntered: z.array(z.object({ code: z.string(), name: z.string() })).optional(),
  courses: z.array(courseResultViewSchema),
});
export type TermResultView = z.infer<typeof termResultViewSchema>;
/** GET /api/v1/exam-cell/sessions/{sessionId}/results?runId= — a run's results (the latest when no run is named). */
/** `toConfirm`: with a draft of a session that has published nothing and has a course with its own table, the figures its courses are judged by, to be confirmed as it is published. */
export const examResultsSchema = z.object({ run: examRunViewSchema.nullable(), rows: z.array(termResultViewSchema), toConfirm: z.array(courseFiguresSchema).optional(), /** The students this run left out, their results being held back; absent where there are none. */ heldBack: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), code: z.string().nullable(), reason: withheldReasonSchema, released: z.boolean() })).optional() });
export type ExamResults = z.infer<typeof examResultsSchema>;
export const examResultsQuerySchema = z.object({ runId: cuid.optional() });
/** `file`: RESULTS, the university's columns, when left out; PARTS, one line for each part of a course that has its own table. */
export const examResultsExportQuerySchema = examResultsQuerySchema.extend({ file: z.enum(["RESULTS", "PARTS"]).optional() });

/** GET /api/v1/exam-cell/sessions/{sessionId}/withheld — whose results are held back, and who else may be. */
export const examWithheldSchema = z.object({
  canWrite: z.boolean(),
  published: z.boolean(),
  /** Held back now. The note is the exam cell's own. */
  standing: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), code: z.string().nullable(), reason: withheldReasonSchema, note: z.string(), heldAt: iso })),
  /** Released since, the corrected result still to be published. */
  released: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), code: z.string().nullable() })),
  /** Those entered in the session whose result is not out: first whoever holds the run up, with the courses that wait for a mark, the examination's or the college's own, and an unfair-means case still undecided. */
  others: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), code: z.string().nullable(), waiting: z.array(z.string()), undecided: z.boolean() })),
});
export type ExamWithheldView = z.infer<typeof examWithheldSchema>;
/** POST the same: hold one student's result back, or put another reason to one held already. */
export const examWithholdSchema = z.object({ studentMembershipId: cuid, reason: withheldReasonSchema, note: z.string().trim().max(300).optional() });
/** DELETE the same: the result is released, into the next run. */
export const examReleaseSchema = z.object({ studentMembershipId: cuid });
/** GET /api/v1/exam-cell/sessions/{sessionId}/missed-papers — the term's registered papers nobody was entered for by their student. */
export const examMissedPapersSchema = z.object({
  canWrite: z.boolean(),
  published: z.boolean(),
  /** Papers with no result that are not old papers yet: opened by the first publication, or by POST for a session published before. */
  waiting: z.object({ papers: z.number().int(), students: z.number().int() }),
  /** Old papers opened from this session: a page of them, and how many there are. */
  opened: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), code: z.string().nullable(), courseId: z.string(), courseCode: z.string(), reason: missedReasonSchema, percent: z.number().nullable(), threshold: z.number().nullable() })),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  /** Papers registered this term, with no result, that stand on no date sheet and no approved form of this session: another examination's, and nothing is opened for them. Absent where there are none. */
  elsewhere: z.object({ papers: z.number().int(), students: z.number().int() }).optional(),
  /** Taken back while the student stands registered: opened again by nobody but the controller, one at a time. Absent where there are none. */
  takenBack: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), code: z.string().nullable(), courseId: z.string(), courseCode: z.string() })).optional(),
  /** Whether the reader, the office, may drop the registration behind one taken back. */
  mayDrop: z.boolean().optional(),
  /** For the controller once a result is out: the papers the button would open, whose and why, the first `pageSize` of them by roll number. */
  waitingList: z.array(z.object({ name: z.string(), code: z.string().nullable(), courseCode: z.string(), reason: missedReasonSchema, percent: z.number().nullable(), threshold: z.number().nullable() })).optional(),
  /** Students whose published run still says that the term is passed, though a paper opened since is not: a corrected run puts it right. Absent where there are none. */
  stillPassed: z.number().int().optional(),
});
export type ExamMissedPapers = z.infer<typeof examMissedPapersSchema>;
export const examMissedPapersQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(1000).optional() });
/** DELETE the same: one paper opened by mistake is taken back. */
export const examMissedPaperBackSchema = z.object({ studentMembershipId: cuid, courseId: cuid });
/** POST the same: every paper that waits, or with `paper` the one taken back before, again. */
export const examMissedPaperOpenSchema = z.object({ paper: examMissedPaperBackSchema.optional() });
/** POST /api/v1/exam-cell/sessions/{sessionId}/result-delay — why the result came late; empty takes the words back. */
export const examResultDelaySchema = z.object({ reason: z.string().trim().max(500) });

/* -------------------------------------------------------------------------- */
/* After results                                                                */
/* -------------------------------------------------------------------------- */

export const revaluationRowSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  sessionName: z.string(),
  courseId: z.string(),
  courseCode: z.string(),
  studentMembershipId: z.string(),
  studentName: z.string(),
  kind: revaluationKindSchema,
  feePaise: z.number().int(),
  demandStatus: z.string().nullable(),
  status: revaluationStatusSchema,
  outcome: revaluationOutcomeSchema.nullable(),
  oldExternalMilli: z.number().int().nullable(),
  newExternalMilli: z.number().int().nullable(),
  askedAt: iso,
  decidedAt: iso.nullable(),
  /**
   * A CHANGED revaluation's way to the result (A3-journeys-11): RUN_DUE until a run is computed after the
   * decision, PUBLISH_DUE until one is published after it, then null; null for every other outcome.
   * The student reads "under correction" while it is not null. Absent from an older server.
   */
  correction: z.enum(["RUN_DUE", "PUBLISH_DUE"]).nullable().optional(),
  /**
   * For the exam cell alone, at a course with its own table: of a revaluation still asked, the written papers that may
   * get a new mark, with the mark that stands; of one that changed marks, the papers it changed, before and after.
   */
  papers: z.array(z.object({ partKey: z.string(), name: z.string(), maxMilli: z.number().int(), milli: z.number().int().nullable(), newMilli: z.number().int().nullable() })).optional(),
});
export type RevaluationRow = z.infer<typeof revaluationRowSchema>;
export const backlogRowSchema = z.object({
  id: z.string(),
  studentMembershipId: z.string(),
  studentName: z.string(),
  courseId: z.string(),
  courseCode: z.string(),
  courseName: z.string(),
  status: backlogStatusSchema,
  attempts: z.number().int(),
  firstFailedAt: iso,
  /** The last day it may still be sat: the programme's most years from the day of admission, else BACKLOG_LIMIT_YEARS from the first failure. */
  lastDay: dateKey,
  clearedAt: iso.nullable(),
  /** True where the examination is passed and only the college's own marks were failed: there is no paper to sit until the college locks new ones. */
  waitsForMarks: z.boolean().optional(),
  /** Where the student was not entered for it: the last such session, and why. The reason is the student's and the exam cell's to read: a guardian's answer never has one, whichever it is. */
  missed: z.object({ sessionName: z.string(), reason: missedReasonSchema.optional() }).optional(),
});
export type BacklogRow = z.infer<typeof backlogRowSchema>;
export const examDocumentRowSchema = z.object({
  id: z.string(),
  kind: examDocumentKindSchema,
  serial: z.string(),
  code: z.string(),
  studentMembershipId: z.string(),
  studentName: z.string(),
  issuedAt: iso,
  revokedAt: iso.nullable(),
  /** Of kind DEGREE: issued for a certificate, a diploma or a postgraduate diploma, and headed "Certificate". */
  noDegree: z.literal(true).optional(),
});
export type ExamDocumentRow = z.infer<typeof examDocumentRowSchema>;
export const creditPushRowSchema = z.object({
  id: z.string(),
  studentMembershipId: z.string(),
  studentName: z.string(),
  termId: z.string(),
  termName: z.string(),
  credits: z.number(),
  apaarId: z.string().nullable(),
  abcRef: z.string().nullable(),
  status: creditPushStatusSchema,
  pushedAt: iso.nullable(),
});
export type CreditPushRow = z.infer<typeof creditPushRowSchema>;
/** GET /api/v1/exam-cell/after — revaluations, backlogs, the papers issued, credits for the Academic Bank, the convocation. */
export const examAfterSchema = z.object({
  autonomous: z.boolean(),
  canWrite: z.boolean(),
  /** Every request still ASKED, then the newest 300 decided. */
  revaluations: z.array(revaluationRowSchema),
  /** How many decided requests the college has in all, listed or not; absent on an older server. */
  decidedTotal: z.number().int().optional(),
  /** At most 300, those still open first. */
  backlogs: z.array(backlogRowSchema),
  /** How many backlogs the college has in all, listed or not; absent on an older server. */
  backlogsTotal: z.number().int().optional(),
  /** True where a programme of the college has its own most years, so the last days are not all seven years from the first failure. */
  backlogsByProgramme: z.boolean().optional(),
  documents: z.array(examDocumentRowSchema),
  /** The newest 300. */
  credits: z.array(creditPushRowSchema),
  /** How many credit rows the college has in all, listed or not; absent on an older server. */
  creditsTotal: z.number().int().optional(),
  /** Whether a send to the Academic Bank is wired at all (ABC_STUB_SEND); real ABC is not. */
  abcConnected: z.boolean(),
  students: z.array(z.object({ membershipId: z.string(), name: z.string(), code: z.string().nullable() })),
  convocations: z.array(z.object({ year: z.number().int(), status: convocationStatusSchema, graduates: z.number().int(), finalizedAt: iso.nullable(), /** Those on the list who finished in an earlier year, after its list was final. */ late: z.array(z.object({ name: z.string(), finishedYear: z.number().int() })).optional() })),
  /** What the paper of a finished course is called here: a degree certificate, a certificate where a course gives no degree, or either. */
  finishedPapers: z.array(z.enum(["DEGREE", "CERTIFICATE"])).optional(),
  /** The main examinations with a published result, newest first, and the classes: what a grade card may be issued for. Absent from an older server. */
  resultSessions: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
  classes: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
});
export type ExamAfter = z.infer<typeof examAfterSchema>;
export const revaluationDecideSchema = z.object({ outcome: revaluationOutcomeSchema, marks: z.number().min(0).max(1000).nullable().optional(), note: z.string().trim().max(300).optional(), /** The new mark of each written part that was looked at again. */ papers: z.array(z.object({ partKey: z.string().trim().min(1).max(16), marks: z.number().min(0).max(1000) })).max(12).refine((p) => new Set(p.map((x) => x.partKey)).size === p.length, { message: "twice" }).optional() });
/** `sessionId`: for a grade card, the main examination it is of; the student's latest when none is named. */
export const examDocumentIssueSchema = z.object({ kind: examDocumentKindSchema, studentMembershipId: cuid, sessionId: cuid.optional() });
/** One class's grade cards of one main examination: issued by POST /api/v1/exam-cell/grade-cards, printed together by its PDF. */
export const gradeCardsClassSchema = z.object({ sessionId: cuid, divisionId: cuid });
/** A paper withdrawn, with why (TA-068): the words stay on the paper's row. */
export const examDocumentRevokeSchema = z.object({ reason: z.string().trim().min(5).max(300) });
export const creditPushSendSchema = z.object({ termId: cuid.optional() });
export const convocationBuildSchema = z.object({ year: z.number().int().min(2000).max(2100), finalize: z.boolean().default(false) });
/** `leftOut`: who has finished the programme but is not on the list, as a minor or honours marked as finished no longer has its credits; in credits, not tenths. */
export const convocationBuiltSchema = examActionResultSchema.extend({ leftOut: z.array(z.object({ studentMembershipId: cuid, name: z.string(), track: z.string(), earned: z.number(), asked: z.number() })).optional() });
export type ConvocationBuilt = z.infer<typeof convocationBuiltSchema>;

/** GET /api/v1/public/exam-documents/{code} — is the paper real; nothing about the student. */
export const examDocumentCheckSchema = z.object({
  valid: z.boolean(),
  kind: z.enum([...EXAM_DOCUMENT_KINDS, "HALL_TICKET"]).nullable(),
  serial: z.string().nullable(),
  schoolName: z.string().nullable(),
  issuedAt: iso.nullable(),
  revokedAt: iso.nullable(),
  /** Of kind DEGREE: issued for a certificate, a diploma or a postgraduate diploma, and headed "Certificate". */
  noDegree: z.literal(true).optional(),
  /** The college's own zone, in which the paper prints its day. */
  timeZone: z.string().optional(),
});
export type ExamDocumentCheck = z.infer<typeof examDocumentCheckSchema>;

/* -------------------------------------------------------------------------- */
/* Autonomous conduct                                                           */
/* -------------------------------------------------------------------------- */

export const coMapEntrySchema = z.object({ question: text(1, 20), co: text(1, 20), marks: z.number().min(0).max(200) });
/** GET /api/v1/exam-cell/sessions/{sessionId}/conduct — papers, printing lists, assessment bundles (autonomous only). */
export const examConductSchema = z.object({
  papers: z.array(z.object({ id: z.string(), scheduleId: z.string(), courseCode: z.string(), setterMembershipId: z.string(), setterName: z.string(), status: questionPaperStatusSchema, coMap: z.array(coMapEntrySchema), fileName: z.string().nullable(), sizeBytes: z.number().int().nullable(), submittedAt: iso.nullable(), moderatedAt: iso.nullable(), moderationNote: z.string().nullable(), opens: z.number().int() })),
  printing: z.array(z.object({ id: z.string(), scheduleId: z.string(), courseCode: z.string(), roomName: z.string(), seated: z.number().int(), spare: z.number().int(), count: z.number().int() })),
  allocations: z.array(z.object({ id: z.string(), scheduleId: z.string(), courseCode: z.string(), assessorMembershipId: z.string(), assessorName: z.string(), bundle: z.string(), count: z.number().int(), status: allocationStatusSchema })),
});
export type ExamConduct = z.infer<typeof examConductSchema>;
export const paperAssignSchema = z.object({ scheduleId: cuid, setterMembershipId: cuid });
/** POST /api/v1/exam-cell/papers/{paperId}/submit — the setter's paper (a PDF, base64, at most 2 MB) and its outcome map. */
export const paperSubmitSchema = z.object({ fileName: text(1, 120), mime: z.literal("application/pdf"), dataBase64: z.string().min(8).max(2_800_000), coMap: z.array(coMapEntrySchema).min(1).max(60) });
export const paperModerateSchema = z.object({ note: text(3, 1000) });
export const printingBuildSchema = z.object({ spare: z.number().int().min(0).max(50).default(2) });
export const allocationSaveSchema = z.object({ scheduleId: cuid, assessorMembershipId: cuid, bundle: text(1, 40), count: z.number().int().min(1).max(500) });

/* -------------------------------------------------------------------------- */
/* Faculty duties, the student's own, analytics                                 */
/* -------------------------------------------------------------------------- */

/** GET /api/v1/exam-cell/duties — a faculty member's exam duties: invigilation, papers to set, bundles to assess, remuneration. */
export const examDutiesSchema = z.object({
  /** `examRoomId`: the hall, to mark who sat there; `hallClosed`: its attendance is closed. */
  invigilation: z.array(z.object({ id: z.string(), sessionName: z.string(), courseCode: z.string(), at: iso, roomName: z.string(), status: invigilationStatusSchema, examRoomId: z.string().optional(), hallClosed: z.boolean().optional() })),
  papers: z.array(z.object({ id: z.string(), sessionName: z.string(), courseCode: z.string(), at: iso, status: questionPaperStatusSchema })),
  bundles: z.array(z.object({ id: z.string(), sessionName: z.string(), courseCode: z.string(), bundle: z.string(), count: z.number().int(), status: allocationStatusSchema })),
  remuneration: z.array(z.object({ sessionName: z.string(), kind: remunerationKindSchema, count: z.number().int(), amountPaise: z.number().int() })),
});
export type ExamDuties = z.infer<typeof examDutiesSchema>;

export const myExamFormSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  sessionName: z.string(),
  status: examFormStatusSchema,
  courses: z.array(examFormCourseSchema),
  eligible: z.boolean(),
  eligibilityNote: z.string().nullable(),
  noDues: z.boolean(),
  noDuesLines: z.array(z.object({ desk: z.string(), cleared: z.boolean(), owedPaise: z.number().int(), itemsOut: z.number().int() })),
  feePaise: z.number().int(),
  lateFeePaise: z.number().int(),
  demandStatus: z.string().nullable(),
  /** True for a guardian an adult college student has not granted MONEY (TA-067): the fee, the late fee and their status are not given (0, 0, null) and no fee line is drawn. */
  moneyWithheld: z.boolean().optional(),
  opensAt: iso.nullable(),
  closesAt: iso.nullable(),
  windowOpen: z.boolean(),
  refusalReason: z.string().nullable(),
  /** Open backlogs not yet on this form that may still be sat. */
  backlogsToAdd: z.array(z.object({ courseId: z.string(), code: z.string(), name: z.string() })),
  paperMarks: paperMarksSchema,
  /** The student's old papers while the form may still be changed: whether it is entered now, the last day it may be sat, and whether that day may pass before another examination if it is left. */
  oldPapers: z.array(z.object({ courseId: z.string(), onForm: z.boolean(), lastDay: dateKey, mayLapse: z.boolean() })).optional(),
  moreCharges: moreChargesSchema,
});
export type MyExamForm = z.infer<typeof myExamFormSchema>;

/**
 * A subject a shortage of attendance barred, whose classes the student attends again with the next batch before they sit
 * its examination: the term and the figure of the bar, the last day it may be sat, and how it stands in the term asked
 * about (`thisTerm`; null: that term has nothing to say of it, as the bar is its own or no term is on record).
 */
export const attendAgainSchema = z.object({ courseId: z.string(), courseCode: z.string(), courseName: z.string(), barredTerm: z.string(), percent: z.number().nullable(), threshold: z.number().nullable(), lastDay: dateKey, thisTerm: z.enum(["NOT_TAUGHT", "TAUGHT", "REGISTERED"]).nullable() });
export type AttendAgain = z.infer<typeof attendAgainSchema>;
/** GET /api/v1/exam-cell/mine — a student's own exams, or (with childId) a guardian's child's under the RESULTS grant. */
export const myExamsSchema = z.object({
  name: z.string(),
  /** The zone of the student's college, in which the hours and days are read; absent from an older server. */
  timeZone: z.string().optional(),
  canAct: z.boolean(),
  forms: z.array(myExamFormSchema),
  tickets: z.array(z.object({ id: z.string(), number: z.string(), sessionName: z.string(), /** The seat number the university gave; absent where none was pasted. */ universitySeatNo: z.string().optional() })),
  seating: z.array(z.object({ courseCode: z.string(), courseName: z.string(), at: iso, roomName: z.string(), seatNo: z.number().int() })),
  results: z.array(z.object({ sessionId: z.string(), sessionName: z.string(), publishedAt: iso.nullable(), revaluationOpenUntil: dateKey.nullable(), result: termResultViewSchema, /** Course ids a revaluation, or an agreed correction of a closed internal mark, changed whose corrected run is not published yet (A3-journeys-11); [] from an older server. */ underCorrection: z.array(z.string()).default([]) })),
  cgpa: z.number().nullable(),
  creditsEarned: z.number(),
  documents: z.array(examDocumentRowSchema),
  revaluations: z.array(revaluationRowSchema),
  backlogs: z.array(backlogRowSchema),
  credits: z.array(creditPushRowSchema),
  /** Absent where there is nothing to attend again, and for a guardian without the attendance grant. */
  attendAgain: z.array(attendAgainSchema).optional(),
  /** Published examinations whose result is held back for this student. `reason` is the student's own to read, and null for a guardian; `released`: it comes with the next corrected result. */
  heldBack: z.array(z.object({ sessionId: z.string(), sessionName: z.string(), reason: withheldReasonSchema.nullable(), released: z.boolean() })).optional(),
});
export type MyExams = z.infer<typeof myExamsSchema>;
export const myExamsQuerySchema = z.object({ childId: cuid.optional() });
export const myRevaluationAskSchema = z.object({ sessionId: cuid, courseId: cuid, kind: revaluationKindSchema });
/** An old paper put on the form or, with `leave`, left for a later examination; `confirm` once the student was told its last day may pass before one. */
export const myBacklogAddSchema = z.object({ sessionId: cuid, courseId: cuid, leave: z.boolean().optional(), confirm: z.boolean().optional() });
export const examSignatureSaveSchema = z.object({ image: z.string().min(30).max(400_000) });

export const passRateRowSchema = z.object({ key: z.string(), label: z.string(), appeared: z.number().int(), passed: z.number().int(), passRatePercent: z.number(), parts: z.array(partRateSchema).optional() });
export type PassRateRow = z.infer<typeof passRateRowSchema>;
/** Students, not papers: `passed` passed every paper of the term's own. Both figures are null for a group of fewer than five, and for a group that would give such a one away. */
export const resultGroupRowSchema = z.object({ key: z.string(), label: z.string(), appeared: z.number().int(), passed: z.number().int().nullable(), passRatePercent: z.number().nullable() });
export type ResultGroupRow = z.infer<typeof resultGroupRowSchema>;
export const resultGroupsSchema = z.object({
  all: resultGroupRowSchema,
  byProgramme: z.array(resultGroupRowSchema),
  /** Absent for a reader who may not read them: the exam cell, the quality cell and the principal do. */
  byGender: z.array(resultGroupRowSchema).optional(),
  byCategory: z.array(resultGroupRowSchema).optional(),
  /** The final-year students of the term's academic year, as the accreditation reports count them. */
  finalYear: z.object({ year: z.string(), all: resultGroupRowSchema, byProgramme: z.array(resultGroupRowSchema) }).nullable(),
  /** Papers, not students: how many of those sat were given each grade, in the programme chosen or in the whole college. */
  grades: z.array(z.object({ grade: z.string(), papers: z.number().int(), percent: z.number() })),
});
export type ResultGroups = z.infer<typeof resultGroupsSchema>;
/** The students of one programme and semester who passed everything, in the order of their averages. */
export const resultRankListSchema = z.object({
  programmeId: z.string(),
  semester: z.number().int().nullable(),
  semesters: z.array(z.number().int()),
  /** What `value` is: the term's grade point average, or the percentage of marks where the programme gives its classes by it. */
  by: z.enum(["SGPA", "PERCENT"]),
  total: z.number().int(),
  notRanked: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  rows: z.array(z.object({ rank: z.number().int(), studentMembershipId: z.string(), name: z.string(), code: z.string().nullable(), value: z.number() })),
});
export type ResultRankList = z.infer<typeof resultRankListSchema>;
/** GET /api/v1/exam-cell/analytics — pass rates from published runs: by course, faculty and division, the trend, and the first-year figures NBA asks for; the students by group, and a programme's rank list. */
export const examAnalyticsSchema = z.object({
  termId: z.string().nullable(),
  terms: z.array(z.object({ id: z.string(), name: z.string() })),
  byCourse: z.array(passRateRowSchema),
  byFaculty: z.array(passRateRowSchema),
  byDivision: z.array(passRateRowSchema),
  trend: z.array(z.object({ sessionId: z.string(), sessionName: z.string(), publishedAt: iso.nullable(), passRatePercent: z.number(), appeared: z.number().int() })),
  /**
   * NBA's first-year index, over the academic year of the chosen term, by the same sums as the accreditation report: the
   * mean grade point of the students who went on to the second year (`proceeded`) × the share who did; and the share who
   * passed everything. `wentOn` is null, with the rest, until every programme's results of the year's last semester are out. The mean
   * and the index are null where one to four went on: they would be those students' own.
   */
  firstYear: z.object({ appeared: z.number().int(), wentOn: z.number().int().nullable().optional(), meanSgpa: z.number().nullable(), api: z.number().nullable(), successRatePercent: z.number().nullable(), /** True where students of a course of one semester are left out: it has no second semester to go on to. */ oneSemesterLeftOut: z.boolean().optional() }),
  groups: resultGroupsSchema.optional(),
  /** Absent until a programme is named, and for the quality cell, which reads no student's name here. */
  rankList: resultRankListSchema.optional(),
  /** For the quality cell: how many courses, teachers, divisions and examinations are not in the lists above, as fewer than five results are too few to give a rate of, or as they would tell such a result. Absent where none is left out. */
  smallLeftOut: z.number().int().optional(),
  /** For the quality cell: papers of those, which the rows by teacher and by division do not count either. */
  papersNotCounted: z.number().int().optional(),
});
export type ExamAnalytics = z.infer<typeof examAnalyticsSchema>;
export const examAnalyticsQuerySchema = z.object({ termId: cuid.optional(), /** Narrows the grades, and asks for this programme's rank list. */ programmeId: cuid.optional(), semester: z.coerce.number().int().min(1).max(20).optional(), page: z.coerce.number().int().min(1).max(10_000).optional() });
/** GET /api/v1/exam-cell/analytics/file: GROUPS, the tables of the term; RANKS, the rank lists, of one programme or of all. */
export const examAnalyticsFileQuerySchema = z.object({ termId: cuid.optional(), file: z.enum(["GROUPS", "RANKS"]).optional(), programmeId: cuid.optional() });
