import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * WHAT THE TWO COMMITTEES SEND OUT (29 December 2026): the reports on ragging to the university, each week for the first
 * three months and then each month (UGC 2009, reg. 6.4(o)), the year's on ragging and the year's on harassment (Act of
 * 2013, s. 21 and 22), with the day each went out and to whom; and the college's entry on the Government's portal for
 * complaints of harassment. Counts, and never a person or a case. Beside them the freshers' survey on ragging (reg. 6.4(l)).
 */
const id = z.string().min(1).max(64);

export const COMMITTEE_REPORT_KINDS = ["RAGGING_WEEKLY", "RAGGING_MONTHLY", "RAGGING_YEARLY", "ICC_YEARLY"] as const;
export type CommitteeReportKind = (typeof COMMITTEE_REPORT_KINDS)[number];
/** The kind of case whose figures a report gives: whoever reads those reads the report. */
export const REPORT_CASE_KIND: Record<CommitteeReportKind, "RAGGING" | "HARASSMENT"> = { RAGGING_WEEKLY: "RAGGING", RAGGING_MONTHLY: "RAGGING", RAGGING_YEARLY: "RAGGING", ICC_YEARLY: "HARASSMENT" };
const language = z.enum(["en", "hi", "mr"]).optional();

/** The reports already recorded; with `kind` and `from` also the counts of that period, or with `as=pdf` the sheet of them. */
export const committeeReportsQuerySchema = z.object({ kind: z.enum(COMMITTEE_REPORT_KINDS).optional(), from: realDateKey.optional(), as: z.enum(["json", "pdf"]).default("json"), language }).refine((q) => q.as === "json" || (q.kind && q.from), { path: ["from"], message: "committeeReports.refusePeriod" });
/** A count by its code: what it counts, or `action.` and the code of an action ordered. */
const figures = z.array(z.object({ code: z.string(), n: z.number().int() }));
export const committeeReportSchema = z.object({
  id: z.string(),
  kind: z.string(),
  periodFrom: z.string(),
  periodTo: z.string(),
  sentOn: z.string(),
  sentTo: z.string(),
  figures,
  hasPaper: z.boolean(),
  byName: z.string(),
  /** Sent back as `seen` with a correction. */
  version: z.string(),
});
export type CommitteeReportView = z.infer<typeof committeeReportSchema>;
export const committeeReportsSchema = z.object({
  /** The kinds the reader reads and records. */
  kinds: z.array(z.string()),
  /** The latest hundred. */
  items: z.array(committeeReportSchema),
  total: z.number().int(),
  /** The period asked for, counted up to `asOf`. */
  draft: z.object({ kind: z.string(), periodFrom: z.string(), periodTo: z.string(), asOf: z.string(), figures, /** Recorded as sent already. */ sent: z.boolean() }).nullable(),
});
export type CommitteeReports = z.infer<typeof committeeReportsSchema>;
/** `periodFrom` is the first day of the week or the month, or any day of the year; the last day follows from the kind. With `seen` it corrects the report recorded for that period. */
export const committeeReportSaveSchema = z.object({
  kind: z.enum(COMMITTEE_REPORT_KINDS),
  periodFrom: realDateKey,
  sentOn: realDateKey,
  sentTo: z.string().trim().min(2).max(200),
  /** A file the caller has just uploaded; null takes the paper off, and left out the paper stays. */
  fileId: z.string().max(200).nullable().optional(),
  seen: z.string().max(64).optional(),
});
export type CommitteeReportSave = z.infer<typeof committeeReportSaveSchema>;

/** The internal committee's entry on the Government's portal (SHe-Box). Never a complaint. */
export const portalEntrySchema = z.object({
  registeredOn: z.string().nullable(),
  /** Who looks after the entry; `officerMembershipId` where it is a colleague, and `officerLeft` once they have left. */
  officerName: z.string(),
  officerMembershipId: z.string().nullable(),
  officerLeft: z.boolean(),
  updatedOn: z.string().nullable(),
  /** The latest day on which a member came or went after `updatedOn`: the portal still names the old committee. */
  membersChangedOn: z.string().nullable(),
  version: z.string(),
});
export type PortalEntry = z.infer<typeof portalEntrySchema>;
export const portalEntrySaveSchema = z.object({ registeredOn: realDateKey.nullable(), officerMembershipId: id.nullable().default(null), officerName: z.string().trim().max(120).default(""), updatedOn: realDateKey.nullable(), seen: z.string().max(64) });

/** The survey of the first-years: one each fortnight for three months from the first day. */
export const raggingSurveysOpenSchema = z.object({ firstDay: realDateKey, title: z.string().trim().min(3).max(200) });
export const raggingSurveysSchema = z.object({
  freshers: z.number().int(),
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      opensOn: z.string(),
      closesOn: z.string(),
      status: z.enum(["UPCOMING", "OPEN", "CLOSED"]),
      answers: z.number().int(),
      /** Null until it has closed with five answers or more. Each answer is 4 (fully) to 0 (not at all); `counts` stand in that order. */
      questions: z.array(z.object({ code: z.string(), label: z.string(), mean: z.number().nullable(), counts: z.array(z.number().int()) })).nullable(),
    }),
  ),
  total: z.number().int(),
});
export type RaggingSurveys = z.infer<typeof raggingSurveysSchema>;
export const raggingSurveysOpenedSchema = raggingSurveysSchema.extend({ opened: z.number().int() });
/** `rest`: every later one of the row as well. */
export const raggingSurveyRemoveSchema = z.object({ rest: z.boolean().default(false) });
