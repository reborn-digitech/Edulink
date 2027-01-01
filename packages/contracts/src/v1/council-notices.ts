import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * STUDENT COUNCIL NOTICES (risks batch 5A, 5 October 2026). The office keeps
 * the school's student council — a committee of kind STUDENT_COUNCIL whose
 * members are students named by their student codes — and a member of the
 * council (or the office, on the council's behalf) posts a notice on the
 * bulletin in the category COUNCIL, signed by the council rather than the
 * writer. A student's notice waits for the office's review as any student post
 * does; it is read by the bulletin's own audience rules.
 */
const audience = z.enum(["ALL", "PARENTS", "TEACHERS", "STUDENTS"]);

/** The seats of a college's council (Maharashtra Public Universities Act 2016, section 99(3)). BY_LOT is the seat whose group the university draws: the group is asked and kept nowhere. */
export const COUNCIL_SEATS = ["OFFICE_BEARER", "CLASS", "BY_LOT", "NSS", "NCC", "SPORTS", "CULTURE"] as const;
export type CouncilSeat = (typeof COUNCIL_SEATS)[number];
/** How a council was chosen. */
export const COUNCIL_CHOSEN = ["VOTE", "NOMINATION", "LOT"] as const;
export type CouncilChosen = (typeof COUNCIL_CHOSEN)[number];

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** One council of the college, of its year, as the office and the principal read it. */
export const councilYearSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Null: kept from before councils had a year. */
  termFrom: dateKey.nullable(),
  termTo: dateKey.nullable(),
  /** The council of today, whose members may post. */
  current: z.boolean(),
  version: z.string(),
  members: z.array(z.object({ membershipId: z.string().nullable(), code: z.string().nullable(), name: z.string(), role: z.string(), seat: z.string().nullable(), left: z.boolean() })),
  election: z
    .object({ heldOn: dateKey, how: z.string(), posts: z.array(z.object({ post: z.string(), candidates: z.array(z.object({ code: z.string().nullable(), name: z.string(), votes: z.number().int().nullable(), elected: z.boolean() })) })) })
    .nullable(),
  /** The Act's seats in which nobody is, at a college in Maharashtra, while the year is not over. */
  emptySeats: z.array(z.string()).optional(),
});
export type CouncilYear = z.infer<typeof councilYearSchema>;

/** GET /api/v1/shared/bulletin/council — the council, and what the reader may do with it. */
export const studentCouncilViewSchema = z.object({
  council: z
    .object({
      id: z.string(),
      name: z.string(),
      members: z.array(z.object({ membershipId: z.string(), name: z.string(), role: z.string(), className: z.string().nullable(), /** Never the seat drawn by lot: it would say that its student is of a reserved group. */ seat: z.string().optional() })),
      /** Members who have no account here. */
      others: z.array(z.object({ name: z.string(), role: z.string() })).optional(),
      termFrom: dateKey.optional(),
      termTo: dateKey.optional(),
    })
    .nullable(),
  /** A member of the council, or the office. */
  canPost: z.boolean(),
  /** The office: names the council and its members. */
  canKeep: z.boolean(),
  /** After a save: the name of the council without a year that sat until then and, because of the council saved, sits no longer. */
  replaced: z.string().optional(),
});

/** GET /api/v1/office/council — a college's councils of every year, for the office and the principal. */
export const councilRecordSchema = z.object({
  /** The newest year first. */
  years: z.array(councilYearSchema),
  /** The students who sit or sat on the college's other committees. */
  otherBodies: z.array(z.object({ committee: z.string(), kind: z.string(), name: z.string(), from: dateKey.nullable(), to: dateKey.nullable() })),
});
export type CouncilRecord = z.infer<typeof councilRecordSchema>;
export type StudentCouncilView = z.infer<typeof studentCouncilViewSchema>;

const person = { code: z.string().trim().max(40).default(""), /** Of somebody who has no account here, in place of the code. */ name: z.string().trim().max(120).default("") };
const named = (p: { code: string; name: string }) => p.code.length > 0 || p.name.length >= 2;
/**
 * POST /api/v1/office/council — the office names the council and its members by student code, each with a role on it (president, secretary…).
 * A college keeps one council for each year: with `termFrom` and `termTo` and no `councilId` a new year begins and the
 * old council stays; `councilId` with its `version` corrects that one. Without any of the three, the council of today.
 */
export const studentCouncilSaveSchema = z
  .object({
    name: z.string().trim().min(3).max(120),
    members: z.array(z.object({ ...person, role: z.string().trim().max(60).default(""), /** Left out, the seat stays as it was. */ seat: z.enum(COUNCIL_SEATS).nullable().optional() }).refine(named, { path: ["code"], message: "code" })).min(1).max(120),
    councilId: z.string().min(1).max(60).optional(),
    version: z.string().max(64).optional(),
    termFrom: realDateKey.optional(),
    termTo: realDateKey.optional(),
    /** Left out, what is on record stays; null takes it off. Never who voted, nor for whom. */
    election: z
      .object({
        heldOn: realDateKey,
        how: z.enum(COUNCIL_CHOSEN),
        posts: z.array(z.object({ post: z.string().trim().min(1).max(120), candidates: z.array(z.object({ ...person, votes: z.number().int().min(0).max(1_000_000).nullable().default(null), elected: z.boolean().default(false) }).refine(named, { path: ["code"], message: "code" })).min(1).max(60) })).max(60).default([]),
      })
      .nullable()
      .optional(),
  })
  .refine((c) => !c.councilId || c.version !== undefined, { path: ["version"], message: "version" })
  .refine((c) => (c.termFrom === undefined) === (c.termTo === undefined), { path: ["termTo"], message: "order" })
  .refine((c) => !c.termFrom || !c.termTo || c.termTo >= c.termFrom, { path: ["termTo"], message: "refusal.lastBeforeFirst" });
export type StudentCouncilSave = z.infer<typeof studentCouncilSaveSchema>;

/** POST /api/v1/shared/bulletin/council — a notice from the council. `audience` narrows only the office's notice; a student's is for everyone. */
export const studentCouncilNoticeSaveSchema = z.object({
  title: z.string().trim().min(2).max(200),
  body: z.string().trim().max(20_000).default(""),
  audience: audience.default("ALL"),
});
export type StudentCouncilNoticeSave = z.infer<typeof studentCouncilNoticeSaveSchema>;
export const studentCouncilNoticeCreatedSchema = z.object({ postId: z.string(), status: z.enum(["PENDING", "APPROVED"]) });
