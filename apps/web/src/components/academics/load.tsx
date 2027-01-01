import { AICTE_NORM_YEARS, aicteNormsCover, type AcademicsSettings, type HodHome } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { todayKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { LOAD_KEY } from "./parts";

/**
 * A teacher's weekly hours and a department's teachers, in the same words on the office's, the head's, the principal's and
 * the teacher's own page (23 December 2026). Of other duties only that there are some is said, never which.
 */

type Ratio = HodHome["ratio"][number];
type Load = Pick<HodHome["load"][number], "state" | "norm" | "short" | "otherDuties">;

const loadWord = (t: Translate, l: Load) => (l.short && l.norm ? t("academics.loadShort", { short: l.short, norm: l.norm }) : t(LOAD_KEY[l.state]!));

export function LoadWords({ t, load }: { t: Translate; load: Load & { hours: number } }) {
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      <span className="tabular-nums text-fg-muted">{t("academics.hoursWeek", { n: load.hours })}</span>
      {load.otherDuties ? <span className="text-fg-muted">{t("academics.otherDuties")}</span> : null}
      <Badge tone={load.state === "WITHIN" ? "ok" : load.state === "OVER" ? "danger" : "warn"}>{loadWord(t, load)}</Badge>
    </span>
  );
}

/** Under the teacher's own hours: short of what is asked, or the range the hours are held to. */
export function loadHint(t: Translate, load: Load, band: AcademicsSettings): string {
  const min = load.norm ?? band.loadMinHours;
  const range = { min, max: Math.max(band.loadMaxHours, min) };
  const word = load.short ? loadWord(t, load) : t(load.state === "UNDER" ? "qaInterface.loadUnderRange" : load.state === "OVER" ? "qaInterface.loadOverRange" : "qaInterface.loadWithinRange", range);
  return load.otherDuties ? `${word} · ${t("academics.otherDuties")}` : word;
}

export function TeachersNeeded({ t, ratio: r }: { t: Translate; ratio: Ratio }) {
  const judged = r.needed !== undefined;
  // Students with nobody to teach them keep the warning; a department with neither has nothing to compare.
  const nobody = r.students === 0 && r.faculty === 0 && !r.needed;
  return (
    <span className="flex flex-wrap items-center gap-2 text-fg-muted">
      <span className="tabular-nums">{judged ? t("academics.teachersLine", { seats: r.seats ?? 0, students: r.students, needed: r.needed!, faculty: r.faculty }) : t("academics.ratioLine", { students: r.students, faculty: r.faculty, per: r.perFaculty ?? "—" })}</span>
      {nobody ? null : <Badge tone={r.withinNorm ? "ok" : "warn"}>{judged ? (r.short ? t("academics.teachersShort", { n: r.short }) : t("academics.teachersEnough")) : t(r.withinNorm ? "academics.ratioWithin" : "academics.ratioOver", { norm: r.norm })}</Badge>}
      {r.visiting ? <span className="basis-full text-sm">{t("academics.teachersVisiting", r.visiting)}</span> : null}
    </span>
  );
}

const session = (year: number) => `${year}-${String((year + 1) % 100).padStart(2, "0")}`;

/** What the numbers of teachers needed rest on, once under the list. */
export function TeachersNotes({ t, ratios, zone }: { t: Translate; ratios: readonly Ratio[]; zone: string }) {
  const judged = ratios.filter((r) => r.needed !== undefined);
  if (!judged.length) return null;
  const today = todayKey(zone);
  const year = Number(today.slice(0, 4)) - (today.slice(5) < "06-01" ? 1 : 0);
  return (
    <div className="space-y-1 text-sm text-fg-muted">
      <p>{t("academics.teachersCounted")}</p>
      {judged.some((r) => r.quarterFewer) ? <p>{t("academics.teachersQuarterFewer")}</p> : null}
      {judged.some((r) => r.quarterFewer === null) ? <p>{t("academics.teachersAdmissionsNotKnown")}</p> : null}
      {aicteNormsCover(year) ? null : <p>{t("academics.teachersNormsOld", { from: session(AICTE_NORM_YEARS.from), to: session(AICTE_NORM_YEARS.to) })}</p>}
    </div>
  );
}
