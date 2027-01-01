import Link from "next/link";
import { LightbulbIcon } from "@phosphor-icons/react/ssr";
import type { NaacInsights } from "@edulink/contracts";
import { InsightsNotAScore, LastDone, Step, StepList, type Who } from "./insights-parts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { Translate } from "@/lib/i18n/dictionary";

/** The NAAC section: on the predictor, the principal's accreditation page and the simulator's "show as insights". */
export function NaacInsightsSection({ t, insights, role, locale, zone, back, limit = 8, canRecompute = false, simulatorHref = "/iqac/simulator" }: { t: Translate; insights: NaacInsights; role: Who; locale: string; zone: string; back: string; limit?: number; canRecompute?: boolean; simulatorHref?: string | null }) {
  return (
    <Card data-testid="insights-naac">
      <CardHeader
        id="insights"
        icon={<LightbulbIcon weight="duotone" className="size-5" />}
        title={t("insights.title")}
        description={t("insights.intro")}
        action={
          simulatorHref ? (
            <Button asChild size="sm" variant="soft">
              <Link href={simulatorHref}>{t("insights.openSimulator")}</Link>
            </Button>
          ) : undefined
        }
      />
      <CardBody className="space-y-5">
        {insights.scenarioName ? <p className="text-sm font-medium">{t("insights.scenarioBanner", { name: insights.scenarioName })}</p> : null}
        {insights.paths.length === 0 ? <p className="text-sm">{t("insights.atTop")}</p> : null}
        {insights.paths.map((p) => (
          <section key={p.grade} className="space-y-2" aria-label={t("insights.targetTitle", { grade: p.grade })}>
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
              {t("insights.targetTitle", { grade: p.grade })}
              <Badge tone={p.reachable ? "ok" : "warn"}>{p.distance.toFixed(2)}</Badge>
            </h3>
            <p className="text-sm">{p.sentence}</p>
            <ol>
              {p.steps.map((s) => (
                <Step key={s.code} t={t} sentence={s.sentence} cta={s.cta} role={role} />
              ))}
            </ol>
          </section>
        ))}
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-fg">{t("insights.rankedTitle")}</h3>
          <p className="text-sm text-fg-muted">{t("insights.rankedIntro")}</p>
          <StepList t={t} rows={insights.ranked} role={role} limit={limit} />
        </section>
        {insights.qualitative.length ? (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-fg">{t("insights.qualitativeTitle")}</h3>
            <StepList t={t} rows={insights.qualitative} role={role} limit={limit} />
          </section>
        ) : null}
        <LastDone t={t} rows={insights.lastDone} locale={locale} zone={zone} sinceKey="insights.doneSince" recompute={canRecompute ? { cycleId: insights.cycle.id, back } : null} />
        <InsightsNotAScore t={t} benchmarks={insights.benchmarks} />
      </CardBody>
    </Card>
  );
}

/** The IQAC home's card: the way to the next band in a line, the three best steps, and the way to the rest. */
export function InsightsSummaryCard({ t, insights, role }: { t: Translate; insights: NaacInsights; role: Who }) {
  const next = insights.paths[0];
  return (
    <Card data-testid="insights-summary">
      <CardHeader
        icon={<LightbulbIcon weight="duotone" className="size-5" />}
        title={t("insights.title")}
        description={next ? next.sentence : t("insights.atTop")}
        action={
          <Button asChild size="sm" variant="soft">
            <Link href="/iqac/predictor#insights">{t("insights.openInsights")}</Link>
          </Button>
        }
      />
      <CardBody className="space-y-3">
        <ol>
          {insights.ranked.slice(0, 3).map((r) => (
            <Step key={r.code} t={t} sentence={r.sentence} cta={r.cta} role={role} />
          ))}
        </ol>
        <Button asChild size="sm" variant="secondary">
          <Link href="/iqac/simulator">{t("insights.openSimulator")}</Link>
        </Button>
        <InsightsNotAScore t={t} benchmarks={insights.benchmarks} />
      </CardBody>
    </Card>
  );
}
