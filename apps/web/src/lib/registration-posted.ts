import "server-only";
import { RuleRefusal } from "./access-error";
import { answerForm } from "./form-action";
import type { FormState } from "./form-state";
import { tracksPosted } from "./tracks-posted";

/** What the registration form sends, the student's own and the office's alike: a box of its own for each course, so that a refusal can stand at one of them. */
export const registrationPosted = (form: FormData) => ({
  termId: String(form.get("termId") ?? ""),
  offeringIds: [...form.keys()].flatMap((k) => (k.startsWith("course-") ? [k.slice("course-".length)] : [])),
  forTracks: tracksPosted(form),
});

/** Saves it and answers in place: refused, every tick and choice stays, with the sentence at the course it is about. */
export async function answerRegistration(previous: FormState, form: FormData, path: string, save: () => Promise<unknown>): Promise<FormState> {
  return answerForm(previous, form, async () => {
    try {
      await save();
    } catch (e) {
      if (e instanceof RuleRefusal && e.about) throw new RuleRefusal(e.key, e.status, e.vars, `${e.field === "forTracks" ? "track" : "course"}-${e.about}`);
      throw e;
    }
    return "academics.registered";
  }, { revalidate: [path] });
}
