import { RuleRefusal } from "../rule-refusal";

/** Whose typed name an account is, where a form asks it (WhichTyped in case-forms.tsx): null for a further person, and asked again while an account was picked and nothing chosen. */
export function typedNameChosen(form: FormData, membershipId: string | null): string | null | undefined {
  if (!form.has("typedPartyId")) return undefined;
  const said = String(form.get("typedPartyId") ?? "").trim();
  if (!said && membershipId) throw new RuleRefusal("caseWork.refuseWhichTyped", 422, undefined, "typedPartyId");
  return !membershipId || said === "NOBODY" ? null : said;
}
