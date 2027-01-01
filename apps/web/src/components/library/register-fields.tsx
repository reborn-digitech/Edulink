import { LIBRARY_COPY_SOURCES, LIBRARY_DESK_STATUSES, type LibraryTitleView } from "@edulink/contracts";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { ActionForm } from "@/components/ui/action-form";
import { db } from "@/lib/db";
import type { Translate } from "@/lib/i18n/dictionary";
import { COPY_STATUS_KEY, SOURCE_KEY } from "@/lib/library-words";
import { copyFoundAction, copySaveAction } from "@/app/(app)/library/actions";
import { day, money } from "./parts";

/**
 * What a college's accession register keeps of a book and of each copy (29 Dec 2026; CAMPUS-04), on the desk's forms:
 * the title's edition and department, and a copy's date, price, source, supplier and bill.
 */
export type DepartmentChoice = { id: string; name: string };
export const departmentsOf = (schoolId: string): Promise<DepartmentChoice[]> => db.department.findMany({ where: { schoolId }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true } });

export function CollegeTitleFields({ t, departments, edition = "", departmentId = "" }: { t: Translate; departments: readonly DepartmentChoice[]; edition?: string; departmentId?: string }) {
  return (
    <>
      <TextField name="edition" label={t("library.fieldEdition")} maxLength={60} defaultValue={edition} />
      <SelectField name="departmentId" label={t("library.fieldDepartment")} defaultValue={departments.some((d) => d.id === departmentId) ? departmentId : ""}>
        <option value="">{t("library.wholeCollege")}</option>
        {departments.map((d) => (
          <option key={d.id} value={d.id}>{d.name}</option>
        ))}
      </SelectField>
    </>
  );
}

type Copy = LibraryTitleView["copies"][number];
export function CopyFactFields({ t, copy, hint }: { t: Translate; copy?: Copy; hint?: string }) {
  return (
    <>
      <DateField name="receivedOn" label={t("library.colReceivedOn")} hint={hint} defaultValue={copy?.receivedOn ?? ""} />
      <TextField name="price" label={t("library.colPriceRupees")} inputMode="decimal" maxLength={14} defaultValue={copy?.pricePaise == null ? "" : String(copy.pricePaise / 100)} />
      <SelectField name="source" label={t("library.fieldSource")} defaultValue={copy?.source ?? ""}>
        <option value="">{t("library.notOnRecord")}</option>
        {LIBRARY_COPY_SOURCES.map((s) => (
          <option key={s} value={s}>{t(SOURCE_KEY[s])}</option>
        ))}
      </SelectField>
      <TextField name="supplier" label={t("library.fieldSupplier")} maxLength={120} defaultValue={copy?.supplier ?? ""} />
      <TextField name="billRef" label={t("library.fieldBill")} maxLength={60} defaultValue={copy?.billRef ?? ""} />
    </>
  );
}

/** One copy's line of the register under it, and for the desk the form that corrects it. */
export function CopyRegisterLine({ copy: c, t, locale, back, canWrite }: { copy: Copy; t: Translate; locale: string; back: string; canWrite: boolean }) {
  const facts = [
    c.receivedOn ? t("library.receivedOn", { date: day(c.receivedOn, locale) }) : t("library.noDateYet"),
    c.pricePaise == null ? t("library.noPriceYet") : money(c.pricePaise, locale),
    c.source ? t(SOURCE_KEY[c.source]) : null,
    c.supplier,
    c.billRef ? t("library.billShort", { bill: c.billRef }) : null,
    c.withdrawnOn ? t("library.withdrawnOn", { date: day(c.withdrawnOn, locale) }) : null,
    c.withdrawnReason,
  ].filter(Boolean);
  return (
    <div className="w-full space-y-2">
      <p className="text-xs text-fg-muted">{facts.join(" · ")}</p>
      {canWrite && c.missingSince && (c.status === "AVAILABLE" || c.status === "REPAIR") ? (
        <ActionForm action={copyFoundAction}>
          <input type="hidden" name="copyId" value={c.id} />
          <input type="hidden" name="back" value={back} />
          <Button type="submit" size="sm" variant="secondary">{t("library.foundButton")}</Button>
        </ActionForm>
      ) : null}
      {canWrite ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium text-accent-strong">
            {t("library.correctCopy")}
            <span className="sr-only">: {c.accession}</span>
          </summary>
          <ActionForm action={copySaveAction} className="mt-2 grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="copyId" value={c.id} />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="version" value={c.version} />
            <input type="hidden" name="drawnStatus" value={c.status} />
            <TextField name="accession" label={t("library.accession")} required maxLength={30} defaultValue={c.accession} />
            <TextField name="rack" label={t("library.fieldRack")} maxLength={40} defaultValue={c.rack} />
            {c.status === "ISSUED" ? null : (
              <SelectField name="status" label={t("library.copyState")} defaultValue={c.status}>
                {LIBRARY_DESK_STATUSES.map((s) => (
                  <option key={s} value={s}>{t(COPY_STATUS_KEY[s])}</option>
                ))}
              </SelectField>
            )}
            <CopyFactFields t={t} copy={c} />
            {c.status === "ISSUED" ? null : <DateField name="withdrawnOn" label={t("library.fieldWithdrawnOn")} hint={t("library.withdrawnOnHint")} defaultValue={c.withdrawnOn ?? ""} />}
            {c.status === "ISSUED" ? null : <TextField name="withdrawnReason" label={t("library.fieldWithdrawnReason")} hint={t("library.withdrawnHint")} maxLength={200} defaultValue={c.withdrawnReason ?? ""} />}
            <div className="flex items-end">
              <Button type="submit" size="sm" variant="secondary">{t("library.saveCopy")}</Button>
            </div>
          </ActionForm>
        </details>
      ) : null}
    </div>
  );
}
