import { MedalIcon } from "@phosphor-icons/react/ssr";
import { ACCREDITATION_CYCLE_MAX, NAAC_GRADES, type AccreditationHistory, type AccreditationView } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { EmptyState } from "@/components/ui/states";
import { CheckboxField, DateField, SelectField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { FileLink } from "@/components/approval-points/point-card";
import { day } from "@/components/iqac/parts";
import { removeAccreditationAction, saveAccreditationAction } from "@/app/(app)/iqac/history/actions";

const TONE = { RUNNING: "ok", EXTENDED: "accent", ENDED: "neutral" } as const;

/** The college's accreditations, each with its form to correct it, and the form for one more. */
export function AccreditationHistoryView({ t, locale, history: h }: { t: Translate; locale: string; history: AccreditationHistory }) {
  const none = t("accreditationHistory.notRecorded");
  const current = h.current;
  return (
    <>
      <Card>
        <CardHeader icon={<MedalIcon weight="duotone" className="size-5" />} title={t("accreditationHistory.title")} />
        <CardBody className="space-y-4 text-sm">
          <p data-testid="grade-in-force">
            {!current ? t("accreditationHistory.currentNone") : current.validUntil ? t("accreditationHistory.currentLine", { grade: current.grade, date: day(current.validUntil, locale) }) : t("accreditationHistory.currentNoDay", { grade: current.grade })}
            {current?.extended ? ` ${t("accreditationHistory.currentStands")}` : null}
          </p>
          {h.items.length === 0 ? (
            <EmptyState icon={<MedalIcon weight="duotone" className="size-8" />} title={t("accreditationHistory.emptyTitle")} description={t(h.canWrite ? "accreditationHistory.emptyBody" : "accreditationHistory.emptyReader")} />
          ) : (
            <ul className="divide-y divide-border">
              {h.items.map((r) => (
                <li key={r.id} className="space-y-2 py-3" data-testid={`accreditation-${r.id}`}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium">{r.body === "NAAC" ? "NAAC" : r.title}</span>
                    <span>{t(r.reassessment ? "accreditationHistory.cycleAgain" : "accreditationHistory.cycleLine", { n: r.cycleNumber })}</span>
                    {r.standing ? <Badge tone={TONE[r.standing]}>{t(`accreditationHistory.standing${r.standing}` as const)}</Badge> : null}
                  </div>
                  <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-3">
                    <Fact label={t("accreditationHistory.fieldGrade")} value={r.grade ?? none} />
                    <Fact label={t("accreditationHistory.fieldPoints")} value={r.points === null ? none : r.body === "NAAC" ? r.points.toFixed(2) : String(r.points)} />
                    <Fact label={t("accreditationHistory.colDays")} value={r.fromOn || r.toOn ? t("accreditationHistory.daysLine", { from: r.fromOn ? day(r.fromOn, locale) : none, to: r.toOn ? day(r.toOn, locale) : none }) : none} />
                  </dl>
                  {r.fileId ? <FileLink fileId={r.fileId} label={t("accreditationHistory.certificate")} /> : null}
                  {h.canWrite ? (
                    <details>
                      <summary className="min-h-11 cursor-pointer py-2.5 text-accent-strong">{t("accreditationHistory.correct")}</summary>
                      <div className="space-y-3 pt-2">
                        <RecordForm t={t} r={r} />
                        <ActionForm action={removeAccreditationAction}>
                          <input type="hidden" name="recordId" value={r.id} />
                          <ConfirmSubmit size="sm" variant="ghost" confirm={t("accreditationHistory.removeConfirm")}>
                            {t("accreditationHistory.remove")}
                          </ConfirmSubmit>
                        </ActionForm>
                      </div>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      {h.canWrite ? (
        <Card>
          <CardHeader title={t("accreditationHistory.addTitle")} />
          <CardBody>
            <RecordForm t={t} />
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div>
    <dt className="text-fg-muted">{label}</dt>
    <dd>{value}</dd>
  </div>
);

function RecordForm({ t, r }: { t: Translate; r?: AccreditationView }) {
  return (
    <ActionForm action={saveAccreditationAction} className="grid items-start gap-3 sm:grid-cols-2">
      {r ? <input type="hidden" name="recordId" value={r.id} /> : null}
      {r ? <input type="hidden" name="seen" value={r.updatedAt} /> : null}
      <SelectField name="body" label={t("accreditationHistory.colBody")} defaultValue={r?.body ?? "NAAC"}>
        <option value="NAAC">NAAC</option>
        <option value="OTHER">{t("accreditationHistory.bodyOther")}</option>
      </SelectField>
      <TextField name="title" label={t("accreditationHistory.fieldTitle")} hint={t("accreditationHistory.fieldTitleHint")} maxLength={120} defaultValue={r?.title ?? ""} />
      <TextField name="cycleNumber" type="number" min={1} max={ACCREDITATION_CYCLE_MAX} required label={t("accreditationHistory.fieldCycle")} hint={t("accreditationHistory.fieldCycleHint")} defaultValue={String(r?.cycleNumber ?? 1)} />
      <CheckboxField name="reassessment" value="1" label={t("accreditationHistory.fieldAgain")} defaultChecked={r?.reassessment ?? false} />
      <TextField name="grade" label={t("accreditationHistory.fieldGrade")} hint={t("accreditationHistory.fieldGradeHint", { grades: NAAC_GRADES.join(", ") })} maxLength={60} defaultValue={r?.grade ?? ""} />
      <TextField name="points" type="number" min={0} step="0.01" label={t("accreditationHistory.fieldPoints")} hint={t("accreditationHistory.fieldPointsHint")} defaultValue={r?.points ?? ""} />
      <DateField name="fromOn" label={t("accreditationHistory.fieldFrom")} defaultValue={r?.fromOn ?? ""} />
      <DateField name="toOn" label={t("accreditationHistory.fieldTo")} hint={t("accreditationHistory.fieldToHint")} defaultValue={r?.toOn ?? ""} />
      <FileField name="certificate" label={t("accreditationHistory.fieldFile")} accept="application/pdf,image/*" hint={r?.fileId ? t("accreditationHistory.fieldFileAgain") : undefined} className="sm:col-span-2" />
      <div className="sm:col-span-2">
        <Button type="submit" variant={r ? "secondary" : "primary"}>{t(r ? "common.save" : "accreditationHistory.add")}</Button>
      </div>
    </ActionForm>
  );
}
