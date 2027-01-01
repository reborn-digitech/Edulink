import { z } from "zod";
import { listPagingSchema } from "./activity-detail";
import { realDateKey } from "./calendar-keys";
import { FACULTY_DESIGNATIONS, facultyDesignationSchema, facultyQualificationSchema } from "./iqac";

/**
 * teacher-history: a college teacher's degrees, past posts, ranks held here, subjects and eligibility tests (module
 * IQAC, 24 December 2026). The teacher enters them, the office or the principal confirms them against the papers.
 * Kept as TeacherDegree and TeacherPost rows, and as JSON on FacultyRecord.subjectsJson and .eligibilityJson.
 */

/** HERE is a rank held at this college; the others say what the work elsewhere was. */
export const TEACHER_POST_KINDS = ["HERE", "TEACHING", "RESEARCH", "INDUSTRY", "OTHER"] as const;
export const teacherPostKindSchema = z.enum(TEACHER_POST_KINDS);
export type TeacherPostKind = z.infer<typeof teacherPostKindSchema>;
/** The kinds whose days are the "teaching years before joining" of the faculty record. */
export const COUNTED_POST_KINDS: readonly TeacherPostKind[] = ["TEACHING"];
export const ELIGIBILITY_TESTS = ["NET", "SET", "SLET", "GATE"] as const;
export const eligibilityTestSchema = z.enum(ELIGIBILITY_TESTS);

/** A row that stands is named by its id with the version the writer read; a new one has neither. */
const standing = { id: z.string().min(1).max(64).optional(), version: z.string().max(40).optional() };
export const teacherDegreeSaveSchema = z.object({
  ...standing,
  level: facultyQualificationSchema,
  title: z.string().trim().min(2).max(160),
  subject: z.string().trim().max(120).default(""),
  university: z.string().trim().min(2).max(160),
  year: z.number().int().min(1940).max(2100),
  division: z.string().trim().max(60).nullable().default(null),
});
export const teacherPostSaveSchema = z
  .object({
    ...standing,
    kind: teacherPostKindSchema,
    /** Left out for a rank held here. */
    employer: z.string().trim().max(160).default(""),
    /** For a rank held here, one of the coded designations. */
    post: z.string().trim().min(2).max(120),
    fromKey: realDateKey,
    /** The last day, inclusive; null while it is held. */
    toKey: realDateKey.nullable().default(null),
  })
  .superRefine((p, ctx) => {
    if (p.kind === "HERE" && !(FACULTY_DESIGNATIONS as readonly string[]).includes(p.post)) ctx.addIssue({ code: "custom", path: ["post"], message: "post" });
    if (p.kind !== "HERE" && p.employer.length < 2) ctx.addIssue({ code: "custom", path: ["employer"], message: "employer" });
  });
export const teacherEligibilitySchema = z.object({ test: eligibilityTestSchema, subject: z.string().trim().min(2).max(120), year: z.number().int().min(1940).max(2100).optional() });
export type TeacherEligibility = z.infer<typeof teacherEligibilitySchema>;
const subjectsSchema = z.array(z.string().trim().min(2).max(120)).max(40);
export const teacherTeachesSaveSchema = z.object({
  /** The office's alone: whose. A teacher writes their own. */
  membershipId: z.string().min(1).max(64).optional(),
  version: z.string().max(40),
  subjects: subjectsSchema,
  eligibility: z.array(teacherEligibilitySchema).max(8),
});
export const teacherRowKindSchema = z.enum(["DEGREE", "POST"]);
export type TeacherRowKind = z.infer<typeof teacherRowKindSchema>;

/** POST /api/v1/iqac/faculty-records/history: one of the four at a time. */
export const teacherHistorySaveSchema = z
  .object({
    degree: teacherDegreeSaveSchema.optional(),
    post: teacherPostSaveSchema.optional(),
    remove: z.object({ what: teacherRowKindSchema, id: z.string().min(1).max(64), version: z.string().max(40) }).optional(),
    teaches: teacherTeachesSaveSchema.optional(),
  })
  .refine((b) => [b.degree, b.post, b.remove, b.teaches].filter(Boolean).length === 1, { message: "one" });
/** POST /api/v1/iqac/faculty-records/history/decide: confirmed, or sent back with what is to be put right. */
export const teacherHistoryDecideSchema = z
  .object({ what: teacherRowKindSchema, id: z.string().min(1).max(64), version: z.string().max(40), confirm: z.boolean(), reason: z.string().trim().max(400).default("") })
  .refine((b) => b.confirm || b.reason.length >= 4, { path: ["reason"], message: "reason" });
/** For the desk: twenty-five teachers to a page, and those alone with an entry that waits for the reader. With neither, everybody's. */
export const teacherHistoryQuerySchema = z.object({ membershipId: z.string().min(1).max(64).optional(), page: z.coerce.number().int().min(1).max(10_000).optional(), waiting: z.enum(["1"]).optional() });

const row = {
  id: z.string(),
  version: z.string(),
  state: z.enum(["WAITING", "CONFIRMED", "RETURNED"]),
  confirmedByName: z.string().nullable(),
  confirmedOn: z.string().nullable(),
  /** What is to be put right; for the teacher, the office and the principal, null for the quality cell. */
  returnedReason: z.string().nullable(),
};
export const teacherDegreeSchema = z.object({ ...row, level: facultyQualificationSchema, title: z.string(), subject: z.string(), university: z.string(), year: z.number().int(), division: z.string().nullable() });
export const teacherPostSchema = z.object({ ...row, kind: teacherPostKindSchema, employer: z.string(), post: z.string(), fromKey: z.string(), toKey: z.string().nullable() });
export type TeacherDegreeView = z.infer<typeof teacherDegreeSchema>;
export type TeacherPostView = z.infer<typeof teacherPostSchema>;
export const teacherHistorySchema = z.object({
  membershipId: z.string(),
  name: z.string(),
  /** Whether the office has made the faculty record, without which the subjects and the tests have no place. */
  hasRecord: z.boolean(),
  /** The reader's own rows, and rows the reader may confirm: never both. */
  mayWrite: z.boolean(),
  mayDecide: z.boolean(),
  mayWriteTeaches: z.boolean(),
  degrees: z.array(teacherDegreeSchema),
  posts: z.array(teacherPostSchema),
  waiting: z.number().int(),
  subjects: z.array(z.string()),
  eligibility: z.array(teacherEligibilitySchema),
  teachesVersion: z.string(),
  /** What the confirmed rows put on the faculty record, which the returns read; a part left out is still what the office typed. */
  record: z.object({ highestQualification: facultyQualificationSchema.optional(), degreeSubject: z.string().optional(), designation: facultyDesignationSchema.optional(), experienceBeforeYears: z.number().optional() }),
});
export type TeacherHistory = z.infer<typeof teacherHistorySchema>;
/** `paging` and `waiting`, the entries of the whole college that wait for the reader, come where a page was asked for. */
export const teacherHistoriesSchema = z.object({ items: z.array(teacherHistorySchema), paging: listPagingSchema.optional(), waiting: z.number().int().optional() });
const recordSaid = z.object({ highestQualification: facultyQualificationSchema, experienceBeforeYears: z.number() });
/** The answer to a decision. `less`: the confirmation left the record with a lower degree or fewer teaching years than it had, before and now. */
export const teacherHistoryDecidedSchema = teacherHistoriesSchema.extend({ less: z.object({ was: recordSaid, now: recordSaid }).nullable().optional() });
