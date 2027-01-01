import { z } from "zod";
import type { CollegeCategory } from "./college-office";
import { realDateKey } from "./calendar-keys";
import type { FACULTY_DESIGNATIONS } from "./iqac";
import { STAFF_GROUPS } from "./teacher-list";

/**
 * THE REGISTER OF SANCTIONED POSTS OF A COLLEGE (26 December 2026): one row for each post an order sanctions, who holds
 * it, and since when it is vacant and why. The office writes, the principal and the quality coordinator read.
 *
 * `category` is the post's own, from its order. It says something of whoever holds the post, so no answer gives it beside
 * a holder's name (`categoryKept` says that it is on record), and the counts by category, men and women have a door of
 * their own that the quality coordinator is not given.
 */
const id = z.string().min(8).max(64);
const words = (max: number) => z.string().trim().max(max);

export const POST_KINDS = ["TEACHING", "OTHER"] as const;
export type PostKind = (typeof POST_KINDS)[number];
/** A visiting teacher holds no sanctioned post. In the order the Commission's sheet prints them. */
export const POST_DESIGNATIONS = ["PRINCIPAL", "PROFESSOR", "ASSOCIATE_PROFESSOR", "ASSISTANT_PROFESSOR", "LECTURER"] as const satisfies readonly (typeof FACULTY_DESIGNATIONS)[number][];
/** The college's categories without the three that are kinds of a student's seat (NRI, institute, management). */
export const POST_CATEGORIES = ["OPEN", "SC", "ST", "OBC", "VJNT", "SBC", "EWS"] as const satisfies readonly CollegeCategory[];
export type PostCategory = (typeof POST_CATEGORIES)[number];
export const POST_FUNDINGS = ["GRANT_IN_AID", "UNAIDED", "GOVERNMENT", "OTHER"] as const;
/** The survey's four groups of staff who do not teach: the one list the staff record uses too. */
export const POST_STAFF_GROUPS = STAFF_GROUPS;
export const VACANT_REASONS = ["RETIRED", "RESIGNED", "DIED", "PROMOTED", "TRANSFERRED", "NEW_POST", "OTHER"] as const;
export type VacantReason = (typeof VACANT_REASONS)[number];
export const POST_STATES = ["HELD", "VACANT", "ABOLISHED"] as const;
export type PostState = (typeof POST_STATES)[number];

/** Of 100 sanctioned teaching posts, at most so many teachers on contract (UGC Regulations 2018, clause 13). */
export const CONTRACT_LIMIT_PERCENT = 10;
/** The appointments that count towards it. Ad hoc teachers are said beside them and not added. */
export const CONTRACT_APPOINTMENTS: readonly string[] = ["CONTRACT"];
/** The other posts that must be filled within a month, as their names are written on an order; the principal's is the teaching one. */
const KEY_NAMES = ["registrar", "कुलसचिव"];
export const isKeyPost = (p: { staffKind: string; designation: string }): boolean => (p.staffKind === "TEACHING" ? p.designation === "PRINCIPAL" : KEY_NAMES.includes(p.designation.trim().toLowerCase()));

export const POSTS_PAGE = 50;
export const postsQuerySchema = z.object({
  /** The day the figures are counted on; today when none is given. The list is always the register as it stands. */
  day: realDateKey.optional(),
  kind: z.enum(POST_KINDS).optional(),
  state: z.enum(POST_STATES).optional(),
  departmentId: id.optional(),
  q: words(80).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional(),
});
export type PostsQuery = z.infer<typeof postsQuerySchema>;
export const postsDayQuerySchema = z.object({ day: realDateKey.optional() });
export const postsExportQuerySchema = z.object({ sheet: z.enum(["posts", "categories"]), day: realDateKey.optional(), format: z.enum(["csv", "xlsx"]).optional() });

export const postSaveSchema = z
  .object({
    id: id.optional(),
    /** The `version` the post was read with; needed with an id. */
    version: words(64).optional(),
    code: words(40).min(1),
    /** A new entry alone: how many like posts, numbered code-1, code-2 and on. */
    count: z.number().int().min(1).max(60).optional(),
    staffKind: z.enum(POST_KINDS),
    designation: words(120).min(1),
    staffGroup: z.enum(POST_STAFF_GROUPS).nullable().default(null),
    departmentId: id.nullable().default(null),
    subject: words(120).default(""),
    /** Left out, what is on record stays; null, not on record. */
    category: z.enum(POST_CATEGORIES).nullable().optional(),
    funding: z.enum(POST_FUNDINGS).nullable().default(null),
    orderNumber: words(120).nullable().default(null),
    orderDay: realDateKey.nullable().default(null),
    /** The day from which the post is counted no longer. */
    abolishedOn: realDateKey.nullable().default(null),
    /** A new, single entry alone: who holds it and since when, or since when it is vacant and why. */
    holderMembershipId: id.nullable().optional(),
    heldSince: realDateKey.nullable().optional(),
    vacantSince: realDateKey.nullable().optional(),
    vacantReason: z.enum(VACANT_REASONS).nullable().optional(),
  })
  .refine((p) => p.staffKind !== "TEACHING" || (POST_DESIGNATIONS as readonly string[]).includes(p.designation), { path: ["designation"], message: "designation" })
  .refine((p) => !p.id || p.version !== undefined, { path: ["version"], message: "version" });
export type PostSave = z.infer<typeof postSaveSchema>;

/**
 * What happens to a post's holder. FILL: somebody holds it from a day. VACATE: the holder's last day in it, and why.
 * CORRECT: the days or the reason as they stand were typed wrongly. TAKE_BACK: the last FILL or VACATE was a mistake.
 */
export const postHolderSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal("FILL"), version: words(64), membershipId: id, since: realDateKey.nullable() }),
  z.object({ step: z.literal("VACATE"), version: words(64), until: realDateKey, reason: z.enum(VACANT_REASONS) }),
  z.object({ step: z.literal("CORRECT"), version: words(64), since: realDateKey.nullable(), reason: z.enum(VACANT_REASONS).nullable().default(null) }),
  z.object({ step: z.literal("TAKE_BACK"), version: words(64) }),
]);
export type PostHolderStep = z.infer<typeof postHolderSchema>;
export const postRemoveSchema = z.object({ version: words(64).min(1) });

const count = z.number().int();
const strength = z.object({ sanctioned: count, filled: count, vacant: count });
export type PostStrength = z.infer<typeof strength>;

/** One post as the list gives it. Coded words come as plain strings, so that a list which grows shuts no page. */
export const staffPostSchema = z.object({
  id: z.string(),
  code: z.string(),
  staffKind: z.string(),
  designation: z.string(),
  staffGroup: z.string().nullable(),
  departmentName: z.string().nullable(),
  subject: z.string(),
  funding: z.string().nullable(),
  orderNumber: z.string().nullable(),
  orderDay: z.string().nullable(),
  state: z.enum(POST_STATES),
  holderName: z.string().nullable(),
  heldSince: z.string().nullable(),
  vacantSince: z.string().nullable(),
  vacantReason: z.string().nullable(),
  abolishedOn: z.string().nullable(),
  /** A post to be filled within a month; `fillBy` while it is vacant and the day is known. */
  key: z.boolean(),
  fillBy: z.string().nullable(),
  /** Days left until `fillBy`; below nought, past it. */
  daysLeft: count.nullable(),
});
export type StaffPostView = z.infer<typeof staffPostSchema>;

export const staffPostOneSchema = staffPostSchema.extend({
  version: z.string(),
  departmentId: z.string().nullable(),
  holderMembershipId: z.string().nullable(),
  /** The post's category while nobody holds it; null also where `categoryKept`: it is on record and not given beside a name. */
  category: z.string().nullable(),
  categoryKept: z.boolean(),
  holdersBefore: z.array(z.object({ name: z.string(), from: z.string().nullable(), until: z.string() })),
  canWrite: z.boolean(),
  /** Whether the entry may be taken off altogether, as a post nobody has held and no report has counted. */
  canRemove: z.boolean(),
});
export type StaffPostOne = z.infer<typeof staffPostOneSchema>;

export const staffPostsSchema = z.object({
  day: z.string(),
  today: z.string(),
  canWrite: z.boolean(),
  /** Whether the caller may read the counts by category, men and women (GET /api/v1/staff/posts/by-category). */
  readsCategories: z.boolean(),
  /** Whether any post is on the register at all; without one the figures below say nothing. */
  any: z.boolean(),
  teaching: strength,
  other: strength,
  ranks: z.array(strength.extend({ staffKind: z.string(), designation: z.string() })),
  /** The teachers on contract against the sanctioned teaching posts; `percent` null where there is no such post. */
  contract: z.object({ contract: count, adhoc: count, posts: count, limit: count, percent: z.number().nullable(), over: z.boolean() }),
  /** The key posts that stand vacant today, the longest first. */
  keyVacant: z.array(staffPostSchema),
  posts: z.array(staffPostSchema),
  found: count,
  page: count,
  departments: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type StaffPosts = z.infer<typeof staffPostsSchema>;

/** Of the teaching posts, by rank and by the post's own category: the shape of the Commission's Annexure-I of 30 November 2026. */
export const postsByCategorySchema = z.object({
  day: z.string(),
  today: z.string(),
  rows: z.array(
    strength.extend({
      designation: z.string(),
      /** The post's; null: not on record. */
      category: z.string().nullable(),
      men: count,
      women: count,
      transgender: count,
      genderNotOnRecord: count,
    }),
  ),
  /** Why the vacant posts stand vacant, by the reason typed; "" where none is. */
  vacantReasons: z.array(z.object({ reason: z.string(), posts: count })),
});
export type PostsByCategory = z.infer<typeof postsByCategorySchema>;

/** The dictionaries have a word for each. */
export const POST_WORDS = { kind: POST_KINDS, category: POST_CATEGORIES, funding: POST_FUNDINGS, staffGroup: POST_STAFF_GROUPS, vacantReason: VACANT_REASONS, state: POST_STATES } as const;
