"use server";

import { aictePointsSchema } from "@edulink/contracts";
import { aictePoints } from "@/lib/aicte-sheet";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { field } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { requireApiUser } from "@/lib/tenancy";

/** The lines ticked, made points under what was chosen; who may, and what is still short, is lib/aicte-sheet.ts's to decide. */
export async function aictePointsAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const [under, id] = field(form, "under").split(":");
      const parent = under === "approvalId" || under === "filingId" || under === "visitId" ? { [under]: id } : {};
      const codes = form.getAll("codes").map(String);
      const ctx = await requireApiUser();
      if (!codes.length) throw new RuleRefusal("aicteSheet.refusePick", 422);
      const done = await aictePoints(ctx, aictePointsSchema.parse({ ...parent, session: Number(field(form, "session")), codes, dueOn: field(form, "dueOn") || null, ownerMembershipId: field(form, "ownerMembershipId") || null }));
      const note = done.standing ? { key: done.standing === 1 ? ("approvalPoints.standingOne" as const) : ("approvalPoints.standingMany" as const), vars: { count: done.standing } } : undefined;
      if (!done.added && note) return { note };
      return { key: done.added === 1 ? "approvalPoints.addedOne" : "approvalPoints.addedMany", vars: { count: done.added }, ...(note ? { note } : {}) };
    },
    { revalidate: ["/admin/approvals/aicte", "/admin/approvals/points", "/staff/points"], fields: { approvalId: "under" } },
  );
}
