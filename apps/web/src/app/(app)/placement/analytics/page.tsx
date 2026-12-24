import type { Metadata } from "next";
import { ChartBarIcon, DownloadSimpleIcon, GearIcon, InfoIcon } from "@phosphor-icons/react/ssr";
import { getT } from "@/lib/i18n/server";
import { formatInZone } from "@/lib/dates";
import { schoolZone } from "@/lib/school-zone";
import { placementAnalytics } from "@/lib/placement-analytics";
import { placementSettings } from "@/lib/placement";
import { categoryWords } from "@/lib/category-seat";
import { LEVEL_KEY } from "@/components/academics/parts";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { BAND_KEY, CellFrame, LINK, SECTOR_KEY, TABLE, TD, TH, cellContext, lpa } from "@/components/placement/parts";
import { pageOpener } from "@/lib/page-links";
import { publishSeasonAction, saveSettingsAction } from "../actions";
import { TableScroll } from "@/components/ui/table-scroll";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("placement.tabAnalytics"), robots: { index: false, follow: false } };
}

/**
 * The placement table in the shapes the filings ask for: NBA's index over
 * three years (X placed, Y higher studies, Z entrepreneurs over N), NIRF's
 * median salary with the companies and their counts, and the cell's own
 * rates — by programme, by category, by salary band and by sector. Computed
 * from the rows on every read; the published season rows beside them. The
 * IQAC reads it too.
 */
export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ batch?: string; ok?: string; error?: string }> }) {
  const { ctx, t, on, college, canWrite } = await cellContext();
  const { batch, ok, error } = await searchParams;
  if (!on) return <CellFrame t={t} on={false} college={college} current="analytics" title={t("placement.tabAnalytics")}>{null}</CellFrame>;
  const wanted = batch && /^\d{4}$/.test(batch) ? Number(batch) : undefined;
  const [{ tables, seasons }, settings, zone] = await Promise.all([placementAnalytics(ctx, wanted), placementSettings(ctx.schoolId), schoolZone(ctx.schoolId)]);
  const top = tables[0]!;
  const back = "/placement/analytics";
  const nobody = <p className="text-fg-muted">{t("placement.noFinalYear")}</p>;
  const ex = (kind: string) => `/api/v1/placement/analytics/export?kind=${kind}&batchYear=${top.batchYear}`;
  return (
    <CellFrame t={t} on college={college} current={ctx.role === "IQAC" ? null : "analytics"} title={t("placement.tabAnalytics")} description={t("placement.analyticsIntro")} ok={ok} error={error} opens={await pageOpener(ctx)}>
      <Card>
        <CardHeader icon={<ChartBarIcon weight="duotone" className="size-5" />} title={t("placement.yearsTitle")} description={t("placement.yearsIntro")} />
        <CardBody className="p-0">
          <TableScroll>
            <table className={TABLE}>
              <thead>
                <tr className="border-b border-border">
                  <th className={TH}>{t("placement.colBatch")}</th>
                  <th className={TH}>{t("placement.colN")}</th>
                  <th className={TH}>{t("placement.colX")}</th>
                  <th className={TH}>{t("placement.colY")}</th>
                  <th className={TH}>{t("placement.colZ")}</th>
                  <th className={TH}>{t("placement.colIndex")}</th>
                  <th className={TH}>{t("placement.colMedian")}</th>
                  <th className={TH}>{t("placement.colOffers")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tables.map((r) => (
                  <tr key={r.batchYear}>
                    <td className={TD}>{r.batchYear}</td>
                    <td className={TD}>{r.finalYear}</td>
                    <td className={TD}>{r.placed}</td>
                    <td className={TD}>{r.higherStudies}</td>
                    <td className={TD}>{r.entrepreneurs}</td>
                    <td className={TD}>{r.placementIndex === null ? "—" : r.placementIndex.toFixed(2)}</td>
                    <td className={TD}>{r.medianSalaryRupees === null ? "—" : lpa(r.medianSalaryRupees, t)}</td>
                    <td className={TD}>
                      {r.offers}
                      {r.internships?.offers ? <div className="text-xs text-fg-muted">{t("placement.internshipOffersLine", r.internships)}</div> : null}
                      {r.unmarkedOffers ? <div className="text-xs text-warn">{t("placement.unmarkedOffersLine", { n: r.unmarkedOffers })}</div> : null}
                      {r.offersPerStudent !== null ? <div className="text-xs text-fg-muted">{t("placement.perStudent", { n: r.offersPerStudent })}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          <div className="flex flex-wrap gap-4 border-t border-border p-5 text-sm">
            <a className={LINK} href={ex("NBA")}>
              <DownloadSimpleIcon className="mr-1 inline size-4" aria-hidden />
              {t("placement.exportNba")}
            </a>
            <a className={LINK} href={ex("NIRF")}>
              <DownloadSimpleIcon className="mr-1 inline size-4" aria-hidden />
              {t("placement.exportNirf")}
            </a>
            {/* The named offers sheet is the cell's, the office's and the principal's; never the IQAC's (TA-311). */}
            {ctx.role === "IQAC" ? null : (
              <a className={LINK} href={ex("OFFERS")}>
                <DownloadSimpleIcon className="mr-1 inline size-4" aria-hidden />
                {t("placement.exportOffers")}
              </a>
            )}
          </div>
        </CardBody>
      </Card>
      {/* What the figures mean (G4-24, risks batch): the three rules the counts and the eligibility lists follow, in words. */}
      <Card data-testid="placement-definitions">
        <CardHeader icon={<InfoIcon weight="duotone" className="size-5" />} title={t("risksWeb.placementDefsTitle")} />
        <CardBody>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-fg-muted">
            <li>{t("risksWeb.placementDefPlaced")}</li>
            <li>{t("risksWeb.placementDefOneOffer", { ratio: settings.dreamRatio })}</li>
            <li>{t(settings.allowGenderRule ? "risksWeb.placementDefGenderOn" : canWrite ? "risksWeb.placementDefGenderOff" : "risksWeb.placementDefGenderOffRead")}</li>
          </ul>
        </CardBody>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t("placement.byLevelTitle")} description={t("placement.byLevelIntro")} />
          <CardBody className="space-y-1 text-sm">
            {top.byLevel?.length ? null : nobody}
            {(top.byLevel ?? []).map((l) => (
              <div key={`${l.level}${l.months ?? l.durationYears * 12}`} className="flex justify-between gap-3">
                <span>{!l.level ? t("placement.noProgramme") : l.months ? t("placement.levelMonths", { level: t(LEVEL_KEY[l.level] ?? "academics.levelUG"), months: l.months }) : t("placement.levelYears", { level: t(LEVEL_KEY[l.level] ?? "academics.levelUG"), years: l.durationYears })}</span>
                <span className="text-right text-fg-muted">
                  {t("placement.levelLine", { finalYear: l.finalYear, placed: l.placed, higher: l.higherStudies })}
                  {l.medianSalaryRupees === null ? "" : ` · ${t("placement.colMedian")}: ${lpa(l.medianSalaryRupees, t)}`}
                </span>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("placement.byCompanyTitle", { batch: top.batchYear })} />
          <CardBody className="space-y-1 text-sm">
            {top.byCompany.length === 0 ? <p className="text-fg-muted">{t("placement.noOffersYet")}</p> : null}
            {top.byCompany.map((c) => (
              <div key={c.company} className="flex justify-between gap-3">
                <span>{c.company}</span>
                <span className="text-fg-muted">
                  {t("placement.offersN", { count: c.offers })}
                  {c.medianRupees !== null ? ` · ${lpa(c.medianRupees, t)}` : ""}
                </span>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("placement.bandsTitle")} />
          <CardBody className="space-y-1 text-sm">
            {top.bands.map((b) => (
              <div key={b.band} className="flex justify-between">
                <span>{t(BAND_KEY[b.band]!)}</span>
                <span>{b.count}</span>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("placement.byProgrammeTitle")} />
          <CardBody className="space-y-1 text-sm">
            {top.byProgramme.length === 0 ? nobody : null}
            {top.byProgramme.map((p) => (
              <div key={p.programmeId} className="flex justify-between gap-3">
                <span>{p.programmeName || t("placement.noProgramme")}</span>
                <span>{t("placement.placedOf", { placed: p.placed, of: p.finalYear })}</span>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("placement.byCategoryTitle")} />
          <CardBody className="space-y-1 text-sm">
            {top.byCategory.length === 0 ? nobody : null}
            {top.byCategory.map((p) => (
              <div key={p.category} className="flex justify-between gap-3">
                <span>{p.category ? categoryWords(t, p.category) : t("placement.noCategory")}</span>
                <span>{t("placement.placedOf", { placed: p.placed, of: p.finalYear })}</span>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("placement.bySectorTitle")} />
          <CardBody className="space-y-1 text-sm">
            {top.bySector.length === 0 ? <p className="text-fg-muted">{t("placement.noOffersYet")}</p> : null}
            {top.bySector.map((s) => (
              <div key={s.sector} className="flex justify-between gap-3">
                <span>{t(SECTOR_KEY[s.sector]!)}</span>
                <span>{t("placement.sectorLine", { companies: s.companies, offers: s.offers })}</span>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("placement.seasonsTitle")} description={t("placement.seasonsIntro")} />
          <CardBody className="space-y-2 text-sm">
            {seasons.length === 0 ? <p className="text-fg-muted">{t("placement.noSeasons")}</p> : null}
            {seasons.map((s) => (
              <div key={s.batchYear} className="flex justify-between gap-3">
                <span>{s.batchYear}</span>
                <span className="text-fg-muted">{t("placement.seasonLine", { placed: s.placed, higher: s.higherStudies, entrepreneurs: s.entrepreneurs, on: formatInZone(new Date(s.computedAt), zone, { day: "2-digit", month: "2-digit", year: "numeric" }) })}{s.changed ? <span className="block text-warn">{t("placement.seasonChanged")}</span> : null}</span>
              </div>
            ))}
            {canWrite ? (
              <ActionForm action={publishSeasonAction} className="flex flex-wrap items-end gap-2 pt-2">
                <input type="hidden" name="back" value={back} />
                <TextField label={t("placement.fieldBatchYear")} name="batchYear" type="number" defaultValue={top.batchYear} required />
                <Button type="submit" size="sm">
                  {t("placement.publishSeason")}
                </Button>
              </ActionForm>
            ) : null}
          </CardBody>
        </Card>
      </div>
      {canWrite ? (
        <Card>
          <CardHeader icon={<GearIcon weight="duotone" className="size-5" />} title={t("placement.settingsTitle")} />
          <CardBody>
            <ActionForm action={saveSettingsAction} className="grid gap-4 sm:grid-cols-3 sm:items-end">
              <input type="hidden" name="back" value={back} />
              <TextField label={t("placement.fieldSeasonBatch")} name="seasonBatchYear" type="number" defaultValue={settings.seasonBatchYear} required />
              <TextField label={t("placement.fieldDreamRatio")} name="dreamRatio" type="number" step="0.05" min="1" max="5" defaultValue={settings.dreamRatio} required hint={t("placement.fieldDreamRatioHint")} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="allowGenderRule" defaultChecked={settings.allowGenderRule} />
                {t("placement.fieldAllowGender")}
              </label>
              <Button type="submit" size="sm" className="sm:justify-self-start">
                {t("placement.saveSettings")}
              </Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : null}
    </CellFrame>
  );
}
