import type { ReactNode } from "react";
import { CheckCircleIcon, WarningIcon } from "@phosphor-icons/react/ssr";
import { formatPaise, type Locale } from "@edulink/i18n";
import type { ExamAnalytics, ExamSessionRow, MissedReason, TermResultView, WithheldReason } from "@edulink/contracts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { TabBar } from "@/components/ui/tabs";
import { ModuleOff } from "@/components/module-off";
import { dateKeyInZone, formatInZone, isoToDisplayDate, zonedStartOfDay } from "@/lib/dates";
import { SURVEY_MIN_RESPONSES } from "@/lib/iqac-rules";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { isProductSentence } from "@/lib/i18n/product-sentence";
import { CourseParts, courseNames } from "./course-parts";

/**
 * The exam cell's shared pieces (module EXAMS, 4 Oct 2026): the message a form
 * came back with, the session's frame and tabs, the words for each coded
 * status, and a term's result table that the controller's, the student's
 * and the guardian's pages all draw. Every button is a form posting to
 * app/(app)/exam-cell/actions.ts with `back`.
 */

export const SESSION_STATUS_KEY: Record<string, TranslationKey> = {
  DRAFT: "examCell.statusDRAFT",
  FORMS: "examCell.statusFORMS",
  CONDUCT: "examCell.statusCONDUCT",
  ASSESSMENT: "examCell.statusASSESSMENT",
  PUBLISHED: "examCell.statusPUBLISHED",
  CLOSED: "examCell.statusCLOSED",
};
export const FORM_STATUS_KEY: Record<string, TranslationKey> = { DRAFT: "examCell.formDRAFT", SUBMITTED: "examCell.formSUBMITTED", APPROVED: "examCell.formAPPROVED", REFUSED: "examCell.formREFUSED" };
export const COURSE_STATUS_KEY: Record<string, TranslationKey> = { PASS: "examCell.resultPASS", FAIL: "examCell.resultFAIL", ATKT: "examCell.resultATKT", ABSENT: "examCell.resultABSENT" };
export const TERM_STATUS_KEY: Record<string, TranslationKey> = { PASS: "examCell.resultPASS", ATKT: "examCell.resultATKT", FAIL: "examCell.resultFAIL" };
export const CLASS_KEY: Record<string, TranslationKey> = { DISTINCTION: "examCell.classDISTINCTION", FIRST: "examCell.classFIRST", HIGHER_SECOND: "examCell.classHIGHER_SECOND", SECOND: "examCell.classSECOND", PASS: "examCell.classPASS" };
export const RUN_STATUS_KEY: Record<string, TranslationKey> = { DRAFT: "examCell.runDRAFT", PUBLISHED: "examCell.runPUBLISHED", SUPERSEDED: "examCell.runSUPERSEDED" };
export const KIND_KEY: Record<string, TranslationKey> = { REGULAR: "examCell.kindREGULAR", SUPPLEMENTARY: "examCell.kindSUPPLEMENTARY", BACKLOG: "examCell.kindBACKLOG" };
export const DUTY_STATUS_KEY: Record<string, TranslationKey> = { ASSIGNED: "examCell.dutyASSIGNED", SWAPPED: "examCell.dutySWAPPED", DONE: "examCell.dutyDONE" };
export const MALPRACTICE_KEY: Record<string, TranslationKey> = { NO_ACTION: "examCell.decisionNO_ACTION", WARNING: "examCell.decisionWARNING", CANCEL_PAPER: "examCell.decisionCANCEL_PAPER", CANCEL_SESSION: "examCell.decisionCANCEL_SESSION", DEBAR_NEXT: "examCell.decisionDEBAR_NEXT" };
export const REMUNERATION_KEY: Record<string, TranslationKey> = { SETTER: "examCell.payKindSETTER", MODERATOR: "examCell.payKindMODERATOR", INVIGILATOR: "examCell.payKindINVIGILATOR", ASSESSOR: "examCell.payKindASSESSOR" };
export const REVAL_KIND_KEY: Record<string, TranslationKey> = { PHOTOCOPY: "examCell.revalPHOTOCOPY", REVAL: "examCell.revalREVAL" };
export const REVAL_OUTCOME_KEY: Record<string, TranslationKey> = { PROVIDED: "examCell.outcomePROVIDED", UNCHANGED: "examCell.outcomeUNCHANGED", CHANGED: "examCell.outcomeCHANGED" };
export const BACKLOG_STATUS_KEY: Record<string, TranslationKey> = { OPEN: "examCell.backlogOPEN", CLEARED: "examCell.backlogCLEARED", LAPSED: "examCell.backlogLAPSED" };
/** A form that fills its card from edge to edge: its answer keeps the margin that the buttons above it have. */
export const EDGE_ANSWER = "[&>p]:mx-5 [&>p]:mb-5";
const CREDIT_STATUS_KEY: Record<string, TranslationKey> = { PENDING: "examCell.creditPENDING", SENT: "examCell.creditSENT", FAILED: "examCell.creditFAILED" };
/** Where a term's credits stand with the credit bank; those that could not go for want of an APAAR number say so. */
export const noApaar = (c: { status: string; apaarId: string | null }) => c.status === "FAILED" && !c.apaarId;
export const creditState = (t: Translate, c: { status: string; apaarId: string | null }) => [t(CREDIT_STATUS_KEY[c.status]!), ...(noApaar(c) ? [t("examCell.creditNoApaar")] : [])].join(": ");
const DOC_KIND_KEY: Record<string, TranslationKey> = { GRADE_CARD: "examCell.docGradeCard", TRANSCRIPT: "examCell.docTranscript", DEGREE: "examCell.docDegree" };
/** What a paper is called; one for the whole programme that is no degree is headed as a certificate. */
export const docKey = (d: { kind: string; noDegree?: true }): TranslationKey => (d.noDegree ? "examCell.docAward" : DOC_KIND_KEY[d.kind]!);
export const PAPER_STATUS_KEY: Record<string, TranslationKey> = { ASSIGNED: "examCell.paperASSIGNED", SUBMITTED: "examCell.paperSUBMITTED", MODERATED: "examCell.paperMODERATED" };
export const GRACE_STATUS_KEY: Record<string, TranslationKey> = { PROPOSED: "examCell.gracePROPOSED", APPROVED: "examCell.graceAPPROVED", REFUSED: "examCell.graceREFUSED" };

export const HELD_REASON_KEY: Record<WithheldReason, TranslationKey> = { MARK_MISSING: "examCell.heldMARK_MISSING", INTERNAL_MISSING: "examCell.heldINTERNAL_MISSING", BOOK_LOST: "examCell.heldBOOK_LOST", UNFAIR_MEANS_OPEN: "examCell.heldUNFAIR_MEANS_OPEN", RECORD_CHECK: "examCell.heldRECORD_CHECK" };
export const MISSED_REASON_KEY: Record<MissedReason, TranslationKey> = { NOT_SENT: "examCell.missedNOT_SENT", REFUSED: "examCell.missedREFUSED", SHORT: "examCell.missedSHORT", DEBARRED: "examCell.missedDEBARRED" };

/** "Days since the last paper (12/05/2026): 31", or how many the result took. */
export const daysLine = (t: Translate, d: NonNullable<ExamSessionRow["resultDays"]>) => t(d.outOn ? "examCell.daysTook" : "examCell.daysWaiting", { date: isoToDisplayDate(d.lastPaperOn), days: d.days });
/** Why an old paper was opened with no attempt: the student was not entered for it. A guardian's answer has no reason. */
export const missedText = (t: Translate, b: { missed?: { sessionName: string; reason?: MissedReason } }) => (b.missed ? (b.missed.reason ? t("examCell.missedLine", { session: b.missed.sessionName, reason: t(MISSED_REASON_KEY[b.missed.reason]) }) : t("examCell.missedLineOnly", { session: b.missed.sessionName })) : null);

export const money = (paise: number, locale: string) => formatPaise(paise, locale as Locale);
/** An instant on the college's own clock (`schoolZone`), and its day there. */
export const when = (iso: string | null, locale: string, zone: string) => (iso ? formatInZone(new Date(iso), zone, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }, locale) : "—");
export const day = (iso: string | null, locale: string, zone: string) => (iso ? formatInZone(new Date(iso), zone, { day: "numeric", month: "short", year: "numeric" }, locale) : "—");
/** Thousandths as marks: 45500 → "45.5". */
export const marks = (milli: number | null | undefined) => (milli === null || milli === undefined ? "—" : String(Math.round(milli) / 1000));
/** An instant as the value of a datetime-local field, on the college's clock. */
export const localInput = (iso: string | null, zone: string) => {
  if (!iso) return "";
  const at = new Date(iso);
  const key = dateKeyInZone(at, zone);
  const minutes = Math.floor((at.getTime() - zonedStartOfDay(key, zone).getTime()) / 60_000);
  return `${key}T${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
};

/** What the last form said: done (green) or refused (red); only a sentence of the product's own, never the address's own words (TA-427). */
export function Flash({ ok: okRaw, error: errorRaw }: { ok?: string; error?: string }) {
  const ok = okRaw && isProductSentence(okRaw) ? okRaw : undefined;
  const error = errorRaw && isProductSentence(errorRaw) ? errorRaw : undefined;
  if (!ok && !error) return null;
  return (
    <Card role={error ? "alert" : "status"}>
      <CardBody className={`flex items-center gap-2 pt-5 text-sm ${error ? "text-danger" : "text-ok"}`}>
        {error ? <WarningIcon weight="fill" className="size-4 shrink-0" aria-hidden /> : <CheckCircleIcon weight="fill" className="size-4 shrink-0" aria-hidden />}
        {error ?? ok}
      </CardBody>
    </Card>
  );
}

export function Hidden({ fields }: { fields: Record<string, string | undefined> }) {
  return (
    <>
      {Object.entries(fields).map(([name, value]) => (value === undefined ? null : <input key={name} type="hidden" name={name} value={value} />))}
    </>
  );
}

/** What is said beside the first year's figures: why the mean and the index are not shown, and whose results are not among them. Null where there is nothing to say. */
export function firstYearNote(t: Translate, f: ExamAnalytics["firstYear"]): string | null {
  return [whyNoIndex(t, f), f.oneSemesterLeftOut ? t("examCell.firstYearOneSemester") : null].filter(Boolean).join(" ") || null;
}

/** The last semester's results are still to come, or too few went on for a mean that is not their own. */
function whyNoIndex(t: Translate, f: ExamAnalytics["firstYear"]): string | null {
  if (f.appeared === 0 || f.api !== null) return null;
  if (f.wentOn === null || f.wentOn === undefined) return t("examCell.firstYearWaits");
  // Enough went on and still no index: nobody has a grade point, as in a programme without credits.
  return f.wentOn < SURVEY_MIN_RESPONSES ? t("examCell.firstYearFew", { least: SURVEY_MIN_RESPONSES }) : null;
}

export const labelClass = "block text-sm font-medium text-fg";

/** A labelled field: the label above whatever control is given. */
export function Labelled({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block space-y-1.5 ${className ?? ""}`}>
      <span className={labelClass}>{label}</span>
      {children}
    </label>
  );
}

/** A session's frame: its header, tabs to its parts, the flash, or ModuleOff. */
export function SessionFrame({ t, session, current, autonomous, ok, error, children }: { t: Translate; session: { id: string; name: string; status: string; termName: string }; current: "forms" | "logistics" | "marks" | "results" | "conduct"; autonomous: boolean; ok?: string; error?: string; children: ReactNode }) {
  const base = `/exam-cell/sessions/${session.id}`;
  const tabs = [
    { key: "forms", href: base, label: t("examCell.tabForms") },
    { key: "logistics", href: `${base}/logistics`, label: t("examCell.tabLogistics") },
    { key: "marks", href: `${base}/marks`, label: t("examCell.tabMarks") },
    { key: "results", href: `${base}/results`, label: t("examCell.tabResults") },
    ...(autonomous ? [{ key: "conduct", href: `${base}/conduct`, label: t("examCell.tabConduct") }] : []),
  ];
  return (
    <div className="space-y-5">
      <PageHeader title={session.name} description={t("examCell.sessionIntro", { term: session.termName })} meta={<Badge tone="accent">{t(SESSION_STATUS_KEY[session.status] ?? "examCell.statusDRAFT")}</Badge>} back={{ href: "/exam-cell", label: t("examCell.title") }} />
      <TabBar ariaLabel={t("examCell.sessionNav")} current={current} tabs={tabs} />
      <Flash ok={ok} error={error} />
      {children}
    </div>
  );
}

export function CellOff({ t, college }: { t: Translate; college: boolean }) {
  return (
    <div className="space-y-5">
      <PageHeader title={t("examCell.title")} />
      <ModuleOff module="EXAMS" t={t} college={college} />
    </div>
  );
}

/** The credits of a term, said to be of its own courses where old papers were sat beside them, and what those that were passed carry. */
const creditsLine = (t: Translate, r: TermResultView): string =>
  r.oldPaperCredits === undefined ? t("examCell.creditsOf", { earned: r.creditsEarned, of: r.creditsAttempted }) : [t("examCell.creditsOwnOf", { earned: r.creditsEarned, of: r.creditsAttempted }), r.oldPaperCredits > 0 ? t("examCell.creditsOld", { credits: r.oldPaperCredits }) : null].filter(Boolean).join(" · ");

/** The last day of an old paper: none for one cleared, and over for one past it. */
export const lastDayText = (t: Translate, b: { status: string; lastDay: string }): string | null => (b.status === "CLEARED" ? null : t(b.status === "LAPSED" ? "examCell.lastDayWas" : "examCell.lastDay", { date: isoToDisplayDate(b.lastDay) }));

/** Whether a form may be sent: it holds a paper to sit, or a subject barred for attendance, which is judged again as it is sent. */
export const maySend = (f: { status: string; courses: readonly unknown[]; paperMarks?: readonly { mark: string }[] }): boolean => (f.status === "DRAFT" || f.status === "REFUSED") && (f.courses.length > 0 || (f.paperMarks ?? []).some((p) => p.mark === "BARRED"));

/** One term's result: each course's grade and points, then the SGPA, credits, standing and class. */
export function TermResultCard({ result, t, title, actions, note }: { result: TermResultView; t: Translate; title: string; actions?: (courseId: string) => ReactNode; note?: string }) {
  return (
    <Card>
      <CardHeader title={<span className="whitespace-normal">{title}</span>} description={[[t("examCell.sgpaLabel"), result.sgpa?.toFixed(2) ?? "—"].join(" "), result.percentMilli === undefined ? null : t("examCell.percentOfMarks", { percent: (Math.floor(result.percentMilli / 10) / 100).toFixed(2) }), creditsLine(t, result), t(TERM_STATUS_KEY[result.status]!), result.cls ? t(CLASS_KEY[result.cls]!) : null].filter(Boolean).join(" · ")} />
      {note ? (
        <p role="status" className="mx-5 mb-3 rounded-[var(--radius-md)] bg-warn-soft p-3 text-sm text-warn">
          {note}
        </p>
      ) : null}
      {result.barred?.length ? <p className="mx-5 mb-3 text-sm text-fg">{t("examCell.barredInTerm", { courses: courseNames(result.barred) })}</p> : null}
      {result.notEntered?.length ? <p className="mx-5 mb-3 text-sm text-fg">{t("examCell.notEnteredInTerm", { courses: courseNames(result.notEntered) })}</p> : null}
      <CardBody className="relative overflow-x-auto p-0" tabIndex={0} role="group">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-left text-xs text-fg-muted">
            <tr>
              <th className="px-4 py-2 font-medium">{t("examCell.colCourse")}</th>
              <th className="px-3 py-2 font-medium">{t("examCell.colCredits")}</th>
              <th className="px-3 py-2 font-medium">{t("examCell.colInternal")}</th>
              <th className="px-3 py-2 font-medium">{t("examCell.colExternal")}</th>
              <th className="px-3 py-2 font-medium">{t("examCell.colTotal")}</th>
              <th className="px-3 py-2 font-medium">{t("examCell.colGrade")}</th>
              <th className="px-3 py-2 font-medium">{t("examCell.colResult")}</th>
              {actions ? <th className="px-3 py-2"><span className="sr-only">{t("qaInterface.colActions")}</span></th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {result.courses.map((c) => (
              <tr key={c.courseId}>
                <td className="px-4 py-2">
                  <span className="font-medium text-fg">{c.code}</span> <span className="text-fg-muted">{c.name}</span>
                  {c.cancelled ? <p className="mt-1 text-xs text-danger">{t("examCell.courseCancelled")}</p> : <CourseParts course={c} t={t} />}
                </td>
                <td className="px-3 py-2 tabular-nums">{c.credits}</td>
                <td className="px-3 py-2 tabular-nums">{c.cancelled ? "—" : marks(c.internalMilli)}</td>
                <td className="px-3 py-2 tabular-nums">
                  {c.cancelled ? "—" : c.status === "ABSENT" ? t("examCell.absentShort") : marks(c.externalMilli)}
                  {c.graceMilli > 0 && !c.cancelled ? ` +${marks(c.graceMilli)}` : ""}
                </td>
                <td className="px-3 py-2 tabular-nums">
                  {c.cancelled ? "—" : `${marks(c.totalMilli)} / ${marks(c.maxMilli)}`}
                </td>
                <td className="px-3 py-2 font-semibold">
                  {c.grade} <span className="font-normal text-fg-muted">({c.points})</span>
                </td>
                <td className="px-3 py-2">
                  <Badge tone={c.status === "PASS" ? "ok" : c.status === "ATKT" ? "warn" : "danger"}>{t(COURSE_STATUS_KEY[c.status]!)}</Badge>
                  {c.distinction ? <span className="mt-1 block text-xs text-fg-muted">{t("examCell.subjectDistinction")}</span> : null}
                </td>
                {actions ? <td className="px-3 py-2">{actions(c.courseId)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  );
}
