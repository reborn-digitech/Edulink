import Link from "next/link";
import { RESULT_DUE_DAYS, WITHHELD_REASONS, type ExamMissedPapers, type ExamSessionRow, type ExamWithheldView } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { SelectField, TextField } from "@/components/ui/field";
import { holdResultAction, missedAgainAction, missedBackAction, missedDropAction, openMissedAction, releaseResultAction, resultDelayAction } from "@/app/(app)/exam-cell/actions";
import type { Translate } from "@/lib/i18n/dictionary";
import { day, daysLine, HELD_REASON_KEY, Hidden, MISSED_REASON_KEY } from "./parts";

/** The results tab beside its runs: the days the result has taken, the students set aside, and the papers of the term nobody was entered for by their student. */

const who = (p: { name: string; code: string | null }) => [p.name, p.code].filter(Boolean).join(" · ");

export function ResultDaysCard({ t, sessionId, days, canWrite, back }: { t: Translate; sessionId: string; days: NonNullable<ExamSessionRow["resultDays"]>; canWrite: boolean; back: string }) {
  const late = days.days > RESULT_DUE_DAYS;
  return (
    <Card>
      <CardHeader title={t("examCell.daysTitle")} description={t("examCell.daysHint")} />
      <CardBody className="space-y-3 text-sm">
        <p className={late ? "font-medium text-warn" : undefined}>{daysLine(t, days)}</p>
        {canWrite && (late || days.reason) ? (
          <ActionForm action={resultDelayAction} className="space-y-3">
            <Hidden fields={{ sessionId, back }} />
            <TextField label={t("examCell.delayLabel")} hint={t("examCell.delayHint")} name="reason" maxLength={500} defaultValue={days.reason ?? ""} />
            <Button type="submit" variant="secondary">
              {t("examCell.delaySave")}
            </Button>
          </ActionForm>
        ) : days.reason ? (
          <p>{t("examCell.delayLine", { reason: days.reason })}</p>
        ) : null}
      </CardBody>
    </Card>
  );
}

export function WithheldCard({ t, locale, zone, session, held, back }: { t: Translate; locale: string; zone: string; session: { id: string; status: string }; held: ExamWithheldView; back: string }) {
  const label = (o: ExamWithheldView["others"][number]) => (o.waiting.length > 0 ? t("examCell.holdWaits", { name: who(o), courses: o.waiting.join(", ") }) : o.undecided ? t("examCell.holdCase", { name: who(o) }) : who(o));
  const mayHold = held.canWrite && session.status !== "DRAFT" && session.status !== "FORMS" && held.others.length + held.standing.length > 0;
  return (
    <Card>
      <CardHeader title={t("examCell.heldTitle")} description={t("examCell.heldHint")} />
      <CardBody className="space-y-3 text-sm">
        {held.standing.length === 0 ? <p className="text-fg-muted">{t("examCell.heldNone")}</p> : null}
        {held.standing.map((h) => (
          <div key={h.studentMembershipId} className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-medium">{who(h)}</p>
              <p className="text-fg-muted">{[t(HELD_REASON_KEY[h.reason]), t("examCell.heldSince", { date: day(h.heldAt, locale, zone) }), h.note].filter(Boolean).join(" · ")}</p>
            </div>
            {held.canWrite ? (
              <ActionForm action={releaseResultAction}>
                <Hidden fields={{ sessionId: session.id, studentMembershipId: h.studentMembershipId, back }} />
                <Button type="submit" size="sm" variant="secondary" aria-label={t("examCell.releaseFor", { name: h.name })}>
                  {t("examCell.release")}
                </Button>
              </ActionForm>
            ) : null}
          </div>
        ))}
        {held.released.length > 0 ? <p className="rounded-[var(--radius-md)] bg-warn-soft p-3 text-warn">{t("examCell.heldReleased", { names: held.released.map(who).join(", ") })}</p> : null}
        {mayHold ? (
          <ActionForm action={holdResultAction} className="grid gap-3 sm:grid-cols-2">
            <Hidden fields={{ sessionId: session.id, back }} />
            <SelectField label={t("examCell.student")} name="studentMembershipId" required>
              {held.others.map((o) => (
                <option key={o.studentMembershipId} value={o.studentMembershipId}>
                  {label(o)}
                </option>
              ))}
              {held.standing.map((h) => (
                <option key={h.studentMembershipId} value={h.studentMembershipId}>
                  {t("examCell.holdAgain", { name: who(h) })}
                </option>
              ))}
            </SelectField>
            <SelectField label={t("examCell.holdReason")} name="reason" required>
              {WITHHELD_REASONS.map((r) => (
                <option key={r} value={r}>
                  {t(HELD_REASON_KEY[r])}
                </option>
              ))}
            </SelectField>
            <TextField label={t("examCell.holdNote")} hint={t("examCell.holdNoteHint")} name="note" maxLength={300} className="sm:col-span-2" />
            <div className="sm:col-span-2">
              <Button type="submit" variant="secondary">
                {t("examCell.hold")}
              </Button>
            </div>
          </ActionForm>
        ) : null}
      </CardBody>
    </Card>
  );
}

type MissedLine = NonNullable<ExamMissedPapers["waitingList"]>[number];
const paperLine = (t: Translate, m: MissedLine) =>
  `${who(m)} · ${m.courseCode} · ${t(MISSED_REASON_KEY[m.reason])}${m.percent !== null && m.threshold !== null ? ` (${t("examCell.missedShortOf", { percent: m.percent, threshold: m.threshold })})` : ""}`;

/** More of them than this are folded away: the button stands within sight of its count. */
const WHOSE_SHOWN = 10;
/** Whose papers the button would open, and why nobody was entered for them: read before it is pressed. */
function WhosePapers({ t, papers, total }: { t: Translate; papers: MissedLine[]; total: number }) {
  const list = (
    <>
      <ul className="space-y-1">
        {papers.map((m, i) => (
          <li key={i}>{paperLine(t, m)}</li>
        ))}
      </ul>
      {total > papers.length ? <p className="text-fg-muted">{t("examCell.missedFirst", { shown: papers.length, total })}</p> : null}
    </>
  );
  return papers.length > WHOSE_SHOWN ? (
    <details>
      <summary className="min-h-11 cursor-pointer py-2.5 text-accent-strong">{t("examCell.missedWhose")}</summary>
      {list}
    </details>
  ) : (
    list
  );
}

export function MissedPapersCard({ t, sessionId, missed, back }: { t: Translate; sessionId: string; missed: ExamMissedPapers; back: string }) {
  const pages = Math.ceil(missed.total / missed.pageSize);
  return (
    <Card id="missed">
      <CardHeader title={t("examCell.missedTitle")} description={t("examCell.missedHint")} />
      <CardBody className="space-y-2 text-sm">
        {missed.waiting.papers === 0 && missed.total === 0 ? <p className="text-fg-muted">{t("examCell.missedNone")}</p> : null}
        {missed.stillPassed ? <p className="font-medium text-warn">{t("examCell.missedStillPassed", { count: missed.stillPassed })}</p> : null}
        {missed.waiting.papers > 0 ? (
          <div className="space-y-2">
            <p>{t(missed.published ? "examCell.missedWaiting" : "examCell.missedToCome", { papers: missed.waiting.papers, students: missed.waiting.students })}</p>
            {missed.waitingList ? <WhosePapers t={t} papers={missed.waitingList} total={missed.waiting.papers} /> : null}
            {missed.published && missed.canWrite ? (
              <ActionForm action={openMissedAction}>
                <Hidden fields={{ sessionId, back }} />
                <Button type="submit" size="sm">
                  {t("examCell.missedOpen")}
                </Button>
              </ActionForm>
            ) : null}
          </div>
        ) : null}
        {missed.elsewhere ? <p className="text-fg-muted">{t("examCell.missedElsewhere", { papers: missed.elsewhere.papers, students: missed.elsewhere.students })}</p> : null}
        {missed.total > 0 ? <p className="font-medium">{t("examCell.missedCount", { count: missed.total })}</p> : null}
        {missed.opened.map((m) => (
          <div key={`${m.studentMembershipId}|${m.courseId}`} className="flex flex-wrap items-center justify-between gap-2">
            <p>{paperLine(t, m)}</p>
            {missed.canWrite ? (
              <ActionForm action={missedBackAction}>
                <Hidden fields={{ sessionId, studentMembershipId: m.studentMembershipId, courseId: m.courseId, back }} />
                <Button type="submit" size="sm" variant="ghost" aria-label={t("examCell.missedBackFor", { name: m.name, course: m.courseCode })}>
                  {t("examCell.missedBack")}
                </Button>
              </ActionForm>
            ) : null}
          </div>
        ))}
        {pages > 1 ? (
          <nav className="flex gap-3" aria-label={t("examCell.missedTitle")}>
            {Array.from({ length: pages }, (_, i) => i + 1).map((n) =>
              n === missed.page ? (
                <span key={n} aria-current="page" className="font-semibold">
                  {n}
                </span>
              ) : (
                <Link key={n} href={`${back}?missed=${n}#missed`} className="text-accent-strong hover:underline">
                  {n}
                </Link>
              ),
            )}
          </nav>
        ) : null}
        {missed.takenBack?.length ? <p className="font-medium">{t("examCell.missedTakenBack", { count: missed.takenBack.length })}</p> : null}
        {missed.takenBack?.map((m) => (
          <div key={`back|${m.studentMembershipId}|${m.courseId}`} className="flex flex-wrap items-center justify-between gap-2">
            <p>
              {who(m)} · {m.courseCode}
            </p>
            {missed.canWrite ? (
              <ActionForm action={missedAgainAction}>
                <Hidden fields={{ sessionId, studentMembershipId: m.studentMembershipId, courseId: m.courseId, back }} />
                <Button type="submit" size="sm" variant="ghost" aria-label={t("examCell.missedAgainFor", { name: m.name, course: m.courseCode })}>
                  {t("examCell.missedAgain")}
                </Button>
              </ActionForm>
            ) : null}
            {missed.mayDrop ? (
              <ActionForm action={missedDropAction}>
                <Hidden fields={{ sessionId, studentMembershipId: m.studentMembershipId, courseId: m.courseId, back }} />
                <Button type="submit" size="sm" variant="ghost" aria-label={t("examCell.missedDropFor", { name: m.name, course: m.courseCode })}>
                  {t("examCell.missedDrop")}
                </Button>
              </ActionForm>
            ) : null}
          </div>
        ))}
        {missed.takenBack?.length && missed.canWrite ? <p className="text-fg-muted">{t("examCell.missedDropHint")}</p> : null}
      </CardBody>
    </Card>
  );
}
