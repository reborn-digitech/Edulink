import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircleIcon, FileTextIcon } from "@phosphor-icons/react/ssr";
import { isCollegeKind } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { getApplication, lettersBesideRound, paperOpen, refundIfCancelledToday, refundPayBy, refundRulesOf } from "@/lib/college-admissions";
import { categoriesOffered, categoryWords, isReservedSeat, isSeatKind, recordedCategory, seatWords, shareWords } from "@/lib/category-seat";
import { leftForDesks } from "@/lib/cancelled-admission";
import { getLocale, getT } from "@/lib/i18n/server";
import { db } from "@/lib/db";
import { dateKeyInZone, formatDateKey } from "@/lib/dates";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { ModuleOff } from "@/components/module-off";
import { APP_STATUS_KEY, CATEGORY_KEY, DOC_KEY, Flash, Hidden, NotCollege, QUOTA_KEY, REFUND_RULE_NAME_KEY, Table, money } from "@/components/college-office/parts";
import { CategorySeatFields, StateFirst } from "@/components/college-office/seat-fields";
import { LetterSeatLines } from "@/components/college-office/letter-seats";
import { RefundRuleLines } from "@/components/college-office/refund-rule";
import { admissionFeeAction, admitAction, applicationBirthdateAction, applicationSeatAction, cancelAdmissionAction, documentAction, offerAction, refundAction, supernumeraryAction, undertakingAction } from "../../../accounts/actions";
import { askRefundExceptionAction, decideRefundExceptionAction } from "../refunds/actions";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeOffice.applicationTitle") };
}

/**
 * ONE COLLEGE APPLICATION (4 Oct 2026): the category's documents with their
 * files and scrutiny, the anti-ragging undertaking from the student and a
 * parent, the offer and the admission fee, the seat, and — when the seat is
 * given up — the refund the round's rule allows, shown before the button, recorded, then its
 * bank reference.
 */
export default async function ApplicationPage({ params, searchParams }: { params: Promise<{ applicationId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await requireRole("ADMIN", "PRINCIPAL", "ACCOUNTS");
  const [t, locale, kind] = await Promise.all([getT(), getLocale(), institutionKindOf(ctx.schoolId)]);
  const { applicationId } = await params;
  const sp = await searchParams;
  if (!isCollegeKind(kind ?? "SCHOOL")) return <NotCollege t={t} />;
  if (!(await isModuleOn(ctx.schoolId, "ADMISSIONS"))) return <ModuleOff page module="ADMISSIONS" t={t} college />;
  const a = await getApplication(ctx, applicationId);
  const programme = await db.programme.findFirst({ where: { id: a.programmeId, schoolId: ctx.schoolId }, select: { code: true, name: true, regulator: true } });
  const { timezone, region } = await db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timezone: true, region: true } });
  // What the round keeps for its refunds, and the words the allotment list used.
  const { round, capAllotment: listed, admitted, refundReference } = await db.collegeApplication.findUniqueOrThrow({ where: { id: a.id }, select: { refundReference: true, admitted: { select: { id: true, studentCode: true } }, round: { select: { refundRulesJson: true } }, capAllotment: { select: { rawCategory: true, rawSeatType: true } } } });
  // The day the refund was recorded as paid is on the log alone (refundRecordedAt is the day the seat was cancelled).
  const refunded = a.status === "REFUNDED" ? await db.auditLog.findFirst({ where: { schoolId: ctx.schoolId, action: "college.admissions.refund", targetId: a.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }) : null;
  const roundRules = refundRulesOf(round.refundRulesJson);
  const today = await refundIfCancelledToday(ctx, a.id);
  const leftOver = admitted && (a.status === "CANCELLED" || a.status === "REFUNDED") ? await leftForDesks(ctx.schoolId, admitted.id) : null;
  const write = ctx.role === "ADMIN";
  // The accounts desk records the admission fee and the bank's refund reference, as its two doors permit (A3-inventory-3).
  const moneyDesk = ctx.role === "ADMIN" || ctx.role === "ACCOUNTS";
  const back = `/admin/college-admissions/${a.id}`;
  const open = a.status === "APPLIED" || a.status === "SCRUTINY" || a.status === "OFFERED";
  const letters = (open || a.status === "FEE_DUE") && !a.supernumeraryAt ? (await lettersBesideRound(ctx, a.roundId)).filter((x) => x.programmeId === a.programmeId) : [];
  const ruleName = t(REFUND_RULE_NAME_KEY(a.refundSlab));
  const payBy = refundPayBy(a, timezone);
  // The principal's own figure, which the rule's words would contradict.
  const outsideRule = a.refundAsk?.status === "APPROVED";
  const refundWords = { amount: money(a.refundPaise ?? 0, locale), slab: t(`collegeOffice.slab${a.refundSlab ?? "NONE"}` as TranslationKey) };
  const seatKnown = isSeatKind(a.seatKind);
  // A reserved seat may only look like another group's (an EWS card, a caste written wrongly on the list), so it is said and not refused.
  const otherGroup = isReservedSeat(a.seatKind) && recordedCategory(a.socialCategory) !== null && a.seatKind !== a.socialCategory;
  return (
    <div className="space-y-6">
      <PageHeader
        title={a.applicantName}
        description={t("collegeOffice.applicationLine", { round: a.roundName, number: a.number, programme: programme ? `${programme.code} · ${programme.name}` : "—", category: recordedCategory(a.socialCategory) ? categoryWords(t, a.socialCategory) : t(CATEGORY_KEY(a.category)), quota: seatKnown ? seatWords(t, a.seatKind) : t(QUOTA_KEY(a.quota)) })}
        actions={
          <Button asChild variant="secondary">
            {/* The accounts desk has no way into the round: its list is the refunds page. */}
            {ctx.role === "ACCOUNTS" ? <Link href="/admin/college-admissions/refunds">{t("collegeDesks.refundsTitle")}</Link> : <Link href={`/admin/college-admissions?round=${a.roundId}`}>{t("collegeOffice.backToRound")}</Link>}
          </Button>
        }
      />
      <Flash ok={sp.ok} error={sp.error} />
      <Card>
        <CardBody className="flex flex-wrap items-center gap-3 pt-5">
          <Badge tone={a.status === "ADMITTED" ? "ok" : a.status === "CANCELLED" || a.status === "REFUNDED" ? "danger" : "warn"}>{t(APP_STATUS_KEY(a.status))}</Badge>
          {a.cetApplicationId ? <span className="text-sm text-fg-muted">{t("collegeOffice.colCetId")}: {a.cetApplicationId}</span> : null}
          {a.meritRank ? <span className="text-sm text-fg-muted">{t("collegeOffice.colMerit")}: {a.meritRank}</span> : null}
          {a.gender ? <span className="text-sm text-fg-muted">{t("pupilRecord.gender")}: {t(`pupilRecord.gender${a.gender}` as TranslationKey)}</span> : null}
          {a.phone ? <span className="text-sm text-fg-muted">{t("collegeOffice.guardianPhone")}: {a.phone}</span> : null}
          {a.studentPhone ? <span className="text-sm text-fg-muted">{t("collegeOffice.studentPhone")}: {a.studentPhone}</span> : null}
          {a.email ? <span className="text-sm text-fg-muted">{t("collegeOffice.studentEmail")}: {a.email}</span> : null}
          {a.admittedMembershipId && a.status === "ADMITTED" ? <span className="text-sm text-ok">{t("collegeOffice.admittedOn")}</span> : null}
          {admitted ? (
            <span className="text-sm text-fg-muted">
              {t("collegeOffice.placingCode")}:{" "}
              {a.status === "ADMITTED" ? (
                <Link className="text-accent-strong hover:underline" href={ctx.role === "ACCOUNTS" ? `/accounts/students?student=${admitted.id}` : `/admin/records/${admitted.id}`}>
                  {admitted.studentCode ?? a.applicantName}
                </Link>
              ) : (
                (admitted.studentCode ?? "—")
              )}
            </span>
          ) : null}
          {a.supernumeraryAt ? <Badge tone="info">{t("collegeOffice.supernumeraryApproved", { reason: a.supernumeraryReason ?? "—" })}</Badge> : null}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("collegeOffice.seatCardTitle")} description={t("collegeOffice.seatCardIntro")} />
        <CardBody className="space-y-2 text-sm" data-testid="application-seat">
          <p>
            {categoryWords(t, a.socialCategory)} · {seatWords(t, a.seatKind)}
            {a.seatShare ? ` · ${shareWords(t, a.seatShare)}` : ""}
          </p>
          <p className="text-fg-muted">
            {t("collegeOffice.feeGroup")}: {t(CATEGORY_KEY(a.category))}
          </p>
          {listed?.rawCategory || listed?.rawSeatType ? <p className="text-fg-muted">{t("collegeOffice.seatListSaid", { category: listed.rawCategory || "—", seat: listed.rawSeatType || "—" })}</p> : null}
          {otherGroup ? <p className="text-warn">{t("collegeOffice.seatOtherGroup", { group: categoryWords(t, a.seatKind), category: categoryWords(t, a.socialCategory) })}</p> : null}
          {write && (open || a.status === "FEE_DUE") ? (
            categoriesOffered(region) ? (
              <ActionForm action={applicationSeatAction} className="flex flex-wrap items-end gap-3">
                <Hidden fields={{ back, applicationId: a.id }} />
                <CategorySeatFields t={t} state={region} now={a} />
                <Button type="submit" size="sm" variant="secondary">{t("collegeOffice.save")}</Button>
                {a.status === "FEE_DUE" ? <p className="w-full text-xs text-fg-muted">{t("collegeOffice.seatFeeStays")}</p> : null}
              </ActionForm>
            ) : (
              <StateFirst t={t} link />
            )
          ) : null}
        </CardBody>
      </Card>
      {/* The applicant's date of birth, which admission needs (decision 0012, (i)): said from the start where it is missing. */}
      <Card>
        <CardHeader title={t("collegeOffice.dob")} />
        <CardBody className="space-y-2" data-testid="application-birthdate">
          {write && (open || a.status === "FEE_DUE") ? (
            <ActionForm action={applicationBirthdateAction} className="flex flex-wrap items-end gap-3">
              <Hidden fields={{ back, applicationId: a.id }} />
              <DateField name="birthdateKey" required label={t("collegeOffice.dob")} defaultValue={a.birthdateKey ?? ""} hint={a.birthdateKey ? undefined : t("collegeOffice.birthdateMissing")} />
              <Button type="submit" size="sm" variant="secondary">{t("collegeOffice.save")}</Button>
            </ActionForm>
          ) : (
            <p className="text-sm">{a.birthdateKey ? formatDateKey(a.birthdateKey, { day: "2-digit", month: "2-digit", year: "numeric" }) : "—"}</p>
          )}
          {!write && !a.birthdateKey && a.status !== "ADMITTED" && a.status !== "CANCELLED" && a.status !== "REFUNDED" ? <p className="text-sm text-warn">{t("collegeOffice.birthdateMissing")}</p> : null}
          {/* This line points to the People page, which is the office's alone: it is drawn where the page writes. */}
          {write && a.status === "ADMITTED" ? <p className="text-xs text-fg-muted">{t("collegeOffice.refuseBirthdateAdmitted")}</p> : null}
        </CardBody>
      </Card>
      {ctx.role === "PRINCIPAL" && !a.supernumeraryAt && (open || a.status === "FEE_DUE") ? (
        <Card>
          <CardHeader title={t("collegeOffice.supernumeraryTitle")} description={t("collegeOffice.supernumeraryIntro")} />
          <CardBody>
            <ActionForm action={supernumeraryAction} className="flex flex-wrap items-end gap-3">
              <Hidden fields={{ back, applicationId: a.id }} />
              <TextField name="reason" required minLength={3} maxLength={300} label={t("collegeOffice.supernumeraryReason")} />
              <Button type="submit" variant="secondary">{t("collegeOffice.supernumeraryApprove")}</Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardHeader icon={<FileTextIcon weight="duotone" className="size-5" />} title={t("collegeOffice.scrutinyTitle")} description={a.scrutinyComplete ? t("collegeOffice.scrutinyComplete") : t("collegeOffice.scrutinyIntro")} />
        <CardBody>
          <Table head={[t("collegeOffice.colDocument"), t("collegeOffice.colFile"), t("collegeOffice.colStatus"), { srOnly: t("qaInterface.colActions") }]} testId="scrutiny">
            {a.documents.map((d) => (
              <tr key={d.doc} className="align-top">
                <td className="py-2 pr-3">
                  {t(DOC_KEY(d.doc))}
                  {d.required ? null : <p className="mt-1 text-xs text-fg-muted">{t("collegeOffice.docHoldsNothing")}</p>}
                </td>
                <td className="py-2 pr-3">
                  {d.fileId ? (
                    <a className="text-accent-strong hover:underline" href={`/api/files/${d.fileId}`} target="_blank" rel="noreferrer">
                      {t("collegeOffice.openFile")}
                    </a>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="py-2 pr-3">
                  <Badge tone={d.status === "VERIFIED" ? "ok" : d.status === "REJECTED" ? "danger" : "warn"}>{t(`collegeOffice.scrutiny${d.status}` as TranslationKey)}</Badge>
                  {d.note ? <p className="mt-1 text-xs text-fg-muted">{d.note}</p> : null}
                </td>
                <td className="py-2">
                  {write && paperOpen(a.status, d.required) ? (
                    <ActionForm action={documentAction} encType="multipart/form-data" className="flex flex-wrap items-end gap-2">
                      <Hidden fields={{ back, applicationId: a.id, doc: d.doc }} />
                      <FileField label={t("collegeOffice.attachScan")} name="file" accept="image/png,image/jpeg,application/pdf" />
                      <SelectField name="status" label={t("collegeOffice.colStatus")} defaultValue={d.status}>
                        <option value="PENDING">{t("collegeOffice.scrutinyPENDING")}</option>
                        <option value="VERIFIED">{t("collegeOffice.scrutinyVERIFIED")}</option>
                        <option value="REJECTED">{t("collegeOffice.scrutinyREJECTED")}</option>
                      </SelectField>
                      <TextField name="note" label={t("collegeOffice.note")} />
                      <Button type="submit" size="sm">{t("collegeOffice.save")}</Button>
                    </ActionForm>
                  ) : null}
                </td>
              </tr>
            ))}
          </Table>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("collegeOffice.undertakingTitle")} description={t("collegeOffice.undertakingIntro")} />
        <CardBody className="flex flex-wrap gap-3">
          {(["STUDENT", "PARENT"] as const).map((by) => {
            const at = by === "STUDENT" ? a.antiRaggingStudentAt : a.antiRaggingParentAt;
            return at ? (
              <span key={by} className="inline-flex items-center gap-1 text-sm text-ok">
                <CheckCircleIcon weight="fill" className="size-4" aria-hidden />
                {t(by === "STUDENT" ? "collegeOffice.undertakingStudentDone" : "collegeOffice.undertakingParentDone")}
              </span>
            ) : write ? (
              <ActionForm key={by} action={undertakingAction}>
                <Hidden fields={{ back, applicationId: a.id, by }} />
                <Button type="submit" size="sm" variant="secondary">{t(by === "STUDENT" ? "collegeOffice.undertakingStudent" : "collegeOffice.undertakingParent")}</Button>
              </ActionForm>
            ) : null;
          })}
        </CardBody>
      </Card>
      {ctx.role === "PRINCIPAL" && a.refundAsk?.status === "ASKED" ? (
        // A refund outside the slab waits for the head's word (5 Oct 2026, head-approvals.ts).
        <Card>
          <CardHeader title={t("collegeDesks.refundTitle")} description={t("collegeDesks.refundWaiting", { amount: money(a.refundAsk.paise, locale), slab: money(a.refundPaise ?? 0, locale), rule: ruleName })} />
          <CardBody className="space-y-3">
            <p className="text-sm">{a.refundAsk.reason}</p>
            <ActionForm action={decideRefundExceptionAction} className="flex flex-wrap items-end gap-2">
              <Hidden fields={{ back, applicationId: a.id }} />
              <TextField name="note" maxLength={600} label={t("collegeDesks.decisionNote")} />
              <Button type="submit" size="sm" name="decision" value="APPROVE">{t("collegeDesks.approve")}</Button>
              <Button type="submit" size="sm" variant="secondary" name="decision" value="REFUSE">{t("collegeDesks.refuse")}</Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
      {moneyDesk ? (
        <Card>
          <CardHeader title={t("collegeOffice.seatTitle")} />
          <CardBody className="space-y-4">
            <LetterSeatLines t={t} letters={letters} />
            {admitted && leftOver ? (
              <div className="space-y-1 text-sm" data-testid="cancelled-left">
                {leftOver.classes.length === 0 ? <p>{t("collegeOffice.cancelledEnded")}</p> : null}
                {leftOver.classes.map((c) => (
                  <p key={c.id} className="text-warn">{t("collegeOffice.cancelledInClass", { name: c.name })}</p>
                ))}
                {leftOver.items.map((i) => (
                  <p key={i.desk} className="text-warn">{t("collegeOffice.cancelledItems", { desk: t(`collegeOffice.desk${i.desk}` as TranslationKey), count: i.count })}</p>
                ))}
                {leftOver.examForms > 0 ? <p className="text-warn">{t("collegeOffice.cancelledExamForms", { count: leftOver.examForms })}</p> : null}
                <Link className="text-accent-strong hover:underline" href={`/admin/fees/pupils/${admitted.id}`}>{t("collegeOffice.cancelledAccount")}</Link>
              </div>
            ) : null}
            {write && open ? (
              <ActionForm action={offerAction}>
                <Hidden fields={{ back, applicationId: a.id }} />
                <Button type="submit" disabled={!a.scrutinyComplete || !a.antiRaggingStudentAt || !a.antiRaggingParentAt || !a.socialCategory || !seatKnown}>{t("collegeOffice.offer")}</Button>
                <p className="mt-1 text-xs text-fg-muted">{t("collegeOffice.offerHint")}</p>
                {a.scrutinyComplete ? null : <p className="mt-1 text-xs text-warn" data-testid="offer-needs-papers">{t("collegeOffice.offerWaitsPapers", { papers: a.documents.filter((d) => d.required && d.status !== "VERIFIED").map((d) => t(DOC_KEY(d.doc))).join(", ") })}</p>}
                {a.antiRaggingStudentAt && a.antiRaggingParentAt ? null : <p className="mt-1 text-xs text-warn" data-testid="offer-needs-undertaking">{t("collegeOffice.refuseUndertaking")}</p>}
                {!a.socialCategory || !seatKnown ? <p className="mt-1 text-xs text-warn" data-testid="offer-needs-seat">{t("collegeOffice.refuseSeatFirst")}</p> : null}
              </ActionForm>
            ) : null}
            {a.status === "FEE_DUE" && !a.admissionFeePaidAt ? (
              <ActionForm action={admissionFeeAction} className="flex flex-wrap items-end gap-3">
                <Hidden fields={{ back, applicationId: a.id }} />
                <TextField name="amount" inputMode="decimal" required label={t("collegeOffice.amount")} defaultValue={a.admissionFeePaise ? (a.admissionFeePaise / 100).toFixed(2) : ""} hint={a.admissionFeePaise ? t("collegeOffice.feeAsked", { amount: money(a.admissionFeePaise, locale) }) : undefined} />
                <SelectField name="method" required label={t("collegeOffice.method")}>
                  <option value="BANK">{t("collegeOffice.methodBANK")}</option>
                  <option value="UPI">{t("collegeOffice.methodUPI")}</option>
                  <option value="CHEQUE">{t("collegeOffice.methodCHEQUE")}</option>
                  <option value="CASH">{t("collegeOffice.methodCASH")}</option>
                </SelectField>
                <TextField name="reference" required minLength={3} label={t("collegeOffice.bankReference")} />
                <Button type="submit" variant="secondary">{t("collegeOffice.recordFee")}</Button>
              </ActionForm>
            ) : null}
            {write && a.status === "FEE_DUE" && (a.admissionFeePaidAt || !a.admissionFeePaise) ? (
              <ActionForm action={admitAction} className="flex flex-wrap items-end gap-3">
                <Hidden fields={{ back, applicationId: a.id }} />
                <TextField name="prn" label={t("collegeOffice.prn")} />
                <TextField name="apaarId" inputMode="numeric" pattern="\d{12}" label={t("collegeOffice.apaar")} />
                <TextField name="abcId" inputMode="numeric" pattern="\d{12}" label={t("collegeOffice.abc")} />
                {!a.studentPhone ? <TextField name="studentPhone" type="tel" label={t("collegeOffice.studentPhone")} /> : null}
                <Button type="submit" disabled={!a.birthdateKey}>{t("collegeOffice.admit")}</Button>
                {!a.birthdateKey ? <p className="w-full text-xs text-warn" data-testid="admit-needs-birthdate">{t("collegeOffice.refuseNoBirthdate")}</p> : null}
              </ActionForm>
            ) : null}
            {today ? (
              <details>
                <summary className={`cursor-pointer text-sm ${write ? "text-danger" : "text-accent-strong"}`}>{t(write ? "collegeOffice.cancelSeat" : "collegeOffice.roundRefundTitle")}</summary>
                <div className="mt-2 space-y-2" data-testid="refund-today">
                  {today.rule ? <RefundRuleLines t={t} rules={{ ...roundRules, byCouncil: undefined, rule: today.rule }} regulators={[]} /> : null}
                  {today.refuse ? (
                    <p className="text-sm text-warn" data-testid="refund-refused">
                      {t(write || today.refuse === "collegeOffice.refuseRefundNoRule" ? today.refuse : "collegeOffice.refundOfficeFirst")}{" "}
                      {write ? (
                        <Link className="text-accent-strong hover:underline" href={`/admin/college-admissions?round=${a.roundId}#refund-rule`}>
                          {t("collegeOffice.refundOpenRound")}
                        </Link>
                      ) : null}
                    </p>
                  ) : null}
                  {today.back ? (
                    <>
                      <p className="text-sm font-medium">{t("collegeOffice.refundTodayTitle", { date: formatDateKey(today.cancelKey, { day: "2-digit", month: "2-digit", year: "numeric" }) })}</p>
                      {today.paidPaise === 0 ? (
                        <p className="text-sm">{t("collegeOffice.refundTodayNothing")}</p>
                      ) : (
                        <p className="text-sm">{t("collegeOffice.refundTodayLine", { back: money(today.back.refundPaise, locale), kept: money(today.paidPaise - today.back.refundPaise, locale), paid: money(today.paidPaise, locale), slab: t(`collegeOffice.slab${today.back.slab}` as TranslationKey) })}</p>
                      )}
                      {today.refilledBackPaise !== null && today.paidPaise > 0 ? <p className="text-sm">{t("collegeOffice.refundTodayRefilled", { back: money(today.refilledBackPaise, locale) })}</p> : null}
                    </>
                  ) : null}
                </div>
                {write && today.back ? (
                  <ActionForm action={cancelAdmissionAction} className="mt-2 flex flex-wrap items-end gap-3">
                    <Hidden fields={{ back, applicationId: a.id, rule: today.rule ?? "", lastDateKey: roundRules?.lastDateKey ?? "", wholeUntilKey: roundRules?.wholeUntilKey ?? "", flatUntilKey: roundRules?.flatUntilKey ?? "", classesStartKey: roundRules?.classesStartKey ?? "" }} />
                    <TextField name="reason" required minLength={3} label={t("collegeOffice.colReason")} />
                    {today.refilledBackPaise !== null ? (
                      <>
                        <SelectField name="seatRefilled" required defaultValue="" label={t("collegeOffice.refundSeatRefilled")} hint={t("collegeOffice.refundRefilledLater")}>
                          <option value="">{t("collegeOffice.choose")}</option>
                          <option value="NO">{t("collegeOffice.refundRefilledNo")}</option>
                          <option value="YES">{t("collegeOffice.refundRefilledYes")}</option>
                        </SelectField>
                        <TextField name="refilledShare" inputMode="decimal" label={t("collegeOffice.refundRefilledShare")} hint={t("collegeOffice.refundRefilledHint")} />
                      </>
                    ) : null}
                  <Button type="submit" variant="danger">{t("collegeOffice.cancelSeat")}</Button>
                </ActionForm>
                ) : null}
              </details>
            ) : null}
            {a.status === "CANCELLED" ? (
              <div className="space-y-2">
                <p className="text-sm">{outsideRule ? t("collegeOffice.refundLineApproved", { amount: refundWords.amount }) : t("collegeOffice.refundLine", refundWords)}</p>
                {payBy ? (
                  <p className="text-sm text-warn">{t("collegeOffice.refundPayBy", { date: formatDateKey(payBy, { day: "2-digit", month: "2-digit", year: "numeric" }) })}</p>
                ) : null}
                {/* A refund outside the slab (5 Oct 2026): the office asks the principal; the bank reference waits for the answer. */}
                {a.refundAsk ? (
                  <p className={`text-sm ${a.refundAsk.status === "ASKED" ? "text-warn" : "text-fg-muted"}`}>
                    {a.refundAsk.status === "ASKED"
                      ? t("collegeDesks.refundWaiting", { amount: money(a.refundAsk.paise, locale), slab: money(a.refundPaise ?? 0, locale), rule: ruleName })
                      : a.refundAsk.status === "APPROVED"
                        ? t("collegeDesks.refundApprovedLine", { amount: money(a.refundAsk.paise, locale), slab: money(a.refundAsk.slabPaise ?? 0, locale), rule: ruleName })
                        : t("collegeDesks.refundRefusedLine", { slab: money(a.refundPaise ?? 0, locale), rule: ruleName })}
                  </p>
                ) : null}
                {write && (!a.refundAsk || a.refundAsk.status === "REFUSED") ? (
                  <details>
                    <summary className="cursor-pointer text-sm text-accent-strong">{t("collegeDesks.refundTitle")}</summary>
                    <p className="mt-2 text-sm text-fg-muted">{t("collegeDesks.refundIntro", { amount: money(a.refundPaise ?? 0, locale), rule: ruleName })}</p>
                    <ActionForm action={askRefundExceptionAction} className="mt-2 flex flex-wrap items-end gap-3">
                      <Hidden fields={{ back, applicationId: a.id }} />
                      <TextField name="amount" required inputMode="decimal" label={t("collegeDesks.refundField")} />
                      <TextField name="reason" required minLength={10} maxLength={600} label={t("collegeDesks.refundReason")} />
                      <Button type="submit" variant="secondary">{t("collegeDesks.refundAskButton")}</Button>
                    </ActionForm>
                  </details>
                ) : null}

                <ActionForm action={refundAction} className="flex flex-wrap items-end gap-3">
                  <Hidden fields={{ back, applicationId: a.id }} />
                  <TextField name="reference" required minLength={3} label={t("collegeOffice.bankReference")} />
                  <Button type="submit" variant="secondary">{t("collegeOffice.recordRefund")}</Button>
                </ActionForm>
              </div>
            ) : null}
            {a.status === "REFUNDED" ? (
              <div className="space-y-1 text-sm" data-testid="refund-paid">
                <p>{outsideRule ? t("collegeOffice.refundPaidApproved", { amount: refundWords.amount }) : t("collegeOffice.refundPaid", refundWords)}</p>
                {refunded ? <p>{t("collegeOffice.refundPaidOn", { date: formatDateKey(dateKeyInZone(refunded.createdAt, timezone), { day: "2-digit", month: "2-digit", year: "numeric" }) })}</p> : null}
                {refundReference ? <p>{t("collegeOffice.bankReference")}: {refundReference}</p> : null}
              </div>
            ) : null}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
