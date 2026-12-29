import Link from "next/link";
import type { IqacCycle } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, TextField } from "@/components/ui/field";
import { day } from "@/components/iqac/parts";
import { changeCycleDatesAction, closeCycleAction, reopenCycleAction } from "@/app/(app)/iqac/actions";

const span = (c: IqacCycle, locale: string) => `${day(c.windowFrom, locale)} – ${day(c.windowTo, locale)}`;

/** An open cycle's dates and its closing, a closed one's way back, and the college's other cycles. */
export function CycleSettingsCard({ t, locale, cycle, cycles, canWrite, back }: { t: Translate; locale: string; cycle: IqacCycle; cycles: IqacCycle[]; canWrite: boolean; back: string }) {
  const others = cycles.filter((c) => c.id !== cycle.id);
  const open = cycle.status === "OPEN";
  if (!canWrite && others.length === 0) return null;
  const hidden = (
    <>
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="cycleId" value={cycle.id} />
    </>
  );
  return (
    <Card data-testid="cycle-settings">
      {canWrite ? <CardHeader title={t(open ? "iqac.cycleChangeTitle" : "iqac.reopenTitle")} description={open ? undefined : t("iqac.reopenNote")} /> : null}
      <CardBody className="space-y-5 text-sm">
        {canWrite && open ? (
          <>
            <ActionForm action={changeCycleDatesAction} className="grid items-start gap-3 sm:grid-cols-2">
              {hidden}
              <DateField name="windowFrom" label={t("iqac.windowFrom")} required defaultValue={cycle.windowFrom} />
              <DateField name="windowTo" label={t("iqac.windowTo")} required defaultValue={cycle.windowTo} />
              <p className="text-fg-muted sm:col-span-2">{t("iqac.cycleDatesHint")}</p>
              <div className="sm:col-span-2">
                <Button type="submit" size="sm" variant="secondary">{t("iqac.changeDates")}</Button>
              </div>
            </ActionForm>
            <ActionForm action={closeCycleAction} className="space-y-2 border-t border-border pt-4">
              {hidden}
              <p className="text-fg-muted">{t("iqac.closeNote")}</p>
              <ConfirmSubmit size="sm" variant="ghost" confirm={t("iqac.closeConfirm")} data-testid="cycle-close">
                {t("iqac.closeCycle")}
              </ConfirmSubmit>
            </ActionForm>
          </>
        ) : null}
        {canWrite && !open ? (
          others.some((c) => c.status === "OPEN") ? (
            <p>{t("iqac.refuseReopen")}</p>
          ) : (
            <ActionForm action={reopenCycleAction} className="space-y-3">
              {hidden}
              <TextField name="reason" label={t("iqac.reopenReason")} required minLength={3} maxLength={300} />
              <Button type="submit" size="sm" variant="secondary">{t("iqac.reopenCycle")}</Button>
            </ActionForm>
          )
        ) : null}
        {others.length ? (
          <div className={canWrite ? "border-t border-border pt-4" : undefined}>
            <h3 className="font-medium">{t("iqac.otherCycles")}</h3>
            <ul>
              {others.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2">
                  <Link className="inline-flex min-h-11 items-center text-accent-strong underline" href={`/iqac/predictor?cycle=${c.id}`}>{span(c, locale)}</Link>
                  <Badge tone={c.status === "OPEN" ? "ok" : "neutral"}>{t(c.status === "OPEN" ? "iqac.cycleIsOpen" : "iqac.cycleIsClosed")}</Badge>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
