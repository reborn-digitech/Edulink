"use server";

import { APPRAISAL_ACTIVITIES, APPRAISAL_FIGURES, APPRAISAL_MARKS, appraisalFormSchema, appraisalMineSchema, appraisalRoundSaveSchema, appraisalRoundStepSchema, appraisalStepSchema } from "@edulink/contracts";
import { saveRound, stepMine, stepRound, stepSheet } from "@/lib/appraisal-rounds";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { field } from "@/lib/module-actions";
import { RuleRefusal } from "@/lib/rule-refusal";
import { requireApiUser } from "@/lib/tenancy";

/** The yearly appraisal's writes from the web (26 Dec 2026). Who may make them is lib/appraisal-rounds.ts's to decide. Only async functions exported. */
const PAGES = ["/principal/appraisals", "/hod/appraisals", "/account/appraisal"];
/** A box of several lines: a browser sends each break as two characters, which would count against its most. */
const lines = (form: FormData, name: string) => field(form, name).replace(/\r\n?/g, "\n");
/** A percentage as a person types it, with or without the sign; blank is not checked. */
function percent(form: FormData, name: string): number | null {
  const raw = field(form, name).replace(/[%\s]/g, "");
  if (!raw) return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw) || Number(raw) > 100) throw new RuleRefusal("appraisalRound.refusePercent", 422, undefined, name);
  return Number(raw);
}

export async function saveRoundAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const id = field(form, "roundId");
      const made = await saveRound(await requireApiUser(), appraisalRoundSaveSchema.parse({ ...(id ? { id } : {}), form: field(form, "form"), year: Number(field(form, "year")), opensOn: field(form, "opensOn"), closesOn: field(form, "closesOn") }));
      if (id) return "appraisalRound.datesSaved";
      return made.opened ? { key: "appraisalRound.opened", vars: { count: made.people } } : "appraisalRound.openAlready";
    },
    { revalidate: PAGES },
  );
}

const SAID = { CLOSE: "appraisalRound.closedNow", REOPEN: "appraisalRound.reopened", REMOVE: "appraisalRound.removed" } as const;
export async function stepRoundAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const { step } = appraisalRoundStepSchema.parse({ step: field(form, "step") });
      await stepRound(await requireApiUser(), field(form, "roundId"), step);
      return SAID[step];
    },
    { revalidate: PAGES },
  );
}

const MINE_SAID = { SAVE: "appraisalRound.draftSaved", SEND: "appraisalRound.sentNow", TAKE_BACK: "appraisalRound.fetched" } as const;
export async function mineAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(
    previous,
    form,
    async () => {
      const kind = appraisalFormSchema.parse(field(form, "form"));
      // One activity to a line, as the box says; an empty line is none.
      const activities = APPRAISAL_ACTIVITIES[kind].flatMap((code) =>
        field(form, `activity_${code}`).split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((text) => {
          if (text.length > 300) throw new RuleRefusal("appraisalRound.refuseLongLine", 422, { most: 300 }, `activity_${code}`);
          return { code, text };
        }),
      );
      const figures = kind === "LIBRARIAN" ? Object.fromEntries(APPRAISAL_FIGURES.map((f) => [f, percent(form, f)])) : undefined;
      const input = appraisalMineSchema.parse({ sheetId: field(form, "sheetId"), version: field(form, "version"), step: field(form, "step"), activities, figures, words: lines(form, "words") });
      await stepMine(await requireApiUser(), input);
      return MINE_SAID[input.step];
    },
    { revalidate: PAGES },
  );
}

const STEP_SAID = { ACCEPT: "appraisalRound.accepted", RETURN: "appraisalRound.returnedNow", TAKE_BACK: "appraisalRound.undone", TAKE_OVER: "appraisalRound.takenOver" } as const;
export async function sheetAction(previous: FormState, form: FormData): Promise<FormState> {
  const id = field(form, "sheetId");
  return answerForm(
    previous,
    form,
    async () => {
      const step = field(form, "step");
      const marks: Record<string, number> = {};
      if (step === "ACCEPT") {
        for (const code of APPRAISAL_MARKS[appraisalFormSchema.parse(field(form, "form"))]) {
          const typed = field(form, code);
          const value = (APPRAISAL_FIGURES as readonly string[]).includes(code) ? percent(form, code) : typed === "" ? null : Number(typed);
          if (value === null) continue;
          if (!Number.isFinite(value)) throw new RuleRefusal("refusal.notValid", 422, undefined, code);
          marks[code] = value;
        }
      }
      const input = appraisalStepSchema.parse({ step, version: field(form, "version"), marks, words: lines(form, "words"), reason: lines(form, "reason") });
      await stepSheet(await requireApiUser(), id, input);
      return STEP_SAID[input.step];
    },
    { revalidate: [...PAGES, `/principal/appraisals/${id}`, `/hod/appraisals/${id}`] },
  );
}
