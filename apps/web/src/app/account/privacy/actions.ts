"use server";

import { revalidatePath } from "next/cache";
import { dataRequestAskSchema, noticeSeenSchema } from "@edulink/contracts";
import { requireApiSession } from "@/lib/api-reads/shared";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { askAboutData, withdrawRequest } from "@/lib/data-requests";
import { field } from "@/lib/module-actions";
import { noticeShown } from "@/lib/privacy-notice";

/** What a person asks a college about their own data. Whose data they may ask about is lib/data-requests.ts's to decide. Only async functions exported. */
const PAGE = { revalidate: ["/account/privacy"] };

export async function askAboutDataAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiSession();
      // The box offers "college" or "college:child" for each whom the person may ask about.
      const [schoolId, child] = field(form, "who").split(":");
      await askAboutData(ctx, dataRequestAskSchema.parse({ schoolId, studentMembershipId: child || null, kind: field(form, "kind"), words: field(form, "words") }));
      return "dataPrivacy.asked";
    },
    { ...PAGE, fields: { schoolId: "who", studentMembershipId: "who" } },
  );
}

export async function withdrawRequestAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await withdrawRequest(await requireApiSession(), field(form, "requestId"));
      return "dataPrivacy.withdrawn";
    },
    PAGE,
  );
}

/** Said by the page once the notice stands on the screen; the line above the pages goes with it. */
export async function noticeShownAction(version: string, language: string): Promise<void> {
  const ctx = await requireApiSession();
  await noticeShown(ctx.user.id, noticeSeenSchema.parse({ version, language }));
  revalidatePath("/", "layout");
}
