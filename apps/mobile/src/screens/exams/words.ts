import type { MissedReason, WithheldReason } from "@edulink/contracts";
import type { Translate, TranslationKey } from "@edulink/i18n";

/**
 * The exam cell's coded words on the phone (module EXAMS, 4 Oct 2026), as the
 * web's components/exam-cell/parts.tsx says them.
 */
export const FORM_STATUS_KEY: Record<string, TranslationKey> = { DRAFT: "examCell.formDRAFT", SUBMITTED: "examCell.formSUBMITTED", APPROVED: "examCell.formAPPROVED", REFUSED: "examCell.formREFUSED" };
export const RESULT_KEY: Record<string, TranslationKey> = { PASS: "examCell.resultPASS", FAIL: "examCell.resultFAIL", ATKT: "examCell.resultATKT", ABSENT: "examCell.resultABSENT" };
export const CLASS_KEY: Record<string, TranslationKey> = { DISTINCTION: "examCell.classDISTINCTION", FIRST: "examCell.classFIRST", HIGHER_SECOND: "examCell.classHIGHER_SECOND", SECOND: "examCell.classSECOND", PASS: "examCell.classPASS" };
const DOC_KIND_KEY: Record<string, TranslationKey> = { GRADE_CARD: "examCell.docGradeCard", TRANSCRIPT: "examCell.docTranscript", DEGREE: "examCell.docDegree" };
/** What a paper is called; one for the whole programme that is no degree is headed as a certificate. */
export const docKey = (d: { kind: string; noDegree?: true }): TranslationKey => (d.noDegree ? "examCell.docAward" : DOC_KIND_KEY[d.kind]!);
export const REVAL_KIND_KEY: Record<string, TranslationKey> = { PHOTOCOPY: "examCell.revalPHOTOCOPY", REVAL: "examCell.revalREVAL" };
export const REVAL_OUTCOME_KEY: Record<string, TranslationKey> = { PROVIDED: "examCell.outcomePROVIDED", UNCHANGED: "examCell.outcomeUNCHANGED", CHANGED: "examCell.outcomeCHANGED" };
export const BACKLOG_KEY: Record<string, TranslationKey> = { OPEN: "examCell.backlogOPEN", CLEARED: "examCell.backlogCLEARED", LAPSED: "examCell.backlogLAPSED" };
const CREDIT_KEY: Record<string, TranslationKey> = { PENDING: "examCell.creditPENDING", SENT: "examCell.creditSENT", FAILED: "examCell.creditFAILED" };
/** Where a term's credits stand with the credit bank; those that could not go for want of an APAAR number say so. */
export const creditState = (t: Translate, c: { status: string; apaarId: string | null }): string => [t(CREDIT_KEY[c.status]!), ...(c.status === "FAILED" && !c.apaarId ? [t("examCell.creditNoApaar")] : [])].join(": ");
export const SESSION_STATUS_KEY: Record<string, TranslationKey> = { DRAFT: "examCell.statusDRAFT", FORMS: "examCell.statusFORMS", CONDUCT: "examCell.statusCONDUCT", ASSESSMENT: "examCell.statusASSESSMENT", PUBLISHED: "examCell.statusPUBLISHED", CLOSED: "examCell.statusCLOSED" };
export const DUTY_KEY: Record<string, TranslationKey> = { ASSIGNED: "examCell.dutyASSIGNED", SWAPPED: "examCell.dutySWAPPED", DONE: "examCell.dutyDONE" };
export const PAPER_KEY: Record<string, TranslationKey> = { ASSIGNED: "examCell.paperASSIGNED", SUBMITTED: "examCell.paperSUBMITTED", MODERATED: "examCell.paperMODERATED" };
export const PAY_KEY: Record<string, TranslationKey> = { SETTER: "examCell.payKindSETTER", MODERATOR: "examCell.payKindMODERATOR", INVIGILATOR: "examCell.payKindINVIGILATOR", ASSESSOR: "examCell.payKindASSESSOR" };

export const HELD_REASON_KEY: Record<WithheldReason, TranslationKey> = { MARK_MISSING: "examCell.heldMARK_MISSING", INTERNAL_MISSING: "examCell.heldINTERNAL_MISSING", BOOK_LOST: "examCell.heldBOOK_LOST", UNFAIR_MEANS_OPEN: "examCell.heldUNFAIR_MEANS_OPEN", RECORD_CHECK: "examCell.heldRECORD_CHECK" };
export const MISSED_REASON_KEY: Record<MissedReason, TranslationKey> = { NOT_SENT: "examCell.missedNOT_SENT", REFUSED: "examCell.missedREFUSED", SHORT: "examCell.missedSHORT", DEBARRED: "examCell.missedDEBARRED" };
/** Why an old paper was opened with no attempt: the student was not entered for it. A guardian's answer has no reason. */
export const missedText = (t: Translate, m: { sessionName: string; reason?: MissedReason }): string => (m.reason ? t("examCell.missedLine", { session: m.sessionName, reason: t(MISSED_REASON_KEY[m.reason]) }) : t("examCell.missedLineOnly", { session: m.sessionName }));

/** Thousandths as marks: 45500 → "45.5". */
export const marks = (milli: number | null | undefined) => (milli === null || milli === undefined ? "—" : String(Math.round(milli) / 1000));
