import Link from "next/link";
import { SURVEY_SCALE, type courseFeedbackSchema, type surveySchema } from "@edulink/contracts";
import type { z } from "zod";
import { changePaperAction, changeSurveyAction, openTermFeedbackAction, removePaperAction } from "@/app/(app)/iqac/surveys/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { CheckboxField, DateField, SelectField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { TableScroll } from "@/components/ui/table-scroll";
import { dateKeyInZone } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import type { FeedbackPlan, paperAnswers } from "@/lib/iqac-surveys";
import { FROM_HOUR, TO_HOUR } from "@/lib/survey-notices";
import { day, keyed } from "./parts";

/**
 * The survey desk's cards (29 Dec 2026): course feedback for a term, a survey corrected, a paper answer put right, and
 * the list of course feedback a lecturer and a head read.
 */

type Survey = z.infer<typeof surveySchema>;

/** Which term's courses the two forms below offer: the running one, until another is chosen. */
export function TermPicker({ t, plan }: { t: Translate; plan: FeedbackPlan }) {
  if (!plan.term || plan.terms.length < 2) return null;
  return (
    <form method="get" className="flex flex-wrap items-end gap-3">
      <SelectField name="term" label={t("surveyDesk.termField")} defaultValue={plan.term.id}>
        {plan.terms.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name} · {x.academicYear}
          </option>
        ))}
      </SelectField>
      <Button type="submit" variant="secondary">
        {t("surveyDesk.termShow")}
      </Button>
    </form>
  );
}

/** The courses of the term as the options of one list, by department, each with its division and who teaches it. */
export function CourseOptions({ plan }: { plan: FeedbackPlan }) {
  return plan.departments.map((d) => (
    <optgroup key={d.id} label={d.name}>
      {d.courses.map((c) => (
        <option key={c.offeringId} value={c.offeringId}>
          {[`${c.code} ${c.name}`, c.division, c.teacher].filter(Boolean).join(" · ")}
        </option>
      ))}
    </optgroup>
  ));
}

export function TermFeedbackCard({ t, plan, today }: { t: Translate; plan: FeedbackPlan; today: string }) {
  if (!plan.term || plan.departments.length === 0) return null;
  return (
    <Card>
      <CardHeader title={t("surveyDesk.termTitle", { term: plan.term.name })} description={t("surveyDesk.termIntro")} />
      <CardBody>
        <ActionForm action={openTermFeedbackAction} className="grid gap-3 sm:grid-cols-2" key={plan.term.id}>
          <input type="hidden" name="termId" value={plan.term.id} />
          <fieldset className="space-y-2 sm:col-span-2">
            <legend className="text-sm font-medium">{t("surveyDesk.departmentsField")}</legend>
            {plan.departments.map((d) => {
              const open = d.courses.filter((c) => c.open).length;
              const empty = d.courses.filter((c) => !c.open && c.registered === 0).length;
              return <CheckboxField key={d.id} name="departmentIds" value={d.id} defaultChecked={open + empty < d.courses.length} label={d.name} description={t("surveyDesk.departmentCounts", { n: d.courses.length - open - empty, open, empty })} />;
            })}
          </fieldset>
          <TextField name="title" required minLength={3} maxLength={120} label={t("iqac.titleField")} hint={t("surveyDesk.termTitleHint")} defaultValue={t("surveyDesk.termDefault", { term: plan.term.name }).slice(0, 120)} className="sm:col-span-2" />
          <DateField name="opensOn" required label={t("iqac.opensField")} defaultValue={today} />
          <DateField name="closesOn" required label={t("iqac.closesField")} />
          <div className="sm:col-span-2">
            <Button type="submit">{t("surveyDesk.termOpen")}</Button>
          </div>
        </ActionForm>
      </CardBody>
    </Card>
  );
}

/** The hours between which the job tells people, as the sentences say them: so many in the morning and so many in the evening. */
export const NOTICE_HOURS = { from: FROM_HOUR, to: TO_HOUR - 12 };
/** When everybody asked was told and reminded, in the college's own day. Who has not answered is nowhere. */
export const toldWords = (t: Translate, s: Survey, zone: string, locale: string): string | null => {
  const on = (at: string) => day(dateKeyInZone(new Date(at), zone), locale);
  if (s.kind === "EMPLOYER") return null;
  if (s.toldAt) return [t("surveyDesk.toldOn", { date: on(s.toldAt) }), s.remindedAt ? t("surveyDesk.remindedOn", { date: on(s.remindedAt) }) : null].filter(Boolean).join(" ");
  return s.status === "CLOSED" ? null : s.status === "OPEN" ? t("surveyDesk.toldSoon", NOTICE_HOURS) : t("surveyDesk.toldLater");
};

export function ChangeSurveyCard({ t, survey, locale }: { t: Translate; survey: Survey; locale: string }) {
  const answered = survey.responses > 0;
  return (
    <Card id="correct">
      <CardHeader title={t("surveyDesk.changeTitle")} description={t(answered ? "surveyDesk.changeAnswered" : "surveyDesk.changeIntro")} />
      <CardBody>
        <ActionForm action={changeSurveyAction} className="grid gap-3 sm:grid-cols-2" key={survey.version}>
          <input type="hidden" name="surveyId" value={survey.id} />
          <input type="hidden" name="seen" value={survey.version ?? ""} />
          {answered ? (
            <>
              <input type="hidden" name="title" value={survey.title} />
              <input type="hidden" name="opensOn" value={survey.opensOn} />
              <p className="self-end text-sm sm:col-span-2">
                {survey.title} · {t("surveyDesk.openedOn", { date: day(survey.opensOn, locale) })}
              </p>
            </>
          ) : (
            <>
              <TextField name="title" required minLength={3} maxLength={200} label={t("iqac.titleField")} defaultValue={survey.title} className="sm:col-span-2" />
              <DateField name="opensOn" required label={t("iqac.opensField")} defaultValue={survey.opensOn} />
            </>
          )}
          <DateField name="closesOn" required label={t("iqac.closesField")} defaultValue={survey.closesOn} />
          <div className="sm:col-span-2">
            <Button type="submit">{t("surveyDesk.changeSave")}</Button>
          </div>
        </ActionForm>
      </CardBody>
    </Card>
  );
}

/** The questions of a survey as radio boxes, with the answers given where a form is corrected. */
export function AnswerBoxes({ t, questions, answers, idPrefix = "" }: { t: Translate; questions: readonly { code: string; label: string }[]; answers?: Record<string, number>; idPrefix?: string }) {
  const tt = keyed(t);
  return questions.map((q) => (
    <fieldset key={`${idPrefix}${q.code}`} className="space-y-2">
      <legend className="text-sm font-medium">{q.label}</legend>
      <div className="flex flex-wrap gap-2">
        {SURVEY_SCALE.map((v) => (
          <label key={v} className="flex min-h-11 items-center gap-2 rounded-[var(--radius-md)] border border-border px-3 text-sm">
            <input type="radio" name={`q_${q.code}`} value={v} required defaultChecked={answers?.[q.code] === v} />
            {tt("iqac.scale.s" + v)}
          </label>
        ))}
      </div>
    </fieldset>
  ));
}

export function PaperAnswersCard({ t, surveyId, papers, questions }: { t: Translate; surveyId: string; papers: Awaited<ReturnType<typeof paperAnswers>>; questions: readonly { code: string; label: string }[] }) {
  if (papers.length === 0) return null;
  return (
    <Card>
      <CardHeader title={t("surveyDesk.paperTitle")} description={t("surveyDesk.paperIntro")} />
      <CardBody className="space-y-3">
        {papers.map((p) => (
          <details key={`${p.id}-${p.version}`} className="rounded-[var(--radius-md)] border border-border px-3 py-2">
            <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">{p.source}</summary>
            <ActionForm action={changePaperAction} className="space-y-3 pt-2">
              <input type="hidden" name="surveyId" value={surveyId} />
              <input type="hidden" name="responseId" value={p.id} />
              <input type="hidden" name="seen" value={p.version} />
              <TextField name="source" required minLength={2} maxLength={200} label={t("iqac.transcribeSource")} defaultValue={p.source} />
              <AnswerBoxes t={t} questions={questions} answers={p.answers} idPrefix={p.id} />
              <Button type="submit" size="sm">
                {t("surveyDesk.paperSave")}
              </Button>
            </ActionForm>
            <ActionForm action={removePaperAction} className="pt-2">
              <input type="hidden" name="surveyId" value={surveyId} />
              <input type="hidden" name="responseId" value={p.id} />
              <ConfirmSubmit size="sm" variant="ghost" confirm={t("surveyDesk.paperRemoveAsk", { name: p.source })}>
                {t("surveyDesk.paperRemove")}
              </ConfirmSubmit>
            </ActionForm>
          </details>
        ))}
      </CardBody>
    </Card>
  );
}

/** Course feedback as a lecturer and a head read it: a line for each survey, the latest first, each opening its results. */
export function CourseFeedbackList({ t, locale, list, base, page, head }: { t: Translate; locale: string; list: z.infer<typeof courseFeedbackSchema>; base: string; page: number; head: boolean }) {
  const tt = keyed(t);
  if (list.items.length === 0 && page === 1) return <EmptyState title={t("surveyDesk.feedbackNone")} description={t(head ? "surveyDesk.feedbackNoneHead" : "surveyDesk.feedbackNoneOwn")} />;
  // On a narrow screen each survey is a stacked row, so that no column, the average least of all, stands out of sight.
  const cell = "block py-0.5 sm:table-cell sm:py-2 sm:pr-3";
  const named = (k: "colAnswers" | "colMean") => <span className="text-fg-muted sm:hidden">{t(`surveyDesk.${k}`)}: </span>;
  return (
    <Card>
      <CardBody className="space-y-3 pt-5">
        <TableScroll>
          <table className="block w-full text-left text-sm sm:table">
            <thead className="hidden text-fg-muted sm:table-header-group">
              <tr>
                {(["colCourse", "colTerm", ...(head ? (["colTeacher"] as const) : []), "colDays", "colAnswers", "colMean"] as const).map((k) => (
                  <th key={k} className="py-2 pr-3 font-medium">
                    {t(`surveyDesk.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="block sm:table-row-group">
              {list.items.map((x) => (
                <tr key={x.id} className="block border-t border-border py-2 align-top first:border-t-0 sm:table-row sm:first:border-t">
                  <td className={cell}>
                    <Link className="font-medium text-accent underline-offset-2 hover:underline" href={`/iqac/surveys/${x.id}`}>
                      {x.courseCode} {x.courseName}
                    </Link>
                    <span className="block text-fg-muted">{x.title}</span>
                  </td>
                  <td className={cell}>{[x.term, x.division].filter(Boolean).join(" · ")}</td>
                  {head ? <td className={cell}>{x.teacher}</td> : null}
                  <td className={cell}>
                    {day(x.opensOn, locale)} – {day(x.closesOn, locale)} <Badge tone={x.status === "OPEN" ? "ok" : "neutral"}>{tt("iqac.surveyStatus." + x.status)}</Badge>
                  </td>
                  <td className={cell}>{named("colAnswers")}{x.responses}</td>
                  <td className={cell}>{named("colMean")}{x.mean !== null ? t("surveyDesk.meanOf", { mean: x.mean.toFixed(2) }) : t(x.status === "CLOSED" ? "surveyDesk.meanFew" : "surveyDesk.meanLater")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <Pages t={t} base={base} page={page} notShown={list.notShown} />
      </CardBody>
    </Card>
  );
}

/** The way to the older ones, with how many there are, and back. */
export function Pages({ t, base, page, notShown, anchor }: { t: Translate; base: string; page: number; notShown: number; /** The id of a list that stands under a form. */ anchor?: string }) {
  if (page === 1 && notShown === 0) return null;
  const to = (n: number) => `${base}${base.includes("?") ? "&" : "?"}page=${n}${anchor ? `#${anchor}` : ""}`;
  return (
    <nav aria-label={t("surveyDesk.pages")} className="flex flex-wrap gap-2">
      {page > 1 ? (
        <Button asChild size="sm" variant="secondary">
          <Link href={to(page - 1)}>{t("surveyDesk.newer")}</Link>
        </Button>
      ) : null}
      {notShown > 0 ? (
        <Button asChild size="sm" variant="secondary">
          <Link href={to(page + 1)}>{t("surveyDesk.older", { n: notShown })}</Link>
        </Button>
      ) : null}
    </nav>
  );
}
