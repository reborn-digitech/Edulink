import type { Metadata } from "next";
import { annualReportQuerySchema } from "@edulink/contracts";
import { ActionFacts, PartForm, YearForm } from "@/components/iqac/quality-plan";
import { day } from "@/components/iqac/parts";
import { ModuleOff } from "@/components/module-off";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { departmentReport } from "@/lib/annual-report";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { yearLabel } from "@/lib/iqac-filings";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("qualityPlan.headTitle"), robots: { index: false, follow: false } };
}

/** A head's own: the department's part of the college's annual report, and the department's goals and audit findings, to read (29 December 2026). */
export default async function DepartmentReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("HOD");
  const [t, locale, sp] = await Promise.all([getT(), getLocale(), searchParams]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("qualityPlan.headTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  const asked = annualReportQuerySchema.safeParse({ year: sp.year || undefined });
  const d = await departmentReport(ctx, asked.success ? asked.data : {});
  return (
    <div className="space-y-5">
      <PageHeader title={t("qualityPlan.headTitle")} description={t("qualityPlan.headIntro")} />
      <Card>
        <CardHeader title={t("qualityPlan.annualOf", { year: yearLabel(d.year) })} description={d.partsDueOn ? t("qualityPlan.partsDueLine", { date: day(d.partsDueOn, locale) }) : t("qualityPlan.partsNotAsked")} />
        <CardBody className="space-y-4 text-sm">
          <YearForm t={t} action="/hod/annual-report" year={d.year} years={d.years.map((y) => ({ value: y, label: yearLabel(y) }))} label={t("qualityPlan.whichYear")} />
          {d.closedOn ? <p><Badge tone="ok">{t("qualityPlan.closedOnLine", { date: day(d.closedOn, locale) })}</Badge></p> : null}
          {d.parts.length === 0 ? <p className="text-fg-muted">{t("qualityPlan.headNoDepartment")}</p> : null}
        </CardBody>
      </Card>
      {d.parts.map((p) => (
        <Card key={p.departmentId} data-testid="my-part">
          <CardHeader title={p.departmentName} />
          <CardBody className="space-y-3 text-sm">
            <p>{p.sentOn ? <Badge tone="ok">{t("qualityPlan.partSentOnLine", { date: day(p.sentOn, locale) })}</Badge> : <Badge tone="warn">{t(p.started ? "qualityPlan.partDraft" : "qualityPlan.partWaiting")}</Badge>}</p>
            {p.canWrite ? <PartForm key={p.version} t={t} p={p} year={d.year} /> : p.text ? <p className="whitespace-pre-line break-words">{p.text}</p> : null}
          </CardBody>
        </Card>
      ))}
      {d.actions.length ? (
        <Card data-testid="department-actions">
          <CardHeader title={t("qualityPlan.headActionsTitle")} description={t("qualityPlan.headActionsBody")} />
          <CardBody>
            <ul className="divide-y divide-border text-sm">{d.actions.map((a) => <li key={a.id} className="py-3 first:pt-0"><ActionFacts t={t} locale={locale} a={a} of /></li>)}</ul>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
