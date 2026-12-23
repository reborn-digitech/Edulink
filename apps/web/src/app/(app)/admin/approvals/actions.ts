"use server";

import { approvalSaveSchema, approvalWithdrawSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { saveApproval, withdrawApproval } from "@/lib/approvals";
import { db } from "@/lib/db";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { ticketForStored } from "@/lib/fresh-file";
import { field } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { discard, storeAttachments } from "@/lib/uploads";

/** The register's writes from the web (24 Dec 2026). Who may make them is lib/approvals.ts's to decide. Only async functions exported. */
const PAGE = "/admin/approvals";
const year = (form: FormData, name: string) => (field(form, name) ? Number(field(form, name)) : null);

export async function saveLetterAction(previous: FormState, form: FormData): Promise<FormState> {
  const id = field(form, "approvalId");
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const kind = field(form, "kind");
      const seats = [...form.keys()].filter((k) => k.startsWith("course_")).map((k) => {
        const programmeId = k.slice("course_".length);
        if (kind === "NBA_AWARD") return { programmeId, seats: null };
        const typed = field(form, `seats_${programmeId}`);
        // Left blank it is not 0, which would close the programme.
        if (!typed) throw new RuleRefusal("approvals.refuseSeatsBlank", 422, undefined, `seats_${programmeId}`);
        return { programmeId, seats: Number(typed) };
      });
      const words = Object.fromEntries(["title", "note"].map((k) => [k, field(form, k)]));
      const maybe = Object.fromEntries(["applicationNumber", "appliedOn", "letterNumber", "letterDate", "validUntil"].map((k) => [k, field(form, k) || null]));
      const input = approvalSaveSchema.parse({ ...(id ? { id } : {}), kind, body: field(form, "body"), purpose: field(form, "purpose"), state: field(form, "state"), ...words, ...maybe, fromSession: year(form, "fromSession"), toSession: year(form, "toSession"), seats });
      const file = form.get("file");
      const [paper] = file instanceof File && file.size > 0 ? await storeAttachments([file], { max: 1 }) : [];
      if (!paper) {
        await saveApproval(ctx, input);
        return "approvals.saved";
      }
      const dropPaper = async () => {
        // Only while its ticket is unspent: once a letter holds the paper, a failure further on must not take it away.
        const unspent = await db.uploadTicket.deleteMany({ where: { fileId: paper.fileId, userId: ctx.user.id, consumedAt: null } });
        if (unspent.count > 0) await discard([paper.fileId]);
      };
      try {
        const saved = await saveApproval(ctx, { ...input, fileId: await ticketForStored(ctx.user.id, paper) });
        // The same letter sent twice: the row keeps its first paper, and the second copy goes.
        if (saved.fileId !== paper.fileId) await dropPaper();
      } catch (error) {
        await dropPaper();
        throw error;
      }
      return "approvals.saved";
    },
    { revalidate: [PAGE, ...(id ? [`${PAGE}/${id}`] : [])] },
  );
}

export async function withdrawLetterAction(previous: FormState, form: FormData): Promise<FormState> {
  const id = field(form, "approvalId");
  return answerForm(
    previous,
    form,
    async () => {
      await withdrawApproval(await requireApiUser(), id, approvalWithdrawSchema.parse({ reason: field(form, "reason") }).reason);
      return "approvals.withdrawnOk";
    },
    { revalidate: [PAGE, `${PAGE}/${id}`] },
  );
}
