"use server";

import { dataBreachChangeSchema, dataBreachEntrySchema, dataRequestAnswerSchema, dataRequestCorrectSchema, dataRequestDaySchema, dataRequestEntrySchema } from "@edulink/contracts";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { changeBreach, recordBreach } from "@/lib/data-breaches";
import { answerRequest, correctRequest, enterRequest, setDueDay } from "@/lib/data-requests";
import { field } from "@/lib/module-actions";
import { collegeZone } from "@/lib/on-the-rolls";
import { RuleRefusal } from "@/lib/rule-refusal";
import { requireApiUser } from "@/lib/tenancy";
import { instantOfLocal } from "@/lib/zone-input";

/** The register of data requests and breaches from the web. Who may keep it is the library's to decide. Only async functions exported. */
const PAGE = { revalidate: ["/admin/privacy"] };

const entry = (form: FormData) => ({ askedByName: field(form, "askedByName"), kind: field(form, "kind"), words: field(form, "words"), receivedOn: field(form, "receivedOn"), dueOn: field(form, "dueOn") || null, studentCode: field(form, "studentCode") || null });

export async function enterRequestAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await enterRequest(await requireApiUser(), dataRequestEntrySchema.parse(entry(form)));
      return "dataPrivacy.entered";
    },
    PAGE,
  );
}

export async function correctRequestAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await correctRequest(await requireApiUser(), field(form, "requestId"), dataRequestCorrectSchema.parse({ ...entry(form), seen: field(form, "seen") }));
      return "dataPrivacy.corrected";
    },
    PAGE,
  );
}

export async function setDueDayAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await setDueDay(await requireApiUser(), field(form, "requestId"), dataRequestDaySchema.parse({ dueOn: field(form, "dueOn"), seen: field(form, "seen") }));
      return "dataPrivacy.daySet";
    },
    PAGE,
  );
}

export async function answerRequestAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      await answerRequest(await requireApiUser(), field(form, "requestId"), dataRequestAnswerSchema.parse({ outcome: field(form, "outcome"), note: field(form, "note"), answeredOn: field(form, "answeredOn"), seen: field(form, "seen") }));
      return "dataPrivacy.answered";
    },
    PAGE,
  );
}

/** The boxes hold the college's own clock; an empty box is not told yet. */
function breach(form: FormData, zone: string) {
  const time = (name: string) => {
    const typed = field(form, name);
    const at = typed ? instantOfLocal(typed, zone) : null;
    if (typed && !at) throw new RuleRefusal("dataPrivacy.refuseTime", 422, undefined, name);
    return at;
  };
  const people = field(form, "peopleCount");
  const foundAt = time("foundAt");
  if (!foundAt) throw new RuleRefusal("dataPrivacy.refuseTime", 422, undefined, "foundAt");
  return { foundAt, what: field(form, "what"), peopleCount: people === "" ? null : Number(people), boardToldAt: time("boardToldAt"), boardReportAt: time("boardReportAt"), peopleToldAt: time("peopleToldAt"), note: field(form, "note") };
}

export async function recordBreachAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      await recordBreach(ctx, dataBreachEntrySchema.parse(breach(form, await collegeZone(ctx.schoolId ?? ""))));
      return "dataPrivacy.breachSaved";
    },
    PAGE,
  );
}

export async function changeBreachAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const ctx = await requireApiUser();
      await changeBreach(ctx, field(form, "breachId"), dataBreachChangeSchema.parse({ ...breach(form, await collegeZone(ctx.schoolId ?? "")), closed: form.get("closed") !== null, seen: field(form, "seen") }));
      return "dataPrivacy.breachChanged";
    },
    PAGE,
  );
}
