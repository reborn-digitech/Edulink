import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/field";
import { BESIDE_BOX, BESIDE_BUTTON } from "@/components/ui/field-class";
import type { Translate } from "@/lib/i18n/dictionary";

export const NUMBER = "px-3 py-2 text-right tabular-nums";
export const HEAD = "px-3 py-2";

/** The day the figures are counted on, in the address, so that the page and its download are of one day. */
export function DayForm({ t, day, today, keep = {} }: { t: Translate; day: string; today: string; /** What else the address holds. */ keep?: Record<string, string> }) {
  return (
    <form method="get" className="flex flex-wrap items-start gap-2">
      {Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <DateField label={t("posts.dayField")} name="day" max={today} defaultValue={day} className={BESIDE_BUTTON} />
      <Button type="submit" variant="secondary" className={BESIDE_BOX}>{t("posts.dayButton")}</Button>
    </form>
  );
}

/** A day of the address that is no day, or still to come, is read as today. */
export const dayOf = (raw: unknown, today: string): string | undefined => (typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw) && raw <= today && !Number.isNaN(Date.parse(raw)) ? raw : undefined);
