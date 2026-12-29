import type { Metadata } from "next";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { getT } from "@/lib/i18n/server";
import { ANALYSIS_READERS } from "@/lib/exam-analysis-access";
import { analysisCsv } from "@/lib/exam-result-groups";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CellOff } from "@/components/exam-cell/parts";
import { fieldClass } from "@/components/ui/field-class";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("examCell.analysisFileTitle"), robots: { index: false, follow: false } };
}

/** The analysis of a term, or the rank lists, as a CSV cut once per visit (and logged), shown to copy and offered to save. */
export default async function AnalysisExportPage({ searchParams }: { searchParams: Promise<{ term?: string; kind?: string; programme?: string }> }) {
  const ctx = await requireRole(...ANALYSIS_READERS);
  const [t, on, kind] = await Promise.all([getT(), isModuleOn(ctx.schoolId, "EXAMS"), institutionKindOf(ctx.schoolId)]);
  if (!on) return <CellOff t={t} college={isCollegeKind(kind)} />;
  const { term, kind: which, programme } = await searchParams;
  const ranks = which === "ranks";
  const file = await analysisCsv(ctx, { termId: term, file: ranks ? "RANKS" : "GROUPS", programmeId: programme });
  const back = new URLSearchParams({ ...(term ? { term } : {}), ...(programme ? { programme } : {}) }).toString();
  return (
    <div className="space-y-5">
      <PageHeader title={t("examCell.analysisFileTitle")} back={{ href: `/exam-cell/analytics${back ? `?${back}` : ""}`, label: t("examCell.analyticsTitle") }} />
      <Card>
        <CardHeader title={t(ranks ? "examCell.exportRanks" : "examCell.exportAnalysis")} description={t(ranks ? "examCell.exportRanksHint" : "examCell.exportAnalysisHint")} action={<Button asChild variant="secondary"><a href={`data:text/csv;charset=utf-8,${encodeURIComponent(file.csv)}`} download={file.name}>{t("examCell.download")}</a></Button>} />
        <CardBody>
          <textarea readOnly value={file.csv} aria-label={t("examCell.analysisFileTitle")} className={fieldClass("h-80 font-mono text-xs")} />
        </CardBody>
      </Card>
    </div>
  );
}
