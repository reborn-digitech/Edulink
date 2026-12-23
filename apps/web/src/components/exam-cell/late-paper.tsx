import type { ExamSessionView } from "@edulink/contracts";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { addLatePaperAction, takeLatePaperBackAction } from "@/app/(app)/exam-cell/actions";
import type { latePapers } from "@/lib/exam-cell-after";
import { isoToDisplayDate } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { Hidden } from "./parts";

/**
 * Old papers past their last day, on a session's forms page: the controller puts one on a student's form by the
 * university's written order, and whoever reads the page sees those put on so. `late` is null where the order is not
 * offered; with no paper put on either, there is no card. `mayTakeBack`: those put on that may still come off again.
 */
export function LatePaperCard({ t, session, late, mayTakeBack, back }: { t: Translate; session: Pick<ExamSessionView, "id" | "forms">; late: Awaited<ReturnType<typeof latePapers>>; mayTakeBack?: ReadonlySet<string>; back: string }) {
  const ordered = session.forms.flatMap((f) => f.courses.flatMap((c) => (c.order ? [{ key: `${f.studentMembershipId}|${c.courseId}`, student: f.studentMembershipId, courseId: c.courseId, name: f.name, code: c.code, order: c.order }] : [])));
  if (!late && ordered.length === 0) return null;
  return (
    <Card>
      <CardHeader title={t("examCell.lateTitle")} description={late ? t("examCell.lateHint") : undefined} />
      <CardBody className="space-y-3 text-sm">
        {ordered.map((o) => (
          <div key={o.key} className="flex flex-wrap items-center justify-between gap-2">
            <p>
              {o.name} · {t("examCell.byOrderLine", { course: o.code, number: o.order.number, date: isoToDisplayDate(o.order.day) })}
            </p>
            {mayTakeBack?.has(o.key) ? (
              <ActionForm action={takeLatePaperBackAction}>
                <Hidden fields={{ sessionId: session.id, studentMembershipId: o.student, courseId: o.courseId, back }} />
                <ConfirmSubmit confirm={t("examCell.lateBackConfirm", { student: o.name, course: o.code })} size="sm" variant="secondary" aria-label={t("examCell.lateBackOf", { student: o.name, course: o.code })}>
                  {t("examCell.lateBack")}
                </ConfirmSubmit>
              </ActionForm>
            ) : null}
          </div>
        ))}
        {late && late.total === 0 ? <p className="text-fg-muted">{t("examCell.lateNone")}</p> : null}
        {late && late.total > late.rows.length ? <p className="text-fg-muted">{t("examCell.lateShown", { shown: late.rows.length, total: late.total })}</p> : null}
        {late && late.rows.length > 0 ? (
          <ActionForm action={addLatePaperAction} className="grid gap-4 sm:grid-cols-2">
            <Hidden fields={{ sessionId: session.id, back }} />
            <SelectField label={t("examCell.latePaper")} name="paper" required defaultValue="" className="sm:col-span-2">
              <option value="">{t("examCell.lateChoose")}</option>
              {late.rows.map((r) => (
                <option key={`${r.studentMembershipId}|${r.courseId}`} value={`${r.studentMembershipId}|${r.courseId}`}>
                  {r.order ? t("examCell.lateOptionOrdered", { student: r.studentName, course: r.courseCode, number: r.order }) : t("examCell.lateOption", { student: r.studentName, course: r.courseCode, date: isoToDisplayDate(r.lastDay) })}
                </option>
              ))}
            </SelectField>
            <TextField label={t("examCell.lateNumber")} name="orderNumber" required maxLength={80} />
            <DateField label={t("examCell.lateDay")} name="orderDay" required />
            <Button type="submit" className="justify-self-start">
              {t("examCell.lateAdd")}
            </Button>
          </ActionForm>
        ) : null}
      </CardBody>
    </Card>
  );
}
