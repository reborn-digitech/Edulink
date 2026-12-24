"use server";

import { aisheAnswersSaveSchema } from "@edulink/contracts";
import { saveAisheAnswers } from "@/lib/aishe-answers";
import { answerForm } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { RuleRefusal } from "@/lib/rule-refusal";
import { requireApiUser } from "@/lib/tenancy";

/**
 * The national survey's forms (24 December 2026): the questions, sent only where the answer changed (`was.` beside each
 * says what it held), and one form for each list, its lines numbered and an empty one left out.
 */
const PAGES = ["/iqac/documents/survey", "/iqac/documents"];
const str = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
const refuse = (key: TranslationKey, name: string): never => {
  throw new RuleRefusal(key, 422, undefined, name);
};
/** An empty box is not said; one that holds anything but a whole number from `min` to `max` is refused by its box, in words that say what to type. */
function num(f: FormData, name: string, key: TranslationKey, min: number, max: number): number | undefined {
  const typed = str(f, name);
  if (typed === "") return undefined;
  return /^\d+$/.test(typed) && Number(typed) >= min && Number(typed) <= max ? Number(typed) : refuse(key, name);
}
const people = (f: FormData, name: string) => num(f, name, "aisheSurvey.refuseNumber", 0, 100_000);
/** What a line cannot be without. One letter is no name, as the contract has it. */
const needed = (f: FormData, name: string, key: TranslationKey, least = 1): string => (str(f, name).length < least ? refuse(key, name) : str(f, name));
const country = (f: FormData, i: number) => needed(f, `country.${i}`, "aisheSurvey.refuseNoCountry");

export async function saveSurveyAnswersAction(previous: FormState, form: FormData): Promise<FormState> {
  return answerForm(previous, form, async () => {
    const codes = [...form.keys()].filter((k) => k.startsWith("policy.")).filter((k) => str(form, k) !== str(form, `was.${k}`));
    const policy = Object.fromEntries(codes.map((k) => [k.slice("policy.".length), str(form, k)]));
    await saveAisheAnswers(await requireApiUser(), aisheAnswersSaveSchema.parse({ year: Number(str(form, "year")), policy }));
    return "aisheSurvey.saved";
  }, { revalidate: PAGES });
}

/** The lines of a list that have anything in them, with the number each stands under on the page. */
const linesOf = (form: FormData, names: readonly string[]): number[] =>
  Array.from({ length: Math.min(400, Number(str(form, "lines")) || 0) }, (_, i) => i).filter((i) => names.some((n) => str(form, `${n}.${i}`) !== ""));

async function saveList(previous: FormState, form: FormData, list: "industryPartners" | "foreignCollaborations" | "foreignStudents", names: readonly string[], read: (i: number) => object): Promise<FormState> {
  const lines = linesOf(form, names);
  return answerForm(previous, form, async () => {
    await saveAisheAnswers(await requireApiUser(), aisheAnswersSaveSchema.parse({ year: Number(str(form, "year")), listsVersion: str(form, "listsVersion"), [list]: lines.map(read) }));
    return "aisheSurvey.saved";
  }, { revalidate: PAGES, fields: Object.fromEntries(lines.flatMap((line, at) => names.map((n) => [`${list}.${at}.${n}`, `${n}.${line}`]))) });
}

export async function saveIndustryPartnersAction(previous: FormState, form: FormData): Promise<FormState> {
  return saveList(previous, form, "industryPartners", ["name", "since", "programme"], (i) => ({ name: needed(form, `name.${i}`, "aisheSurvey.refuseCompanyName", 2), since: num(form, `since.${i}`, "aisheSurvey.refuseYear", 1900, 2100), programme: str(form, `programme.${i}`) || undefined }));
}

export async function saveForeignCollaborationsAction(previous: FormState, form: FormData): Promise<FormState> {
  return saveList(previous, form, "foreignCollaborations", ["name", "country", "area", "students"], (i) => ({ name: needed(form, `name.${i}`, "aisheSurvey.refuseInstitutionName", 2), country: country(form, i), area: str(form, `area.${i}`) || undefined, students: people(form, `students.${i}`) }));
}

export async function saveForeignStudentsAction(previous: FormState, form: FormData): Promise<FormState> {
  return saveList(previous, form, "foreignStudents", ["country", "men", "women"], (i) => ({ country: country(form, i), men: people(form, `men.${i}`) ?? 0, women: people(form, `women.${i}`) ?? 0 }));
}
