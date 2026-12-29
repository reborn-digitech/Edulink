import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * THE ACCREDITATIONS A COLLEGE HAS HAD (24 December 2026): NAAC's cycles, and those of other bodies, each as its
 * certificate prints it. History: the grade in force stays in the college profile, an NBA award in the approvals register.
 */
export const ACCREDITATION_BODIES = ["NAAC", "OTHER"] as const;
export const accreditationBodySchema = z.enum(ACCREDITATION_BODIES);
export type AccreditationBody = z.infer<typeof accreditationBodySchema>;
export const ACCREDITATION_CYCLE_MAX = 20;
/** NAAC's points are out of four; another body's scale is its own. */
export const NAAC_POINTS_MAX = 4;
/** From this day NAAC gives points out of four. Its certificates before it print stars or grades no longer given (C++), and a score out of 100. */
export const NAAC_POINTS_FROM = "2007-04-01";
export const NAAC_EARLIER_POINTS_MAX = 100;

/** What the desk types. The college's rules (a grade of NAAC's list, days in order) are checked where it is kept, each with its sentence. */
export const accreditationSaveSchema = z.object({
  body: accreditationBodySchema,
  /** The other body's name. */
  title: z.string().trim().max(120).default(""),
  cycleNumber: z.number().int().min(1).max(ACCREDITATION_CYCLE_MAX),
  /** A second assessment asked for inside the same cycle. */
  reassessment: z.boolean().default(false),
  grade: z.string().trim().max(60).nullable().default(null),
  points: z.number().min(0).max(1000).nullable().default(null),
  fromOn: realDateKey.nullable().default(null),
  toOn: realDateKey.nullable().default(null),
  /** The certificate: a file just uploaded. Left out it stays as it is; null takes it away. */
  fileId: z.string().trim().min(1).max(200).nullable().optional(),
  /** The entry's `updatedAt` as it was read: a correction is refused if somebody has changed the entry since. */
  seen: z.string().max(40).optional(),
});
export type AccreditationSave = z.infer<typeof accreditationSaveSchema>;

export const accreditationViewSchema = z.object({
  id: z.string(),
  body: accreditationBodySchema,
  title: z.string(),
  cycleNumber: z.number().int(),
  reassessment: z.boolean(),
  grade: z.string().nullable(),
  points: z.number().nullable(),
  fromOn: z.string().nullable(),
  toOn: z.string().nullable(),
  fileId: z.string().nullable(),
  /** RUNNING until its last day, EXTENDED by NAAC's notice after it, ENDED; null where no last day is recorded. Only the newest of a body is read as extended. */
  standing: z.enum(["RUNNING", "EXTENDED", "ENDED"]).nullable(),
  /** Sent back as `seen` with a correction. */
  updatedAt: z.string().optional(),
});
export type AccreditationView = z.infer<typeof accreditationViewSchema>;
export const accreditationHistorySchema = z.object({
  items: z.array(accreditationViewSchema),
  /** The grade in force, from the college profile. */
  current: z.object({ grade: z.string(), validUntil: z.string().nullable(), extended: z.boolean() }).nullable(),
  /** NAAC's own notice: the last days on which it took applications, and what it extends. */
  notice: z.object({ on: z.string(), applicationsUntil: z.string(), reassessmentUntil: z.string(), extendsAfter: z.string(), months: z.number().int() }),
  canWrite: z.boolean(),
});
export type AccreditationHistory = z.infer<typeof accreditationHistorySchema>;
