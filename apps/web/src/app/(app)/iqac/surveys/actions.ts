"use server";

import { surveyChangeSchema, surveyTranscribeSchema, termFeedbackSchema } from "@edulink/contracts";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { changePaperAnswer, changeSurvey, openTermFeedback, removePaperAnswer, removeSurvey } from "@/lib/iqac-surveys";
import { RuleRefusal } from "@/lib/access-error";
import { requireApiUser } from "@/lib/tenancy";

/** The survey desk's forms (29 Dec 2026); who may do what is decided in lib/iqac.ts and lib/iqac-surveys.ts. */

const LIST = "/iqac/surveys";
const str = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
const surveyOf = (f: FormData) => str(f, "surveyId");
/** The survey's own page, which every correction on it returns to. */
const pagesOf = (f: FormData) => [LIST, `${LIST}/${surveyOf(f).replace(/[^\w-]/g, "")}`];
const daysOf = (f: FormData) => ({ title: str(f, "title"), opensOn: str(f, "opensOn"), closesOn: str(f, "closesOn") });

export async function openTermFeedbackAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(previous, formData, async () => {
    const departmentIds = formData.getAll("departmentIds").map(String);
    if (departmentIds.length === 0) throw new RuleRefusal("surveyDesk.refuseNoDepartment", 422);
    const r = await openTermFeedback(await requireApiUser(), termFeedbackSchema.parse({ termId: str(formData, "termId"), departmentIds, ...daysOf(formData) }));
    // What was left out stays on the page: the desk has to see to it.
    return { note: { key: "surveyDesk.termDone", vars: { n: r.opened, open: r.alreadyOpen, empty: r.nobodyRegistered } } };
  }, { revalidate: [LIST] });
}

export async function changeSurveyAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(previous, formData, async () => {
    await changeSurvey(await requireApiUser(), surveyOf(formData), surveyChangeSchema.parse({ ...daysOf(formData), seen: str(formData, "seen") }));
    return "surveyDesk.changed";
  }, { revalidate: pagesOf(formData) });
}

export async function removeSurveyAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(previous, formData, async () => {
    await removeSurvey(await requireApiUser(), surveyOf(formData));
    return "surveyDesk.removed";
  }, { revalidate: [LIST] });
}

export async function changePaperAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(previous, formData, async () => {
    const answers: Record<string, number> = {};
    for (const [k, v] of formData.entries()) if (k.startsWith("q_") && typeof v === "string" && v !== "") answers[k.slice(2)] = Number(v);
    await changePaperAnswer(await requireApiUser(), surveyOf(formData), str(formData, "responseId"), { ...surveyTranscribeSchema.parse({ answers, source: str(formData, "source") }), seen: str(formData, "seen") });
    return "surveyDesk.paperChanged";
  }, { revalidate: pagesOf(formData) });
}

export async function removePaperAction(previous: FormState, formData: FormData): Promise<FormState> {
  return answerForm(previous, formData, async () => {
    await removePaperAnswer(await requireApiUser(), surveyOf(formData), str(formData, "responseId"));
    return "surveyDesk.paperRemoved";
  }, { revalidate: pagesOf(formData) });
}
