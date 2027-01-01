import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * What an activity of the register, or of the NSS or NCC unit, says besides its kind, title and first day
 * (24 December 2026): kept as one JSON value (Activity.detailJson) and its last day (Activity.endsOn).
 * Never the caste, the religion or the health of anybody.
 */

/** Whether the college ran it or its people went to somebody else's. */
export const ACTIVITY_HELD = ["CONDUCTED", "ATTENDED"] as const;
/** What a person named on it did there. */
export const ACTIVITY_PARTS = ["PARTICIPANT", "SPEAKER", "ORGANISER", "CHAIR"] as const;
/** The themes the councils ask about that no kind and no mark says: work for inclusion and a national day are marks (ACTIVITY_MARKS), the skills are CAPACITY_THEMES. */
export const ACTIVITY_THEMES = ["INDIAN_LANGUAGES", "INDIAN_KNOWLEDGE", "GENDER", "ENVIRONMENT", "HUMAN_VALUES", "PROFESSIONAL_ETHICS", "ENTREPRENEURSHIP", "RURAL_DEVELOPMENT"] as const;
export type ActivityTheme = (typeof ACTIVITY_THEMES)[number];
/** The Sustainable Development Goals of the United Nations, by their numbers. */
export const DEVELOPMENT_GOALS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17] as const;

const line = z.string().trim().max(200).optional();
const heads = z.number().int().min(0).max(100000).nullable().optional();
const once = <T>(xs: T[]) => [...new Set(xs)];

export const activityDetailSaveSchema = z.object({
  organiser: line,
  held: z.enum(ACTIVITY_HELD).nullable().optional(),
  /** By membership id; one that is not among those who took part is dropped. */
  parts: z.record(z.string().min(1).max(64), z.enum(ACTIVITY_PARTS)).optional(),
  place: line,
  partner: line,
  sponsor: line,
  budgetPaise: z.number().int().min(0).max(1_000_000_000_000).nullable().optional(),
  men: heads,
  women: heads,
  outcome: z.string().trim().max(2000).optional(),
  themes: z.array(z.enum(ACTIVITY_THEMES)).max(ACTIVITY_THEMES.length).transform(once).optional(),
  goals: z.array(z.number().int().min(1).max(17)).max(17).transform((xs) => once(xs).sort((a, b) => a - b)).optional(),
});
export type ActivityDetailSave = z.infer<typeof activityDetailSaveSchema>;

/** As it goes out: the codes as plain strings, so that a phone installed today reads a code added later. `parts` goes out beside each person's name (activityPersonSchema). */
export const activityDetailSchema = z.object({
  organiser: z.string().optional(),
  held: z.string().optional(),
  place: z.string().optional(),
  partner: z.string().optional(),
  sponsor: z.string().optional(),
  budgetPaise: z.number().int().optional(),
  men: z.number().int().optional(),
  women: z.number().int().optional(),
  outcome: z.string().optional(),
  themes: z.array(z.string()).optional(),
  goals: z.array(z.number().int()).optional(),
});
export type ActivityDetailView = z.infer<typeof activityDetailSchema>;
export const activityPersonSchema = z.object({ membershipId: z.string(), name: z.string(), part: z.string().nullable() });

/** Asked beside an activity's own fields wherever one is recorded. */
export const activityMoreSave = {
  /** The last day, where it ran for more than one; null or left out: nothing is said. */
  endsOn: realDateKey.nullable().optional(),
  detail: activityDetailSaveSchema.optional(),
};
/** Given beside an activity's own fields wherever one is read. */
export const activityMoreView = {
  endsOn: z.string().nullable().optional(),
  detail: activityDetailSchema.optional(),
  /** The row as it was read: a correction sends it back, and is refused if somebody has changed the row since. */
  version: z.string().optional(),
  /** YEARLY_REPORT or SELF_STUDY, where that report counts this activity and is with the principal, signed or filed: it is neither corrected nor removed. */
  closedBy: z.string().nullable().optional(),
  /** How that report stands: PRINCIPAL until it is returned, SIGNED until it is made again, FILED for good. */
  closedAs: z.string().nullable().optional(),
};

/** One academic year of a register or of a unit, by the year it begins in: 2025 for 2025-26. */
export const activityYearQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });
/** A page of a long list; left out, the first. */
export const listPageQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(10_000).optional() });
export const activityListQuerySchema = activityYearQuerySchema.extend(listPageQuerySchema.shape);
/** Which rows a page holds, counted from 1 over the whole list. The figures beside such a list are always of all its rows. */
export const listPagingSchema = z.object({ page: z.number().int(), pages: z.number().int(), from: z.number().int(), to: z.number().int(), total: z.number().int() });
export type ListPaging = z.infer<typeof listPagingSchema>;
