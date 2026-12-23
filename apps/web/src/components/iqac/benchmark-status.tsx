import { SealCheckIcon, SealWarningIcon } from "@phosphor-icons/react/ssr";
import type { BenchmarkStatus, Benchmarks } from "@edulink/contracts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { TableScroll } from "@/components/ui/table-scroll";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { signBenchmarksAction } from "@/app/(app)/iqac/actions";

/**
 * "PROVISIONAL" ON EVERY NAAC AND NIRF FIGURE (G4-15, risks batch 5 Oct 2026): until the college's IQAC coordinator
 * signs the benchmark list the figures are measured against (lib/iqac-benchmarks.ts), the pages that print a predicted
 * grade, a gap or a band say so beside the "not a score" sentence; once signed, who signed and when.
 */
export function BenchmarkLabel({ t, status }: { t: Translate; status: BenchmarkStatus | null | undefined }) {
  if (!status) return null;
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-2" data-testid={status.provisional ? "benchmarks-provisional" : "benchmarks-signed"}>
      <Badge tone={status.provisional ? "warn" : "ok"} size="sm">
        {t(status.provisional ? "risksWeb.benchmarkProvisional" : "risksWeb.benchmarkSignedBadge")}
      </Badge>
      <span>{status.sentence}</span>
    </span>
  );
}

const SCORED: Record<string, TranslationKey> = { percent: "risksWeb.benchmarkScoredShare", count: "risksWeb.benchmarkScoredCount", lowBetter: "risksWeb.benchmarkScoredLow", linearLow: "risksWeb.benchmarkScoredNone", options: "risksWeb.benchmarkScoredOptions", direct: "risksWeb.benchmarkScoredAnswers" };

/** How a metric of an older list is scored, in words; a scale of bands gives each score with its band. */
function scoredWords(t: Translate, m: NonNullable<Benchmarks["metrics"]>[number]): string {
  if (m.bands) return m.bands.map((b, i) => `${4 - i}: ${b}`).join(" · ");
  const key = SCORED[m.type];
  return key ? t(key, { n: m.benchmark }) : String(m.benchmark);
}

/** The list itself, as the coordinator reads it before signing; the sign-off for the IQAC coordinator alone. */
export function BenchmarkListCard({ t, view, back, nirfOnly = false }: { t: Translate; view: Benchmarks; back: string; /** At a college NAAC grades by a manual of its own. */ nirfOnly?: boolean }) {
  // A cycle on a list of 2023 is read by the bands of NAAC's own sheet; on an older list, by the platform's benchmarks.
  const sheet = view.bands;
  const older = view.metrics ?? [];
  if (nirfOnly && view.nirfBands.length === 0) return null;
  return (
    <Card id="benchmarks" className="scroll-mt-20" data-testid="benchmark-list">
      <CardHeader icon={view.provisional ? <SealWarningIcon weight="duotone" className="size-5" /> : <SealCheckIcon weight="duotone" className="size-5" />} title={t("risksWeb.benchmarkListTitle")} description={t(nirfOnly ? "risksWeb.benchmarkNirfIntro" : sheet ? "risksWeb.benchmarkSheetIntro" : "risksWeb.benchmarkListIntro")} />
      <CardBody className="space-y-4">
        <BenchmarkLabel t={t} status={view} />
        <details>
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-accent-strong">{nirfOnly ? t("risksWeb.benchmarkShowNirf", { nirf: view.nirfBands.length }) : t("risksWeb.benchmarkShowList", { naac: (sheet ?? older).length, nirf: view.nirfBands.length })}</summary>
          <div className="mt-2 grid gap-4 lg:grid-cols-2">
            {nirfOnly ? null : sheet ? (
              <TableScroll className="lg:col-span-2">
                <table className="w-full text-left text-sm" data-testid="benchmark-bands">
                  <thead className="text-fg-muted">
                    <tr>
                      <th className="py-1.5 pr-3 font-medium">{t("risksWeb.benchmarkColMetric")}</th>
                      {[4, 3, 2, 1, 0].map((s) => (
                        <th key={s} className="py-1.5 pr-3 font-medium">
                          {s}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sheet.map((r) => (
                      <tr key={r.code} className="border-t border-border align-top">
                        <td className="min-w-48 py-1.5 pr-3">
                          <span className="font-mono text-xs">{r.code}</span> {r.text}
                        </td>
                        {r.bands.map((b, i) => (
                          <td key={i} className="py-1.5 pr-3 tabular-nums whitespace-nowrap">
                            {b}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            ) : (
            <TableScroll>
              <table className="w-full text-left text-sm" data-testid="benchmark-older">
                <thead className="text-fg-muted">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">{t("risksWeb.benchmarkColMetric")}</th>
                    <th className="py-1.5 pr-3 font-medium">{t("risksWeb.benchmarkColBenchmark")}</th>
                  </tr>
                </thead>
                <tbody>
                  {older.map((r) => (
                    <tr key={r.code} className="border-t border-border align-top">
                      <td className="py-1.5 pr-3">
                        <span className="font-mono text-xs">{r.code}</span> {r.text}
                      </td>
                      <td className="min-w-40 py-1.5 pr-3 tabular-nums">{scoredWords(t, r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
            )}
            <TableScroll>
              <table className="w-full text-left text-sm">
                <thead className="text-fg-muted">
                  <tr>
                    <th className="py-1.5 pr-3 font-medium">{t("risksWeb.benchmarkColBand")}</th>
                    <th className="py-1.5 pr-3 font-medium">{t("risksWeb.benchmarkColFrom")}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.nirfBands.map((b) => (
                    <tr key={b.code} className="border-t border-border">
                      <td className="py-1.5 pr-3">{t(`insights.nirfBand.${b.code}` as TranslationKey)}</td>
                      <td className="py-1.5 pr-3 tabular-nums">{b.min}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </div>
        </details>
        {view.canSign && view.provisional ? (
          <ActionForm action={signBenchmarksAction}>
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="version" value={view.version} />
            <ConfirmSubmit size="sm" confirm={t("risksWeb.benchmarkSignConfirm")} data-testid="benchmarks-sign">
              {t("risksWeb.benchmarkSign")}
            </ConfirmSubmit>
          </ActionForm>
        ) : null}
      </CardBody>
    </Card>
  );
}
