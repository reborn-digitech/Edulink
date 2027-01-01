import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/tenancy";
import { benchmarkStatus } from "@/lib/iqac-benchmarks";
import { isModuleOn } from "@/lib/modules";
import { iqacOverview } from "@/lib/iqac";
import { listFilings, pointsPerFiling, subjectsOfFilings } from "@/lib/iqac-filings";
import { getLocale, getT } from "@/lib/i18n/server";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { FiledFacts } from "@/components/iqac/filed-facts";
import { IqacFlash, NotAScore, day } from "@/components/iqac/parts";
import { NaacInsightsSection } from "@/components/iqac/insights";
import { yearsLine } from "@/components/iqac/predictor-cycle";
import { naacInsights } from "@/lib/iqac-insights";
import { dateKeyInZone } from "@/lib/dates";
import { schoolZone } from "@/lib/school-zone";
import { signoffAction } from "../../iqac/actions";
import { ActionForm } from "@/components/ui/action-form";
import { NbaToSign } from "@/components/iqac/nba-to-sign";

/** How many of the returns filed this page shows, the newest first. */
const FILED_SHOWN = 20;
const sessionOf = (year: number) => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.accreditationTitle"), robots: { index: false, follow: false } };
}

/**
 * The principal's accreditation file (module IQAC, 4 Oct 2026): the
 * predictor's reading to look at, and the NAAC documents the IQAC has sent —
 * the SSR, the AQAR, the IIQA — to sign off, or to return with a note, through
 * the head-approval pattern: the decision is an audit row the decision log
 * can read, and the IQAC is told.
 */
export default async function AccreditationPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await requireRole("PRINCIPAL");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const { ok, error } = await searchParams;
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.accreditationTitle")} />
        <ModuleOff module="IQAC" t={t} college />
      </div>
    );
  }
  const [o, filings, points, zone] = await Promise.all([iqacOverview(ctx), listFilings(ctx), pointsPerFiling(ctx.schoolId), schoolZone(ctx.schoolId)]);
  const waiting = filings.items.filter((f) => f.status === "AWAITING_SIGNOFF");
  const filed = filings.items.filter((f) => f.status === "FILED");
  const subjects = await subjectsOfFilings(ctx.schoolId, [...waiting, ...filed.slice(0, FILED_SHOWN)], t);
  const back = "/principal/accreditation";
  return (
    <div className="space-y-5">
      <PageHeader
        title={t("iqac.accreditationTitle")}
        description={t("iqac.accreditationIntro")}
        actions={
          <Button asChild variant="secondary">
            <Link href="/iqac/predictor">{t("iqac.navPredictor")}</Link>
          </Button>
        }
      />
      <IqacFlash ok={ok} error={error} />
      <NotAScore t={t} benchmarks={o.cycle?.ownManual ? null : await benchmarkStatus(ctx.schoolId)} />
      {o.cycle?.ownManual ? <p className="text-sm">{o.cycle.ownManual}</p> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        {o.cycle?.ownManual ? null : <StatTile label={t("iqac.cgpaLabel")} value={o.cycle?.cgpa?.toFixed(2) ?? "—"} hint={o.cycle ? yearsLine(t, o.cycle) : undefined} tone="accent" />}
        {o.cycle?.ownManual ? null : <StatTile label={t("iqac.gradeLabel")} value={o.cycle?.grade ?? "—"} hint={o.nextBand ? t("iqac.nextBandLine", { distance: o.nextBand.distance.toFixed(2), grade: o.nextBand.grade, min: o.nextBand.min.toFixed(2) }) : undefined} />}
        <StatTile label={t("iqac.navGrievances")} value={o.counts.openGrievances} tone={o.counts.overdueGrievances ? "danger" : "neutral"} />
      </div>
      {/* Actionable insights (5 Oct 2026): what moves the college, and who makes each change. */}
      {o.cycle && !o.cycle.ownManual ? <NaacInsightsSection t={t} insights={await naacInsights(ctx, { cycleId: o.cycle.id })} role={ctx.role} locale={locale} zone={zone} back={back} limit={5} /> : null}
      <Card>
        <CardHeader title={t("iqac.signoffTitle")} />
        <CardBody className="space-y-4">
          {waiting.length === 0 ? (
            <EmptyState title={t("iqac.nothingToSign")} />
          ) : (
            waiting.map((f) => (
              <ActionForm key={f.id} action={signoffAction} className="space-y-3 rounded-[var(--radius-md)] border border-border p-3" data-testid={`signoff-${f.id}`}>
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="filingId" value={f.id} />
                <p className="text-sm font-medium">
                  {[t(`iqac.filingKind.${f.kind}` as TranslationKey), subjects.get(f.id), sessionOf(f.year), day(dateKeyInZone(new Date(f.generatedAt), zone), locale)].filter(Boolean).join(" · ")}{" "}
                  <a className="text-accent-strong underline" href={`/api/v1/iqac/filings/${f.id}/file`}>
                    {t("iqac.download")}
                  </a>
                </p>
                {f.programmeId ? <NbaToSign t={t} locale={locale} zone={zone} filing={f} /> : null}
                <TextAreaField name="note" label={t(f.kind === "AQAR" ? "iqac.signNoteField" : "iqac.signNoteFieldPaper")} />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" name="decision" value="SIGN" size="sm">
                    {t("iqac.signButton")}
                  </Button>
                  <Button type="submit" name="decision" value="RETURN" size="sm" variant="secondary">
                    {t("iqac.returnButton")}
                  </Button>
                </div>
              </ActionForm>
            ))
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("iqac.filedReturnsTitle")} description={t("iqac.filedReturnsIntro")} />
        <CardBody className="space-y-4">
          {filed.length === 0 ? (
            <EmptyState title={t("iqac.filedReturnsNone")} />
          ) : (
            <ul className="divide-y divide-border">
              {filed.slice(0, FILED_SHOWN).map((f) => (
                <li key={f.id} className="space-y-2 py-4 first:pt-0">
                  <p className="text-sm font-medium">
                    {[t(`iqac.filingKind.${f.kind}` as TranslationKey), subjects.get(f.id), sessionOf(f.year)].filter(Boolean).join(" · ")}
                  </p>
                  <FiledFacts t={t} locale={locale} filing={f} points={points.get(f.id)} />
                </li>
              ))}
            </ul>
          )}
          {filed.length > FILED_SHOWN ? (
            <p className="text-sm text-fg-muted">
              {t("iqac.filedReturnsCut", { count: FILED_SHOWN })}{" "}
              <Link className="text-accent-strong underline" href="/iqac/documents">
                {t("iqac.navDocuments")}
              </Link>
            </p>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
