import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { ActionForm } from "@/components/ui/action-form";
import { DateField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { addMeetingAction, callMeetingAction, changeCallAction, changeMeetingAction, removeMeetingAction } from "@/app/(app)/iqac/actions";
import type { listCommittees } from "@/lib/iqac";
import type { Translate } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { isWorking, seatWord } from "./committee-members";
import { day, keyed } from "./parts";

type Committee = Awaited<ReturnType<typeof listCommittees>>["items"][number];
type Called = NonNullable<Committee["called"]>[number];
/** What the forms and the lists read of a meeting, called or held; left out where the reader may not. */
type Meeting = {
  id: string;
  at: string;
  minutesFileId?: string | null;
  actionTaken?: string;
  time?: string;
  place?: string;
  agenda?: string[];
  present?: { memberId: string; name: string }[];
  others?: string[];
  quorum?: { needed: number; came: number; met: boolean };
  decisions?: { text: string; who: string; by: string | null; doneOn: string | null }[];
  noticeOn?: string | null;
  version?: string;
  sat?: { id: string; name: string; seat: string }[];
};
/** `office`: whoever may change the members, to whom the page says how a member is reached. */
type Shown = { c: Committee; back: string; t: Translate; locale: Locale; office?: boolean };
/** The held meetings that stand open; the earlier ones are one press away. */
const OPEN = 12;
/** Empty lines for decisions beside those already written; saving gives as many again. */
const BLANK = 3;

const works = (c: Committee) => isWorking(c);

/** The meetings of a committee (24 Dec 2026): those called, with the notice; those held, with who came, the quorum and the decisions; and, for whoever keeps its record, the forms. */
export function CommitteeMeetings({ c, back, t, locale, today, office }: Shown & { today: string }) {
  const s = { c, back, t, locale, office };
  const held = c.meetings as Meeting[];
  const open = held.flatMap((m) => (m.decisions ?? []).filter((d) => !d.doneOn).map((d) => ({ ...d, at: m.at })));
  const lineOf = (m: Meeting) => <Held key={m.id} m={m} s={s} today={today} />;
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="font-medium">{t("iqac.meetingsTitle")}</p>
        {c.minutesShut ? <p className="text-fg-muted">{t("iqac.minutesShut")}</p> : null}
        {c.called?.length ? (
          <ul className="space-y-3">
            {c.called.map((m) => (
              <CalledMeeting key={m.id} m={m} s={s} today={today} />
            ))}
          </ul>
        ) : null}
        {held.length === 0 ? <p className="text-fg-muted">{t("iqac.noMeetings")}</p> : <ul className="divide-y divide-border">{held.slice(0, OPEN).map(lineOf)}</ul>}
        {held.length > OPEN ? (
          <details>
            <summary className="cursor-pointer text-accent-strong">{t("iqac.earlierMeetings", { n: held.length - OPEN })}</summary>
            <ul className="divide-y divide-border">{held.slice(OPEN).map(lineOf)}</ul>
          </details>
        ) : null}
        {c.earlier ? (
          <p className="text-fg-muted">
            {t("iqac.meetingsBefore", { n: c.earlier })}{" "}
            <a className="text-accent-strong underline" href={`${back}?all=${c.id}`}>{t("iqac.meetingsAll")}</a>
          </p>
        ) : null}
      </div>
      {open.length ? (
        <div>
          <p className="font-medium">{t("iqac.openDecisions")}</p>
          <ul className="list-disc space-y-1 pl-5">
            {open.map((d, i) => (
              <li key={i}>
                {[d.text, d.who, d.by ? t("iqac.decisionBy", { date: day(d.by, locale) }) : null, t("iqac.decisionFrom", { date: day(d.at, locale) })].filter(Boolean).join(" · ")} {d.by && d.by < today ? <Badge tone="warn">{t("iqac.decisionLate")}</Badge> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {c.canMinute ? (
        <div className="space-y-3 border-t border-border pt-3">
          <details>
            <summary className="cursor-pointer text-accent-strong">{t("iqac.callMeeting")}</summary>
            <div className="space-y-3 pt-3">
              <p className="text-fg-muted">{t(works(c) ? "iqac.callIntroClosed" : "iqac.callIntro")}</p>
              <ActionForm action={callMeetingAction} className="grid gap-3 sm:grid-cols-3">
                <Hidden s={s} />
                <Call s={s} />
                <div className="sm:col-span-3">
                  <Button type="submit" size="sm">
                    {t("iqac.callAndTell")}
                  </Button>
                </div>
              </ActionForm>
            </div>
          </details>
          <details>
            <summary className="cursor-pointer text-accent-strong">{t("iqac.recordMeeting")}</summary>
            <div className="space-y-3 pt-3">
              <p className="text-fg-muted">{t("iqac.recordPastHint")}</p>
              <ActionForm action={addMeetingAction} className="grid gap-3 sm:grid-cols-3">
                <Hidden s={s} />
                <Record s={s} sat={c.members.flatMap((m) => ((m.memberId ?? m.membershipId) && !m.startsOn ? [{ id: (m.memberId ?? m.membershipId)!, name: m.name, seat: m.seat ?? "MEMBER" }] : []))} />
                <div className="sm:col-span-3">
                  <Button type="submit" size="sm">
                    {t("iqac.addMeeting")}
                  </Button>
                </div>
              </ActionForm>
            </div>
          </details>
        </div>
      ) : null}
    </div>
  );
}

function Hidden({ s, m }: { s: Shown; m?: Meeting }) {
  return (
    <>
      <input type="hidden" name="back" value={s.back} />
      <input type="hidden" name="committeeId" value={s.c.id} />
      {m ? <input type="hidden" name="meetingId" value={m.id} /> : null}
      {m?.version ? <input type="hidden" name="version" value={m.version} /> : null}
    </>
  );
}

/** The day, the hour, the place and the agenda: what a notice says. */
function Call({ s: { c, t }, m }: { s: Shown; m?: Meeting }) {
  return (
    <>
      <DateField name="at" required label={t("iqac.dateField")} defaultValue={m?.at} />
      <TextField name="time" type="time" required label={t("iqac.meetingTime")} defaultValue={m?.time} />
      <TextField name="place" required maxLength={200} label={t("iqac.meetingPlace")} defaultValue={m?.place} />
      <TextAreaField name="agenda" required={!works(c)} rows={4} label={t("iqac.meetingAgenda")} hint={t(works(c) ? "iqac.agendaHintClosed" : "iqac.onePerLine")} defaultValue={(m?.agenda ?? []).join("\n")} className="sm:col-span-3" />
    </>
  );
}

/** What stands on record of a meeting that was held. */
function Record({ s, m, sat }: { s: Shown; m?: Meeting; sat: { id: string; name: string; seat: string }[] }) {
  const { c, t } = s;
  const tt = keyed(t);
  const came = new Set((m?.present ?? []).map((p) => p.memberId));
  // Whoever is on record as having come stays on the form, also after the days of the seat were corrected.
  const offered = [...sat, ...(m?.present ?? []).filter((p) => !sat.some((x) => x.id === p.memberId)).map((p) => ({ id: p.memberId, name: p.name, seat: "MEMBER" }))];
  const decisions = m?.decisions ?? [];
  const rows = decisions.length + BLANK;
  const rule = c.quorumRule;
  return (
    <>
      <DateField name="at" required label={t("iqac.dateField")} defaultValue={m?.at} />
      <TextField name="time" type="time" label={t("iqac.meetingTime")} defaultValue={m?.time} />
      <TextField name="place" maxLength={200} label={t("iqac.meetingPlace")} defaultValue={m?.place} />
      <TextAreaField name="agenda" rows={3} label={t("iqac.meetingAgenda")} hint={t("iqac.onePerLine")} defaultValue={(m?.agenda ?? []).join("\n")} className="sm:col-span-3" />
      <fieldset className="space-y-2 sm:col-span-3">
        <legend className="font-medium">{t("iqac.whoCame")}</legend>
        <input type="hidden" name="attendance" value="1" />
        {offered.length ? (
          <div className="grid gap-x-4 sm:grid-cols-2">
            {offered.map((p) => (
              <label key={p.id} className="flex min-h-11 items-center gap-3">
                <input type="checkbox" name="present" value={p.id} defaultChecked={came.has(p.id)} className="size-5 shrink-0 accent-[var(--accent)]" />
                <span>{p.seat === "MEMBER" ? p.name : `${p.name} (${seatWord(tt, c, p.seat)})`}</span>
              </label>
            ))}
          </div>
        ) : (
          <p className="text-fg-muted">{t("iqac.nobodySat")}</p>
        )}
        <p className="text-fg-muted">{rule ? (rule.half ? t("iqac.quorumHalf") : t("iqac.quorumLeast", { n: rule.least ?? 0 })) : t("iqac.quorumTyped")}</p>
      </fieldset>
      {rule ? null : <TextField name="quorumNeeded" type="number" min={1} max={200} label={t("iqac.quorumField")} defaultValue={m?.quorum?.needed} />}
      <TextAreaField name="others" rows={2} label={t("iqac.othersCame")} hint={t("iqac.onePerLine")} defaultValue={(m?.others ?? []).join("\n")} className={rule ? "sm:col-span-3" : "sm:col-span-2"} />
      <fieldset className="space-y-3 sm:col-span-3">
        <legend className="font-medium">{t("iqac.decisionsTitle")}</legend>
        <p className="text-fg-muted">{t("iqac.decisionsHint")}</p>
        <input type="hidden" name="decisionRows" value={rows} />
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="grid gap-3 border-t border-border pt-3 sm:grid-cols-6">
            <TextField name={`decision${i}`} maxLength={1000} label={t("iqac.decisionField", { n: i + 1 })} defaultValue={decisions[i]?.text} className="sm:col-span-6" />
            <TextField name={`who${i}`} maxLength={200} label={t("iqac.decisionWho")} defaultValue={decisions[i]?.who} className="sm:col-span-2" />
            <DateField name={`by${i}`} label={t("iqac.decisionByField")} defaultValue={decisions[i]?.by ?? ""} className="sm:col-span-2" />
            <DateField name={`done${i}`} label={t("iqac.decisionDoneField")} defaultValue={decisions[i]?.doneOn ?? ""} className="sm:col-span-2" />
          </div>
        ))}
      </fieldset>
      <FileField name="file" label={t("iqac.minutesFile")} hint={m?.minutesFileId ? t(works(c) ? "iqac.replaceMinutes" : "iqac.keepMinutes") : undefined} accept="application/pdf,image/*" className="sm:col-span-3" />
      <TextAreaField name="actionTaken" label={t("iqac.actionTakenField")} defaultValue={m?.actionTaken} className="sm:col-span-3" />
    </>
  );
}

const Agenda = ({ m, t }: { m: Meeting; t: Translate }) =>
  m.agenda ? (
    <div>
      <p>{t("iqac.meetingAgenda")}</p>
      <ol className="list-decimal pl-5">
        {m.agenda.map((a, i) => (
          <li key={i}>{a}</li>
        ))}
      </ol>
    </div>
  ) : null;

/** A meeting that was called: what the notice said, whom it did not reach, and what may be done with it. */
function CalledMeeting({ m, s, today }: { m: Called; s: Shown; today: string }) {
  const { c, t, locale, office } = s;
  const off = m.state === "CALLED_OFF";
  const when = [day(m.at, locale), m.time, m.place].filter(Boolean).join(" · ");
  return (
    <li className="space-y-2 rounded-[var(--radius-md)] border border-border px-3 py-2">
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{when}</span>
        <Badge tone={off ? "neutral" : m.at < today ? "warn" : "info"}>{t(off ? "iqac.meetingIsOff" : "iqac.meetingIsCalled")}</Badge>
      </p>
      {m.nobodyTold ? <p className="text-warn">{keyed(t)("iqac.noticeNobody." + m.nobodyTold)}</p> : m.noticeOn ? <p className="text-fg-muted">{t("iqac.noticeSent", { date: day(m.noticeOn, locale) })}</p> : null}
      {m.calledOffWhy ? <p>{m.calledOffWhy}</p> : null}
      <Agenda m={m} t={t} />
      {!off && m.at < today && c.canMinute ? <p className="text-warn">{t("iqac.calledDayPast")}</p> : null}
      {m.notReached ? (
        <details>
          <summary className="cursor-pointer text-accent-strong">{[t("iqac.notReached", { n: m.notReached.length }), ...(office ? [t("iqac.notReachedHow")] : [])].join(" ")}</summary>
          <div className="space-y-2 pt-2">
            <p>{m.notReached.join(", ")}</p>
            <p className="whitespace-pre-line rounded-[var(--radius-md)] bg-surface-muted px-3 py-2">
              {[t("iqac.noticeWords", { name: c.name, date: day(m.at, locale), time: m.time ?? "", place: m.place ?? "" }), ...(works(c) ? [] : [t("iqac.meetingAgenda"), ...(m.agenda ?? []).map((a, i) => `${i + 1}. ${a}`)])].join("\n")}
            </p>
          </div>
        </details>
      ) : null}
      {c.canMinute && !off ? (
        <>
          <details>
            <summary className="cursor-pointer text-accent-strong">{t("iqac.recordHeld")}</summary>
            <div className="pt-3">
              <ActionForm key={m.version} action={changeMeetingAction} className="grid gap-3 sm:grid-cols-3">
                <Hidden s={s} m={m} />
                <input type="hidden" name="state" value="HELD" />
                <Record s={s} m={m} sat={m.sat ?? []} />
                <div className="sm:col-span-3">
                  <Button type="submit" size="sm">
                    {t("iqac.addMeeting")}
                  </Button>
                </div>
              </ActionForm>
            </div>
          </details>
          <details>
            <summary className="cursor-pointer text-accent-strong">{t("iqac.changeCall")}</summary>
            <div className="space-y-4 pt-3">
              <ActionForm key={m.version} action={changeCallAction} className="grid gap-3 sm:grid-cols-3">
                <Hidden s={s} m={m} />
                <Call s={s} m={m} />
                <div className="sm:col-span-3">
                  <Button type="submit" size="sm">
                    {t("iqac.changeCallAndTell")}
                  </Button>
                </div>
              </ActionForm>
              <ActionForm action={changeCallAction} className="grid gap-3">
                <Hidden s={s} m={m} />
                <input type="hidden" name="state" value="CALLED_OFF" />
                <input type="hidden" name="at" value={m.at} />
                <TextField name="calledOffWhy" maxLength={500} label={t("iqac.calledOffWhy")} hint={t(works(c) ? "iqac.calledOffWhyClosed" : "iqac.calledOffWhyHint")} />
                <div>
                  <ConfirmSubmit size="sm" variant="ghost" confirm={t("iqac.callOffAsk", { date: day(m.at, locale) })}>
                    {t("iqac.callOff")}
                  </ConfirmSubmit>
                </div>
              </ActionForm>
            </div>
          </details>
        </>
      ) : null}
      {c.canMinute && off ? <Remove m={m} s={s} /> : null}
    </li>
  );
}

function Remove({ m, s }: { m: Meeting; s: Shown }) {
  return (
    <ActionForm action={removeMeetingAction}>
      <Hidden s={s} m={m} />
      <ConfirmSubmit size="sm" variant="ghost" confirm={s.t("iqac.removeMeetingAsk", { date: day(m.at, s.locale) })}>
        {s.t("iqac.removeMeeting")}
      </ConfirmSubmit>
    </ActionForm>
  );
}

function Held({ m, s, today }: { m: Meeting; s: Shown; today: string }) {
  const { c, t, locale } = s;
  return (
    <li className="space-y-1 py-2">
      <p>
        {[day(m.at, locale), m.time, m.place, m.actionTaken].filter(Boolean).join(" · ")}
        {m.minutesFileId ? (
          <>
            {" · "}
            <a className="text-accent-strong underline" href={`/api/files/${m.minutesFileId}`} target="_blank" rel="noreferrer">
              {t("iqac.minutesLink")}
            </a>
          </>
        ) : null}
      </p>
      <Agenda m={m} t={t} />
      {m.present ? <p>{`${t("iqac.whoCame")}: ${m.present.map((p) => p.name).join(", ")}`}</p> : null}
      {m.others ? <p>{`${t("iqac.othersCame")}: ${m.others.join(", ")}`}</p> : null}
      {m.quorum ? (
        <p className="flex flex-wrap items-center gap-2">
          <span>{t("iqac.quorumLine", { came: m.quorum.came, needed: m.quorum.needed })}</span>
          <Badge tone={m.quorum.met ? "ok" : "warn"}>{t(m.quorum.met ? "iqac.quorumMet" : "iqac.quorumNotMet")}</Badge>
        </p>
      ) : null}
      {m.decisions ? (
        <div>
          <p>{t("iqac.decisionsTitle")}</p>
          <ol className="list-decimal space-y-1 pl-5">
            {m.decisions.map((d, i) => (
              <li key={i}>
                {[d.text, d.who, d.doneOn ? t("iqac.decisionDone", { date: day(d.doneOn, locale) }) : d.by ? t("iqac.decisionBy", { date: day(d.by, locale) }) : null].filter(Boolean).join(" · ")} {!d.doneOn && d.by && d.by < today ? <Badge tone="warn">{t("iqac.decisionLate")}</Badge> : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {c.canMinute ? (
        <details>
          <summary className="cursor-pointer text-accent-strong">{t("iqac.changeMeeting")}</summary>
          <div className="space-y-3 py-3">
            <ActionForm key={m.version} action={changeMeetingAction} className="grid gap-3 sm:grid-cols-3">
              <Hidden s={s} m={m} />
              <Record s={s} m={m} sat={m.sat ?? []} />
              <div className="sm:col-span-3">
                {/* The replaced minutes of these two are deleted for good (iqac.ts changeMeeting), so it asks as the removal does. */}
                {works(c) && m.minutesFileId ? (
                  <ConfirmSubmit size="sm" whenFile="file" confirm={t("iqac.replaceMinutesAsk", { date: day(m.at, locale) })}>
                    {t("iqac.saveChanges")}
                  </ConfirmSubmit>
                ) : (
                  <Button type="submit" size="sm">
                    {t("iqac.saveChanges")}
                  </Button>
                )}
              </div>
            </ActionForm>
            <Remove m={m} s={s} />
          </div>
        </details>
      ) : null}
    </li>
  );
}
