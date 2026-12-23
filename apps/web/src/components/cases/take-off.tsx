import { ActionForm } from "@/components/ui/action-form";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { TextField } from "@/components/ui/field";
import type { FormState } from "@/lib/form-state";
import type { Translate } from "@/lib/i18n/dictionary";

/** Under somebody entered by mistake: why, asked once more, and the case is rid of them (work.ts `removePerson`). */
export function TakeOff({ action, caseId, partyId, t }: { action: (previous: FormState, form: FormData) => Promise<FormState>; caseId: string; partyId: string; t: Translate }) {
  return (
    <details className="basis-full">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-fg-muted underline">{t("casePages.takeOff")}</summary>
      <ActionForm action={action} className="space-y-3 pb-2">
        <input type="hidden" name="caseId" value={caseId} />
        <input type="hidden" name="partyId" value={partyId} />
        <TextField name="reason" label={t("casePages.takeOffWhy")} required maxLength={400} />
        <ConfirmSubmit variant="secondary" size="sm" confirm={t("casePages.takeOffAsk")}>
          {t("casePages.takeOff")}
        </ConfirmSubmit>
      </ActionForm>
    </details>
  );
}
