import type { Metadata } from "next";
import Link from "next/link";
import type { CouncilView } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { AccessError } from "@/lib/access-error";
import { RuleRefusal } from "@/lib/rule-refusal";
import { isModuleOn } from "@/lib/modules";
import { councilView, filingsOf } from "@/lib/council-filings";
import { getLocale, getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { IqacFlash } from "@/components/iqac/parts";
import { CouncilWorksheet } from "@/components/iqac/council-worksheet";
import { NbaInsightsSection } from "@/components/iqac/insights";
import { nbaInsights } from "@/lib/iqac-insights";
import { schoolZone } from "@/lib/school-zone";
import { FormerNote, NbaReportPage, nbaCourses } from "@/components/iqac/nba-report-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("councilFilings.hodTitle"), robots: { index: false, follow: false } };
}

/**
 * The HOD's NBA self-assessment report (5 Oct 2026): their own engineering
 * department's SAR for a year — the items computed from the rows, and the
 * qualitative criteria they self-assess and write. The IQAC generates the
 * report and the principal signs it off; a department or a college the SAR
 * is not for is told so.
 */
export default async function HodNbaPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; year?: string; departmentId?: string; programmeId?: string }> }) {
  const ctx = await requireRole("HOD");
  const [query, t, locale] = await Promise.all([searchParams, getT(), getLocale()]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("councilFilings.hodTitle")} />
        <ModuleOff module="IQAC" t={t} college />
      </div>
    );
  }
  // The Board's present format (24 Dec 2026): by course, once it is open to the college. A department named without a course is a former report's.
  const present = await nbaCourses(ctx);
  const former = !query.programmeId && Boolean(query.departmentId);
  if (present && !former) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("councilFilings.hodTitle")} description={t("nbaReport.page.hodCardBody")} />
        <IqacFlash ok={query.ok} error={query.error} />
        {await NbaReportPage({ ctx, t, locale, here: "/hod/nba", simulator: "/hod/nba/simulator", asked: query, of: present })}
      </div>
    );
  }
  // No year asked: the latest with a report, else the filing default (councilView, A3-journeys-34).
  const year = Number(query.year) >= 2000 && Number(query.year) <= 2100 ? Number(query.year) : undefined;
  let view: CouncilView | null = null;
  let insights: Awaited<ReturnType<typeof nbaInsights>> | null = null;
  let refusal: string | null = null;
  if ((await filingsOf(ctx.schoolId)).includes("NBA_SAR")) {
    try {
      // Actionable insights (5 Oct 2026) read the same department and year as the worksheet.
      // A person who heads two departments comes from a visit of either; councilView refuses one they do not head.
      // With a programme named, the insights are that programme's and the worksheet its department's, of the same year.
      insights = query.programmeId ? await nbaInsights(ctx, { year, programmeId: query.programmeId }) : null;
      view = await councilView(ctx, "NBA_SAR", { year: insights?.year ?? year, departmentId: insights?.departmentId ?? (query.departmentId || undefined) });
      // Beside a former worksheet the advice, a present course's by then, would be of another report.
      if (!present) insights ??= await nbaInsights(ctx, { year: view.year, departmentId: view.departmentId ?? undefined });
    } catch (error) {
      if (!(error instanceof AccessError) && !(error instanceof RuleRefusal)) throw error;
      refusal = t(error.key, error.vars);
    }
  }
  const programme = insights?.programmeId ? `&programmeId=${insights.programmeId}` : "";
  return (
    <div className="space-y-5">
      <PageHeader title={t("councilFilings.hodTitle")} description={t("councilFilings.hodIntro")} />
      <IqacFlash ok={query.ok} error={query.error} />
      {present || view ? <FormerNote t={t} here={present ? "/hod/nba" : null} /> : null}
      {!view ? (
        <EmptyState
          title={t("councilFilings.hodNotApplicable")}
          description={refusal ?? t("councilFilings.hodNotApplicableBody")}
          action={
            <Button asChild size="sm" variant="secondary">
              <Link href="/hod">{t("role.hod")}</Link>
            </Button>
          }
        />
      ) : (
        <>
          <Card>
            <CardBody className="pt-5">
              <form method="get" action="/hod/nba" className="grid gap-3 sm:grid-cols-4 sm:items-start">
                {view.departmentId ? <input type="hidden" name="departmentId" value={view.departmentId} /> : null}
                {insights?.programmeId ? <input type="hidden" name="programmeId" value={insights.programmeId} /> : null}
                <TextField name="year" type="number" min={2000} max={2100} label={t("iqac.yearField")} hint={t("iqac.yearHint")} defaultValue={view.year} />
                <Button type="submit" variant="secondary" className={BESIDE_BOX}>
                  {t("councilFilings.showButton")}
                </Button>
              </form>
            </CardBody>
          </Card>
          <p className="text-sm text-fg-muted">{view.departmentName}</p>
          {insights ? <NbaInsightsSection t={t} insights={insights} role={ctx.role} locale={locale} zone={await schoolZone(ctx.schoolId)} simulatorHref={`/hod/nba/simulator?year=${view.year}${programme}`} /> : null}
          <CouncilWorksheet t={t} locale={locale} zone={await schoolZone(ctx.schoolId)} view={view} back={`/hod/nba?year=${view.year}${view.departmentId ? `&departmentId=${view.departmentId}` : ""}${programme}`} />
        </>
      )}
    </div>
  );
}
