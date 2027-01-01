import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SURVEY_SCALE } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { Table } from "@/components/college-office/parts";
import { ModuleOff } from "@/components/module-off";
import { requireUser } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { onAntiRaggingCommittee } from "@/lib/anti-ragging";
import { formatDateKey } from "@/lib/dates";
import { raggingSurveys } from "@/lib/ragging-surveys";
import { getLocale, getT } from "@/lib/i18n/server";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { openRaggingSurveysAction, removeRaggingSurveyAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("raggingSurvey.title"), robots: { index: false, follow: false } };
}

/** THE FIRST-YEARS' SURVEY ON RAGGING (29 December 2026): the office, the principal and whoever sits on the anti-ragging committee open the fortnights and read their totals. lib/ragging-surveys.ts decides. */
export default async function RaggingSurveysPage() {
  const ctx = await requireUser();
  const [t, locale] = [await getT(), await getLocale()];
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  if (ctx.role !== "ADMIN" && ctx.role !== "PRINCIPAL" && !(await onAntiRaggingCommittee(ctx))) notFound();
  if (!(await isModuleOn(ctx.schoolId!, "IQAC"))) return <ModuleOff page module="IQAC" t={t} college />;
  const r = await raggingSurveys(ctx);
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const word = (path: string) => t(path as TranslationKey);
  return (
    <div className="space-y-6">
      <PageHeader title={t("raggingSurvey.title")} description={t("raggingSurvey.intro")} />
      <Card>
        <CardHeader title={t("raggingSurvey.openTitle")} description={t("raggingSurvey.openBody", { count: r.freshers })} />
        <CardBody>
          <ActionForm action={openRaggingSurveysAction} className="grid gap-3 sm:grid-cols-2">
            <DateField name="firstDay" required label={t("raggingSurvey.firstDay")} hint={t("raggingSurvey.firstDayHint")} />
            <TextField name="title" required minLength={3} maxLength={200} label={t("raggingSurvey.titleField")} defaultValue={t("raggingSurvey.titleDefault")} />
            <div className="sm:col-span-2">
              <Button type="submit">{t("raggingSurvey.openButton")}</Button>
            </div>
          </ActionForm>
        </CardBody>
      </Card>
      {r.items.length === 0 ? <EmptyState title={t("raggingSurvey.none")} description={t("raggingSurvey.noneBody")} /> : null}
      {r.total > r.items.length ? <p className="text-sm text-fg-muted">{t("raggingSurvey.shown", { shown: r.items.length, total: r.total })}</p> : null}
      {r.items.map((s) => (
        <Card key={s.id}>
          <CardHeader
            title={t("committeeReports.fromTo", { from: day(s.opensOn), to: day(s.closesOn) })}
            description={[s.title, t("raggingSurvey.answers", { count: s.answers })].join(" · ")}
            action={<Badge tone={s.status === "OPEN" ? "ok" : "neutral"}>{word(`iqac.surveyStatus.${s.status}`)}</Badge>}
          />
          <CardBody className="space-y-3 text-sm">
            {s.questions ? (
              <Table head={[t("raggingSurvey.question"), ...SURVEY_SCALE.map((v) => word(`iqac.scale.s${v}`)), t("iqac.meanLabel")]}>
                {s.questions.map((q) => (
                  <tr key={q.code}>
                    <td className="py-2 pr-3">{q.label}</td>
                    {q.counts.map((n, i) => (
                      <td key={i} className="py-2 pr-3 tabular-nums">
                        {n}
                      </td>
                    ))}
                    <td className="py-2 pr-3 tabular-nums">{q.mean ?? ""}</td>
                  </tr>
                ))}
              </Table>
            ) : s.status === "CLOSED" ? (
              <p>{t(s.answers === 0 ? "raggingSurvey.nobody" : "iqac.suppressed")}</p>
            ) : (
              <p className="text-fg-muted">{t("raggingSurvey.later")}</p>
            )}
            {s.answers === 0 ? (
              <ActionForm action={removeRaggingSurveyAction} className="flex flex-wrap items-center gap-4">
                <input type="hidden" name="surveyId" value={s.id} />
                <label className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" name="rest" className="size-5 accent-[var(--accent)]" />
                  {t("raggingSurvey.rest")}
                </label>
                <ConfirmSubmit size="sm" variant="ghost" confirm={t("raggingSurvey.removeAsk")}>
                  {t("raggingSurvey.remove")}
                </ConfirmSubmit>
              </ActionForm>
            ) : null}
          </CardBody>
        </Card>
      ))}
    </div>
  );
}
