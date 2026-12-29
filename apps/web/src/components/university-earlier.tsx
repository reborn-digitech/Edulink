import type { CollegeNumbers } from "@edulink/contracts";
import { formatDateKey } from "@/lib/dates";
import type { TranslationKey } from "@/lib/i18n/dictionary";

type T = (key: TranslationKey, vars?: Record<string, string | number>) => string;

/** What the university said for the programmes a student was in before: read on every page of the record, and corrected on none. */
export function UniversityEarlier({ university, t, locale }: { university: CollegeNumbers["university"]; t: T; locale: string }) {
  const day = (key: string) => formatDateKey(key, { day: "numeric", month: "short", year: "numeric" }, locale);
  return (university.earlier ?? []).map((e, n) => (
    <div key={n} className="space-y-1 text-sm">
      <h4 className="font-medium text-fg">{t("collegeOffice.uniEarlier", { programme: e.programmeCode })}</h4>
      {e.sentOn ? <p>{`${t("collegeOffice.uniSentOn")}: ${[day(e.sentOn), e.reference].filter(Boolean).join(", ")}`}</p> : null}
      {e.objections.map((o, i) => (
        <p key={i} className="text-fg-muted">{`${day(o.on)}: ${o.text} ${o.repliedOn ? `${t("collegeOffice.uniReply")}, ${day(o.repliedOn)}: ${o.reply}` : t("collegeOffice.uniNotAnswered")}`}</p>
      ))}
      <p>{e.result ? [t(`collegeOffice.uniState${e.result}` as TranslationKey), e.resultOn ? day(e.resultOn) : null].filter(Boolean).join(", ") : t("collegeOffice.uniNoResult")}</p>
    </div>
  ));
}
