import { DEFAULT_LOCALE, type Locale } from "./locales";
import { isCollegeKind } from "@edulink/contracts";
import { format, sentenceFor, translatorFor, type Dictionary, type Translate, type TranslationKey } from "./core";

export { format, translatorFor, type Dictionary, type Translate, type TranslationKey };

/**
 * The translation engine. Client-safe by construction — no `server-only`, no
 * database, no `next/headers`. It is a lookup and a string replace.
 *
 * WRITTEN RATHER THAN INSTALLED, on the same grounds as `totp.ts`. The usual
 * choice here is next-intl, which is good software and wants a `[locale]`
 * segment in front of every route. This app has 58 routes, an RLS layer that
 * reads the URL nowhere, and a locale that already lives on the user row and
 * already drives Practice. Adding a URL dimension to move a preference we
 * already store would be a large migration to arrive where we started.
 *
 * The cost is real and worth naming: no ICU message format, so no gendered
 * agreement and no plural categories. A counted string that a reader can see at
 * one has a `<key>One` sibling its caller chooses at one; not every counted
 * string has one yet (TA-332: see the header of `en.ts`). When choosing cannot
 * serve, that is the day to reach for a library — not before.
 */

/** Same shape as `en`, but every leaf widened from its literal to `string`. */
// The dictionaries and the fold live in @edulink/i18n now, shared with the
// phone; the server-side translator with its English fallback stays here.
export { DICTIONARIES, dictionaryFor } from "@edulink/i18n/dictionaries";
import { DICTIONARIES } from "@edulink/i18n/dictionaries";
export function resolve(
  dictionary: Dictionary,
  key: string,
  vars?: Record<string, string | number>,
  atCollege = false,
): string {
  const value = sentenceFor(dictionary, key, atCollege) ?? sentenceFor(DICTIONARIES[DEFAULT_LOCALE], key, atCollege) ?? key;
  return format(value, vars);
}

/**
 * Builds the `t` for one locale. `kind` is the kind (School.kind) of the institution the words are about, for a
 * message made outside its reader's own request: a college's own sentences are used where it is a college. Left out,
 * it speaks as to a school, which is right only for a sentence of the platform's own.
 */
export function translator(locale: Locale, kind?: string | null): Translate {
  const dictionary = DICTIONARIES[locale] ?? DICTIONARIES[DEFAULT_LOCALE];
  const atCollege = isCollegeKind(kind);
  return (key, vars) => resolve(dictionary, key, vars, atCollege);
}

