import { QUALITY_REVIEW_KIND } from "@edulink/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/tenancy";
import { benchmarksView } from "@/lib/iqac-benchmarks";
import { BenchmarkListCard } from "@/components/iqac/benchmark-status";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { listCycles, predictorFor } from "@/lib/iqac";
import { getLocale, getT } from "@/lib/i18n/server";
import { db } from "@/lib/db";
import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { day, DeskNav, IqacFlash, NotAScore } from "@/components/iqac/parts";
import { NaacInsightsSection } from "@/components/iqac/insights";
import { PredictorCycleCard } from "@/components/iqac/predictor-cycle";
import { CycleSettingsCard } from "@/components/iqac/cycle-settings";
import { CriterionCard, type EvidenceOption } from "@/components/iqac/predictor-criteria";
import { YearlyQuestionsCard } from "@/components/iqac/yearly-questions";
import { EnteredFigures } from "@/components/iqac/entered-figures";
import { EnteredOptions } from "@/components/iqac/entered-options";
import { OpenHashTarget } from "@/components/ui/open-hash-target";
import { naacInsights } from "@/lib/iqac-insights";
import { schoolZone } from "@/lib/school-zone";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.predictorTitle"), robots: { index: false, follow: false } };
}

/**
 * The NAAC predictor (module IQAC, 4 Oct 2026): criteria → key indicators →
 * metrics, each quantitative one with its value, its score, the facts it was
 * counted from and why it reads what it reads; each qualitative one with the
 * coordinator's score, the note and the evidence, and a form to score it.
 * The figures the platform does not hold are entered below with their
 * document. Read by the office and the principal; written by the IQAC.
 */
export default async function PredictorPage({ searchParams }: { searchParams: Promise<{ cycle?: string; ok?: string; error?: string }> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const { cycle: cycleParam, ok, error } = await searchParams;
  const kind = await institutionKindOf(ctx.schoolId);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.predictorTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(kind)} />
      </div>
    );
  }
  const cycles = await listCycles(ctx);
  const cycleId = cycleParam && cycles.items.some((c) => c.id === cycleParam) ? cycleParam : cycles.items[0]?.id;
  if (!cycleId) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.predictorTitle")} description={t("iqac.predictorIntro")} />
        <DeskNav t={t} here="/iqac/predictor" />
        <EmptyState title={t("iqac.noCycleTitle")} description={t("iqac.noCycleBody")} action={<Button asChild><Link href="/iqac">{t("iqac.openDesk")}</Link></Button>} />
      </div>
    );
  }
  const p = await predictorFor(ctx, cycleId);
  // At a college NAAC grades by a manual of its own there is no score, so no way to raise one, and the list to sign is NIRF's bands alone.
  const [insights, benchmarks] = await Promise.all([p.cycle.ownManual ? null : naacInsights(ctx, { cycleId }), benchmarksView(ctx)]);
  const back = `/iqac/predictor?cycle=${cycleId}`;
  const settings = <CycleSettingsCard t={t} locale={locale} cycle={p.cycle} cycles={cycles.items} canWrite={cycles.canEdit} back={back} />;
  // Records the coordinator may cite as evidence: the registers' latest rows.
  const [research, activities, meetings] = p.canEdit
    ? await Promise.all([
        db.researchItem.findMany({ where: { schoolId: ctx.schoolId, retractedOn: null }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, title: true } }),
        db.activity.findMany({ where: { schoolId: ctx.schoolId, kind: { not: QUALITY_REVIEW_KIND } }, orderBy: { at: "desc" }, take: 30, select: { id: true, title: true, at: true } }),
        db.committeeMeeting.findMany({ where: { schoolId: ctx.schoolId, state: null }, orderBy: { at: "desc" }, take: 30, select: { id: true, at: true, committee: { select: { name: true } } } }),
      ])
    : [[], [], []];
  const rows: EvidenceOption[] = [...research.map((r) => ({ v: `ResearchItem:${r.id}`, l: r.title })), ...activities.map((a) => ({ v: `Activity:${a.id}`, l: `${a.title} (${day(a.at, locale)})` })), ...meetings.map((m) => ({ v: `CommitteeMeeting:${m.id}`, l: `${m.committee.name} (${day(m.at, locale)})` }))];
  return (
    <div className="space-y-5">
      <PageHeader title={t("iqac.predictorTitle")} description={t("iqac.predictorIntro")} />
      <DeskNav t={t} here="/iqac/predictor" />
      <IqacFlash ok={ok} error={error} />
      <NotAScore t={t} benchmarks={p.cycle.ownManual ? null : benchmarks} />
      {/* The list the figures are measured against, and the IQAC coordinator's signature (G4-15). */}
      <BenchmarkListCard t={t} view={benchmarks} back={back} nirfOnly={Boolean(p.cycle.ownManual)} />
      <PredictorCycleCard t={t} locale={locale} predictor={p} back={back} />
      {/* A closed cycle says so at once, with the way to open it again; an open one's dates and closing stand at the end. */}
      {p.cycle.status === "OPEN" ? null : settings}

      {/* Actionable insights (5 Oct 2026): the way to the next band, ranked, each with where the change is made. */}
      {insights ? <NaacInsightsSection t={t} insights={insights} role={ctx.role} locale={locale} zone={await schoolZone(ctx.schoolId)} back={back} canRecompute={p.canEdit} simulatorHref={`/iqac/simulator?cycle=${cycleId}`} /> : null}

      {p.records ? (
        <Card data-testid="own-manual-records">
          <CardHeader title={t("iqac.recordsTitle")} />
          <CardBody>
            <ul className="list-disc pl-5 text-sm">
              {p.records.map((i) => (
                <li key={i.key}>
                  {i.label}: {[i.value, i.reason].filter((x) => x !== null).join(" — ") || "—"}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}

      {/* Each criterion folds to its title and score: open, the seven criteria made the page 22,000 px tall at
          390 px (A3-states-4). A link to a metric (#metric-2-6-3) opens its criterion (OpenHashTarget). */}
      <OpenHashTarget />
      {p.criteria.map((c) => (
        <CriterionCard key={c.code} t={t} criterion={c} cycleId={cycleId} canEdit={p.canEdit} rows={rows} back={back} />
      ))}

      <YearlyQuestionsCard t={t} predictor={p} rows={rows} back={back} />

      <EnteredFigures t={t} predictor={p} back={back} />
      <EnteredOptions t={t} locale={locale} predictor={p} back={back} />
      {p.cycle.status === "OPEN" ? settings : null}
    </div>
  );
}
