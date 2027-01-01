import type { CollegeDateView, CouncilWindow } from "@edulink/contracts";
import { word } from "@/app/(app)/admin/approvals/words";
import { Badge } from "@/components/ui/badge";
import { sessionLabel } from "@/lib/approvals";
import type { Translate } from "@/lib/i18n/dictionary";
import { day } from "./parts";

/** How far off a date is, in the words of the points beside it. */
export function LeftBadge({ t, left }: { t: Translate; left: number }) {
  const words = left === 0 ? t("approvalPoints.today") : left === -1 ? t("approvalPoints.lateOne") : left < 0 ? t("approvalPoints.lateMany", { count: -left }) : left === 1 ? t("approvalPoints.leftOne") : t("approvalPoints.leftMany", { count: left });
  return <Badge tone={left < 0 ? "danger" : left <= 7 ? "warn" : "neutral"}>{words}</Badge>;
}

/** A date's own words: what, by when, who asks for it and the note. */
export function DateFacts({ t, locale, d }: { t: Translate; locale: string; d: Pick<CollegeDateView, "title" | "body" | "dueOn" | "note" | "doneOn" | "daysLeft"> }) {
  return (
    <div className="min-w-0 space-y-1 break-words">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{d.title}</span>
        {d.doneOn ? <Badge tone="ok">{t("collegeDates.doneLine", { date: day(d.doneOn, locale) })}</Badge> : <LeftBadge t={t} left={d.daysLeft} />}
      </p>
      <p className="text-fg-muted">{[t("collegeDates.dueLine", { date: day(d.dueOn, locale) }), d.body ? word(t, "body", d.body) : ""].filter(Boolean).join(" · ")}</p>
      {d.note ? <p className="whitespace-pre-line">{d.note}</p> : null}
    </div>
  );
}

/** The windows of the councils that keep no usual days, as their notices say. */
export function CouncilWindows({ t, locale, windows }: { t: Translate; locale: string; windows: readonly CouncilWindow[] }) {
  return (
    <ul className="divide-y divide-border text-sm" data-testid="council-windows">
      {windows.map((w) => (
        <li key={w.code} className="space-y-1 py-2.5">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{w.label}</span>
            <span className="text-fg-muted">{t("collegeDates.forSession", { session: sessionLabel(w.session) })}</span>
            {w.appliedOn ? <Badge tone="ok">{t("iqac.calendarApplied", { date: day(w.appliedOn, locale) })}</Badge> : null}
          </p>
          <p>{[t("iqac.calendarDue", { from: day(w.from, locale), to: day(w.to, locale) }), w.lateUntil ? t("collegeDates.lateUntil", { date: day(w.lateUntil, locale) }) : ""].filter(Boolean).join(" · ")}</p>
          {w.note ? <p className="break-words text-fg-muted">{w.note}</p> : null}
          <a href={w.source} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center text-accent-strong underline underline-offset-4">
            {t("collegeDates.source")}
          </a>
        </li>
      ))}
    </ul>
  );
}
