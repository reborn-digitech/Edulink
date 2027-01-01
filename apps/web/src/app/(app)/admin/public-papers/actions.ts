"use server";

import { publicPaperCorrectSchema, publicPaperPutUpSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { dropUnlessHeld, ticketForStored } from "@/lib/fresh-file";
import { field, intField } from "@/lib/module-actions";
import { correctPaper, putUpPaper, standPaper } from "@/lib/public-papers";
import { RuleRefusal } from "@/lib/rule-refusal";
import { AttachmentError, storeAttachments } from "@/lib/uploads";

/** The college's public papers from the web. Who may keep them is lib/public-papers.ts's to decide. Only async functions exported. */
const PAGE = { revalidate: ["/admin/public-papers"] };
const words = (form: FormData) => ({ heading: field(form, "heading"), year: intField(form, "year"), title: field(form, "title") });

/** The words are checked before the PDF is stored, and a refusal throws the stored one away. */
export async function putUpPaperAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const typed = publicPaperPutUpSchema.omit({ fileId: true }).parse(words(form));
      const file = form.get("file");
      if (!(file instanceof File) || file.size === 0) throw new RuleRefusal("publicPapers.refuseNoFile", 422, undefined, "fileId");
      const [stored] = await storeAttachments([file], { max: 1 }).catch((error: unknown) => {
        // The store names every kind it keeps; here only a PDF is of use.
        if (error instanceof AttachmentError) throw new RuleRefusal(error.key === "refusal.fileTypeUnsupported" ? "publicPapers.refuseNotPdf" : error.key, 422, error.vars, "fileId");
        throw error;
      });
      try {
        await putUpPaper(ctx, { ...typed, fileId: await ticketForStored(ctx.user.id, stored!) });
      } finally {
        await dropUnlessHeld(stored!);
      }
      return "publicPapers.saved";
    },
    { ...PAGE, fields: { fileId: "file" } },
  );
}

export async function correctPaperAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await correctPaper(await requireApiUser(), field(form, "paperId"), publicPaperCorrectSchema.parse({ ...words(form), seen: field(form, "seen") }));
      return "publicPapers.corrected";
    },
    PAGE,
  );
}

export async function standPaperAction(previous: FormState, form: FormData): Promise<FormState> {
  const up = field(form, "to") === "up";
  return answerForm(
    previous,
    form,
    async () => {
      await standPaper(await requireApiUser(), field(form, "paperId"), up);
      return up ? "publicPapers.putBackDone" : "publicPapers.takenDownDone";
    },
    PAGE,
  );
}
