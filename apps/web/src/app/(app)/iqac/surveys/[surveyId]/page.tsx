import type { Metadata } from "next";
import Link from "next/link";
import { SURVEY_SCALE } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { isModuleOn } from "@/lib/modules";
import { surveyResults } from "@/lib/iqac";
import { paperAnswers } from "@/lib/iqac-surveys";
import { getLocale, getT } from "@/lib/i18n/server";
import { dateKeyInZone } from "@/lib/dates";
import { schoolZone } from "@/lib/school-zone";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckboxField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { ModuleOff } from "@/components/module-off";
import { IqacFlash, day, keyed } from "@/components/iqac/parts";
import { AnswerBoxes, ChangeSurveyCard, PaperAnswersCard, toldWords } from "@/components/iqac/survey-desk";
import { atrAction, surveyLinkAction, transcribeAction } from "../../actions";
import { TableScroll } from "@/components/ui/table-scroll";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.resultsTitle"), robots: { index: false, follow: false } };
}

/**
 * One survey's aggregates (module IQAC, 4 Oct 2026): per question the mean on
 * 0–4 and the count of each answer — never a respondent, and nothing at all
 * below five answers. The desk writes the action-taken report here and types
 * in an employer's or a parent's paper form. A teacher reads their own
 * offering's course feedback, an HOD the department's.
 */
export default async function SurveyResultsPage({ params, searchParams }: { params: Promise<{ surveyId: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL", "FACULTY", "HOD");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const tt = keyed(t);
  const { surveyId } = await params;
  const { ok, error } = await searchParams;
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) return <ModuleOff page module="IQAC" t={t} college />;
  const [r, zone] = await Promise.all([surveyResults(ctx, surveyId), schoolZone(ctx.schoolId)]);
  const desk = ctx.role === "IQAC" || ctx.role === "ADMIN";
  const byPaper = desk && (r.survey.kind === "EMPLOYER" || r.survey.kind === "PARENT") && r.survey.status === "OPEN";
  const papers = byPaper ? await paperAnswers(ctx, surveyId) : [];
  const told = desk ? toldWords(t, r.survey, zone, locale) : null;
  const back = `/iqac/surveys/${surveyId}`;
  return (
    <div className="space-y-5">
      <PageHeader
        title={r.survey.title}
        description={[tt("iqac.surveyKind." + r.survey.kind), " · ", day(r.survey.opensOn, locale), " – ", day(r.survey.closesOn, locale), " · ", t(r.survey.responses === 1 ? "iqac.responsesLineOne" : "iqac.responsesLine", { n: r.survey.responses })].join("")}
        actions={
          desk || ctx.role === "PRINCIPAL" ? (
            <Button asChild variant="secondary">
              <Link href="/iqac/surveys">{t("iqac.surveysTitle")}</Link>
            </Button>
          ) : (
            <Button asChild variant="secondary">
              <Link href={ctx.role === "HOD" ? "/hod/feedback" : "/faculty/feedback"}>{t(ctx.role === "HOD" ? "surveyDesk.feedbackHead" : "surveyDesk.feedbackOwn")}</Link>
            </Button>
          )
        }
      />
      <IqacFlash ok={ok} error={error} />
      <Card>
        <CardHeader title={t("iqac.resultsTitle")} description={r.overall !== null ? t("iqac.overallLine", { mean: r.overall.toFixed(2) }) : undefined} />
        <CardBody className="space-y-3">
          {r.survey.leftOut ? <p className="text-sm">{t(r.survey.status === "CLOSED" ? "iqac.leftOutClosed" : "iqac.leftOutOpen", { n: r.survey.leftOut })}</p> : null}
          {r.suppressed ? (
            <p className="text-sm text-fg-muted">{t(r.survey.status === "CLOSED" ? "iqac.suppressed" : "iqac.suppressedOpen")}</p>
          ) : (
            <TableScroll>
              <table className="w-full text-left text-sm">
                <thead className="text-fg-muted">
                  <tr>
                    <th className="py-2 pr-2 font-medium">{t("surveyDesk.colQuestion")}</th>
                    <th className="py-2 pr-2 font-medium">{t("iqac.meanLabel")}</th>
                    {SURVEY_SCALE.map((v) => (
                      <th key={v} className="py-2 pr-2 font-medium">
                        {tt("iqac.scale.s" + v)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {r.questions.map((q) => (
                    <tr key={q.code} className="border-t border-border">
                      <td className="py-2 pr-2">{q.label}</td>
                      <td className="py-2 pr-2 font-semibold">{q.mean?.toFixed(2) ?? "—"}</td>
                      {q.counts.map((n, i) => (
                        <td key={i} className="py-2 pr-2">
                          {n}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </CardBody>
      </Card>
      {told ? <p className="text-sm text-fg-muted">{told}</p> : null}
      {desk && r.survey.status !== "CLOSED" ? <ChangeSurveyCard t={t} survey={r.survey} locale={locale} /> : null}
      <Card>
        <CardHeader title={t("iqac.atrTitle")} description={r.atr?.publishedAt ? t("iqac.atrPublishedOn", { date: day(dateKeyInZone(new Date(r.atr.publishedAt), zone), locale) }) : undefined} />
        <CardBody>
          {desk ? (
            <ActionForm action={atrAction} className="space-y-3">
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="surveyId" value={surveyId} />
              <TextAreaField name="text" required minLength={10} label={t("iqac.atrField")} defaultValue={r.atr?.text ?? ""} />
              <FileField name="file" label={t("iqac.fileField")} accept="application/pdf,image/*" />
              <CheckboxField name="publish" label={t("iqac.atrPublish")} defaultChecked={!!r.atr?.publishedAt} />
              <p className="text-xs text-fg-muted">{t("iqac.atrWebsiteNote")}</p>
              <Button type="submit">{t("iqac.atrSave")}</Button>
            </ActionForm>
          ) : (
            <p className="text-sm">{r.atr ? r.atr.text : t("iqac.noneYet")}</p>
          )}
        </CardBody>
      </Card>
      {byPaper ? (
        <Card>
          <CardBody className="pt-5">
            <ActionForm action={surveyLinkAction}>
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="surveyId" value={surveyId} />
              <Button type="submit" variant="secondary">{t("iqac.linkMake")}</Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
      {byPaper ? <PaperAnswersCard t={t} surveyId={surveyId} papers={papers} questions={r.questions} /> : null}
      {byPaper ? (
        <Card>
          <CardHeader title={t("iqac.transcribeTitle")} />
          <CardBody>
            <ActionForm action={transcribeAction} className="space-y-3">
              <input type="hidden" name="back" value={back} />
              <input type="hidden" name="surveyId" value={surveyId} />
              <TextField name="source" required minLength={2} label={t("iqac.transcribeSource")} />
              <AnswerBoxes t={t} questions={r.questions} />
              <Button type="submit">{t("iqac.transcribeButton")}</Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
