import Link from "next/link";
import { notFound } from "next/navigation";
import { SAFETY_FAULT_ITEMS, SAFETY_KINDS_WITH_PEOPLE, SAFETY_KINDS_WITH_POLICE, type SafetyEventKind, type SafetyEventView, type SafetyRegister } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateTimeField } from "@/components/ui/date-time-field";
import { CheckboxField, DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { Hidden } from "@/components/college-office/parts";
import { FileField } from "@/components/ui/file-field";
import { ModuleOff } from "@/components/module-off";
import { safetyEventAction } from "@/app/(app)/admin/safety-register/actions";
import { formatDateKey, localInputOf } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";

/** The pieces of the safety register's pages (29 Dec 2026): who may open them, the words of its lists, and its one form. */
export const SAFETY_PAGE = "/admin/safety-register";
export const kindWord = (t: Translate, kind: string) => t(`safetyRegister.kind.${kind}` as TranslationKey);
export const itemWord = (t: Translate, item: string) => t(`safetyRegister.item.${item}` as TranslationKey);

/** The caller, or `shut`: what the page shows in its place. */
export async function safetyKeeper() {
  const ctx = await requireRole("ADMIN", "PRINCIPAL", "WARDEN");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const shut = ctx.role === "WARDEN" && !(await isModuleOn(ctx.schoolId, "HOSTEL")) ? <ModuleOff page module="HOSTEL" t={t} college /> : null;
  return { ctx, t, locale, shut, warden: ctx.role === "WARDEN" };
}

export function StateBadge({ e, t, locale }: { e: Pick<SafetyEventView, "struck" | "closedOn">; t: Translate; locale: Locale }) {
  if (e.struck) return <Badge tone="neutral">{t("safetyRegister.stateStruck")}</Badge>;
  return e.closedOn ? <Badge tone="ok">{t("safetyRegister.stateClosed", { date: formatDateKey(e.closedOn, { dateStyle: "medium" }, locale) })}</Badge> : <Badge tone="warn">{t("safetyRegister.stateOpen")}</Badge>;
}

/** What the register is not for, first on every page that writes it. */
export function NotHere({ t, role }: { t: Translate; role: string | null }) {
  return (
    <div role="note" className="rounded-[var(--radius-md)] border border-border bg-surface-muted px-4 py-3 text-sm">
      <p>{t("safetyRegister.notHere")}</p>
      <p className="flex flex-wrap gap-x-5">
        <Link href={role === "WARDEN" ? "/hostel/incidents" : "/admin/incidents"} className="inline-flex min-h-11 items-center text-accent-strong underline">
          {t("safetyRegister.linkIncidents")}
        </Link>
        {role === "PRINCIPAL" ? (
          <Link href="/cases" className="inline-flex min-h-11 items-center text-accent-strong underline">
            {t("safetyRegister.linkCases")}
          </Link>
        ) : null}
      </p>
    </div>
  );
}

const SPARE_LINES = 3;

/** An entry written or, with `was`, corrected. `check`: a hostel check, with a line for each fault; the other kinds say what happened. */
export function SafetyForm({ of, was, check, zone, t }: { of: Pick<SafetyRegister, "kinds" | "hostels" | "mustNameHostel">; was?: SafetyEventView; check: boolean; zone: string; t: Translate }) {
  const s = "safetyRegister";
  const kinds = of.kinds.filter((k) => k !== "HOSTEL_CHECK");
  const lines = Math.min(60, (was?.faults.length ?? 2) + SPARE_LINES);
  const local = (iso: string | null | undefined) => (iso ? localInputOf(new Date(iso), zone) : undefined);
  const has = (list: readonly SafetyEventKind[]) => !was || list.includes(was.kind as SafetyEventKind) || (list === SAFETY_KINDS_WITH_POLICE ? was.policeToldAt : was.participants) !== null;
  return (
    <ActionForm action={safetyEventAction} className="grid gap-3 sm:grid-cols-2">
      <Hidden fields={{ id: was?.id, version: was?.version, ...(check ? { kind: "HOSTEL_CHECK", faultLines: String(lines) } : {}) }} />
      {check ? null : (
        <SelectField name="kind" required label={t(`${s}.fieldKind`)} defaultValue={was?.kind ?? ""}>
          {was ? null : <option value="">{t("collegeOffice.choose")}</option>}
          {kinds.map((k) => (
            <option key={k} value={k}>
              {kindWord(t, k)}
            </option>
          ))}
        </SelectField>
      )}
      <DateTimeField name="at" required label={t(`${s}.fieldAt`)} defaultTime="" defaultValue={local(was?.at)} />
      {of.hostels.length > 0 ? (
        <SelectField name="hostelId" required={check || of.mustNameHostel} label={t(`${s}.fieldHostel`)} defaultValue={was?.hostelId ?? ""}>
          <option value="">{t(check || of.mustNameHostel ? "collegeOffice.choose" : `${s}.noHostel`)}</option>
          {of.hostels.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </SelectField>
      ) : null}
      <TextField name="place" maxLength={160} label={t(`${s}.fieldPlace`)} hint={check || of.mustNameHostel ? t(`${s}.hintPlaceCheck`) : undefined} defaultValue={was && was.place !== was.hostelName ? was.place : ""} />
      <TextAreaField name="what" required minLength={3} maxLength={2000} rows={3} label={t(check ? `${s}.fieldWhatCheck` : `${s}.fieldWhat`)} hint={t(`${s}.hintWhat`)} defaultValue={was?.what ?? ""} />
      <TextAreaField name="done" maxLength={2000} rows={3} label={t(`${s}.fieldDone`)} defaultValue={was?.done ?? ""} />
      {check ? (
        <fieldset className="space-y-3 sm:col-span-2">
          <legend className="font-medium">{t(`${s}.faultsTitle`)}</legend>
          <p className="text-sm text-fg-muted">{t(`${s}.faultsBody`)}</p>
          {Array.from({ length: lines }, (_, i) => {
            const f = was?.faults[i];
            return (
              <fieldset key={i} className="grid gap-3 border-t border-border pt-3 sm:grid-cols-4">
                <legend className="sr-only">{t(`${s}.faultN`, { n: i + 1 })}</legend>
                <SelectField name={`item${i}`} label={t(`${s}.faultN`, { n: i + 1 })} defaultValue={f?.item ?? ""}>
                  <option value="">{t(`${s}.faultNone`)}</option>
                  {SAFETY_FAULT_ITEMS.map((k) => (
                    <option key={k} value={k}>
                      {itemWord(t, k)}
                    </option>
                  ))}
                </SelectField>
                <TextField name={`where${i}`} maxLength={120} label={t(`${s}.faultWhere`)} defaultValue={f?.where ?? ""} />
                <TextField name={`note${i}`} maxLength={300} label={t(`${s}.faultNote`)} defaultValue={f?.note ?? ""} />
                <DateField name={`right${i}`} label={t(`${s}.faultRight`)} defaultValue={f?.rightOn ?? ""} />
              </fieldset>
            );
          })}
        </fieldset>
      ) : (
        <>
          {has(SAFETY_KINDS_WITH_POLICE) ? <DateTimeField name="policeToldAt" label={t(`${s}.fieldPolice`)} hint={t(`${s}.hintPolice`)} defaultTime="" defaultValue={local(was?.policeToldAt)} /> : null}
          {has(SAFETY_KINDS_WITH_PEOPLE) ? <TextField name="participants" type="number" min={1} max={100000} label={t(`${s}.fieldPeople`)} hint={t(`${s}.hintPeople`)} defaultValue={was?.participants ?? ""} /> : null}
          <DateField name="closedOn" label={t(`${s}.fieldClosed`)} hint={t(`${s}.hintClosed`)} defaultValue={was?.closedOn ?? ""} />
        </>
      )}
      <FileField name="file" accept="application/pdf,image/*" label={t(`${s}.fieldPaper`)} hint={t(`${s}.hintPaper`)} />
      {was?.hasPaper ? <CheckboxField name="dropPaper" label={t(`${s}.dropPaper`)} /> : null}
      <div className="sm:col-span-2">
        <Button type="submit">{t(was ? `${s}.saveCorrection` : `${s}.save`)}</Button>
      </div>
    </ActionForm>
  );
}
