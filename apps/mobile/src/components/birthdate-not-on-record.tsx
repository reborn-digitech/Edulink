import { birthdateNotOnRecordWords, type BirthdateNotOnRecord } from "@edulink/contracts";
import { useT } from "@/lib/i18n";
import { Text } from "./text";

/**
 * THAT THE READER'S DATE OF BIRTH IS NOT ON RECORD, as a screen draws it after a place's own words (decision 0012's
 * amendment to point 32, clause (e)): the sentence, in the form its answer carries, and after it, where the answer says
 * so, the sentence that the office can do this once Shalaghar has checked the school. One reading of the answer for
 * every screen, from the contract's own list of keys; the web draws the same list.
 */

/** The sentences as one text, a space between them. */
export const birthdateNotOnRecordText = (note: BirthdateNotOnRecord, t: ReturnType<typeof useT>): string =>
  birthdateNotOnRecordWords(note)
    .map((key) => t(key))
    .join(" ");

/** The line itself; nothing where the answer carries none, which is so for every reader but the person it is for. */
export function BirthdateNotOnRecordLine({ note, variant = "xs" }: { note: BirthdateNotOnRecord | null | undefined; variant?: "xs" | "sm" }) {
  const t = useT();
  if (!note) return null;
  return (
    <Text variant={variant} tone="muted">
      {birthdateNotOnRecordText(note, t)}
    </Text>
  );
}
