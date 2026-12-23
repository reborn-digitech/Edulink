import { z } from "zod";

/**
 * A COURSE'S OWN TABLE OF MARKS (24 December 2026): its parts, the heads they stand under, and the pass mark on a part,
 * on a head and on the whole course. A course without a table is judged by its scheme, through the arithmetic there was
 * before. Universities and councils set these figures and differ, so the college types its own and none is preset.
 *
 * The shapes of every stored copy are here too: the entries by part (ExamMark.partsJson), the lock's figures by part
 * (InternalLock.totalsJson) and the result by part (CourseResult.partsJson). Marks are stored in thousandths, as in the
 * columns beside them; percentages are whole, and compared exactly: 34.9 % does not meet 35.
 */
const partKey = z.string().trim().regex(/^[A-Z][A-Z0-9_]{0,15}$/, "key");
const percent = z.number().int().min(0).max(100);
const milli = z.number().int().min(0);

/** What a part is. The examination cell revalues a WRITTEN one and no other. */
export const PART_KINDS = ["WRITTEN", "PRACTICAL", "VIVA", "TERM_WORK", "OTHER"] as const;
export const partKindSchema = z.enum(PART_KINDS);
export type PartKind = z.infer<typeof partKindSchema>;
/** Who gives its marks: the college through its locked internals, or the examination by two entries. */
export const GIVEN_BY = ["COLLEGE", "EXAMINATION"] as const;
export const givenBySchema = z.enum(GIVEN_BY);
export type GivenBy = z.infer<typeof givenBySchema>;
/** What a student who fails sits again: the failed parts, the failed heads, or every examination part of the course. */
export const RESIT = ["PARTS", "HEADS", "COURSE"] as const;
export const resitSchema = z.enum(RESIT);
export type Resit = z.infer<typeof resitSchema>;

export const marksPartSchema = z.object({
  key: partKey,
  name: z.string().trim().min(1).max(60),
  short: z.string().trim().min(1).max(8),
  kind: partKindSchema,
  /** The key of its head; null: under none. */
  head: partKey.nullable(),
  givenBy: givenBySchema,
  /** Marks, whole. */
  max: z.number().int().min(1).max(500),
  /** The part's own pass mark; null: it has none. */
  minPercent: percent.nullable(),
});
export type MarksPart = z.infer<typeof marksPartSchema>;
export const marksHeadSchema = z.object({ key: partKey, name: z.string().trim().min(1).max(60), minPercent: percent.nullable() });
export type MarksHead = z.infer<typeof marksHeadSchema>;

export const marksPlanSchema = z
  .object({
    parts: z.array(marksPartSchema).min(1).max(12),
    heads: z.array(marksHeadSchema).max(6),
    /** The course's own pass mark; null: the scheme's; 0 asks nothing of the total. */
    minPercent: percent.nullable(),
    resit: resitSchema,
  })
  .refine((p) => new Set(p.parts.map((x) => x.key)).size === p.parts.length, { path: ["parts"], message: "twice" })
  .refine((p) => new Set(p.heads.map((x) => x.key)).size === p.heads.length, { path: ["heads"], message: "twice" })
  .refine((p) => p.parts.every((x) => x.head === null || p.heads.some((h) => h.key === x.head)), { path: ["parts"], message: "head" })
  .refine((p) => p.heads.every((h) => p.parts.some((x) => x.head === h.key)), { path: ["heads"], message: "empty" })
  .refine((p) => p.parts.reduce((sum, x) => sum + x.max, 0) <= 1000, { path: ["parts"], message: "sum" });
export type MarksPlan = z.infer<typeof marksPlanSchema>;

export const partsGivenBy = (plan: MarksPlan, by: GivenBy): MarksPart[] => plan.parts.filter((p) => p.givenBy === by);
export const partsMax = (parts: readonly Pick<MarksPart, "max">[]): number => parts.reduce((sum, p) => sum + p.max, 0);

/** The fewest marks, in thousandths, with which a student can meet every pass mark of the table. */
export function fewestPassingMilli(plan: MarksPlan, schemeMinPercent: number): number {
  const need = (max: number, min: number | null) => max * (min ?? 0) * 10;
  const under = (key: string | null) => plan.parts.filter((p) => p.head === key);
  const partsNeed = (parts: readonly MarksPart[]) => parts.reduce((sum, p) => sum + need(p.max, p.minPercent), 0);
  const heads = plan.heads.reduce((sum, h) => sum + Math.max(partsNeed(under(h.key)), need(partsMax(under(h.key)), h.minPercent)), partsNeed(under(null)));
  return Math.max(heads, need(partsMax(plan.parts), plan.minPercent ?? schemeMinPercent));
}

/**
 * Whether a student could meet every pass mark of the table and still stand below the lowest passing grade: such a table
 * is refused, since the result would be a pass with a fail's grade. Nursing's English at 40 % therefore needs a grade
 * that begins at 40. A row of the grading table with no points is a fail's; a table with no passing row refuses all.
 */
export function marksPlanBelowGrades(plan: MarksPlan, scheme: { minPercentPerCourse: number; gradingTable: readonly { points: number; minPercent: number }[] }): boolean {
  const passing = scheme.gradingTable.filter((g) => g.points > 0).map((g) => g.minPercent);
  if (!passing.length) return true;
  return fewestPassingMilli(plan, scheme.minPercentPerCourse) < partsMax(plan.parts) * Math.min(...passing) * 10;
}

/* ------------------------------------------------- the stored copies */

/** One person's typing of one part's mark. */
export const partEntrySchema = z.object({ milli: milli.nullable(), absent: z.boolean(), byUserId: z.string(), at: z.string().datetime() });
/** ExamMark.partsJson: by the key of each examination part. The row is matched, and its external sum set, only when every part is. */
export const partMarksSchema = z.record(partKey, z.object({ entry1: partEntrySchema.nullable(), entry2: partEntrySchema.nullable(), /** The standing mark, once two people typed the same. */ milli: milli.nullable(), absent: z.boolean(), matched: z.boolean(), graceMilli: milli }));
export type PartMarks = z.infer<typeof partMarksSchema>;
/**
 * InternalLock.totalsJson: a student's sum as before, and beside it the figure by the key of each college part. A lock
 * made before the course had a table has no `parts` and counts as its one college part.
 */
export const lockTotalsSchema = z.array(z.object({ studentMembershipId: z.string(), totalHundredths: z.number().int(), parts: z.record(partKey, z.number().int()).optional() }));
export type LockTotals = z.infer<typeof lockTotalsSchema>;

/** CourseResult.partsJson, and what a result shows of it: a copy of each part and head as they were judged, so that a published result needs no table to be read. Coded words go out as plain strings. */
export const resultPartSchema = z.object({
  key: z.string(),
  name: z.string(),
  short: z.string(),
  kind: z.string(),
  head: z.string().nullable(),
  givenBy: z.string(),
  milli: z.number().int().nullable(),
  maxMilli: z.number().int(),
  graceMilli: z.number().int(),
  minPercent: z.number().int().nullable(),
  /** Null where the part has no pass mark of its own. */
  met: z.boolean().nullable(),
  absent: z.boolean(),
  /** The published run and the session a carried mark was won in; null for one of this session. */
  carriedFrom: z.object({ runId: z.string(), sessionName: z.string() }).nullable(),
});
export type ResultPart = z.infer<typeof resultPartSchema>;
/** The papers of a result a student may ask to have revalued: written, given by the examination and sat in it. A carried mark is revalued where it was won, and an absence has no answer book. */
export const papersToRevalue = <P extends Pick<ResultPart, "kind" | "givenBy" | "absent" | "carriedFrom">>(parts: readonly P[]): P[] => parts.filter((p) => p.kind === "WRITTEN" && p.givenBy === "EXAMINATION" && !p.absent && !p.carriedFrom);
export const resultHeadSchema = z.object({ key: z.string(), name: z.string(), milli: z.number().int().nullable(), maxMilli: z.number().int(), minPercent: z.number().int().nullable(), met: z.boolean().nullable() });
export type ResultHead = z.infer<typeof resultHeadSchema>;
export const resultPartsSchema = z.object({ parts: z.array(resultPartSchema), heads: z.array(resultHeadSchema), /** The pass mark the total was held to. */ minPercent: z.number().int(), met: z.boolean(), /** The paper was cancelled for unfair means: the marks are kept here and count for nothing. */ cancelled: z.boolean().optional() });
export type ResultParts = z.infer<typeof resultPartsSchema>;

/** Beside a course's pass rate, which counts the course once: of those who sat it, how many reached each pass mark its own table sets on a head or a part. */
export const partRateSchema = z.object({ key: z.string(), name: z.string(), appeared: z.number().int(), passed: z.number().int() });
export type PartRate = z.infer<typeof partRateSchema>;

/**
 * The figures a course is judged by, as the examination cell confirms them before a first publication: once a result is
 * out they cannot be changed. `ownTable` false: the scheme's, one line for the internal marks and one for the external,
 * with no name. `minPercent` null: no pass mark of its own; of the course itself 0 asks nothing of the total.
 */
export const courseFiguresSchema = z.object({
  courseId: z.string(),
  code: z.string(),
  name: z.string(),
  ownTable: z.boolean(),
  max: z.number().int(),
  minPercent: z.number(),
  parts: z.array(z.object({ key: z.string(), name: z.string().nullable(), givenBy: z.string(), max: z.number().int(), minPercent: z.number().nullable() })),
  heads: z.array(z.object({ key: z.string(), name: z.string(), max: z.number().int(), minPercent: z.number().nullable() })),
});
export type CourseFigures = z.infer<typeof courseFiguresSchema>;

/** An examination part on the mark sheet of a course that has a table. */
export const sheetPartSchema = z.object({ key: z.string(), name: z.string(), short: z.string(), kind: z.string(), head: z.string().nullable(), maxMilli: z.number().int(), minPercent: z.number().int().nullable() });
