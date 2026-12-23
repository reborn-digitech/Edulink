import { ACTIVITY_KINDS, ACTIVITY_MARKS, AWARENESS_SUBJECTS, CAPACITY_THEMES, RESEARCH_INDEXING, RESEARCH_KINDS } from "@edulink/contracts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { Badge } from "@/components/ui/badge";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import type { Translate } from "@/lib/i18n/dictionary";
import { addActivityAction, addResearchAction, removeActivityAction, removeResearchAction } from "@/app/(app)/iqac/actions";
import { day, keyed } from "./parts";
import { ActionForm } from "@/components/ui/action-form";

/**
 * The research and activity registers as the desk, a faculty member and an
 * HOD each draw them (module IQAC, 4 Oct 2026): the list, the per-teacher
 * ratio, and the add form. Who may add for whom is lib/iqac.ts's.
 */

type ResearchRow = { id: string; kind: string; title: string; indexing: string; year: number; amountLakhs: number | null; facultyName: string | null; fileId: string | null; mine: boolean; endsOn?: string | null; activities?: number };

export function ResearchRegister({ t, back, items, perTeacher, scope, teachers, canRemoveAll, canAdd = true, agreementsNotCounted = 0, locale, today }: { t: Translate; back: string; items: ResearchRow[]; perTeacher: { teachers: number; publications: number; books: number; fromYear: number | null; toYear: number | null }; scope: string; teachers: { id: string; name: string }[] | null; canRemoveAll: boolean; canAdd?: boolean; /** Agreements with no activity under them, which NAAC does not count. */ agreementsNotCounted?: number; locale: string; /** The college's own day, by which an agreement is in force or has ended. */ today: string }) {
  const tt = keyed(t);
  const year = new Date().getUTCFullYear();
  return (
    <Card>
      <CardHeader title={t("iqac.researchTitle")} description={[tt("iqac.scope." + scope), " · ", t("iqac.perTeacherLine", { teachers: perTeacher.teachers, publications: perTeacher.publications, books: perTeacher.books }), ...(perTeacher.fromYear === null ? [] : [" · ", t("iqac.perTeacherYears", { years: perTeacher.fromYear === perTeacher.toYear ? String(perTeacher.fromYear) : `${perTeacher.fromYear}–${perTeacher.toYear}` })])].join("")} />
      <CardBody className="space-y-4">
        {canAdd ? (
        <ActionForm action={addResearchAction} className="grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="back" value={back} />
          <SelectField name="kind" label={t("iqac.researchKindField")} defaultValue="PUBLICATION">
            {RESEARCH_KINDS.map((k) => (
              <option key={k} value={k}>
                {tt("iqac.researchKind." + k)}
              </option>
            ))}
          </SelectField>
          <TextField name="title" required minLength={3} maxLength={400} label={t("iqac.titleField")} className="sm:col-span-2" />
          <SelectField name="indexing" label={t("iqac.indexingField")} defaultValue="UGC_CARE">
            {RESEARCH_INDEXING.map((k) => (
              <option key={k} value={k}>
                {tt("iqac.indexing." + k)}
              </option>
            ))}
          </SelectField>
          <TextField name="year" type="number" required min={1950} max={2100} defaultValue={year} label={t("iqac.yearField")} />
          <TextField name="amountLakhs" type="number" min={0} step="any" label={t("iqac.amountField")} />
          <DateField name="endsOn" label={t("iqac.endsOnField")} hint={t("iqac.endsOnHint")} className="sm:col-span-2" />
          {teachers ? (
            <SelectField name="facultyMembershipId" label={t("iqac.facultyField")} defaultValue="">
              <option value="">{t("iqac.facultyNone")}</option>
              {teachers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          <TextField name="file" type="file" label={t("iqac.fileField")} accept="application/pdf,image/*" />
          <div className="sm:col-span-3">
            <Button type="submit">{t("iqac.addResearch")}</Button>
          </div>
        </ActionForm>
        ) : null}
        {agreementsNotCounted ? <p className="text-sm text-fg-muted">{t(agreementsNotCounted === 1 ? "iqac.agreementsNotCountedOne" : "iqac.agreementsNotCounted", { n: agreementsNotCounted })}</p> : null}
        {items.length === 0 ? (
          <EmptyState title={t("iqac.noResearch")} />
        ) : (
          <ul className="divide-y divide-border text-sm">
            {items.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <Badge>{tt("iqac.researchKind." + r.kind)}</Badge> {r.title} · {r.year}
                  {r.indexing !== "NONE" ? ` · ${tt("iqac.indexing." + r.indexing)}` : ""}
                  {r.amountLakhs ? ` · ₹${r.amountLakhs} L` : ""}
                  {r.facultyName ? ` · ${r.facultyName}` : ""}
                  {r.endsOn ? ` · ${t(r.endsOn < today ? "iqac.agreementEnded" : "iqac.agreementUntil", { date: day(r.endsOn, locale) })}` : ""}
                  {r.activities === 0 ? ` · ${t("iqac.agreementIdle")}` : ""}
                  {r.fileId ? (
                    <>
                      {" · "}
                      <a className="text-accent-strong underline" href={`/api/files/${r.fileId}`} target="_blank" rel="noreferrer">
                        {t("iqac.view")}
                      </a>
                    </>
                  ) : null}
                </span>
                {r.mine || canRemoveAll ? (
                  <ActionForm action={removeResearchAction}>
                    <input type="hidden" name="back" value={back} />
                    <input type="hidden" name="itemId" value={r.id} />
                    <Button type="submit" size="sm" variant="ghost">
                      {t("iqac.removeResearch")}
                    </Button>
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

type ActivityRow = { id: string; kind: string; title: string; at: string; participants: number; staffParticipants: number; fileId: string | null; mark?: string | null; awareness?: string | null; hours?: number | null };

export function ActivityRegister({ t, back, items, canEdit, staff, agreements = [], coursesNotCounted = 0, locale }: { t: Translate; back: string; items: ActivityRow[]; canEdit: boolean; staff: { id: string; name: string }[]; agreements?: { id: string; title: string; year: number }[]; /** Courses NAAC does not count, as no run of 30 hours is on record. */ coursesNotCounted?: number; locale: string }) {
  const tt = keyed(t);
  return (
    <Card>
      <CardHeader title={t("iqac.activitiesTitle")} />
      <CardBody className="space-y-4">
        {canEdit ? (
          <ActionForm action={addActivityAction} className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="back" value={back} />
            <SelectField name="kind" label={t("iqac.activityKindField")} defaultValue="EXTENSION">
              {ACTIVITY_KINDS.map((k) => (
                <option key={k} value={k}>
                  {tt("iqac.activityKind." + k)}
                </option>
              ))}
            </SelectField>
            <TextField name="title" required minLength={3} maxLength={300} label={t("iqac.titleField")} hint={t("iqac.titleHint")} className="sm:col-span-2" />
            <DateField name="at" required label={t("iqac.dateField")} />
            <TextField name="participants" type="number" min={0} defaultValue={0} label={t("iqac.participantsField")} />
            <SelectField name="theme" label={t("iqac.themeField")} defaultValue="">
              <option value="">{t("iqac.themeNone")}</option>
              {CAPACITY_THEMES.map((k) => (
                <option key={k} value={k}>
                  {tt("iqac.theme." + k)}
                </option>
              ))}
            </SelectField>
            <TextField name="hours" type="number" min={0.5} max={5000} step="any" label={t("iqac.hoursField")} hint={t("iqac.hoursHint")} />
            <SelectField name="mark" label={t("iqac.markField")} defaultValue="">
              <option value="">{t("iqac.markNone")}</option>
              {ACTIVITY_MARKS.map((k) => (
                <option key={k} value={k}>
                  {tt("iqac.mark." + k)}
                </option>
              ))}
            </SelectField>
            <SelectField name="awareness" label={t("casePapers.awarenessField")} hint={t("casePapers.awarenessHint")} defaultValue="">
              <option value="">{t("casePapers.awarenessNone")}</option>
              {AWARENESS_SUBJECTS.map((k) => (
                <option key={k} value={k}>
                  {tt("casePapers.awareness." + k)}
                </option>
              ))}
            </SelectField>
            <SelectField name="agreementId" label={t("iqac.agreementField")} defaultValue="">
              <option value="">{t("iqac.agreementNone")}</option>
              {agreements.map((a) => (
                <option key={a.id} value={a.id}>
                  {`${a.title} (${a.year})`}
                </option>
              ))}
            </SelectField>
            {staff.length ? (
              <SelectField name="staff" multiple label={t("iqac.staffField")} className="sm:col-span-2">
                {staff.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </SelectField>
            ) : null}
            <TextField name="file" type="file" label={t("iqac.fileField")} accept="application/pdf,image/*" />
            <div className="sm:col-span-3">
              <Button type="submit">{t("iqac.addActivity")}</Button>
            </div>
          </ActionForm>
        ) : null}
        {coursesNotCounted ? <p className="text-sm text-fg-muted">{t(coursesNotCounted === 1 ? "iqac.coursesNotCountedOne" : "iqac.coursesNotCounted", { n: coursesNotCounted })}</p> : null}
        {items.length === 0 ? (
          <EmptyState title={t("iqac.noActivities")} />
        ) : (
          <ul className="divide-y divide-border text-sm">
            {items.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <Badge>{tt("iqac.activityKind." + a.kind)}</Badge> {a.title}
                  {a.mark ? ` · ${tt("iqac.mark." + a.mark)}` : ""}
                  {a.awareness ? ` · ${tt("casePapers.awareness." + a.awareness)}` : ""}
                  {a.kind === "VALUE_ADDED_COURSE" && a.hours ? ` · ${t(a.hours === 1 ? "iqac.courseHoursOne" : "iqac.courseHours", { n: a.hours })}` : ""}
                </span>
                <span className="flex flex-wrap items-center gap-2 text-fg-muted">
                  {t("iqac.activityLine", { date: day(a.at, locale), n: Math.max(a.participants, a.staffParticipants) })}
                  {/* An activity of the NSS or NCC unit holds its students' hours: it is removed on the unit's page. */}
                  {canEdit && !((a.kind === "NSS" || a.kind === "NCC") && typeof a.hours === "number") ? (
                    <ActionForm action={removeActivityAction}>
                      <input type="hidden" name="back" value={back} />
                      <input type="hidden" name="activityId" value={a.id} />
                      <ConfirmSubmit size="sm" variant="ghost" confirm={t("iqac.removeActivityAsk", { title: a.title, date: day(a.at, locale) })}>
                        {t("iqac.removeResearch")}
                      </ConfirmSubmit>
                    </ActionForm>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
