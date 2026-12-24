import { z } from "zod";
import { motherTongueSchema } from "./certificates";

/**
 * What the yearly national return asks of a programme beside its level and its years (its college form of 2025-26, block
 * 2). Each is optional: left out of a save it stays as stored, null takes it away, and null in an answer is "not said".
 */

/** The way a programme is taught. Null reads REGULAR. DISTANCE and ONLINE are marked and counted apart; study centres are not kept. */
export const PROGRAMME_MODES = ["REGULAR", "EVENING", "DISTANCE", "ONLINE"] as const;
export const EXAM_SYSTEMS = ["ANNUAL", "SEMESTER", "TRIMESTER"] as const;
export const ADMISSION_BASES = ["MERIT", "ENTRANCE", "MERIT_AND_ENTRANCE", "OTHER"] as const;
export type ProgrammeMode = (typeof PROGRAMME_MODES)[number];

const languages = z.array(motherTongueSchema).max(24);
export const programmeLanguagesSchema = z.object({ teaching: languages, examination: languages });
export type ProgrammeLanguages = z.infer<typeof programmeLanguagesSchema>;

export const programmeFactsShape = {
  /** The whole length, where years do not say it: a course of six months is one year begun and 6 here. */
  months: z.number().int().min(1).max(72).nullable().optional(),
  /** The first calendar year it was taught. */
  startYear: z.number().int().min(1800).max(2100).nullable().optional(),
  mode: z.enum(PROGRAMME_MODES).nullable().optional(),
  languages: programmeLanguagesSchema.nullable().optional(),
  examSystem: z.enum(EXAM_SYSTEMS).nullable().optional(),
  admissionBasis: z.enum(ADMISSION_BASES).nullable().optional(),
};
/** The names above, which one list of a programme's facts is read and written by. */
export const PROGRAMME_FACTS = ["months", "startYear", "mode", "languages", "examSystem", "admissionBasis"] as const satisfies readonly (keyof typeof programmeFactsShape)[];
