import { z } from "zod";
import { realDateKey } from "./calendar-keys";
import type { StreamCode } from "./streams";

/**
 * THE COLLEGE'S PLAN, WHAT ITS AUDITS FOUND, AND TWO YEARLY REPORTS (29 December 2026): the development plan with its
 * goals, an audit's or a review's findings each followed until closed, the Development Committee's report of a year to
 * 30 June, and the annual report put together from the departments' parts and the year's figures. The office and the
 * quality desk write, the principal reads, a head writes the own department's part, and whoever is named on a goal or a
 * finding says what was done about it.
 */
const id = z.string().min(8).max(64);
const YEAR = { least: 2000, most: 2100 } as const;
const year = z.number().int().min(YEAR.least).max(YEAR.most);
const version = z.string().max(64);
const yearAsked = z.coerce.number().int().min(YEAR.least).max(YEAR.most).optional();

/** FilingWorksheet kinds, a row a year; like TEACHERS_COUNTED they stay out of the councils' WORKSHEET_KINDS. */
export const DEVELOPMENT_PLAN_KIND = "DEVELOPMENT_PLAN";
export const COMMITTEE_REPORT_KIND = "COMMITTEE_REPORT";
/** The college's row, and one for each department that has written. */
export const ANNUAL_REPORT_KIND = "ANNUAL_REPORT";

export const QUALITY_ACTION_SOURCES = ["GOAL", "AUDIT", "REVIEW"] as const;
export type QualityActionSource = (typeof QUALITY_ACTION_SOURCES)[number];
/** The audits of the activity register, which NAAC counts. */
export const AUDIT_KINDS = ["AUDIT_ACADEMIC", "AUDIT_GREEN", "AUDIT_ENERGY", "AUDIT_GENDER"] as const;
/**
 * The quality cell's own look at teaching and results. A row of the same register, whose kind is not among
 * ACTIVITY_KINDS: no council counts it as an activity, and a phone installed before it would refuse the register's list.
 */
export const QUALITY_REVIEW_KIND = "QUALITY_REVIEW";
export const REVIEWED_KINDS = [...AUDIT_KINDS, QUALITY_REVIEW_KIND] as const;
export type ReviewedKind = (typeof REVIEWED_KINDS)[number];
export const isReviewedKind = (kind: string): kind is ReviewedKind => (REVIEWED_KINDS as readonly string[]).includes(kind);
export const sourceOfKind = (kind: string): QualityActionSource => (kind === QUALITY_REVIEW_KIND ? "REVIEW" : "AUDIT");

/** The days before the last day of a goal or a finding on which the person named is told, once each, and on the day after; the office and the quality desk from the second of them. */
export const QUALITY_ACTION_REMINDER_DAYS = [30, 7, 1] as const;
export const QUALITY_ACTION_DESK_FROM_DAYS = 7;
/** Heads whose part is not sent are told so many days before the day asked for, and on the day after. */
export const ANNUAL_PART_REMINDER_DAYS = [7, 1] as const;

/* The development plan --------------------------------------------------------- */

/** As many years as a plan may hold: each is a box for every goal. */
export const PLAN_YEARS_MOST = 15;
export const developmentPlanSaveSchema = z
  .object({
    /** The first calendar year of its first academic year; it names the plan. */
    year,
    toYear: year,
    vision: z.string().trim().max(2000).default(""),
    mission: z.string().trim().max(4000).default(""),
    approvedOn: realDateKey.nullable().default(null),
    /** Left out for a plan that is new. */
    version: version.optional(),
  })
  .refine((p) => p.toYear >= p.year && p.toYear < p.year + PLAN_YEARS_MOST, { path: ["toYear"], message: "qualityPlan.refusePlanYears" });
export type DevelopmentPlanSave = z.infer<typeof developmentPlanSaveSchema>;

const amount = z.number().finite().min(-1_000_000_000).max(1_000_000_000);
export const goalTargetsSchema = z.object({
  /** What is counted: "%", "students", "papers a year". */
  unit: z.string().trim().max(60),
  start: z.object({ year, value: amount }).nullable(),
  years: z.array(z.object({ year, target: amount, reached: amount.nullable().default(null) })).max(PLAN_YEARS_MOST),
});
export type GoalTargets = z.infer<typeof goalTargetsSchema>;

/** A goal (no `activityId`), or a finding of the audit or the review named. */
export const qualityActionSaveSchema = z.object({
  id: id.optional(),
  version: version.optional(),
  activityId: id.nullable().default(null),
  /** The development plan a goal belongs to, by its first year; null: the quality cell's own target. */
  year: year.nullable().default(null),
  departmentId: id.nullable().default(null),
  title: z.string().trim().min(3).max(500),
  targets: goalTargetsSchema.refine((t) => new Set(t.years.map((y) => y.year)).size === t.years.length, { path: ["years"], message: "years" }).nullable().default(null),
  ownerMembershipId: id.nullable().default(null),
  dueOn: realDateKey.nullable().default(null),
});
export type QualityActionSave = z.infer<typeof qualityActionSaveSchema>;

/** What was done, by the desk: with a day it is closed on it, without one it is left open or opened again. */
export const qualityActionDoneSchema = z.object({
  action: z.string().trim().max(4000),
  closedOn: realDateKey.nullable(),
  fileId: z.string().min(1).max(200).nullable().optional(),
  version,
});
export type QualityActionDone = z.infer<typeof qualityActionDoneSchema>;

/** What was done, by the person named. The desk closes it. */
export const myActionReportSchema = z.object({
  action: z.string().trim().min(2).max(4000),
  /** The words as the person had them before them. */
  lastAction: z.string().max(4000),
  fileId: z.string().min(1).max(200).nullable().optional(),
});
export type MyActionReport = z.infer<typeof myActionReportSchema>;

/* An audit or a review ---------------------------------------------------------- */

/** Kept in the activity's detail under `audit`; the register's own form neither shows nor empties it. */
export const auditDetailSchema = z.object({
  from: realDateKey.optional(),
  to: realDateKey.optional(),
  auditors: z.array(z.string().trim().min(2).max(160)).max(20).optional(),
  grade: z.string().trim().max(60).optional(),
  /** The criteria or the departments it looked at. */
  covers: z.string().trim().max(2000).optional(),
});
export type AuditDetail = z.infer<typeof auditDetailSchema>;

export const auditSaveSchema = z
  .object({
    id: id.optional(),
    version: version.optional(),
    /** Stays as it was made where `id` is sent. */
    kind: z.enum(REVIEWED_KINDS),
    title: z.string().trim().min(3).max(300),
    at: realDateKey,
    departmentId: id.nullable().default(null),
    audit: auditDetailSchema.default({}),
    /** Left out: the paper stays as it is. */
    fileId: z.string().min(1).max(200).nullable().optional(),
  })
  .refine((a) => !a.audit.from || !a.audit.to || a.audit.from <= a.audit.to, { path: ["audit", "to"], message: "refusal.lastBeforeFirst" });
export type AuditSave = z.infer<typeof auditSaveSchema>;

/* What goes out ------------------------------------------------------------------ */

export const qualityActionSchema = z.object({
  id: z.string(),
  source: z.string(),
  activityId: z.string().nullable(),
  /** The audit's or the review's name; null for a goal, and for a finding whose audit is no longer on the register. */
  of: z.string().nullable(),
  year: z.number().int().nullable(),
  departmentId: z.string().nullable(),
  departmentName: z.string().nullable(),
  title: z.string(),
  targets: goalTargetsSchema.nullable(),
  ownerMembershipId: z.string().nullable(),
  ownerName: z.string().nullable(),
  ownerGone: z.boolean(),
  dueOn: z.string().nullable(),
  /** Below nought once it is past; null with no day, and once it is closed. */
  daysLeft: z.number().int().nullable(),
  action: z.string(),
  fileId: z.string().nullable(),
  closedOn: z.string().nullable(),
  version: z.string(),
});
export type QualityActionView = z.infer<typeof qualityActionSchema>;

export const developmentPlanSchema = z.object({ year: z.number().int(), toYear: z.number().int(), vision: z.string(), mission: z.string(), approvedOn: z.string().nullable(), version: z.string(), goals: z.array(qualityActionSchema) });
export type DevelopmentPlan = z.infer<typeof developmentPlanSchema>;
export const reviewedSchema = z.object({
  id: z.string(),
  kind: z.string(),
  title: z.string(),
  at: z.string(),
  departmentId: z.string().nullable(),
  departmentName: z.string().nullable(),
  audit: auditDetailSchema,
  fileId: z.string().nullable(),
  version: z.string(),
  /** A yearly report or a self-study that counts it is with the principal, signed or filed: it stays as it is, and its findings are still worked on. */
  closedBy: z.string().nullable(),
  closedAs: z.string().nullable(),
  findings: z.array(qualityActionSchema),
});
export type Reviewed = z.infer<typeof reviewedSchema>;

const departments = z.array(z.object({ id: z.string(), name: z.string() }));
export const qualityPlanQuerySchema = z.object({ year: yearAsked });
export const qualityPlanSchema = z.object({
  canWrite: z.boolean(),
  /** The plans on record by their first year, the newest first; the one asked for, or the newest, is `plan`. */
  plans: z.array(z.object({ year: z.number().int(), toYear: z.number().int() })),
  plan: developmentPlanSchema.nullable(),
  /** The quality cell's own targets, of no plan. */
  targets: z.array(qualityActionSchema),
  reviews: z.array(reviewedSchema),
  /** Findings whose audit was taken off the register. */
  loose: z.array(qualityActionSchema),
  departments,
  people: z.array(z.object({ membershipId: z.string(), name: z.string(), role: z.string() })),
  /** The academic year that runs, by its first calendar year. */
  thisYear: z.number().int(),
});
export type QualityPlan = z.infer<typeof qualityPlanSchema>;

/** The goals and the findings that name the reader: those open, and those closed in the last thirty days. */
export const myActionSchema = qualityActionSchema.pick({ id: true, source: true, of: true, title: true, targets: true, dueOn: true, daysLeft: true, action: true, fileId: true, closedOn: true });
export const myActionsSchema = z.object({ items: z.array(myActionSchema) });
export type MyActions = z.infer<typeof myActionsSchema>;

/* The Development Committee's yearly report --------------------------------------- */

/** Section 97 of the Maharashtra Public Universities Act, 2016 (as amended to 2 April 2025). */
export const COMMITTEE_ACT = {
  source: "https://dhepune.gov.in/wp-content/uploads/1964/11/HTED-Act-241015-MPU-WA.pdf",
  leastMeetings: 4,
  /** The report's year ends on this day. The Act names no last day for sending it. */
  yearEnds: "06-30",
} as const;
/** The days before 30 June on which the office, the principal and the coordinator are told; the first only where a meeting is still missing. */
export const COMMITTEE_REPORT_REMINDER_DAYS = [90, 30] as const;
/** The Act leaves the colleges of agricultural and medical universities out: one that teaches nothing else is not under it. */
const OUTSIDE_THE_ACT: readonly StreamCode[] = ["AGRICULTURE", "HEALTH_SCIENCES"];
export const underCommitteeAct = (state: string | null | undefined, streams: readonly StreamCode[]): boolean => state?.trim().toLowerCase() === "maharashtra" && (streams.length === 0 || streams.some((s) => !OUTSIDE_THE_ACT.includes(s)));

/** What the Act gives the committee to do, as the report's headings. */
export const COMMITTEE_REPORT_HEADINGS = ["PLAN", "BUDGET", "CALENDAR", "OTHER"] as const;
export type CommitteeReportHeading = (typeof COMMITTEE_REPORT_HEADINGS)[number];
export const developmentReportSaveSchema = z.object({
  /** 2026: 1 July 2026 to 30 June 2027. */
  year,
  text: z.record(z.enum(COMMITTEE_REPORT_HEADINGS), z.string().trim().max(6000)),
  sentOn: realDateKey.nullable().default(null),
  version,
});
export type DevelopmentReportSave = z.infer<typeof developmentReportSaveSchema>;
export const developmentReportSchema = z.object({
  canWrite: z.boolean(),
  /** Whether the Act asks this college for it; null while its State is not in its address. */
  asked: z.boolean().nullable(),
  year: z.number().int(),
  from: z.string(),
  to: z.string(),
  /** The year has ended, so the report may be marked sent. */
  over: z.boolean(),
  /** Whether a Development Committee is on the committees' page at all. */
  committee: z.boolean(),
  /** The days it met in the year, as the committees' page has them; a meeting only called, or called off, is not among them. */
  meetings: z.array(z.string()),
  leastMeetings: z.number().int(),
  /** The development plan that holds the year, with how many of its goals are closed. */
  plan: z.object({ year: z.number().int(), toYear: z.number().int(), approvedOn: z.string().nullable(), goals: z.number().int(), closed: z.number().int() }).nullable(),
  text: z.record(z.enum(COMMITTEE_REPORT_HEADINGS), z.string()),
  sentOn: z.string().nullable(),
  version: z.string(),
  source: z.string(),
});
export type DevelopmentReportView = z.infer<typeof developmentReportSchema>;

/* The annual report ----------------------------------------------------------------- */

export const annualReportSaveSchema = z.object({
  /** The first calendar year of the academic year. */
  year,
  partsDueOn: realDateKey.nullable().default(null),
  foreword: z.string().trim().max(8000).default(""),
  version,
});
export type AnnualReportSave = z.infer<typeof annualReportSaveSchema>;
export const annualReportCloseSchema = z.object({ year, closed: z.boolean() });
export const annualPartSaveSchema = z
  .object({
    year,
    departmentId: id,
    text: z.string().trim().max(12_000),
    /** Sent to the quality desk; without it the words are kept as a draft, and a part sent before is taken back. */
    send: z.boolean().default(false),
    version,
  })
  .refine((p) => !p.send || p.text.length > 0, { path: ["text"], message: "qualityPlan.refusePartEmpty" });
export type AnnualPartSave = z.infer<typeof annualPartSaveSchema>;

export const annualPartSchema = z.object({
  departmentId: z.string(),
  departmentName: z.string(),
  headName: z.string().nullable(),
  /** Of a part not sent only its writer reads the words: the head, or the desk where the department has none. */
  text: z.string(),
  /** The reader may write it. */
  canWrite: z.boolean(),
  started: z.boolean(),
  sentOn: z.string().nullable(),
  byName: z.string().nullable(),
  version: z.string(),
});
export type AnnualPart = z.infer<typeof annualPartSchema>;
export const annualReportQuerySchema = z.object({ year: yearAsked });
const annualRow = { year: z.number().int(), years: z.array(z.number().int()), partsDueOn: z.string().nullable(), closedOn: z.string().nullable() };
export const annualReportSchema = z.object({
  canWrite: z.boolean(),
  ...annualRow,
  foreword: z.string(),
  version: z.string(),
  parts: z.array(annualPartSchema),
  /** The year's figures by headings, in the reader's language, as the printed report has them. */
  figures: z.array(z.object({ heading: z.string(), rows: z.array(z.object({ label: z.string(), value: z.string() })), notes: z.array(z.string()) })),
});
export type AnnualReport = z.infer<typeof annualReportSchema>;
/** For a head: the own departments' parts, and the goals and the findings of those departments, to read. */
export const departmentReportSchema = z.object({ ...annualRow, parts: z.array(annualPartSchema), actions: z.array(qualityActionSchema) });
export type DepartmentReport = z.infer<typeof departmentReportSchema>;
