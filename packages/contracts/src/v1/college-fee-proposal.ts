import { z } from "zod";
import { realDateKey } from "./calendar-keys";
import { ACCOUNT_HEADS, ADMISSION_QUOTAS, type AccountHead } from "./college-office";

/**
 * THE YEARLY FEE PROPOSAL TO THE STATE'S FEE AUTHORITY (MONEY-11, 24 December 2026): what the proposal for one session
 * holds and what came of it. Prepared and followed here, sent through the authority's own portal. The authority's format
 * was not checked with a file of its own, so the cost sheet is a working sheet and not the form.
 */

/** What the authority asks for by itself and the year's accounts by head do not show apart; no sum adds them to the heads. */
export const FEE_PROPOSAL_EXTRAS = ["GRATUITY", "ARREARS", "AFFILIATION_FEES", "EXAM_FEES", "INSURANCE", "RENT_PAID", "WATER", "RELATED_PARTIES", "DEPRECIATION"] as const;
export type FeeProposalLine = AccountHead | (typeof FEE_PROPOSAL_EXTRAS)[number];
export const FEE_PROPOSAL_LINES: readonly FeeProposalLine[] = [...ACCOUNT_HEADS.map((h) => h.code), ...FEE_PROPOSAL_EXTRAS];
export const feeProposalLineSchema = z.enum(FEE_PROPOSAL_LINES as readonly [FeeProposalLine, ...FeeProposalLine[]]);

/** How the students counted in the proposal were admitted; the last is for those whose record does not say. */
export const FEE_PROPOSAL_ADMISSIONS = [...ADMISSION_QUOTAS, "NOT_RECORDED"] as const;
export type FeeProposalAdmission = (typeof FEE_PROPOSAL_ADMISSIONS)[number];
/** The sessions of student numbers a proposal carries: the six before its own. */
export const FEE_PROPOSAL_STUDENT_YEARS = 6;
/** Missed sessions in a row from which the last approved fee is cut, and the share of it that is cut (section 14 of the Act of 2015 as amended in 2026). */
export const FEE_CUT_AFTER_MISSED = 2;
export const FEE_CUT_PERCENT = 20;
/** Days for the authority's decision, counted here from the day of sending, and for a review, counted from the day on the final order (the same section). */
export const FEE_DECISION_DAYS = 120;
export const FEE_REVIEW_DAYS = 15;

export const FEE_PROPOSAL_STAGES = ["NOT_STARTED", "OPEN", "LATE", "MISSED", "SENT", "INTERIM", "FINAL"] as const;
export type FeeProposalStage = (typeof FEE_PROPOSAL_STAGES)[number];

const paise = z.number().int();
const OVER = "too large";
/** Up to Rs 1,000 crore a line, and Rs 1 crore for one student's year. */
const linePaise = z.number().int().min(0).max(1_000_000_000_000, OVER);
const feePaise = z.number().int().min(0).max(1_000_000_000, OVER);
const session = z.number().int().min(2000).max(2100);
const id = z.string().min(1).max(80);
const nullableDay = z.string().nullable();
const version = z.string().max(64);

export const feeProposalQuerySchema = z.object({ /** The calendar year in which the session begins; without one, the session whose proposal is due next. */ year: z.coerce.number().int().min(2000).max(2100).optional() });

const amounts = { askedPaise: feePaise.nullable().default(null), interimPaise: feePaise.nullable().default(null), finalPaise: feePaise.nullable().default(null) };
export const feeProposalSchema = z.object({
  /** The calendar year in which the session begins. */
  year: z.number().int(),
  years: z.array(z.object({ year: z.number().int(), stage: z.enum(FEE_PROPOSAL_STAGES) })),
  stage: z.enum(FEE_PROPOSAL_STAGES),
  /** The college's State as its address gives it; null: not typed yet. */
  state: z.string().nullable(),
  /** Whether Maharashtra's fees Act binds the college, as far as its record says; without it the proposal is followed and no date is worked out. */
  bound: z.boolean(),
  sentOn: nullableDay,
  applicationNumber: z.string().nullable(),
  lateCause: z.string().nullable(),
  interimOrderOn: nullableDay,
  finalOrderOn: nullableDay,
  reviewAskedOn: nullableDay,
  interimFileId: z.string().nullable(),
  orderFileId: z.string().nullable(),
  /** The last day, the last day with good cause and costs, the day the decision is due and the last day to ask for a review. */
  dates: z.object({ dueOn: z.string(), lateOn: z.string(), decisionBy: nullableDay, reviewBy: nullableDay }).nullable(),
  /** The sessions missed in a row up to this one, the latest first: only those whose record stands here with no day of sending. */
  missed: z.array(z.number().int()),
  /** What the last approved fee falls to, once enough sessions in a row are missed. */
  cut: z.array(z.object({ programmeName: z.string(), yearOfStudy: z.number().int().nullable(), session: z.number().int(), approvedPaise: paise, afterPaise: paise })),
  /** The April of the financial year whose audited accounts go with the proposal. */
  accountYear: z.number().int(),
  accountAuditedOn: nullableDay,
  /** `accountPaise`: what the year's accounts by head hold for the line today; null where they hold nothing. */
  lines: z.array(z.object({ code: feeProposalLineSchema, side: z.enum(["INCOME", "SPENDING", "APART"]), paise: paise.nullable(), from: z.enum(["YEAR_ACCOUNT", "TYPED"]).nullable(), accountPaise: paise.nullable() })),
  /** `yearOfStudy` null: every year of the course. */
  courses: z.array(z.object({ programmeId: z.string(), programmeName: z.string(), yearOfStudy: z.number().int().nullable(), askedPaise: paise.nullable(), interimPaise: paise.nullable(), finalPaise: paise.nullable() })),
  /** The courses a row may name. A closed one is `open` false: it keeps what is on record and takes no new row. */
  programmes: z.array(z.object({ id: z.string(), name: z.string(), years: z.number().int(), open: z.boolean() })),
  /** Six sessions of students by course and kind of admission; `students` null: not said. `recorded` is what the records here count, and is not part of the proposal until it is taken. */
  students: z.array(z.object({ year: z.number().int(), programmeId: z.string(), programmeName: z.string(), admissionKind: z.enum(FEE_PROPOSAL_ADMISSIONS), students: z.number().int().nullable(), from: z.enum(["RECORDS", "TYPED"]).nullable(), recorded: z.number().int() })),
  /** The session's fee structures the final order speaks of, with the approved amount each holds and would hold. */
  fill: z.array(z.object({ structureId: z.string(), name: z.string(), programmeName: z.string(), yearOfStudy: z.number().int().nullable(), nowPaise: paise.nullable(), willPaise: paise, chargedPaise: paise })),
  canWrite: z.boolean(),
  /** What each form was drawn with. */
  versions: z.object({ sent: z.string(), orders: z.string(), courses: z.string(), lines: z.string(), students: z.string() }),
});
export type FeeProposalView = z.infer<typeof feeProposalSchema>;

/** POST /api/v1/accounts/fee-proposals: one part of a session's proposal at a time, held to the version it was read with. */
export const feeProposalSaveSchema = z.discriminatedUnion("part", [
  z.object({ part: z.literal("START"), year: session }),
  /** Takes off the record of a session that was started by mistake and holds nothing. */
  z.object({ part: z.literal("REMOVE"), year: session }),
  z.object({ part: z.literal("SENT"), year: session, version, sentOn: realDateKey.nullable(), applicationNumber: z.string().trim().max(80).default(""), lateCause: z.string().trim().max(600).default("") }),
  z.object({
    part: z.literal("ORDERS"),
    year: session,
    version,
    interimOrderOn: realDateKey.nullable(),
    finalOrderOn: realDateKey.nullable(),
    reviewAskedOn: realDateKey.nullable(),
    /** The caller's own fresh upload; null takes the paper off, and without it the one there stays. */
    interimFileId: id.nullable().optional(),
    orderFileId: id.nullable().optional(),
  }),
  /** Every row, as they are to stand. */
  z.object({ part: z.literal("COURSES"), year: session, version, courses: z.array(z.object({ programmeId: id, yearOfStudy: z.number().int().min(1).max(10).nullable(), ...amounts })).max(200) }),
  /** Every line that is to stand; `take` fills the lines left out from the year's accounts by head. */
  z.object({ part: z.literal("LINES"), year: session, version, lines: z.record(feeProposalLineSchema, linePaise), take: z.boolean().default(false) }),
  /** One earlier session's numbers, every one that is to stand; `take` fills the courses left empty from the records. */
  z.object({ part: z.literal("STUDENTS"), year: session, version, studentsYear: session, students: z.array(z.object({ programmeId: id, admissionKind: z.enum(FEE_PROPOSAL_ADMISSIONS), students: z.number().int().min(0).max(100_000) })).max(1000), take: z.boolean().default(false) }),
  /** Writes the final order's amounts, day and number on the session's fee structures. */
  z.object({ part: z.literal("FILL"), year: session, version, ordersVersion: version, approvalRef: z.string().trim().min(3).max(120) }),
]);
export type FeeProposalSave = z.infer<typeof feeProposalSaveSchema>;
/** `changed` is the number of things written, 0 where everything stood so already; of a FILL, the structures. `above` are those whose fee is over the order. */
export const feeProposalSavedSchema = z.object({ year: z.number().int(), changed: z.number().int(), above: z.array(z.string()).optional() });
export type FeeProposalSaved = z.infer<typeof feeProposalSavedSchema>;
