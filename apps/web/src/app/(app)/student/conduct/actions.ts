"use server";

import { conductSignSchema, partyAppealSchema, partyReplySchema } from "@edulink/contracts";
import { appealDiscipline, replyDiscipline } from "@/lib/cases/discipline";
import { signConduct } from "@/lib/conduct";
import { answerForm } from "@/lib/form-action";
import { withPaper } from "@/lib/form-paper";
import type { FormState } from "@/lib/form-state";
import { field } from "@/lib/module-actions";
import { requireApiUser } from "@/lib/tenancy";

/** The student's own three writes (24 Dec 2026): a signature, a reply and an appeal. Only async functions exported. */
const PAGE = "/student/conduct";

export async function signConductAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await signConduct(await requireApiUser(), conductSignSchema.parse({ codeId: field(form, "codeId") }).codeId);
      return "conduct.signed";
    },
    { revalidate: [PAGE, "/student"] },
  );
}

export async function replyAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      await withPaper(ctx, form, (fileId) => replyDiscipline(ctx, field(form, "caseId"), partyReplySchema.parse({ text: field(form, "text"), fileId })));
      return "discipline.replySent";
    },
    { revalidate: [PAGE], fields: { fileId: "" } },
  );
}

export async function appealAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      await withPaper(ctx, form, (fileId) => appealDiscipline(ctx, field(form, "caseId"), partyAppealSchema.parse({ note: field(form, "note"), fileId })));
      return "discipline.appealSent";
    },
    { revalidate: [PAGE], fields: { fileId: "" } },
  );
}
