"use server";

import { accreditationSaveSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { field, intField } from "@/lib/module-actions";
import { addAccreditation, changeAccreditation, removeAccreditation } from "@/lib/accreditation-history";
import { dropUnlessHeld, ticketForStored } from "@/lib/fresh-file";
import { storeAttachments } from "@/lib/uploads";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";

/** The history of accreditations from the web. Who may write is lib/accreditation-history.ts's to decide. Only async functions exported. */
const PAGE = { revalidate: ["/iqac/history"] };

/** One form enters and corrects. The words are checked before the certificate is stored, and a refusal throws the stored one away. */
export async function saveAccreditationAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const id = field(form, "recordId");
      const or = (name: string) => field(form, name) || null;
      const input = accreditationSaveSchema.parse({
        body: field(form, "body"),
        title: field(form, "title"),
        cycleNumber: intField(form, "cycleNumber"),
        reassessment: field(form, "reassessment") === "1",
        grade: or("grade"),
        points: field(form, "points") === "" ? null : Number(field(form, "points")),
        fromOn: or("fromOn"),
        toOn: or("toOn"),
        seen: or("seen") ?? undefined,
      });
      const file = form.get("certificate");
      const stored = file instanceof File && file.size > 0 ? (await storeAttachments([file], { max: 1 }))[0] : undefined;
      try {
        const whole = stored ? { ...input, fileId: await ticketForStored(ctx.user.id, stored) } : input;
        await (id ? changeAccreditation(ctx, id, whole) : addAccreditation(ctx, whole));
      } catch (error) {
        if (stored) await dropUnlessHeld(stored);
        throw error;
      }
      return id ? "accreditationHistory.changed" : "accreditationHistory.added";
    },
    { ...PAGE, fields: { fileId: "certificate" } },
  );
}

export async function removeAccreditationAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await removeAccreditation(await requireApiUser(), field(form, "recordId"));
      return "accreditationHistory.removed";
    },
    PAGE,
  );
}
