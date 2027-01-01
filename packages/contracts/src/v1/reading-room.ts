import { z } from "zod";

/**
 * THE READING-ROOM REGISTER (risks batch 5A, 5 October 2026; module LIBRARY).
 * The desk (the librarian or the office) signs a reader — a student or a
 * member of staff — in and out by their library card, student code or chosen
 * membership; one open visit per person. The day report is the librarian's:
 * every visit of a day with its times, who is still inside, readers by kind,
 * the average stay and the busiest hour. The head reads it.
 */
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoDate = z.string().datetime();
const count = z.number().int();

/** POST /api/v1/library/reading-room — sign a reader in or out. Exactly one of `membershipId` and `code`. */
export const readingRoomScanSchema = z
  .object({
    action: z.enum(["IN", "OUT"]),
    membershipId: z.string().min(1).max(40).optional(),
    /** A library card number (L00001) or a student code. */
    code: z.string().trim().min(1).max(40).optional(),
    /** With OUT at a college: the earlier day whose forgotten visit is closed, and the time the reader left it, on the school's clock (EXTRA-C07). */
    day: dateKey.optional(),
    outTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "time").optional(),
  })
  .refine((v) => Boolean(v.day) === Boolean(v.outTime) && (v.action === "OUT" || !v.outTime), { message: "day and outTime, with OUT", path: ["outTime"] })
  .refine((v) => Boolean(v.membershipId) !== Boolean(v.code), { message: "membershipId or code", path: ["code"] });
export type ReadingRoomScan = z.infer<typeof readingRoomScanSchema>;

export const readingRoomVisitSchema = z.object({
  id: z.string(),
  membershipId: z.string(),
  name: z.string(),
  /** STUDENT or STAFF. */
  kind: z.enum(["STUDENT", "STAFF"]),
  className: z.string().nullable(),
  dayKey: dateKey,
  inAt: isoDate,
  outAt: isoDate.nullable(),
  /** Minutes inside, to now for an open visit. */
  minutes: count,
});
export type ReadingRoomVisitView = z.infer<typeof readingRoomVisitSchema>;

/** What a scan did: `changed` false when the reader was already in (IN) — the open visit is answered as it stands. */
export const readingRoomScannedSchema = z.object({ visit: readingRoomVisitSchema, changed: z.boolean(),
  /** IN at a college: the latest earlier day on which this reader was never signed out, for the desk to close (EXTRA-C07); left out when there is none. */
  earlierOpenDay: dateKey.optional() });

/** GET /api/v1/library/reading-room?day= — the day report (today when omitted). */
export const readingRoomQuerySchema = z.object({ day: dateKey.optional() });
export const readingRoomDaySchema = z.object({
  dayKey: dateKey,
  today: z.boolean(),
  visits: z.array(readingRoomVisitSchema),
  /** Readers inside now (today), or never signed out (a past day). */
  inside: count,
  readers: count,
  students: count,
  staff: count,
  averageMinutes: count.nullable(),
  /** The hour (0–23, the school's clock) in which most readers came in; null on a day with none. */
  busiestHour: count.nullable(),
  canRecord: z.boolean(),
  /** An earlier day at a college: a visit never signed out is closed with the time the reader left (EXTRA-C07). */
  askOutTime: z.boolean().optional(),
});
export type ReadingRoomDay = z.infer<typeof readingRoomDaySchema>;

/** GET /api/v1/library/reading-room/year?year=2026-27 — a college's year in the reading room: counts, no names. */
export const readingRoomYearQuerySchema = z.object({ year: z.string().regex(/^\d{4}-\d{2}$/).optional() });
const useOf = { visits: count, /** Days with a visit on the register. */ days: count, /** Different readers on such a day, on average; null with no day. */ readersADay: z.number().nullable() };
export const readingRoomYearSchema = z.object({
  academicYear: z.string(),
  ...useOf,
  studentVisits: count,
  staffVisits: count,
  /** The day of the first visit ever recorded: nothing before it is known. Null while there is none. */
  recordedFrom: dateKey.nullable(),
  /** Students on the rolls and full-time teachers of the year, and the readers a day as a share of them, in percent; null where a number is not known. */
  students: count.nullable(),
  teachers: count.nullable(),
  percentADay: z.number().nullable(),
  months: z.array(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), ...useOf, studentVisits: count, staffVisits: count })),
});
export type ReadingRoomYear = z.infer<typeof readingRoomYearSchema>;
export const readingRoomYearExportQuerySchema = readingRoomYearQuerySchema.extend({ format: z.enum(["csv", "xlsx"]).default("csv") });
