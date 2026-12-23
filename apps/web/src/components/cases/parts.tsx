import type { CaseDetail, CaseRow } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { formatDateKey, formatInZone } from "@/lib/dates";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";

/** What every piece of these pages needs to say a coded word, a day and an hour in the reader's language and the college's own clock. */
export type Say = { t: Translate; word: (path: string) => string; day: (key: string) => string; time: (iso: string) => string };
export const say = (t: Translate, locale: Locale, timeZone: string): Say => ({
  t,
  word: (path) => t(path as TranslationKey),
  day: (key) => formatDateKey(key, { day: "numeric", month: "short", year: "numeric" }, locale),
  time: (iso) => formatInZone(new Date(iso), timeZone, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }, locale),
});

type Day = NonNullable<CaseRow["next"]>;
/** A legal day in words, "late" and "due" among them, never by its colour alone. The report to the police has an hour too, and a party's own day only passes. */
export function dayWords(d: Day, today: string, s: Say): string {
  const right = d.whose === "PARTY";
  const due = d.dueAt ? s.time(d.dueAt) : s.day(d.dueOn);
  if (d.doneOn) return d.doneOn <= d.dueOn && !d.late ? s.t("casePages.dayDone", { date: s.day(d.doneOn) }) : s.t(right ? "casePages.dayDoneAfter" : "casePages.dayDoneLate", { date: s.day(d.doneOn), due });
  if (right) return s.t(d.dueOn < today ? "casePages.dayPassed" : "casePages.dayOpen", { date: due });
  return s.t(d.late ? "casePages.dayLate" : "casePages.dayDue", { date: due });
}
/** The college is missing it now. */
export const isLate = (d: Day): boolean => d.late && !d.doneOn;

const TONE: Record<string, "neutral" | "info" | "ok" | "warn"> = { OPEN: "warn", ACKNOWLEDGED: "info", RESOLVED: "ok", ESCALATED: "warn" };
/** `waits`: the committee has said its word, and the college decides now. */
export const StateBadge = ({ state, waits, s }: { state: string; waits?: boolean; s: Say }) => (waits ? <Badge tone="warn">{s.t("casePages.stateWaits")}</Badge> : <Badge tone={TONE[state] ?? "neutral"}>{s.word(`casePages.state.${state}`)}</Badge>);

/** A step by its name. In ragging the person complained of is given no copy: the committee tells them in its own words. */
export const stepPath = (kind: string, code: string): string => (kind === "RAGGING" && (code === "COPY_SENT" || code === "COPY_RECEIVED") ? `voiceCase.told.${code}` : `casePages.step.${code}`);

/** Who somebody in the case is: the name, and that a typed one has no account. */
export const personName = (people: CaseDetail["people"], id: string | null): string | null => people.find((p) => p.id === id)?.name ?? null;

/** Something the reader must know before anything else on the page. */
export function Notice({ children, tone = "warn", title }: { children: React.ReactNode; tone?: "warn" | "info"; title?: string }) {
  return (
    <div role="note" className={`space-y-1 rounded-[var(--radius-md)] border px-3 py-2 text-sm ${tone === "warn" ? "border-warn/30 bg-warn-soft" : "border-border bg-surface-muted"}`}>
      {title ? <p className="font-medium">{title}</p> : null}
      {children}
    </div>
  );
}

/** A form that stays folded until it is wanted: a case has many, and most days need none of them. */
export function Folded({ title, intro, children, id }: { title: string; intro?: string; children: React.ReactNode; id?: string }) {
  return (
    <details id={id} className="rounded-[var(--radius-md)] border border-border">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 py-2 text-sm font-medium text-fg">{title}</summary>
      <div className="space-y-4 border-t border-border px-3 py-4">
        {intro ? <p className="text-sm text-fg-muted">{intro}</p> : null}
        {children}
      </div>
    </details>
  );
}
