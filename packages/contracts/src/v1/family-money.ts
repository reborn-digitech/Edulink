import { z } from "zod";
import { familyFeesSchema, feeDemandRowSchema } from "./fees";

/**
 * family money and time: a guardian choosing an open fee plan for their
 * child, the year's payment calendar, the pupil's own read of their dues
 * (with a way to pay only for a college student of 18), and the fortnight
 * agenda the pupil and the guardian share.
 *
 * EVERY AMOUNT IS INTEGER PAISE; days are YYYY-MM-DD keys in the school's
 * zone; instants are ISO strings.
 */

const id = z.string().min(1).max(64);
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date");
const paise = z.number().int().min(0);
const yearRef = z.object({ id: z.string(), name: z.string() }).nullable();

/* ---------------------------------------------------------------------- */
/* Fee plans a family may choose                                           */
/* ---------------------------------------------------------------------- */

export const familyChildFeesQuerySchema = z.object({ student: id.optional(), childId: id.optional() });

export const familyFeePlanSchema = z.object({
  id: z.string(),
  name: z.string(),
  gradeLevel: z.string().nullable(),
  totalPaise: paise,
  instalments: z.array(z.object({ id: z.string(), label: z.string(), dueDateKey: dateKey, totalPaise: paise })),
});
export const familyFeePlansSchema = z.object({
  student: z.object({ studentMembershipId: z.string(), name: z.string(), gradeLevel: z.string().nullable() }),
  year: yearRef,
  /** The plan the child is on already, if any; while set, nothing can be chosen. */
  current: z.object({ structureId: z.string(), structureName: z.string(), paidPaise: paise }).nullable(),
  /** Whether a choice can be made now: no plan yet and nothing paid this year. */
  canEnrol: z.boolean(),
  plans: z.array(familyFeePlanSchema),
});
export type FamilyFeePlans = z.infer<typeof familyFeePlansSchema>;

export const familyFeeEnrolBodySchema = z.object({ student: id, planId: id });
export const familyFeeEnrolledSchema = z.object({ ok: z.literal(true), structureId: z.string(), demands: z.number().int() });

/* ---------------------------------------------------------------------- */
/* The payment calendar                                                    */
/* ---------------------------------------------------------------------- */

export const familyFeeCalendarKindSchema = z.enum(["INSTALMENT", "DUE", "REMINDER"]);
export const familyFeeCalendarRowSchema = z.object({
  date: dateKey,
  title: z.string(),
  amount: paise,
  /** UPCOMING | DUE_SOON | OVERDUE | PAID | PART | WAIVED | CARRIED */
  status: z.string(),
  kind: familyFeeCalendarKindSchema,
  /** The demand this row is about, when it has one. */
  demandId: z.string().nullable(),
});
export const familyFeeCalendarSchema = z.object({
  student: z.object({ studentMembershipId: z.string(), name: z.string() }),
  year: yearRef,
  todayKey: dateKey,
  rows: z.array(familyFeeCalendarRowSchema),
  /** The year's instalments and other dues, each once; the reminder rows repeat a due's amount and are not counted (18 Oct 2026). Absent from a server before then. */
  totalPaise: paise.optional(),
});
export type FamilyFeeCalendar = z.infer<typeof familyFeeCalendarSchema>;

/* ---------------------------------------------------------------------- */
/* The pupil's own read                                                    */
/* ---------------------------------------------------------------------- */

const familyChildFees = familyFeesSchema.shape.child.unwrap().shape;

export const pupilFeesSchema = z.object({
  /** Whether this pupil may see their fees at all: the school has set an age and the pupil is at or past it, or they are 18 at a college. */
  allowed: z.boolean(),
  /** The age the school set, or null when pupils see nothing. */
  fromAge: z.number().int().nullable(),
  /** When not allowed: the pupil has no date of birth on file, or is under the age. */
  reason: z.enum(["OFF", "NO_BIRTHDATE", "UNDER_AGE"]).nullable(),
  schoolName: z.string(),
  year: yearRef,
  todayKey: dateKey,
  demands: z.array(feeDemandRowSchema),
  totals: z.object({ outstandingPaise: paise, overduePaise: paise, paidPaise: paise }),
  nextDue: z.object({ label: z.string(), dueDateKey: dateKey, amountPaise: paise }).nullable(),
  /** The student is at a college, where they see and pay their own fees from 18. Absent at a school. */
  college: z.boolean().optional(),
  /** There only for a student who may pay their own fees: what the pay doors take, the ways the college is paid, and the payments so far. */
  pay: z.object({ studentMembershipId: z.string(), options: familyChildFees.options, payments: familyChildFees.payments }).optional(),
});
export type PupilFees = z.infer<typeof pupilFeesSchema>;

export const feePupilViewAgeSchema = z.object({ pupilFeeViewAge: z.number().int().min(5).max(25).nullable() });
export const feeStructureSelfEnrolBodySchema = z.object({ open: z.boolean() });

/* ---------------------------------------------------------------------- */
/* The fortnight agenda                                                    */
/* ---------------------------------------------------------------------- */

export const familyAgendaQuerySchema = z.object({ student: id.optional(), childId: id.optional(), days: z.coerce.number().int().min(1).max(60).optional() });
export const familyAgendaKindSchema = z.enum(["EXAM", "WORK", "SESSION", "MEETING", "CLOSURE", "EVENT", "FEE", "COMPETITION"]);
/**
 * What the viewer may do about a COMPETITION row (decision 0007, 6 Nov 2026): OPEN (an Enrol button: the pupil
 * enrols themself, the guardian enrols the agenda's child), ENROLLED, CONSENT_WAITING (the pupil asked and a guardian
 * has not said yes), CLOSED (enrolment off, closed, or not for the pupil's class).
 */
export const familyAgendaEnrolSchema = z.enum(["OPEN", "ENROLLED", "CONSENT_WAITING", "CLOSED"]);
export const familyAgendaCompetitionSchema = z.object({
  competitionId: z.string(),
  enrol: familyAgendaEnrolSchema,
  /** The pupil's entry when there is one. */
  entryId: z.string().nullable(),
});
export const familyAgendaRowSchema = z.object({
  id: z.string(),
  kind: familyAgendaKindSchema,
  dateKey: dateKey,
  /** The instant it starts, when it has a time; a due date at the day's end has one too. */
  at: z.string().datetime().nullable(),
  /** The last day, for a closure that spans several. */
  endDateKey: dateKey.nullable(),
  title: z.string(),
  detail: z.string().nullable(),
  amountPaise: paise.nullable(),
  /** The web page the row opens — the role's own path; the phone maps it to a screen. */
  href: z.string(),
  /** A COMPETITION row's competition and whether the viewer may enrol; absent on every other kind and on an older server. */
  competition: familyAgendaCompetitionSchema.nullable().optional(),
});
export const familyAgendaSchema = z.object({
  children: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), schoolName: z.string(), leftAt: z.string().nullable() })),
  student: z.object({ studentMembershipId: z.string(), name: z.string(), schoolName: z.string() }),
  fromKey: dateKey,
  toKey: dateKey,
  days: z.number().int(),
  timeZone: z.string(),
  /** True for a guardian reading an adult at a college: only what the student shares is in the rows. Absent otherwise and on an older server. */
  sharedOnly: z.boolean().optional(),
  rows: z.array(familyAgendaRowSchema),
});
export type FamilyAgenda = z.infer<typeof familyAgendaSchema>;
export type FamilyAgendaRow = z.infer<typeof familyAgendaRowSchema>;
