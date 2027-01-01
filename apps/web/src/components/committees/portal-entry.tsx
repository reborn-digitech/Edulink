import type { PortalEntry } from "@edulink/contracts";
import { portalEntryAction } from "@/app/(app)/cases/report/actions";
import { Notice } from "@/components/cases/parts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { formatDateKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";

type Staff = { people: { membershipId: string; name: string }[] } | null;

/** The internal committee's entry on the Government's portal (29 Dec 2026), on its card of the committees' page. `staff`: whom the office may choose from; the others type a name. */
export function PortalEntryCard({ committeeId, entry, staff, t, locale }: { committeeId: string; entry: PortalEntry; staff: Staff; t: Translate; locale: Locale }) {
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const known = staff?.people.some((p) => p.membershipId === entry.officerMembershipId);
  const none = !entry.registeredOn && !entry.officerName;
  return (
    <section className="space-y-3 border-t border-border pt-3" data-testid="portal-entry">
      <h3 className="font-medium">{t("committeePortal.title")}</h3>
      <p className="text-fg-muted">{t("committeePortal.intro")}</p>
      {none ? <p>{t("committeePortal.none")}</p> : null}
      {none ? null : (
        <p>
          {[
            entry.registeredOn ? t("committeePortal.enteredOn", { date: day(entry.registeredOn) }) : t("committeePortal.notEntered"),
            entry.officerName ? t("committeePortal.lookedAfter", { name: entry.officerName }) : t("committeePortal.nobody"),
            entry.updatedOn ? t("committeePortal.broughtUp", { date: day(entry.updatedOn) }) : null,
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      )}
      {entry.officerLeft ? <Notice>{t("committeePortal.officerLeft", { name: entry.officerName })}</Notice> : null}
      {entry.membersChangedOn ? <Notice>{t("committeePortal.membersChanged", { date: day(entry.membersChangedOn) })}</Notice> : null}
      <details>
        <summary className="min-h-11 cursor-pointer py-2.5 text-accent-strong">{t("committeePortal.change")}</summary>
        <ActionForm action={portalEntryAction} className="grid gap-3 pt-3 sm:grid-cols-2">
          <input type="hidden" name="committeeId" value={committeeId} />
          <input type="hidden" name="seen" value={entry.version} />
          <DateField name="registeredOn" label={t("committeePortal.fieldRegistered")} defaultValue={entry.registeredOn ?? ""} />
          <DateField name="updatedOn" label={t("committeePortal.fieldUpdated")} hint={t("committeePortal.hintUpdated")} defaultValue={entry.updatedOn ?? ""} />
          {staff ? (
            <SelectField name="officerMembershipId" label={t("committeePortal.fieldOfficer")} defaultValue={entry.officerMembershipId ?? ""}>
              <option value="">{t("committeePortal.officerNone")}</option>
              {entry.officerMembershipId && !known ? <option value={entry.officerMembershipId}>{entry.officerName}</option> : null}
              {staff.people.map((p) => (
                <option key={p.membershipId} value={p.membershipId}>
                  {p.name}
                </option>
              ))}
            </SelectField>
          ) : (
            <input type="hidden" name="officerMembershipId" value={entry.officerMembershipId ?? ""} />
          )}
          <TextField name="officerName" maxLength={120} label={t("committeePortal.fieldOfficerName")} hint={t(staff ? "committeePortal.hintOfficerName" : "committeePortal.hintOfficerTyped")} defaultValue={entry.officerMembershipId ? "" : entry.officerName} />
          <div className="sm:col-span-2">
            <Button type="submit" size="sm">
              {t("committeePortal.save")}
            </Button>
          </div>
        </ActionForm>
      </details>
    </section>
  );
}
