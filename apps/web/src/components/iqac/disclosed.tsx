import type { DisclosedCommittee, DisclosedLetter } from "@edulink/contracts";
import { sessionsWords, word } from "@/app/(app)/admin/approvals/words";
import { day, keyed } from "@/components/iqac/parts";
import type { Translate } from "@/lib/i18n/dictionary";

/**
 * AICTE's letters and the committees of the mandatory disclosure (24 Dec 2026), drawn alike on the public page and on the
 * card where the college reads beforehand what goes out.
 */
export function DisclosedLetters({ t, locale, letters, found, withdrawn, paper }: { t: Translate; locale: string; letters: DisclosedLetter[]; found: number; /** The letters taken back since the page was published. */ withdrawn?: ReadonlySet<string>; /** Where the letter's paper opens for this reader; null where it does not. */ paper: (letter: DisclosedLetter) => string | null }) {
  return (
    <>
      <ul className="divide-y divide-border text-sm">
        {letters.map((l) => {
          const [name, sessions, href] = [word(t, "kind", l.kind), sessionsWords(t, l), paper(l)];
          return (
            <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
              <span className="min-w-0 flex-1 basis-56 break-words">
                <span className="font-medium text-fg">{[sessions, name].filter(Boolean).join(" · ")}</span>
                <span className="block text-fg-muted">{[l.letterNumber ? t("approvals.letterNumberLine", { number: l.letterNumber }) : null, l.letterDate ? day(l.letterDate, locale) : null].filter(Boolean).join(" · ")}</span>
              </span>
              {href ? (
                <a className="inline-flex min-h-11 items-center text-accent-strong underline" href={href} target="_blank" rel="noreferrer" aria-label={[t("approvals.openPaper"), name, l.letterNumber, sessions].filter(Boolean).join(", ")}>
                  {t("approvals.openPaper")}
                </a>
              ) : (
                <span className="text-fg-muted">{t(withdrawn?.has(l.id) ? "iqac.publicLetterWithdrawn" : "approvals.noPaper")}</span>
              )}
            </li>
          );
        })}
      </ul>
      {found > letters.length ? <p className="text-sm text-fg-muted">{t("iqac.publicLettersCut", { shown: letters.length, count: found })}</p> : null}
    </>
  );
}

/** Harassment and ragging are named here by their committees and how to reach them, and never by a number of complaints. */
export function DisclosedCommittees({ t, committees }: { t: Translate; committees: DisclosedCommittee[] }) {
  const tt = keyed(t);
  if (committees.length === 0) return <p className="text-sm text-fg-muted">{t("iqac.publicNoCommittees")}</p>;
  return (
    <>
      <dl className="space-y-3 text-sm">
        {committees.map((c, i) => (
          <div key={i}>
            <dt className="break-words font-medium text-fg">{c.name}</dt>
            {c.members.map((m, j) => (
              <dd key={j} className="break-words">
                {m.name}
                <span className="text-fg-muted"> · {[m.seat === "MEMBER" && m.role ? null : tt("iqac.committeeSeat." + m.seat), m.role || null].filter(Boolean).join(" · ")}</span>
              </dd>
            ))}
            {c.members.length === 0 ? <dd className="text-fg-muted">{t("iqac.publicNoMembers")}</dd> : null}
          </div>
        ))}
      </dl>
      {committees.some((c) => c.kind === "ICC" || c.kind === "ANTI_RAGGING") ? <p className="text-sm">{t("iqac.publicReach")}</p> : null}
    </>
  );
}
