import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { CollegeFilingKind, CouncilView } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { AccessError } from "@/lib/access-error";
import { RuleRefusal } from "@/lib/rule-refusal";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { councilView } from "@/lib/council-filings";
import { getLocale, getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { DeskNav, IqacFlash, keyed } from "@/components/iqac/parts";
import { CouncilWorksheet } from "@/components/iqac/council-worksheet";
import { NbaInsightsSection, NirfInsightsSection } from "@/components/iqac/insights";
import { nbaInsights, nirfInsights } from "@/lib/iqac-insights";
import { schoolZone } from "@/lib/school-zone";
import { FormerNote, NbaReportPage, nbaCourses } from "@/components/iqac/nba-report-page";

const KINDS: Record<string, CollegeFilingKind> = { pci: "PCI_INSPECTION", bci: "BCI_RETURN", ncte: "NCTE_RETURN", nba: "NBA_SAR" };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.documentsTitle"), robots: { index: false, follow: false } };
}

/**
 * A council's return before it is generated (5 Oct 2026): the PCI inspection
 * data, the BCI and NCTE returns, an engineering department's NBA SAR — the
 * figures the rows give now and the worksheet the office or the department
 * fills. A return the college's streams do not bring says so.
 */
export default async function CouncilPage({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<{ ok?: string; error?: string; year?: string; departmentId?: string; programmeId?: string }> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [{ kind: slug }, query, t, locale] = await Promise.all([params, searchParams, getT(), getLocale()]);
  // NIRF (5 Oct 2026): not a council's worksheet but the same desk's insights — its published formulas from the
  // rows, the platform's rank-band estimate and what moves each sub-parameter.
  if (slug === "nirf") return NirfPage({ ctx, t, query });
  const kind = KINDS[slug];
  if (!kind) notFound();
  const tt = keyed(t);
  const title = tt("iqac.filingKind." + kind);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={title} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  // The Board's present format (24 Dec 2026): by course, once it is open to the college. A department named without a course is a former report's.
  const present = kind === "NBA_SAR" ? await nbaCourses(ctx) : null;
  const former = !query.programmeId && Boolean(query.departmentId);
  if (present && !former) {
    return (
      <div className="space-y-5">
        <PageHeader title={title} description={t("nbaReport.page.coursesIntro")} />
        <DeskNav t={t} here="/iqac/documents" />
        <IqacFlash ok={query.ok} error={query.error} />
        <Button asChild size="sm" variant="ghost">
          <Link href="/iqac/documents">{t("councilFilings.backToDocuments")}</Link>
        </Button>
        {await NbaReportPage({ ctx, t, locale, here: "/iqac/documents/nba", simulator: "/iqac/simulator?kind=nba", asked: query, of: present })}
      </div>
    );
  }
  // No year asked: the latest with a report, else the filing default (councilView, A3-journeys-34).
  const year = Number(query.year) >= 2000 && Number(query.year) <= 2100 ? Number(query.year) : undefined;
  let view: CouncilView | null = null;
  let insights: Awaited<ReturnType<typeof nbaInsights>> | null = null;
  let refusal: string | null = null;
  try {
    // With a programme named, the SAR's insights are that programme's and the worksheet its department's, of the same year.
    if (kind === "NBA_SAR" && query.programmeId) insights = await nbaInsights(ctx, { year, programmeId: query.programmeId });
    view = await councilView(ctx, kind, { year: insights?.year ?? year, departmentId: insights?.departmentId ?? (query.departmentId || undefined) });
    // The SAR's actionable insights (5 Oct 2026), for the same department and year.
    // Beside a former worksheet the advice, a present course's by then, would be of another report.
    if (kind === "NBA_SAR" && !insights && !present) insights = await nbaInsights(ctx, { year: view.year, departmentId: view.departmentId ?? undefined });
  } catch (error) {
    if (!(error instanceof AccessError) && !(error instanceof RuleRefusal)) throw error;
    refusal = t(error.key, error.vars);
  }
  const here = `/iqac/documents/${slug}`;
  const of = view ? `${view.departmentId ? `&departmentId=${view.departmentId}` : ""}${insights?.programmeId ? `&programmeId=${insights.programmeId}` : ""}` : "";
  const back = view ? `${here}?year=${view.year}${of}` : here;
  return (
    <div className="space-y-5">
      <PageHeader title={title} description={tt("councilFilings.what." + kind)} />
      <DeskNav t={t} here="/iqac/documents" />
      <IqacFlash ok={query.ok} error={query.error} />
      <Button asChild size="sm" variant="ghost">
        <Link href="/iqac/documents">{t("councilFilings.backToDocuments")}</Link>
      </Button>
      {present || (kind === "NBA_SAR" && view) ? <FormerNote t={t} here={present ? "/iqac/documents/nba" : null} /> : null}
      {refusal || !view ? (
        <EmptyState
          title={refusal ?? t("councilFilings.refuseNotApplicable")}
          action={
            <Button asChild size="sm" variant="secondary">
              <Link href="/iqac/documents">{t("councilFilings.backToDocuments")}</Link>
            </Button>
          }
        />
      ) : (
        <>
          <Card>
            <CardBody className="pt-5">
              <form method="get" action={here} className="grid gap-3 sm:grid-cols-4 sm:items-start">
                <TextField name="year" type="number" min={2000} max={2100} label={t("iqac.yearField")} hint={t("iqac.yearHint")} defaultValue={view.year} />
                {kind === "NBA_SAR" ? (
                  <SelectField name="departmentId" label={t("councilFilings.departmentField")} defaultValue={view.departmentId ?? ""}>
                    {view.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} · {d.name}
                      </option>
                    ))}
                  </SelectField>
                ) : null}
                <Button type="submit" variant="secondary" className={BESIDE_BOX}>
                  {t("councilFilings.showButton")}
                </Button>
              </form>
            </CardBody>
          </Card>
          {insights ? <NbaInsightsSection t={t} insights={insights} role={ctx.role} locale={locale} zone={await schoolZone(ctx.schoolId)} simulatorHref={`/iqac/simulator?kind=nba&year=${view.year}${of}`} /> : null}
          <CouncilWorksheet t={t} locale={locale} zone={await schoolZone(ctx.schoolId)} view={view} back={back} />
        </>
      )}
    </div>
  );
}

/** /iqac/documents/nirf: NIRF's actionable insights (404 with its sentence where NIRF is not filed). */
async function NirfPage({ ctx, t, query }: { ctx: Awaited<ReturnType<typeof requireRole>>; t: Awaited<ReturnType<typeof getT>>; query: { ok?: string; error?: string } }) {
  const title = t("insights.nirfTitle");
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={title} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  let insights: Awaited<ReturnType<typeof nirfInsights>> | null = null;
  let refusal: string | null = null;
  try {
    insights = await nirfInsights(ctx);
  } catch (error) {
    if (!(error instanceof AccessError) && !(error instanceof RuleRefusal)) throw error;
    refusal = t(error.key);
  }
  return (
    <div className="space-y-5">
      <PageHeader title={title} description={!insights ? undefined : t(insights.basis?.noEstimate ? "insights.nirfRecordsIntro" : "insights.intro")} />
      <DeskNav t={t} here="/iqac/documents" />
      <IqacFlash ok={query.ok} error={query.error} />
      <Button asChild size="sm" variant="ghost">
        <Link href="/iqac/documents">{t("councilFilings.backToDocuments")}</Link>
      </Button>
      {insights ? (
        <NirfInsightsSection t={t} insights={insights} role={ctx.role} />
      ) : (
        <EmptyState
          title={refusal ?? t("councilFilings.refuseNotApplicable")}
          action={
            <Button asChild size="sm" variant="secondary">
              <Link href="/iqac/documents">{t("councilFilings.backToDocuments")}</Link>
            </Button>
          }
        />
      )}
    </div>
  );
}
