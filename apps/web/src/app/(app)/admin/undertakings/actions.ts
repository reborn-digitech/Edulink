"use server";

import { undertakingSaveSchema, undertakingsPaperSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { getLocale, getT } from "@/lib/i18n/server";
import { formatDateKey } from "@/lib/dates";
import { field, intField } from "@/lib/module-actions";
import { markPapers, remindMissing, saveUndertaking } from "@/lib/ragging-undertakings";
import { RuleRefusal } from "@/lib/rule-refusal";

/** The year's undertakings from the web. Who may record them is lib/ragging-undertakings.ts's to decide. Only async functions exported. */
const PAGE = { revalidate: ["/admin/undertakings"] };

export async function saveUndertakingAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const or = (name: string) => field(form, name) || null;
      await saveUndertaking(ctx, field(form, "student"), undertakingSaveSchema.parse({ year: intField(form, "year"), studentOn: or("studentOn"), parentOn: or("parentOn"), how: or("how"), portalRef: or("portalRef"), livesWhere: form.has("livesWhere") ? or("livesWhere") : undefined, lodgingOn: or("lodgingOn"), seen: field(form, "seen") }));
      return "undertakings.saved";
    },
    PAGE,
  );
}

export async function markPapersAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      const studentMembershipIds = form.getAll("student").filter((x): x is string => typeof x === "string");
      if (studentMembershipIds.length === 0) throw new RuleRefusal("undertakings.refuseNobody", 422);
      const { marked } = await markPapers(ctx, undertakingsPaperSchema.parse({ year: intField(form, "year"), on: field(form, "on"), studentMembershipIds }));
      return { key: "undertakings.papersDone", vars: { n: marked } };
    },
    PAGE,
  );
}

export async function remindAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const sent = await remindMissing(await requireApiUser(), field(form, "course"));
      if (sent.alreadyOn) return { text: (await getT())("undertakings.remindAlready", { date: formatDateKey(sent.alreadyOn, { dateStyle: "medium" }, await getLocale()) }), stays: true };
      return { key: "undertakings.remindDone", vars: { students: sent.students, guardians: sent.guardians } };
    },
    PAGE,
  );
}
