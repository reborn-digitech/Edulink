import type { Metadata } from "next";
import Link from "next/link";
import { SURVEY_KINDS } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { listSurveys } from "@/lib/iqac";
import { getLocale, getT } from "@/lib/i18n/server";
import { feedbackPlan } from "@/lib/iqac-surveys";
import { schoolZone } from "@/lib/school-zone";
import { todayKey } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { DeskNav, IqacFlash, day, keyed } from "@/components/iqac/parts";
import { CourseOptions, NOTICE_HOURS, Pages, TermFeedbackCard, TermPicker, toldWords } from "@/components/iqac/survey-desk";
import { closeSurveyAction, createSurveyAction } from "../actions";
import { removeSurveyAction } from "./actions";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.surveysTitle"), robots: { index: false, follow: false } };
}

/**
 * The surveys (module IQAC, 4 Oct 2026): open one of NAAC's kinds, see its
 * responses count, close it, read its aggregates. Course feedback is on one
 * offering of the academics module and goes to the students registered on it;
 * a whole term's is opened at once by department (29 Dec 2026).
 */
export default async function SurveysPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; page?: string; term?: string }> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const tt = keyed(t);
  const { ok, error, page: asked, term } = await searchParams;
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number(asked)) || 1));
  const kind = await institutionKindOf(ctx.schoolId);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.surveysTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(kind)} />
      </div>
    );
  }
  const [s, zone] = await Promise.all([listSurveys(ctx, page), schoolZone(ctx.schoolId)]);
  const plan = s.canEdit ? await feedbackPlan(ctx, term) : null;
  const today = todayKey(zone);
  const back = "/iqac/surveys";
  return (
    <div className="space-y-5">
      <PageHeader title={t("iqac.surveysTitle")} description={t("iqac.surveysIntro")} />
      <DeskNav t={t} here={back} />
      <IqacFlash ok={ok} error={error} />
      {plan ? <TermPicker t={t} plan={plan} /> : null}
      {plan ? <TermFeedbackCard t={t} plan={plan} today={today} /> : null}
      {plan ? (
        <Card>
          <CardHeader title={t("iqac.newSurveyTitle")} description={t("surveyDesk.tellIntro", NOTICE_HOURS)} />
          <CardBody>
            <ActionForm action={createSurveyAction} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="back" value={back} />
              <SelectField name="kind" label={t("iqac.surveyKindField")} defaultValue="SSS">
                {SURVEY_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {tt("iqac.surveyKind." + k)}
                  </option>
                ))}
              </SelectField>
              <TextField name="title" required minLength={3} maxLength={200} label={t("iqac.titleField")} />
              <DateField name="opensOn" required label={t("iqac.opensField")} defaultValue={today} />
              <DateField name="closesOn" required label={t("iqac.closesField")} />
              <SelectField name="offeringId" label={t("iqac.offeringField")} hint={plan.term ? t("surveyDesk.offeringHint", { term: plan.term.name }) : undefined} defaultValue="" className="sm:col-span-2">
                <option value="">{t("iqac.offeringNone")}</option>
                <CourseOptions plan={plan} />
              </SelectField>
              <div className="sm:col-span-2">
                <Button type="submit">{t("iqac.createButton")}</Button>
              </div>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
      {s.items.length === 0 ? (
        <EmptyState title={t("iqac.noSurveys")} />
      ) : (
        <div id="survey-list" className="scroll-mt-24 space-y-3">
          {s.items.map((x) => (
            <Card key={x.id}>
              <CardHeader
                title={x.title}
                description={[tt("iqac.surveyKind." + x.kind), " · ", day(x.opensOn, locale), " – ", day(x.closesOn, locale), " · ", t(x.responses === 1 ? "iqac.responsesLineOne" : "iqac.responsesLine", { n: x.responses }), " · ", (x.anonymous ? t("iqac.anonymous") : t("iqac.named"))].join("")}
                action={<Badge tone={x.status === "OPEN" ? "ok" : "neutral"}>{tt("iqac.surveyStatus." + x.status)}</Badge>}
              />
              <CardBody className="flex flex-wrap gap-2">
                {x.leftOut ? <p className="basis-full text-sm">{t(x.status === "CLOSED" ? "iqac.leftOutClosed" : "iqac.leftOutOpen", { n: x.leftOut })}</p> : null}
                {toldWords(t, x, zone, locale) ? <p className="basis-full text-sm text-fg-muted">{toldWords(t, x, zone, locale)}</p> : null}
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/iqac/surveys/${x.id}`}>{t("iqac.resultsButton")}</Link>
                </Button>
                {s.canEdit && x.status !== "CLOSED" ? (
                  <Button asChild size="sm" variant="ghost">
                    <Link href={`/iqac/surveys/${x.id}#correct`}>{t("surveyDesk.changeOpen")}</Link>
                  </Button>
                ) : null}
                {s.canEdit && x.responses === 0 && !x.leftOut ? (
                  <ActionForm action={removeSurveyAction}>
                    <input type="hidden" name="surveyId" value={x.id} />
                    <ConfirmSubmit size="sm" variant="ghost" confirm={t("surveyDesk.removeAsk", { title: x.title })}>
                      {t("surveyDesk.remove")}
                    </ConfirmSubmit>
                  </ActionForm>
                ) : null}
                {s.canEdit && x.status !== "CLOSED" ? (
                  <ActionForm action={closeSurveyAction}>
                    <input type="hidden" name="back" value={back} />
                    <input type="hidden" name="surveyId" value={x.id} />
                    <ConfirmSubmit size="sm" variant="ghost" confirm={t("surveyDesk.closeAsk", { title: x.title })}>
                      {t("iqac.closeButton")}
                    </ConfirmSubmit>
                  </ActionForm>
                ) : null}
              </CardBody>
            </Card>
          ))}
          <Pages t={t} base={term ? `${back}?term=${encodeURIComponent(term)}` : back} page={page} notShown={s.notShown} anchor="survey-list" />
        </div>
      )}
    </div>
  );
}
