import { NEWER_LIST, type IqacCycle, type IqacPredictor } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { day, keyed } from "@/components/iqac/parts";
import { closeCycleAction, moveCycleAction, recomputeAction } from "@/app/(app)/iqac/actions";

/** "3 of 5 years counted": the grade of a window whose later years have not begun is of the years before them. */
export const yearsLine = (t: Translate, cycle: Pick<IqacCycle, "years">) => (cycle.years ? t(cycle.years.of === 1 ? "iqac.yearsCountedOne" : "iqac.yearsCounted", { n: cycle.years.counted, of: cycle.years.of }) : undefined);

/** The predictor's own card: the cycle's grade point, grade and trend, with the coordinator's recompute and close. */
export function PredictorCycleCard({ t, locale, predictor: p, back }: { t: Translate; locale: string; predictor: IqacPredictor; back: string }) {
  const tt = keyed(t);
  const cycleId = p.cycle.id;
  // An open cycle keeps the list it was opened on until the coordinator moves it.
  const canMove = p.canEdit && !p.cycle.list && !p.cycle.ownManual && NEWER_LIST[p.cycle.framework] !== undefined;
  return (
    <Card>
      <CardHeader
        title={tt("iqac.framework." + (p.cycle.list ?? p.cycle.framework))}
        description={day(p.cycle.windowFrom, locale) + " – " + day(p.cycle.windowTo, locale)}
        action={
          p.canEdit ? (
            <div className="flex flex-wrap gap-2">
              <ActionForm action={recomputeAction}>
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="cycleId" value={cycleId} />
                <Button type="submit" size="sm">
                  {t("iqac.recompute")}
                </Button>
              </ActionForm>
              {canMove ? (
                <ActionForm action={moveCycleAction}>
                  <input type="hidden" name="back" value={back} />
                  <input type="hidden" name="cycleId" value={cycleId} />
                  <ConfirmSubmit size="sm" variant="secondary" confirm={t("iqac.moveConfirm")} data-testid="cycle-move">
                    {t("iqac.moveCycle")}
                  </ConfirmSubmit>
                </ActionForm>
              ) : null}
              <ActionForm action={closeCycleAction}>
                <input type="hidden" name="back" value={back} />
                <input type="hidden" name="cycleId" value={cycleId} />
                <Button type="submit" size="sm" variant="ghost">
                  {t("iqac.closeCycle")}
                </Button>
              </ActionForm>
            </div>
          ) : undefined
        }
      />
      {canMove ? <CardBody className="text-sm text-fg-muted">{t("iqac.olderListNote")}</CardBody> : null}
      {p.cycle.ownManual ? (
        <CardBody className="text-sm" data-testid="own-manual">
          {p.cycle.ownManual}
        </CardBody>
      ) : (
      <CardBody className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t("iqac.cgpaLabel")} value={p.cycle.cgpa?.toFixed(2) ?? "—"} hint={yearsLine(t, p.cycle)} tone="accent" />
        <StatTile label={t("iqac.gradeLabel")} value={p.cycle.grade ?? "—"} hint={p.nextBand ? t("iqac.nextBandLine", { distance: p.nextBand.distance.toFixed(2), grade: p.nextBand.grade, min: p.nextBand.min.toFixed(2) }) : t("iqac.topBand")} />
        <StatTile label={t("iqac.trendTitle")} value={p.trend.length} hint={p.trend.length > 1 ? p.trend.map((x) => `${x.term}: ${x.cgpa.toFixed(2)}`).join(" · ") : t("iqac.trendEmpty")} />
      </CardBody>
      )}
    </Card>
  );
}
