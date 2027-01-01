import { TextField } from "@/components/ui/field";
import type { Translate } from "@/lib/i18n/dictionary";

/** The credits exactly, where lecture, tutorial and practical together do not give them (ACAD-05); empty is the three together. */
export function ExactCreditsField({ t, tenths = null, disabled }: { t: Translate; tenths?: number | null; disabled?: boolean }) {
  return <TextField label={t("academics.fieldExactCredits")} name="creditsExact" type="number" min={0} max={36} step={0.1} defaultValue={tenths === null ? "" : tenths / 10} disabled={disabled} hint={t("academics.fieldExactCreditsHint")} />;
}
