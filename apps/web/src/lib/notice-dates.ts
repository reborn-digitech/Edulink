import { formatDateKey, isDateKey } from "./dates";
import { translator, type TranslationKey } from "./i18n/dictionary";
import type { Locale } from "./i18n/locales";

/**
 * A DATE IN A NOTICE, KEPT AS A DATE (campaign B-15's leftover, 5 Oct 2026).
 *
 * A notification's sentence is a key and its variables, said in the
 * recipient's language when it is written and said again in the reader's
 * language of today on the notifications page (notify.ts). The dates in it
 * were not: the leave, cover and absence notices passed a date already
 * formatted in English ("Wednesday, 9 September"), so a Marathi reader read
 * an English date inside a Marathi sentence, and kept reading it after
 * switching language. Now such a variable carries the date key with a marker,
 * `noticeDate("2026-09-09", "long")` → "@date:long:2026-09-09", and every
 * place that says the sentence (`notify`, the notifications page, the phone's
 * list) passes the variables through `localiseVars`, which formats each
 * marked date in that reader's language. A value that is nothing but a date
 * key ("2027-01-22", as a dozen notices passed it) is read as a plain date
 * too, in the rows already stored as in a new one; any other value is left
 * as it is.
 */

export type NoticeDateStyle = "short" | "long" | "plain";

const STYLES: Record<NoticeDateStyle, Intl.DateTimeFormatOptions> = {
  // As formatDateKey's default: "Wed, 9 Sept".
  short: { weekday: "short", day: "numeric", month: "short" },
  // As the absence notice wrote it: "Wednesday, 9 September".
  long: { weekday: "long", day: "numeric", month: "long" },
  // A date with no weekday: "9 Sept 2026".
  plain: { day: "numeric", month: "short", year: "numeric" },
};

const MARK = /^@date:(short|long|plain):(\d{4}-\d{2}-\d{2})$/;

/** A date variable for a notice: said in each reader's language wherever the notice is said. */
export function noticeDate(dateKey: string, style: NoticeDateStyle = "short"): string {
  return isDateKey(dateKey) ? `@date:${style}:${dateKey}` : dateKey;
}

const WORD = /^@word:([\w.]+)$/;
/** A variable that is itself a word of the dictionary, as the kind of a paper: kept by its key and said in each reader's language, never as a code or in the sender's. */
export const noticeWord = (key: TranslationKey): string => `@word:${key}`;

/** The variables with every marked word and date, and every bare date, said for `locale`; anything else untouched. */
export function localiseVars<T extends Record<string, string | number> | undefined>(vars: T, locale: string | undefined): T {
  if (!vars) return vars;
  let out: Record<string, string | number> | null = null;
  for (const [name, value] of Object.entries(vars)) {
    if (typeof value !== "string") continue;
    const word = WORD.exec(value);
    if (word) {
      out ??= { ...vars };
      out[name] = translator((locale ?? "en") as Locale)(word[1] as TranslationKey);
      continue;
    }
    const m = MARK.exec(isDateKey(value) ? noticeDate(value, "plain") : value);
    if (!m) continue;
    out ??= { ...vars };
    out[name] = formatDateKey(m[2]!, STYLES[m[1] as NoticeDateStyle], locale);
  }
  return (out ?? vars) as T;
}
