import { NATIONAL_RANK_CATEGORIES, LONG_APPROVAL, type AicteSheet, type AicteTypedPart } from "@edulink/contracts";
import type { ReactNode } from "react";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { sessionLabel } from "@/lib/approvals";
import { rankList } from "@/lib/aicte-typed";
import type { Translate } from "@/lib/i18n/dictionary";
import { aicteTypedAction } from "./actions";

/** What the office and the quality desk type for one session's sheet, a form a part: each keeps what was typed when it is refused, and every box left empty takes that part away (29 December 2026). */
type Of = { t: Translate; s: AicteSheet };

function PartForm({ s, part, title, save, children }: Pick<Of, "s"> & { part: AicteTypedPart; title: string; save: string; children: ReactNode }) {
  return (
    <ActionForm key={s.typed?.versions[part]} action={aicteTypedAction} className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label={title}>
      <input type="hidden" name="session" value={s.session} />
      <input type="hidden" name="part" value={part} />
      <input type="hidden" name="version" value={s.typed?.versions[part] ?? ""} />
      <h3 className="font-semibold sm:col-span-2 lg:col-span-4">{title}</h3>
      {children}
      <div className="self-end sm:col-span-2 lg:col-span-4">
        <Button type="submit" size="sm" variant="secondary">{save}</Button>
      </div>
    </ActionForm>
  );
}

export function BooksForm({ t, s }: Of) {
  return (
    <PartForm s={s} part="books" title={t("aicteSheet.booksForm")} save={t("aicteSheet.booksSave")}>
      {(["titles", "volumes", "journals", "eJournals"] as const).map((k) => (
        <TextField key={k} name={k} type="number" min={0} step={1} label={t(`aicteSheet.book.${k}`)} defaultValue={s.typed?.books?.[k]} />
      ))}
    </PartForm>
  );
}

export function MoneyForm({ t, s, part }: Of & { part: "charge" | "penalty" }) {
  const m = s.typed?.[part];
  return (
    <PartForm s={s} part={part} title={t(`aicteSheet.${part}Form`)} save={t(`aicteSheet.${part}Save`)}>
      <TextField name="amount" inputMode="decimal" label={t("aicteSheet.fieldAmount")} defaultValue={m ? String(m.amountPaise / 100) : undefined} />
      <TextField name="reference" maxLength={120} label={t("aicteSheet.fieldReference")} defaultValue={m?.reference || undefined} />
      <DateField name="paidOn" label={t("aicteSheet.fieldPaidOn")} defaultValue={m?.paidOn ?? ""} />
      {part === "penalty" ? <TextAreaField name="reason" rows={2} maxLength={600} label={t("aicteSheet.fieldReason")} hint={t("aicteSheet.fieldReasonHint")} defaultValue={s.typed?.penalty?.reason} /> : null}
    </PartForm>
  );
}

export function RankForm({ t, s }: Of) {
  const r = s.typed?.rank;
  return (
    <PartForm s={s} part="rank" title={t("aicteSheet.rankForm")} save={t("aicteSheet.rankSave")}>
      <SelectField name="category" label={t("aicteSheet.fieldCategory")} defaultValue={r?.category ?? ""}>
        <option value="">{t("aicteSheet.notRanked")}</option>
        {NATIONAL_RANK_CATEGORIES.map((c) => <option key={c} value={c}>{rankList(t, c)}</option>)}
      </SelectField>
      <TextField name="rank" type="number" min={1} step={1} label={t("aicteSheet.fieldRank")} defaultValue={r?.rank} />
      <TextField name="year" type="number" min={2015} step={1} label={t("aicteSheet.fieldRankYear")} defaultValue={r?.year} />
    </PartForm>
  );
}

export function AdmissionsForm({ t, s }: Of) {
  return (
    <PartForm s={s} part="admittedPercent" title={t("aicteSheet.admissionsForm")} save={t("aicteSheet.admissionsSave")}>
      <p className="text-fg-muted sm:col-span-2 lg:col-span-4">{t("aicteSheet.admissionsHint")}</p>
      {Array.from({ length: LONG_APPROVAL.admissionYears }, (_, i) => s.session - 1 - i).map((y) => (
        <TextField key={y} name={`percent-${y}`} inputMode="decimal" label={t("aicteSheet.fieldPercent", { session: sessionLabel(y) })} defaultValue={s.typed?.admittedPercent?.[String(y)]} />
      ))}
    </PartForm>
  );
}
