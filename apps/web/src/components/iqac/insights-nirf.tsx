import { LightbulbIcon } from "@phosphor-icons/react/ssr";
import type { NirfInputs, NirfInsights } from "@edulink/contracts";
import { InsightsNotAScore, StepList, type Who } from "./insights-parts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { RankingLines } from "./ranking-lines";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { TableScroll } from "@/components/ui/table-scroll";

/** NIRF's section: on the IQAC's NIRF document page. */
export function NirfInsightsSection({ t, insights, role }: { t: Translate; insights: NirfInsights; role: Who }) {
  const noEstimate = insights.basis?.noEstimate ?? null;
  const shown = (v: number | null) => (v === null ? "—" : String(Math.round(v * 100) / 100));
  return (
    <Card data-testid="insights-nirf">
      <CardHeader id="insights" icon={<LightbulbIcon weight="duotone" className="size-5" />} title={t("insights.nirfTitle")} description={noEstimate ?? (insights.projected === null ? t("insights.nirfNoData") : t("insights.nirfEstimate", { partial: insights.partial.toFixed(2), covered: insights.coveredMarks.toFixed(2), projected: insights.projected.toFixed(2) }))} />
      <CardBody className="space-y-5">
        {insights.band ? (
          <p className="text-sm">{insights.nextBand ? t("insights.nirfBandLine", { band: insights.band.label, distance: insights.nextBand.distance.toFixed(2), next: insights.nextBand.label }) : t("insights.nirfBandTop", { band: insights.band.label })}</p>
        ) : null}
        {noEstimate ? null : <p className="text-sm text-fg-muted">{t("insights.nirfCheck")}</p>}
        <RankingLines basis={insights.basis} />
        <TableScroll>
          <table className="w-full text-sm">
            <caption className="pb-2 text-left font-medium">{t("insights.nirfFigures")}</caption>
            <tbody>
              {(Object.keys(insights.inputs) as (keyof NirfInputs)[]).map((k) => (
                <tr key={k} className="border-b border-border last:border-0">
                  <th scope="row" className="py-2 pr-3 text-left font-medium">
                    {t(`insights.nirfLever.${k}` as TranslationKey)}
                  </th>
                  <td className="py-2 text-right">{shown(insights.inputs[k])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        {noEstimate ? null : (
          <>
            <TableScroll>
              <table className="w-full text-sm">
                <tbody>
                  {insights.parameters.map((p) => (
                    <tr key={p.code} className="border-b border-border last:border-0">
                      <th scope="row" className="py-2 pr-3 text-left font-medium">
                        {p.code} {p.name}
                      </th>
                      <td className="py-2 pr-3 text-right">{Math.round(p.weight * 100)}%</td>
                      <td className="py-2 text-right">{p.marks === null ? "—" : `${p.marks.toFixed(2)} / ${p.covered}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            <StepList t={t} rows={insights.ranked} role={role} limit={6} />
          </>
        )}
        <InsightsNotAScore t={t} benchmarks={insights.benchmarks} />
      </CardBody>
    </Card>
  );
}
