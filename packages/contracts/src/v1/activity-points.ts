import { z } from "zod";

/**
 * THE TECHNICAL COUNCIL'S ACTIVITY POINTS (WELFARE-22, 29 December 2026). AICTE's Internship Policy of 2 April 2019,
 * chapter 6: a student of an engineering degree or of a diploma earns points for work in the community, over the years
 * and beside the credits. Its Table 3 says how many are asked by the year of study entered, its Table 4 which activities
 * count, with at most 20 points for one. They stand on the transcript, are no mark and change no average.
 */
const cuid = z.string().regex(/^c[a-z0-9]{20,}$/, "id");
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date");

/** Table 4, in its order. */
export const ACTIVITY_POINT_KINDS = ["JOBS", "EDUCATION", "INCOME", "WATER", "HEALTH", "SANITATION", "TOURISM", "TECHNOLOGY", "ENERGY", "SKILLS", "CONSTRUCTION", "GROWTH", "WOMEN", "GARBAGE", "NATIONAL"] as const;
export const activityPointKindSchema = z.enum(ACTIVITY_POINT_KINDS);
export type ActivityPointKind = (typeof ACTIVITY_POINT_KINDS)[number];
/** CLAIMED: it waits. WITHDRAWN: the student took it back before it was decided. */
export const ACTIVITY_POINT_STATES = ["CLAIMED", "APPROVED", "REFUSED", "WITHDRAWN"] as const;
export const activityPointStateSchema = z.enum(ACTIVITY_POINT_STATES);
export const ACTIVITY_POINTS_MOST = 20;
/** The hours Table 4 suggests for one activity at its most. */
export const ACTIVITY_POINT_HOURS = { DEGREE: { from: 80, to: 90 }, DIPLOMA: { from: 40, to: 45 } } as const;

/** Table 3 by the year of study entered; null: that year is not in the table, or how the student entered is not said. */
export function activityPointsAsked(level: string, entryYearOfStudy: number | null): number | null {
  const asked = level === "DIPLOMA" ? [75, 50] : [100, 75];
  return entryYearOfStudy === null ? null : (asked[entryYearOfStudy - 1] ?? null);
}
/** Whom the policy is for: the programmes under the technical council that are an engineering degree or a diploma. `stream` is the programme's own, or the college's where it has one alone. */
export const activityPointsFor = (p: { regulator: string; level: string; stream: string | null }): boolean => p.regulator === "AICTE" && (p.level === "DIPLOMA" || (p.level === "UG" && p.stream === "ENGINEERING"));

export const activityPointClaimSchema = z.object({
  /** One refused or withdrawn, sent again on its own row. */
  id: cuid.optional(),
  kind: activityPointKindSchema,
  title: z.string().trim().min(3).max(160),
  onDay: dateKey,
  hours: z.number().int().min(1).max(400).nullable().optional(),
  asked: z.number().int().min(1).max(ACTIVITY_POINTS_MOST),
  /** Who is asked to decide: the mentor or another teacher. Null: the college office. */
  teacherMembershipId: cuid.nullable(),
  /** The proof just uploaded; left out, the one already there stays. */
  fileId: z.string().min(8).max(200).nullable().optional(),
});
export type ActivityPointClaim = z.infer<typeof activityPointClaimSchema>;
export const activityPointWithdrawSchema = z.object({ id: cuid });
/** `CLAIMED` takes a decision back. The points are asked for an approval, a note for a refusal and for fewer points than asked. */
export const activityPointDecisionSchema = z.object({
  id: cuid,
  status: z.enum(["APPROVED", "REFUSED", "CLAIMED"]),
  given: z.number().int().min(1).max(ACTIVITY_POINTS_MOST).optional(),
  note: z.string().trim().max(300).optional(),
  /** The claim as it was read (`activityPointRowSchema.version`): one the student has taken back and sent again changed is refused. Left out by an earlier app. */
  version: z.string().max(40).optional(),
});
export type ActivityPointDecision = z.infer<typeof activityPointDecisionSchema>;

/** Coded values travel as text, so that an app of an earlier day reads one added later. */
export const activityPointSchema = z.object({ id: cuid, kind: z.string(), title: z.string(), onDay: dateKey, hours: z.number().int().nullable(), asked: z.number().int(), given: z.number().int().nullable(), status: z.string(), hasProof: z.boolean(), fileId: z.string().nullable(), teacherMembershipId: cuid.nullable(), teacherName: z.string().nullable(), decidedAt: z.string().nullable(), decisionNote: z.string().nullable() });
export type ActivityPointView = z.infer<typeof activityPointSchema>;
export const myActivityPointsSchema = z.object({
  /** False: the student's programme asks for none, and nothing else is said. */
  applies: z.boolean(),
  programmeCode: z.string().nullable(),
  /** Null: how the student entered is not recorded (`entrySaid` false), or the council's table has no figure for that year. */
  target: z.number().int().nullable(),
  entrySaid: z.boolean(),
  total: z.number().int(),
  waiting: z.number().int(),
  hours: z.object({ from: z.number().int(), to: z.number().int() }).nullable(),
  items: z.array(activityPointSchema),
  /** Whom a claim may be sent to, the mentor first. */
  teachers: z.array(z.object({ membershipId: cuid, name: z.string(), mentor: z.boolean() })),
});
export type MyActivityPoints = z.infer<typeof myActivityPointsSchema>;

export const ACTIVITY_POINTS_PAGE = 25;
export const activityPointsQuerySchema = z.object({ status: z.enum(["WAITING", "DECIDED"]).optional(), page: z.coerce.number().int().min(1).max(1000).optional() });
export const activityPointRowSchema = activityPointSchema.extend({ studentMembershipId: cuid, studentName: z.string(), studentCode: z.string().nullable(), programmeCode: z.string(), mayDecide: z.boolean(), version: z.string().optional() });
export type ActivityPointRow = z.infer<typeof activityPointRowSchema>;
export const activityPointsSchema = z.object({ items: z.array(activityPointRowSchema), total: z.number().int(), page: z.number().int(), pageSize: z.number().int() });
export type ActivityPoints = z.infer<typeof activityPointsSchema>;
export const activityPointChangedSchema = z.object({ changed: z.boolean() });
export const activityPointClaimedSchema = z.object({ id: cuid, changed: z.boolean() });
