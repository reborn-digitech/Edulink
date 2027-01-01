import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * THE YEARLY APPRAISAL OF A COLLEGE (26 December 2026): a round for an academic year and a form, and one sheet for each
 * person in it, which goes from the person to the head of the department and to the principal.
 *
 * Read by the person, their head of department and the principal, and by nobody else: not the office, the quality cell or
 * the assistant. A school keeps the head's dated notes (teacher-head.ts), and nothing is copied between the two.
 */
const id = z.string().min(8).max(64);
const words = (max: number) => z.string().trim().max(max);
const count = z.number().int();

/** The Commission's Table 1 and Table 4 (Regulations of 2018, Appendix II), and the technical council's Annexure IV (2019). */
export const APPRAISAL_FORMS = ["UGC_TEACHER", "AICTE_TEACHER", "LIBRARIAN"] as const;
export const appraisalFormSchema = z.enum(APPRAISAL_FORMS);
export type AppraisalForm = z.infer<typeof appraisalFormSchema>;
export const APPRAISAL_STAGES = ["SELF", "HEAD", "REVIEWER", "DONE"] as const;
export type AppraisalStage = (typeof APPRAISAL_STAGES)[number];
export const APPRAISAL_GRADES = ["GOOD", "SATISFACTORY", "NOT_SATISFACTORY"] as const;
export type AppraisalGrade = (typeof APPRAISAL_GRADES)[number];

/** What a person names of the year under each form, one entry an activity: the headings of the form's own table. */
export const APPRAISAL_ACTIVITIES = {
  UGC_TEACHER: ["ADMINISTRATION", "EXAMINATION", "STUDENT_ACTIVITIES", "SEMINARS", "PHD_GUIDANCE", "RESEARCH_PROJECT", "PUBLICATION"],
  AICTE_TEACHER: ["DEPARTMENT", "INSTITUTE", "SOCIETY"],
  LIBRARIAN: ["SEMINAR_NATIONAL", "SEMINAR_STATE", "SEMINAR_INSTITUTION", "DIGITISATION", "NETWORK", "INFORMATION", "ADMIN_WORK", "SHORT_COURSES", "LIBRARY_PAPER"],
} as const satisfies Record<AppraisalForm, readonly string[]>;
export const APPRAISAL_ACTIVITY_CODES = [...APPRAISAL_ACTIVITIES.UGC_TEACHER, ...APPRAISAL_ACTIVITIES.AICTE_TEACHER, ...APPRAISAL_ACTIVITIES.LIBRARIAN] as const;
/** The librarian's figures, in per cent: books in the computerised database, or the catalogue made up to date where there is none, and books found missing at the check. */
export const APPRAISAL_FIGURES = ["DATABASE_PERCENT", "CATALOGUE_PERCENT", "MISSING_PERCENT"] as const;
export type AppraisalFigure = (typeof APPRAISAL_FIGURES)[number];

/** What the head of department and the principal settle. ACR, the confidential report's ten points, is the principal's alone. */
export const APPRAISAL_MARKS = {
  UGC_TEACHER: ["ACTIVITIES"],
  AICTE_TEACHER: ["DEPARTMENT", "INSTITUTE", "SOCIETY", "ACR"],
  LIBRARIAN: ["SEMINAR_NATIONAL", "SEMINAR_STATE", "SEMINAR_INSTITUTION", "DATABASE_PERCENT", "CATALOGUE_PERCENT", "MISSING_PERCENT", "ACTIVITIES"],
} as const satisfies Record<AppraisalForm, readonly string[]>;
export const APPRAISAL_MARK_CODES = ["ACTIVITIES", "DEPARTMENT", "INSTITUTE", "SOCIETY", "ACR", "SEMINAR_NATIONAL", "SEMINAR_STATE", "SEMINAR_INSTITUTION", ...APPRAISAL_FIGURES] as const;
export const APPRAISAL_PRINCIPALS_MARK = "ACR";
export const APPRAISAL_ACR_MOST = 10;
/** The lines of the result, each with what was got and of how much. */
export const APPRAISAL_PARTS = ["TEACHING", "FEEDBACK", "ACTIVITIES", "DEPARTMENT", "INSTITUTE", "SOCIETY", "ACR", "ATTENDANCE", "SEMINARS", "DATABASE", "INVENTORY"] as const;

const percent = z.number().min(0).max(100).nullable();
export const appraisalFiguresSchema = z.object({ DATABASE_PERCENT: percent.default(null), CATALOGUE_PERCENT: percent.default(null), MISSING_PERCENT: percent.default(null) });
export const appraisalActivitySchema = z.object({ code: z.enum(APPRAISAL_ACTIVITY_CODES), text: words(300).min(1) });
export const APPRAISAL_ACTIVITIES_MOST = 100;
export const APPRAISAL_WORDS_MOST = 3000;

/** GET /api/v1/appraisal-rounds?year= */
export const appraisalYearQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });
/** Open a round, or with its id put its days right. */
export const appraisalRoundSaveSchema = z.object({ id: id.optional(), form: appraisalFormSchema, year: z.number().int().min(2000).max(2100), opensOn: realDateKey, closesOn: realDateKey }).refine((r) => r.closesOn >= r.opensOn, { path: ["closesOn"], message: "refusal.lastBeforeFirst" });
export type AppraisalRoundSave = z.infer<typeof appraisalRoundSaveSchema>;
/** CLOSE: nothing in it can be written any more. REOPEN: it can again. REMOVE: opened by mistake and nobody has written anything. */
export const appraisalRoundStepSchema = z.object({ step: z.enum(["CLOSE", "REOPEN", "REMOVE"]) });

const version = words(64).min(1);
/** The person's own part. SAVE keeps a draft, SEND hands it on, TAKE_BACK fetches it again while nobody has read it on. */
export const appraisalMineSchema = z.object({
  sheetId: id,
  version,
  step: z.enum(["SAVE", "SEND", "TAKE_BACK"]),
  activities: z.array(appraisalActivitySchema).max(APPRAISAL_ACTIVITIES_MOST).default([]),
  figures: appraisalFiguresSchema.optional(),
  words: words(APPRAISAL_WORDS_MOST).default(""),
});
export type AppraisalMine = z.infer<typeof appraisalMineSchema>;
/**
 * The head's or the principal's step. ACCEPT: their part is written and the sheet goes on. RETURN: back to the person with
 * a reason. TAKE_BACK: the last ACCEPT is undone, by whoever gave it. TAKE_OVER: the principal takes on a sheet that waits
 * for a head of department who is not there, or whose time is past.
 */
export const appraisalStepSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal("ACCEPT"), version, marks: z.record(z.enum(APPRAISAL_MARK_CODES), z.number().min(0).max(100)).default({}), words: words(APPRAISAL_WORDS_MOST).default("") }),
  z.object({ step: z.literal("RETURN"), version, reason: words(1000).min(1) }),
  z.object({ step: z.literal("TAKE_BACK"), version }),
  z.object({ step: z.literal("TAKE_OVER"), version }),
]);
export type AppraisalStep = z.infer<typeof appraisalStepSchema>;

/** Coded words go out as plain strings, so that a list which grows shuts no page of an installed phone. */
export const appraisalPartSchema = z.object({ code: z.string(), got: z.number(), of: z.number(), grade: z.string().nullable() });
const part = z.object({ marks: z.record(z.string(), z.number()), words: z.string(), name: z.string().nullable(), at: z.string().nullable() });
export const appraisalSheetSchema = z.object({
  id: z.string(),
  version: z.string(),
  yearLabel: z.string(),
  form: z.string(),
  stage: z.enum(APPRAISAL_STAGES),
  opensOn: z.string(),
  closesOn: z.string(),
  /** The round is closed, or the person has left: who reads it reads on, and what can be written `can` says. */
  roundClosed: z.boolean(),
  left: z.boolean(),
  name: z.string(),
  departmentName: z.string().nullable(),
  /** Whether the figures below are the records' of today, taken when the sheet is sent, or those that were taken. */
  live: z.boolean(),
  /** The last day whose classes and days are counted. */
  countedTo: z.string(),
  teaching: z.array(z.object({ name: z.string(), due: count, held: count })),
  leaveHalfDays: count,
  papers: z.array(z.object({ title: z.string(), year: count })),
  activities: z.array(z.object({ code: z.string(), text: z.string() })),
  figures: appraisalFiguresSchema.nullable(),
  words: z.string(),
  sentAt: z.string().nullable(),
  /** Why it came back, for its person alone; `returned` tells the others that it did, and that it was not sent again. */
  returnedReason: z.string().nullable(),
  returned: z.boolean().optional(),
  /** The students' average on the survey's scale of 0 to 4, in hundredths; null: too few have answered, or nobody was asked. */
  feedback: z.object({ averageHundredths: count, answers: count }).nullable(),
  /** Null while its reader may not see it yet: `partsHidden` says so. */
  head: part.nullable(),
  reviewer: part.nullable(),
  partsHidden: z.boolean(),
  score: z.object({ parts: z.array(appraisalPartSchema), total: z.number().nullable(), outOf: z.number().nullable(), grade: z.string().nullable() }),
  /** What the reader may do now, and what the marks boxes start from. */
  can: z.array(z.enum(["SAVE", "SEND", "TAKE_BACK_OWN", "ACCEPT", "RETURN", "TAKE_BACK", "TAKE_OVER"])),
  marksFrom: z.record(z.string(), z.number()),
});
export type AppraisalSheetView = z.infer<typeof appraisalSheetSchema>;
/** GET /api/v1/appraisal-rounds/mine — the newest year first. */
export const appraisalMineListSchema = z.object({ sheets: z.array(appraisalSheetSchema) });

export const appraisalLineSchema = z.object({ sheetId: z.string(), name: z.string(), departmentName: z.string().nullable(), stage: z.enum(APPRAISAL_STAGES), left: z.boolean(), sentAt: z.string().nullable(), returned: z.boolean(), /** The head of department it waits for; null at another stage, and where that head is not there. */ waitsFor: z.string().nullable() });
export type AppraisalLine = z.infer<typeof appraisalLineSchema>;
export const appraisalRoundSchema = z.object({
  id: z.string(),
  form: z.string(),
  yearLabel: z.string(),
  opensOn: z.string(),
  closesOn: z.string(),
  closed: z.boolean(),
  /** Past its last day and not closed: what is still due is late. */
  late: z.boolean(),
  canRemove: z.boolean(),
  /** Whose turn it is, somebody who has left not counted. */
  due: z.object({ SELF: count, HEAD: count, REVIEWER: count, DONE: count }),
  left: count,
  people: z.array(appraisalLineSchema),
});
export type AppraisalRoundView = z.infer<typeof appraisalRoundSchema>;
/** GET /api/v1/appraisal-rounds — the principal's: a year's rounds with who is due. */
export const appraisalRoundsSchema = z.object({ year: count, years: z.array(z.object({ year: count, label: z.string() })), today: z.string(), rounds: z.array(appraisalRoundSchema), /** The forms that may still be opened for the year. */ mayOpen: z.array(appraisalFormSchema) });
export type AppraisalRounds = z.infer<typeof appraisalRoundsSchema>;
/** GET /api/v1/appraisal-rounds/department — a head of department's: the open rounds' sheets of their teachers. */
export const appraisalDepartmentSchema = z.object({ rounds: z.array(appraisalRoundSchema.omit({ canRemove: true })) });

/** The dictionaries have a word for each. */
export const APPRAISAL_WORDS = { form: APPRAISAL_FORMS, stage: APPRAISAL_STAGES, grade: APPRAISAL_GRADES, activity: APPRAISAL_ACTIVITY_CODES, figure: APPRAISAL_FIGURES, part: APPRAISAL_PARTS } as const;
