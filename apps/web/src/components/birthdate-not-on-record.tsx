import { birthdateNotOnRecordWords, type BirthdateNotOnRecord } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";

/**
 * THAT THE READER'S DATE OF BIRTH IS NOT ON RECORD, as a page draws it after a place's own words (decision 0012's
 * amendment to point 32, clause (e)): the sentence, in the form its answer carries, and after it, where the answer says
 * so, the sentence that the office can do this once Shalaghar has checked the school. One reading of the answer for
 * every page, from the contract's own list of keys; the phone draws the same list.
 */

/** The sentences as one text, a space between them. */
export const birthdateNotOnRecordText = (note: BirthdateNotOnRecord, t: Translate): string =>
  birthdateNotOnRecordWords(note)
    .map((key) => t(key))
    .join(" ");

/** The line itself; nothing where the answer carries none, which is so for every reader but the person it is for. */
export function BirthdateNotOnRecordLine({ note, t, className = "text-xs text-fg-muted" }: { note: BirthdateNotOnRecord | null | undefined; t: Translate; className?: string }) {
  if (!note) return null;
  return (
    <p className={className} data-testid="birthdate-not-on-record">
      {birthdateNotOnRecordText(note, t)}
    </p>
  );
}
