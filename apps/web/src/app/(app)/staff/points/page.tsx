import type { Metadata } from "next";
import { ChatTextIcon } from "@phosphor-icons/react/ssr";
import { requireRole } from "@/lib/tenancy";
import { getLocale, getT } from "@/lib/i18n/server";
import { myPoints, POINT_STAFF } from "@/lib/approval-points";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckboxField, TextAreaField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { EmptyState } from "@/components/ui/states";
import { ActionForm } from "@/components/ui/action-form";
import { day, FileLink, PointLine, ReplyText, Typed } from "@/components/approval-points/point-card";
import { DateFacts } from "@/components/iqac/college-dates";
import { ActionFacts } from "@/components/iqac/quality-plan";
import { reportMyActionAction } from "@/app/(app)/iqac/plan/actions";
import { myDates } from "@/lib/college-dates";
import { myActions } from "@/lib/quality-plan";
import { markMyDateAction, replyPointAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("approvalPoints.myTitle"), robots: { index: false, follow: false } };
}

/** The points that name the reader, whatever their staff role, each with its letter and a reply to write (24 Dec 2026). Nothing else of the register is here. Since 29 Dec 2026 the college's own dates, and the goals and the audits' findings, in the reader's name stand below. */
export default async function MyPointsPage() {
  const ctx = await requireRole(...POINT_STAFF);
  const [t, locale, { items }, dates, actions] = await Promise.all([getT(), getLocale(), myPoints(ctx), myDates(ctx), myActions(ctx)]);
  return (
    <div className="space-y-5">
      <PageHeader title={t("approvalPoints.myTitle")} description={t("approvalPoints.myIntro")} />
      {items.length + dates.items.length + actions.items.length === 0 ? <EmptyState icon={<ChatTextIcon weight="duotone" />} title={t("approvalPoints.myNone")} description={t("approvalPoints.myNoneBody")} /> : null}
      {items.map((p) => (
        <Card key={p.id} data-testid="my-point">
          <CardBody className="space-y-4 pt-5">
            <PointLine t={t} p={p} locale={locale} />
            <div className="space-y-1">
              <h2 className="break-words text-base font-semibold text-fg">{p.parent.label}</h2>
              {p.letter?.fileId ? <FileLink fileId={p.letter.fileId} label={t("approvalPoints.myLetter")} /> : p.letter ? <p className="text-sm text-fg-muted">{t("approvalPoints.myNoLetterFile")}</p> : null}
            </div>
            <Typed>{p.text}</Typed>
            {p.canReply ? (
              <ActionForm action={replyPointAction} className="space-y-4">
                <input type="hidden" name="pointId" value={p.id} />
                <input type="hidden" name="lastReply" value={p.reply} />
                <TextAreaField label={t("approvalPoints.fieldReply")} name="reply" defaultValue={p.reply} rows={6} maxLength={4000} required />
                {p.replyFileId ? (
                  <div className="space-y-2">
                    <FileLink fileId={p.replyFileId} label={t("approvalPoints.openPaper")} />
                    <CheckboxField label={t("approvalPoints.removePaper")} name="removePaper" />
                  </div>
                ) : null}
                <FileField label={t("approvalPoints.fieldPaper")} name="paper" accept="application/pdf,image/*" hint={t("approvalPoints.fieldPaperHint")} />
                <Button type="submit">{t("approvalPoints.saveReply")}</Button>
              </ActionForm>
            ) : (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-fg">{t("approvalPoints.fieldReply")}</h3>
                <ReplyText t={t} p={{ ...p, sentOn: null }} locale={locale} />
                {p.sentOn ? <p className="text-sm text-fg-muted">{t("approvalPoints.mySent", { date: day(p.sentOn, locale) })}</p> : null}
              </div>
            )}
          </CardBody>
        </Card>
      ))}
      {dates.items.length ? (
        <Card data-testid="my-dates">
          <CardHeader title={t("collegeDates.myTitle")} description={t("collegeDates.myBody")} />
          <CardBody>
            <ul className="divide-y divide-border text-sm">
              {dates.items.map((d) => (
                <li key={d.id} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0">
                  <DateFacts t={t} locale={locale} d={d} />
                  <ActionForm action={markMyDateAction}>
                    <input type="hidden" name="dateId" value={d.id} />
                    <input type="hidden" name="done" value={d.doneOn ? "" : "1"} />
                    <Button type="submit" size="sm" variant="secondary" aria-label={`${t(d.doneOn ? "collegeDates.reopen" : "collegeDates.markDone")}: ${d.title}`}>{t(d.doneOn ? "collegeDates.reopen" : "collegeDates.markDone")}</Button>
                  </ActionForm>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
      {actions.items.length ? (
        <Card data-testid="my-actions">
          <CardHeader title={t("qualityPlan.myTitle")} description={t("qualityPlan.myBody")} />
          <CardBody>
            <ul className="divide-y divide-border text-sm">
              {actions.items.map((a) => (
                <li key={a.id} className="space-y-3 py-3 first:pt-0">
                  <ActionFacts t={t} locale={locale} a={a} named={false} of />
                  {a.closedOn ? null : (
                    <details>
                      <summary className="min-h-11 cursor-pointer py-2.5 text-accent-strong underline underline-offset-4">{t("qualityPlan.sayDone")}<span className="sr-only">{`: ${a.title}`}</span></summary>
                      <ActionForm key={a.action} action={reportMyActionAction} className="space-y-4">
                        <input type="hidden" name="actionId" value={a.id} />
                        <input type="hidden" name="lastAction" value={a.action} />
                        <TextAreaField label={t("qualityPlan.fieldAction")} hint={t("qualityPlan.fieldActionHint")} name="action" defaultValue={a.action} rows={4} maxLength={4000} required />
                        <FileField label={t("qualityPlan.fieldProof")} name="paper" accept="application/pdf,image/*" hint={a.fileId ? t("iqac.activityDetail.keepFile") : undefined} />
                        {a.fileId ? <CheckboxField label={t("qualityPlan.dropProof")} name="dropPaper" /> : null}
                        <Button type="submit" size="sm">{t("qualityPlan.saveDone")}</Button>
                      </ActionForm>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
