import Link from "next/link";
import type { AcademicEntryKind } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { LINK } from "@/components/module-flash";
import { removeEntryAction } from "@/app/(app)/admin/academics/actions";
import type { Translate } from "@/lib/i18n/dictionary";

/** The way to the form that changes one entry of a long list: one form at a time, so a page of five hundred courses does not carry five hundred. */
export function ChangeLink({ t, href, name }: { t: Translate; href: string; name: string }) {
  return <Link className={LINK} href={`${href}#edit`} aria-label={t("academics.changeTitle", { name })}>{t("academics.changeEntry")}</Link>;
}

/** The form for the entry chosen, with the way to take it off and the way back to the list. */
export function EditBox({ t, name, back, children }: { t: Translate; name: string; back: string; children: React.ReactNode }) {
  return (
    <section id="edit" aria-label={t("academics.changeTitle", { name })} className="scroll-mt-24 space-y-4 rounded-[var(--radius-lg)] border border-border bg-surface-muted p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-fg">{t("academics.changeTitle", { name })}</h3>
        <Link className={LINK} href={back}>{t("academics.doneChanging")}</Link>
      </div>
      {children}
    </section>
  );
}

/** Takes off an entry made by mistake; refused, with what uses it, once anything does. */
export function RemoveEntry({ t, kind, id, name, back }: { t: Translate; kind: AcademicEntryKind; id: string; name: string; back: string }) {
  return (
    <ActionForm action={removeEntryAction} className="flex flex-wrap items-center gap-3 text-sm">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="back" value={back} />
      <ConfirmSubmit size="sm" variant="secondary" confirm={t("academics.removeConfirm", { name })}>{t("academics.removeEntry", { name })}</ConfirmSubmit>
      <span className="text-fg-muted">{t("academics.removeHint")}</span>
    </ActionForm>
  );
}
