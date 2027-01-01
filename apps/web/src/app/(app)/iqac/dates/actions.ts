"use server";

import { collegeDateSaveSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { markCollegeDate, removeCollegeDate, saveCollegeDate } from "@/lib/college-dates";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { field } from "@/lib/module-actions";

/** The college's own dates from the web; who may write is lib/college-dates.ts's to decide. Only async functions exported. */
const PAGE = { revalidate: ["/iqac/dates", "/staff/points"] };

export async function saveCollegeDateAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const id = field(form, "dateId");
      const input = collegeDateSaveSchema.parse({
        ...(id ? { id, version: field(form, "version") } : {}),
        title: field(form, "title"),
        body: field(form, "body") || null,
        dueOn: field(form, "dueOn"),
        ownerMembershipId: field(form, "ownerMembershipId") || null,
        note: field(form, "note"),
      });
      const { changed } = await saveCollegeDate(ctx, input);
      return changed ? "collegeDates.saved" : "collegeDates.already";
    },
    PAGE,
  );
}

export async function markCollegeDateAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const done = field(form, "done") === "1";
      await markCollegeDate(await requireApiUser(), field(form, "dateId"), done);
      return done ? "collegeDates.markedDone" : "collegeDates.reopened";
    },
    PAGE,
  );
}

export async function removeCollegeDateAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await removeCollegeDate(await requireApiUser(), field(form, "dateId"));
      return "collegeDates.removed";
    },
    PAGE,
  );
}
