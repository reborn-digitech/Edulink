import type { Metadata } from "next";
import { requireRole } from "@/lib/tenancy";
import { benchmarkStatus } from "@/lib/iqac-benchmarks";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { listCycles } from "@/lib/iqac";
import { listFilings, pointsPerFiling } from "@/lib/iqac-filings";
import { schoolZone } from "@/lib/school-zone";
import { todayKey } from "@/lib/dates";
import { councilOverview } from "@/lib/council-filings";
import { getLocale, getT } from "@/lib/i18n/server";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ModuleOff } from "@/components/module-off";
import { DeskNav, IqacFlash, NotAScore } from "@/components/iqac/parts";
import { CouncilsNotBuilt, FilingCards } from "@/components/iqac/filing-cards";
import { RecordsDiffer } from "@/components/iqac/records-differ";
import { FilingList } from "@/components/iqac/filing-list";
import { GenerateFilingCard } from "@/components/iqac/generate-filing";
import { TeachersCounted } from "@/components/iqac/teachers-counted";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.documentsTitle"), robots: { index: false, follow: false } };
}

/**
 * The filings (module IQAC, 4 Oct 2026): generate any of the seven from the
 * live records, download it, send a NAAC document to the principal, and mark
 * it filed on the portal. Each row shows its fingerprint (the SHA-256 of what
 * the file is made from) and the headline figures it printed.
 *
 * BY STREAM (5 Oct 2026): a card per filing, those the college's streams
 * bring first and open, the others greyed with the streams that would bring
 * them; the councils' returns (PCI, BCI, NCTE, NBA) link to their figures and
 * worksheet; the councils not built yet (NMC, DCI, INC, COA, ICAR) are said
 * so with the preset's sentences. The form offers only the filings that
 * apply, and a department for the NBA SAR.
 */
export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; year?: string }> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const { ok, error, year: countedYear } = await searchParams;
  const kind = await institutionKindOf(ctx.schoolId);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.documentsTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(kind)} />
      </div>
    );
  }
  const [filings, cycles, council, points, zone] = await Promise.all([listFilings(ctx), listCycles(ctx), councilOverview(ctx), pointsPerFiling(ctx.schoolId), schoolZone(ctx.schoolId)]);
  const now = new Date();
  const year = now.getUTCMonth() >= 5 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const back = "/iqac/documents";
  return (
    <div className="space-y-5">
      <PageHeader title={t("iqac.documentsTitle")} description={t("iqac.documentsIntro")} />
      <DeskNav t={t} here={back} />
      <IqacFlash ok={ok} error={error} />
      <NotAScore t={t} benchmarks={await benchmarkStatus(ctx.schoolId)} />
      <FilingCards t={t} council={council} />
      <CouncilsNotBuilt t={t} council={council} />
      <Card data-testid="compare-link">
        <CardHeader title={t("sideBySide.title")} description={t("sideBySide.linkText")} />
        <CardBody>
          <Button asChild size="sm" variant="secondary">
            <Link href="/iqac/documents/compare">{t("sideBySide.open")}</Link>
          </Button>
        </CardBody>
      </Card>
      <TeachersCounted ctx={ctx} t={t} locale={locale} back={back} asked={countedYear} />
      <RecordsDiffer t={t} lines={filings.recordsDiffer} />
      {filings.canGenerate ? <GenerateFilingCard t={t} locale={locale} council={council} cycles={cycles.items} year={year} back={back} /> : null}
      <FilingList t={t} locale={locale} filings={filings} council={council} points={points} today={todayKey(zone)} zone={zone} back={back} signs={ctx.role === "PRINCIPAL"} />
    </div>
  );
}
