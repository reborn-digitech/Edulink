"use server";

import { activityPointClaimSchema, activityPointWithdrawSchema } from "@edulink/contracts";
import { claimPoints, withdrawPoints } from "@/lib/activity-points";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { dropUnlessHeld, ticketForStored } from "@/lib/fresh-file";
import { field } from "@/lib/module-actions";
import { requireApiUser } from "@/lib/tenancy";
import { storeAttachments } from "@/lib/uploads";

const PAGE = "/student/points";

/** Points claimed for an activity, with its proof; or one refused or withdrawn sent again. */
export async function claimPointsAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const ctx = await requireApiUser();
    const hours = field(form, "hours");
    const input = activityPointClaimSchema.parse({ id: field(form, "id") || undefined, kind: field(form, "kind"), title: field(form, "title"), onDay: field(form, "onDay"), hours: hours ? Number(hours) : null, asked: Number(field(form, "asked")), teacherMembershipId: field(form, "teacherMembershipId") || null });
    const file = form.get("proof");
    const [stored] = file instanceof File && file.size > 0 ? await storeAttachments([file], { max: 1 }) : [];
    try {
      const { changed } = await claimPoints(ctx, { ...input, ...(stored ? { fileId: await ticketForStored(ctx.user.id, stored) } : {}) });
      return changed ? "activityPoints.claimed" : "activityPoints.claimedBefore";
    } catch (error) {
      if (stored) await dropUnlessHeld(stored);
      throw error;
    }
  }, { revalidate: [PAGE], fields: { fileId: "proof" } });
}

/** One that still waits, taken back. */
export async function withdrawPointsAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    await withdrawPoints(await requireApiUser(), activityPointWithdrawSchema.parse({ id: field(form, "id") }));
    return "activityPoints.withdrawn";
  }, { revalidate: [PAGE] });
}
