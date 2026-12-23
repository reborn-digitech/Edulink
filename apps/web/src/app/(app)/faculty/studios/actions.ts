"use server";

import { studioJuryMarksSchema } from "@edulink/contracts";
import { requireApiUser } from "@/lib/tenancy";
import { field, runAction } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { getT } from "@/lib/i18n/server";
import { postJuryToInternal, saveJuryMarks, signJury } from "@/lib/studio";

/**
 * The faculty's studio writes from the web (R-56, the studio half, 10 Oct
 * 2026): a juror's marks for a sheet, the chair's signature, a signed sheet
 * posted into an internal component. Who may make each is the library's to
 * decide. Only async functions are exported.
 */

/** Answers in place: the note of marks left as another juror changed them names students, which an address must not carry. */
export async function saveJuryMarksAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const juryId = field(form, "juryId");
    const entries = form
      .getAll("student")
      .map(String)
      .filter(Boolean)
      .map((studentMembershipId) => {
        const raw = field(form, `marks_${studentMembershipId}`).replace(",", ".");
        const marks = raw === "" ? null : Number(raw);
        if (marks !== null && !Number.isFinite(marks)) throw new RuleRefusal("common.checkTheForm", 422, undefined, "entries");
        const was = field(form, `was_${studentMembershipId}`);
        return { studentMembershipId, marks, remark: field(form, `remark_${studentMembershipId}`), ...(was ? { was: JSON.parse(was) } : {}) };
      });
    const done = await saveJuryMarks(await requireApiUser(), juryId, studioJuryMarksSchema.parse({ entries }));
    if (!done.kept) return "duties.studio.marksSaved";
    const t = await getT();
    const note = { key: "streamRecords.keptMeanwhile" as const, vars: { list: done.kept.map((k) => `${k.name} (${k.marks ?? t("duties.studio.absent")})`).join(", ") } };
    return done.saved ? { key: "duties.studio.marksSaved", note } : { note };
  }, { revalidate: ["/faculty/studios"], fields: { entries: "" } });
}

export async function signJuryAction(form: FormData): Promise<void> {
  await runAction("/faculty/studios", async () => {
    const r = await signJury(await requireApiUser(), field(form, "juryId"));
    return r.changed ? "duties.studio.signed" : "duties.studio.alreadySigned";
  });
}

export async function postJuryInternalAction(form: FormData): Promise<void> {
  await runAction("/faculty/studios", async () => {
    await postJuryToInternal(await requireApiUser(), field(form, "juryId"), field(form, "componentId"));
    return "duties.studio.posted";
  });
}
