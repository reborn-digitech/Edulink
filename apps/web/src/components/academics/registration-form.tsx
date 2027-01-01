import { besideDegree, exactCredits, type RegistrationView } from "@edulink/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { ActionForm } from "@/components/ui/action-form";
import { SelectField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { CourseTick, KeptTick } from "./course-tick";
import { exitsSentence, KIND_KEY } from "./parts";
import { trackTitle } from "./tracks";
import type { Translate } from "@/lib/i18n/dictionary";
import { isoToDisplayDate } from "@/lib/dates";
import type { FormState } from "@/lib/form-state";

/**
 * A term's registration as a form: core courses ticked and fixed, the rest
 * to choose, the courses opened to them from outside and the classes attended
 * again each under a heading of its own, the credits against the scheme's, the
 * exits; and once registration has closed, the courses that may still be given
 * up (`withdraw`). The same form for a student (/student/registration) and the
 * office on their behalf (`office`), who may say that a course asked for first
 * was passed before results were kept here. A student on a minor, honours or the
 * research year says beside each chosen course whether it is taken for that.
 * A refusal keeps every tick and choice, and stands at the course it is about.
 */
export function RegistrationForm({ t, view, action, withdraw, office = false, hidden = {} }: { t: Translate; view: RegistrationView; action: (previous: FormState, form: FormData) => Promise<FormState>; withdraw?: (form: FormData) => Promise<void>; office?: boolean; hidden?: Record<string, string> }) {
  if (!view.programme) return <EmptyState className="border-0 bg-transparent py-4" title={t("academics.noSeatTitle")} description={t("academics.noSeatBody")} />;
  if (!view.term) return <EmptyState className="border-0 bg-transparent py-4" title={t("academics.noTermTitle")} description={t("academics.noTermBody")} />;
  const p = view.programme;
  const tracks = view.tracks ?? [];
  // The classes attended again stand under a heading of their own, none of them chosen beforehand.
  const own = view.offerings.filter((o) => !o.again && !o.openFrom);
  const opened = view.offerings.filter((o) => o.openFrom);
  const again = view.offerings.filter((o) => o.again);
  // A core course is the degree's own: only the research year, which is of the degree, may have it.
  const mayBeFor = (o: (typeof own)[number]) => (o.kind === "CORE" ? tracks.filter((x) => !besideDegree(x.kind)) : tracks);
  const list = (rows: typeof own) => (
    <ul className="divide-y divide-border rounded-[var(--radius-md)] border border-border text-sm">
      {rows.map((o) => (
        <li key={o.offeringId}>
          <CourseTick offeringId={o.offeringId} chosen={o.chosen} fixed={o.required} disabled={o.required || !view.open || (!office && !o.chosen && o.needs?.passed === false)} badge={o.required ? <Badge tone="info">{t("academics.required")}</Badge> : null}>
            <span className="flex-1">
              <span className="font-medium text-fg">{o.courseCode}</span> {o.courseName}
              <span className="block text-fg-muted">{[t(KIND_KEY[o.kind]!), o.openFrom ?? null, (o.again || o.openFrom) && o.semester ? t("academics.againSemester", { semester: o.semester }) : null, (exactCredits(o) === 1 ? t("academics.creditsNOne", { n: 1 }) : t("academics.creditsN", { n: exactCredits(o) })), o.facultyName, o.divisionName ?? t("academics.sharedAcrossDivisions"), o.seatsLeft === null ? null : o.seatsLeft === 1 ? t("academics.seatsLeftOne", { n: 1 }) : t("academics.seatsLeft", { n: o.seatsLeft })].filter(Boolean).join(" · ")}</span>
              {o.passed && (view.open || o.mayWithdraw) ? <span className="block text-fg-muted">{t("academics.passedMayLeave")}</span> : null}
              {o.needs ? <span className="block text-fg-muted">{t(o.needs.passed ? "academics.needsPassed" : "academics.needsNotPassed", { code: o.needs.code, name: o.needs.name })}</span> : null}
            </span>
          </CourseTick>
          {view.open && mayBeFor(o).length && !o.required && (!o.trackId || tracks.some((x) => x.id === o.trackId)) ? (
            <SelectField className="px-3 pb-3 sm:max-w-sm sm:pl-11" label={t("academics.trackTakenFor", { course: o.courseCode })} name={`track-${o.offeringId}`} defaultValue={o.trackId ?? ""}>
              <option value="">{t("academics.trackForDegree")}</option>
              {mayBeFor(o).map((x) => <option key={x.id} value={x.id}>{trackTitle(t, x)}</option>)}
            </SelectField>
          ) : null}
        </li>
      ))}
    </ul>
  );
  const leaves = withdraw ? view.offerings.filter((o) => o.mayWithdraw) : [];
  const earned = exactCredits({ credits: view.creditsEarned, creditsTenths: view.creditsEarnedTenths });
  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">
        {t("academics.seatLine", { programme: `${p.code} ${p.name}`, scheme: p.schemeName, semester: p.semester, division: p.divisionName ?? "—", roll: p.rollNumber ?? "—" })}
        {p.prn ? ` · ${t("academics.prnLine", { prn: p.prn })}` : ""}
      </p>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        {view.open ? <Badge tone="ok">{view.lateUntil ? t("academics.lateOpenUntil", { until: isoToDisplayDate(view.lateUntil) }) : t("academics.windowOpen", { to: isoToDisplayDate(view.term.registrationClosesOn) })}</Badge> : <Badge tone="neutral">{t("academics.windowShut", { from: isoToDisplayDate(view.term.registrationOpensOn), to: isoToDisplayDate(view.term.registrationClosesOn) })}</Badge>}
        <span className="text-fg-muted">{t("academics.creditsBand", { chosen: exactCredits({ credits: view.chosenCredits, creditsTenths: view.chosenCreditsTenths }), min: view.minCredits, max: view.maxCredits })}{view.againCredits ? ` · ${t("academics.againCredits", { credits: exactCredits({ credits: view.againCredits, creditsTenths: view.againCreditsTenths }) })}` : ""}{view.trackCreditsTenths ? ` · ${t("academics.trackCreditsChosen", { credits: view.trackCreditsTenths / 10 })}` : ""}</span>
      </p>
      {view.open && tracks.length ? <p className="text-sm text-fg-muted">{t("academics.trackChooseBody")}</p> : null}
      {earned ? <p className="text-sm text-fg-muted">{t("academics.creditsEarnedLine", { n: earned })}</p> : null}
      {view.passedAlready?.length ? <p className="text-sm text-fg-muted">{t("academics.passedAlready", { courses: view.passedAlready.map((k) => `${k.courseCode} ${k.courseName}`).join(", ") })}</p> : null}
      {view.offerings.length === 0 ? (
        view.passedAlready?.length ? null : <EmptyState className="border-0 bg-transparent py-4" title={t("academics.noOfferingsTitle")} description={t("academics.noOfferingsBody")} />
      ) : (
        // Another student's form is another form: what was typed and refused on one is not carried to the next.
        <ActionForm key={`${view.studentMembershipId} ${view.term.id}`} action={action} className="space-y-3">
          {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <input type="hidden" name="termId" value={view.term.id} />
          {tracks.length ? <input type="hidden" name="tracksShown" value="1" /> : null}
          {own.length ? list(own) : null}
          {opened.length ? (
            <section aria-labelledby="open-to-you" className="space-y-2">
              <h3 id="open-to-you" className="text-sm font-semibold text-fg">{t("academics.openTitle")}</h3>
              <p className="text-sm text-fg-muted">{t("academics.openBody")}</p>
              {list(opened)}
            </section>
          ) : null}
          {again.length ? (
            <section aria-labelledby="attend-again" className="space-y-2">
              <h3 id="attend-again" className="text-sm font-semibold text-fg">{t("academics.againTitle")}</h3>
              <p className="text-sm text-fg-muted">{t("academics.againChooseBody")}</p>
              {list(again)}
            </section>
          ) : null}
          {view.open && office && view.offerings.some((o) => o.needs?.passed === false) ? <KeptTick name="neededPassed" value="1" label={t("academics.neededPassedTick")} description={t("academics.neededPassedHint")} /> : null}
          {view.open ? <Button type="submit">{t("academics.register")}</Button> : null}
        </ActionForm>
      )}
      {leaves.length && view.term.withdrawBy ? (
        <section aria-labelledby="give-up" className="space-y-2">
          <h3 id="give-up" className="text-sm font-semibold text-fg">{t("academics.withdrawTitle")}</h3>
          <p className="text-sm text-fg-muted">{t("academics.withdrawBody", { until: isoToDisplayDate(view.term.withdrawBy) })}</p>
          <ul className="flex flex-wrap gap-2">
            {leaves.map((o) => (
              <li key={o.offeringId}>
                <form action={withdraw}>
                  {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
                  <input type="hidden" name="offeringId" value={o.offeringId} />
                  <ConfirmSubmit size="sm" variant="secondary" confirm={t("academics.withdrawConfirm", { course: `${o.courseCode} ${o.courseName}` })}>{t("academics.withdrawButton", { course: o.courseCode })}</ConfirmSubmit>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {view.withdrawn?.length ? (
        <ul className="text-sm text-fg-muted">
          {view.withdrawn.map((w) => <li key={w.offeringId}>{t("academics.withdrawnLine", { course: `${w.courseCode} ${w.courseName}`, date: isoToDisplayDate(w.on) })}</li>)}
        </ul>
      ) : null}
      {view.exitPoints.length ? <p className="text-sm text-fg-muted">{exitsSentence(view.exitPoints, t)}</p> : null}
    </div>
  );
}
