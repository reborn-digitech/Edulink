import "server-only";
import {
  ADMISSION_QUOTAS,
  AICTE_REFUND_DAYS,
  COLLEGE_CATEGORIES,
  DOCUMENTS_BY_CATEGORY,
  FEE_GROUP_OF_CATEGORY,
  REFUND_FLAT_KEEP_PAISE,
  REFUND_PROCESSING,
  REFUND_SLABS,
  SCRUTINY_DOCUMENTS,
  SEAT_KINDS,
  SEAT_SHARES,
  refundRuleOf,
  refundRulesSchema,
  type AdmissionQuota,
  type AdmissionRoundKind,
  type AdmissionRoundView,
  type CollegeApplicationStatus,
  type CollegeApplicationView,
  type RefundsAwaiting,
  type CollegeCategory,
  type RefundRule,
  type RefundRules,
  type RefundSlabCode,
  type ScrutinyDocument,
  type SeatKind,
  type SeatPlan,
  type SeatShare,
  type SocialCategory,
} from "@edulink/contracts";
import { db } from "./db";
import { AccessError } from "./access-error";
import { RuleRefusal } from "./rule-refusal";
import { audit } from "./audit";
import { letterSeatsIn } from "./approvals";
import { approvedSeats, lettersMissing, seatBodyWords, sessionWords, typedSeats } from "./approval-seats";
import { readJson, writeJson } from "./json";
import { addDaysToKey, formatDateKey, isDateKey, todayKey } from "./dates";
import { markOfNewAccount } from "./under-eighteen";
import { COLLEGE_MIN_AGE, collegeBirthdateProblem } from "./birthdate-rules";
import { parseCsvRecords, toCsv } from "./csv";
import { studentCode } from "./codes";
import { normalisePhone } from "./phone";
import { HANDLE_DOMAIN } from "./login-name";
import { regenerateDemands, dateToDay, DEMAND_ORDER, type CarriedDeposit, type DemandLine } from "./fees";
import { recordCounterPayment } from "./fees-payments";
import { issueFirstSignIn } from "./first-signin";
import { syncGradeLevel } from "./grade-level";
import { collegeDesk, type Desk } from "./college-office";
import { carriesYear, nextAdmissionNumber, yearsOfAdmission } from "./admission-number";
import { categoriesOffered, categoryOnRecord, categoryWords, feeGroupFor, isSeatKind, isSeatShare, oldCodeOfSeat, oldSeatsOfPlan, quotaForSeat, readAllotmentCells, readSeatPlan, recordedCategory, seatPlanLines, seatWords, shareWords } from "./category-seat";
import { createEnrolment } from "./programme-enrolment";
import { getT } from "./i18n/server";
import { blankTextsOfLeavers, familyGuardiansOfPupil } from "./text-retention";
import type { ActiveContext } from "./session";
import type { Role } from "./constants";
import type { Translate, TranslationKey } from "./i18n/dictionary";

/**
 * COLLEGE ADMISSIONS (module ADMISSIONS; the owner's college plan of
 * 4 October 2026). The school's admissions (admissions.ts — a cycle, a
 * family's form, an entrance test) are untouched and ungated; this is the
 * college's road, which starts from somebody else's list.
 *
 * THE ROUND. Maharashtra's State CET Cell allots seats in three CAP rounds;
 * the college then fills what is left in an institute-level round, and a
 * non-professional programme admits on its own merit list. The office opens
 * a round with its seats by kind (category-seat.ts) and imports the CET Cell's
 * allotment list for it as pasted from the portal, in the Cell's column
 * order (CAP_SHEET_COLUMNS). The CET application id is unique per round, so
 * importing the same list twice adds nothing.
 *
 * THE APPLICATION moves APPLIED → SCRUTINY → OFFERED → FEE_DUE → ADMITTED:
 * the applicant's own category and the seat, two separate facts, from which
 * the fee group is worked out (`category`, until a fee is asked);
 * every document that group requires (DOCUMENTS_BY_CATEGORY, with the gap
 * and migration certificates for a candidate who must show them) verified
 * against an uploaded file; the anti-ragging undertaking recorded from the
 * student AND a parent (the UGC's 2009 regulations; the antiragging.in
 * portal stays the legal record, as the screen says); the offer, which reads
 * the admission fee off the category's fee structure for the first year; the
 * fee received at the college's own counter or bank and recorded; the seat.
 *
 * THE SEAT IS ONE TRANSACTION: the student's account and STUDENT
 * membership, the pupil record with the college's fields (PRN, APAAR id, ABC
 * id, category, the student's own phone and email, round, year of entry,
 * never Aadhaar), the ProgrammeEnrolment (programme-enrolment.ts, its one
 * writer), the academic seat
 * (StudentProgramme, the academics module's, when the programme has a
 * scheme), the fee plan by category with its demands. Anything refused
 * inside it — an APAAR id already on another student — undoes all of it.
 * The admission fee is then written on the ledger as the counter payment it
 * was, against the first term's demand, so the receipt and the ledger agree.
 *
 * CANCELLATION AND REFUND. A cancelled seat's refund follows the rule the
 * office confirmed for its round (REFUND_RULES), and no other: the slabs of the UGC's 2018 notification,
 * measured from the formally notified last date of admission, the UGC's
 * 2024-25 policy or the technical council's; the caution deposit comes back whole.
 * The refund is RECORDED — the slab, the amount, later the bank's reference
 * — and paid by the college from its own account (decision 0003).
 */

const OFFICE_WRITE: readonly Role[] = ["ADMIN"];
const OFFICE_READ: readonly Role[] = ["ADMIN", "PRINCIPAL"];
const MONEY_DESK: readonly Role[] = ["ADMIN", "ACCOUNTS"];

const desk = (ctx: ActiveContext, roles: readonly Role[] = OFFICE_WRITE) => collegeDesk(ctx, roles, "ADMISSIONS");

type Doc = { required: boolean; fileId: string | null; status: "PENDING" | "VERIFIED" | "REJECTED"; note: string | null };
type Docs = Partial<Record<ScrutinyDocument, Doc>>;

/* -------------------------------------------------------------------------- */
/* Pure rules                                                                  */
/* -------------------------------------------------------------------------- */

/** The documents an applicant of this category must show, with the extras the office named. */
export function requiredDocuments(category: CollegeCategory, extra: readonly ScrutinyDocument[] = []): ScrutinyDocument[] {
  return [...new Set([...DOCUMENTS_BY_CATEGORY[category], ...extra])];
}

/** Scrutiny is complete when every required document is VERIFIED against a file. */
export function scrutinyComplete(docs: Docs): boolean {
  const required = Object.entries(docs).filter(([, d]) => d?.required);
  return required.length > 0 && required.every(([, d]) => d!.status === "VERIFIED" && Boolean(d!.fileId));
}

/** What a cancellation may name of its round's rule and days (they must be the round's), and what belongs to the one seat. */
type RefundDays = { lastDateKey?: string; wholeUntilKey?: string; flatUntilKey?: string; classesStartKey?: string };
type SeatRefill = { seatRefilled?: boolean; refilledSharePaise?: number };

/**
 * The refund the rule allows for fees paid, on a cancellation dated
 * `cancelKey`. The caution deposit is outside every rule and comes back
 * whole. A rule without a day it is read by on that date is refused, never
 * worked out on another rule.
 */
export function refundFor(input: { rule: RefundRule; paidPaise: number; cautionPaise: number; cancelKey: string } & RefundDays & SeatRefill): { slab: RefundSlabCode; percent: number; processingPaise: number; refundPaise: number } {
  const fee = Math.max(0, input.paidPaise - input.cautionPaise);
  const keeping = (slab: RefundSlabCode, keepPaise: number) => {
    const kept = Math.min(fee, keepPaise);
    return { slab, percent: 100, processingPaise: kept, refundPaise: fee - kept + Math.max(0, input.cautionPaise) };
  };
  if (input.rule === "UGC_2024") {
    const { wholeUntilKey: whole, flatUntilKey: flat } = input;
    if (!whole) throw new AccessError("collegeOffice.refuseRefundUgcDays");
    if (input.cancelKey <= whole) return keeping("UGC_WHOLE", 0);
    if (!flat) throw new AccessError("collegeOffice.refuseRefundUgcDays");
    if (input.cancelKey <= flat) return keeping("UGC_LESS_1000", REFUND_FLAT_KEEP_PAISE);
  }
  if (input.rule === "AICTE") {
    if (!input.classesStartKey) throw new AccessError("collegeOffice.refuseRefundStart");
    if (input.cancelKey < input.classesStartKey) return keeping("AICTE_BEFORE_START", REFUND_FLAT_KEEP_PAISE);
    // After classes begin the council's clause turns on the one seat: filled again, all but Rs 1,000 and a share; not filled, the deposit alone.
    const share = input.refilledSharePaise;
    const refilled = input.seatRefilled ?? (share !== undefined ? true : null);
    if (refilled === null || refilled !== (share !== undefined)) throw new AccessError("collegeOffice.refuseRefundAfterStart");
    if (share === undefined) return { slab: "AICTE_SEAT_NOT_FILLED", percent: 0, processingPaise: 0, refundPaise: Math.max(0, input.cautionPaise) };
    return keeping("AICTE_SEAT_REFILLED", REFUND_FLAT_KEEP_PAISE + share);
  }
  if (!input.lastDateKey) throw new AccessError("collegeOffice.refuseRefundLastDay");
  const daysBefore = Math.round((Date.parse(`${input.lastDateKey}T00:00:00Z`) - Date.parse(`${input.cancelKey}T00:00:00Z`)) / 86_400_000);
  let slab: (typeof REFUND_SLABS)[number];
  if (daysBefore >= 15) slab = REFUND_SLABS[0];
  else if (daysBefore >= 0) slab = REFUND_SLABS[1];
  else if (-daysBefore <= 15) slab = REFUND_SLABS[2];
  else if (-daysBefore <= 30) slab = REFUND_SLABS[3];
  else slab = REFUND_SLABS[4];
  const gross = Math.round((fee * slab.percent) / 100);
  const processingPaise = slab.processing ? Math.min(REFUND_PROCESSING.capPaise, Math.round((fee * REFUND_PROCESSING.percent) / 100)) : 0;
  return { slab: slab.code, percent: slab.percent, processingPaise, refundPaise: Math.max(0, gross - processingPaise) + Math.max(0, input.cautionPaise) };
}

/** The CET Cell's category column as the college's fee category; null for what is not one. */
export function cetCategory(raw: string): CollegeCategory | null {
  const v = raw.trim().toUpperCase().replace(/[\s.-]+/g, "");
  if ((COLLEGE_CATEGORIES as readonly string[]).includes(v)) return v as CollegeCategory;
  if (["GENERAL", "GEN", "GOPEN", "LOPEN"].includes(v)) return "OPEN";
  if (["VJ", "NT1", "NT2", "NT3", "NTB", "NTC", "NTD", "VJA", "DTA", "VJDT"].includes(v)) return "VJNT";
  if (v === "SEBC") return "OBC";
  return null;
}

/** The fee group two facts give, as far as they are known: by the seat where it has a fee of its own, else by the applicant's own group; null where neither says it. */
function feeGroupNow(socialCategory: SocialCategory | null, seatKind: SeatKind | null): CollegeCategory | null {
  if (seatKind) return feeGroupFor(socialCategory, seatKind);
  return socialCategory ? FEE_GROUP_OF_CATEGORY[socialCategory] : null;
}

/** The gender column of the list, as the record codes it; null for a blank or a word this does not know. */
export function cetGender(raw: string): "M" | "F" | "T" | null {
  const v = raw.trim().toUpperCase().replace(/[^A-Z]/g, "");
  if (v === "M" || v === "MALE") return "M";
  if (v === "F" || v === "FEMALE") return "F";
  return ["T", "TG", "TRANSGENDER"].includes(v) ? "T" : null;
}

/** The quota a round fills, read with the seat type when the CET Cell names a scheme in it (TFWS). */
export function quotaFor(kind: AdmissionRoundKind, seatType: string): AdmissionQuota {
  if (/TFWS/i.test(seatType)) return "TFWS";
  if (kind.startsWith("CAP")) return "CAP";
  if (/MANAG/i.test(seatType)) return "MANAGEMENT";
  if (/NRI/i.test(seatType)) return "NRI";
  return "INSTITUTE";
}

/* -------------------------------------------------------------------------- */
/* Rounds                                                                      */
/* -------------------------------------------------------------------------- */

const seatsOf = (raw: string): Record<string, number> => readJson<Record<string, number>>(raw, {});

/** The refund rule and the announced days a round keeps; null where it names none. */
export function refundRulesOf(raw: string | null): RefundRules | null {
  const read = refundRulesSchema.safeParse(readJson<unknown>(raw, null));
  return read.success && Object.keys(read.data).length > 0 ? read.data : null;
}

/** The round's rule and days as the seat of a programme under `regulator` follows them. A round whose rule is not confirmed is refused, and so is a request that names another rule or another day. */
function followedRule(rules: RefundRules | null, regulator: string | null, named: { rule?: RefundRule } & RefundDays = {}): { rule: RefundRule } & RefundDays {
  const rule = refundRuleOf(rules, regulator);
  if (!rules || !rule) throw new AccessError("collegeOffice.refuseRefundNoRule");
  const follows = { rule, lastDateKey: rules.lastDateKey, wholeUntilKey: rules.wholeUntilKey, flatUntilKey: rules.flatUntilKey, classesStartKey: rules.classesStartKey };
  for (const k of ["rule", "lastDateKey", "wholeUntilKey", "flatUntilKey", "classesStartKey"] as const) if (named[k] !== undefined && named[k] !== follows[k]) throw new AccessError("collegeOffice.refuseRefundOther");
  return follows;
}

/** The rules as they are stored. A day may still be missing (the university has not announced it); the two in the wrong order are refused. */
function refundRulesJson(rules: RefundRules | null): string | null {
  if (!rules || Object.values(rules).every((v) => !v)) return null;
  if (rules.wholeUntilKey && rules.flatUntilKey && rules.flatUntilKey < rules.wholeUntilKey) throw new AccessError("collegeOffice.refuseRefundDays");
  return writeJson(rules);
}

/**
 * THE ROUND CLOSES AFTER ITS CLOSING DAY (TA-572, the owner's decision of 14 November 2026). The office types a
 * closing day; saveRound stores it as 23:59:59 UTC of that day, so the day is the stored instant's UTC date, and the
 * round is CLOSED once the college's own today (todayKey in its time zone) is past it: at the college's midnight,
 * not at 05:29 the next morning in India when the stored instant passes. Worked out whenever a round is read; the
 * stored status is not relied on (nothing but the fixtures ever wrote it). After the closing day the office pastes no
 * new allotment list and types no new application; a row already imported still becomes an application, with no end
 * date; entries before the opening day are not refused. To extend a round the office changes its dates
 * (saveRoundDates), and moving the closing day to yesterday closes it.
 */
export function roundClosingDay(closesAt: Date): string {
  return closesAt.toISOString().slice(0, 10);
}

export function roundStatusOn(closesAt: Date, today: string): "OPEN" | "CLOSED" {
  return today > roundClosingDay(closesAt) ? "CLOSED" : "OPEN";
}

async function collegeToday(schoolId: string): Promise<string> {
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { timezone: true } });
  return todayKey(timezone);
}

/** Refuses a new list or a typed application once the round's closing day is past, naming the day. */
async function assertRoundTakesNew(schoolId: string, round: { closesAt: Date }): Promise<void> {
  if (roundStatusOn(round.closesAt, await collegeToday(schoolId)) === "OPEN") return;
  throw new AccessError("collegeOffice.refuseRoundClosedOn", "FORBIDDEN", { date: formatDateKey(roundClosingDay(round.closesAt), { day: "2-digit", month: "2-digit", year: "numeric" }) });
}

/** A round's two days, the closing day on or after the opening day. */
function assertRoundDays(opensOn: string, closesOn: string): void {
  if (!isDateKey(opensOn) || !isDateKey(closesOn)) throw new AccessError("collegeOffice.refuseDates");
  if (closesOn < opensOn) throw new AccessError("collegeOffice.refuseRoundDates", "FORBIDDEN", { opens: formatDateKey(opensOn, { day: "2-digit", month: "2-digit", year: "numeric" }) });
}

type RoundRow = { id: string; programmeId: string | null; intakeYear: number; kind: string; name: string; opensAt: Date; closesAt: Date; seatsJson: string; seatPlanJson: string | null; refundRulesJson: string | null; _count: { allotments: number; applications: number } };

function roundView(r: RoundRow, admitted: number, today: string): AdmissionRoundView {
  return {
    id: r.id,
    programmeId: r.programmeId,
    intakeYear: r.intakeYear,
    kind: r.kind as AdmissionRoundKind,
    name: r.name,
    opensAt: r.opensAt.toISOString(),
    closesAt: r.closesAt.toISOString(),
    seats: seatsOf(r.seatsJson),
    seatPlan: readSeatPlan(r.seatPlanJson),
    refundRules: refundRulesOf(r.refundRulesJson),
    status: roundStatusOn(r.closesAt, today),
    allotments: r._count.allotments,
    applications: r._count.applications,
    admitted,
  };
}

export async function listRounds(ctx: ActiveContext): Promise<{ rounds: AdmissionRoundView[] }> {
  const d = await desk(ctx, OFFICE_READ);
  const rows = await db.admissionRound.findMany({
    where: { schoolId: d.schoolId },
    orderBy: [{ intakeYear: "desc" }, { opensAt: "asc" }],
    include: { _count: { select: { allotments: true, applications: true } } },
  });
  const admitted = await db.collegeApplication.groupBy({ by: ["roundId"], where: { schoolId: d.schoolId, status: "ADMITTED" }, _count: { _all: true } });
  const byRound = new Map(admitted.map((a) => [a.roundId, a._count._all]));
  const today = await collegeToday(d.schoolId);
  return { rounds: rows.map((r) => roundView(r, byRound.get(r.id) ?? 0, today)) };
}

async function programmeOf(schoolId: string, programmeId: string) {
  const p = await db.programme.findFirst({ where: { id: programmeId, schoolId, archivedAt: null }, select: { id: true, code: true, name: true } });
  if (!p) throw new AccessError("collegeOffice.refuseProgramme");
  return p;
}

export async function saveRound(ctx: ActiveContext, input: { programmeId?: string | null; intakeYear: number; kind: AdmissionRoundKind; name: string; opensOn: string; closesOn: string; seats: Partial<Record<CollegeCategory, number>>; seatPlan?: SeatPlan; refundRules?: RefundRules | null }, opts: { keepConfirmedRefund?: boolean } = {}): Promise<{ id: string }> {
  const d = await desk(ctx);
  if (input.programmeId) await programmeOf(d.schoolId, input.programmeId);
  assertRoundDays(input.opensOn, input.closesOn);
  // The plan by kind says the seats; the ten old codes are written beside it for a phone in use. Old seats sent alone clear the plan, so the two never disagree.
  const seats = input.seatPlan ? oldSeatsOfPlan(input.seatPlan) : Object.fromEntries(Object.entries(input.seats).filter(([k, v]) => (COLLEGE_CATEGORIES as readonly string[]).includes(k) && Number.isInteger(v) && (v as number) >= 0));
  const existing = await db.admissionRound.findFirst({ where: { schoolId: d.schoolId, intakeYear: input.intakeYear, kind: input.kind, name: input.name.trim() }, select: { id: true, programmeId: true, refundRulesJson: true } });
  const had = refundRulesOf(existing?.refundRulesJson ?? null);
  // A rule was confirmed for the programme the round had: with another programme the days stay and the rule is to be confirmed again.
  const kept = had?.rule && existing?.programmeId !== (input.programmeId ?? null) ? { ...had, rule: undefined } : had;
  // The desk's form opens a round, and typed again for one already there it corrects the seats: what is confirmed on that round is not typed over, and a day it still lacks is taken.
  const typed = input.refundRules;
  const filled = kept && { ...kept, lastDateKey: kept.lastDateKey ?? typed?.lastDateKey, wholeUntilKey: kept.wholeUntilKey ?? typed?.wholeUntilKey, flatUntilKey: kept.flatUntilKey ?? typed?.flatUntilKey, classesStartKey: kept.classesStartKey ?? typed?.classesStartKey };
  const rules = typed === undefined ? kept : !opts.keepConfirmedRefund ? typed : kept?.rule || kept?.byCouncil ? filled : { ...kept, ...typed };
  const data = { programmeId: input.programmeId ?? null, opensAt: new Date(`${input.opensOn}T00:00:00Z`), closesAt: new Date(`${input.closesOn}T23:59:59Z`), seatsJson: writeJson(seats), seatPlanJson: input.seatPlan ? writeJson(input.seatPlan) : null, refundRulesJson: refundRulesJson(rules) };
  const row = existing
    ? await db.admissionRound.update({ where: { id: existing.id }, data, select: { id: true } })
    : await db.admissionRound.create({ data: { schoolId: d.schoolId, intakeYear: input.intakeYear, kind: input.kind, name: input.name.trim(), createdByUserId: d.userId, ...data }, select: { id: true } });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.round", targetType: "AdmissionRound", targetId: row.id, meta: { kind: input.kind, intakeYear: input.intakeYear, updated: Boolean(existing), ...(data.refundRulesJson === (existing?.refundRulesJson ?? null) ? {} : { refundBefore: had, refundAfter: rules }) } });
  return row;
}

async function roundOf(d: Desk, roundId: string) {
  const r = await db.admissionRound.findFirst({ where: { id: roundId, schoolId: d.schoolId } });
  if (!r) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  return r;
}

/**
 * A round's dates and nothing else (TA-572): the office extends a round, or closes it by moving the closing day to
 * yesterday, without retyping the seat table, the programme or the name (saveRound's whole-round form would, and a
 * blank seat table there switches the seat check off). The same dates again change nothing. Audited in the same
 * tenant transaction, with the days before and after.
 */
export async function saveRoundDates(ctx: ActiveContext, roundId: string, input: { opensOn: string; closesOn: string }): Promise<AdmissionRoundView> {
  const d = await desk(ctx);
  const round = await roundOf(d, roundId);
  assertRoundDays(input.opensOn, input.closesOn);
  const opensOnBefore = round.opensAt.toISOString().slice(0, 10);
  const closesOnBefore = roundClosingDay(round.closesAt);
  if (opensOnBefore !== input.opensOn || closesOnBefore !== input.closesOn) {
    await db.$tenantTransaction(async (raw) => {
      const tx = raw as typeof db;
      await tx.admissionRound.update({ where: { id: round.id }, data: { opensAt: new Date(`${input.opensOn}T00:00:00Z`), closesAt: new Date(`${input.closesOn}T23:59:59Z`) } });
      await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.roundDates", targetType: "AdmissionRound", targetId: round.id, meta: { opensOnBefore, closesOnBefore, opensOn: input.opensOn, closesOn: input.closesOn } }, tx);
    });
  }
  const row = await db.admissionRound.findFirstOrThrow({ where: { id: round.id, schoolId: d.schoolId }, include: { _count: { select: { allotments: true, applications: true } } } });
  const admitted = await db.collegeApplication.count({ where: { schoolId: d.schoolId, roundId: round.id, status: "ADMITTED" } });
  return roundView(row, admitted, await collegeToday(d.schoolId));
}

/**
 * A round's refund rule and its announced days, and nothing else, as its dates are changed above: a university announces
 * the days after the round is open. It is read when a seat of the round is cancelled; a refund already recorded is never
 * worked out again, and how many there are is answered. The same rule again changes nothing.
 */
export async function saveRoundRefundRules(ctx: ActiveContext, roundId: string, rules: RefundRules | null): Promise<{ recorded: number }> {
  const d = await desk(ctx);
  const round = await roundOf(d, roundId);
  const json = refundRulesJson(rules);
  const recorded = await refundsRecorded(d.schoolId, round.id);
  if (json === round.refundRulesJson) return { recorded };
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.admissionRound.update({ where: { id: round.id }, data: { refundRulesJson: json } });
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.roundRefund", targetType: "AdmissionRound", targetId: round.id, meta: { before: refundRulesOf(round.refundRulesJson), after: rules, recorded } }, tx);
  });
  return { recorded };
}

/** The round's cancelled seats that money had been paid on: a change of the round's rule leaves their refunds as recorded. */
export async function refundsRecorded(schoolId: string, roundId: string): Promise<number> {
  return db.collegeApplication.count({ where: { schoolId, roundId, refundRecordedAt: { not: null }, OR: [{ admissionFeePaidAt: { not: null } }, { refundPaise: { gt: 0 } }] } });
}

/**
 * The CET Cell's allotment list for a round, pasted: one row per allotted
 * candidate in CAP_SHEET_COLUMNS order, a heading row skipped whatever words it
 * uses (none of them holds a digit, and a serial or an application id does). The category
 * cell gives the applicant's category and the seat cell the seat, each blank
 * where its word is not known (readAllotmentCells), both kept word for word. A row with no
 * application id, no name or a category the Cell does not use is refused by
 * its line; a choice code no programme of the college carries is kept and
 * counted, for the office to see. A second import of the same list adds
 * nothing (the application id is unique per round).
 */
export async function importAllotments(ctx: ActiveContext, roundId: string, text: string): Promise<{ added: number; already: number; refused: { line: number; reason: string }[]; unmatchedProgramme: number }> {
  const d = await desk(ctx);
  const round = await roundOf(d, roundId);
  // No new list after the closing day (TA-572); the rows already imported stay and still become applications.
  await assertRoundTakesNew(d.schoolId, round);
  const programmes = await db.programme.findMany({ where: { schoolId: d.schoolId }, select: { id: true, code: true } });
  const matchProgramme = (choice: string): string | null => {
    const c = choice.trim().toUpperCase();
    if (!c) return round.programmeId;
    const exact = programmes.find((p) => p.code.toUpperCase() === c);
    if (exact) return exact.id;
    const tail = programmes.find((p) => p.code.length >= 3 && c.endsWith(p.code.toUpperCase()));
    return tail?.id ?? round.programmeId ?? null;
  };
  const { records, lineNumbers } = parseCsvRecords(text.includes("\t") ? text.replace(/\t/g, ",") : text);
  const refused: { line: number; reason: string }[] = [];
  const rows: { cetApplicationId: string; applicantName: string; programmeCode: string; programmeId: string | null; category: string; quota: string; meritNumber: number | null; socialCategory: string | null; seatKind: string | null; seatShare: string | null; gender: string | null; rawCategory: string; rawSeatType: string }[] = [];
  const seen = new Set<string>();
  records.forEach((cells, i) => {
    const line = lineNumbers[i] ?? i + 1;
    if (cells.every((c) => !c.trim())) return;
    // The heading row. A first row with a serial number or with no application id is a candidate's, to be refused by its line.
    if (i === 0 && (cells[1] ?? "").trim() && !/\d/.test(`${cells[0]}${cells[1]}`)) return;
    const [, applicationId = "", name = "", gender = "", category = "", seatType = "", choiceCode = "", meritNo = ""] = cells.map((c) => c.trim());
    if (!/^[A-Z0-9-]{4,30}$/i.test(applicationId)) return void refused.push({ line, reason: "applicationId" });
    if (name.length < 2) return void refused.push({ line, reason: "name" });
    const read = readAllotmentCells(category, seatType);
    // The fee group of the two facts read; a cell in the ten old codes (VJNT, MANAGEMENT) still says it by itself.
    const cat = feeGroupNow(read.socialCategory, read.seatKind) ?? cetCategory(category);
    if (!cat) return void refused.push({ line, reason: "category" });
    const programmeId = matchProgramme(choiceCode);
    // A round for one programme takes no row whose choice code is another programme's (TA-083): the round's seat
    // matrix is counted on its own programme, so such a row's applicant passed it without moving the count.
    if (round.programmeId && programmeId !== round.programmeId) return void refused.push({ line, reason: "programme" });
    if (seen.has(applicationId.toUpperCase())) return void refused.push({ line, reason: "duplicate" });
    seen.add(applicationId.toUpperCase());
    const merit = Number.parseInt(meritNo, 10);
    rows.push({ cetApplicationId: applicationId.toUpperCase(), applicantName: name.slice(0, 120), programmeCode: choiceCode.slice(0, 40), programmeId, category: cat, quota: read.seatKind ? quotaForSeat(round.kind as AdmissionRoundKind, read.seatKind) : quotaFor(round.kind as AdmissionRoundKind, seatType), meritNumber: Number.isFinite(merit) && merit > 0 ? merit : null, ...read, gender: cetGender(gender), rawCategory: category.slice(0, 60), rawSeatType: seatType.slice(0, 60) });
  });
  const created = rows.length ? await db.capAllotment.createMany({ data: rows.map((r) => ({ ...r, schoolId: d.schoolId, roundId: round.id, importedByUserId: d.userId })), skipDuplicates: true }) : { count: 0 };
  const result = { added: created.count, already: rows.length - created.count, refused, unmatchedProgramme: rows.filter((r) => !r.programmeId).length };
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.import", targetType: "AdmissionRound", targetId: round.id, meta: { added: result.added, already: result.already, refused: refused.length } });
  return result;
}

/** The admissions a round's seats are counted against: every round of its intake year, and its programme's alone where it names one. */
const intakeOf = (schoolId: string, round: { intakeYear: number; programmeId: string | null }) => ({ schoolId, status: "ADMITTED", round: { intakeYear: round.intakeYear }, ...(round.programmeId ? { programmeId: round.programmeId } : {}) });

/**
 * Seats against admissions for the round's intake (and its programme when it has one): every round of the year counts,
 * so the report after CAP round 2 shows what rounds 1 and 2 left between them. A seat the principal gave beyond the
 * limits fills none of them (assertSeatFree leaves it out), so it is counted beside the admissions, as `extra`.
 *
 * `seatRows` has a line for each KIND OF SEAT, with its shares under it, and counts an admission on the seat that was
 * given, never by the student's own category. `unplaced` is the admissions whose seat is not on record. `rows` keeps the
 * ten old codes for a phone in use: by the seat too where every seat is known, and by fee group, as before, where not.
 */
export async function vacancyReport(ctx: ActiveContext, roundId: string) {
  const d = await desk(ctx, OFFICE_READ);
  const round = await roundOf(d, roundId);
  const seats = seatsOf(round.seatsJson);
  const plan = readSeatPlan(round.seatPlanJson);
  const admitted = await db.collegeApplication.findMany({ where: intakeOf(d.schoolId, round), select: { category: true, seatKind: true, seatShare: true, supernumeraryAt: true } });
  const unplaced = admitted.filter((a) => !isSeatKind(a.seatKind)).length;
  const byKind = Boolean(plan) && unplaced === 0;
  const codeOf = (a: (typeof admitted)[number]) => (byKind ? oldCodeOfSeat(a.seatKind as SeatKind) : a.category);
  const rows = COLLEGE_CATEGORIES.map((category) => {
    const here = admitted.filter((a) => codeOf(a) === category);
    const extra = here.filter((a) => a.supernumeraryAt).length;
    const s = seats[category] ?? 0;
    return { category, seats: s, admitted: here.length - extra, extra, vacant: Math.max(0, s - (here.length - extra)) };
  }).filter((r) => r.seats > 0 || r.admitted > 0 || r.extra > 0);
  const totals = rows.reduce((t, r) => ({ seats: t.seats + r.seats, admitted: t.admitted + r.admitted, extra: t.extra + r.extra, vacant: t.vacant + r.vacant }), { seats: 0, admitted: 0, extra: 0, vacant: 0 });
  if (!plan) return { roundId: round.id, programmeId: round.programmeId, rows, totals };
  const seatRows = SEAT_KINDS.map((kind) => {
    const here = admitted.filter((a) => a.seatKind === kind);
    const filled = here.filter((a) => !a.supernumeraryAt);
    const s = plan[kind] ?? 0;
    const shares = SEAT_SHARES.map((share) => ({ share, seats: plan[`${kind}/${share}`] ?? 0, admitted: filled.filter((a) => a.seatShare === share).length })).filter((x) => x.seats > 0 || x.admitted > 0);
    return { kind, seats: s, admitted: filled.length, extra: here.length - filled.length, vacant: Math.max(0, s - filled.length), shares };
  }).filter((r) => r.seats > 0 || r.admitted > 0 || r.extra > 0);
  return { roundId: round.id, programmeId: round.programmeId, rows, totals, seatRows, unplaced };
}

/* -------------------------------------------------------------------------- */
/* Seats: the limits an offer and an admission respect (LIFECYCLE-4)           */
/* -------------------------------------------------------------------------- */

type SeatCheckClient = Pick<typeof db, "collegeApplication" | "admissionRound" | "programme" | "filingWorksheet">;

/**
 * THE SEATS ARE LIMITS. The campaign of 4 October admitted seven to a BCom
 * whose round had six seats and whose intake was six; vacancyReport only
 * reported it. An offer and an admission are now refused 409, with the
 * limit named, when either is reached:
 *   - the round's seats, by the KIND OF SEAT given, counted as
 *     vacancyReport counts it (every round of the intake year, and of the
 *     round's programme when it names one), so an OBC student on an open seat
 *     uses no OBC seat. A round saved with the ten old codes alone, or an
 *     intake with an admission whose seat is not on record, is counted by fee
 *     group, as before. Only when the round has seats at all, so a round
 *     typed without seats limits nothing. A share is shown and not enforced;
 *   - the programme's seats in the round's year (approval-seats.ts): the
 *     lowest letter on file, a 0 on it admitting nobody, else the number
 *     typed, where 0 is no limit. The refusal names the letter that holds
 *     and those that are not on file.
 * A seat beyond them is the principal's to give: `approveSupernumerary`
 * records who, when and why on the application (a decision in the head's
 * log), and a supernumerary seat counts against neither limit. Counted
 * inside the admission's transaction under one lock per college, so two
 * admissions at once cannot both take the last seat. `t` is asked for before
 * that transaction: the reader's language is read from their session, which no
 * transaction of a school may read.
 */
async function assertSeatFree(client: SeatCheckClient, t: Translate, schoolId: string, a: { id: string; roundId: string; programmeId: string; category: string; seatKind: string | null; supernumeraryAt: Date | null }): Promise<void> {
  if (a.supernumeraryAt) return;
  const round = await client.admissionRound.findFirst({ where: { id: a.roundId, schoolId }, select: { name: true, intakeYear: true, programmeId: true, seatsJson: true, seatPlanJson: true } });
  if (!round) return;
  const taken = { schoolId, status: "ADMITTED", supernumeraryAt: null, id: { not: a.id }, round: { intakeYear: round.intakeYear } } as const;
  const seats = seatsOf(round.seatsJson);
  const plan = isSeatKind(a.seatKind) ? readSeatPlan(round.seatPlanJson) : null;
  const byKind = plan !== null && (await client.collegeApplication.count({ where: { ...intakeOf(schoolId, round), id: { not: a.id }, seatKind: null } })) === 0;
  if (byKind && Object.values(plan).some((n) => n > 0)) {
    const kind = a.seatKind as SeatKind;
    const limit = plan[kind] ?? 0;
    const admitted = await client.collegeApplication.count({ where: { ...taken, seatKind: kind, ...(round.programmeId ? { programmeId: round.programmeId } : {}) } });
    if (admitted >= limit) throw new RuleRefusal("collegeOffice.refuseKindFull", 409, { round: round.name, kind: seatWords(t, kind), seats: limit });
  } else if (!byKind && Object.values(seats).some((n) => n > 0)) {
    const limit = seats[a.category] ?? 0;
    const admitted = await client.collegeApplication.count({ where: { ...taken, category: a.category, ...(round.programmeId ? { programmeId: round.programmeId } : {}) } });
    if (admitted >= limit) throw new RuleRefusal("collegeOffice.refuseSeatsFull", 409, { round: round.name, category: a.category, seats: limit });
  }
  const programme = await client.programme.findFirst({ where: { id: a.programmeId, schoolId }, select: { id: true, name: true, intake: true } });
  if (!programme) return;
  const held = (await approvedSeats(schoolId, client))(programme, round.intakeYear);
  // Whoever is admitted for a year before the programme's first is still held to the number typed: no seats there would read as no limit.
  const here = held.notBegun ? { ...held, seats: (await typedSeats(schoolId, client))(programme, round.intakeYear).seats } : held;
  if (here.from === "typed" && here.seats === 0) return;
  const admitted = await client.collegeApplication.count({ where: { ...taken, programmeId: a.programmeId } });
  if (admitted < here.seats) return;
  const missing = lettersMissing(t, here.missing, round.intakeYear);
  if (here.from === "typed") throw new RuleRefusal("collegeOffice.refuseIntakeFull", 409, { programme: programme.name, intake: here.seats, year: round.intakeYear, missing });
  const letter = { programme: programme.name, year: sessionWords(round.intakeYear), body: seatBodyWords(t, here.body!), number: here.letter ? ` (${here.letter})` : "", missing };
  throw here.seats === 0 ? new RuleRefusal("collegeOffice.refuseLetterNoSeats", 409, letter) : new RuleRefusal("collegeOffice.refuseLetterFull", 409, { ...letter, seats: here.seats });
}

/**
 * Beside a round's own seats, the programmes whose letters give no more seats than the first year already holds, or fewer
 * than the round offers: both numbers as the approvals page has them (letterSeatsIn). It is said and nothing is stopped by
 * it, as a round's seats are the office's to set and some seats beyond the letters are lawful. A round's table is the total
 * of what it covers, so `offered` is known for a round of one programme alone.
 */
export type LetterSeats = { programmeId: string; code: string; session: string; seats: number; admitted: number; offered: number | null };
export async function lettersBesideRound(ctx: ActiveContext, roundId: string): Promise<LetterSeats[]> {
  const d = await desk(ctx, [...OFFICE_READ, "ACCOUNTS"]);
  const round = await roundOf(d, roundId);
  const plan = readSeatPlan(round.seatPlanJson);
  const offered = !round.programmeId ? null : (plan ? seatPlanLines(plan).map((l) => l.seats) : Object.values(seatsOf(round.seatsJson))).reduce((sum, s) => sum + s, 0);
  const covered = (await letterSeatsIn(d.schoolId, round.intakeYear)).filter((x) => !round.programmeId || x.programmeId === round.programmeId);
  return covered.filter((x) => x.admitted >= x.seats || (offered ?? 0) > x.seats).map((x) => ({ ...x, session: sessionWords(round.intakeYear), offered: offered || null }));
}

/**
 * The principal gives a seat beyond the limits (see assertSeatFree), with
 * the reason the register will carry: a supernumerary seat the regulations
 * allow (a foreign national, a ward of a serviceman, an orphan, a
 * TFWS seat). Idempotent; audited as a decision.
 */
export async function approveSupernumerary(ctx: ActiveContext, id: string, input: { reason: string }): Promise<CollegeApplicationView> {
  const d = await desk(ctx, ["PRINCIPAL"]);
  const a = await officeApp(d, id);
  if (a.supernumeraryAt) return applicationView(a);
  if (!["APPLIED", "SCRUTINY", "OFFERED", "FEE_DUE"].includes(a.status)) throw new AccessError("collegeOffice.refuseStep");
  const updated = await db.collegeApplication.update({ where: { id: a.id }, data: { supernumeraryAt: new Date(), supernumeraryByUserId: d.userId, supernumeraryReason: input.reason.trim().slice(0, 300) }, include: APP_INCLUDE });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.supernumerary", targetType: "CollegeApplication", targetId: a.id, meta: { category: a.category, programmeId: a.programmeId } });
  return applicationView(updated);
}

/* -------------------------------------------------------------------------- */
/* Applications                                                                */
/* -------------------------------------------------------------------------- */

const APP_INCLUDE = { round: { select: { name: true, intakeYear: true, kind: true } }, capAllotment: { select: { cetApplicationId: true } } } as const;
type AppRow = NonNullable<Awaited<ReturnType<typeof loadApp>>>;
const loadApp = (schoolId: string, id: string) => db.collegeApplication.findFirst({ where: { id, schoolId }, include: APP_INCLUDE });

function docsOf(raw: string): Docs {
  return readJson<Docs>(raw, {});
}

export function applicationView(a: AppRow): CollegeApplicationView {
  const docs = docsOf(a.documentsJson);
  return {
    id: a.id,
    roundId: a.roundId,
    roundName: a.round.name,
    programmeId: a.programmeId,
    number: a.number,
    applicantName: a.applicantName,
    birthdateKey: a.birthdate ? dateToDay(a.birthdate) : null,
    category: a.category as CollegeCategory,
    quota: a.quota as AdmissionQuota,
    socialCategory: a.socialCategory,
    seatKind: a.seatKind,
    seatShare: a.seatShare,
    gender: a.gender,
    phone: a.phone,
    studentPhone: a.studentPhone,
    email: a.email,
    cetApplicationId: a.capAllotment?.cetApplicationId ?? null,
    meritRank: a.meritRank,
    documents: SCRUTINY_DOCUMENTS.filter((k) => docs[k]).map((doc) => ({ doc, required: docs[doc]!.required, fileId: docs[doc]!.fileId, status: docs[doc]!.status, note: docs[doc]!.note })),
    scrutinyComplete: scrutinyComplete(docs),
    antiRaggingStudentAt: a.antiRaggingStudentAt?.toISOString() ?? null,
    antiRaggingParentAt: a.antiRaggingParentAt?.toISOString() ?? null,
    status: a.status as CollegeApplicationStatus,
    admissionFeePaise: a.admissionFeePaise,
    admissionFeePaidAt: a.admissionFeePaidAt?.toISOString() ?? null,
    admittedMembershipId: a.admittedMembershipId,
    admittedAt: a.admittedAt?.toISOString() ?? null,
    cancelledAt: a.cancelledAt?.toISOString() ?? null,
    cancelReason: a.cancelReason,
    refundPaise: a.refundPaise,
    refundSlab: a.refundSlab,
    refundRecordedAt: a.refundRecordedAt?.toISOString() ?? null,
    supernumeraryAt: a.supernumeraryAt?.toISOString() ?? null,
    supernumeraryReason: a.supernumeraryReason,
    // A refund outside the slab (5 Oct 2026, lib/head-approvals.ts): the office's ask and the principal's word.
    refundAsk:
      a.refundAskStatus && a.refundAskPaise !== null && a.refundAskedAt
        ? { paise: a.refundAskPaise, reason: a.refundAskReason ?? "", status: a.refundAskStatus as "ASKED" | "APPROVED" | "REFUSED", askedAt: a.refundAskedAt.toISOString(), decidedAt: a.refundDecidedAt?.toISOString() ?? null, note: a.refundDecisionNote, slabPaise: a.refundSlabPaise }
        : null,
    createdAt: a.createdAt.toISOString(),
  };
}

export async function listApplications(ctx: ActiveContext, q: { roundId?: string; status?: CollegeApplicationStatus }): Promise<{ items: CollegeApplicationView[] }> {
  const d = await desk(ctx, OFFICE_READ);
  const rows = await db.collegeApplication.findMany({ where: { schoolId: d.schoolId, ...(q.roundId ? { roundId: q.roundId } : {}), ...(q.status ? { status: q.status } : {}) }, include: APP_INCLUDE, orderBy: [{ roundId: "asc" }, { number: "asc" }], take: 2000 });
  return { items: rows.map(applicationView) };
}

export async function getApplication(ctx: ActiveContext, id: string): Promise<CollegeApplicationView> {
  const d = await desk(ctx, [...OFFICE_READ, "ACCOUNTS"]);
  const a = await loadApp(d.schoolId, id);
  if (!a) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  return applicationView(a);
}

async function officeApp(d: Desk, id: string): Promise<AppRow> {
  const a = await loadApp(d.schoolId, id);
  if (!a) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
  return a;
}

/**
 * An application: from an imported allotment row (its name, gender, category, seat
 * and programme come with it; the same row twice is the same application)
 * or, in a merit round, typed by the office with its merit rank. The fee
 * group and the quota are worked out from the category and the seat; a
 * request in the ten old codes alone still makes one, and the office fills
 * in the two facts before the offer (setApplicationSeat).
 */
export async function createApplication(
  ctx: ActiveContext,
  input: { roundId: string; capAllotmentId?: string; programmeId?: string; applicantName?: string; birthdateKey?: string; category?: CollegeCategory; quota?: AdmissionQuota; socialCategory?: SocialCategory; seatKind?: SeatKind; seatShare?: SeatShare | null; gender?: "M" | "F" | "T"; phone?: string; studentPhone?: string; email?: string; meritRank?: number; extraDocuments?: ("gap" | "migration")[] },
): Promise<CollegeApplicationView> {
  const d = await desk(ctx);
  const round = await roundOf(d, input.roundId);
  // A row already imported becomes an application whenever the office makes it, the round closed or not; a typed
  // application waits on the closing day (TA-572), read from the dates and not from the stored status.
  let base: { socialCategory: SocialCategory | null; seatKind: SeatKind | null; seatShare: SeatShare | null; gender: string | null; applicantName: string; category: CollegeCategory; quota: AdmissionQuota; programmeId: string; capAllotmentId: string | null; meritRank: number | null };
  if (input.capAllotmentId) {
    const row = await db.capAllotment.findFirst({ where: { id: input.capAllotmentId, roundId: round.id, schoolId: d.schoolId } });
    if (!row) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
    const again = await db.collegeApplication.findFirst({ where: { roundId: round.id, capAllotmentId: row.id }, include: APP_INCLUDE });
    if (again) return applicationView(again);
    const programmeId = row.programmeId ?? input.programmeId;
    if (!programmeId) throw new AccessError("collegeOffice.refuseProgramme");
    const social = input.socialCategory ?? (row.socialCategory as SocialCategory | null);
    const kind = input.seatKind ?? (isSeatKind(row.seatKind) ? row.seatKind : null);
    const share = input.seatShare !== undefined ? input.seatShare : isSeatShare(row.seatShare) ? row.seatShare : null;
    base = { socialCategory: social, seatKind: kind, seatShare: share, gender: input.gender ?? row.gender, applicantName: row.applicantName, category: feeGroupNow(social, kind) ?? (row.category as CollegeCategory), quota: kind ? quotaForSeat(round.kind as AdmissionRoundKind, kind) : (row.quota as AdmissionQuota), programmeId, capAllotmentId: row.id, meritRank: row.meritNumber };
  } else {
    const social = input.socialCategory ?? null;
    const kind = input.seatKind ?? null;
    const category = feeGroupNow(social, kind) ?? input.category;
    const quota = kind ? quotaForSeat(round.kind as AdmissionRoundKind, kind) : input.quota;
    if (!input.applicantName || !category || !quota || !input.programmeId) throw new AccessError("collegeOffice.refuseIncomplete");
    if (round.kind !== "MERIT" && round.kind !== "INSTITUTE") throw new AccessError("collegeOffice.refuseCapNeedsAllotment");
    await assertRoundTakesNew(d.schoolId, round);
    base = { socialCategory: social, seatKind: kind, seatShare: input.seatShare ?? null, gender: input.gender ?? null, applicantName: input.applicantName.trim(), category, quota, programmeId: input.programmeId, capAllotmentId: null, meritRank: input.meritRank ?? null };
  }
  if (input.socialCategory) await assertCategoryOffered(d.schoolId, input.socialCategory);
  await programmeOf(d.schoolId, base.programmeId);
  // A round that names a programme admits to that programme only (TA-083): its seat matrix is counted there.
  if (round.programmeId && base.programmeId !== round.programmeId) throw new AccessError("collegeOffice.refuseRoundProgramme");
  if (!(ADMISSION_QUOTAS as readonly string[]).includes(base.quota)) throw new AccessError("collegeOffice.refuseIncomplete");
  if (input.birthdateKey && !isDateKey(input.birthdateKey)) throw new AccessError("collegeOffice.refuseDates");
  // Not in the future, not before 1900, and at least fourteen (A3-journeys-5; birthdate-rules.ts).
  const birthdateProblem = input.birthdateKey ? collegeBirthdateProblem(new Date(`${input.birthdateKey}T00:00:00Z`)) : null;
  if (birthdateProblem?.kind === "beforeFloor") throw new AccessError("common.birthdateBefore1900");
  if (birthdateProblem) throw new AccessError("collegeOffice.refuseBirthdate", "FORBIDDEN", { min: COLLEGE_MIN_AGE });
  const docs: Docs = {};
  for (const doc of requiredDocuments(base.category, input.extraDocuments ?? [])) docs[doc] = { required: true, fileId: null, status: "PENDING", note: null };
  // Asked of everybody, but no offer waits for it: the last institution may be slow to write one.
  docs.conduct = { required: false, fileId: null, status: "PENDING", note: null };
  const created = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // One numbering at a time in a round (TA-413): two applications made at once both read the same highest number
    // and the second met the unique key as a 500. Under the round's lock the second reads the first's number, and
    // the same allotment row made from two tabs is answered with the application the first made.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`college-round:${round.id}`}))`;
    if (base.capAllotmentId) {
      const made = await tx.collegeApplication.findFirst({ where: { roundId: round.id, capAllotmentId: base.capAllotmentId }, include: APP_INCLUDE });
      if (made) return { row: made, fresh: false };
    }
    const last = await tx.collegeApplication.findFirst({ where: { roundId: round.id }, orderBy: { number: "desc" }, select: { number: true } });
    const row = await tx.collegeApplication.create({
      data: {
        schoolId: d.schoolId,
        roundId: round.id,
        programmeId: base.programmeId,
        number: (last?.number ?? 0) + 1,
        applicantName: base.applicantName,
        birthdate: input.birthdateKey ? new Date(`${input.birthdateKey}T00:00:00Z`) : null,
        category: base.category,
        quota: base.quota,
        socialCategory: base.socialCategory,
        seatKind: base.seatKind,
        // The list gives an orphan's seat its share and no kind: the office fills in the kind beside it.
        seatShare: base.seatShare,
        gender: base.gender,
        phone: input.phone ?? null,
        studentPhone: input.studentPhone ?? null,
        email: input.email?.toLowerCase() ?? null,
        capAllotmentId: base.capAllotmentId,
        meritRank: base.meritRank,
        documentsJson: writeJson(docs),
        createdByUserId: d.userId,
      },
      include: APP_INCLUDE,
    });
    return { row, fresh: true };
  });
  if (created.fresh) await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.apply", targetType: "CollegeApplication", targetId: created.row.id, meta: { roundId: round.id, fromAllotment: Boolean(base.capAllotmentId), category: base.category } });
  return applicationView(created.row);
}

/** The groups after OBC are the State of Maharashtra's own: another State's college is refused them. A college with no State in its address yet is asked for it by the form. */
async function assertCategoryOffered(schoolId: string, category: SocialCategory): Promise<void> {
  const { region } = await db.school.findUniqueOrThrow({ where: { id: schoolId }, select: { region: true } });
  const offered = categoriesOffered(region);
  if (offered && !offered.includes(category)) throw new AccessError("collegeOffice.refuseCategoryState");
}

const OPEN_STEPS: readonly string[] = ["APPLIED", "SCRUTINY", "OFFERED"];
/** Until when a paper may be entered: one that the offer waits for, until the offer is taken; the report on conduct, for which it does not wait, as long as the seat stands. */
export const paperOpen = (status: string, required: boolean): boolean => OPEN_STEPS.includes(status) || (!required && (status === "FEE_DUE" || status === "ADMITTED"));

/** The papers a changed fee group asks for: a new one is added, one it no longer asks for is dropped if nothing was done with it and kept, not required, if something was. */
function docsForGroup(docs: Docs, group: CollegeCategory): Docs {
  const needed = requiredDocuments(group);
  const out: Docs = {};
  for (const doc of needed) out[doc] = { ...(docs[doc] ?? { fileId: null, status: "PENDING", note: null }), required: true };
  for (const doc of SCRUTINY_DOCUMENTS) {
    const was = docs[doc];
    if (!was || out[doc]) continue;
    if (doc === "gap" || doc === "migration" || doc === "conduct") out[doc] = was;
    else if (was.fileId || was.note || was.status !== "PENDING") out[doc] = { ...was, required: false };
  }
  return out;
}

/**
 * THE APPLICANT'S CATEGORY AND THE SEAT, two separate facts (the owner, 22 December 2026), filled in or corrected on the
 * application. While no fee has been asked, the fee group, the quota and the papers asked for follow them; once it has
 * (FEE_DUE), the fee that was offered is the fee that stays, and the new seat must still be free. An admitted applicant's
 * seat is the enrolment's (programme-enrolment.ts). Under the seat lock the admission takes.
 */
export async function setApplicationSeat(ctx: ActiveContext, id: string, input: { socialCategory: SocialCategory; seatKind: SeatKind; seatShare: SeatShare | null }): Promise<CollegeApplicationView> {
  const d = await desk(ctx);
  await assertCategoryOffered(d.schoolId, input.socialCategory);
  const t = await getT();
  await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`college-seats:${d.schoolId}`}))`;
    const a = await tx.collegeApplication.findFirst({ where: { id, schoolId: d.schoolId }, include: APP_INCLUDE });
    if (!a) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
    if (a.status === "ADMITTED") throw new AccessError("collegeOffice.refuseSeatAdmitted");
    if (a.status !== "FEE_DUE" && !OPEN_STEPS.includes(a.status)) throw new AccessError("collegeOffice.refuseStep");
    if (a.socialCategory === input.socialCategory && a.seatKind === input.seatKind && a.seatShare === input.seatShare) return;
    const facts = { socialCategory: input.socialCategory, seatKind: input.seatKind, seatShare: input.seatShare, quota: quotaForSeat(a.round.kind as AdmissionRoundKind, input.seatKind) };
    let data: typeof facts & { category?: CollegeCategory; documentsJson?: string } = facts;
    if (a.status === "FEE_DUE") {
      if (a.seatKind !== input.seatKind) await assertSeatFree(tx, t, d.schoolId, { ...a, ...facts });
    } else {
      const group = feeGroupFor(input.socialCategory, input.seatKind)!;
      data = { ...facts, category: group, documentsJson: writeJson(docsForGroup(docsOf(a.documentsJson), group)) };
    }
    // An offer and a paper's scrutiny do not take the lock: a fee asked or a paper saved since the read above is not written over.
    const saved = await tx.collegeApplication.updateMany({ where: { id: a.id, schoolId: d.schoolId, status: a.status, documentsJson: a.documentsJson }, data });
    if (saved.count !== 1) throw new AccessError("collegeOffice.refuseStep");
    // That they changed, never to what: a category is not for the log.
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.seat", targetType: "CollegeApplication", targetId: a.id }, tx);
  });
  return applicationView(await officeApp(d, id));
}

/**
 * The applicant's date of birth on an application not yet admitted, set or corrected by the office and held to the
 * checks the application's making holds it to: a real date, not in the future, not under the college's lowest age.
 * Admission needs it (decision 0012, the amendment to point 32, (i)). Once the seat is given the date is the student's
 * account's, which the office changes with its own writer (birthdate.ts), so an admitted application's is closed.
 * Under the seat lock the admission takes, so a correction and an admission of one applicant do not cross. The date
 * is written by a compare-and-set: only while the application is not admitted, cancelled or refunded and its date
 * stands as read under that lock.
 */
export async function setApplicationBirthdate(ctx: ActiveContext, id: string, birthdateKey: string): Promise<CollegeApplicationView> {
  const d = await desk(ctx);
  if (!isDateKey(birthdateKey)) throw new AccessError("collegeOffice.refuseDates");
  const birthdate = new Date(`${birthdateKey}T00:00:00Z`);
  const problem = collegeBirthdateProblem(birthdate);
  if (problem?.kind === "beforeFloor") throw new AccessError("common.birthdateBefore1900");
  if (problem) throw new AccessError("collegeOffice.refuseBirthdate", "FORBIDDEN", { min: COLLEGE_MIN_AGE });
  const written = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`college-seats:${d.schoolId}`}))`;
    const a = await tx.collegeApplication.findFirst({ where: { id, schoolId: d.schoolId }, select: { id: true, status: true, birthdate: true } });
    if (!a) throw new AccessError("collegeOffice.notFound", "NOT_FOUND");
    if (a.status === "ADMITTED") throw new AccessError("collegeOffice.refuseBirthdateAdmitted");
    if (a.status === "CANCELLED" || a.status === "REFUNDED") throw new AccessError("collegeOffice.refuseStep");
    const from = a.birthdate ? dateToDay(a.birthdate) : null;
    if (from === birthdateKey) return null;
    // Written by a compare-and-set: on the condition that the application is still not admitted, cancelled or
    // refunded, and that its date still stands as read above. Otherwise nothing is written or logged and the
    // step's sentence is answered.
    const corrected = await tx.collegeApplication.updateMany({ where: { id: a.id, schoolId: d.schoolId, status: { notIn: ["ADMITTED", "CANCELLED", "REFUNDED"] }, birthdate: a.birthdate }, data: { birthdate } });
    if (corrected.count !== 1) throw new AccessError("collegeOffice.refuseStep");
    return { from };
  });
  if (written) await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.birthdate", targetType: "CollegeApplication", targetId: id, meta: { from: written.from, to: birthdateKey } });
  return applicationView(await officeApp(d, id));
}

/** A document's file and its scrutiny. VERIFIED needs a file; the first touch moves the application into scrutiny. */
export async function setDocument(ctx: ActiveContext, id: string, input: { doc: ScrutinyDocument; fileId?: string | null; status?: "PENDING" | "VERIFIED" | "REJECTED"; note?: string }, stored: { fileId?: string | null } = {}): Promise<CollegeApplicationView> {
  const d = await desk(ctx);
  const a = await officeApp(d, id);
  if (!paperOpen(a.status, false)) throw new AccessError("collegeOffice.refuseStep");
  const paperIn = (json: string): { docs: Docs; current: Doc } => {
    const docs = docsOf(json);
    if (!docs[input.doc] && !["gap", "migration", "conduct"].includes(input.doc)) throw new AccessError("collegeOffice.refuseDocument");
    return { docs, current: docs[input.doc] ?? { required: input.doc === "gap" || input.doc === "migration", fileId: null, status: "PENDING", note: null } };
  };
  const { current } = paperIn(a.documentsJson);
  if (!paperOpen(a.status, current.required)) throw new AccessError("collegeOffice.refuseStep");
  // A scan named by id must be one this desk member just uploaded (an unspent ticket of theirs), or
  // one the web form stored in this call: files.ts lets this college's office read whatever id sits on
  // an application, so a planted id was a read of somebody else's file (campaign S-12).
  let fileId = input.fileId === undefined ? current.fileId : input.fileId;
  if (stored.fileId) fileId = stored.fileId;
  else if (input.fileId && input.fileId !== current.fileId) {
    const spent = await db.uploadTicket.updateMany({ where: { fileId: input.fileId, userId: d.userId, consumedAt: null }, data: { consumedAt: new Date() } });
    if (spent.count === 0) throw new AccessError("collegeOffice.refuseFile");
  }
  // All the papers are one column, so the row is read again and written under its lock: two desks saving two papers at
  // once, or a category corrected meanwhile (setApplicationSeat, which changes what is asked for), would otherwise each
  // write the whole list back as it was before the other.
  const { updated, next } = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    await tx.$queryRaw`SELECT 1 FROM "CollegeApplication" WHERE "id" = ${a.id} FOR UPDATE`;
    const now = await tx.collegeApplication.findUniqueOrThrow({ where: { id: a.id }, select: { status: true, documentsJson: true } });
    const { docs, current: paper } = paperIn(now.documentsJson);
    if (!paperOpen(now.status, paper.required)) throw new AccessError("collegeOffice.refuseStep");
    const next: Doc = { ...paper, fileId: input.fileId === undefined && !stored.fileId ? paper.fileId : fileId, status: input.status ?? paper.status, note: input.note?.trim() || paper.note };
    if (next.status === "VERIFIED" && !next.fileId) throw new AccessError("collegeOffice.refuseVerifyWithoutFile");
    docs[input.doc] = next;
    return { next, updated: await tx.collegeApplication.update({ where: { id: a.id }, data: { documentsJson: writeJson(docs), status: now.status === "APPLIED" ? "SCRUTINY" : now.status }, include: APP_INCLUDE }) };
  });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.scrutiny", targetType: "CollegeApplication", targetId: a.id, meta: { doc: input.doc, status: next.status } });
  return applicationView(updated);
}

/** The anti-ragging undertaking, recorded as given by the student or by a parent. Repeating it changes nothing. */
export async function recordUndertaking(ctx: ActiveContext, id: string, by: "STUDENT" | "PARENT"): Promise<CollegeApplicationView> {
  const d = await desk(ctx);
  const a = await officeApp(d, id);
  if (a.status === "CANCELLED" || a.status === "REFUNDED") throw new AccessError("collegeOffice.refuseStep");
  const field = by === "STUDENT" ? "antiRaggingStudentAt" : "antiRaggingParentAt";
  if (a[field]) return applicationView(a);
  const updated = await db.collegeApplication.update({ where: { id: a.id }, data: { [field]: new Date() }, include: APP_INCLUDE });
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.undertaking", targetType: "CollegeApplication", targetId: a.id, meta: { by } });
  return applicationView(updated);
}

/**
 * The first-year structure for this programme and category in the intake's academic year (or the one named, which
 * must be that one). TA-078: the year was not read, so an offer made before the desk saved this year's structure took
 * last year's, and the plan, the demands and the receipt went into last year's books; with no structure in the
 * intake's year the application now stands OFFERED, and a named structure of another programme, category, year of
 * study or academic year is refused.
 */
async function structureFor(schoolId: string, programmeId: string, category: string, intakeYear: number, feeStructureId?: string) {
  const years = await db.academicYear.findMany({ where: { schoolId }, select: { id: true, startDate: true } });
  const year = years.find((y) => y.startDate.getUTCFullYear() === intakeYear);
  if (!year) return null;
  return db.feeStructure.findFirst({
    where: { schoolId, ...(feeStructureId ? { id: feeStructureId } : {}), programmeId, category, yearOfStudy: 1, academicYearId: year.id, publishedAt: { not: null }, archivedAt: null },
    orderBy: { createdAt: "desc" },
    include: { instalments: { orderBy: { sortOrder: "asc" }, include: { lines: true } } },
  });
}

/**
 * The offer: scrutiny complete and both undertakings recorded. The
 * admission fee is the first term of the category's first-year structure;
 * with one, the application waits for it (FEE_DUE); without, it stands
 * OFFERED until the accounts desk publishes the structure and the office
 * offers again.
 */
export async function offerSeat(ctx: ActiveContext, id: string, input: { feeStructureId?: string } = {}): Promise<CollegeApplicationView> {
  const d = await desk(ctx);
  const a = await officeApp(d, id);
  if (a.status === "FEE_DUE" || a.status === "ADMITTED") return applicationView(a);
  if (!OPEN_STEPS.includes(a.status)) throw new AccessError("collegeOffice.refuseStep");
  if (!scrutinyComplete(docsOf(a.documentsJson))) throw new AccessError("collegeOffice.refuseScrutiny");
  if (!a.antiRaggingStudentAt || !a.antiRaggingParentAt) throw new AccessError("collegeOffice.refuseUndertaking");
  // The fee and the seat are read off the two facts; an application made without them gets them on its own page first.
  if (!a.socialCategory || !a.seatKind) throw new AccessError("collegeOffice.refuseSeatFirst");
  await assertSeatFree(db, await getT(), d.schoolId, a);
  const structure = await structureFor(d.schoolId, a.programmeId, a.category, a.round.intakeYear, input.feeStructureId);
  if (input.feeStructureId && !structure) throw new AccessError("collegeOffice.refuseStructure");
  const first = structure?.instalments[0];
  const fee = first ? first.lines.reduce((s, l) => s + l.amountPaise, 0) : null;
  // Only while the category and the seat stand as the fee was worked out from: a correction saved meanwhile is offered again.
  const offered = await db.collegeApplication.updateMany({ where: { id: a.id, status: { in: [...OPEN_STEPS] }, category: a.category, socialCategory: a.socialCategory, seatKind: a.seatKind }, data: { status: structure ? "FEE_DUE" : "OFFERED", feeStructureId: structure?.id ?? null, admissionFeePaise: fee } });
  const updated = await officeApp(d, a.id);
  if (offered.count === 0) {
    if (updated.status === "FEE_DUE") return applicationView(updated); // the same press twice
    throw new AccessError("collegeOffice.refuseStep");
  }
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.offer", targetType: "CollegeApplication", targetId: a.id, meta: { feeStructureId: structure?.id ?? null, admissionFeePaise: fee } });
  return applicationView(updated);
}

/**
 * The admission fee, as the college's counter or bank received it: the amount the offer asked, neither less nor more;
 * once recorded, recording it again changes nothing. TA-561: an amount above the offer was stored, and at admission the
 * whole of it was posted against the first term alone, which the ledger refuses as an overpayment, so the seat was
 * given with nothing on the ledger. TA-529: the write is conditional on no fee being recorded yet, so of two desks
 * recording it at once one stands and the other is answered with it.
 */
export async function recordAdmissionFee(ctx: ActiveContext, id: string, input: { amountPaise: number; method: "CASH" | "CHEQUE" | "BANK" | "UPI"; reference: string }): Promise<CollegeApplicationView> {
  const d = await desk(ctx, MONEY_DESK);
  const a = await officeApp(d, id);
  if (a.admissionFeePaidAt) return applicationView(a);
  if (a.status !== "FEE_DUE") throw new AccessError("collegeOffice.refuseStep");
  // Not a number passes both comparisons below.
  if (!Number.isSafeInteger(input.amountPaise)) throw new AccessError("fees.refuseAmount");
  if (a.admissionFeePaise !== null && input.amountPaise < a.admissionFeePaise) throw new AccessError("collegeOffice.refuseFeeShort");
  if (a.admissionFeePaise !== null && input.amountPaise > a.admissionFeePaise) throw new AccessError("collegeOffice.refuseFeeOver");
  const moved = await db.collegeApplication.updateMany({ where: { id: a.id, schoolId: d.schoolId, status: "FEE_DUE", admissionFeePaidAt: null }, data: { admissionFeePaise: input.amountPaise, admissionFeeMethod: input.method, admissionFeeRef: input.reference.trim().slice(0, 80), admissionFeePaidAt: new Date() } });
  const updated = await officeApp(d, id);
  if (moved.count === 0) {
    if (updated.admissionFeePaidAt) return applicationView(updated);
    throw new AccessError("collegeOffice.refuseStep");
  }
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.fee", targetType: "CollegeApplication", targetId: a.id, meta: { amountPaise: input.amountPaise, method: input.method } });
  return applicationView(updated);
}

function handleFor(name: string, code: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12) || "student";
  return `${base}.${code.slice(-4).toLowerCase()}`;
}

/**
 * Admission numbers more than one student of the college holds, with who holds each: the office corrects them on the
 * records. A number that does not say its year is given twice only within one year of admission (admission-number.ts).
 */
export async function repeatedAdmissionNumbers(ctx: ActiveContext): Promise<{ admissionNumber: string; students: { studentMembershipId: string; name: string; yearOfEntry: number | null }[] }[]> {
  const d = await desk(ctx, OFFICE_READ);
  const repeated = await db.pupilRecord.groupBy({ by: ["admissionNumber"], where: { schoolId: d.schoolId, admissionNumber: { not: null } }, having: { admissionNumber: { _count: { gt: 1 } } }, orderBy: { admissionNumber: "asc" } });
  if (repeated.length === 0) return [];
  const rows = await db.pupilRecord.findMany({ where: { schoolId: d.schoolId, admissionNumber: { in: repeated.map((r) => r.admissionNumber!) } }, orderBy: [{ admissionNumber: "asc" }, { admissionDate: "asc" }, { id: "asc" }], select: { admissionNumber: true, studentMembershipId: true } });
  const years = await yearsOfAdmission(db, d.schoolId, rows.map((r) => r.studentMembershipId));
  const groups = new Map<string, string[]>();
  for (const r of rows) {
    const key = carriesYear(r.admissionNumber!) ? r.admissionNumber! : `${r.admissionNumber}\n${years.get(r.studentMembershipId) ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), r.studentMembershipId]);
  }
  const twice = [...groups].filter(([, holders]) => holders.length > 1);
  const names = new Map((await db.membership.findMany({ where: { schoolId: d.schoolId, id: { in: twice.flatMap(([, holders]) => holders) } }, select: { id: true, user: { select: { name: true, preferredName: true } } } })).map((m) => [m.id, m.user.preferredName ?? m.user.name]));
  return twice.map(([key, holders]) => ({ admissionNumber: key.split("\n")[0]!, students: holders.map((id) => ({ studentMembershipId: id, name: names.get(id) ?? "", yearOfEntry: years.get(id) ?? null })) }));
}

/**
 * The seat (see the file's docblock): one transaction from the account to the
 * fee plan; then the admission fee on the ledger as a counter payment
 * against the first term, and the first sign-in slip. Already admitted:
 * answered as it stands.
 */
export async function admitStudent(ctx: ActiveContext, id: string, input: { prn?: string; apaarId?: string; abcId?: string; socialCategory?: SocialCategory; seatKind?: SeatKind; seatShare?: SeatShare | null; studentPhone?: string } = {}): Promise<{ studentMembershipId: string; studentCode: string; enrolmentId: string; demands: number; receiptSerial: string | null }> {
  const d = await desk(ctx);
  const a = await officeApp(d, id);
  if (a.status === "ADMITTED" && a.admittedMembershipId) {
    const e = await db.programmeEnrolment.findFirst({ where: { studentMembershipId: a.admittedMembershipId, programmeId: a.programmeId }, select: { id: true } });
    const m = await db.membership.findUniqueOrThrow({ where: { id: a.admittedMembershipId }, select: { studentCode: true } });
    return { studentMembershipId: a.admittedMembershipId, studentCode: m.studentCode ?? "", enrolmentId: e?.id ?? "", demands: 0, receiptSerial: null };
  }
  if (a.status !== "FEE_DUE") throw new AccessError("collegeOffice.refuseStep");
  if ((a.admissionFeePaise ?? 0) > 0 && !a.admissionFeePaidAt) throw new AccessError("collegeOffice.refuseFeeUnpaid");
  const structure = a.feeStructureId ? await db.feeStructure.findFirst({ where: { id: a.feeStructureId, schoolId: d.schoolId }, select: { id: true, academicYearId: true } }) : null;
  const scheme = await db.scheme.findFirst({ where: { programmeId: a.programmeId, schoolId: d.schoolId, effectiveYear: { lte: a.round.intakeYear } }, orderBy: { effectiveYear: "desc" }, select: { id: true } });
  const { locale, timezone } = await db.school.findUniqueOrThrow({ where: { id: d.schoolId }, select: { locale: true, timezone: true } });
  if (input.socialCategory) await assertCategoryOffered(d.schoolId, input.socialCategory);
  const code = studentCode();
  const handle = handleFor(a.applicantName, code);
  const apaarId = input.apaarId?.trim() || null;
  const abcId = input.abcId?.trim() || null;
  const prn = input.prn?.trim() || null;
  const t = await getT();

  const minted = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // The last seat is taken by one admission at a time (LIFECYCLE-4).
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`college-seats:${d.schoolId}`}))`;
    // READ AGAIN UNDER THE LOCK (TA-077, TA-529). Two admits of one application at once both read FEE_DUE before
    // the lock, and the second, taking its turn, made a second student; a cancel committed meanwhile was overwritten.
    // The cancel takes this lock too, so what is read here stands until the admission commits; anything but FEE_DUE
    // is answered below as the application now stands.
    const fresh = await tx.collegeApplication.findFirst({ where: { id: a.id, schoolId: d.schoolId }, select: { status: true, supernumeraryAt: true, admissionFeePaise: true, admissionFeePaidAt: true, admissionFeeMethod: true, admissionFeeRef: true, birthdate: true, socialCategory: true, seatKind: true, seatShare: true, quota: true, studentPhone: true } });
    if (!fresh || fresh.status !== "FEE_DUE") return null;
    if ((fresh.admissionFeePaise ?? 0) > 0 && !fresh.admissionFeePaidAt) throw new AccessError("collegeOffice.refuseFeeUnpaid");
    // A college records the applicant's date of birth before it admits from an application (decision 0012, the
    // amendment to point 32, (i)): refused before anything is written, and the office enters it on the application.
    // Read under the lock, which a correction of the date also takes, so the account is given the date the
    // application holds now.
    const birthdate = fresh.birthdate;
    if (!birthdate) throw new AccessError("collegeOffice.refuseNoBirthdate");
    // The date is held to the whole check that the application's making and its correction ask (birthdate-rules.ts,
    // collegeBirthdateProblem): a date before 1900 is refused with its own sentence, and a date in the future or
    // under the college's lowest age with the college's sentence, each before anything is written.
    const problem = collegeBirthdateProblem(birthdate);
    if (problem?.kind === "beforeFloor") throw new AccessError("common.birthdateBefore1900");
    if (problem) throw new AccessError("collegeOffice.refuseBirthdate", "FORBIDDEN", { min: COLLEGE_MIN_AGE });
    // The two facts as the application holds them now; one that has none yet takes what this call brings. An application
    // made before they were asked, its fee already asked, is admitted as it is, and its student is listed for filling in.
    const socialCategory = (fresh.socialCategory as SocialCategory | null) ?? input.socialCategory ?? null;
    const seatKind = isSeatKind(fresh.seatKind) ? fresh.seatKind : (input.seatKind ?? null);
    const seatShare = fresh.seatKind ? (isSeatShare(fresh.seatShare) ? fresh.seatShare : null) : input.seatShare !== undefined ? input.seatShare : isSeatShare(fresh.seatShare) ? fresh.seatShare : null;
    const studentPhone = fresh.studentPhone ?? input.studentPhone ?? null;
    await assertSeatFree(tx, t, d.schoolId, { ...a, seatKind, supernumeraryAt: fresh.supernumeraryAt });
    // One PRN per student (TA-081), as the academic seat's own writer keeps it (academics.ts saveSeat): the result
    // file is matched by PRN, case-folded, so a PRN already on another seat or record of the college refuses all of it.
    if (prn) {
      const prnLike = { equals: prn, mode: "insensitive" as const };
      const [onSeat, onRecord] = await Promise.all([tx.studentProgramme.findFirst({ where: { schoolId: d.schoolId, prn: prnLike }, select: { id: true } }), tx.pupilRecord.findFirst({ where: { schoolId: d.schoolId, prn: prnLike }, select: { id: true } })]);
      if (onSeat || onRecord) throw new AccessError("academics.refusePrnTaken");
    }
    const user = await tx.user.create({ data: { name: a.applicantName, email: `${handle}@${HANDLE_DOMAIN}`, passwordHash: null, birthdate, isMinor: markOfNewAccount(birthdate, "STUDENT"), prefs: writeJson({ theme: "system", locale }) }, select: { id: true } });
    const membership = await tx.membership.create({ data: { userId: user.id, schoolId: d.schoolId, role: "STUDENT", status: "ACTIVE", studentCode: code }, select: { id: true } });
    // One APAAR id and one ABC id per person: a number already on another student of the college undoes the whole admission.
    if (apaarId && (await tx.pupilRecord.findFirst({ where: { schoolId: d.schoolId, apaarId, studentMembershipId: { not: membership.id } }, select: { id: true } }))) throw new AccessError("collegeOffice.refuseApaarTaken");
    if (abcId && (await tx.pupilRecord.findFirst({ where: { schoolId: d.schoolId, abcId, studentMembershipId: { not: membership.id } }, select: { id: true } }))) throw new AccessError("collegeOffice.refuseAbcTaken");
    const admissionNumber = await nextAdmissionNumber(tx, d.schoolId, a.round.intakeYear);
    await tx.pupilRecord.create({
      data: {
        schoolId: d.schoolId,
        studentMembershipId: membership.id,
        admissionNumber,
        admissionDate: new Date(`${todayKey(timezone)}T00:00:00Z`),
        gender: a.gender,
        // The form asks for a parent's or guardian's number; kept as the record's own form keeps it.
        guardianPhone: normalisePhone(a.phone) ?? a.phone,
        // The student's own, on the record alone: never on the account, never a sign-in, and no message is sent to them.
        studentPhone: normalisePhone(studentPhone) ?? studentPhone,
        studentEmail: a.email,
        // The student's own category. Whom the seat was set aside for is said of the seat and is not copied here.
        ...(socialCategory ? categoryOnRecord(socialCategory) : {}),
        prn,
        apaarId,
        abcId,
        admissionCategory: a.category,
        admissionQuota: seatKind ? quotaForSeat(a.round.kind as AdmissionRoundKind, seatKind) : fresh.quota,
        admissionRoundId: a.roundId,
        yearOfEntry: a.round.intakeYear,
        updatedByUserId: d.userId,
      },
    });
    // The membership is new in this transaction, so no enrolment of it can stand already; a second press is answered above, under the lock.
    const enrolment = await createEnrolment(tx, { schoolId: d.schoolId, studentMembershipId: membership.id, programmeId: a.programmeId, yearOfEntry: a.round.intakeYear, round: { id: a.roundId, kind: a.round.kind as AdmissionRoundKind }, category: socialCategory, seatKind, seatShare, feeGroup: a.category as CollegeCategory, quota: fresh.quota as AdmissionQuota });
    if (scheme) await tx.studentProgramme.create({ data: { schoolId: d.schoolId, studentMembershipId: membership.id, programmeId: a.programmeId, schemeId: scheme.id, entryYear: a.round.intakeYear, yearOfStudy: 1, semester: 1, entryKind: "FIRST_YEAR", entryYearOfStudy: 1, prn } });
    let demands = 0;
    if (structure) {
      await tx.studentFeePlan.create({ data: { schoolId: d.schoolId, studentMembershipId: membership.id, structureId: structure.id, academicYearId: structure.academicYearId } });
      demands = (await regenerateDemands(tx, d.schoolId, membership.id, structure.academicYearId)).written;
    }
    await syncGradeLevel(tx, [membership.id]);
    const claimed = await tx.collegeApplication.updateMany({ where: { id: a.id, schoolId: d.schoolId, status: "FEE_DUE" }, data: { status: "ADMITTED", admittedMembershipId: membership.id, admittedAt: new Date(), socialCategory, seatKind, seatShare: seatKind ? seatShare : null, quota: enrolment.quota, studentPhone } });
    if (claimed.count !== 1) throw new AccessError("collegeOffice.refuseStep");
    // Written with the admission: the number in it is what keeps the number from being given again (admission-number.ts).
    await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.admit", targetType: "CollegeApplication", targetId: a.id, meta: { membershipId: membership.id, programmeId: a.programmeId, category: a.category, quota: enrolment.quota, demands, admissionNumber } }, tx);
    return { membershipId: membership.id, enrolmentId: enrolment.id, demands, academicYearId: structure?.academicYearId ?? null, fee: fresh };
  });
  // Admitted or cancelled by another call while this one waited for the lock: answered as it now stands.
  if (!minted) return admitStudent(ctx, id, input);
  // This row says of the date what the read under the lock found, which is the date the account was given.
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "student.admit", targetType: "Membership", targetId: minted.membershipId, meta: { fromCollegeAdmission: true, hasBirthdate: minted.fee.birthdate !== null } });

  // The admission fee the college already holds, on the ledger against the first term — the same receipt a counter payment writes.
  let receiptSerial: string | null = null;
  const fee = minted.fee;
  if (fee.admissionFeePaidAt && (fee.admissionFeePaise ?? 0) >= 100 && minted.academicYearId) {
    const first = await db.feeDemand.findFirst({ where: { studentMembershipId: minted.membershipId, academicYearId: minted.academicYearId }, orderBy: DEMAND_ORDER, select: { id: true } });
    const paid = await recordCounterPayment(ctx, { studentMembershipId: minted.membershipId, amountPaise: fee.admissionFeePaise!, method: (fee.admissionFeeMethod as "CASH" | "CHEQUE" | "BANK" | "UPI") ?? "BANK", reference: fee.admissionFeeRef, note: null, demandIds: first ? [first.id] : [], clientId: `college-admission-${a.id}` }).catch((error) => {
      console.error("[college-admissions] admission fee not written to the ledger", error);
      return null;
    });
    receiptSerial = paid?.serial ?? null;
  }
  if (ctx.role === "ADMIN") await issueFirstSignIn(ctx, minted.membershipId).catch((error) => console.error("[college-admissions] first sign-in not issued", error));
  return { studentMembershipId: minted.membershipId, studentCode: code, enrolmentId: minted.enrolmentId, demands: minted.demands, receiptSerial };
}

/**
 * A seat given up. Before admission nothing was paid on the ledger and the
 * refund is the admission fee by the round's rule; after, it is what the student
 * paid this year by that rule, with the caution deposit whole. The rule and its
 * days are the round's alone, and a round that has not confirmed them, or lacks
 * the day the rule needs, cancels no seat. The seat's
 * enrolment is cancelled and the membership closed; nobody who never
 * studied becomes an alumnus.
 */
export async function cancelAdmission(ctx: ActiveContext, id: string, input: { reason: string; rule?: RefundRule } & RefundDays & SeatRefill, now: Date = new Date()): Promise<CollegeApplicationView> {
  const d = await desk(ctx);
  const a = await officeApp(d, id);
  if (a.status === "CANCELLED" || a.status === "REFUNDED") return applicationView(a);
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: d.schoolId }, select: { timezone: true } });
  const cancelKey = todayKey(timezone, now);
  const done = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    // UNDER THE ADMISSION'S OWN LOCK, READ AGAIN (TA-529). The cancel read the application before an admission
    // committed, cancelled no enrolment and wrote CANCELLED over ADMITTED, leaving an active student on a cancelled
    // application and its seat counted free. Now an admission and a cancel take turns, and the cancel works on the
    // application as the admission left it; its write is conditional on that state.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${`college-seats:${d.schoolId}`}))`;
    const cur = await tx.collegeApplication.findFirst({ where: { id: a.id, schoolId: d.schoolId }, select: { status: true, admittedMembershipId: true, admissionFeePaidAt: true, admissionFeePaise: true } });
    if (!cur || cur.status === "CANCELLED" || cur.status === "REFUNDED") return null;
    const rules = await seatRule(d.schoolId, a, input, tx);
    const { paidPaise, cautionPaise, feeTermId } = await paidAtCancel(d.schoolId, a.id, cur, tx);
    const refund = refundFor({ ...rules, paidPaise, cautionPaise, cancelKey, seatRefilled: input.seatRefilled, refilledSharePaise: input.refilledSharePaise });
    let cancelledDemands = 0;
    let textsBlanked = 0;
    if (cur.admittedMembershipId) {
      // THE SEAT'S UNPAID TERMS GO WITH IT (TA-079), as recordDeparture's do (A3-journeys-15): an instalment with
      // nothing paid against it is CANCELLED, the row kept, so the outstanding figure, the collection sheet and the
      // defaulters list stop counting a student who gave the seat up. One with money against it is left as it stands,
      // and so is the term the admission's fee is still being posted against.
      cancelledDemands = (await tx.feeDemand.updateMany({ where: { schoolId: d.schoolId, studentMembershipId: cur.admittedMembershipId, status: "OPEN", paidPaise: 0, allocations: { none: {} }, ...(feeTermId ? { id: { not: feeTermId } } : {}) }, data: { status: "CANCELLED" } })).count;
      await tx.programmeEnrolment.updateMany({ where: { studentMembershipId: cur.admittedMembershipId, programmeId: a.programmeId }, data: { status: "CANCELLED" } });
      await tx.membership.update({ where: { id: cur.admittedMembershipId }, data: { leftAt: now } });
      // TA-457 (decision 0002): the student who gave the seat up, and each family guardian with no other student on
      // the roll here, have left; the number and the words of their texts at the college are blanked, a STOP reply
      // keeping its number.
      const student = await tx.membership.findUniqueOrThrow({ where: { id: cur.admittedMembershipId }, select: { userId: true } });
      textsBlanked = await blankTextsOfLeavers(tx, d.schoolId, [student.userId, ...(await familyGuardiansOfPupil(tx, cur.admittedMembershipId))]);
    }
    const moved = await tx.collegeApplication.updateMany({ where: { id: a.id, schoolId: d.schoolId, status: cur.status }, data: { status: "CANCELLED", cancelledAt: now, cancelReason: input.reason.trim().slice(0, 300), refundPaise: refund.refundPaise, refundSlab: refund.slab, refundRecordedAt: now } });
    if (moved.count !== 1) throw new AccessError("collegeOffice.refuseStep");
    return { rule: rules.rule, refund, paidPaise, cautionPaise, cancelledDemands, textsBlanked };
  });
  const updated = await officeApp(d, id);
  if (!done) return applicationView(updated);
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.cancel", targetType: "CollegeApplication", targetId: a.id, meta: { rule: done.rule, slab: done.refund.slab, refundPaise: done.refund.refundPaise, paidPaise: done.paidPaise, cautionPaise: done.cautionPaise, cancelledDemands: done.cancelledDemands, textsBlanked: done.textsBlanked } });
  return applicationView(updated);
}

/** The seat's programme and round, read for the rule its refund follows. */
async function seatRule(schoolId: string, a: { roundId: string; programmeId: string }, named: { rule?: RefundRule } & RefundDays, client: Pick<typeof db, "admissionRound" | "programme"> = db): Promise<{ rule: RefundRule } & RefundDays> {
  const round = await client.admissionRound.findFirstOrThrow({ where: { id: a.roundId, schoolId }, select: { refundRulesJson: true } });
  const programme = await client.programme.findFirst({ where: { id: a.programmeId, schoolId }, select: { regulator: true } });
  return followedRule(refundRulesOf(round.refundRulesJson), programme?.regulator ?? null, named);
}

/** What was paid on the seat as a cancellation counts it, with the term the admission's fee is still being posted against. */
async function paidAtCancel(schoolId: string, applicationId: string, cur: Parameters<typeof paidOnSeat>[1], client: Pick<typeof db, "feeDemand" | "feeHead" | "feePayment"> = db): Promise<{ paidPaise: number; cautionPaise: number; feeTermId: string | null }> {
  let { paidPaise, cautionPaise } = await paidOnSeat(schoolId, cur, client);
  // THE ADMISSION'S FEE MAY NOT BE ON THE LEDGER YET (TA-529, second reader). admitStudent posts the fee the college
  // already holds after its transaction commits, and a cancel queued on the seat lock runs the moment it does: the
  // first term then read unpaid and was cancelled below, the fee's own posting was refused (fees.refuseDemandsChanged,
  // only logged), and the money was on no ledger with a refund worked out on nothing. While no payment of this
  // admission (clientId college-admission-<id>) is on the ledger, the recorded fee counts as paid on the term it is
  // posted against, and that term is left standing for it.
  let feeTermId: string | null = null;
  if (cur.status === "ADMITTED" && cur.admittedMembershipId && cur.admissionFeePaidAt && (cur.admissionFeePaise ?? 0) >= 100) {
    const posted = await client.feePayment.findFirst({ where: { schoolId, clientId: `college-admission-${applicationId}` }, select: { id: true } });
    if (!posted) {
      const fee = cur.admissionFeePaise ?? 0;
      // The term admitStudent posts it against: the new seat's earliest due.
      const term = await client.feeDemand.findFirst({ where: { schoolId, studentMembershipId: cur.admittedMembershipId, status: { not: "CANCELLED" } }, orderBy: DEMAND_ORDER, select: { id: true, paidPaise: true, netPaise: true, linesJson: true } });
      paidPaise += fee;
      if (term) {
        feeTermId = term.id;
        cautionPaise += (await cautionPaidOn(schoolId, [{ paidPaise: term.paidPaise + fee, netPaise: term.netPaise, linesJson: term.linesJson }], client)) - (await cautionPaidOn(schoolId, [term], client));
      }
    }
  }
  return { paidPaise, cautionPaise, feeTermId };
}

export type RefundToday = { cancelKey: string; paidPaise: number; rule: RefundRule | null; refuse: TranslationKey | null; back: { slab: RefundSlabCode; refundPaise: number } | null; refilledBackPaise: number | null };
/**
 * What would come back if the seat were cancelled today, for the page to say before the button: the same reading of the
 * round's rule and of the money paid as the cancellation's own. `refuse` says why it would be refused. Once classes have
 * begun under the technical council's rule there are two answers, `back` for a seat not filled again and
 * `refilledBackPaise` for one that was, before the share the college keeps. Null on a seat already cancelled.
 */
export async function refundIfCancelledToday(ctx: ActiveContext, id: string, now: Date = new Date()): Promise<RefundToday | null> {
  const d = await desk(ctx, [...OFFICE_READ, "ACCOUNTS"]);
  const a = await officeApp(d, id);
  if (a.status === "CANCELLED" || a.status === "REFUNDED") return null;
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: d.schoolId }, select: { timezone: true } });
  const cancelKey = todayKey(timezone, now);
  const { paidPaise, cautionPaise } = await paidAtCancel(d.schoolId, a.id, a);
  const answer: RefundToday = { cancelKey, paidPaise, rule: null, refuse: null, back: null, refilledBackPaise: null };
  try {
    const rules = await seatRule(d.schoolId, a, {});
    answer.rule = rules.rule;
    const { slab, refundPaise } = refundFor({ ...rules, paidPaise, cautionPaise, cancelKey, seatRefilled: false });
    answer.back = { slab, refundPaise };
    if (slab === "AICTE_SEAT_NOT_FILLED") answer.refilledBackPaise = refundFor({ ...rules, paidPaise, cautionPaise, cancelKey, refilledSharePaise: 0 }).refundPaise;
  } catch (e) {
    if (!(e instanceof AccessError)) throw e;
    answer.refuse = e.key;
  }
  return answer;
}

/**
 * What was paid on a seat: before admission the admission fee once recorded, after it what the student paid this
 * year on the ledger, with the caution deposit inside it. The cancellation's slab reads it, and a refund asked
 * outside the slab is bounded by it (A3-S-15).
 */
export async function paidOnSeat(schoolId: string, a: { status: string; admittedMembershipId: string | null; admissionFeePaidAt: Date | null; admissionFeePaise: number | null }, client: Pick<typeof db, "feeDemand" | "feeHead"> = db): Promise<{ paidPaise: number; cautionPaise: number }> {
  if (a.admittedMembershipId && (a.status === "ADMITTED" || a.status === "CANCELLED" || a.status === "REFUNDED")) {
    const demands = await client.feeDemand.findMany({ where: { studentMembershipId: a.admittedMembershipId, schoolId, status: { not: "CANCELLED" } }, select: { paidPaise: true, netPaise: true, linesJson: true } });
    return { paidPaise: demands.reduce((s, x) => s + x.paidPaise, 0), cautionPaise: await cautionPaidOn(schoolId, demands, client) };
  }
  return { paidPaise: a.admissionFeePaidAt ? (a.admissionFeePaise ?? 0) : 0, cautionPaise: 0 };
}

/** The caution deposit inside what was paid: each demand's CAUTION_DEPOSIT lines, in proportion to what the demand has received. */
export async function cautionPaidOn(schoolId: string, demands: { paidPaise: number; netPaise: number; linesJson: string }[], client: Pick<typeof db, "feeHead" | "feeDemand"> = db): Promise<number> {
  const cautionHeads = new Set((await client.feeHead.findMany({ where: { schoolId, kind: "CAUTION_DEPOSIT" }, select: { id: true } })).map((h) => h.id));
  if (!cautionHeads.size) return 0;
  return (await withCarriedDeposits(schoolId, demands, cautionHeads, client)).reduce((total, dm) => total + cautionOn(dm, cautionHeads), 0);
}

/**
 * The same demands, each balance carried from an earlier year (a line coded OB) saying how much of it is a deposit. A
 * carry made since 23 December 2026 wrote that on its line (fees-reports.ts); an earlier one is read back to the demand
 * it came from, whose id the line holds, and so on back.
 */
export async function withCarriedDeposits<T extends { linesJson: string }>(schoolId: string, demands: T[], cautionHeads: Set<string>, client: Pick<typeof db, "feeDemand"> = db): Promise<T[]> {
  if (!cautionHeads.size) return demands;
  const linesOf = (dm: T) => readJson<DemandLine[]>(dm.linesJson, []);
  const from = [...new Set(demands.flatMap((dm) => linesOf(dm).filter((l) => l.code === "OB" && !l.deposits).map((l) => l.headId)))];
  if (!from.length) return demands;
  const rows = await client.feeDemand.findMany({ where: { id: { in: from }, schoolId }, select: { id: true, netPaise: true, paidPaise: true, linesJson: true } });
  const old = new Map((await withCarriedDeposits(schoolId, rows, cautionHeads, client)).map((r) => [r.id, r]));
  return demands.map((dm) => {
    const lines = linesOf(dm);
    if (!lines.some((l) => old.has(l.headId))) return dm;
    return { ...dm, linesJson: writeJson(lines.map((l) => (l.code === "OB" && !l.deposits && old.has(l.headId) ? { ...l, deposits: depositsStillDue(old.get(l.headId)!, cautionHeads) } : l))) };
  });
}

/** The deposit lines on a demand, those of a carried balance among them. */
function depositLines(linesJson: string, cautionHeads: Set<string>): CarriedDeposit[] {
  return readJson<DemandLine[]>(linesJson, []).flatMap((l) => (cautionHeads.has(l.headId) ? [{ headId: l.headId, code: l.code, name: l.name, paise: l.grossPaise - l.concessionPaise }] : (l.deposits ?? [])));
}

/** What of a demand's deposit is still unpaid, head by head: the rest of the share `cautionOn` calls paid. */
export function depositsStillDue(dm: { paidPaise: number; netPaise: number; linesJson: string }, cautionHeads: Set<string>): CarriedDeposit[] {
  const lines = depositLines(dm.linesJson, cautionHeads);
  const asked = lines.reduce((s, l) => s + l.paise, 0);
  const due = Math.max(0, Math.min(asked - cautionOn(dm, cautionHeads), dm.netPaise - dm.paidPaise));
  return sharedOver(lines, due);
}

/** `paise` over the deposit lines in proportion, the last taking the rounding: whole paise that add up. */
export function sharedOver(lines: CarriedDeposit[], paise: number): CarriedDeposit[] {
  const asked = lines.reduce((s, l) => s + l.paise, 0);
  let left = paise;
  return lines
    .map((l, i) => {
      const share = i === lines.length - 1 ? left : asked > 0 ? Math.min(left, Math.round((paise * l.paise) / asked)) : 0;
      left -= share;
      return { ...l, paise: share };
    })
    .filter((l) => l.paise > 0);
}

/** The deposit asked for on one demand, and the part of it paid (deposits.ts reads these for the whole college at once). */
export function cautionLineOn(dm: { linesJson: string }, cautionHeads: Set<string>): number {
  return depositLines(dm.linesJson, cautionHeads).reduce((s, l) => s + l.paise, 0);
}
export function cautionOn(dm: { paidPaise: number; netPaise: number; linesJson: string }, cautionHeads: Set<string>): number {
  const caution = cautionLineOn(dm, cautionHeads);
  return caution > 0 && dm.netPaise > 0 ? Math.min(caution, Math.round((caution * Math.min(dm.paidPaise, dm.netPaise)) / dm.netPaise)) : 0;
}

/** The college's bank paid the refund back: its reference closes the case. */
export async function recordRefund(ctx: ActiveContext, id: string, reference: string): Promise<CollegeApplicationView> {
  const d = await desk(ctx, MONEY_DESK);
  const a = await officeApp(d, id);
  if (a.status === "REFUNDED") return applicationView(a);
  if (a.status !== "CANCELLED") throw new AccessError("collegeOffice.refuseStep");
  // A refund outside the slab waits for the principal before the bank pays anything (5 Oct 2026).
  if (a.refundAskStatus === "ASKED") throw new AccessError("collegeDesks.refuseRefundWaiting");
  const ref = reference.trim().slice(0, 80);
  // THE REFUND REACHES THE BOOKS (TA-079). It was two fields on the application: the seat's payments stayed PAID in
  // "Fees collected" and the finance table, and the Tally export carried the receipt with no voucher for the money
  // going back. Now, in the same transaction as the close, the refund is written as the FeeRefund rows the books read,
  // against the seat's PAID ledger payments newest first, as money already paid back from the college's bank (DONE;
  // decision 0003). Each refund takes its amount off the payment's allocations, newest first, as requestRefund does,
  // so a payment's allocations and its settled refunds still add up to what it was (the ledger's rule, which the data
  // audit's fee-payment check holds; a second reader found the first version left the allocations whole). A term the
  // cut leaves short is not owed by a student who gave the seat up: it is CANCELLED, its paid figure what is left on
  // it, as the cancel did with the terms nothing was paid on. A seat cancelled before admission put nothing on the
  // ledger, and writes nothing here.
  const booked = await db.$tenantTransaction(async (raw) => {
    const tx = raw as typeof db;
    const moved = await tx.collegeApplication.updateMany({ where: { id: a.id, schoolId: d.schoolId, status: "CANCELLED", OR: [{ refundAskStatus: null }, { refundAskStatus: { not: "ASKED" } }] }, data: { status: "REFUNDED", refundReference: ref } });
    if (moved.count !== 1) return null;
    const seat = await tx.collegeApplication.findUniqueOrThrow({ where: { id: a.id }, select: { refundPaise: true, admittedMembershipId: true } });
    let paise = 0;
    let left = seat.refundPaise ?? 0;
    const touched = new Set<string>();
    if (seat.admittedMembershipId && left > 0) {
      await tx.$queryRaw`SELECT "id" FROM "FeePayment" WHERE "schoolId" = ${d.schoolId} AND "studentMembershipId" = ${seat.admittedMembershipId} AND "status" = 'PAID' ORDER BY "id" FOR UPDATE`;
      const payments = await tx.feePayment.findMany({ where: { schoolId: d.schoolId, studentMembershipId: seat.admittedMembershipId, status: "PAID" }, orderBy: [{ paidAt: "desc" }, { id: "desc" }], select: { id: true, amountPaise: true, refunds: { where: { status: { not: "FAILED" } }, select: { amountPaise: true } } } });
      for (const p of payments) {
        if (left <= 0) break;
        const room = p.amountPaise - p.refunds.reduce((s, r) => s + r.amountPaise, 0);
        const take = Math.min(room, left);
        if (take <= 0) continue;
        const cuts: { allocationId: string; amountPaise: number }[] = [];
        let toCut = take;
        for (const al of await tx.feeAllocation.findMany({ where: { paymentId: p.id }, orderBy: { id: "desc" }, select: { id: true, demandId: true, amountPaise: true } })) {
          if (toCut <= 0) break;
          const cut = Math.min(al.amountPaise, toCut);
          if (cut <= 0) continue;
          await tx.feeAllocation.update({ where: { id: al.id }, data: { amountPaise: al.amountPaise - cut } });
          cuts.push({ allocationId: al.id, amountPaise: cut });
          touched.add(al.demandId);
          toCut -= cut;
        }
        await tx.feeRefund.create({ data: { schoolId: d.schoolId, paymentId: p.id, amountPaise: take, reason: ref, status: "DONE", cutsJson: JSON.stringify(cuts), requestedByUserId: d.userId, settledAt: new Date() } });
        if (take === room) await tx.feePayment.update({ where: { id: p.id }, data: { status: "REFUNDED" } });
        left -= take;
        paise += take;
      }
      // The terms the refund cut: paid in full still stands PAID; short of it, the seat is gone and nothing more is owed.
      for (const demandId of touched) {
        const [dm, settled] = await Promise.all([
          tx.feeDemand.findUniqueOrThrow({ where: { id: demandId }, select: { netPaise: true, status: true } }),
          tx.feeAllocation.aggregate({ where: { demandId, payment: { status: { in: ["PAID", "REFUNDED"] } } }, _sum: { amountPaise: true } }),
        ]);
        if (dm.status === "WAIVED" || dm.status === "CANCELLED" || dm.status === "CARRIED") continue;
        const paidNow = settled._sum.amountPaise ?? 0;
        await tx.feeDemand.update({ where: { id: demandId }, data: { paidPaise: paidNow, status: paidNow >= dm.netPaise ? "PAID" : "CANCELLED" } });
      }
    }
    return { paise, refundPaise: seat.refundPaise };
  });
  const updated = await officeApp(d, id);
  if (!booked) {
    if (updated.status === "REFUNDED") return applicationView(updated);
    throw new AccessError(updated.refundAskStatus === "ASKED" ? "collegeDesks.refuseRefundWaiting" : "collegeOffice.refuseStep");
  }
  await audit({ schoolId: d.schoolId, actorUserId: d.userId, action: "college.admissions.refund", targetType: "CollegeApplication", targetId: a.id, meta: { refundPaise: booked.refundPaise, bookedPaise: booked.paise } });
  return applicationView(updated);
}

/**
 * THE SEATS AWAITING THEIR REFUND (R-60, risks batch 5 Oct 2026; 08's recommended option): CANCELLED with the
 * admission fee paid and no bank reference yet, for ADMIN and ACCOUNTS. The applications list is the office's and
 * the head's; the accounts desk reached such a seat only from the refunds-outside-the-slab list or a link. Read, never
 * stored; the refund itself is recorded by `recordRefund` as before. A refund under the technical council's rule is to be
 * paid within AICTE_REFUND_DAYS: its last day is said, and those past it come first.
 */
/** The last day to pay a refund by the technical council's rule, by the college's own calendar; null under any other rule, or where nothing is due. */
export function refundPayBy(a: { refundSlab: string | null; refundPaise: number | null; cancelledAt: Date | string | null }, timezone: string): string | null {
  if (!a.refundSlab?.startsWith("AICTE") || !a.cancelledAt || (a.refundPaise ?? 0) <= 0) return null;
  return addDaysToKey(todayKey(timezone, new Date(a.cancelledAt)), AICTE_REFUND_DAYS);
}

export async function refundsAwaiting(ctx: ActiveContext): Promise<RefundsAwaiting> {
  const d = await desk(ctx, MONEY_DESK);
  const rows = await db.collegeApplication.findMany({
    where: { schoolId: d.schoolId, status: "CANCELLED", refundReference: null, admissionFeePaidAt: { not: null } },
    orderBy: [{ cancelledAt: "asc" }, { id: "asc" }],
    take: 500,
    select: { id: true, number: true, applicantName: true, programmeId: true, cancelledAt: true, admissionFeePaise: true, refundPaise: true, refundSlab: true, refundAskStatus: true },
  });
  const programmes = new Map((await db.programme.findMany({ where: { schoolId: d.schoolId, id: { in: [...new Set(rows.map((r) => r.programmeId))] } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  const { timezone } = await db.school.findUniqueOrThrow({ where: { id: d.schoolId }, select: { timezone: true } });
  const today = todayKey(timezone);
  const due = rows.map((r) => ({ ...r, payByKey: refundPayBy(r, timezone) })).map((r) => ({ ...r, overdue: r.payByKey !== null && r.payByKey < today }));
  return {
    // The sort is stable: the oldest cancellation stays first within the overdue and within the rest.
    items: due.sort((a, b) => Number(b.overdue) - Number(a.overdue)).map((r) => ({ applicationId: r.id, payByKey: r.payByKey, overdue: r.overdue, number: r.number, applicantName: r.applicantName, programmeName: programmes.get(r.programmeId) ?? "", cancelledAt: r.cancelledAt?.toISOString() ?? null, admissionFeePaise: r.admissionFeePaise ?? 0, refundPaise: r.refundPaise ?? 0, refundSlab: r.refundSlab, askStatus: r.refundAskStatus })),
  };
}

/**
 * THE ADMISSION REGISTER as the university's inspection asks for it: one row
 * per admitted student of the intake, in admission order, with the
 * register number, the university's PRN, the student's own category (the old
 * fee group while it is not on record), quota and round, the APAAR and ABC
 * ids, and last the kind of seat and whom it was set aside for. Column headings are in the college's own language.
 */
export async function admissionRegister(ctx: ActiveContext, intakeYear: number, t: Translate): Promise<{ filename: string; csv: string }> {
  const d = await desk(ctx, OFFICE_READ);
  const rows = await db.collegeApplication.findMany({
    where: { schoolId: d.schoolId, status: { in: ["ADMITTED", "CANCELLED", "REFUNDED"] }, admittedMembershipId: { not: null }, round: { intakeYear } },
    orderBy: [{ admittedAt: "asc" }],
    include: { round: { select: { name: true } }, capAllotment: { select: { cetApplicationId: true } }, admitted: { select: { studentCode: true, pupilRecord: { select: { admissionNumber: true, category: true, gender: true, prn: true, apaarId: true, abcId: true } } } } },
  });
  const programmes = new Map((await db.programme.findMany({ where: { schoolId: d.schoolId }, select: { id: true, code: true, name: true } })).map((p) => [p.id, `${p.code} ${p.name}`]));
  const H = (k: string) => t(`collegeOffice.register${k}` as TranslationKey);
  const headers = [H("Serial"), H("Number"), H("Prn"), H("Name"), H("Gender"), H("Dob"), H("Category"), H("Quota"), H("Round"), H("CetId"), H("Programme"), H("Date"), H("Status"), H("Apaar"), H("Abc"), H("Seat"), H("Share")];
  const out = rows.map((r, i) => ({
    [headers[0]!]: i + 1,
    [headers[1]!]: r.admitted?.pupilRecord?.admissionNumber ?? "",
    [headers[2]!]: r.admitted?.pupilRecord?.prn ?? "",
    [headers[3]!]: r.applicantName,
    [headers[4]!]: r.admitted?.pupilRecord?.gender ?? r.gender ?? "",
    [headers[5]!]: r.birthdate ? dateToDay(r.birthdate) : "",
    [headers[6]!]: recordedCategory(r.admitted?.pupilRecord?.category) ? categoryWords(t, r.admitted!.pupilRecord!.category) : r.category,
    [headers[7]!]: r.quota,
    [headers[8]!]: r.round.name,
    [headers[9]!]: r.capAllotment?.cetApplicationId ?? "",
    [headers[10]!]: programmes.get(r.programmeId) ?? "",
    [headers[11]!]: r.admittedAt ? dateToDay(r.admittedAt) : "",
    [headers[12]!]: r.status,
    [headers[13]!]: r.admitted?.pupilRecord?.apaarId ?? "",
    [headers[14]!]: r.admitted?.pupilRecord?.abcId ?? "",
    [headers[15]!]: isSeatKind(r.seatKind) ? seatWords(t, r.seatKind) : "",
    [headers[16]!]: shareWords(t, r.seatShare),
  }));
  return { filename: `admission-register-${intakeYear}.csv`, csv: toCsv(out, headers) };
}
