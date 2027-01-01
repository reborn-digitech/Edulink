"use server";

import { pointReplySchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { oneBreak, replyToPoint } from "@/lib/approval-points";
import { markMyDate } from "@/lib/college-dates";
import { dropUnlessHeld, ticketForStored } from "@/lib/fresh-file";
import { storeAttachments } from "@/lib/uploads";
import { field } from "@/lib/module-actions";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";

/** A date in the reader's name, done or open again. */
export async function markMyDateAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const done = field(form, "done") === "1";
      await markMyDate(await requireApiUser(), field(form, "dateId"), done);
      return done ? "collegeDates.markedDone" : "collegeDates.reopened";
    },
    { revalidate: ["/staff/points", "/iqac/dates"] },
  );
}

/** The reply of the person named, with its paper. The words are checked before the paper is stored, and a refusal throws the stored one away. */
export async function replyPointAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const input = pointReplySchema.parse({ reply: oneBreak(field(form, "reply")), lastReply: oneBreak(field(form, "lastReply")), ...(form.get("removePaper") ? { replyFileId: null } : {}) });
      const file = form.get("paper");
      const stored = file instanceof File && file.size > 0 ? (await storeAttachments([file], { max: 1 }))[0] : undefined;
      try {
        if (stored) input.replyFileId = await ticketForStored(ctx.user.id, stored);
        await replyToPoint(ctx, field(form, "pointId"), input);
      } catch (error) {
        if (stored) await dropUnlessHeld(stored);
        throw error;
      }
      return "approvalPoints.replySaved";
    },
    { revalidate: ["/staff/points"] },
  );
}
