import { GREEN_FACILITIES, IQAC_OPTION_LISTS, NAAC_FRAMEWORKS, type IqacOptionList, type IqacPredictor, type NaacFormulaId, type NaacListCode } from "@edulink/contracts";
import { CaretDownIcon } from "@phosphor-icons/react/ssr";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { ActionForm } from "@/components/ui/action-form";
import { keyed } from "@/components/iqac/parts";
import { saveTickAction } from "@/app/(app)/iqac/actions";

type Tick = NonNullable<IqacPredictor["options"]>[number];

/** Whether the green campus has been answered by ticks: the number typed for it before then no longer counts. */
export const greenAnswered = (p: IqacPredictor): boolean => (p.options ?? []).some((o) => o.list.startsWith("GREEN"));

/** The formulas that count each list. */
const READ_BY: Record<IqacOptionList, readonly NaacFormulaId[]> = {
  FEEDBACK: ["FEEDBACK_PROCESS"],
  RULES: ["GRIEVANCE_MECHANISM"],
  QUALITY: ["QA_INITIATIVES", "QUALITY_INITIATIVES"],
  EGOVERNANCE: ["EGOVERNANCE"],
  GREEN: ["GREEN_FACILITIES"],
  GREEN_ENERGY: ["GREEN_FACILITIES", "ENERGY_FACILITIES"],
  GREEN_WATER: ["GREEN_FACILITIES", "WATER_FACILITIES"],
  GREEN_GROUNDS: ["GREEN_FACILITIES"],
  GREEN_ACCESS: ["GREEN_FACILITIES"],
};

/**
 * THE TICKS: what the college says it does, each with its own document or link (IQAC_OPTION_LISTS in the contracts,
 * `predictor.options`). What the records show counts without a tick; which options counted, and which are not shown yet,
 * stands with the metric itself. A cycle shows the lists its own metrics count: the council's list of 2023 for autonomous
 * colleges has the coordinator score waste, grounds and access with evidence. A tick under a list not shown stays, as a
 * save names one tick alone.
 */
export function EnteredOptions({ t, predictor: p, back }: { t: Translate; locale: string; predictor: IqacPredictor; back: string }) {
  const tt = keyed(t);
  const ticks = new Map((p.options ?? []).map((o) => [`${o.list}.${o.code}`, o]));
  const typedGreen = p.entered.find((e) => e.key === "GREEN_OPTIONS")?.value ?? null;
  const formulas = new Set(NAAC_FRAMEWORKS[(p.cycle.list ?? p.cycle.framework) as NaacListCode].metrics.map((m) => m.formula));
  const lists = (Object.keys(IQAC_OPTION_LISTS) as IqacOptionList[]).filter((list) => READ_BY[list].some((formula) => formulas.has(formula)));
  // The autonomous list of 2023 leaves the cell's own meetings out of its initiatives.
  const hintOf = (list: IqacOptionList) => tt("iqac.tickHint." + (list === "QUALITY" && formulas.has("QUALITY_INITIATIVES") ? "QUALITY_AUTONOMOUS" : list));
  const rowsOf = (list: IqacOptionList): readonly string[] =>
    // Energy, water, grounds and access are ticked kind by kind in the lists below; one ticked whole can still be taken off.
    list === "GREEN" ? GREEN_FACILITIES.filter((code) => code === "WASTE" || ticks.get(`GREEN.${code}`)?.on) : IQAC_OPTION_LISTS[list];
  return (
    <Card>
      <CardHeader id="ticks" title={t("iqac.ticksTitle")} description={t("iqac.ticksIntro")} />
      <CardBody className="space-y-3">
        {lists.map((list) => {
          const codes = rowsOf(list);
          return (
            <details key={list} className="group/line rounded-[var(--radius-md)] border border-border p-3" data-testid={`ticks-${list}`}>
              <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 text-sm font-medium">
                {tt("iqac.tickList." + list)}
                <span className="flex items-center gap-2">
                  <Badge>{t("iqac.tickCount", { n: codes.filter((code) => ticks.get(`${list}.${code}`)?.on).length, total: codes.length })}</Badge>
                  <CaretDownIcon weight="bold" className="size-4 shrink-0 text-fg-muted transition-transform group-open/line:rotate-180" aria-hidden />
                </span>
              </summary>
              <div className="mt-2 space-y-3 text-sm">
                <p className="text-fg-muted">{hintOf(list)}</p>
                {list === "GREEN" && typedGreen !== null ? <p>{t(greenAnswered(p) ? "iqac.greenTypedOver" : "iqac.greenTypedStands", { n: typedGreen })}</p> : null}
                {codes.map((code) => (
                  <TickRow key={code} t={t} list={list} code={code} label={tt(`iqac.tick.${list}.${code}`)} tick={ticks.get(`${list}.${code}`)} cycleId={p.cycle.id} canEdit={p.canEdit} back={back} />
                ))}
              </div>
            </details>
          );
        })}
      </CardBody>
    </Card>
  );
}

/** One thing the college does: ticked, with what shows it and a button to take it off; or the form that ticks it. */
function TickRow({ t, list, code, label, tick, cycleId, canEdit, back }: { t: Translate; list: IqacOptionList; code: string; label: string; tick: Tick | undefined; cycleId: string; canEdit: boolean; back: string }) {
  const on = tick?.on ?? false;
  // The step "on the website" is shown by the page itself.
  const linkOnly = code === "ON_WEBSITE";
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{label}</span>
        <Badge tone={on ? "ok" : "neutral"}>{t(on ? "iqac.tickOn" : "iqac.tickOff")}</Badge>
        {on && tick?.link ? (
          <a className="text-accent-strong underline" href={tick.link} target="_blank" rel="noreferrer">
            {t("iqac.tickLinkOpen")}
          </a>
        ) : null}
        {on && tick?.fileId ? (
          <a className="text-accent-strong underline" href={`/api/files/${tick.fileId}`} target="_blank" rel="noreferrer">
            {t("iqac.tickFileOpen")}
          </a>
        ) : null}
      </p>
      {canEdit ? (
        <ActionForm action={saveTickAction} className="grid items-end gap-3 sm:grid-cols-2">
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="cycleId" value={cycleId} />
          <input type="hidden" name="list" value={list} />
          <input type="hidden" name="code" value={code} />
          <input type="hidden" name="on" value={on ? "0" : "1"} />
          {on ? null : <TextField name="link" type="url" inputMode="url" required={linkOnly} label={t("iqac.tickLinkField")} />}
          {on || linkOnly ? null : <FileField name="file" label={t("iqac.tickFileField")} accept="application/pdf,image/*" />}
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" variant={on ? "ghost" : "secondary"} aria-label={[t(on ? "iqac.tickRemove" : "iqac.tickAdd"), label].join(": ")}>
              {t(on ? "iqac.tickRemove" : "iqac.tickAdd")}
            </Button>
          </div>
        </ActionForm>
      ) : null}
    </div>
  );
}
