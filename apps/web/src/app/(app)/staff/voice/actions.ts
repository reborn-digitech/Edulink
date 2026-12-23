"use server";

import { partyAppealSchema, partyReplySchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { answered, answerMyAbout, appealMyCase, replyToCase } from "@/lib/cases/party";
import { aboutOf, withOwnPaper } from "@/lib/cases/party-form";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { field } from "@/lib/module-actions";

/** The three things a person writes in their own case, from the pages of a student, of a member of staff and of an alumnus. Whose case it is is decided in cases/party.ts, as for the /api/v1 doors. */
const PAGES = ["/student/voice", "/staff/voice", "/alumni/survey"];

export async function answerAboutAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      await answerMyAbout(ctx, field(form, "caseId"), answered(aboutOf(form)));
      return "voiceCase.askDone";
    },
    { revalidate: PAGES, fields: { membershipIds: "about" } },
  );
}

export async function replyCaseAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const input = partyReplySchema.parse({ text: field(form, "text") });
      await withOwnPaper(ctx, form, (fileId) => replyToCase(ctx, field(form, "caseId"), { ...input, fileId }));
      return "voiceCase.replied";
    },
    { revalidate: PAGES },
  );
}

export async function appealCaseAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const input = partyAppealSchema.parse({ note: field(form, "note") });
      await withOwnPaper(ctx, form, (fileId) => appealMyCase(ctx, field(form, "caseId"), { ...input, fileId }));
      return "iqac.appealRecorded";
    },
    { revalidate: PAGES },
  );
}
