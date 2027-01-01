import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * A COLLEGE'S SAFETY REGISTER (29 December 2026): what happened on the premises and what was done to be ready, with no
 * student in it. A student who is hurt is an incident; ragging and harassment are cases, and neither belongs here.
 * INJURY is a member of staff's or a visitor's. DRILL, TRAINING and RISK_ASSESSMENT are the three things the national
 * survey of colleges asks of a year. Lists and kinds go out as plain text, so that an installed phone reads a later one.
 */
export const SAFETY_EVENT_KINDS = ["FIRE", "THEFT", "DAMAGE", "INJURY", "DRILL", "TRAINING", "RISK_ASSESSMENT", "HOSTEL_CHECK", "OTHER"] as const;
export type SafetyEventKind = (typeof SAFETY_EVENT_KINDS)[number];
/** The kinds that say how many took part, and are over on their own day. */
export const SAFETY_KINDS_WITH_PEOPLE: readonly SafetyEventKind[] = ["DRILL", "TRAINING"];
/** The kinds that ask whether the police were told. */
export const SAFETY_KINDS_WITH_POLICE: readonly SafetyEventKind[] = ["FIRE", "THEFT", "DAMAGE", "INJURY", "OTHER"];
/** What a check of a hostel looks at. */
export const SAFETY_FAULT_ITEMS = ["FAN", "ROOF", "BALCONY", "WINDOW", "STAIR", "OTHER"] as const;
export type SafetyFaultItem = (typeof SAFETY_FAULT_ITEMS)[number];
export const SAFETY_EVENTS_A_PAGE = 50;

const id = z.string().min(1).max(64);
export const safetyFaultSchema = z.object({ item: z.enum(SAFETY_FAULT_ITEMS), where: z.string().trim().min(1).max(120), note: z.string().trim().max(300).default(""), rightOn: realDateKey.nullable().default(null) });
export type SafetyFault = z.infer<typeof safetyFaultSchema>;

/** With `id` and `version`, the correction of an entry. `fileId` left out keeps the paper that is there. */
export const safetyEventSaveSchema = z.object({
  id: id.optional(),
  version: z.string().max(64).optional(),
  kind: z.enum(SAFETY_EVENT_KINDS),
  at: z.string().datetime(),
  place: z.string().trim().max(160).default(""),
  hostelId: id.nullable().default(null),
  what: z.string().trim().min(3).max(2000),
  done: z.string().trim().max(2000).default(""),
  policeToldAt: z.string().datetime().nullable().default(null),
  participants: z.number().int().min(1).max(100_000).nullable().default(null),
  faults: z.array(safetyFaultSchema).max(60).default([]),
  /** The day nothing was left to do. Not asked of a drill, a training or a hostel check, which say it themselves. */
  closedOn: realDateKey.nullable().default(null),
  fileId: id.nullable().optional(),
});
export type SafetyEventSave = z.input<typeof safetyEventSaveSchema>;
export const safetyEventStrikeSchema = z.object({ reason: z.string().trim().min(3).max(300) });

export const safetyEventSchema = z.object({
  id: z.string(),
  kind: z.string(),
  at: z.string().datetime(),
  place: z.string(),
  hostelId: z.string().nullable(),
  hostelName: z.string().nullable(),
  what: z.string(),
  done: z.string(),
  policeToldAt: z.string().datetime().nullable(),
  participants: z.number().int().nullable(),
  faults: z.array(z.object({ item: z.string(), where: z.string(), note: z.string(), rightOn: z.string().nullable() })),
  closedOn: z.string().nullable(),
  hasPaper: z.boolean(),
  byName: z.string(),
  struck: z.object({ at: z.string().datetime(), byName: z.string(), reason: z.string() }).nullable(),
  version: z.string(),
});
export type SafetyEventView = z.infer<typeof safetyEventSchema>;

export const safetyRegisterQuerySchema = z.object({
  /** The academic year by its first calendar year; left out, the one that runs. */
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  kind: z.enum(SAFETY_EVENT_KINDS).optional(),
  /** "1": only what is still to do, of every year. */
  open: z.enum(["1"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
});
export type SafetyRegisterQuery = z.input<typeof safetyRegisterQuerySchema>;
export const safetyRegisterSchema = z.object({
  year: z.number().int(),
  years: z.array(z.number().int()),
  /** The kinds the reader may write; a warden's are always of a hostel. */
  kinds: z.array(z.string()),
  hostels: z.array(z.object({ id: z.string(), name: z.string() })),
  mustNameHostel: z.boolean(),
  items: z.array(safetyEventSchema),
  total: z.number().int(),
  page: z.number().int(),
  /** Of the year, without the entries taken back. `open` is of every year. */
  summary: z.object({ drills: z.number().int(), trainings: z.number().int(), riskAssessments: z.number().int(), open: z.number().int() }),
});
export type SafetyRegister = z.infer<typeof safetyRegisterSchema>;
