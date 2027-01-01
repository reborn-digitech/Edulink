import type { Metadata } from "next";
import { annualReportQuerySchema } from "@edulink/contracts";
import { PartForm, PlanTabs, YearForm } from "@/components/iqac/quality-plan";
import { day, DeskNav } from "@/components/iqac/parts";
import { ModuleOff } from "@/components/module-off";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DateField, TextAreaField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { annualReport } from "@/lib/annual-report";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { yearLabel } from "@/lib/iqac-filings";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";
import { closeAnnualReportAction, saveAnnualReportAction } from "../actions";

const LINK = "inline-flex min-h-11 items-center text-accent-strong underline underline-offset-4";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("qualityPlan.annualTitle"), robots: { index: false, follow: false } };
}

/** The annual report of a year: the day the departments' parts are asked for, which are in, and the year's figures from the records, joined in one paper (29 December 2026). */
export default async function AnnualReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale, sp] = await Promise.all([getT(), getLocale(), searchParams]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("qualityPlan.annualTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  const asked = annualReportQuerySchema.safeParse({ year: sp.year || undefined });
  const d = await annualReport(ctx, asked.success ? asked.data : {});
  const sent = d.parts.filter((p) => p.sentOn).length;
  return (
    <div className="space-y-5">
      <PageHeader title={t("qualityPlan.annualTitle")} description={t("qualityPlan.annualIntro")} back={{ href: "/iqac", label: t("peerVisit.backIqac") }} />
      <DeskNav t={t} here="/iqac/plan" />
      <PlanTabs t={t} here="/iqac/plan/annual" />
      <Card data-testid="annual-college">
        <CardHeader title={t("qualityPlan.annualOf", { year: yearLabel(d.year) })} />
        <CardBody className="space-y-4 text-sm">
          <YearForm t={t} action="/iqac/plan/annual" year={d.year} years={d.years.map((y) => ({ value: y, label: yearLabel(y) }))} label={t("qualityPlan.whichYear")} />
          {d.closedOn ? <p><Badge tone="ok">{t("qualityPlan.closedOnLine", { date: day(d.closedOn, locale) })}</Badge></p> : null}
          {d.canWrite && !d.closedOn ? (
            <ActionForm key={d.version} action={saveAnnualReportAction} className="space-y-4">
              <input type="hidden" name="year" value={d.year} />
              <input type="hidden" name="version" value={d.version} />
              <DateField name="partsDueOn" label={t("qualityPlan.fieldPartsDue")} hint={t("qualityPlan.fieldPartsDueHint")} defaultValue={d.partsDueOn ?? ""} />
              <TextAreaField name="foreword" label={t("qualityPlan.foreword")} rows={6} maxLength={8000} defaultValue={d.foreword} />
              <Button type="submit" size="sm">{t("qualityPlan.save")}</Button>
            </ActionForm>
          ) : (
            <>
              <p>{d.partsDueOn ? t("qualityPlan.partsDueLine", { date: day(d.partsDueOn, locale) }) : t("qualityPlan.partsNotAsked")}</p>
              {d.foreword ? <div><h3 className="font-semibold text-fg">{t("qualityPlan.foreword")}</h3><p className="whitespace-pre-line break-words">{d.foreword}</p></div> : null}
            </>
          )}
          {d.canWrite && (d.partsDueOn || d.foreword || d.closedOn) ? (
            <ActionForm action={closeAnnualReportAction} className="space-y-1">
              <input type="hidden" name="year" value={d.year} />
              <input type="hidden" name="closed" value={d.closedOn ? "" : "1"} />
              <Button type="submit" size="sm" variant="secondary">{t(d.closedOn ? "qualityPlan.openAnnual" : "qualityPlan.closeReport")}</Button>
              <p className="text-fg-muted">{t("qualityPlan.closeReportHint")}</p>
            </ActionForm>
          ) : null}
          <a className={LINK} href={`/api/v1/iqac/annual-report/export?year=${d.year}`}>{t("qualityPlan.print")}</a>
        </CardBody>
      </Card>
      <Card data-testid="annual-parts">
        <CardHeader title={t("qualityPlan.partsTitle")} description={d.parts.length ? t("qualityPlan.partsSent", { sent, all: d.parts.length }) : t("qualityPlan.partsNoDepartments")} />
        <CardBody>
          <ul className="divide-y divide-border text-sm">
            {d.parts.map((p) => (
              <li key={p.departmentId} className="space-y-2 py-3 first:pt-0" data-testid="annual-part">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{p.departmentName}</span>
                  {p.sentOn ? <Badge tone="ok">{t("qualityPlan.partSentOnLine", { date: day(p.sentOn, locale) })}</Badge> : <Badge tone="warn">{t(p.started ? "qualityPlan.partStarted" : "qualityPlan.partWaiting")}</Badge>}
                </p>
                <p className="text-fg-muted">{p.headName ? t("qualityPlan.headLine", { name: p.headName }) : t(d.canWrite ? "qualityPlan.noHeadDesk" : "qualityPlan.noHead")}</p>
                {p.canWrite ? (
                  <details><summary className="min-h-11 cursor-pointer py-2.5 text-accent-strong underline underline-offset-4">{t("qualityPlan.writePart")}<span className="sr-only">{`: ${p.departmentName}`}</span></summary><PartForm key={p.version} t={t} p={p} year={d.year} /></details>
                ) : p.sentOn ? (
                  <details><summary className="min-h-11 cursor-pointer py-2.5 text-accent-strong underline underline-offset-4">{t("qualityPlan.readPart")}<span className="sr-only">{`: ${p.departmentName}`}</span></summary><p className="whitespace-pre-line break-words">{p.text}</p></details>
                ) : null}
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
      <Card data-testid="annual-figures">
        <CardHeader title={t("qualityPlan.figuresTitle")} description={t("qualityPlan.figuresBody")} />
        <CardBody className="space-y-5 text-sm">
          {d.figures.map((f) => (
            <section key={f.heading} className="space-y-2">
              <h3 className="font-semibold text-fg">{f.heading}</h3>
              {f.rows.length ? <dl className="divide-y divide-border">{f.rows.map((r, i) => <div key={`${r.label}:${i}`} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-1.5"><dt className="min-w-0 break-words text-fg-muted">{r.label}</dt><dd className="break-words">{r.value}</dd></div>)}</dl> : null}
              {f.notes.map((n) => <p key={n} className="text-fg-muted">{n}</p>)}
            </section>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}
