import type { RegistrationView } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { exitsSentence, KIND_KEY } from "./parts";
import type { Translate } from "@/lib/i18n/dictionary";
import { isoToDisplayDate } from "@/lib/dates";

/**
 * A term's registration as a form: core courses ticked and fixed, the rest
 * to choose, the classes attended again under their own heading, the credits
 * against the scheme's, the exits. The same form for
 * a student (/student/registration) and the office on their behalf.
 */
export function RegistrationForm({ t, view, action, hidden = {} }: { t: Translate; view: RegistrationView; action: (form: FormData) => Promise<void>; hidden?: Record<string, string> }) {
  if (!view.programme) return <EmptyState className="border-0 bg-transparent py-4" title={t("academics.noSeatTitle")} description={t("academics.noSeatBody")} />;
  if (!view.term) return <EmptyState className="border-0 bg-transparent py-4" title={t("academics.noTermTitle")} description={t("academics.noTermBody")} />;
  const p = view.programme;
  // The classes attended again stand under a heading of their own, none of them chosen beforehand.
  const own = view.offerings.filter((o) => !o.again);
  const again = view.offerings.filter((o) => o.again);
  const list = (rows: typeof own) => (
    <ul className="divide-y divide-border rounded-[var(--radius-md)] border border-border text-sm">
      {rows.map((o) => (
        <li key={o.offeringId}>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2">
            <input type="checkbox" name="offeringId" value={o.offeringId} defaultChecked={o.chosen || o.required} disabled={o.required || !view.open} className="size-5" />
            <span className="flex-1">
              <span className="font-medium text-fg">{o.courseCode}</span> {o.courseName}
              <span className="block text-fg-muted">{[t(KIND_KEY[o.kind]!), o.again && o.semester ? t("academics.againSemester", { semester: o.semester }) : null, (o.credits === 1 ? t("academics.creditsNOne", { n: 1 }) : t("academics.creditsN", { n: o.credits })), o.facultyName, o.divisionName ?? t("academics.sharedAcrossDivisions"), o.seatsLeft === null ? null : o.seatsLeft === 1 ? t("academics.seatsLeftOne", { n: 1 }) : t("academics.seatsLeft", { n: o.seatsLeft })].filter(Boolean).join(" · ")}</span>
            </span>
            {o.required ? <Badge tone="info">{t("academics.required")}</Badge> : null}
          </label>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">
        {t("academics.seatLine", { programme: `${p.code} ${p.name}`, scheme: p.schemeName, semester: p.semester, division: p.divisionName ?? "—", roll: p.rollNumber ?? "—" })}
        {p.prn ? ` · ${t("academics.prnLine", { prn: p.prn })}` : ""}
      </p>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        {view.open ? <Badge tone="ok">{view.lateUntil ? t("academics.lateOpenUntil", { until: isoToDisplayDate(view.lateUntil) }) : t("academics.windowOpen", { to: isoToDisplayDate(view.term.registrationClosesOn) })}</Badge> : <Badge tone="neutral">{t("academics.windowShut", { from: isoToDisplayDate(view.term.registrationOpensOn), to: isoToDisplayDate(view.term.registrationClosesOn) })}</Badge>}
        <span className="text-fg-muted">{t("academics.creditsBand", { chosen: view.chosenCredits, min: view.minCredits, max: view.maxCredits })}{view.againCredits ? ` · ${t("academics.againCredits", { credits: view.againCredits })}` : ""}</span>
      </p>
      {view.offerings.length === 0 ? (
        <EmptyState className="border-0 bg-transparent py-4" title={t("academics.noOfferingsTitle")} description={t("academics.noOfferingsBody")} />
      ) : (
        <form action={action} className="space-y-3">
          {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <input type="hidden" name="termId" value={view.term.id} />
          {own.length ? list(own) : null}
          {again.length ? (
            <section aria-labelledby="attend-again" className="space-y-2">
              <h3 id="attend-again" className="text-sm font-semibold text-fg">{t("academics.againTitle")}</h3>
              <p className="text-sm text-fg-muted">{t("academics.againChooseBody")}</p>
              {list(again)}
            </section>
          ) : null}
          {view.open ? <Button type="submit">{t("academics.register")}</Button> : null}
        </form>
      )}
      {view.exitPoints.length ? <p className="text-sm text-fg-muted">{exitsSentence(view.exitPoints, t)}</p> : null}
    </div>
  );
}
