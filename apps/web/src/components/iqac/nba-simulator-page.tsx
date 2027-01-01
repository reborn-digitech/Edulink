import Link from "next/link";
import type { ReactNode } from "react";
import type { NbaSimulation, ScenarioCompare } from "@edulink/contracts";
import { AccessError } from "@/lib/access-error";
import { RuleRefusal } from "@/lib/rule-refusal";
import { compareScenarios, listScenarios, nbaInsights, nbaWhatIfPage, programmeNames, simulateNbaDoor } from "@/lib/iqac-insights";
import { nbaDepartments } from "@/lib/council-filings";
import type { Translate } from "@/lib/i18n/dictionary";
import type { ActiveContext } from "@/lib/session";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { EmptyState } from "@/components/ui/states";
import { IqacFlash } from "@/components/iqac/parts";
import { InsightsNotAScore, NbaFormatLine, NbaInsightsSection } from "@/components/iqac/insights";
import { NbaReportSimulator, NbaSimulator } from "@/components/iqac/simulator";
import { ScenarioPanel } from "@/components/iqac/scenarios";
import { schoolZone } from "@/lib/school-zone";

export type SimulatorQuery = { cycle?: string; kind?: string; year?: string; departmentId?: string; programmeId?: string; load?: string; insights?: string; a?: string; b?: string; ok?: string; error?: string };

/** A scenario-reading call that may be refused (a stale id in the address): the refusal's sentence instead of a 500. */
export async function orRefusal<T>(t: Translate, work: () => Promise<T>): Promise<{ value: T | null; refusal: string | null }> {
  try {
    return { value: await work(), refusal: null };
  } catch (error) {
    if (!(error instanceof AccessError) && !(error instanceof RuleRefusal)) throw error;
    return { value: null, refusal: t(error.key) };
  }
}

/** What two sets of figures must share to stand side by side on the present format: the format, the course and the year. */
const rulesOf = (s: NbaSimulation): string => ("format" in s.inputs ? `${s.inputs.format}|${s.inputs.programmeId}|${s.year}` : "FORMER");

/** The simulator of what was opened: a course's report on the Board's present format, or a department's by the former rules, whichever the figures are of. */
function SimulatorOf({ of, initial, names, back, canSave }: { of: NbaSimulation; initial: NbaSimulation; names: Record<string, string>; back: string; canSave: boolean }) {
  if ("format" in of.inputs) return "format" in initial.inputs ? <NbaReportSimulator baseline={of.inputs} initial={initial.inputs} typedItems={of.typedItems ?? []} year={of.year} departmentId={of.departmentId} names={names} back={back} canSave={canSave} /> : null;
  return "format" in initial.inputs ? null : <NbaSimulator baseline={of.inputs} initial={initial.inputs} year={of.year} departmentId={of.departmentId} back={back} canSave={canSave} />;
}

/** The SAR's simulator for one department and year, or for one course where the Board's present format is open: the desk's here, the HOD's at /hod/nba/simulator. */
export async function NbaSimulatorPage({ ctx, t, locale, query, here, header, canSave }: { ctx: ActiveContext; t: Translate; locale: string; query: SimulatorQuery; here: string; header: ReactNode; canSave: boolean }) {
  // No year asked: the latest with a report, else the filing default (A3-journeys-34).
  const year = Number(query.year) >= 2000 && Number(query.year) <= 2100 ? Number(query.year) : undefined;
  const programmes = await nbaWhatIfPage(ctx);
  // A department with no such course, as one of diplomas, keeps its own page and what it saved: never another department's course.
  const programmeId = query.programmeId || (query.departmentId ? programmes.find((p) => p.departmentId === query.departmentId) : programmes[0])?.id;
  const opened = await orRefusal(t, () => simulateNbaDoor(ctx, programmeId && programmes.length ? { year, programmeId } : { year, departmentId: query.departmentId || undefined }));
  if (!opened.value) {
    return (
      <div className="space-y-5">
        {header}
        <EmptyState title={opened.refusal ?? t("insights.simNoEngineering")} action={<Button asChild size="sm" variant="secondary"><Link href={ctx.role === "HOD" ? "/hod/nba" : "/iqac/documents"}>{t("councilFilings.backToDocuments")}</Link></Button>} />
      </div>
    );
  }
  const today = opened.value;
  // A course's page keeps its course, also while that course's format is shut and its department's figures are shown.
  const course = programmes.length ? programmeId : undefined;
  const where = course ? `&programmeId=${course}` : ctx.role === "HOD" ? "" : `&departmentId=${today.departmentId}`;
  const base = `${ctx.role === "HOD" ? "" : "kind=nba&"}year=${today.year}${where}`;
  const back = `${here}?${base}`;
  const [loaded, list, compare, shown, departments] = await Promise.all([
    query.load ? orRefusal(t, () => simulateNbaDoor(ctx, { scenarioId: query.load })) : Promise.resolve(null),
    listScenarios(ctx, { kind: "NBA", year: today.year, ...(today.programmeId ? { programmeId: today.programmeId } : { departmentId: today.departmentId }) }),
    query.a && query.b ? orRefusal<ScenarioCompare>(t, () => compareScenarios(ctx, query.a!, query.b!)) : Promise.resolve(null),
    query.insights ? orRefusal(t, () => nbaInsights(ctx, { scenarioId: query.insights })) : Promise.resolve(null),
    ctx.role === "HOD" || !ctx.schoolId ? Promise.resolve([]) : nbaDepartments(ctx.schoolId),
  ]);
  // A scenario saved on the other rules is shown by its own, beside its own figures of today, and to read only: it cannot be saved as this page's.
  const other = !!loaded?.value && rulesOf(loaded.value) !== rulesOf(today);
  const own = other ? ((await orRefusal(t, () => simulateNbaDoor(ctx, loaded!.value!.programmeId ? { year: loaded!.value!.year, programmeId: loaded!.value!.programmeId } : { year: loaded!.value!.year, departmentId: loaded!.value!.departmentId }))).value ?? loaded!.value!) : today;
  // Where its course is on another format now, there is nothing of today's to set beside it.
  const beside = rulesOf(own) === rulesOf(loaded?.value ?? today) ? own : loaded!.value!;
  const names = "format" in beside.inputs && ctx.schoolId ? Object.fromEntries(await programmeNames(ctx.schoolId, beside.inputs)) : {};
  const refusal = loaded?.refusal ?? compare?.refusal ?? shown?.refusal ?? null;
  return (
    <div className="space-y-5" id="top">
      {header}
      {refusal ? <IqacFlash error={refusal} /> : null}
      <InsightsNotAScore t={t} />
      <Card>
        <CardBody className="pt-5">
          <form method="get" action={here} className="grid gap-3 sm:grid-cols-4 sm:items-start">
            {ctx.role === "HOD" ? null : <input type="hidden" name="kind" value="nba" />}
            <TextField name="year" type="number" min={2000} max={2100} label={t("iqac.yearField")} hint={t("iqac.yearHint")} defaultValue={today.year} />
            {course ? (
              <SelectField name="programmeId" label={t("insights.nbaNew.programme")} defaultValue={course} className="sm:col-span-2">
                {programmes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} · {p.name}
                  </option>
                ))}
              </SelectField>
            ) : departments.length ? (
              <SelectField name="departmentId" label={t("insights.simDepartment")} defaultValue={today.departmentId}>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} · {d.name}
                  </option>
                ))}
              </SelectField>
            ) : null}
            <Button type="submit" variant="secondary" className={BESIDE_BOX}>
              {t("insights.simShow")}
            </Button>
          </form>
        </CardBody>
      </Card>
      {loaded?.value ? <p className="text-sm font-medium">{t("insights.scenarioBanner", { name: list.items.find((s) => s.id === query.load)?.name ?? "" })}</p> : null}
      {other ? <p className="text-sm">{t(beside.format ? "insights.nbaNew.presentLoaded" : "insights.nbaNew.formerLoaded")}</p> : null}
      <NbaFormatLine t={t} format={beside.format} />
      <SimulatorOf key={query.load ?? `today:${today.programmeId ?? today.departmentId}:${today.year}`} of={beside} initial={loaded?.value ?? today} names={names} back={back} canSave={canSave && !other} />
      <ScenarioPanel t={t} locale={locale} zone={await schoolZone(ctx.schoolId)} list={list} base={base} back={back} compare={compare?.value ?? null} />
      {shown?.value ? <NbaInsightsSection t={t} insights={shown.value} role={ctx.role} locale={locale} zone={await schoolZone(ctx.schoolId)} simulatorHref={null} /> : null}
    </div>
  );
}
