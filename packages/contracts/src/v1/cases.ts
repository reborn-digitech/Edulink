import { z } from "zod";
import { realDateKey } from "./calendar-keys";

/**
 * THE CASE DESK OF A COLLEGE (24 December 2026): a complaint of harassment before the internal committee, one of ragging
 * before the anti-ragging committee, and a matter of discipline. A case is people, papers and dated steps; the legal days
 * and the state of the complaint are worked out from the steps by `caseDays` and `complaintState`, which every page,
 * reminder, count and the data audit read, and are stored nowhere. A step is never edited: a wrong one is struck out,
 * with the reason, and counts for nothing from then on.
 *
 * Sources: the UGC's regulations on sexual harassment of 2015 (reg. 4, 7 to 11), the Act of 2013 and its Rules (r. 7, 9,
 * 11, 14), the UGC's regulations on ragging of 2009 (reg. 7, 9.1) and AICTE's of the same year, and the Maharashtra
 * Prohibition of Ragging Act 1999 (s. 6). The college asks its own counsel before it relies on a date.
 *
 * Health, caste, category and religion are never asked, and no amount is recorded. Answers give coded words as plain
 * strings, so that a list which grows does not shut a page on a phone in use; what is sent in is checked by the lists.
 */
const id = z.string().min(8).max(64);
const iso = z.string().datetime();
const words = (max: number) => z.string().trim().max(max);

/* ---------------------------------------------------------- coded lists */

export const CASE_KINDS = ["HARASSMENT", "RAGGING", "DISCIPLINE"] as const;
export const caseKindSchema = z.enum(CASE_KINDS);
export type CaseKind = z.infer<typeof caseKindSchema>;
/** The two kinds that are a complaint too (Grievance) and are worked by a committee. */
export const COMPLAINT_CASE_KINDS = ["HARASSMENT", "RAGGING"] as const satisfies readonly CaseKind[];
/** The committee whose sitting members open a case of the kind; discipline has none. */
export const CASE_COMMITTEE: Record<CaseKind, "ICC" | "ANTI_RAGGING" | null> = { HARASSMENT: "ICC", RAGGING: "ANTI_RAGGING", DISCIPLINE: null };

export const CASE_RECEIVED_HOW = ["APP", "PAPER", "HELPLINE", "PARENT", "TEACHER", "SQUAD", "INCIDENT", "PORTAL"] as const;
export const caseReceivedHowSchema = z.enum(CASE_RECEIVED_HOW);
export type CaseReceivedHow = z.infer<typeof caseReceivedHowSchema>;

/**
 * REPORT bears the date of the report, from which an appeal runs; REPORT_SENT is the day the college received it, from
 * which the college has its thirty days. NO_CRIME_SHOWN stands in the place of the police report where the UGC's rule on
 * ragging applies alone, and NO_CHILD_OFFENCE where the complainant is under 18 and the matter is no such offence.
 * MEMBER_LET_IN is the presiding member's word that a member confirmed by somebody named in the case may open it.
 */
export const CASE_STEPS = [
  "COPY_SENT", "COPY_RECEIVED", "REPLY",
  "RELIEF_ASKED", "RELIEF_GIVEN", "RELIEF_ENDED",
  "CONCILIATION_ASKED", "CONCILIATION_SETTLED", "CONCILIATION_FAILED",
  "INQUIRY_BEGUN", "HEARING_NOTICE", "HEARING", "INQUIRY_ENDED",
  "REPORT", "REPORT_SENT", "FINDINGS_SERVED",
  "POLICE_REPORT", "NO_CRIME_SHOWN", "NO_CHILD_OFFENCE", "DISTRICT_TOLD", "UNIVERSITY_TOLD", "SQUAD_REPORT",
  "SUSPENSION", "SHOW_CAUSE", "ANSWER", "ORDER", "APPEAL", "APPEAL_RESULT",
  "STEPPED_ASIDE", "MEMBER_LET_IN", "HOLD_PUT", "HOLD_LIFTED", "NOTE",
] as const;
export const caseStepCodeSchema = z.enum(CASE_STEPS);
export type CaseStepCode = z.infer<typeof caseStepCodeSchema>;

/** NOT_RECORDED is the update's alone: a complaint decided before there was a case desk. */
export const CASE_FINDINGS = ["PROVED", "NOT_PROVED", "FALSE_OR_MALICIOUS", "SETTLED", "ENDED_THREE_HEARINGS", "NO_SUBSTANCE", "NOT_RECORDED"] as const;
export const caseFindingSchema = z.enum(CASE_FINDINGS);
export type CaseFinding = z.infer<typeof caseFindingSchema>;
/** The findings that ask for no order: the complaint is answered by the finding itself. A false complaint is punished, if at all, after an inquiry of its own. */
export const FINDINGS_WITHOUT_ORDER: readonly CaseFinding[] = ["NOT_PROVED", "FALSE_OR_MALICIOUS", "SETTLED", "ENDED_THREE_HEARINGS", "NO_SUBSTANCE", "NOT_RECORDED"];

/** Interim relief asked before the finding (reg. 9): it ends nothing and is no penalty. */
export const RELIEF_ACTIONS = ["RELIEF_SEPARATE", "RELIEF_LEAVE", "RELIEF_NO_EVALUATION", "RELIEF_KEEP_DISTANCE", "RELIEF_CAMPUS_BARRED", "RELIEF_OTHER"] as const;
/** The nine of regulation 9.1(b) on ragging, in its order. */
export const RAGGING_ACTIONS = ["CLASSES_SUSPENDED", "SCHOLARSHIP_WITHHELD", "EXAMINATION_DEBARRED", "RESULTS_WITHHELD", "REPRESENTING_DEBARRED", "HOSTEL_SUSPENDED", "ADMISSION_CANCELLED", "RUSTICATED", "EXPELLED_AND_DEBARRED"] as const;
export const HARASSMENT_STUDENT_ACTIONS = ["PRIVILEGES_WITHHELD", "CAMPUS_BARRED", "EXPELLED", "REFORMATIVE"] as const;
export const HARASSMENT_EMPLOYEE_ACTIONS = ["APOLOGY", "WARNING", "CENSURE", "PROMOTION_WITHHELD", "INCREMENT_WITHHELD", "DISMISSAL", "COUNSELLING", "COMMUNITY_SERVICE", "SERVICE_RULES"] as const;
/** Until the university's own statute is read. OTHER asks for a note. */
export const DISCIPLINE_ACTIONS = ["WARNING", "SUSPENSION", "EXPULSION", "OTHER"] as const;
export const CASE_ACTIONS = {
  HARASSMENT: { STUDENT: HARASSMENT_STUDENT_ACTIONS, EMPLOYEE: HARASSMENT_EMPLOYEE_ACTIONS },
  RAGGING: { STUDENT: RAGGING_ACTIONS, EMPLOYEE: [] },
  DISCIPLINE: { STUDENT: DISCIPLINE_ACTIONS, EMPLOYEE: [] },
} as const;
const ALL_ACTIONS = [...new Set([...RELIEF_ACTIONS, ...RAGGING_ACTIONS, ...HARASSMENT_STUDENT_ACTIONS, ...HARASSMENT_EMPLOYEE_ACTIONS, ...DISCIPLINE_ACTIONS])] as [string, ...string[]];
export const caseActionSchema = z.enum(ALL_ACTIONS);
export type CaseActionPerson = "STUDENT" | "EMPLOYEE";
/** The only penalties a case of this kind may put on such a person. */
export const caseActionsFor = (kind: CaseKind, person: CaseActionPerson): readonly string[] => CASE_ACTIONS[kind][person];
export const isRelief = (actionCode: string): boolean => (RELIEF_ACTIONS as readonly string[]).includes(actionCode);
/** The actions that last from one day to another and ask for both. */
export const ACTIONS_WITH_PERIOD: readonly string[] = ["SUSPENSION", "CAMPUS_BARRED", "RUSTICATED", "CLASSES_SUSPENDED", "HOSTEL_SUSPENDED"];

/** In whose name a decision was taken: this is where each college states its executive authority. */
export const CASE_AUTHORITIES = ["PRINCIPAL", "GOVERNING_BODY", "DISCIPLINARY_AUTHORITY", "ARC"] as const;
export const caseAuthoritySchema = z.enum(CASE_AUTHORITIES);
export type CaseAuthority = z.infer<typeof caseAuthoritySchema>;
export const CASE_PARTS = ["COMPLAINANT", "AFFECTED", "COMPLAINED_OF", "WITNESS", "STEPPED_ASIDE"] as const;
export const casePartSchema = z.enum(CASE_PARTS);
export type CasePart = z.infer<typeof casePartSchema>;
/** Whoever asked for the case to be kept beyond its five years. */
export const CASE_HOLDS = ["COURT", "POLICE", "COUNCIL"] as const;
export const caseHoldSchema = z.enum(CASE_HOLDS);
export type CaseHold = z.infer<typeof caseHoldSchema>;
export const CASE_ORDER_STATES = ["PROPOSED", "APPROVED", "REFUSED", "SET_ASIDE"] as const;
export type CaseOrderState = (typeof CASE_ORDER_STATES)[number];
/** The seat a reader opened a case in, and what they opened. */
export const CASE_READ_SEATS = ["ICC", "ANTI_RAGGING", "HEAD", "OFFICE"] as const;
export type CaseReadSeat = (typeof CASE_READ_SEATS)[number];
export const CASE_READ_WHAT = ["CASE", "PAPER", "PRINT"] as const;
export type CaseReadWhat = (typeof CASE_READ_WHAT)[number];

/** The seats of the two committees (reg. 4(1) on harassment; reg. 6.3 on ragging), then those that only the other committees have. */
export const COMMITTEE_SEAT_CODES = [
  "PRESIDING", "HEAD", "TEACHER", "NON_TEACHING", "STUDENT", "PARENT", "POLICE", "ADMINISTRATION", "PRESS", "OUTSIDE", "MEMBER",
  "CHAIR", "SECRETARY", "COORDINATOR", "DEPARTMENT_HEAD", "CONTROLLER", "MANAGEMENT", "GOVERNMENT", "UNIVERSITY", "EXPERT", "INDUSTRY", "ALUMNUS",
] as const;
export const committeeSeatCodeSchema = z.enum(COMMITTEE_SEAT_CODES);
export type CommitteeSeatCode = z.infer<typeof committeeSeatCodeSchema>;
/** The seats each of the two offers (the same rules). An account is picked for one of COMMITTEE_ACCOUNT_SEATS; the rest are entered by name. */
export const CASE_COMMITTEE_SEATS: Record<"ICC" | "ANTI_RAGGING", readonly CommitteeSeatCode[]> = {
  ICC: ["PRESIDING", "TEACHER", "NON_TEACHING", "STUDENT", "OUTSIDE", "MEMBER"],
  ANTI_RAGGING: ["HEAD", "TEACHER", "NON_TEACHING", "STUDENT", "PARENT", "POLICE", "ADMINISTRATION", "PRESS", "OUTSIDE", "MEMBER"],
};
export const COMMITTEE_ACCOUNT_SEATS: readonly CommitteeSeatCode[] = ["PRESIDING", "HEAD", "TEACHER", "NON_TEACHING", "MEMBER"];
/**
 * Whose account may hold a seat: a college's teaching and other staff. Students, parents and outsiders are entered by name
 * and see the papers at the hearing. A support worker's account opens their payslips and profile alone, so theirs is a name too.
 */
export const COMMITTEE_STAFF_ROLES = ["ADMIN", "PRINCIPAL", "HOD", "FACULTY", "EXAM_CONTROLLER", "IQAC", "TPO", "ACCOUNTS", "LIBRARIAN", "WARDEN", "DRIVER"] as const;
/** The seats of a committee that works no cases, whatever its kind: the rules of one kind differ between a trust's, a Government and a university's college. */
export const OTHER_COMMITTEE_SEATS: readonly CommitteeSeatCode[] = ["CHAIR", "SECRETARY", "COORDINATOR", "DEPARTMENT_HEAD", "TEACHER", "CONTROLLER", "NON_TEACHING", "STUDENT", "PARENT", "ALUMNUS", "MANAGEMENT", "GOVERNMENT", "UNIVERSITY", "EXPERT", "INDUSTRY", "OUTSIDE", "MEMBER"];
/** Of these, the ones a colleague's account may hold; the rest are entered by name. */
export const OTHER_COMMITTEE_ACCOUNT_SEATS: readonly CommitteeSeatCode[] = ["CHAIR", "SECRETARY", "COORDINATOR", "DEPARTMENT_HEAD", "TEACHER", "CONTROLLER", "NON_TEACHING", "MANAGEMENT", "MEMBER"];
/** What the rules ask of any other committee and its list does not show. */
export const SEAT_WARNINGS = ["SEATS", "PROFESSOR", "WOMAN", "WOMAN_TEACHER", "TERM", "MEETING_GAP", "MEETING_NONE", "MEETINGS_YEAR"] as const;
export type SeatWarning = (typeof SEAT_WARNINGS)[number];
/** What the rules ask of the internal committee and the list does not show: said to the office and the principal, never a refusal. */
export const ICC_WARNINGS = ["PRESIDING", "HALF_WOMEN", "STAFF", "OUTSIDE", "TERM", "BARRED"] as const;
export type IccWarning = (typeof ICC_WARNINGS)[number];

/** Eight capitals and digits, random, that say nothing of the case: the only name a notice, an address or the log may use. */
export const CASE_REFERENCE_PATTERN = /^[A-Z0-9]{8}$/;
export const caseReferenceSchema = z.string().trim().toUpperCase().regex(CASE_REFERENCE_PATTERN, "reference");

/* ------------------------------------------------------------ the days */

export type CaseForDays = { kind: string; receivedAt: Date | string; incidentOn?: string | null; closedAt?: Date | string | null };
export type StepForDays = { code: string; at: Date | string; struckAt?: Date | string | null; /** Read of an appeal and its result alone: whose it is. */ partyId?: string | null; /** Of an appeal: whether it went to a court or tribunal. Left out where nobody said, and then only one made after the thirty days inside the college is taken as such. */ tribunal?: boolean };
/**
 * POLICE: 24 hours from the complaint, to the minute. INQUIRY: 90 days, for ragging 7. COPY: 7. REPLY: 10 from the day the
 * copy was received. REPORT: 10 from the end of the inquiry. COLLEGE: 30 from the day the college had the report, unless an
 * appeal is filed. APPEAL: 30 from the date the report bears, and EMPLOYEE_APPEAL 90 under the Act. ANSWER: 10 from the
 * notice to show cause. COMPLAINT: three months from the incident; COMPLAINT_WITH_REASONS: six, for a complaint that came
 * after the three.
 */
export const CASE_DAYS = ["COMPLAINT", "COMPLAINT_WITH_REASONS", "POLICE", "COPY", "REPLY", "INQUIRY", "REPORT", "APPEAL", "EMPLOYEE_APPEAL", "COLLEGE", "ANSWER"] as const;
export type CaseDayCode = (typeof CASE_DAYS)[number];
export type CaseDay = {
  code: CaseDayCode;
  /** The last day, in the college's own time. */
  dueOn: string;
  /** The minute, for the police alone. */
  dueAt: string | null;
  /** The college answers for its own days; a day of PARTY is a right that passes and is never "late". */
  whose: "COLLEGE" | "PARTY";
  doneOn: string | null;
  doneAt: string | null;
};

const DAY = 86_400_000;
const isoOf = (at: Date | string): string => (typeof at === "string" ? new Date(at) : at).toISOString();
const dayOf = (at: Date | string, timeZone: string): string => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(typeof at === "string" ? new Date(at) : at);
const plusDays = (key: string, days: number): string => new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
/** The same day so many months on, or the month's last where it has no such day: 30 November and three months is 28 February. */
function plusMonths(key: string, months: number): string {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}
/** The steps that stand, the earliest first. */
const standing = <S extends StepForDays>(steps: readonly S[]): S[] => steps.filter((s) => !s.struckAt).map((s, i) => ({ s, i, at: isoOf(s.at) })).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.i - b.i)).map((x) => x.s);

/**
 * EVERY LEGAL DAY OF A CASE, from its dates and its steps, the nearest first. A day appears once what it runs from has
 * happened. One that nobody can miss any more, because the case is closed or was settled, is left out unless it was met.
 */
export function caseDays(c: CaseForDays, steps: readonly StepForDays[], timeZone = "Asia/Kolkata"): CaseDay[] {
  const s = standing(steps);
  const first = (...codes: CaseStepCode[]) => s.find((x) => (codes as string[]).includes(x.code)) ?? null;
  const last = (code: CaseStepCode) => s.filter((x) => x.code === code).at(-1) ?? null;
  const out: CaseDay[] = [];
  const over = Boolean(c.closedAt) || Boolean(first("CONCILIATION_SETTLED"));
  const add = (code: CaseDayCode, dueOn: string, done: StepForDays | null, whose: CaseDay["whose"] = "COLLEGE", dueAt: string | null = null) => {
    if (!done && over) return;
    out.push({ code, dueOn, dueAt, whose, doneOn: done ? dayOf(done.at, timeZone) : null, doneAt: done ? isoOf(done.at) : null });
  };
  const received = dayOf(c.receivedAt, timeZone);
  if (c.kind === "HARASSMENT") {
    if (c.incidentOn) {
      const complaint = { code: "", at: c.receivedAt };
      add("COMPLAINT", plusMonths(c.incidentOn, 3), complaint, "PARTY");
      if (complaintTiming(c.incidentOn, received) !== "IN_TIME") add("COMPLAINT_WITH_REASONS", plusMonths(c.incidentOn, 6), complaint, "PARTY");
    }
    add("COPY", plusDays(received, 7), first("COPY_SENT"));
    const copy = last("COPY_RECEIVED");
    if (copy) add("REPLY", plusDays(dayOf(copy.at, timeZone), 10), first("REPLY"), "PARTY");
    add("INQUIRY", plusDays(received, 90), first("INQUIRY_ENDED"));
    const ended = last("INQUIRY_ENDED");
    if (ended) add("REPORT", plusDays(dayOf(ended.at, timeZone), 10), first("REPORT", "REPORT_SENT"));
    const report = last("REPORT");
    if (report) {
      const dated = dayOf(report.at, timeZone);
      // The Act's ninety days are met by an appeal to a court or tribunal alone: one inside the college leaves them running.
      const outside = (x: StepForDays) => x.tribunal ?? dayOf(x.at, timeZone) > plusDays(dated, 30);
      const appeals = s.filter((x) => x.code === "APPEAL");
      add("APPEAL", plusDays(dated, 30), appeals.find((x) => !outside(x)) ?? null, "PARTY");
      add("EMPLOYEE_APPEAL", plusDays(dated, 90), appeals.find(outside) ?? null, "PARTY");
    }
    const sent = last("REPORT_SENT");
    if (sent && !(first("APPEAL") && !first("ORDER"))) add("COLLEGE", plusDays(dayOf(sent.at, timeZone), 30), first("ORDER"));
    const notice = last("SHOW_CAUSE");
    if (notice) add("ANSWER", plusDays(dayOf(notice.at, timeZone), 10), first("ANSWER"), "PARTY");
  }
  if (c.kind === "RAGGING") {
    const police = new Date(Date.parse(isoOf(c.receivedAt)) + DAY);
    add("POLICE", dayOf(police, timeZone), first("POLICE_REPORT", "NO_CRIME_SHOWN"), "COLLEGE", police.toISOString());
    add("INQUIRY", plusDays(received, 7), first("INQUIRY_ENDED"));
  }
  return out.sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : CASE_DAYS.indexOf(a.code) - CASE_DAYS.indexOf(b.code)));
}
/** Whether the college missed the day, or is missing it now. An inquiry that has ended is judged by the day it ended, and is late on no day after. */
export function caseDayLate(day: CaseDay, now: Date, timeZone = "Asia/Kolkata"): boolean {
  if (day.whose === "PARTY") return false;
  if (day.dueAt) return (day.doneAt ?? now.toISOString()) > day.dueAt;
  return (day.doneOn ?? dayOf(now, timeZone)) > day.dueOn;
}
/** The nearest of the days still to be met: what a list and a notice go by. */
export const nextCaseDay = (days: readonly CaseDay[]): CaseDay | null => days.find((d) => d.doneOn === null && d.whose === "COLLEGE") ?? null;

/** Whether the complaint came within three months of the incident, within six with reasons in writing, or after that. It is taken all the same. */
export function complaintTiming(incidentOn: string, receivedOn: string): "IN_TIME" | "WITH_REASONS" | "AFTER" {
  return receivedOn <= plusMonths(incidentOn, 3) ? "IN_TIME" : receivedOn <= plusMonths(incidentOn, 6) ? "WITH_REASONS" : "AFTER";
}

/** While the complainant is under 18, neither the copy nor a hearing is entered before the police have the report, or the reason why this is no such offence is given. */
export const waitsForPolice = (complainantUnder18: boolean, steps: readonly StepForDays[]): boolean => complainantUnder18 && !standing(steps).some((s) => s.code === "POLICE_REPORT" || s.code === "NO_CHILD_OFFENCE");

/** The committee has said its word and nothing is decided on it yet: the report is with the college, or ragging was found proved. */
export const waitsForDecision = (c: { kind: string; state: string; finding: string | null }, steps: readonly StepForDays[]): boolean =>
  c.state === "ACKNOWLEDGED" && ((c.kind === "RAGGING" && c.finding === "PROVED") || standing(steps).some((s) => s.code === "REPORT_SENT"));

export type OrderForState = { actionCode: string; state: string };
const BEGUN: readonly string[] = ["COPY_SENT", "COPY_RECEIVED", "REPLY", "CONCILIATION_ASKED", "CONCILIATION_SETTLED", "CONCILIATION_FAILED", "INQUIRY_BEGUN", "HEARING_NOTICE", "HEARING", "INQUIRY_ENDED", "REPORT", "REPORT_SENT", "FINDINGS_SERVED", "SHOW_CAUSE", "ANSWER"];
/** Whose appeals still run, by CaseParty id ("" for a step that names nobody): of two people who appeal, the result for one ends nothing for the other. */
export function appealsRunning(steps: readonly StepForDays[]): string[] {
  const open = new Set<string>();
  for (const s of standing(steps)) {
    if (s.code === "APPEAL") open.add(s.partyId ?? "");
    if (s.code === "APPEAL_RESULT") open.delete(s.partyId ?? "");
  }
  return [...open];
}
/**
 * THE STATE OF THE COMPLAINT (Grievance.status) of a harassment or ragging case: open; acknowledged once the copy goes out
 * or the inquiry begins; resolved at the final order, or at a finding that asks for none; escalated on an appeal, and
 * resolved again at its result. The final order is a penalty APPROVED, or the ORDER step, which a refusal in writing needs
 * too; an order of interim relief is never one. `finding` is the case's own code, which no step holds.
 */
export function complaintState(steps: readonly StepForDays[], orders: readonly OrderForState[], finding: string | null = null): "OPEN" | "ACKNOWLEDGED" | "RESOLVED" | "ESCALATED" {
  const s = standing(steps);
  if (appealsRunning(s).length > 0) return "ESCALATED";
  if (s.some((x) => x.code === "APPEAL" || x.code === "APPEAL_RESULT")) return "RESOLVED";
  if (s.some((x) => x.code === "ORDER") || orders.some((o) => o.state === "APPROVED" && !isRelief(o.actionCode))) return "RESOLVED";
  if (finding && (FINDINGS_WITHOUT_ORDER as readonly string[]).includes(finding)) return "RESOLVED";
  return s.some((x) => BEGUN.includes(x.code)) ? "ACKNOWLEDGED" : "OPEN";
}

/* --------------------------------------------- the committees' members */

export const committeeMemberPickSchema = z
  .object({ membershipId: id.nullable().default(null), /** Typed for an outsider, a parent or a student; with an account the account's own name is taken. */ name: words(120).default(""), seat: committeeSeatCodeSchema, role: words(120).default(""), joinedOn: realDateKey.nullable().default(null), termEndsOn: realDateKey.nullable().default(null) })
  .refine((m) => m.membershipId !== null || m.name.length >= 2, { path: ["name"], message: "name" })
  .refine((m) => m.joinedOn === null || m.termEndsOn === null || m.termEndsOn >= m.joinedOn, { path: ["termEndsOn"], message: "refusal.lastBeforeFirst" });
export type CommitteeMemberPick = z.infer<typeof committeeMemberPickSchema>;
/** A correction of a member of a committee that works no cases: the seat, the words and the days. The name changes only where it was typed. */
export const committeeMemberChangeSchema = z
  .object({ name: words(120).default(""), seat: committeeSeatCodeSchema, role: words(120).default(""), joinedOn: realDateKey.nullable().default(null), termEndsOn: realDateKey.nullable().default(null), /** The member's as it was read (409 where somebody has changed it since). */ version: z.string().max(64) })
  .refine((m) => m.joinedOn === null || m.termEndsOn === null || m.termEndsOn >= m.joinedOn, { path: ["termEndsOn"], message: "refusal.lastBeforeFirst" });
export type CommitteeMemberChange = z.infer<typeof committeeMemberChangeSchema>;
export const committeeMemberConfirmSchema = z.object({ confirm: z.literal(true) });
/** Nothing but the press itself: why somebody left can be a case, and would stand in the college's log. */
export const committeeMemberLeaveSchema = z.object({});

/* ------------------------------------------------- the committee's work */

const personFields = z.object({ part: casePartSchema, membershipId: id.nullable().default(null), typedName: words(120).nullable().default(null) });
const oneOfTwo = (p: { membershipId: string | null; typedName: string | null }) => (p.membershipId === null) !== !p.typedName;
const personIn = personFields.refine(oneOfTwo, { path: ["typedName"], message: "name" });
/** A complaint that came otherwise than by the app. */
export const caseEnterSchema = z.object({
  kind: z.enum(COMPLAINT_CASE_KINDS),
  receivedHow: caseReceivedHowSchema.exclude(["APP"]),
  receivedAt: iso,
  text: words(8000).min(10),
  incidentOn: realDateKey.nullable().default(null),
  lateReason: words(2000).default(""),
  people: z.array(personIn).min(1).max(20),
});
export type CaseEnter = z.infer<typeof caseEnterSchema>;
/** `typedPartyId`: whose typed name in the case this account belongs to, which then takes that name's place; null, or left out, for a further person. */
export const casePersonAddSchema = personFields.extend({ typedPartyId: id.nullable().optional() }).refine(oneOfTwo, { path: ["typedName"], message: "name" });
/** Somebody entered by mistake: why they do not belong in the case, kept with their name in a note of it. */
export const casePersonRemoveSchema = z.object({ reason: words(400).min(4) });
/** The answer to "whom is it about": from the complainant, or from the head where they have left. */
export const caseAboutSchema = z.object({ membershipIds: z.array(id).max(20).default([]), typedNames: z.array(words(120).min(2)).max(20).default([]), noneOfThese: z.boolean().default(false) }).refine((a) => a.noneOfThese !== (a.membershipIds.length > 0), { path: ["noneOfThese"], message: "about" });
export type CaseAbout = z.infer<typeof caseAboutSchema>;
export const caseStepSaveSchema = z.object({ code: caseStepCodeSchema, at: iso, partyId: id.nullable().default(null), note: words(4000).default(""), /** A file the caller has just uploaded. */ fileId: words(200).nullable().default(null), /** Who sat, by the id of their seat, for a hearing. */ memberIds: z.array(id).max(40).default([]) });
export type CaseStepSave = z.infer<typeof caseStepSaveSchema>;
export const caseStepStrikeSchema = z.object({ reason: words(400).min(4) });
/** Null takes back a finding entered by mistake, with the reason. */
export const caseFindingSaveSchema = z.object({ finding: caseFindingSchema.exclude(["NOT_RECORDED"]).nullable(), note: words(4000).default("") }).refine((f) => f.finding !== null || f.note.length >= 4, { path: ["note"], message: "reason" });
export const caseOrderProposeSchema = z
  .object({ partyId: id.nullable().default(null), actionCode: caseActionSchema, fromOn: realDateKey.nullable().default(null), toOn: realDateKey.nullable().default(null), reasons: words(4000).default(""), note: words(1000).default("") })
  .refine((o) => o.fromOn === null || o.toOn === null || o.toOn >= o.fromOn, { path: ["toOn"], message: "refusal.lastBeforeFirst" });
export type CaseOrderPropose = z.infer<typeof caseOrderProposeSchema>;
export const caseOrderDecideSchema = z
  .object({
    approve: z.boolean(),
    inNameOf: caseAuthoritySchema,
    reasons: words(4000).default(""),
    /** The day it was decided; now, when left out. */
    at: iso.optional(),
    /** For the anti-ragging committee: who was there, by the id of their seat. */
    memberIds: z.array(id).max(40).optional(),
    /** The paper of the governing body or the disciplinary authority, just uploaded by the caller. */
    fileId: words(200).nullable().optional(),
  })
  .refine((o) => o.approve || o.reasons.length >= 4, { path: ["reasons"], message: "caseOrders.refuseReasons" });
export type CaseOrderDecide = z.infer<typeof caseOrderDecideSchema>;
/** An appeal entered, or its result. `to` names the authority in the college's own words; it is left out for ragging, whose appeals go to the Vice-Chancellor (grievanceAppealTo). */
export const caseAppealSchema = z.object({ partyId: id.nullable().default(null), to: words(200).min(2).optional(), /** It went to a court or tribunal, and not to the college's own authority. */ tribunal: z.boolean().optional(), at: iso, note: words(4000).default(""), fileId: words(200).nullable().default(null) });
export type CaseAppeal = z.infer<typeof caseAppealSchema>;
/** `partyId`: whose appeal it answers; it may be left out while one runs alone. */
export const caseAppealResultSchema = z.object({ partyId: id.nullable().optional(), at: iso, orderStands: z.boolean(), note: words(4000).default(""), fileId: words(200).nullable().default(null) });
export type CaseAppealResult = z.infer<typeof caseAppealResultSchema>;
/** Null lifts a hold: `lift` names whose request has ended, and may be left out while one stands alone. */
export const caseHoldSaveSchema = z
  .object({ hold: caseHoldSchema.nullable(), lift: caseHoldSchema.optional(), at: iso, note: words(1000).default("") })
  .refine((h) => h.hold === null || h.lift === undefined, { path: ["lift"], message: "one" });
export type CaseHoldSave = z.infer<typeof caseHoldSaveSchema>;
/** A matter of discipline, opened by the office; it may name the incident it comes from, whose words are not copied. */
export const caseDisciplineOpenSchema = z.object({ studentMembershipId: id, charge: words(4000).min(10), incidentId: id.nullable().default(null), incidentOn: realDateKey.nullable().default(null), receivedAt: iso.optional() });
export type CaseDisciplineOpen = z.infer<typeof caseDisciplineOpenSchema>;

const dayView = z.object({ code: z.string(), dueOn: z.string(), dueAt: z.string().nullable(), whose: z.enum(["COLLEGE", "PARTY"]), doneOn: z.string().nullable(), late: z.boolean() });
export const caseRowSchema = z.object({ id: z.string(), reference: z.string(), kind: z.string(), state: z.string(), receivedOn: z.string(), closedOn: z.string().nullable(), next: dayView.nullable(), waitsForAbout: z.boolean(), /** The head sees no more of it yet than that somebody asked for two people to be kept apart. */ relief: z.boolean().optional(), /** A proposal stands in a complaint that the reader decides. */ waitsForYou: z.boolean().optional(), /** A decision is awaited: in a complaint, the committee's report is with the college; in discipline, a punishment is proposed. */ waitsForDecision: z.boolean().optional() });
export type CaseRow = z.infer<typeof caseRowSchema>;
/** GET /api/v1/cases: no name stands in the list. */
export const caseListSchema = z.object({ items: z.array(caseRowSchema), seats: z.array(z.string()), canEnter: z.array(z.string()), /** There is another page (CASES_SHOWN to a page): the open cases come first, then the newest. */ more: z.boolean().optional() });
export type CaseList = z.infer<typeof caseListSchema>;

export const casePersonSchema = z.object({ id: z.string(), part: z.string(), name: z.string(), hasAccount: z.boolean(), student: z.boolean().nullable(), /** Entered by mistake, they may still be taken off the case. */ mayGo: z.boolean().optional() });
export const caseStepSchema = z.object({ id: z.string(), code: z.string(), at: z.string(), partyId: z.string().nullable(), note: z.string(), fileId: z.string().nullable(), sat: z.array(z.string()), by: z.string().nullable(), struck: z.object({ at: z.string(), by: z.string().nullable(), reason: z.string() }).nullable(), /** Its words, paper and person are the committee's alone. */ withheld: z.boolean().optional(), /** Of a hold put or lifted: whose request (CASE_HOLDS). */ hold: z.string().optional(), /** CASE_WARNINGS */ warnings: z.array(z.string()).optional() });
export const caseOrderSchema = z.object({ id: z.string(), partyId: z.string().nullable(), actionCode: z.string(), relief: z.boolean(), fromOn: z.string().nullable(), toOn: z.string().nullable(), reasons: z.string(), state: z.string(), proposedBy: z.string().nullable(), proposedAt: z.string(), decidedBy: z.string().nullable(), decidedAt: z.string().nullable(), inNameOf: z.string().nullable(), note: z.string() });
export const caseReadRowSchema = z.object({ by: z.string(), seat: z.string(), what: z.string(), at: z.string() });
/** GET /api/v1/cases/{id}: written down as an opening before it is answered. */
export const caseDetailSchema = caseRowSchema.extend({
  seat: z.string(),
  receivedAt: z.string(),
  receivedHow: z.string(),
  incidentOn: z.string().nullable(),
  lateReason: z.string(),
  charge: z.string(),
  /** Discipline alone: the incident the office named as its origin. */
  incidentId: z.string().nullable().optional(),
  text: z.string(),
  attachmentFileId: z.string().nullable(),
  finding: z.string().nullable(),
  hold: z.string().nullable(),
  /** Everybody who asks for it to be kept now, the longest standing first; `hold` is the first of them. */
  holds: z.array(z.string()).optional(),
  people: z.array(casePersonSchema),
  steps: z.array(caseStepSchema),
  orders: z.array(caseOrderSchema),
  days: z.array(dayView),
  /** What the reader may do now, by step code or by the name of the form. */
  may: z.array(z.string()),
  /** The office, of a ragging complaint that names the principal while nobody on the committee can act: it enters that the police and the two offices were told, and is shown nothing else, so the words, people and orders here are empty. */
  policeAlone: z.boolean().optional(),
  /** Who has looked in; for the head and the presiding member alone. */
  reads: z.array(caseReadRowSchema).optional(),
  /** Older openings than these stand in the case. */
  readsMore: z.boolean().optional(),
  /** CASE_WARNINGS */
  warnings: z.array(z.string()).optional(),
  /** The committee as it can be named for a hearing. `waits`: confirmed by somebody named in the case, and not let in yet by the presiding member. For the committee, and in a ragging case for whoever opens it, as they may enter its decision and who was there. */
  members: z.array(z.object({ id: z.string(), name: z.string(), seat: z.string(), waits: z.boolean(), /** Entered by name, without an account. */ byName: z.boolean().optional() })).optional(),
});
export type CaseDetail = z.infer<typeof caseDetailSchema>;

/** How many cases a page of the list holds. */
export const CASES_SHOWN = 50;
export const caseListQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) });
/** The college's accounts by name, for "whom is it about". Sent as a body, so that no name stands in an address. */
export const casePeopleFindSchema = z.object({ q: words(80).min(2) });
export const casePeopleFoundSchema = z.object({ items: z.array(z.object({ membershipId: z.string(), name: z.string(), role: z.string(), /** The student's code, or the post. */ detail: z.string().nullable() })), more: z.boolean() });
export type CasePeopleFound = z.infer<typeof casePeopleFoundSchema>;
/** The internal committee's reasons for taking a complaint between three and six months after the incident. */
export const caseLateSchema = z.object({ reason: words(2000).min(4) });
/**
 * TYPED_NAME: somebody was named without an account, and nobody can be shut out by a typed name. NOBODY_COMPLAINED_OF:
 * the complaint names nobody. FEWER_THAN_THREE and NO_PRESIDING: a hearing the Act's rules (r. 7(7)) want at least three
 * at, the presiding member among them; without that member it does not count, and on the case itself NO_PRESIDING says
 * that no hearing will count until the college nominates another. NO_HEARING: a finding with no hearing that counts.
 * LATE_REASON and LATE_AFTER: received more than three, or six, months after the incident. POLICE_FIRST: the complainant
 * is under 18, and the copy and the hearing wait.
 */
export const CASE_WARNINGS = ["TYPED_NAME", "NOBODY_COMPLAINED_OF", "FEWER_THAN_THREE", "NO_PRESIDING", "NO_HEARING", "LATE_REASON", "LATE_AFTER", "POLICE_FIRST"] as const;
export type CaseWarning = (typeof CASE_WARNINGS)[number];
/** What every write to a case answers. No words: whoever wrote may no longer be somebody who can open it. */
export const caseWrittenSchema = z.object({ ok: z.literal(true), id: z.string(), reference: z.string().optional(), warnings: z.array(z.string()) });
export type CaseWritten = z.infer<typeof caseWrittenSchema>;

/**
 * GET /api/v1/cases/{id}/orders: what was asked, proposed and ordered, and what the reader may do about it. No witness is
 * among its people. `reliefOnly`: the head before the report, who is shown only the request to keep two people apart.
 */
export const caseOrdersSchema = z.object({
  id: z.string(),
  reference: z.string(),
  reliefOnly: z.boolean(),
  people: z.array(casePersonSchema),
  asked: z.array(z.object({ at: z.string(), partyId: z.string().nullable(), note: z.string() })),
  items: z.array(caseOrderSchema),
  hold: z.string().nullable(),
  /** Everybody who asks for it to be kept now, the longest standing first; `hold` is the first of them. */
  holds: z.array(z.string()).optional(),
  /** PROPOSE, APPEAL, APPEAL_RESULT, HOLD. */
  may: z.array(z.string()),
  /** The proposals the reader may decide, and in whose name; those of their own they may take back. */
  mayDecide: z.array(z.string()),
  inNameOf: z.array(z.string()),
  mayTakeBack: z.array(z.string()),
});
export type CaseOrders = z.infer<typeof caseOrdersSchema>;

/* ------------------------------------------------------- the party's page */

/** Whom the form offers for "is it about one of these people?". `post`: PRINCIPAL, COMMITTEE or OFFICE. `reads`: they would read such a complaint today; with every one of those named, nobody here would. */
export const complaintPersonSchema = z.object({ membershipId: z.string(), name: z.string(), post: z.string(), reads: z.boolean() });
export type ComplaintPerson = z.infer<typeof complaintPersonSchema>;
/** GET /api/v1/voice/cases: a case as the complainant or the person complained of reads it. No witness is named here, and the person complained of has no row before the copy is sent. */
export const partyCaseSchema = z.object({
  id: z.string(),
  reference: z.string(),
  kind: z.string(),
  part: z.string(),
  state: z.string(),
  /** The report is with the college, which decides now. */
  waitsForDecision: z.boolean().optional(),
  /** The complaint's own words. To the person complained of for ragging, what the committee wrote for them in its place, or nothing. */
  text: z.string(),
  attachmentFileId: z.string().nullable(),
  /** Who complained; to the person complained of for harassment alone. For ragging the rules protect whoever reports it. */
  complainant: z.string().optional(),
  receivedOn: z.string(),
  steps: z.array(z.object({ code: z.string(), on: z.string(), note: z.string(), fileId: z.string().nullable(), /** Of an appeal's result: STANDS or FALLS. */ result: z.string().optional() })),
  finding: z.string().nullable(),
  orders: z.array(z.object({ actionCode: z.string(), relief: z.boolean(), fromOn: z.string().nullable(), toOn: z.string().nullable(), reasons: z.string(), state: z.string(), inNameOf: z.string().nullable(), /** What is meant, where the action's name does not say it; to the person the order is about. */ note: z.string().optional() })),
  days: z.array(dayView),
  /** The complainant of a complaint made before the case desk is asked whom it is about; the committee reads nothing until then. */
  askAbout: z.object({ people: z.array(complaintPersonSchema) }).nullable(),
  mayReply: z.boolean(),
  mayAppeal: z.boolean(),
  /** To whom: EXECUTIVE_AUTHORITY, VICE_CHANCELLOR, or TRIBUNAL, an employee's way under the Act once the thirty days are over. */
  appealTo: z.string().nullable(),
  /** What the office or the principal answered before there was a case desk; to the complainant. */
  response: z.string().optional(),
  /** For the complainant of an open complaint. LOCAL_COMMITTEE: harassment, and it is about the principal. OUTSIDE: everybody who could read it is named in it, so nobody here does. */
  advice: z.array(z.string()).optional(),
});
export type PartyCase = z.infer<typeof partyCaseSchema>;
export const partyCasesSchema = z.object({
  items: z.array(partyCaseSchema),
  /** Older ones than these stand too. */
  more: z.boolean().optional(),
  /** The two kinds of which the reader may make a complaint, with whom each form offers; left out where they may not, or while the quality module is off. */
  form: z.array(z.object({ kind: z.enum(COMPLAINT_CASE_KINDS), people: z.array(complaintPersonSchema) })).optional(),
});
export type PartyCases = z.infer<typeof partyCasesSchema>;
export const partyReplySchema = z.object({ text: words(8000).min(2), fileId: words(200).nullable().default(null) });
export const partyAppealSchema = z.object({ note: words(4000).min(2), fileId: words(200).nullable().default(null) });

/* ------------------------------------------------------ yearly figures */

/** Numbers alone, for the yearly report (Act of 2013, s. 21 and 22; r. 14). */
export const caseYearSchema = z.object({ year: z.number().int(), /** The day the pending are counted on: the year's last, or today while it runs. */ asOf: z.string().optional(), kinds: z.array(z.object({ kind: z.string(), received: z.number().int(), disposed: z.number().int(), pendingOver90: z.number().int(), workshops: z.number().int(), actions: z.array(z.object({ actionCode: z.string(), count: z.number().int() })) })) });
export type CaseYear = z.infer<typeof caseYearSchema>;

/* ------------------------------------------------- printed papers (piece printouts) */

/** The papers a case prints: the copy of the complaint for the other side, a call to a hearing, the cover of the committee's report, the notice to show cause, an order, and the reply where ragging was not upheld. */
export const CASE_PAPERS = ["COPY", "HEARING_NOTICE", "REPORT_COVER", "SHOW_CAUSE", "ORDER", "NOT_UPHELD"] as const;
export type CasePaperCode = (typeof CASE_PAPERS)[number];
const printLanguage = z.enum(["en", "hi", "mr"]).optional();
/** GET /api/v1/cases/{id}/print. `about`: the step or the order it is of; `to`: whom it goes to, a person of the case. Either may be left out while there is one. No language: the reader's own. */
export const casePrintQuerySchema = z.object({ paper: z.enum(CASE_PAPERS), about: id.optional(), to: id.optional(), language: printLanguage });
export type CasePrintQuery = z.infer<typeof casePrintQuerySchema>;
/** GET /api/v1/cases/yearly. The numbers, or with `as=pdf` the sheet of them. */
export const caseYearQuerySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100), as: z.enum(["json", "pdf"]).default("json"), language: printLanguage });
/* ------------------------------------------------- end of the printed papers */

/* --------------------------------------------------- the code of conduct */

export const CONDUCT_SIGNED_HOW = ["APP", "PAPER"] as const;
export const conductSignedHowSchema = z.enum(CONDUCT_SIGNED_HOW);
/** A new version, in words or as a file; it asks every student again from its first day. */
export const conductCodeSaveSchema = z.object({ firstDay: realDateKey, text: words(60_000).default(""), fileId: words(200).nullable().default(null) }).refine((c) => c.text.length >= 20 || c.fileId !== null, { path: ["text"], message: "conduct.refuseShort" });
export const conductSignSchema = z.object({ codeId: id });
/** The office marks students as having signed on paper. */
export const conductPaperSchema = z.object({ codeId: id, studentMembershipIds: z.array(id).min(1).max(500), signedOn: realDateKey });
export const conductVersionSchema = z.object({ id: z.string(), version: z.number().int(), firstDay: z.string(), text: z.string(), fileId: z.string().nullable(), signed: z.number().int().optional() });
export const conductSchema = z.object({
  current: conductVersionSchema.nullable(),
  versions: z.array(conductVersionSchema),
  /** The reader's own signature under the current version; null while they have none, or are no student. */
  mine: z.object({ signedOn: z.string(), how: z.string() }).nullable(),
  mustSign: z.boolean(),
  canWrite: z.boolean(),
  /** Students of the college who have not signed the current version; for the office and the principal, like `signed`. */
  waiting: z.number().int().optional(),
  /** Older versions than these stand in the college's record. */
  versionsMore: z.boolean().optional(),
});
export type Conduct = z.infer<typeof conductSchema>;
/** Who has signed a version, class by class. Without a class: the students who are in none. */
export const conductSignersQuerySchema = z.object({ codeId: id, classId: id.optional() });
export const conductSignersSchema = z.object({
  codeId: z.string(),
  classId: z.string().nullable(),
  /** `markedBy`: who of the office marked a signature on paper. */
  items: z.array(z.object({ studentMembershipId: z.string(), name: z.string(), studentCode: z.string().nullable(), signedOn: z.string().nullable(), how: z.string().nullable(), markedBy: z.string().nullable() })),
  /** The class holds more students than are read here. */
  more: z.boolean(),
});
export type ConductSigners = z.infer<typeof conductSignersSchema>;
/** How many students the office marked just now; the ones who had signed before are left as they were. */
export const conductPaperDoneSchema = z.object({ ok: z.literal(true), marked: z.number().int() });
