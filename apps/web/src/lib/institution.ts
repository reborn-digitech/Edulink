import { INSTITUTION_KINDS, isCollegeKind, STREAMS, type InstitutionKind } from "@edulink/contracts";
import type { Translate } from "./i18n/dictionary";

export { INSTITUTION_KINDS, isCollegeKind, type InstitutionKind };

/**
 * THE WORD FOR THE TENANT (4 October 2026). A tenant is a school, a junior
 * college, a college or an autonomous college (School.kind), and a sentence
 * that names it should say which. Client-safe: no data layer here, so a page,
 * a component and an email can all call it with the kind they already read
 * (`institutionKindOf` in modules.ts on the server, /api/v1/me's
 * `institutionKind` on the phone).
 *
 * A sentence that says "school" whatever the kind has a college's form of its own under `atCollege` in the
 * dictionaries, which the translator reads for a person at a college; these nouns are for a sentence that takes the
 * name of the kind as a word.
 */
function asKind(kind: string | null | undefined): InstitutionKind {
  return (INSTITUTION_KINDS as readonly string[]).includes(kind ?? "") ? (kind as InstitutionKind) : "SCHOOL";
}

/** The plain noun for a sentence: "school", "junior college", "college" (an autonomous college is a college). */
export function institutionNoun(kind: string | null | undefined, t: Translate): string {
  return t(`institution.noun.${asKind(kind)}`);
}

/** The kind's name as a label: "School", "Junior college", "College", "Autonomous college". */
export function institutionKindLabel(kind: string | null | undefined, t: Translate): string {
  return t(`institution.kind.${asKind(kind)}`);
}

/**
 * A college stream's name (5 Oct 2026): "Arts", "Engineering", "Health
 * sciences"… from `streams.<CODE>.name`; an unknown word is returned as it
 * came, so a list never drops one silently. Client-safe, as the two above.
 */
export function streamLabel(code: string, t: Translate): string {
  return (STREAMS as readonly string[]).includes(code) ? t(`streams.${code as (typeof STREAMS)[number]}.name`) : code;
}
