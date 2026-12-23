import type { InternalSheet } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import type { FormState } from "@/lib/form-state";
import type { Translate } from "@/lib/i18n/dictionary";

type Save = (previous: FormState, form: FormData) => Promise<FormState>;

/** Which college part of the course's table a test counts to; nothing to choose where there is one. */
export function PartSelect({ t, parts, value = "", className }: { t: Translate; parts: InternalSheet["parts"]; value?: string; className?: string }) {
  if (!parts || parts.length < 2) return null;
  return (
    <SelectField label={t("academics.fieldCountsTowards")} name="partKey" defaultValue={value} className={className}>
      <option value="">{t("academics.notPlaced")}</option>
      {parts.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
    </SelectField>
  );
}

/**
 * The college parts of a course with its own table of marks, how much of each is filled, and what each test counts
 * to. The weight can be corrected here too: tests set before the office gave the course its table fitted another total.
 */
export function MarksParts({ t, sheet, save }: { t: Translate; sheet: InternalSheet; save: Save }) {
  const { parts } = sheet;
  if (!parts) return null;
  if (!parts.length) return <p className="text-sm text-fg-muted">{t("academics.noCollegePart")}</p>;
  const nameOf = (key: string | null | undefined) => parts.find((p) => p.key === key)?.name;
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-fg">{t("academics.courseTableTitle")}</h3>
      <ul className="flex flex-wrap gap-x-8 gap-y-3">
        {parts.map((p) => (
          <li key={p.key}>
            <span className="block text-sm text-fg-muted">{p.name}</span>
            <span className="text-xl font-semibold tabular-nums text-fg">{t("academics.partPlacedOf", { placed: p.placed, max: p.max })}</span>
          </li>
        ))}
      </ul>
      <ul className="divide-y divide-border text-sm">
        {sheet.components.map((k) => (
          <li key={k.id} className="flex flex-wrap items-end justify-between gap-3 py-2">
            <span>
              <span className="font-medium text-fg">{k.name}</span>{" "}
              {k.partKey ? <span className="text-fg-muted">{t("academics.countsTowards", { part: nameOf(k.partKey) ?? "" })}</span> : <Badge tone="warn">{t("academics.notPlaced")}</Badge>}
            </span>
            {sheet.canEnter && (!k.released || !k.partKey) ? (
              <ActionForm action={save} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="offeringId" value={sheet.offeringId} />
                <input type="hidden" name="id" value={k.id} />
                <input type="hidden" name="name" value={k.name} />
                <input type="hidden" name="kind" value={k.kind} />
                <input type="hidden" name="maxMarks" value={k.maxMarks} />
                <input type="hidden" name="coCodes" value={k.coCodes.join(" ")} />
                <PartSelect t={t} parts={parts} value={k.partKey ?? ""} />
                {k.released ? <input type="hidden" name="weight" value={k.weight} /> : <TextField label={t("academics.fieldWeight")} name="weight" type="number" min={1} max={200} defaultValue={k.weight} />}
                <Button type="submit" size="sm" variant="secondary" aria-label={t("academics.savePlace", { test: k.name })}>{t("academics.saveMarks")}</Button>
              </ActionForm>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
