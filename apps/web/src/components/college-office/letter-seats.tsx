import type { LetterSeats } from "@/lib/college-admissions";
import type { Translate } from "@/lib/i18n/dictionary";

/** Where the letters on file give a programme fewer seats than its first year holds or its round offers: said before anybody is admitted, and stopping nobody. */
export function LetterSeatLines({ t, letters }: { t: Translate; letters: readonly LetterSeats[] }) {
  if (letters.length === 0) return null;
  return (
    <div data-testid="letter-seats" className="space-y-1 text-sm text-warn">
      {letters.map(({ programmeId, code, session, seats, admitted, offered }) => (
        <p key={programmeId}>{offered === null ? t("collegeOffice.letterSeats", { programme: code, session, seats, admitted }) : t("collegeOffice.letterSeatsRound", { programme: code, session, seats, admitted, offered })}</p>
      ))}
      <p>{t("collegeOffice.letterSeatsCheck")}</p>
    </div>
  );
}
