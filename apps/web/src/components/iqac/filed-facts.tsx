import Link from "next/link";
import type { listFilings, PointCount } from "@/lib/iqac-filings";
import type { Translate } from "@/lib/i18n/dictionary";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { ActionForm } from "@/components/ui/action-form";
import { FileLink } from "@/components/approval-points/point-card";
import { day } from "@/components/iqac/parts";
import { filedAction } from "@/app/(app)/iqac/actions";

type Filing = Awaited<ReturnType<typeof listFilings>>["items"][number];

/** The way to the points of one return or visit: how many, and the page that keeps them. */
export function PointsLink({ t, under, count }: { t: Translate; under: { filingId: string } | { visitId: string }; count: PointCount | undefined }) {
  const { open, closed } = count ?? { open: 0, closed: 0 };
  return (
    <Link className="inline-flex min-h-11 items-center text-accent-strong underline" href={`/admin/approvals/points?${new URLSearchParams(under)}`}>
      {t("iqac.pointsLine", { open, closed })}
    </Link>
  );
}

/** A return that went to its council: the day it did, the day the council approved it, the portal's receipt and what the council asks. A day nobody gave says so. */
export function FiledFacts({ t, locale, filing: f, points }: { t: Translate; locale: string; filing: Filing; points: PointCount | undefined }) {
  const said = (key: string | null) => (key ? day(key, locale) : t("iqac.notRecorded"));
  return (
    <div className="space-y-2 text-sm" data-testid={`filed-${f.id}`}>
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
        <div>
          <dt className="text-fg-muted">{t("iqac.filedOnField")}</dt>
          <dd>{said(f.filedOn)}</dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t("iqac.approvedOnField")}</dt>
          <dd>{said(f.approvedOn)}</dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t("iqac.receiptField")}</dt>
          <dd>{f.receiptFileId ? <FileLink fileId={f.receiptFileId} label={t("iqac.receiptOpen")} /> : t("iqac.notRecorded")}</dd>
        </div>
      </dl>
      <PointsLink t={t} under={{ filingId: f.id }} count={points} />
    </div>
  );
}

/** Marking a return as filed, and the same boxes again afterwards: the council's approval comes weeks later. */
export function FiledForm({ t, filing: f, today, back }: { t: Translate; filing: Filing; today: string; back: string }) {
  const filed = f.status === "FILED";
  return (
    <ActionForm action={filedAction} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="filingId" value={f.id} />
      <input type="hidden" name="filedOnWas" value={f.filedOn ?? ""} />
      <input type="hidden" name="approvedOnWas" value={f.approvedOn ?? ""} />
      <DateField name="filedOn" label={t("iqac.filedOnField")} defaultValue={f.filedOn ?? ""} max={today} required={!filed} hint={t("iqac.councilDaysHint")} />
      {filed ? <DateField name="approvedOn" label={t("iqac.approvedOnField")} defaultValue={f.approvedOn ?? ""} max={today} hint={t("iqac.approvedOnHint")} /> : null}
      <FileField name="file" label={t("iqac.ackField")} accept="application/pdf,image/*" hint={f.receiptFileId ? t("iqac.receiptReplace") : undefined} />
      <div className={filed ? BESIDE_BOX : undefined}>
        <Button type="submit" size="sm" variant="soft">
          {t(filed ? "common.save" : "iqac.filedButton")}
        </Button>
      </div>
    </ActionForm>
  );
}
