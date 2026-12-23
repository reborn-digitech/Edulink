"use server";

import { conductCodeSaveSchema, conductPaperSchema } from "@edulink/contracts";
import { markPaper, writeVersion } from "@/lib/conduct";
import { answerForm } from "@/lib/form-action";
import { withPaper } from "@/lib/form-paper";
import type { FormState } from "@/lib/form-state";
import { field } from "@/lib/module-actions";
import { requireApiUser } from "@/lib/tenancy";

/** The office's writes on the code of conduct (24 Dec 2026). Who may make them is lib/conduct.ts's to decide. Only async functions exported. */
const PAGE = "/cases/conduct";

export async function saveVersionAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      await withPaper(ctx, form, (fileId) => writeVersion(ctx, conductCodeSaveSchema.parse({ firstDay: field(form, "firstDay"), text: field(form, "text"), fileId })));
      return "conduct.saved";
    },
    { revalidate: [PAGE, "/student/conduct", "/student"], fields: { fileId: "" } },
  );
}

export async function markPaperAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const { marked } = await markPaper(await requireApiUser(), conductPaperSchema.parse({ codeId: field(form, "codeId"), studentMembershipIds: form.getAll("student").map(String), signedOn: field(form, "signedOn") }));
      return { key: "conduct.marked", vars: { count: marked } };
    },
    { revalidate: [PAGE], fields: { studentMembershipIds: "", codeId: "" } },
  );
}
