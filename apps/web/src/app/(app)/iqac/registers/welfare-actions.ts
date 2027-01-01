"use server";

import { welfareRemoveSchema, welfareSaveSchema } from "@edulink/contracts";
import { db } from "@/lib/db";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { ticketForStored } from "@/lib/fresh-file";
import { field, rupeesField } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { removeWelfare, saveWelfare } from "@/lib/staff-welfare";
import { requireApiUser } from "@/lib/tenancy";
import { discard, storeAttachments } from "@/lib/uploads";

/** The staff welfare list's writes from the web (26 Dec 2026). Who may make them is lib/staff-welfare.ts's to decide. Only async functions exported. */
const PAGE = "/iqac/registers";

export async function saveWelfareAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const version = field(form, "version");
      const used = field(form, "staffUsed");
      // Left empty it is not 0, which says that nobody used it.
      if (!/^\d+$/.test(used)) throw new RuleRefusal("staffWelfare.refuseUsed", 422, undefined, "staffUsed");
      const input = welfareSaveSchema.parse({ year: Number(field(form, "year")), key: field(form, "key"), ...(version ? { version } : {}), name: field(form, "name"), kind: field(form, "kind"), staffUsed: Number(used), amountPaise: rupeesField(form, "amount") });
      const file = form.get("file");
      const [paper] = file instanceof File && file.size > 0 ? await storeAttachments([file], { max: 1 }) : [];
      if (!paper) {
        await saveWelfare(ctx, input);
        return "staffWelfare.saved";
      }
      try {
        await saveWelfare(ctx, { ...input, fileId: await ticketForStored(ctx.user.id, paper) });
      } catch (error) {
        // Only while its ticket is unspent: a paper on the list must not be taken away by a failure further on.
        const unspent = await db.uploadTicket.deleteMany({ where: { fileId: paper.fileId, userId: ctx.user.id, consumedAt: null } });
        if (unspent.count > 0) await discard([paper.fileId]);
        throw error;
      }
      return "staffWelfare.saved";
    },
    { revalidate: [PAGE] },
  );
}

export async function removeWelfareAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const fileId = field(form, "fileId");
      await removeWelfare(await requireApiUser(), welfareRemoveSchema.parse({ year: Number(field(form, "year")), key: field(form, "key"), version: field(form, "version"), ...(fileId ? { fileId } : {}) }));
      return fileId ? "staffWelfare.paperOff" : "staffWelfare.removed";
    },
    { revalidate: [PAGE] },
  );
}
