import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CASE_HOLDS, MALPRACTICE_DECISIONS, UNFAIR_ENTERED } from "@edulink/contracts";
import { CellOff, Hidden, MALPRACTICE_KEY, when } from "@/components/exam-cell/parts";
import { OffenceField, UNFAIR_ACCEPT, UNFAIR_STEP_KEY, offenceText, stepFile } from "@/components/exam-cell/unfair";
import { keyed } from "@/components/iqac/parts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { PageHeader } from "@/components/ui/page-header";
import { dateKeyInZone, isoToDisplayDate, todayKey } from "@/lib/dates";
import { readRetentionConfig } from "@/lib/env";
import { unfairCase } from "@/lib/exam-unfair";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";
import { decideMalpracticeAction, unfairHoldAction, unfairReportAction, unfairStepAction, unfairStrikeAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("examCell.malpracticeTitle"), robots: { index: false, follow: false } };
}

/** One case of unfair means, for the exam controller and the principal: the report, each dated step, and what may be entered now. */
export default async function UnfairCasePage({ params }: { params: Promise<{ malpracticeId: string }> }) {
  const ctx = await requireRole("EXAM_CONTROLLER", "PRINCIPAL");
  const [t, locale, on, kind, { malpracticeId }] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "EXAMS"), institutionKindOf(ctx.schoolId), params]);
  if (!on) return <CellOff t={t} college={isCollegeKind(kind)} />;
  const c = await unfairCase(ctx, malpracticeId);
  const today = todayKey(c.timeZone);
  const grid = "grid gap-4 sm:grid-cols-2";
  const id = <Hidden fields={{ malpracticeId: c.id }} />;
  const dayField = (max?: string) => <DateField label={t("examCell.unfairDay")} name="onDay" defaultValue={today} max={max} required />;
  const paperField = <FileField label={t("examCell.unfairPaper")} name="file" accept={UNFAIR_ACCEPT} />;
  const again = c.decision !== null && !c.appealOpen;
  const decide = (
    <ActionForm action={decideMalpracticeAction} className={grid}>
      {id}
      {again ? <input type="hidden" name="again" value="yes" /> : null}
      {c.appealOpen ? <input type="hidden" name="onAppeal" value="yes" /> : null}
      <SelectField label={t("examCell.decision")} name="decision" defaultValue="" required>
        <option value="" disabled>
          {t("examCell.unfairOffenceNone")}
        </option>
        {MALPRACTICE_DECISIONS.map((d) => (
          <option key={d} value={d}>
            {t(MALPRACTICE_KEY[d]!)}
          </option>
        ))}
      </SelectField>
      {dayField(today)}
      <TextAreaField className="sm:col-span-2" label={t("examCell.unfairWords")} hint={t("examCell.unfairDecideHint")} name="note" minLength={3} maxLength={4000} rows={4} required />
      {paperField}
      <div className="sm:col-span-2">
        <ConfirmSubmit confirm={t("examCell.unfairDecideConfirm")}>{t("examCell.record")}</ConfirmSubmit>
      </div>
    </ActionForm>
  );

  return (
    <div className="space-y-5">
      <PageHeader title={t("examCell.unfairCase", { number: c.number })} description={[c.studentName, c.courseCode, c.sessionName].join(" · ")} back={{ href: `/exam-cell/sessions/${c.sessionId}/logistics`, label: t("examCell.tabLogistics") }} />

      <Card>
        <CardHeader title={t("examCell.unfairReport")} />
        <CardBody className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-fg-muted">
            {c.decision ? <Badge tone="warn">{t(MALPRACTICE_KEY[c.decision]!)}</Badge> : <Badge tone="neutral">{t("examCell.unfairWaiting")}</Badge>}
            <span>{t(c.bySquad ? "examCell.unfairReportedSquad" : "examCell.unfairReportedLine", { date: isoToDisplayDate(c.reportedOn), name: c.reportedBy })}</span>
            <span>{t(c.decision ? "examCell.unfairDaysTook" : "examCell.unfairDaysOpen", { days: c.days })}</span>
          </div>
          <p className="text-fg">{[c.courseCode, c.courseName, when(c.paperAt, locale, c.timeZone), c.hall ? t("examCell.unfairHallLine", { room: c.hall.name, seat: c.hall.seatNo }) : null, c.hallTicket].filter(Boolean).join(" · ")}</p>
          <p className="font-medium text-fg">{offenceText(t, c.offenceCode) ?? `${t("examCell.unfairOffence")}: ${t("examCell.unfairOffenceNone")}`}</p>
          <p className="whitespace-pre-line break-words text-fg">{c.emptied ? t("examCell.unfairEmptied") : c.note}</p>
          {c.mayFixReport ? (
            <Fold title={t("examCell.unfairFixReport")} intro={t("examCell.unfairFixHint")}>
              <ActionForm action={unfairReportAction} className={grid}>
                {id}
                <OffenceField t={t} value={c.offenceCode} />
                {c.mayFixNote ? <TextAreaField className="sm:col-span-2" label={t("examCell.whatHappened")} hint={t("examCell.unfairReportHint")} name="note" defaultValue={c.note} minLength={5} maxLength={1000} rows={4} required /> : null}
                <div className="sm:col-span-2">
                  <Button type="submit" variant="secondary">
                    {t("examCell.unfairFixReport")}
                  </Button>
                </div>
              </ActionForm>
            </Fold>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("examCell.unfairSteps")} />
        <CardBody className="space-y-4 text-sm">
          {c.steps.length === 0 && !c.emptied ? <p className="text-fg-muted">{t("examCell.unfairStepsNone")}</p> : null}
          {c.steps.length > 0 ? (
            <ol className="divide-y divide-border">
              {c.steps.map((s) => (
                <li key={s.id} className="space-y-1.5 py-3 first:pt-0">
                  <p className={s.struck ? "font-medium text-fg-muted line-through" : "font-medium text-fg"}>{[t(UNFAIR_STEP_KEY[s.kind]), isoToDisplayDate(s.onDay), s.decision ? t(MALPRACTICE_KEY[s.decision]!) : null].filter(Boolean).join(" · ")}</p>
                  {s.text ? <p className={`whitespace-pre-line break-words text-fg-muted ${s.struck ? "line-through" : ""}`}>{s.text}</p> : null}
                  {s.members.length > 0 ? <p className="break-words text-fg-muted">{t("examCell.unfairSat", { names: s.members.map((m) => (m.role ? `${m.name} (${m.role})` : m.name)).join(", ") })}</p> : null}
                  <p className="text-fg-muted">{t("examCell.unfairEnteredBy", { name: s.by })}</p>
                  {s.struck ? <p className="break-words text-fg">{t("examCell.unfairStruckLine", { date: isoToDisplayDate(dateKeyInZone(new Date(s.struck.at), c.timeZone)), name: s.struck.by, reason: s.struck.reason })}</p> : null}
                  {s.hasFile ? (
                    <a href={stepFile(c.id, s.id)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-medium text-accent underline">
                      {t("examCell.unfairOpenPaper")}
                    </a>
                  ) : null}
                  {s.mayStrike ? (
                    <Fold title={t("examCell.unfairStrike")}>
                      <ActionForm action={unfairStrikeAction} className="space-y-3">
                        {id}
                        <input type="hidden" name="stepId" value={s.id} />
                        <TextField label={t("examCell.unfairStrikeReason")} name="reason" minLength={3} maxLength={300} required />
                        {s.fromVisit ? (
                          <label className="flex min-h-11 items-center gap-2 text-fg">
                            <input type="checkbox" name="otherStudent" value="yes" /> {t("examCell.unfairOtherStudent")}
                          </label>
                        ) : null}
                        <Button type="submit" variant="secondary">
                          {t("examCell.unfairStrike")}
                        </Button>
                      </ActionForm>
                    </Fold>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : null}
          {c.mayWrite ? (
            <Fold title={t("examCell.unfairAddStep")} intro={t("examCell.unfairAddStepHint")}>
              <ActionForm action={unfairStepAction} className={grid}>
                {id}
                <SelectField label={t("examCell.unfairStepKind")} name="kind">
                  {UNFAIR_ENTERED.filter((k) => k !== "APPEAL" || (c.decision && !c.appealOpen)).map((k) => (
                    <option key={k} value={k}>
                      {t(UNFAIR_STEP_KEY[k])}
                    </option>
                  ))}
                </SelectField>
                {dayField()}
                <TextAreaField className="sm:col-span-2" label={t("examCell.unfairWords")} hint={t("examCell.unfairWordsHint")} name="text" maxLength={4000} rows={4} />
                <TextAreaField className="sm:col-span-2" label={t("examCell.unfairMembers")} hint={t("examCell.unfairMembersHint")} name="members" maxLength={3000} rows={3} />
                {paperField}
                <div className="sm:col-span-2">
                  <Button type="submit">{t("examCell.unfairSaveStep")}</Button>
                </div>
              </ActionForm>
            </Fold>
          ) : null}
        </CardBody>
      </Card>

      {c.mayWrite ? (
        <Card>
          <CardHeader title={t(c.appealOpen ? "examCell.unfairDecideAppeal" : again ? "examCell.unfairStepDECISION" : "examCell.unfairDecide")} />
          <CardBody className="space-y-4 text-sm">
            {c.appealOpen ? <p className="font-medium text-warn">{t("examCell.unfairAppealWaits")}</p> : null}
            {again && c.decidedOn ? <p className="text-fg">{[t(MALPRACTICE_KEY[c.decision!]!), isoToDisplayDate(c.decidedOn)].join(" · ")}</p> : null}
            {c.resultsBefore ? <p className="text-warn">{t("examCell.unfairResultsBefore")}</p> : null}
            {!c.decision && c.missing.length > 0 ? <p className="text-warn">{t("examCell.unfairMissing", { what: c.missing.map((k) => t(UNFAIR_STEP_KEY[k as keyof typeof UNFAIR_STEP_KEY])).join(", ") })}</p> : null}
            {/* Who has to decide it is said while something is left to decide: a decision that stands waits for nobody. */}
            {!c.mayDecide ? again ? null : <p className="text-fg-muted">{t(c.nobodyDecides ? "examCell.refuseUnfairNobody" : "examCell.refuseUnfairOwn")}</p> : again ? <Fold title={t("examCell.unfairAgain")} intro={t("examCell.unfairAgainHint")}>{decide}</Fold> : decide}
          </CardBody>
        </Card>
      ) : null}

      {c.mayWrite ? (
        <Card>
          <CardHeader title={t("examCell.unfairHold")} description={t("examCell.unfairHoldHint", { years: readRetentionConfig().config.caseYears })} />
          <CardBody className="space-y-3 text-sm">
            {c.keptUntil && !c.hold && !c.appealOpen ? <p className="text-fg">{t("examCell.unfairKeptUntil", { date: isoToDisplayDate(c.keptUntil) })}</p> : null}
            <ActionForm action={unfairHoldAction} className="flex flex-wrap items-end gap-3">
              {id}
              <SelectField label={t("discipline.holdFor")} name="hold" defaultValue={c.hold ?? ""}>
                <option value="">{t("examCell.unfairHoldNone")}</option>
                {CASE_HOLDS.map((h) => (
                  <option key={h} value={h}>
                    {keyed(t)(`discipline.hold.${h}`)}
                  </option>
                ))}
              </SelectField>
              <Button type="submit" variant="secondary">
                {t("common.save")}
              </Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

function Fold({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <details className="rounded-[var(--radius-md)] border border-border px-4">
      <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium text-fg">{title}</summary>
      <div className="space-y-4 pb-4 pt-2">
        {intro ? <p className="text-sm text-fg-muted">{intro}</p> : null}
        {children}
      </div>
    </details>
  );
}
