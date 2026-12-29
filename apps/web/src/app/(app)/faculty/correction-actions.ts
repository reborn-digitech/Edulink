"use server";

import { internalCorrectionAskSchema, internalCorrectionDecideSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { field } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { askInternalCorrection, decideInternalCorrection, withdrawInternalCorrection } from "@/lib/internal-corrections";

/** The corrections of closed internal marks, on the course's page, the head's and the examination cell's. Who may do what is the library's to decide. */
const pages = (form: FormData) => ["/hod", "/exam-cell", `/faculty/offerings/${encodeURIComponent(field(form, "offeringId"))}`];

export async function askCorrectionAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const typed = field(form, "marks").trim();
      const absent = /^ab$/i.test(typed);
      if (!absent && !/^\d+(\.\d)?$/.test(typed)) throw new RuleRefusal("academics.correctionMarkHint", 422, undefined, "marks");
      await askInternalCorrection(ctx, internalCorrectionAskSchema.parse({ componentId: field(form, "componentId"), studentMembershipId: field(form, "studentMembershipId"), marks: absent ? null : Number(typed), reason: field(form, "reason") }));
      return "academics.correctionAsked";
    },
    { revalidate: pages(form) },
  );
}

export async function decideCorrectionAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const input = internalCorrectionDecideSchema.parse({ approve: field(form, "approve") === "1", note: field(form, "note") || undefined });
      await decideInternalCorrection(ctx, field(form, "correctionId"), input);
      return input.approve ? "academics.correctionAgreed" : "academics.correctionRefused";
    },
    { revalidate: pages(form) },
  );
}

export async function withdrawCorrectionAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await withdrawInternalCorrection(await requireApiUser(), field(form, "correctionId"));
      return "academics.correctionWithdrawn";
    },
    { revalidate: pages(form) },
  );
}
