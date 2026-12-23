"use client";

import { useMemo, useState } from "react";
import { NBA_SAR_ITEMS, itemKey, type NbaInputs } from "@edulink/contracts";
import { NBA_PART_WHOLES, nbaTotals, raiseWholes } from "@/lib/accreditation-insights";
import { useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TextField } from "@/components/ui/field";
import { saveNbaScenarioAction } from "@/app/(app)/iqac/simulator/actions";
import { fmt, SaveScenarioCard, signed } from "./simulator-parts";

type NbaKey = Exclude<keyof NbaInputs, "self">;
const NBA_FIELDS: { key: NbaKey; max?: number; step: number; int: boolean }[] = [
  { key: "S", step: 1, int: true },
  { key: "F", step: 1, int: true },
  { key: "intake", step: 1, int: true },
  { key: "admitted", step: 1, int: true },
  { key: "successNoBacklog", max: 1, step: 0.01, int: false },
  { key: "successStipulated", max: 1, step: 0.01, int: false },
  { key: "apiFirst", max: 10, step: 0.1, int: false },
  { key: "apiSecond", max: 10, step: 0.1, int: false },
  { key: "apiThird", max: 10, step: 0.1, int: false },
  { key: "placement", max: 1, step: 0.01, int: false },
  { key: "professors", step: 1, int: true },
  { key: "associates", step: 1, int: true },
  { key: "assistants", step: 1, int: true },
  { key: "phd", step: 1, int: true },
  { key: "masters", step: 1, int: true },
  { key: "firstYearStudents", step: 1, int: true },
  { key: "firstYearFaculty", step: 1, int: true },
];

/** The NBA SAR's simulator: the figures the computed items read and the self-assessed marks, the SAR's total recomputed by nbaMarks. */
export function NbaSimulator({ baseline, initial, year, departmentId, back, canSave }: { baseline: NbaInputs; initial: NbaInputs; year: number; departmentId: string; back: string; canSave: boolean }) {
  const t = useT();
  const [inputs, setInputs] = useState<NbaInputs>(initial);
  const today = useMemo(() => nbaTotals(baseline), [baseline]);
  const now = useMemo(() => nbaTotals(inputs), [inputs]);
  const set = (k: NbaKey, raw: string, f: (typeof NBA_FIELDS)[number]) => {
    const nullable = !f.int;
    if (raw === "") return setInputs((i) => ({ ...i, [k]: nullable ? null : 0 }));
    let v = Math.max(0, Number(raw));
    if (f.max !== undefined) v = Math.min(f.max, v);
    if (f.int) v = Math.round(v);
    // A part above its whole (A3-journeys-13): a designated teacher beyond F is one more teacher; F typed below them holds them.
    setInputs((i) => raiseWholes(NBA_PART_WHOLES, { ...i, [k]: v }, k));
  };
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title={t("insights.simNbaTitle")}
          description={t("insights.simNbaIntro")}
          action={
            <Button type="button" size="sm" variant="secondary" onClick={() => setInputs(baseline)} data-testid="sim-reset">
              {t("insights.simReset")}
            </Button>
          }
        />
        <CardBody className="grid gap-3 sm:grid-cols-3" aria-live="polite">
          <StatTile label={t("insights.simTotal")} value={<span data-testid="sim-total">{now.total.toFixed(2)}</span>} tone="accent" hint={t("insights.simTodayDelta", { value: today.total.toFixed(2) + " / " + now.max, delta: signed(now.total - today.total) })} />
          <StatTile label={t("insights.simComputedTitle")} value={now.computed.toFixed(2)} hint={t("insights.simTodayValue", { value: String(today.computed.toFixed(2)) })} />
          <StatTile label={t("insights.simSelfTitle")} value={now.self.toFixed(2)} hint={t("insights.simTodayValue", { value: String(today.self.toFixed(2)) })} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("insights.simComputedTitle")} />
        <CardBody className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {NBA_FIELDS.map((f) => (
              <TextField key={f.key} label={t(`insights.nbaLever.${f.key}` as TranslationKey)} type="number" inputMode="decimal" min={0} max={f.max} step={f.step} value={inputs[f.key] ?? ""} hint={t("insights.simTodayValue", { value: String(baseline[f.key] ?? "—") })} onChange={(e) => set(f.key, e.target.value, f)} data-testid={`sim-nba-${f.key}`} />
            ))}
          </div>
          <ul className="space-y-1 text-sm">
            {NBA_SAR_ITEMS.filter((i) => i.computed).map((i) => {
              const a = today.marks[i.code as keyof typeof today.marks];
              const b = now.marks[i.code as keyof typeof now.marks];
              return (
                <li key={i.code} className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>
                    <span className="font-mono text-fg-muted">{i.code}</span> {t(`councilFilings.nbaItem.${itemKey(i.code)}` as TranslationKey)}
                  </span>
                  <Badge tone={b > a ? "ok" : b < a ? "warn" : "neutral"}>
                    {fmt(a)} → {fmt(b)} / {i.marks}
                  </Badge>
                </li>
              );
            })}
          </ul>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={t("insights.simSelfTitle")} />
        <CardBody className="grid gap-3 sm:grid-cols-2">
          {NBA_SAR_ITEMS.filter((i) => !i.computed).map((i) => (
            <TextField
              key={i.code}
              label={i.code + " " + t(`councilFilings.nbaItem.${itemKey(i.code)}` as TranslationKey) + " (" + i.marks + ")"}
              type="number"
              inputMode="decimal"
              min={0}
              max={i.marks}
              step="any"
              value={inputs.self[i.code] ?? ""}
              hint={t("insights.simTodayValue", { value: String(baseline.self[i.code] ?? "—") })}
              onChange={(e) =>
                setInputs((x) => {
                  const self = { ...x.self };
                  if (e.target.value === "") delete self[i.code];
                  else self[i.code] = Math.min(i.marks, Math.max(0, Number(e.target.value)));
                  return { ...x, self };
                })
              }
            />
          ))}
        </CardBody>
      </Card>
      <SaveScenarioCard action={saveNbaScenarioAction} canSave={canSave}>
        <input type="hidden" name="back" value={back} />
        <input type="hidden" name="year" value={year} />
        <input type="hidden" name="departmentId" value={departmentId} />
        <input type="hidden" name="inputs" value={JSON.stringify(inputs)} />
      </SaveScenarioCard>
    </div>
  );
}
