"use client";

import { ENTRY_KIND_YEAR, ENTRY_KINDS, type EntryKind } from "@edulink/contracts";
import { SelectField } from "@/components/ui/field";
import { useT } from "@/lib/i18n";
import { entryKindWords } from "./entry-words";

/** The way of entry and the year of study joined. A way that leads into one year alone offers that year alone. */
export function EntryFields({ blank, years, kind, year, onChange, required }: { blank: string; years: number; kind: string; year: string; onChange: (kind: string, year: string) => void; required?: boolean }) {
  const t = useT();
  const only = ENTRY_KIND_YEAR[kind as EntryKind];
  // A year on record beyond the course's length is still shown, so that it is put right and not lost unseen.
  const offered = only ? [only] : Array.from({ length: Math.max(years, Number(year) || 0) }, (_, i) => i + 1);
  return (
    <>
      <SelectField label={t("academics.fieldEntryKind")} hint={t("academics.fieldEntryKindHint")} name="entryKind" required={required} defaultValue={kind} onChange={(e) => onChange(e.target.value, String(ENTRY_KIND_YEAR[e.target.value as EntryKind] ?? ""))}>
        <option value="">{blank}</option>
        {ENTRY_KINDS.map((k) => <option key={k} value={k}>{entryKindWords(t, k)}</option>)}
      </SelectField>
      <SelectField key={`joined ${kind}`} label={t("academics.fieldEntryYearOfStudy")} name="entryYearOfStudy" defaultValue={year} onChange={(e) => onChange(kind, e.target.value)}>
        {only ? null : <option value="">{t("academics.entryNotSaid")}</option>}
        {offered.map((y) => <option key={y} value={y}>{y}</option>)}
      </SelectField>
    </>
  );
}
