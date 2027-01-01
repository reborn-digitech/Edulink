import { z } from "zod";
import { approvalBodySchema } from "./approvals";
import { realDateKey } from "./calendar-keys";
import { councilWindowSchema } from "./council-window";

/**
 * A COLLEGE'S OWN DATES AND ITS COUNCILS' (29 December 2026). A council's window is entered once by the platform's
 * operator from the council's notice and read by every college it is for; whatever else a college must not miss, a date in
 * one letter or a day of its own, it writes here with the person who sees to it. The office and the quality desk write,
 * the principal reads, and whoever is named sees that date and marks it done.
 */
const id = z.string().min(8).max(64);
const day = z.string();

/** The days before a date on which the person named is told, once each, and on the day after. The office and the quality desk hear from the second of them, or from the first where nobody is named. */
export const COLLEGE_DATE_REMINDER_DAYS = [30, 7, 1] as const;
export const COLLEGE_DATE_DESK_FROM_DAYS = 7;

export const collegeDateSaveSchema = z.object({
  id: id.optional(),
  title: z.string().trim().min(3).max(160),
  /** Who asks for it; null: the college itself. */
  body: approvalBodySchema.nullable().default(null),
  dueOn: realDateKey,
  ownerMembershipId: id.nullable().default(null),
  note: z.string().trim().max(1000).default(""),
  /** The date as the person had it before them; asked for where `id` is sent. */
  version: z.string().max(64).optional(),
});
export type CollegeDateSave = z.infer<typeof collegeDateSaveSchema>;
export const collegeDateDoneSchema = z.object({ done: z.boolean() });

export const collegeDateSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string().nullable(),
  dueOn: day,
  /** Below nought once it is past. */
  daysLeft: z.number().int(),
  ownerMembershipId: z.string().nullable(),
  ownerName: z.string().nullable(),
  /** The person named has left the college, or their sign-in is closed. */
  ownerGone: z.boolean(),
  note: z.string(),
  doneOn: day.nullable(),
  version: z.string(),
});
export type CollegeDateView = z.infer<typeof collegeDateSchema>;

export const collegeDatesQuerySchema = z.object({ /** Those marked done as well: without it only the ones of the last twelve months are sent, and `olderDone` counts the rest. */ all: z.enum(["1"]).optional() });
export const collegeDatesSchema = z.object({
  canWrite: z.boolean(),
  councils: z.array(councilWindowSchema),
  /** The councils of the college for which no date is entered. */
  waiting: z.array(z.object({ code: z.string(), label: z.string(), source: z.string() })),
  open: z.array(collegeDateSchema),
  done: z.array(collegeDateSchema),
  olderDone: z.number().int(),
  /** Whom the writer may name; empty for a reader. */
  people: z.array(z.object({ membershipId: z.string(), name: z.string(), role: z.string() })),
});
export type CollegeDates = z.infer<typeof collegeDatesSchema>;

/** The dates that name the reader: those open, and those done in the last thirty days, which may be opened again. */
export const myDatesSchema = z.object({ items: z.array(collegeDateSchema.omit({ ownerMembershipId: true, ownerName: true, ownerGone: true, version: true })) });
export type MyDates = z.infer<typeof myDatesSchema>;
