import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * THE ANTI-RAGGING UNDERTAKINGS OF A YEAR (29 December 2026; UGC's ragging regulations of 2009, 6.1): the student and a parent
 * each give one at every year's registration, and one more together for a place in a hostel or in private lodging. The office
 * records that they were given, on the national portal or on paper; nobody signs here. A year is its first calendar year.
 */
export const UNDERTAKING_HOW = ["PORTAL", "PAPER"] as const;
export const UNDERTAKING_LIVES = ["HOSTEL", "HOME", "LODGING"] as const;
/** What can be missing: the student's own, the parent's, the further one for a hostel or lodging. */
export const UNDERTAKING_PARTS = ["STUDENT", "PARENT", "LODGING"] as const;
export type UndertakingPart = (typeof UNDERTAKING_PARTS)[number];
/** The regulations are of 2009. */
export const UNDERTAKING_FIRST_YEAR = 2009;
/** Students marked at once: the most one page of the list holds. */
export const UNDERTAKINGS_A_PAGE = 50;
/** A course is reminded again after this many days. */
export const UNDERTAKING_REMIND_DAYS = 7;

const year = z.number().int().min(UNDERTAKING_FIRST_YEAR).max(2200);

export const undertakingStateSchema = z.object({
  year: z.number().int(),
  studentOn: z.string().nullable(),
  parentOn: z.string().nullable(),
  how: z.enum(UNDERTAKING_HOW).nullable(),
  portalRef: z.string().nullable(),
  /** Null: not said. */
  livesWhere: z.enum(UNDERTAKING_LIVES).nullable(),
  lodgingOn: z.string().nullable(),
  missing: z.array(z.enum(UNDERTAKING_PARTS)),
  /** A day above was recorded with the admission. */
  fromAdmission: z.boolean(),
  /** The hostel's own register gives the student a bed. */
  fromHostel: z.boolean(),
  /** The last semester is over and only its results are awaited: this year's is not asked for, and `missing` is empty. */
  awaitsResults: z.boolean().optional(),
});
export type UndertakingState = z.infer<typeof undertakingStateSchema>;

const course = z.object({ id: z.string(), code: z.string(), name: z.string() });
export const undertakingRowSchema = undertakingStateSchema.extend({
  studentMembershipId: z.string(),
  name: z.string(),
  studentCode: z.string().nullable(),
  /** Null: no seat in a course. */
  course: course.nullable(),
  yearOfStudy: z.number().int().nullable(),
  /** The student has left; nothing is asked of them any more. */
  left: z.boolean(),
  /** Sent back with a change, so that an older page undoes nobody's. */
  seen: z.string(),
});
export type UndertakingRow = z.infer<typeof undertakingRowSchema>;

/** `NONE`: the students with no seat in a course. */
export const undertakingsQuerySchema = z.object({
  year: z.coerce.number().int().min(UNDERTAKING_FIRST_YEAR).max(2200).optional(),
  course: z.string().max(40).optional(),
  show: z.enum(["MISSING", "ALL"]).optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
});
export type UndertakingsQuery = z.infer<typeof undertakingsQuerySchema>;

export const undertakingsSchema = z.object({
  year: z.number().int(),
  years: z.array(z.number().int()),
  thisYear: z.number().int(),
  /** Every course with a student on that year's rolls, those who have left not counted. */
  courses: z.array(z.object({ course: course.nullable(), students: z.number().int(), missing: z.number().int(), /** The day the last reminder went out; null: none, or not this year. */ remindedOn: z.string().nullable(), /** Whether one may go out now. */ canRemind: z.boolean() })),
  items: z.array(undertakingRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  pages: z.number().int(),
  canWrite: z.boolean(),
});
export type Undertakings = z.infer<typeof undertakingsSchema>;

export const undertakingSaveSchema = z.object({
  year,
  studentOn: realDateKey.nullable(),
  parentOn: realDateKey.nullable(),
  how: z.enum(UNDERTAKING_HOW).nullable(),
  portalRef: z.string().trim().max(60).nullable(),
  /** Left out: it was not asked, and what is stored stays. Null: not said. */
  livesWhere: z.enum(UNDERTAKING_LIVES).nullish(),
  lodgingOn: realDateKey.nullable(),
  seen: z.string().min(1).max(40),
});
export type UndertakingSave = z.infer<typeof undertakingSaveSchema>;

/** Papers collected together: the student's and the parent's undertaking of each, given on one day. */
export const undertakingsPaperSchema = z.object({ year, on: realDateKey, studentMembershipIds: z.array(z.string().min(1).max(40)).min(1).max(UNDERTAKINGS_A_PAGE) });
export type UndertakingsPaper = z.infer<typeof undertakingsPaperSchema>;
export const undertakingsPaperDoneSchema = z.object({ marked: z.number().int() });

export const undertakingsRemindSchema = z.object({ course: z.string().min(1).max(40) });
export const undertakingsRemindedSchema = z.object({ students: z.number().int(), guardians: z.number().int(), /** Nobody was told: the course was reminded within the last days, on this one. */ alreadyOn: z.string().nullable() });
export type UndertakingsReminded = z.infer<typeof undertakingsRemindedSchema>;

export const myUndertakingsQuerySchema = z.object({ studentMembershipId: z.string().min(1).max(40).optional() });
export const myUndertakingsSchema = z.object({
  /** False: an adult student does not let this guardian see it, and `years` is empty. */
  allowed: z.boolean(),
  thisYear: z.number().int(),
  /** The newest first; this year's is there while the student is on its rolls. */
  years: z.array(undertakingStateSchema),
});
export type MyUndertakings = z.infer<typeof myUndertakingsSchema>;

/** What of this year's is not recorded for one student, as the first page of whoever has to give it asks: the student's own page, or that of a guardian whose undertaking is missing. */
export const undertakingAskSchema = z.object({ studentMembershipId: z.string(), name: z.string(), year: z.number().int(), missing: z.array(z.enum(UNDERTAKING_PARTS)) });
export type UndertakingAsk = z.infer<typeof undertakingAskSchema>;
