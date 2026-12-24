import { ADMISSION_BASES, EXAM_SYSTEMS, MOTHER_TONGUES, PROGRAMME_MODES, type AcademicsStructure } from "@edulink/contracts";
import { LANGUAGE_KEY } from "@/components/pupil-record-words";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { saveProgrammeReturnAction } from "@/app/(app)/admin/academics/actions";
import { ChangeLink, EditBox } from "./entry-edit";

type Programme = AcademicsStructure["programmes"][number];

function LanguageTicks({ t, name, label, chosen }: { t: Translate; name: string; label: string; chosen: readonly string[] }) {
  return (
    <fieldset className="sm:col-span-3">
      <legend className="text-sm font-medium text-fg">{label}</legend>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {MOTHER_TONGUES.map((l) => (
          <label key={l} className="inline-flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="size-5" name={name} value={l} defaultChecked={chosen.includes(l)} />
            {t(LANGUAGE_KEY[l])}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** What the yearly national return asks of a programme beside its level and years: what is said, what is still missing, and the form. */
export function ProgrammeReturn({ t, programme: p, canEdit, open, page }: { t: Translate; programme: Programme; canEdit: boolean; open: boolean; page: string }) {
  const word = (list: string, code: string) => t(`academics.${list}${code}` as TranslationKey);
  const languages = (list: readonly (keyof typeof LANGUAGE_KEY)[] | undefined) => (list?.length ? list.map((l) => t(LANGUAGE_KEY[l])).join(", ") : null);
  const facts: [TranslationKey, string | null][] = [
    ["academics.fieldStartYear", p.startYear ? String(p.startYear) : null],
    ["academics.fieldMode", word("mode", p.mode ?? "REGULAR")],
    ["academics.fieldExamSystem", p.examSystem ? word("examSystem", p.examSystem) : null],
    ["academics.fieldAdmissionBasis", p.admissionBasis ? word("admissionBasis", p.admissionBasis) : null],
    ["academics.fieldTeachingIn", languages(p.languages?.teaching)],
    ["academics.fieldExaminationIn", languages(p.languages?.examination)],
  ];
  const missing = facts.filter(([, v]) => v === null).map(([k]) => t(k));
  const options = (list: string, codes: readonly string[]) => codes.map((c) => <option key={c} value={c}>{word(list, c)}</option>);
  return (
    <>
      <p className="break-words text-fg-muted">
        {facts.filter(([, v]) => v !== null).map(([k, v]) => `${t(k)}: ${v}`).join(" · ")}
        {canEdit && !open ? <> · <ChangeLink t={t} href={`${page}?return=${p.id}`} name={t("academics.returnFactsOf", { code: p.code })} /></> : null}
      </p>
      {canEdit && missing.length ? <p className="break-words text-fg-muted">{t("academics.returnFactsMissing", { facts: missing.join(", ") })}</p> : null}
      {canEdit && open ? (
        <EditBox t={t} name={t("academics.returnFactsOf", { code: p.code })} back={page}>
          <p className="text-fg-muted">{t("academics.returnFactsHint")}</p>
          <ActionForm action={saveProgrammeReturnAction} className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="id" value={p.id} />
            <TextField label={t("academics.fieldStartYear")} name="startYear" type="number" min={1800} max={2100} defaultValue={p.startYear ?? ""} />
            <SelectField label={t("academics.fieldMode")} name="mode" defaultValue={p.mode ?? "REGULAR"}>{options("mode", PROGRAMME_MODES)}</SelectField>
            <SelectField label={t("academics.fieldExamSystem")} name="examSystem" defaultValue={p.examSystem ?? ""}>
              <option value="">{t("academics.factNotSaid")}</option>
              {options("examSystem", EXAM_SYSTEMS)}
            </SelectField>
            <SelectField label={t("academics.fieldAdmissionBasis")} name="admissionBasis" defaultValue={p.admissionBasis ?? ""}>
              <option value="">{t("academics.factNotSaid")}</option>
              {options("admissionBasis", ADMISSION_BASES)}
            </SelectField>
            <LanguageTicks t={t} name="teaching" label={t("academics.fieldTeachingIn")} chosen={p.languages?.teaching ?? []} />
            <LanguageTicks t={t} name="examination" label={t("academics.fieldExaminationIn")} chosen={p.languages?.examination ?? []} />
            <div>
              <Button type="submit" size="sm">{t("common.save")}</Button>
            </div>
          </ActionForm>
        </EditBox>
      ) : null}
    </>
  );
}
