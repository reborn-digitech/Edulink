import { z } from "zod";
import { realDateKey } from "./calendar-keys";
import { NIRF_CATEGORIES } from "./college";

/**
 * THE APPROVALS REGISTER OF A COLLEGE (24 December 2026): its letters, certificates and applications, the seats a letter
 * gives each course, and the points a council, the university or a visiting team wants answered. The office and the quality
 * coordinator write, the principal reads, and whoever is named on a point sees that point and its letter alone. A school
 * has no register. No student's details and no trustee's name belong here.
 *
 * What stands for a session is worked out from the letters by `approvalStanding`, the one rule that the page, the
 * reminders, AICTE's working sheet, the phone and the public page read. Every answer gives a coded word as a plain
 * string, so that a list which grows does not shut a page on a phone in use; what is sent in is checked by the lists.
 */
const id = z.string().min(8).max(64);
const session = z.number().int().min(1950).max(2100);
const words = (max: number) => z.string().trim().max(max);

/* ---------------------------------------------------------- coded lists */

export const APPROVAL_KINDS = ["COUNCIL_FIRST", "COUNCIL_YEARLY", "STATE_PERMISSION", "AFFILIATION_YEARLY", "AFFILIATION_PERMANENT", "AUTONOMY", "NBA_AWARD", "FIRE_SAFETY", "FIRE_MAINTENANCE", "OCCUPANCY", "STRUCTURAL", "LEASE", "OTHER"] as const;
export const approvalKindSchema = z.enum(APPROVAL_KINDS);
export type ApprovalKind = z.infer<typeof approvalKindSchema>;

/**
 * Who gives it. The councils carry the names a programme's `regulator` has (REGULATORS in ./academics.ts), so that a
 * course finds its own council's letter. A body that takes the place of others is a new word at the end of this list: a
 * Bill to replace the UGC, AICTE and NCTE by one body was before Parliament in December 2026 and was no law.
 */
export const APPROVAL_BODIES = ["AICTE", "UGC", "PCI", "BCI", "NCTE", "COA", "NMC", "ICAR", "DCI", "INC", "STATE", "UNIVERSITY", "NBA", "FIRE_SERVICE", "LOCAL_AUTHORITY", "OTHER"] as const;
export const approvalBodySchema = z.enum(APPROVAL_BODIES);
export type ApprovalBody = z.infer<typeof approvalBodySchema>;

export const APPROVAL_PURPOSES = ["YEARLY", "NEW_COURSE", "MORE_SEATS", "FEWER_SEATS", "CLOSURE", "OTHER"] as const;
export const approvalPurposeSchema = z.enum(APPROVAL_PURPOSES);
export type ApprovalPurpose = z.infer<typeof approvalPurposeSchema>;

/** WITHDRAWN is a wrong entry taken back with its reason, never deleted. */
export const APPROVAL_STATES = ["PLANNED", "APPLIED", "GRANTED", "REFUSED", "WITHDRAWN"] as const;
export const approvalStateSchema = z.enum(APPROVAL_STATES);
export type ApprovalState = z.infer<typeof approvalStateSchema>;

/** The kinds that name courses, and so may carry seats beside each. An NBA award names courses and no number. */
export const APPROVAL_KINDS_WITH_COURSES: readonly ApprovalKind[] = ["COUNCIL_FIRST", "COUNCIL_YEARLY", "STATE_PERMISSION", "AFFILIATION_YEARLY", "AFFILIATION_PERMANENT", "NBA_AWARD"];
/** The kinds whose number limits admission, by the body that gives it: the lowest one governs (lib/approval-seats.ts of the web app). */
export const SEAT_LETTER_KINDS: readonly ApprovalKind[] = ["COUNCIL_FIRST", "COUNCIL_YEARLY", "STATE_PERMISSION", "AFFILIATION_YEARLY", "AFFILIATION_PERMANENT"];

const COUNCILS: readonly ApprovalBody[] = ["AICTE", "UGC", "PCI", "BCI", "NCTE", "COA", "NMC", "ICAR", "DCI", "INC", "OTHER"];
const LOCAL: readonly ApprovalBody[] = ["LOCAL_AUTHORITY", "FIRE_SERVICE", "STATE", "OTHER"];
/** Who can give each kind of paper. A letter put under another body would never be found as the one that stands. */
export const APPROVAL_BODIES_OF: Record<ApprovalKind, readonly ApprovalBody[]> = {
  COUNCIL_FIRST: COUNCILS,
  COUNCIL_YEARLY: COUNCILS,
  STATE_PERMISSION: ["STATE"],
  AFFILIATION_YEARLY: ["UNIVERSITY"],
  AFFILIATION_PERMANENT: ["UNIVERSITY"],
  AUTONOMY: ["UGC", "UNIVERSITY"],
  NBA_AWARD: ["NBA"],
  FIRE_SAFETY: ["FIRE_SERVICE", "LOCAL_AUTHORITY", "OTHER"],
  FIRE_MAINTENANCE: ["FIRE_SERVICE", "LOCAL_AUTHORITY", "OTHER"],
  OCCUPANCY: LOCAL,
  STRUCTURAL: LOCAL,
  LEASE: ["OTHER", "LOCAL_AUTHORITY", "STATE"],
  OTHER: APPROVAL_BODIES,
};
/** The kinds given anew for each session, whose letter must say which sessions it covers. */
export const YEARLY_APPROVAL_KINDS: readonly ApprovalKind[] = ["COUNCIL_YEARLY", "AFFILIATION_YEARLY"];

export const POINT_KINDS = ["CONDITION", "DEFICIENCY", "QUESTION", "SHOW_CAUSE", "SHORTFALL", "INSPECTION"] as const;
export const pointKindSchema = z.enum(POINT_KINDS);
export type PointKind = z.infer<typeof pointKindSchema>;
/** ASKED_AGAIN closes the point and opens the next attempt under it. */
export const POINT_RESULTS = ["ACCEPTED", "ASKED_AGAIN", "DROPPED"] as const;
export const pointResultSchema = z.enum(POINT_RESULTS);
export type PointResult = z.infer<typeof pointResultSchema>;

/* ------------------------------------------------------------ days */

const DAY = 86_400_000;
const dayNumber = (key: string): number => Date.parse(`${key}T00:00:00Z`) / DAY;
const addDays = (key: string, days: number): string => new Date((dayNumber(key) + days) * DAY).toISOString().slice(0, 10);

/** Who is told that a paper runs out, and how many days before; each is told once more on the day after. */
export type ReminderPlan = { daysBefore: readonly number[]; to: readonly ("ADMIN" | "IQAC" | "PRINCIPAL")[] };
const LONG: ReminderPlan = { daysBefore: [365, 180, 60], to: ["ADMIN", "IQAC", "PRINCIPAL"] };
const YEARLY: ReminderPlan = { daysBefore: [180, 60, 14], to: ["ADMIN", "IQAC"] };
export const APPROVAL_REMINDERS: Record<ApprovalKind, ReminderPlan> = {
  COUNCIL_FIRST: YEARLY,
  COUNCIL_YEARLY: YEARLY,
  STATE_PERMISSION: YEARLY,
  AFFILIATION_YEARLY: YEARLY,
  AFFILIATION_PERMANENT: YEARLY,
  // The UGC's regulations of 2023 on autonomous colleges ask for the extension at least three months before the last day, so
  // the college hears nine months ahead, again at six, and at four while there is still time.
  AUTONOMY: { daysBefore: [270, 180, 120], to: ["ADMIN", "IQAC", "PRINCIPAL"] },
  NBA_AWARD: LONG,
  FIRE_SAFETY: YEARLY,
  FIRE_MAINTENANCE: { daysBefore: [30, 7], to: ["ADMIN"] },
  OCCUPANCY: YEARLY,
  STRUCTURAL: LONG,
  LEASE: LONG,
  OTHER: YEARLY,
};
/**
 * What NAAC has said while its new graded scheme is awaited (announcement of 29 June 2024; public notice of 22 April 2026):
 * no application after `applicationsUntil`, no reassessment after `reassessmentUntil`, and a grade that ended after
 * `extendsAfter` stands until at most `months` months after that scheme starts. The one place to change when NAAC writes again.
 */
export const NAAC_NOTICE = { on: "2026-04-22", applicationsUntil: "2024-06-30", reassessmentUntil: "2025-01-31", extendsAfter: "2024-01-27", months: 6 } as const;
/** Whether a grade whose last day, as printed, is over still stands by that notice. */
export const naacExtended = (lastDay: string, today: string): boolean => lastDay < today && lastDay > NAAC_NOTICE.extendsAfter;
/** NAAC's grade stands in the college profile and not in a letter; it is told of like one. */
export const NAAC_GRADE_REMINDERS: ReminderPlan = LONG;
/** The days on which a paper that ends on `endsOn` is told of: a fire certificate to 31 March 2027 on 2 October 2026, 30 January, 17 March and 1 April 2027. */
export const reminderDays = (plan: ReminderPlan, endsOn: string): string[] => [...plan.daysBefore.map((d) => addDays(endsOn, -d)), addDays(endsOn, 1)];

/** A point with a last day: the person named, on these days before it and on the day after; the office too from the second of them. */
export const POINT_REMINDER_DAYS = [7, 3, 1] as const;
export const POINT_OFFICE_FROM_DAYS = 3;

/**
 * A last day the form suggests and the office may change: 15 days for a question of NAAC (asked on 5 January, 20 January),
 * 30 for a notice to show cause (1 February, 3 March; Maharashtra Public Universities Act 2016, s. 120). Null: none was read.
 */
export function suggestedLastDay(kind: PointKind, asker: ApprovalBody | "NAAC" | null, receivedOn: string): string | null {
  if (kind === "SHOW_CAUSE") return addDays(receivedOn, 30);
  if (kind === "QUESTION" && asker === "NAAC") return addDays(receivedOn, 15);
  return null;
}

/**
 * The usual days by which a paper for a session is given, in place of none: AICTE's approval by 30 April and the
 * university's affiliation by 31 May (AICTE's calendar for 2026-27), and in Maharashtra the fire maintenance certificate
 * (Form B) every January and July. Suggestions: the council's notice and the college's letter win.
 */
export function usualDays(kind: ApprovalKind, body: ApprovalBody | null, sessionYear: number, state: string | null): string[] {
  if (kind === "COUNCIL_YEARLY" && body === "AICTE") return [`${sessionYear}-04-30`];
  if (kind === "AFFILIATION_YEARLY") return [`${sessionYear}-05-31`];
  if (kind === "FIRE_MAINTENANCE" && state?.trim().toLowerCase() === "maharashtra") return [`${sessionYear}-07-31`, `${sessionYear + 1}-01-31`];
  return [];
}

/* ------------------------------------------------------ what stands */

/** The columns of a letter that say whether it stands. */
export type ApprovalLetter = {
  id: string;
  kind: string;
  body: string;
  state: string;
  letterDate: string | null;
  fromSession: number | null;
  toSession: number | null;
  validUntil: string | null;
  appliedOn: string | null;
};
/** ENDS_BEFORE: a paper good today whose last day comes before the session begins. */
export const APPROVAL_STANDINGS = ["NOT_ON_FILE", "PLANNED", "APPLIED", "IN_FORCE", "ENDS_BEFORE", "ENDED"] as const;
export type ApprovalStandingCode = (typeof APPROVAL_STANDINGS)[number];
export type ApprovalStanding<L extends ApprovalLetter = ApprovalLetter> = {
  standing: ApprovalStandingCode;
  /** The granted letter that stands, or the last one that has ended; null with none for the session. */
  letter: L | null;
  /** The day the letter ends, or the approval it was given under (outlasts), and the days left to it on `today` (below nought once it is past). */
  endsOn: string | null;
  daysLeft: number | null;
  /** The newest record for the session that is no letter yet: planned, applied for or refused. */
  application: L | null;
  /**
   * The day this session's data went to the body. It is asked of the session itself and not of a letter that merely
   * covers it: an approval for three years leaves the second year still to be applied for.
   */
  appliedOn: string | null;
};

/** Whether a letter speaks of a session: one with no first session speaks of all, one with no last session until it is ended. */
export const letterCovers = (l: Pick<ApprovalLetter, "fromSession" | "toSession">, sessionYear: number): boolean => (l.fromSession === null || l.fromSession <= sessionYear) && (l.toSession === null || l.toSession >= sessionYear);

/**
 * Whether a letter gives the seats of a session. One with no last session goes by its last day: ended by the July after
 * which the session begins, it was the letter of the session before.
 */
export const givesSeatsFor = (l: Pick<ApprovalLetter, "fromSession" | "toSession" | "validUntil">, sessionYear: number): boolean => letterCovers(l, sessionYear) && (l.toSession !== null || l.validUntil === null || l.validUntil >= `${sessionYear}-08-01`);

/** The later letter first: by its date, then by its last day, then by the row. One with no date of its own is the oldest. */
export function newestLetterFirst(a: ApprovalLetter, b: ApprovalLetter): number {
  const by = (x: string, y: string) => (x < y ? 1 : x > y ? -1 : 0);
  return by(a.letterDate ?? "", b.letterDate ?? "") || by(a.validUntil ?? "9999-12-31", b.validUntil ?? "9999-12-31") || by(a.id, b.id);
}

/** The day a session begins, June to May. */
const sessionStart = (sessionYear: number): string => `${sessionYear}-06-01`;
/**
 * Whether a letter with no last day of its own runs on beyond an earlier one that has: until ended, or into a later
 * session. One of the same session, such as a letter for fewer seats, leaves the approval's last day as it was.
 */
export function outlasts(later: Pick<ApprovalLetter, "toSession">, earlier: Pick<ApprovalLetter, "toSession" | "validUntil">): boolean {
  if (later.toSession === null) return true;
  return later.toSession > (earlier.toSession ?? Number(earlier.validUntil!.slice(0, 4)) - (earlier.validUntil!.slice(5) < "06-01" ? 1 : 0));
}

/**
 * WHAT STANDS of one kind of paper for one session, from all the college's letters. `body` null takes any body's.
 * A letter in force wins; then an application under way; then a letter that has ended by its day, or that ends before a
 * session still to begin; then an application only planned. A letter whose sessions do not reach this one says nothing
 * of it: the paper is then not on file for the session.
 */
export function approvalStanding<L extends ApprovalLetter>(letters: readonly L[], kind: ApprovalKind, body: ApprovalBody | null, sessionYear: number, today: string): ApprovalStanding<L> {
  const here = letters.filter((l) => l.kind === kind && (body === null || l.body === body) && l.state !== "WITHDRAWN" && letterCovers(l, sessionYear)).sort(newestLetterFirst);
  const granted = here.filter((l) => l.state === "GRANTED");
  const lastDay = (l: L) => l.validUntil ?? granted.slice(granted.indexOf(l) + 1).find((e) => e.validUntil !== null && !outlasts(l, e))?.validUntil ?? null;
  // A session still to begin is held by what is good on its first day, and not by what is good today.
  const from = sessionStart(sessionYear) > today ? sessionStart(sessionYear) : today;
  const inForce = granted.find((l) => (lastDay(l) ?? from) >= from) ?? null;
  const letter = inForce ?? granted[0] ?? null;
  const application = here.find((l) => l.state === "PLANNED" || l.state === "APPLIED" || l.state === "REFUSED") ?? null;
  const applied = here.filter((l) => l.appliedOn !== null && l.state !== "PLANNED" && (l.fromSession === null || l.fromSession === sessionYear)).map((l) => l.appliedOn!);
  const endsOn = letter && lastDay(letter);
  return {
    standing: inForce ? "IN_FORCE" : application?.state === "APPLIED" ? "APPLIED" : letter ? (endsOn! < today ? "ENDED" : "ENDS_BEFORE") : application?.state === "PLANNED" ? "PLANNED" : "NOT_ON_FILE",
    letter,
    endsOn,
    daysLeft: endsOn === null ? null : dayNumber(endsOn) - dayNumber(today),
    application,
    appliedOn: applied.sort().at(-1) ?? null,
  };
}

/* ------------------------------------------------------------ letters */

export const approvalSeatSaveSchema = z.object({ programmeId: id, /** 0 admits nobody (a closed course); null on an NBA award. */ seats: z.number().int().min(0).max(5000).nullable() });
export const approvalSaveSchema = z
  .object({
    id: id.optional(),
    kind: approvalKindSchema,
    body: approvalBodySchema,
    purpose: approvalPurposeSchema.default("YEARLY"),
    state: z.enum(["PLANNED", "APPLIED", "GRANTED", "REFUSED"]).default("GRANTED"),
    title: words(160).default(""),
    applicationNumber: words(80).nullable().default(null),
    appliedOn: realDateKey.nullable().default(null),
    letterNumber: words(120).nullable().default(null),
    letterDate: realDateKey.nullable().default(null),
    /** The first calendar year of the first and of the last session; no last one: until ended. */
    fromSession: session.nullable().default(null),
    toSession: session.nullable().default(null),
    validUntil: realDateKey.nullable().default(null),
    /** A file the caller has just uploaded; left out, the one on file stays. */
    fileId: words(200).nullable().optional(),
    note: words(2000).default(""),
    /** A course left out is not named by the letter, which is not the same as 0. */
    seats: z.array(approvalSeatSaveSchema).max(200).default([]),
  })
  .refine((a) => a.kind !== "OTHER" || a.title.length >= 3, { path: ["title"], message: "title" })
  .refine((a) => a.toSession === null || (a.fromSession !== null && a.toSession >= a.fromSession), { path: ["toSession"], message: "approvals.refuseSessions" })
  .refine((a) => a.state !== "APPLIED" || a.appliedOn !== null, { path: ["appliedOn"], message: "appliedOn" })
  .refine((a) => a.letterDate === null || a.validUntil === null || a.validUntil >= a.letterDate, { path: ["validUntil"], message: "teacherCredential.refuseOrder" })
  .refine((a) => new Set(a.seats.map((s) => s.programmeId)).size === a.seats.length, { path: ["seats"], message: "twice" });
export type ApprovalSave = z.infer<typeof approvalSaveSchema>;
export const approvalWithdrawSchema = z.object({ reason: words(400).min(4) });

/**
 * Whether the college may offer a degree with apprenticeship built in: the UGC's guidelines of 2025, paragraph 6, read in
 * the UGC's own file. A place in the University category of the latest national ranking, or a valid NAAC grade, or a valid
 * basic accreditation with the UGC's own criteria; no record here holds the last.
 */
export const apprenticeshipLineSchema = z.object({ may: z.boolean(), text: z.string() });
export type ApprenticeshipLine = z.infer<typeof apprenticeshipLineSchema>;

export const approvalSchema = z.object({
  id: z.string(),
  kind: z.string(),
  body: z.string(),
  purpose: z.string(),
  state: z.string(),
  title: z.string(),
  applicationNumber: z.string().nullable(),
  appliedOn: z.string().nullable(),
  letterNumber: z.string().nullable(),
  letterDate: z.string().nullable(),
  fromSession: z.number().int().nullable(),
  toSession: z.number().int().nullable(),
  validUntil: z.string().nullable(),
  daysLeft: z.number().int().nullable(),
  fileId: z.string().nullable(),
  note: z.string(),
  withdrawnReason: z.string().nullable(),
  seats: z.array(z.object({ programmeId: z.string(), code: z.string(), name: z.string(), seats: z.number().int().nullable() })),
  openPoints: z.number().int(),
});
export type Approval = z.infer<typeof approvalSchema>;
/** One line of what this session needs, or of what runs out. NAAC's grade, kept in the college profile, comes with no letter. */
export const approvalStandingViewSchema = z.object({
  kind: z.string(),
  body: z.string().nullable(),
  standing: z.enum(APPROVAL_STANDINGS),
  letterId: z.string().nullable(),
  title: z.string(),
  endsOn: z.string().nullable(),
  daysLeft: z.number().int().nullable(),
  appliedOn: z.string().nullable(),
  usualDays: z.array(z.string()),
  /** AICTE asks for the college's data every year, also under a letter for several: true while this session's is not marked as sent. */
  yearlyDataOpen: z.boolean().optional(),
});
export type ApprovalStandingView = z.infer<typeof approvalStandingViewSchema>;
/** A course in the session: what each body gives, what governs and where it comes from, and the students admitted on those seats. */
export const approvalCourseSchema = z.object({
  programmeId: z.string(),
  code: z.string(),
  name: z.string(),
  council: z.number().int().nullable(),
  state: z.number().int().nullable(),
  university: z.number().int().nullable(),
  seats: z.number().int(),
  seatsFrom: z.enum(["letter", "typed"]),
  missing: z.array(z.string()),
  admitted: z.number().int(),
  over: z.boolean(),
});
export const APPROVALS_SHOWN = 200;
export const approvalsSchema = z.object({
  session: z.number().int(),
  sessions: z.array(z.number().int()),
  running: z.array(approvalStandingViewSchema),
  expected: z.array(approvalStandingViewSchema),
  courses: z.array(approvalCourseSchema),
  letters: z.array(approvalSchema),
  /** How many letters the search found; `letters` holds the newest of them up to APPROVALS_SHOWN. */
  lettersFound: z.number().int().optional(),
  /** The references typed in the college profile, which are no letter: each until a granted letter of its body is on file. */
  typed: z.object({ aicte: z.string().nullable(), ugc: z.string().nullable() }),
  canWrite: z.boolean(),
  apprenticeship: apprenticeshipLineSchema.optional(),
});
export type Approvals = z.infer<typeof approvalsSchema>;
export const approvalsQuerySchema = z.object({ session: z.coerce.number().int().min(1950).max(2100).optional(), kind: approvalKindSchema.optional(), body: approvalBodySchema.optional(), q: z.string().trim().max(80).optional() });
/** GET /api/v1/approvals/export: the register as it was searched, or the seats by course and session with the letters' numbers. */
export const approvalsExportQuerySchema = approvalsQuerySchema.omit({ session: true }).extend({ sheet: z.enum(["letters", "seats"]).default("letters"), format: z.enum(["csv", "xlsx"]).optional() });

/* ------------------------------------------------------------- points */

const parentIds = { approvalId: id.nullable().default(null), filingId: id.nullable().default(null), visitId: id.nullable().default(null) };
const oneParent = (p: { approvalId: string | null; filingId: string | null; visitId: string | null }) => [p.approvalId, p.filingId, p.visitId].filter(Boolean).length === 1;
/** POST /api/v1/approvals/points: one point for each line of `texts`, under exactly one letter, return or visit. */
export const pointsAddSchema = z
  .object({ ...parentIds, kind: pointKindSchema, texts: z.array(words(2000).min(3)).min(1).max(60), receivedOn: realDateKey, dueOn: realDateKey.nullable().default(null), ownerMembershipId: id.nullable().default(null) })
  .refine(oneParent, { path: ["approvalId"], message: "parent" })
  .refine((p) => p.dueOn === null || p.dueOn >= p.receivedOn, { path: ["dueOn"], message: "approvalPoints.refuseOrder" });
export type PointsAdd = z.infer<typeof pointsAddSchema>;
/** What the office may put right while the point is open; what is left out stays. */
export const pointChangeSchema = z.object({ text: words(2000).min(3).optional(), dueOn: realDateKey.nullable().optional(), ownerMembershipId: id.nullable().optional() });
/** The person named: their reply and a paper they have just uploaded. A paper left out stays. `lastReply` is what they were shown, so that a reply sent twice changes nothing. */
export const pointReplySchema = z.object({ reply: words(4000).min(2), replyFileId: words(200).nullable().optional(), lastReply: z.string().max(4000).optional() });
export const pointSentSchema = z.object({ sentOn: realDateKey });
/** `next` belongs to ASKED_AGAIN: the words, the day and the last day of the attempt that opens. */
export const pointCloseSchema = z
  .object({ result: pointResultSchema, closedOn: realDateKey, next: z.object({ text: words(2000).min(3), receivedOn: realDateKey, dueOn: realDateKey.nullable().default(null) }).nullable().default(null) })
  .refine((p) => p.result === "ASKED_AGAIN" || p.next === null, { path: ["next"], message: "next" });

export const pointSchema = z.object({
  id: z.string(),
  kind: z.string(),
  text: z.string(),
  receivedOn: z.string(),
  dueOn: z.string().nullable(),
  daysLeft: z.number().int().nullable(),
  ownerMembershipId: z.string().nullable(),
  ownerName: z.string().nullable(),
  reply: z.string(),
  replyFileId: z.string().nullable(),
  sentOn: z.string().nullable(),
  result: z.string().nullable(),
  closedOn: z.string().nullable(),
  /** 1 for the first time it was asked. */
  attempt: z.number().int(),
  /** What it stands under, in words, with its page for whoever may open it. */
  parent: z.object({ of: z.enum(["APPROVAL", "FILING", "VISIT"]), id: z.string(), label: z.string(), href: z.string().nullable() }),
});
export type Point = z.infer<typeof pointSchema>;
/** `total`, `page` and `pageSize`: a list of many points is read a page at a time. */
export const pointsSchema = z.object({ items: z.array(pointSchema), canWrite: z.boolean(), total: z.number().int().optional(), page: z.number().int().optional(), pageSize: z.number().int().optional() });
export type Points = z.infer<typeof pointsSchema>;
/** GET /api/v1/approvals/points: the open points, or the closed ones; of one letter, return or visit, or of all. */
export const pointsQuerySchema = z.object({ show: z.enum(["open", "closed"]).default("open"), approvalId: id.optional(), filingId: id.optional(), visitId: id.optional(), page: z.coerce.number().int().min(1).max(10_000).default(1) });
export type PointsQuery = z.infer<typeof pointsQuerySchema>;
/** GET /api/v1/approvals/points/paper: the points of one letter with their replies, as a PDF. */
export const pointsPaperQuerySchema = z.object({ approvalId: id });
/** GET /api/v1/my-points: the points that name the reader, each with its letter and no other. */
export const myPointSchema = pointSchema.omit({ ownerMembershipId: true, ownerName: true }).extend({
  letter: z.object({ kind: z.string(), body: z.string(), title: z.string(), letterNumber: z.string().nullable(), letterDate: z.string().nullable(), fileId: z.string().nullable() }).nullable(),
  canReply: z.boolean(),
});
export type MyPoint = z.infer<typeof myPointSchema>;
export const myPointsSchema = z.object({ items: z.array(myPointSchema) });
export type MyPoints = z.infer<typeof myPointsSchema>;

/* --------------------------------------------- the working sheet for AICTE */

/** GET /api/v1/approvals/aicte: this session's when none is named. */
export const aicteSheetQuerySchema = z.object({ session: z.coerce.number().int().min(1950).max(2100).optional() });
/** GET /api/v1/approvals/aicte/export: the same sheet as a PDF, a CSV or a workbook. */
export const aicteSheetExportQuerySchema = aicteSheetQuerySchema.extend({ format: z.enum(["pdf", "csv", "xlsx"]).default("pdf") });
const dayOrNull = z.string().nullable();
const count = z.number().int();

/**
 * WHAT THE COLLEGE TYPES FOR ONE SESSION'S SHEET (29 December 2026) and no record holds: a FilingWorksheet row a session.
 * It stays out of the councils' WORKSHEET_KINDS. A charge and a penalty are records of what was paid elsewhere; nothing is
 * paid here.
 */
export const AICTE_SHEET_KIND = "AICTE_SHEET";
/** The national ranking's lists. UNIVERSITY is the one the UGC's apprenticeship guidelines name. */
export const NATIONAL_RANK_CATEGORIES = ["UNIVERSITY", ...NIRF_CATEGORIES] as const;
const howMany = z.number().int().min(0).max(10_000_000);
const paise = z.number().int().min(1).max(1_000_000_000_00, "aicteSheet.refuseAmountOver");
const paid = { amountPaise: paise, reference: words(120).default(""), paidOn: realDateKey.nullable().default(null) };
/** Each part is saved by itself, and null empties it. */
export const AICTE_TYPED_PARTS = {
  books: z.object({ titles: howMany.optional(), volumes: howMany.optional(), journals: howMany.optional(), eJournals: howMany.optional() }),
  charge: z.object(paid),
  penalty: z.object({ ...paid, reason: words(600).min(3) }),
  rank: z.object({ category: z.enum(NATIONAL_RANK_CATEGORIES), rank: z.number().int().min(1).max(10_000), year: z.number().int().min(2015).max(2100) }),
  /** By the first calendar year of the academic year. */
  admittedPercent: z.record(z.string().regex(/^\d{4}$/), z.number().min(0).max(200)),
} as const;
export type AicteTypedPart = keyof typeof AICTE_TYPED_PARTS;
export const aicteTypedSchema = z.object(AICTE_TYPED_PARTS).partial();
export type AicteTyped = z.infer<typeof aicteTypedSchema>;
/** `version`: the part as the person had it before them (`typed.versions`); a part changed since is not written over. */
const typedPart = <K extends AicteTypedPart>(part: K) => z.object({ session, version: z.string().max(64), part: z.literal(part), value: AICTE_TYPED_PARTS[part].nullable() });
export const aicteTypedSaveSchema = z.discriminatedUnion("part", [typedPart("books"), typedPart("charge"), typedPart("penalty"), typedPart("rank"), typedPart("admittedPercent")]);
export type AicteTypedSave = z.infer<typeof aicteTypedSaveSchema>;
const aicteTypedViewSchema = aicteTypedSchema.extend({ versions: z.object({ books: z.string(), charge: z.string(), penalty: z.string(), rank: z.string(), admittedPercent: z.string() }) });

/**
 * THE APPROVAL FOR THREE YEARS: AICTE's Approval Process Handbook 2024-27, clause 2.1 a, printed pages 11 and 12, read in
 * the council's own file. Any one is enough. The addendum for 2026-27 renames it "Multiple Year EOA" and changes no test.
 * The handbook names a sixth, a place in the QS Asia ranking of 2024, which no record here holds.
 */
export const LONG_APPROVAL = { accreditedPercent: 30, naacScore: 3.01, admissionPercent: 80, admissionYears: 5 } as const;
/** `code` is RANK, ACCREDITED, NAAC, AUTONOMY or ADMISSIONS. `met` null: something it needs is not on record. `text` is in the reader's language. */
export const longApprovalTestSchema = z.object({ code: z.string(), met: z.boolean().nullable(), text: z.string() });
export type LongApprovalTest = z.infer<typeof longApprovalTestSchema>;

/**
 * THE COLLEGE'S OWN RECKONING FOR AICTE, for one session and worked out each time it is asked for: no form of the
 * council's. `seats` null: nobody has given a number. A percentage has one decimal.
 */
export const aicteSheetSchema = z.object({
  session: count,
  sessions: z.array(count),
  /** False where no course of the session is under AICTE: the rest is then empty. */
  underAicte: z.boolean(),
  /** Whether the norms' edition covers the session. */
  normsCover: z.boolean(),
  /** AICTE's approval for the session, and the letter or application a shortfall is first offered to stand under. */
  approval: approvalStandingViewSchema.nullable(),
  standsUnder: z.string().nullable(),
  /** `onlyOld`: asked for a building over 30 years old, which the register does not know. */
  papers: z.array(approvalStandingViewSchema.extend({ onlyOld: z.boolean() })),
  courses: z.array(
    z.object({
      programmeId: z.string(),
      code: z.string(),
      name: z.string(),
      seats: count.nullable(),
      seatsFrom: z.enum(["letter", "typed"]),
      missing: z.array(z.string()),
      admitted: count,
      supernumerary: count,
      percent: z.number().nullable(),
      few: z.boolean(),
      /** Years running, up to this session, with under 30 % of the seats filled. */
      fewYears: count,
    }),
  ),
  /** The AICTE courses its tables have no row for here. */
  notCompared: z.array(z.object({ code: z.string(), name: z.string() })),
  departments: z.array(
    z.object({
      departmentId: z.string(),
      code: z.string(),
      name: z.string(),
      courses: z.array(z.object({ code: z.string(), seatsByYear: z.array(z.object({ year: count, seats: count })), seats: count, seatsPerTeacher: count, exact: z.number(), teachers: count, quarterFewer: z.boolean().nullable(), filledPercent: z.number().nullable() })),
      /** Teachers for the department's courses of other councils, at the college's own number of students. */
      others: count,
      needed: count,
      there: count,
    }),
  ),
  teachers: z.object({
    needed: count,
    fullTime: count,
    visiting: count,
    visitingCounted: count,
    visitingLeftOut: count,
    visitingPercent: count,
    /** fullTime and visitingCounted together. */
    counted: count,
    short: count,
    ranks: z.array(z.object({ rank: z.string(), needed: count, there: count, /** Associate professors above their own number who stand for missing professors. */ standIn: count, short: count })),
    noRank: count,
    partTime: count,
    takenOff: count,
    /** In no department, or in one with no course of its own. */
    unplaced: count,
    /** Full-time in a department none of whose programmes is compared here: not among `fullTime`. */
    elsewhere: count,
    principals: z.array(z.string()),
    partOfYear: z.array(z.object({ name: z.string(), joinedOn: dayOrNull, leftOn: dayOrNull })),
  }),
  computers: z.object({
    needed: count,
    /** The number typed by the quality desk for a cycle; null: none typed. */
    there: count.nullable(),
    typedFor: z.object({ from: z.string(), to: z.string() }).nullable(),
    short: count.nullable(),
    students: count,
    courses: z.array(z.object({ code: z.string(), students: count, studentsPerComputer: count })),
  }),
  /** What is short, in the reader's language; `pointId` is the open point it already is. */
  shortfalls: z.array(z.object({ code: z.string(), text: z.string(), pointId: z.string().nullable() })),
  canWrite: z.boolean(),
  /** The parts added on 29 December 2026 are left out by older servers. The number the council gave this session's application, from the register. */
  applicationNumber: z.string().nullable().optional(),
  /** What the approved seats ask of the rooms as they stand today; null where no room is on record, or the table has no row. */
  rooms: z
    .object({
      kinds: z.array(z.object({ kind: z.string(), asked: count, there: count, largeEnough: count, notMeasured: count, toMeasure: count, short: count })),
      areas: z.array(z.object({ kind: z.string(), askedSqm: z.number(), measuredSqm: z.number(), notMeasured: count, shortSqm: z.number().nullable() })),
    })
    .nullable()
    .optional(),
  typed: aicteTypedViewSchema.optional(),
  /** The tests of which one is enough for an approval for three years. Empty where no course is under AICTE. */
  longApproval: z.array(longApprovalTestSchema).optional(),
  apprenticeship: apprenticeshipLineSchema.optional(),
});
export type AicteSheet = z.infer<typeof aicteSheetSchema>;
/** POST /api/v1/approvals/aicte: these shortfalls of the session as points under exactly one letter, return or visit; one already open there stays as it is. */
export const aictePointsSchema = z
  .object({ ...parentIds, session, codes: z.array(z.string().min(1).max(240)).min(1).max(60), dueOn: realDateKey.nullable().default(null), ownerMembershipId: id.nullable().default(null) })
  .refine(oneParent, { path: ["approvalId"], message: "parent" });
export type AictePoints = z.infer<typeof aictePointsSchema>;
