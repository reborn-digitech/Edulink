"use client";

import type { Dispatch, SetStateAction } from "react";
import type { NirfInputs, RankingBasis } from "@edulink/contracts";
import { NIRF_PART_WHOLES, holdParts, type nirfScore } from "@/lib/accreditation-insights";
import { useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { TextField } from "@/components/ui/field";
import { RankingLines } from "./ranking-lines";
import { fmt, round4 } from "./simulator-parts";

type Scored = ReturnType<typeof nirfScore> | null;

/** The ranking's figures as inputs, beside the NAAC simulator's: its estimate moves with them. */
export function NirfSimulatorCard({ baseline, today, now, nirf, basis, onChange }: { baseline: NirfInputs | null; today: Scored; now: Scored; nirf: NirfInputs; basis?: RankingBasis; onChange: Dispatch<SetStateAction<NirfInputs | null>> }) {
  const t = useT();
  return (
    <Card>
      <CardHeader title={t("insights.simNirfTitle")} description={now?.projected === null || !now ? t("insights.nirfNoData") : t("insights.nirfEstimate", { partial: now.partial.toFixed(2), covered: now.coveredMarks.toFixed(2), projected: (now.projected ?? 0).toFixed(2) })} />
      <CardBody className="space-y-3">
        <p className="text-sm text-fg-muted">
          {t("insights.simTodayValue", { value: fmt(today?.projected ?? null) })} {t("insights.nirfCheck")}
        </p>
        <RankingLines basis={basis} />
        <div className="grid gap-3 sm:grid-cols-2">
          {(Object.keys(nirf) as (keyof NirfInputs)[]).map((k) => (
            <TextField key={k} label={t(`insights.nirfLever.${k}` as TranslationKey)} type="number" inputMode="decimal" min={0} max={k.startsWith("f") && k.length === 2 ? 1 : k === "faculty" || k === "intake" ? undefined : 100} step="any" value={nirf[k] === null || nirf[k] === undefined ? "" : round4(nirf[k])} hint={t("insights.simTodayValue", { value: String(fmt(baseline?.[k] ?? null)) })} onChange={(e) => onChange((n) => (n ? holdParts(NIRF_PART_WHOLES, { ...n, [k]: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) }, k) : n))} />
          ))}
        </div>
      </CardBody>
    </Card>
  );
}
