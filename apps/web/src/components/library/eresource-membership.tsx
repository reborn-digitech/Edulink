import Link from "next/link";
import type { EResourceView } from "@edulink/contracts";
import { LINK } from "@/components/module-flash";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { day, money } from "./parts";

const STANDING: Record<NonNullable<EResourceView["membership"]>["standing"], TranslationKey> = { RUNNING: "library.termRUNNING", ENDED: "library.termENDED", COMING: "library.termCOMING", NOT_SAID: "library.termNOT_SAID" };

type Membership = NonNullable<EResourceView["membership"]>;
/** Whether the membership runs today, and until when. */
export function standingWords(m: Membership, t: Translate, locale: string): string {
  if (m.runs?.renewedUntil) return t("library.termRENEWED", { until: day(m.runs.until, locale), renewed: day(m.runs.renewedUntil, locale) });
  if (m.runs?.againFrom) return t("library.termAGAIN", { until: day(m.runs.until, locale), from: day(m.runs.againFrom, locale) });
  return t(STANDING[m.standing], { from: m.validFrom ? day(m.validFrom, locale) : "", until: m.validUntil ? day(m.validUntil, locale) : "" });
}

/** A college's membership of an e-resource in one line, with the way to its page: the desk writes there, the principal and the quality coordinator read. */
export function MembershipLine({ resource: e, t, locale }: { resource: EResourceView; t: Translate; locale: string }) {
  const m = e.membership!;
  const parts = [
    m.memberNumber ? t("library.memberNumberShort", { number: m.memberNumber }) : null,
    standingWords(m, t, locale),
    m.costPaise === null ? null : t("library.costShort", { amount: money(m.costPaise, locale) }),
  ].filter(Boolean);
  return (
    <p className={`mt-1 text-xs ${m.standing === "ENDED" ? "font-medium text-danger" : "text-fg-muted"}`}>
      {parts.join(" · ")}
      {" · "}
      <Link className={LINK} href={`/library/e-resources/${e.id}`}>{t("library.membershipOpen")}<span className="sr-only">: {e.name}</span></Link>
    </p>
  );
}
