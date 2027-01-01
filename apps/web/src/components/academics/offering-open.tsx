import type { AcademicsStructure, Offering } from "@edulink/contracts";
import { CheckboxField, TextField } from "@/components/ui/field";
import type { Translate } from "@/lib/i18n/dictionary";

const TICK = "flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border border-border px-3 text-sm";

/** Who else may choose a course (ACAD-08): the tick opens it, and with no programme or year ticked it is open to all of them. */
export function OfferingOpenFields({ t, s, offering }: { t: Translate; s: AcademicsStructure; offering?: Offering }) {
  const open = offering?.openTo ?? null;
  const years = Math.max(1, ...s.programmes.map((p) => p.durationYears), ...(open?.years ?? []));
  // A programme closed since stays on the list while it is ticked: a save without it would leave none ticked, which opens the course to all.
  const programmes = [...s.programmes, ...(s.closedProgrammes ?? []).filter((p) => open?.programmeIds.includes(p.id))];
  return (
    <fieldset className="space-y-3 sm:col-span-4">
      <legend className="text-sm font-medium text-fg">{t("academics.openToLegend")}</legend>
      <CheckboxField name="openToOthers" value="1" defaultChecked={open !== null} label={t("academics.openToTick")} description={t("academics.openToBody")} />
      <div role="group" aria-label={t("academics.openProgrammes")} className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-fg-muted">{t("academics.openProgrammes")}</span>
        {programmes.map((p) => (
          <label key={p.id} className={TICK}>
            <input type="checkbox" name="openProgramme" value={p.id} defaultChecked={open?.programmeIds.includes(p.id) ?? false} className="size-5 accent-[var(--accent)]" />
            <span title={p.name}>{p.code}</span>
          </label>
        ))}
      </div>
      <div role="group" aria-label={t("academics.openYearsLegend")} className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-fg-muted">{t("academics.openYearsLegend")}</span>
        {Array.from({ length: years }, (_, i) => i + 1).map((y) => (
          <label key={y} className={TICK}>
            <input type="checkbox" name="openYear" value={y} defaultChecked={open?.years.includes(y) ?? false} className="size-5 accent-[var(--accent)]" />
            {y}
          </label>
        ))}
      </div>
      <TextField className="sm:max-w-xs" label={t("academics.fieldOpenSeats")} name="openSeats" type="number" min={1} max={2000} defaultValue={open?.seats ?? undefined} hint={t("academics.fieldOpenSeatsHint")} />
    </fieldset>
  );
}

/** "Open to: BCOM, BA · years of study: 2, 3 · from other programmes: 4, seats for them: 10", on the list of offerings. */
export function openWords(t: Translate, s: AcademicsStructure, o: Offering): string | null {
  if (!o.openTo) return null;
  const { programmeIds, years, seats } = o.openTo;
  const codes = [...s.programmes, ...(s.closedProgrammes ?? [])].filter((p) => programmeIds.includes(p.id)).map((p) => p.code);
  const taken = o.outside ?? 0;
  return t("academics.openLine", { who: [programmeIds.length ? codes.join(", ") : t("academics.openAllProgrammes"), years.length ? t("academics.openYears", { years: years.join(", ") }) : t("academics.openAllYears"), seats === null ? t("academics.openTaken", { taken }) : t("academics.openSeats", { taken, seats })].join(" · ") });
}
