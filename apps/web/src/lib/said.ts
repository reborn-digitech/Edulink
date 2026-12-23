import { FACULTY_DESIGNATIONS } from "@edulink/contracts";
import { translator, type Translate, type TranslationKey } from "./i18n/dictionary";
import { formatDateKey, isDateKey } from "./dates";

/**
 * WORDS FOR A CODE THAT WAS STORED (23 December 2026). A staff record's designation is typed by the office, and some
 * records hold the rank's code of the college's own list instead ("ASSISTANT_PROFESSOR"); a label made for a list of
 * filings or cycles joins codes and year-first days. Whoever draws one of them passes it through here.
 */

const RANKS: ReadonlySet<string> = new Set(FACULTY_DESIGNATIONS);

/** A staff record's designation as it is read: the rank's name where its code was stored, else what the office typed. */
export function designationText(t: Translate, designation: string | null | undefined): string | null {
  if (!designation) return null;
  return RANKS.has(designation) ? t(`iqac.designation.${designation}` as TranslationKey) : designation;
}

const letters = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}]+/gu, " ").trim().replace(/\basst\b/g, "assistant").replace(/\bassoc\b/g, "associate").replace(/\bprof\b/g, "professor");
/** The ranks by their names in the three languages, the longest first, so that an assistant professor is not read as a professor too. */
let rankNames: [string, string][] | undefined;
const namesOfRanks = () => (rankNames ??= (["en", "hi", "mr"] as const).flatMap((l) => FACULTY_DESIGNATIONS.map((d): [string, string] => [letters(translator(l)(`iqac.designation.${d}` as TranslationKey)), d])).sort((a, b) => b[0].length - a[0].length));

/** Whether a designation typed by the office says this rank of the college's list: its code, its name in any of the three languages, or its name with more beside it ("Professor and Head"). */
export function namesRank(typed: string, rank: string): boolean {
  if (typed === rank) return true;
  let rest = ` ${letters(typed)} `;
  for (const [name, code] of namesOfRanks()) {
    if (!rest.includes(` ${name} `)) continue;
    if (code === rank) return true;
    rest = rest.replace(` ${name} `, " · ");
  }
  return false;
}

const LISTS = ["iqac.framework", "iqac.filingKind", "iqac.filingStatus", "iqac.designation", "institution.kind"] as const;

/** One code of those lists in words, or null for any other word. */
function codeWords(t: Translate, code: string): string | null {
  for (const list of LISTS) {
    const key = `${list}.${code}`;
    const words = t(key as TranslationKey);
    if (words !== key) return words;
  }
  return null;
}

const DAY = /\b\d{4}-\d{2}-\d{2}\b/g;
const day = (key: string, locale: string) => (isDateKey(key) ? formatDateKey(key, { day: "numeric", month: "short", year: "numeric" }, locale) : key);

/** Every year-first day in a line, day first. */
export const daysSaid = (text: string, locale: string): string => text.replace(DAY, (key) => day(key, locale));

/** A label that opens or closes with a code ("AICTE_DISCLOSURE 2026 · DRAFT", "AFFILIATED_UG 2022-06-01–2027-05-31"), in the reader's words. */
export const labelSaid = (t: Translate, label: string, locale: string): string =>
  daysSaid(label.replace(/^[A-Z][A-Z0-9_]+(?= \d{4}\b)|(?<= · )[A-Z][A-Z_]+$/g, (code) => codeWords(t, code) ?? code), locale);

const inEnglish = translator("en");

/** The designation for a paper in English: a pay slip, a letter of appointment. */
export const designationOnPaper = (designation: string | null | undefined) => designationText(inEnglish, designation);

/** A cell of a published paper, which is in English and frozen: one that is nothing but a code or a day is said in words. */
export function paperCell(cell: string | number): string {
  const text = String(cell);
  if (/^[A-Z]+(_[A-Z]+)+$/.test(text)) return codeWords(inEnglish, text) ?? text;
  return isDateKey(text) ? day(text, "en") : text;
}
