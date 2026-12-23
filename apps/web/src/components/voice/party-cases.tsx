import { FolderOpenIcon } from "@phosphor-icons/react/ssr";
import type { COMPLAINT_CASE_KINDS, PartyCase } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { answerAboutAction, appealCaseAction, replyCaseAction } from "@/app/(app)/staff/voice/actions";
import { FileLink, Typed } from "@/components/approval-points/point-card";
import { complaintWords, day, keyed } from "@/components/iqac/parts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { TextAreaField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { EmptyState } from "@/components/ui/states";
import { AboutForm } from "./complaint-form";

/**
 * One's own cases of harassment and ragging (cases/party.ts): each step as a day, the days still to come, the finding once
 * it is out, what was decided, one's own answer and the appeal. A step's words are shown to their writer alone, and no
 * witness is named; whoever is complained of for ragging reads what the committee wrote for them, and not who reported it. The same on the pages of a student, of a member of staff and of an alumnus.
 */
export function PartyCases({ t, locale, cases, more }: { t: Translate; locale: string; cases: readonly PartyCase[]; more: boolean }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{t("voiceCase.casesTitle")}</h2>
      <p className="text-sm text-fg-muted">{t("voiceCase.casesIntro")}</p>
      {cases.length === 0 ? <EmptyState icon={<FolderOpenIcon weight="duotone" />} title={t("voiceCase.casesNone")} description={t("voiceCase.casesNoneBody")} /> : null}
      {cases.map((c) => (
        <OneCase key={c.id} t={t} locale={locale} c={c} />
      ))}
      {more ? <p className="text-sm text-fg-muted">{t("voiceCase.more")}</p> : null}
    </section>
  );
}

function OneCase({ t, locale, c }: { t: Translate; locale: string; c: PartyCase }) {
  const tt = keyed(t);
  const on = (key: string) => day(key, locale);
  // A notice to show cause is the college's, and so is the answer to it; the complaint itself is answered to the committee.
  const asked = c.steps.some((s) => s.code === "SHOW_CAUSE");
  const told = c.kind === "RAGGING" && c.part === "COMPLAINED_OF";
  return (
    <Card data-testid={`my-case-${c.reference}`}>
      <CardHeader
        title={tt(`iqac.grievanceKind.${c.kind}`)}
        description={[tt(`voiceCase.part.${c.part}`), t("voiceCase.receivedLine", { date: on(c.receivedOn) }), t("voiceCase.deskReference", { reference: c.reference })].join(" · ")}
        action={<Badge tone={c.state === "RESOLVED" ? "ok" : "neutral"}>{c.waitsForDecision ? t("casePages.stateWaits") : complaintWords(t, { kind: c.kind, status: c.state }).status}</Badge>}
      />
      <CardBody className="space-y-5 text-sm">
        {(c.advice ?? []).map((a) => (
          <p key={a} className="rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-3 py-2 font-medium text-warn">
            {tt(`voiceCase.advice.${a === "OUTSIDE" ? `OUTSIDE_${c.kind}` : a}`)}
          </p>
        ))}
        <div className="space-y-2">
          {c.complainant ? <p className="break-words text-fg-muted">{t("voiceCase.complaintBy", { name: c.complainant })}</p> : null}
          {told && c.text ? <h3 className="font-semibold text-fg">{t("voiceCase.toldTitle")}</h3> : null}
          {told && !c.text ? <p>{t("voiceCase.toldNothing")}</p> : <Typed>{c.text}</Typed>}
          {c.attachmentFileId ? <FileLink fileId={c.attachmentFileId} label={t("voiceCase.openPaper")} /> : null}
          {c.response ? <p className="break-words">{t("iqac.responseLine", { text: c.response })}</p> : null}
        </div>

        {c.askAbout ? (
          <div className="space-y-3">
            <h3 className="font-semibold text-fg">{t("voiceCase.askTitle")}</h3>
            <p className="text-fg-muted">{t("voiceCase.askBody")}</p>
            <p className="text-fg-muted">{t(c.kind === "RAGGING" ? "voiceCase.copyNoteRagging" : "voiceCase.copyNote")}</p>
            <AboutForm action={answerAboutAction} caseId={c.id} kind={c.kind as (typeof COMPLAINT_CASE_KINDS)[number]} people={c.askAbout.people} />
          </div>
        ) : null}

        <div className="space-y-2">
          <h3 className="font-semibold text-fg">{t("voiceCase.stepsTitle")}</h3>
          {c.steps.length === 0 ? <p className="text-fg-muted">{t("voiceCase.stepsNone")}</p> : null}
          <ol className="space-y-2">
            {c.steps.map((s, i) => (
              <li key={i} className="border-l-2 border-border pl-3">
                <p className="break-words text-fg">{tt(c.kind === "RAGGING" && (s.code === "COPY_SENT" || s.code === "COPY_RECEIVED") ? `voiceCase.told.${s.code}` : `voiceCase.step.${s.code}`)}</p>
                <p className="text-fg-muted">{on(s.on)}</p>
                {s.result ? <p className="mt-1 text-fg">{tt(`voiceCase.result.${s.result}`)}</p> : null}
                {s.note ? <p className="mt-1 whitespace-pre-wrap break-words text-fg-muted">{s.note}</p> : null}
              </li>
            ))}
          </ol>
        </div>

        {c.finding ? (
          <div className="space-y-1">
            <h3 className="font-semibold text-fg">{t("voiceCase.findingTitle")}</h3>
            <p>{tt(`voiceCase.finding.${c.finding}`)}</p>
          </div>
        ) : null}

        {c.orders.length > 0 ? (
          <div className="space-y-2">
            <h3 className="font-semibold text-fg">{t("voiceCase.ordersTitle")}</h3>
            <ul className="space-y-3">
              {c.orders.map((o, i) => (
                <li key={i} className="space-y-1">
                  <p className="break-words text-fg">{tt(`voiceCase.action.${o.actionCode}`)}</p>
                  <p className="flex flex-wrap items-center gap-2 text-fg-muted">
                    <Badge tone={o.state === "APPROVED" ? "warn" : "neutral"}>{tt(`voiceCase.orderState.${o.state}`)}</Badge>
                    {o.relief ? <span>{t("voiceCase.untilDecision")}</span> : null}
                    {o.fromOn ? <span>{o.toOn ? t("voiceCase.period", { from: on(o.fromOn), to: on(o.toOn) }) : t("voiceCase.periodFrom", { from: on(o.fromOn) })}</span> : null}
                    {o.inNameOf ? <span>{t("voiceCase.decidedBy", { who: tt(`voiceCase.authority.${o.inNameOf}`) })}</span> : null}
                  </p>
                  {o.note ? <p className="whitespace-pre-wrap break-words text-fg">{o.note}</p> : null}
                  {o.reasons ? <p className="whitespace-pre-wrap break-words text-fg-muted">{o.reasons}</p> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {c.days.length > 0 ? (
          <div className="space-y-2">
            <h3 className="font-semibold text-fg">{t("voiceCase.daysTitle")}</h3>
            <ul className="space-y-2">
              {c.days.map((d) => (
                <li key={d.code} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 break-words text-fg">{tt(`voiceCase.day.${d.code}`)}</span>
                  <span className="text-fg-muted">{d.doneOn ? t("voiceCase.dayDone", { date: on(d.doneOn) }) : t("voiceCase.dayBy", { date: on(d.dueOn) })}</span>
                  {d.late ? <Badge tone="danger">{t("voiceCase.dayLate")}</Badge> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {c.mayReply ? (
          <div className="space-y-3">
            <h3 className="font-semibold text-fg">{t("voiceCase.replyTitle")}</h3>
            <p className="text-fg-muted">{t(asked ? "voiceCase.answerIntro" : "voiceCase.replyIntro")}</p>
            <ActionForm action={replyCaseAction} className="space-y-4">
              <input type="hidden" name="caseId" value={c.id} />
              <TextAreaField name="text" required minLength={2} maxLength={8000} rows={5} label={t("voiceCase.replyTitle")} />
              <FileField name="file" label={t("voiceCase.replyFile")} accept="application/pdf,image/*" />
              <Button type="submit">{t(asked ? "voiceCase.answerSend" : "voiceCase.replySend")}</Button>
            </ActionForm>
          </div>
        ) : null}

        {c.mayAppeal && c.appealTo ? (
          <div className="space-y-3">
            <h3 className="font-semibold text-fg">{t("voiceCase.appealTitle")}</h3>
            <p className="text-fg-muted">{tt(`voiceCase.appealIntro.${c.appealTo}`)}</p>
            <ActionForm action={appealCaseAction} className="space-y-4">
              <input type="hidden" name="caseId" value={c.id} />
              <TextAreaField name="note" required minLength={2} maxLength={4000} rows={4} label={t("voiceCase.appealField")} />
              <FileField name="file" label={t("voiceCase.appealFile")} accept="application/pdf,image/*" />
              <Button type="submit" variant="secondary">
                {t("voiceCase.appealSend")}
              </Button>
            </ActionForm>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
