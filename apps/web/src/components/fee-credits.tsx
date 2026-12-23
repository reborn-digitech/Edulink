import { formatPaise, type Locale } from "@edulink/i18n";
import { formatDateKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";

/**
 * Under a term's name: each concession given after money was paid on it, with its day, and where they come to more
 * than was left to pay, by how much. Nothing for a term without one, which is every term of a school.
 */
export function FeeCredits({ t, locale, credits, askedPaise, paidPaise }: { t: Translate; locale: string; credits: { onKey: string; amountPaise: number }[] | undefined; askedPaise: number; paidPaise: number }) {
  if (!credits?.length) return null;
  return (
    <span className="block text-xs font-normal text-fg-muted" data-testid="fee-credits">
      {credits.map((c, i) => (
        <span key={i} className="block">
          {t("fees.creditLine", { date: formatDateKey(c.onKey, { day: "numeric", month: "short", year: "numeric" }, locale), amount: formatPaise(c.amountPaise, locale as Locale) })}
        </span>
      ))}
      {paidPaise > askedPaise ? <span className="block text-warn">{t("fees.creditPaidOver", { amount: formatPaise(paidPaise - askedPaise, locale as Locale) })}</span> : null}
    </span>
  );
}
