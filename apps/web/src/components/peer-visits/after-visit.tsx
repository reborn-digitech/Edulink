import type { VisitDetail } from "@edulink/contracts";
import type { PointCount } from "@/lib/iqac-filings";
import type { Translate } from "@/lib/i18n/dictionary";
import { formatDateKey } from "@/lib/dates";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { DateField, TextAreaField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { FileLink, Typed } from "@/components/approval-points/point-card";
import { PointsLink } from "@/components/iqac/filed-facts";
import { afterVisitAction } from "@/app/(app)/iqac/visits/actions";

/** What a visit leaves: the team's report, its day, the outcome, and the way to its points. `points` is left out for a head of department, who reads the visit and not its points. */
export function AfterVisit({ v, base, t, locale, today, points }: { v: VisitDetail; base: string; t: Translate; locale: string; today: string; points?: PointCount }) {
  const begun = v.fromDate <= today;
  const nothing = t("iqac.notRecorded");
  return (
    <Card data-testid="after-visit">
      <CardHeader title={t("peerVisit.afterTitle")} description={t("peerVisit.afterIntro")} />
      <CardBody className="space-y-4 text-sm">
        {begun ? (
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <div>
              <dt className="text-fg-muted">{t("peerVisit.reportOn")}</dt>
              <dd>{v.reportOn ? formatDateKey(v.reportOn, { dateStyle: "medium" }, locale) : nothing}</dd>
            </div>
            <div>
              <dt className="text-fg-muted">{t("peerVisit.reportFile")}</dt>
              <dd>{v.reportFileId ? <FileLink fileId={v.reportFileId} label={t("peerVisit.reportOpen")} /> : v.reportHeld ? t("peerVisit.reportHeld") : nothing}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-fg-muted">{t("peerVisit.outcome")}</dt>
              <dd>{v.outcome ? <Typed>{v.outcome}</Typed> : nothing}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-fg-muted">{t("peerVisit.afterNotYet")}</p>
        )}
        {points ? (
          <div>
            <p>{t("peerVisit.afterPoints")}</p>
            <PointsLink t={t} under={{ visitId: v.id }} count={points} />
          </div>
        ) : null}
        {begun && v.canEdit ? (
          <ActionForm action={afterVisitAction} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="visitId" value={v.id} />
            <input type="hidden" name="base" value={base} />
            <input type="hidden" name="reportOnWas" value={v.reportOn ?? ""} />
            <input type="hidden" name="outcomeWas" value={v.outcome ?? ""} />
            <DateField name="reportOn" label={t("peerVisit.reportOn")} defaultValue={v.reportOn ?? ""} min={v.fromDate} max={today} />
            {v.reportHeld && !v.reportFileId ? null : <FileField name="report" label={t("peerVisit.reportFile")} accept="application/pdf,image/*" hint={v.reportFileId ? t("iqac.receiptReplace") : undefined} />}
            <TextAreaField name="outcome" label={t("peerVisit.outcome")} hint={t("peerVisit.outcomeHint")} defaultValue={v.outcome ?? ""} maxLength={1000} className="sm:col-span-2" />
            <div className="sm:col-span-2">
              <Button type="submit" variant="secondary">{t("common.save")}</Button>
            </div>
          </ActionForm>
        ) : null}
      </CardBody>
    </Card>
  );
}
