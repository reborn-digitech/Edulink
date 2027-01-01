import type { GrievanceBench, Ombudsperson, Voice } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckboxField, DateField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { day, keyed } from "@/components/iqac/parts";
import type { FormState } from "@/lib/form-state";
import type { Translate } from "@/lib/i18n/dictionary";

/**
 * An ordinary complaint after it is made (24 Dec 2026): its steps, which the student's page and the desk show alike, the
 * student's own forms, the grievance committee's, and the office's for a question and for what follows an appeal. What may be done now comes from
 * lib/grievance-steps.ts with the complaint; nothing here decides it.
 */
type Complaint = Pick<Voice["grievances"][number], "id" | "status" | "dueOn" | "steps" | "question" | "appeal" | "withdrawnOn">;
type BenchItem = GrievanceBench["items"][number];
type Step = NonNullable<Complaint["steps"]>[number];
type Action = (previous: FormState, form: FormData) => Promise<FormState>;
type Shown = { t: Translate; locale: string; back: string; g: Complaint };
const PAPER = "application/pdf,image/*";

const Hidden = ({ back, g, fields = {} }: { back: string; g: Complaint; fields?: Record<string, string> }) => (
  <>
    {Object.entries({ back, grievanceId: g.id, ...fields }).map(([name, value]) => (
      <input key={name} type="hidden" name={name} value={value} />
    ))}
  </>
);
/** A form that stays folded until it is wanted. */
const Folded = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <details>
    <summary className="cursor-pointer text-accent-strong">{title}</summary>
    <div className="space-y-3 pt-3">{children}</div>
  </details>
);

/** Every step with its day, the first one first; the taken back ones too, without their words. */
export function GrievanceSteps({ t, locale, back, g, takeBack }: Shown & { /** The reader's own way to take a step back; a college gives its reason. */ takeBack?: { action: Action; reason: boolean; fields?: Record<string, string> } }) {
  if (!g.steps?.length) return null;
  return (
    <div className="space-y-2">
      <p className="font-medium">{t("iqac.stepsTitle")}</p>
      <ol className="divide-y divide-border">
        {g.steps.map((s, i) => (
          <li key={s.id ?? i} className="space-y-1 py-2">
            <p className="text-fg-muted">{lineOf(s, t, locale)}</p>
            {s.struck ? <p>{s.struck.reason ? t("iqac.stepStruckWhy", { date: day(s.struck.on, locale), reason: s.struck.reason }) : t("iqac.stepStruck", { date: day(s.struck.on, locale) })}</p> : null}
            {s.note ? <p className="whitespace-pre-line">{s.note}</p> : null}
            {s.sat?.length ? <p>{t("iqac.stepSat", { names: s.sat.join(", ") })}</p> : null}
            {s.paper && s.id ? (
              <a className="inline-block text-accent-strong underline" href={`/api/v1/voice/grievances/${g.id}/steps/${s.id}/paper`} target="_blank" rel="noreferrer">
                {t("iqac.openStepPaper")}
              </a>
            ) : null}
            {takeBack && s.canTakeBack && s.id ? (
              <Folded title={t(s.code === "WITHDRAWN" ? "iqac.reopenButton" : "iqac.takeBack")}>
                <p className="text-fg-muted">{s.code === "WITHDRAWN" ? t("iqac.reopenHint", { date: day(g.dueOn, locale) }) : t("iqac.takeBackHint")}</p>
                {s.decision ? <p className="text-fg-muted">{t("iqac.takeBackDecisionHint")}</p> : null}
                <ActionForm action={takeBack.action} className="space-y-2">
                  <Hidden back={back} g={g} fields={{ ...takeBack.fields, stepId: s.id }} />
                  {s.code === "WITHDRAWN" ? null : <TextField name="note" label={t(takeBack.reason ? "iqac.takeBackWhy" : "iqac.takeBackWhyOptional")} required={takeBack.reason} minLength={takeBack.reason ? 2 : undefined} maxLength={1000} />}
                  <Button type="submit" size="sm" variant="secondary">
                    {t(s.code === "WITHDRAWN" ? "iqac.reopenButton" : "iqac.takeBackButton")}
                  </Button>
                </ActionForm>
              </Folded>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
function lineOf(s: Step, t: Translate, locale: string): string {
  const name = s.decision && s.code === "REPLY" ? "DECISION" : s.code === "ASKED" && s.side === "COMMITTEE" ? "ASKED_COMMITTEE" : s.code === "APPEAL" && s.side === "COLLEGE" ? "APPEAL_SENT" : s.code;
  const on = s.forOn ? day(s.forOn, locale) : null;
  const names = !on ? null : s.code === "ASKED" ? t("iqac.stepAnswerBy", { date: on }) : s.forTime ? t("iqac.stepHearingAt", { date: on, time: s.forTime }) : t("iqac.stepHearingOn", { date: on });
  return [keyed(t)("iqac.grievanceStep." + name), day(s.on, locale), names].filter(Boolean).join(" · ");
}

/** Who waits for the student's answer: the committee or the college, whichever asked last. */
export function questionLine(t: Translate, locale: string, g: Pick<Complaint, "steps" | "question">): string {
  const committee = g.steps?.filter((s) => s.code === "ASKED" && !s.struck).at(-1)?.side === "COMMITTEE";
  const by = g.question?.answerBy;
  return by ? t(committee ? "iqac.questionWaitsCommitteeBy" : "iqac.questionWaitsBy", { date: day(by, locale) }) : t(committee ? "iqac.questionWaitsCommittee" : "iqac.questionWaits");
}

/** The appeal against the Ombudsperson's thirty days, and whether the order was carried out. */
export function AppealLine({ t, locale, g }: Omit<Shown, "back">) {
  const a = g.appeal;
  if (!a) return null;
  const date = (key: string) => day(key, locale);
  if (a.orderOn && a.compliedOn) return <p>{t("iqac.appealComplied", { date: date(a.orderOn), done: date(a.compliedOn) })}</p>;
  if (a.orderOn) return <p>{t("iqac.appealOrdered", { date: date(a.orderOn) })}</p>;
  return <p>{t(a.late ? "iqac.appealDueLate" : "iqac.appealDueLine", { date: date(a.dueOn) })}</p>;
}

/** What the student may do while nobody has decided: answer, add, withdraw. */
export function StudentForms({ t, locale, back, g, today, actions }: Shown & { today: string; actions: { add: Action; withdraw: Action } }) {
  return (
    <div className="space-y-3 border-t border-border pt-3">
      {g.question ? (
        <ActionForm action={actions.add} className="space-y-2">
          <Hidden back={back} g={g} fields={{ answer: "1" }} />
          <p className="font-medium">{questionLine(t, locale, g)}</p>
          <p className="whitespace-pre-line">{g.question.text}</p>
          <TextAreaField name="text" required minLength={2} maxLength={4000} rows={3} label={t("iqac.answerField")} />
          <FileField name="file" label={t("iqac.fileField")} accept={PAPER} />
          <Button type="submit" size="sm">
            {t("iqac.answerSend")}
          </Button>
        </ActionForm>
      ) : null}
      <Folded title={t("iqac.addTitle")}>
        <ActionForm action={actions.add} className="space-y-2">
          <Hidden back={back} g={g} />
          <TextAreaField name="text" required minLength={2} maxLength={4000} rows={3} label={t("iqac.addField")} />
          <FileField name="file" label={t("iqac.fileField")} accept={PAPER} />
          <Button type="submit" size="sm" variant="secondary">
            {t("iqac.addSend")}
          </Button>
        </ActionForm>
      </Folded>
      <Folded title={t("iqac.representativeTitle")}>
        <p className="text-fg-muted">{t("iqac.representativeHint")}</p>
        <ActionForm action={actions.add} className="space-y-2">
          <Hidden back={back} g={g} fields={{ representative: "1" }} />
          <TextAreaField name="text" required minLength={2} maxLength={4000} rows={2} label={t("iqac.representativeField")} />
          <Button type="submit" size="sm" variant="secondary">
            {t("iqac.representativeSend")}
          </Button>
        </ActionForm>
      </Folded>
      <Folded title={t("iqac.withdrawTitle")}>
        <p className="text-fg-muted">{g.dueOn >= today ? t("iqac.withdrawHint", { date: day(g.dueOn, locale) }) : t("iqac.withdrawHintLate")}</p>
        <ActionForm action={actions.withdraw} className="space-y-2">
          <Hidden back={back} g={g} />
          <TextField name="note" maxLength={1000} label={t("iqac.takeBackWhyOptional")} />
          <Button type="submit" size="sm" variant="secondary">
            {t("iqac.withdrawButton")}
          </Button>
        </ActionForm>
      </Folded>
    </div>
  );
}

/** The office's question to the student, on a complaint nobody has decided. */
export function AskForm({ t, back, g, action, version }: Omit<Shown, "locale"> & { action: Action; version: string }) {
  return (
    <Folded title={t("iqac.askTitle")}>
      <p className="text-fg-muted">{t("iqac.askHint")}</p>
      <ActionForm action={action} className="space-y-2">
        <Hidden back={back} g={g} fields={{ action: "ASK", version }} />
        <TextAreaField name="note" required minLength={2} maxLength={4000} rows={3} label={t("iqac.askField")} />
        <DateField name="on" label={t("iqac.askBy")} />
        <Button type="submit" size="sm" variant="secondary">
          {t("iqac.askButton")}
        </Button>
      </ActionForm>
    </Folded>
  );
}

/** Where the committee works it: the college's comments against their fifteen days, and the names it is kept from. */
export function BenchLines({ t, locale, g }: { t: Translate; locale: string; g: Pick<BenchItem, "comments" | "closedTo"> }) {
  const c = g.comments;
  return (
    <>
      {g.closedTo?.length ? <p>{t("iqac.closedToLine", { names: g.closedTo.join(", ") })}</p> : null}
      {c ? <p className={c.late ? "text-warn" : "text-fg-muted"}>{c.sentOn ? t(c.late ? "iqac.commentsSentLate" : "iqac.commentsSentLine", { date: day(c.sentOn, locale), due: day(c.dueOn, locale) }) : t(c.late ? "iqac.commentsLate" : "iqac.commentsDue", { due: day(c.dueOn, locale) })}</p> : null}
    </>
  );
}

/** The college's comments to the committee. */
export function CommentsForm({ t, back, g, action, version }: Omit<Shown, "locale"> & { action: Action; version: string }) {
  return (
    <Folded title={t("iqac.commentsTitle")}>
      <p className="text-fg-muted">{t("iqac.commentsHint")}</p>
      <ActionForm action={action} className="space-y-2">
        <Hidden back={back} g={g} fields={{ action: "COMMENTS", version }} />
        <TextAreaField name="note" required minLength={2} maxLength={4000} rows={4} label={t("iqac.commentsField")} />
        <FileField name="file" label={t("iqac.stepPaperField")} accept={PAPER} />
        <Button type="submit" size="sm" variant="secondary">
          {t("iqac.commentsButton")}
        </Button>
      </ActionForm>
    </Folded>
  );
}

/** What a sitting member writes for the committee: a question, the notice of a hearing, who heard it, and the report, which decides; or the day a copy went to a student who has left. */
export function BenchForms({ t, back, g, action, needed, today }: { t: Translate; back: string; g: BenchItem; action: Action; needed: number; today: string }) {
  const tt = keyed(t);
  const version = g.version ?? "";
  const heard = (g.steps ?? []).some((s) => s.code === "HEARING" && !s.struck);
  const sat = (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{t("iqac.satField")}</legend>
      {g.maySit.map((m) => (
        <CheckboxField key={m.memberId} name="memberIds" value={m.memberId} label={m.name} description={tt("iqac.committeeSeat." + m.seat)} />
      ))}
    </fieldset>
  );
  if (g.copyOwed)
    return (
      <Folded title={t("iqac.copyTitle")}>
        <p className="text-fg-muted">{t("iqac.copyHint")}</p>
        <ActionForm action={action} className="space-y-2">
          <Hidden back={back} g={g} fields={{ action: "COPY_SENT", version }} />
          <DateField name="on" required max={today} label={t("iqac.copyDay")} />
          <TextAreaField name="note" required minLength={2} maxLength={4000} rows={2} label={t("iqac.copyNote")} />
          <Button type="submit" size="sm" variant="secondary">
            {t("iqac.copyTitle")}
          </Button>
        </ActionForm>
      </Folded>
    );
  if (!g.open) return null;
  return (
    <div className="space-y-3 border-t border-border pt-3">
      {g.hasAccount ? <AskForm t={t} back={back} g={g} action={action} version={version} /> : null}
      <Folded title={t("iqac.noticeTitle")}>
        <p className="text-fg-muted">{t("iqac.noticeHint")}</p>
        <ActionForm action={action} className="space-y-2">
          <Hidden back={back} g={g} fields={{ action: "HEARING_NOTICE", version }} />
          <DateField name="on" required min={today} label={t("iqac.hearingDay")} />
          <TextField name="time" type="time" required label={t("iqac.noticeTime")} />
          <TextAreaField name="note" required minLength={2} maxLength={4000} rows={2} label={t("iqac.noticePlace")} />
          <FileField name="file" label={t("iqac.stepPaperField")} accept={PAPER} />
          <Button type="submit" size="sm" variant="secondary">
            {t("iqac.noticeButton")}
          </Button>
        </ActionForm>
      </Folded>
      <Folded title={t("iqac.heldTitle")}>
        <ActionForm action={action} className="space-y-2">
          <Hidden back={back} g={g} fields={{ action: "HEARING", version }} />
          <DateField name="on" required max={today} label={t("iqac.hearingDay")} />
          {sat}
          <TextAreaField name="note" required minLength={2} maxLength={4000} rows={3} label={t("iqac.heldNote")} />
          <FileField name="file" label={t("iqac.stepPaperField")} accept={PAPER} />
          <Button type="submit" size="sm" variant="secondary">
            {t("iqac.heldTitle")}
          </Button>
        </ActionForm>
      </Folded>
      {g.committeeSits === false ? (
        <p className="text-fg-muted">{t("iqac.benchTooFew")}</p>
      ) : (
        <Folded title={t("iqac.reportTitle")}>
          <p className="text-fg-muted">{t("iqac.reportHint")}</p>
          <p className="text-fg-muted">{t("iqac.reportNeeded", { n: needed })}</p>
          {heard ? null : <p className="text-warn">{t("iqac.reportNoHearing")}</p>}
          <ActionForm action={action} className="space-y-2">
            <Hidden back={back} g={g} fields={{ action: "REPORT", version }} />
            {sat}
            <TextAreaField name="note" required minLength={2} maxLength={4000} rows={5} label={t("iqac.reportField")} />
            <FileField name="file" label={t("iqac.reportPaper")} accept={PAPER} />
            <Button type="submit" size="sm">
              {t("iqac.reportButton")}
            </Button>
          </ActionForm>
        </Folded>
      )}
    </div>
  );
}

const FORMS = {
  APPEAL_HEARING: { title: "iqac.hearingTitle", on: "iqac.hearingDay", note: "iqac.hearingNote", button: "iqac.hearingButton" },
  APPEAL_ORDER: { title: "iqac.orderTitle", on: "iqac.orderGivenOn", note: "iqac.orderNote", button: "iqac.orderTitle" },
  COMPLIED: { title: "iqac.compliedTitle", on: "iqac.compliedDay", note: "iqac.compliedNote", button: "iqac.compliedTitle" },
} as const;
/** What the office types of an appeal, in its order: hearings, the order, and that it was carried out. */
export function AppealForms({ t, back, g, action, version }: Omit<Shown, "locale"> & { action: Action; version: string }) {
  const a = g.appeal;
  if (!a || a.compliedOn) return null;
  const which = a.orderOn ? (["COMPLIED"] as const) : (["APPEAL_HEARING", "APPEAL_ORDER"] as const);
  return (
    <div className="space-y-3 border-t border-border pt-3">
      {which.map((code) => {
        const f = FORMS[code];
        return (
          <Folded key={code} title={t(f.title)}>
            {code === "APPEAL_ORDER" ? <p className="text-fg-muted">{t("iqac.orderHint")}</p> : null}
            <ActionForm action={action} className="space-y-2">
              <Hidden back={back} g={g} fields={{ action: code, version }} />
              <DateField name="on" required label={t(f.on)} />
              {code === "APPEAL_HEARING" ? <TextField name="time" type="time" label={t("iqac.hearingTime")} /> : null}
              <TextAreaField name="note" required minLength={2} maxLength={4000} rows={3} label={t(f.note)} />
              <FileField name="file" label={t("iqac.stepPaperField")} accept={PAPER} />
              <Button type="submit" size="sm">
                {t(f.button)}
              </Button>
            </ActionForm>
          </Folded>
        );
      })}
    </div>
  );
}

/** To whom an appeal goes, for whoever reads it. */
export function OmbudspersonLines({ t, locale, today, who }: { t: Translate; locale: string; today: string; who: Ombudsperson }) {
  const over = who.termTo !== null && who.termTo < today;
  return (
    <div className="space-y-1 text-sm">
      <p className="font-medium">{[who.name, who.university].join(", ")}</p>
      <p className="whitespace-pre-line break-words">{who.contact}</p>
      {who.termTo ? over ? <Badge tone="warn">{t("iqac.ombudspersonOver", { date: day(who.termTo, locale) })}</Badge> : <p className="text-fg-muted">{t("iqac.ombudspersonUntil", { date: day(who.termTo, locale) })}</p> : null}
    </div>
  );
}
export function OmbudspersonForm({ t, back, who, version, action }: { t: Translate; back: string; who: Ombudsperson | null; version: string; action: Action }) {
  return (
    <ActionForm key={version} action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="version" value={version} />
      <p className="text-fg-muted sm:col-span-2">{t("iqac.ombudspersonTogether")}</p>
      <TextField name="name" maxLength={200} label={t("iqac.ombudspersonName")} defaultValue={who?.name} />
      <TextField name="university" maxLength={200} label={t("iqac.ombudspersonUniversity")} defaultValue={who?.university} />
      <TextAreaField name="contact" maxLength={400} rows={2} label={t("iqac.ombudspersonContact")} defaultValue={who?.contact} className="sm:col-span-2" />
      <DateField name="termFrom" label={t("iqac.ombudspersonFrom")} defaultValue={who?.termFrom ?? ""} />
      <DateField name="termTo" label={t("iqac.ombudspersonTo")} defaultValue={who?.termTo ?? ""} />
      <div className="sm:col-span-2">
        <Button type="submit" size="sm">
          {t("iqac.ombudspersonSave")}
        </Button>
      </div>
    </ActionForm>
  );
}
