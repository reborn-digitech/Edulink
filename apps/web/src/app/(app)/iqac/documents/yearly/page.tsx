import type { Metadata } from "next";
import { aqarQuerySchema, type AqarView } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { yearlyReport } from "@/lib/aqar-part-a";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { RuleRefusal } from "@/lib/rule-refusal";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { TextField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { PageHeader } from "@/components/ui/page-header";
import { ModuleOff } from "@/components/module-off";
import { AqarPartACards, AqarPolicyCard, AqarQuestionCards } from "@/components/iqac/aqar-part-a";
import { DeskNav } from "@/components/iqac/parts";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.aqarTitle"), robots: { index: false, follow: false } };
}

/**
 * THE YEARLY REPORT TO NAAC, a year at a time (24 December 2026): what the college types for it, in the order of NAAC's own
 * form, beside what the records count. The report itself is made on the filings page. The principal reads.
 */
export default async function YearlyReportPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale, { year: asked }] = await Promise.all([getT(), getLocale(), searchParams]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.aqarTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  const query = aqarQuerySchema.safeParse({ year: asked || undefined });
  let view: AqarView;
  let refusal: string | undefined;
  try {
    view = await yearlyReport(ctx, query.success ? query.data.year : undefined);
  } catch (error) {
    if (!(error instanceof RuleRefusal)) throw error;
    refusal = t(error.key);
    view = await yearlyReport(ctx);
  }
  if (!query.success) refusal = t("iqac.countedYearRange", { last: view.year + 1 });
  const props = { t, locale, view };
  return (
    <div className="space-y-5">
      <PageHeader title={t("iqac.aqarTitle")} description={t(ctx.role === "PRINCIPAL" ? "iqac.aqarIntroReader" : "iqac.aqarIntro")} />
      <DeskNav t={t} here="/iqac/documents" />
      <Card>
        <CardBody className="space-y-3 pt-5">
          <form method="get" className="grid gap-3 sm:grid-cols-4 sm:items-start">
            <TextField name="year" type="number" min={2000} max={2100} required label={t("iqac.yearField")} hint={t("iqac.yearHint")} defaultValue={refusal ? asked : view.year} error={refusal} />
            <Button type="submit" variant="secondary" className={BESIDE_BOX}>{t("councilFilings.showButton")}</Button>
          </form>
          <p className="text-sm font-medium tabular-nums">{t("iqac.aqarYearLine", { year: `${view.year}-${String((view.year + 1) % 100).padStart(2, "0")}` })}</p>
          {view.locked ? <p className="text-sm">{t(view.locked === "SIGNED_OFF" ? "iqac.aqarLockedSigned" : ctx.role === "PRINCIPAL" ? "iqac.aqarLockedYours" : "iqac.aqarLockedWaiting")}</p> : null}
          <p className="text-sm text-fg-muted">{t("iqac.aqarPaperEnglish")}</p>
        </CardBody>
      </Card>
      <AqarPartACards {...props} />
      <AqarPolicyCard {...props} />
      <AqarQuestionCards {...props} />
    </div>
  );
}
