"use server";

import { activityPointDecisionSchema } from "@edulink/contracts";
import { decidePoints } from "@/lib/activity-points";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { field } from "@/lib/module-actions";
import { requireApiUser } from "@/lib/tenancy";

/** A claim approved, refused, or a decision taken back: the teacher's page and the office's. */
export async function decidePointsAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const status = field(form, "status");
    const given = field(form, "given");
    await decidePoints(await requireApiUser(), activityPointDecisionSchema.parse({ id: field(form, "claimId"), status, given: status === "APPROVED" && given ? Number(given) : undefined, note: field(form, "note") || undefined, version: field(form, "version") || undefined }));
    return status === "CLAIMED" ? "activityPoints.reopened" : "activityPoints.decided";
  }, { revalidate: ["/faculty/points", "/admin/academics/points"] });
}
