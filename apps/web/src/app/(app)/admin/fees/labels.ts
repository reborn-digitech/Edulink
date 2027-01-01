import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";

/**
 * The words for the fees ledger's enumerations — methods, statuses, head
 * kinds — as KEYS, so a server page and a client form resolve them in the
 * reader's language and never carry an English word across the boundary.
 * Unknown values (a status added later) fall back to the raw code rather
 * than a crash.
 */

export const METHOD_KEY: Record<string, TranslationKey> = {
  ONLINE: "fees.methodOnline",
  UPI: "fees.methodUpi",
  CASH: "fees.methodCash",
  CHEQUE: "fees.methodCheque",
  BANK: "fees.methodBank",
};

export const PAY_STATUS_KEY: Record<string, TranslationKey> = {
  INITIATED: "fees.payStatusInitiated",
  CLAIMED: "fees.payStatusClaimed",
  PAID: "fees.payStatusPaid",
  FAILED: "fees.payStatusFailed",
  REVERSED: "fees.payStatusReversed",
  REFUNDED: "fees.payStatusRefunded",
  UNALLOCATED: "fees.payStatusUnallocated",
};

export const PAY_STATUS_TONE: Record<string, "neutral" | "ok" | "warn" | "danger" | "info"> = {
  INITIATED: "neutral",
  CLAIMED: "warn",
  PAID: "ok",
  FAILED: "danger",
  REVERSED: "danger",
  REFUNDED: "info",
  UNALLOCATED: "warn",
};

export const DEMAND_STATUS_KEY: Record<string, TranslationKey> = {
  OPEN: "fees.statusOpen",
  PART: "fees.statusPart",
  PAID: "fees.statusPaid",
  WAIVED: "fees.statusWaived",
  CANCELLED: "fees.statusCancelled",
  CARRIED: "fees.statusCarried",
};

export const HEAD_KIND_KEY: Record<string, TranslationKey> = {
  TUITION: "fees.headKindTuition",
  TRANSPORT: "fees.headKindTransport",
  EXAM: "fees.headKindExam",
  ACTIVITY: "fees.headKindActivity",
  OTHER: "fees.headKindOther",
  // A college's heads (4 Oct 2026).
  DEVELOPMENT: "collegeOffice.headDEVELOPMENT",
  LIBRARY: "collegeOffice.headLIBRARY",
  LABORATORY: "collegeOffice.headLABORATORY",
  HOSTEL: "collegeOffice.headHOSTEL",
  MESS: "collegeOffice.headMESS",
  CAUTION_DEPOSIT: "collegeOffice.headCAUTION_DEPOSIT",
  UNIVERSITY: "collegeOffice.headUNIVERSITY",
};

export const CONCESSION_KIND_KEY: Record<string, TranslationKey> = {
  PERCENT: "fees.concessionPercent",
  AMOUNT: "fees.concessionAmount",
};

export const MATCH_PROBLEM_KEY: Record<string, TranslationKey> = {
  "no-utr": "fees.matchNoUtr",
  "no-amount": "fees.matchNoAmount",
  "no-claim": "fees.matchNoClaim",
  "amount-differs": "fees.matchAmountDiffers",
};

/** Whom a structure is for: a school's grade or every grade; at a college the programme and the year of study, "—" where neither was given. */
export function structureFor(s: { gradeLevel: string | null; programmeCode?: string; yearOfStudy?: number }, college: boolean, t: Translate): string {
  if (!college) return s.gradeLevel ?? t("fees.structureAllGrades");
  return [s.programmeCode, s.yearOfStudy ? t("deskParity.structureYearOf", { year: s.yearOfStudy }) : null].filter(Boolean).join(" · ") || "—";
}

/** The receipt page the office and the family share. */
export const receiptHref = (receiptId: string) => `/fees/receipts/${receiptId}`;
export const pupilHref = (studentMembershipId: string) => `/admin/fees/pupils/${studentMembershipId}`;
