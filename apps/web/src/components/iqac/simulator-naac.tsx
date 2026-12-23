"use client";

import { useMemo, useState } from "react";
import { NAAC_FRAMEWORKS, type NaacListCode, type NaacMetric, type NaacScenarioInputs, type NirfInputs, type RankingBasis } from "@edulink/contracts";
import { FORMULAS, type Facts } from "@/lib/iqac-rules";
import { NAAC_WHOLES, NIRF_PART_WHOLES, holdParts, nirfScore, simulateNaac } from "@/lib/accreditation-insights";
import { useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SelectField } from "@/components/ui/field";
import { saveNaacScenarioAction } from "@/app/(app)/iqac/simulator/actions";
import { NirfSimulatorCard } from "./simulator-nirf";
import { fmt, NumberWithSlider, SaveScenarioCard, signed } from "./simulator-parts";

const QL_STEPS = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75, 4];
const READ_ONLY_FACTS = new Set(["windowYears"]);

export function NaacSimulator({ framework, baseline, initial, ranking, cycleId, back, canSave }: { framework: NaacListCode; baseline: NaacScenarioInputs; initial: NaacScenarioInputs; ranking?: RankingBasis; cycleId: string; back: string; canSave: boolean }) {
  const t = useT();
  const fw = NAAC_FRAMEWORKS[framework];
  const [facts, setFacts] = useState<Facts>(initial.facts);
  const [ql, setQl] = useState<Record<string, number | null>>(initial.ql);
  const [nirf, setNirf] = useState<NirfInputs | null>(initial.nirf);
  const today = useMemo(() => simulateNaac(fw, baseline), [fw, baseline]);
  const now = useMemo(() => simulateNaac(fw, { facts, ql }), [fw, facts, ql]);
  const nirfToday = useMemo(() => (baseline.nirf ? nirfScore(baseline.nirf) : null), [baseline.nirf]);
  const nirfNow = useMemo(() => (nirf ? nirfScore(nirf) : null), [nirf]);
  // Each fact once, under the first criterion whose formulas read it.
  const groups = useMemo(() => {
    const seen = new Set<string>();
    return fw.criteria.map((c) => {
      const keys: string[] = [];
      for (const m of fw.metrics.filter((x) => x.ki.split(".")[0] === c.code && x.kind === "QN" && x.formula)) {
        for (const k of [...FORMULAS[m.formula!].inputs, ...(FORMULAS[m.formula!].extra ?? []).filter((x) => baseline.facts[x] !== undefined)]) {
          if (seen.has(k) || READ_ONLY_FACTS.has(k)) continue;
          seen.add(k);
          keys.push(k);
        }
      }
      return { code: c.code, name: c.name, keys, ql: fw.metrics.filter((x) => x.ki.split(".")[0] === c.code && x.kind === "QL") };
    });
  }, [fw, baseline.facts]);
  const changedFacts = Object.keys({ ...facts, ...baseline.facts }).filter((k) => (facts[k] ?? null) !== (baseline.facts[k] ?? null)).length + Object.keys({ ...ql, ...baseline.ql }).filter((k) => (ql[k] ?? null) !== (baseline.ql[k] ?? null)).length;
  const changedMetrics = fw.metrics.filter((m) => (now.scores.get(m.code) ?? 0) !== (today.scores.get(m.code) ?? 0));
  const reset = () => {
    setFacts(baseline.facts);
    setQl(baseline.ql);
    setNirf(baseline.nirf);
  };
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title={t("insights.simTitle")}
          description={t("insights.simIntro")}
          action={
            <Button type="button" size="sm" variant="secondary" onClick={reset} data-testid="sim-reset">
              {t("insights.simReset")}
            </Button>
          }
        />
        <CardBody className="grid gap-3 sm:grid-cols-3" aria-live="polite">
          <StatTile label={t("iqac.cgpaLabel")} value={<span data-testid="sim-cgpa">{now.cgpa.toFixed(2)}</span>} tone="accent" hint={t("insights.simTodayDelta", { value: today.cgpa.toFixed(2), delta: signed(now.cgpa - today.cgpa) })} />
          <StatTile label={t("iqac.gradeLabel")} value={<span data-testid="sim-grade">{now.grade}</span>} hint={now.nextBand ? t("iqac.nextBandLine", { distance: now.nextBand.distance.toFixed(2), grade: now.nextBand.grade, min: now.nextBand.min.toFixed(2) }) : t("iqac.topBand")} />
          <StatTile label={t("insights.simNirfTitle")} value={fmt(nirfNow?.projected ?? null)} hint={nirfNow?.band ? t(`insights.nirfBand.${nirfNow.band.code}` as TranslationKey) : (ranking?.noEstimate ?? t("insights.nirfNoData"))} />
          <p className="text-sm text-fg-muted sm:col-span-3">{t("insights.simChanged", { n: changedFacts })}</p>
        </CardBody>
      </Card>

      {changedMetrics.length ? <ChangedMetricsCard metrics={changedMetrics} today={today.scores} now={now.scores} /> : null}

      {groups.map((g) => (
        <CriterionInputs key={g.code} group={g} today={today.criteria.find((c) => c.code === g.code)?.score} now={now.criteria.find((c) => c.code === g.code)?.score} baseline={baseline.facts} facts={facts} ql={ql} onFact={(k, v) => setFacts((f) => holdParts(NAAC_WHOLES, { ...f, [k]: v }, k))} onScore={(code, v) => setQl((q) => ({ ...q, [code]: v }))} />
      ))}

      {nirf ? <NirfSimulatorCard baseline={baseline.nirf} today={nirfToday} now={nirfNow} nirf={nirf} basis={ranking} onChange={setNirf} /> : null}

      <SaveScenarioCard action={saveNaacScenarioAction} canSave={canSave}>
        <input type="hidden" name="back" value={back} />
        <input type="hidden" name="cycleId" value={cycleId} />
        <input type="hidden" name="inputs" value={JSON.stringify({ facts: holdParts(NAAC_WHOLES, facts), ql, nirf: nirf ? holdParts(NIRF_PART_WHOLES, nirf) : nirf })} />
      </SaveScenarioCard>
    </div>
  );
}

/** The metrics whose score the typed figures move, today's beside the simulated one. */
function ChangedMetricsCard({ metrics, today, now }: { metrics: NaacMetric[]; today: Map<string, number | null>; now: Map<string, number | null> }) {
  const t = useT();
  return (
    <Card>
      <CardHeader title={t("insights.simCompareScores")} />
      <CardBody>
        <ul className="space-y-1 text-sm" data-testid="sim-changed-metrics">
          {metrics.map((m) => (
            <li key={m.code} className="flex flex-wrap items-baseline justify-between gap-2">
              <span>
                <span className="font-mono text-fg-muted">{m.code}</span> {m.text}
              </span>
              <Badge tone={(now.get(m.code) ?? 0) > (today.get(m.code) ?? 0) ? "ok" : "warn"}>
                {fmt(today.get(m.code))} → {fmt(now.get(m.code))}
              </Badge>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

type CriterionGroup = { code: string; name: string; keys: string[]; ql: NaacMetric[] };

/** One criterion's inputs: the figures its formulas read, and the scores of its described metrics. */
function CriterionInputs({ group: g, today, now, baseline, facts, ql, onFact, onScore }: { group: CriterionGroup; today: number | undefined; now: number | undefined; baseline: Facts; facts: Facts; ql: Record<string, number | null>; onFact: (key: string, value: number | null) => void; onScore: (code: string, value: number | null) => void }) {
  const t = useT();
  return (
    <Card>
      <CardHeader title={g.code + ". " + g.name} description={t("insights.simCriterionLine", { today: fmt(today), now: fmt(now) })} />
      <CardBody className="space-y-4">
        {g.keys.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {g.keys.map((k) => {
              const base = baseline[k] ?? null;
              const isMean = k === "sssMean";
              return <NumberWithSlider key={k} id={k} label={t(`iqac.fact.${k}` as TranslationKey)} value={facts[k] ?? null} today={base} max={isMean ? 4 : Math.max(10, Math.ceil((base ?? 0) * 2) + 10)} step={isMean ? 0.1 : 1} hint={t("insights.simTodayValue", { value: String(base ?? "—") })} onChange={(v) => onFact(k, v)} />;
            })}
          </div>
        ) : null}
        {g.ql.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {g.ql.map((m) => (
              <SelectField key={m.code} label={m.code + " " + t("insights.simQualTitle")} hint={m.text} value={ql[m.code] === null || ql[m.code] === undefined ? "" : String(ql[m.code])} onChange={(e) => onScore(m.code, e.target.value === "" ? null : Number(e.target.value))} data-testid={`sim-ql-${m.code}`}>
                <option value="">{t("insights.simUnscored")}</option>
                {QL_STEPS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </SelectField>
            ))}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
