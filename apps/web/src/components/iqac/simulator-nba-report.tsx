"use client";

import { useMemo, useState } from "react";
import { NBA_ITEMS, NBA_TYPED_FIGURES, type NbaTypedFigure, type NbaWhatIf } from "@edulink/contracts";
import { nbaFigureKey, nbaFigures, nbaWhatIfOver, nbaWhatIfTotals, withNbaFigure, type NbaFigureAt } from "@/lib/nba-what-if";
import { useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TextField } from "@/components/ui/field";
import { saveNbaScenarioAction } from "@/app/(app)/iqac/simulator/actions";
import { fmt, SaveScenarioCard, signed } from "./simulator-parts";

const GROUPS = ["OWN", "OTHER", "RESULTS", "TEACHERS", "FIRST_YEAR"] as const;
type Group = (typeof GROUPS)[number];
const groupOf = (at: NbaFigureAt, own: string): Group => (at.of === "TEACHERS" || at.of === "FIRST_YEAR" ? at.of : "performance" in at.of ? "RESULTS" : at.of.programmeId === own ? "OWN" : "OTHER");
const session = (year: number) => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;

/**
 * The what-if of one course's report on the Board's present format: every figure its items read, grouped as the report
 * groups them, and the marks the college gives itself. The marks are nba-rules.ts's, so that nothing changed shows the
 * report's own. An open item has no mark, here as there. `names`: the courses' codes by id.
 */
export function NbaReportSimulator({ baseline, initial, typedItems, year, departmentId, names, back, canSave }: { baseline: NbaWhatIf; initial: NbaWhatIf; typedItems: string[]; year: number; departmentId: string; names: Record<string, string>; back: string; canSave: boolean }) {
  const t = useT();
  const [inputs, setInputs] = useState<NbaWhatIf>(initial);
  const today = useMemo(() => nbaWhatIfTotals(year, baseline, typedItems), [year, baseline, typedItems]);
  const now = useMemo(() => nbaWhatIfTotals(year, inputs, typedItems), [year, inputs, typedItems]);
  const over = useMemo(() => nbaWhatIfOver(inputs), [inputs]);
  const was = useMemo(() => new Map(nbaFigures(baseline).map((f) => [nbaFigureKey(f.at), f.value])), [baseline]);
  const figures = nbaFigures(inputs);
  const changed = (f: (typeof figures)[number]) => (was.get(nbaFigureKey(f.at)) ?? null) !== f.value;
  const word = (figure: string) => t(`nbaReport.figure.${figure}` as TranslationKey);
  const labelOf = (at: NbaFigureAt) => {
    const batch = typeof at.of === "object" && "programmeId" in at.of;
    const of = typeof at.of === "string" ? null : "performance" in at.of ? at.of.performance : at.of.programmeId === baseline.programmeId ? null : (names[at.of.programmeId] ?? "—");
    return [word(at.figure), of, batch ? t("insights.nbaNew.entered", { years: session(at.year) }) : session(at.year)].filter(Boolean).join(", ");
  };
  const setFigure = (at: NbaFigureAt, raw: string) => {
    const unit = Object.hasOwn(NBA_TYPED_FIGURES, at.figure) ? (NBA_TYPED_FIGURES as Record<string, NbaTypedFigure>)[at.figure]!.unit : "STUDENTS";
    const typed = Math.max(0, Number(raw));
    setInputs((i) => withNbaFigure(i, at, raw === "" ? null : unit === "GRADE_POINT" ? Math.min(10, typed) : unit === "HOURS" ? typed : Math.round(typed)));
  };
  const tile = (value: number) => t("insights.simTodayValue", { value: value.toFixed(2) });
  return (
    <div className="space-y-5" data-testid="nba-report-simulator">
      <Card>
        <CardHeader
          title={t("insights.simNbaTitle")}
          description={t("insights.nbaNew.simIntro")}
          action={
            <Button type="button" size="sm" variant="secondary" onClick={() => setInputs(baseline)} data-testid="sim-reset">
              {t("insights.simReset")}
            </Button>
          }
        />
        <CardBody className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3" aria-live="polite">
            <StatTile label={t("insights.simTotal")} value={<span data-testid="sim-total">{now.total.toFixed(2)}</span>} tone="accent" hint={t("insights.simTodayDelta", { value: `${today.total.toFixed(2)} / ${now.max}`, delta: signed(now.total - today.total) })} />
            <StatTile label={t("insights.nbaNew.workedOrTyped")} value={now.computed.toFixed(2)} hint={tile(today.computed)} />
            <StatTile label={t("insights.nbaNew.label.JUDGED")} value={now.self.toFixed(2)} hint={tile(today.self)} />
          </div>
          {now.open ? (
            <p className="text-sm text-fg-muted">
              <span className="font-medium text-fg" data-testid="sim-open">{t("insights.nbaNew.openCount", { n: now.open })}</span> {t("insights.nbaNew.openNote")}
            </p>
          ) : null}
          {over ? <p role="alert" className="text-sm text-danger" data-testid="sim-over">{t("insights.refusePartsOverWhole", { parts: over.parts.map(word).join(" + "), whole: word(over.whole), metric: `${over.item}, ${session(over.year)}` })}</p> : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("insights.nbaNew.itemsTitle")} />
        <CardBody>
          <ul className="space-y-1 text-sm">
            {now.items.map((i, n) => {
              if (!i.worked) return null;
              const a = today.items[n]!.marks;
              const b = i.marks;
              return (
                <li key={i.code} className="flex flex-wrap items-baseline justify-between gap-2" data-testid={`sim-item-${i.code}`}>
                  <span className="min-w-0 flex-1 basis-56">
                    <span className="font-mono text-fg-muted">{i.code}</span> <span lang="en">{i.text}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-fg-muted">{t(`insights.nbaNew.label.${i.label}` as TranslationKey)}</span>
                    <Badge tone={a === null || b === null || a === b ? "neutral" : b > a ? "ok" : "warn"}>{t("insights.nbaNew.itemLine", { from: fmt(a), to: fmt(b), most: i.most })}</Badge>
                  </span>
                </li>
              );
            })}
          </ul>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("insights.simFactsTitle")} />
        <CardBody className="space-y-3">
          {GROUPS.map((group) => {
            const of = figures.filter((f) => groupOf(f.at, baseline.programmeId) === group);
            if (!of.length) return null;
            const moved = of.filter(changed).length;
            return (
              <details key={group} open={group === "OWN"} className="rounded-[var(--radius-md)] border border-border p-3">
                <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
                  {t(`insights.nbaNew.group.${group}` as TranslationKey)}
                  {moved ? <span className="ml-2 font-normal text-fg-muted">{t("insights.nbaNew.figuresChanged", { n: moved })}</span> : null}
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {of.map((f) => {
                    const key = nbaFigureKey(f.at);
                    const before = was.get(key) ?? null;
                    return <TextField key={key} label={labelOf(f.at)} type="number" inputMode="decimal" min={0} step="any" value={f.value ?? ""} hint={before === null ? t("insights.nbaNew.blankHint") : t("insights.simTodayValue", { value: String(before) })} onChange={(e) => setFigure(f.at, e.target.value)} data-testid={`sim-figure-${key}`} />;
                  })}
                </div>
              </details>
            );
          })}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={t("insights.nbaNew.judgedTitle")} />
        <CardBody className="grid gap-3 sm:grid-cols-2">
          {NBA_ITEMS[inputs.format].filter((i) => i.markedBy === "JUDGED").map((i) => (
            <TextField
              key={i.code}
              label={i.code + " " + i.text + " (" + i.marks + ")"}
              type="number"
              inputMode="decimal"
              min={0}
              max={i.marks}
              step="any"
              value={inputs.judged[i.code] ?? ""}
              hint={baseline.judged[i.code] === undefined ? t("insights.nbaNew.blankHint") : t("insights.simTodayValue", { value: String(baseline.judged[i.code]) })}
              onChange={(e) =>
                setInputs((x) => {
                  const judged = { ...x.judged };
                  if (e.target.value === "") delete judged[i.code];
                  else judged[i.code] = Math.min(i.marks, Math.max(0, Number(e.target.value)));
                  return { ...x, judged };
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
        <input type="hidden" name="programmeId" value={baseline.programmeId} />
        <input type="hidden" name="inputs" value={JSON.stringify(inputs)} />
      </SaveScenarioCard>
    </div>
  );
}
