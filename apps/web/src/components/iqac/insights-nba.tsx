import Link from "next/link";
import { LightbulbIcon } from "@phosphor-icons/react/ssr";
import { nbaFormatSchema, nbaReportOpen, type NbaInsights } from "@edulink/contracts";
import { InsightsNotAScore, LastDone, StepList, type Who } from "./insights-parts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { Translate } from "@/lib/i18n/dictionary";

/** What a course's report on the Board's present format says of itself; nothing for the former rules. */
export function NbaFormatLine({ t, format }: { t: Translate; format: string | null | undefined }) {
  const known = nbaFormatSchema.safeParse(format);
  if (!known.success) return null;
  return (
    <p className="text-sm text-fg-muted" data-testid="nba-format">
      <span className="font-medium text-fg">{t(`insights.nbaNew.${known.data}`)}</span>
      {nbaReportOpen(known.data) ? null : <> · {t("insights.nbaNew.notCompared")}</>}
    </p>
  );
}

/** The NBA SAR's section: on /hod/nba and the IQAC's NBA document page. */
export function NbaInsightsSection({ t, insights, role, locale, zone, simulatorHref }: { t: Translate; insights: NbaInsights; role: Who; locale: string; zone: string; simulatorHref: string | null }) {
  return (
    <Card data-testid="insights-nba">
      <CardHeader
        id="insights"
        icon={<LightbulbIcon weight="duotone" className="size-5" />}
        title={t("insights.nbaTitle")}
        description={t(insights.format ? "insights.nbaNew.totals" : "insights.nbaTotals", { computed: insights.computed, self: insights.self, total: insights.total, max: insights.max, open: insights.open ?? 0 })}
        action={
          simulatorHref ? (
            <Button asChild size="sm" variant="soft">
              <Link href={simulatorHref}>{t("insights.nbaOpenSimulator")}</Link>
            </Button>
          ) : undefined
        }
      />
      <CardBody className="space-y-5">
        {insights.scenarioName ? <p className="text-sm font-medium">{t("insights.scenarioBanner", { name: insights.scenarioName })}</p> : null}
        <NbaFormatLine t={t} format={insights.format} />
        {insights.missing?.length ? (
          <section className="space-y-2" data-testid="nba-missing">
            <h3 className="text-sm font-semibold text-fg">{t("insights.nbaNew.missingTitle")}</h3>
            <ul className="space-y-1 text-sm">
              {insights.missing.map((m) => (
                <li key={m.text}>{m.href ? <Link href={m.href} className="underline underline-offset-2">{m.text}</Link> : m.text}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {insights.format && !insights.ranked.length ? null : (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-fg">{t("insights.nbaRankedTitle")}</h3>
            <StepList t={t} rows={insights.ranked} role={role} limit={11} />
          </section>
        )}
        {insights.settled ? (
          <section className="space-y-2" data-testid="nba-settled">
            <h3 className="text-sm font-semibold text-fg">{t("insights.nbaNew.settledTitle")}</h3>
            <p className="text-sm">{insights.settled}</p>
          </section>
        ) : null}
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-fg">{t("insights.nbaSelfTitle")}</h3>
          <StepList t={t} rows={insights.selfAssess} role={role} limit={6} />
        </section>
        <LastDone t={t} rows={insights.lastDone} locale={locale} zone={zone} sinceKey="insights.doneSinceFiling" />
        <InsightsNotAScore t={t} />
      </CardBody>
    </Card>
  );
}
