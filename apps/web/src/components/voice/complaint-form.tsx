"use client";

import { useId, useState } from "react";
import { WarningCircleIcon } from "@phosphor-icons/react";
import type { COMPLAINT_CASE_KINDS, ComplaintPerson, GrievanceKindExact } from "@edulink/contracts";
import { ActionForm, useFormFeedback } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { CheckboxField, DateField, SelectField, TextAreaField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import type { FormState } from "@/lib/form-state";
import { useT } from "@/lib/i18n";
import type { TranslationKey } from "@/lib/i18n/dictionary";

type Kind = (typeof COMPLAINT_CASE_KINDS)[number];
type GrievanceKind = GrievanceKindExact;
type Asked = { kind: Kind; people: ComplaintPerson[] };
type Action = (previous: FormState, form: FormData) => Promise<FormState>;

/** What to know before sending, said as it appears. */
function Note({ children }: { children: string }) {
  return (
    <p role="status" className="flex items-start gap-2 rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-3 py-2 text-sm font-medium text-warn">
      <WarningCircleIcon weight="fill" className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

/**
 * "Is it about one of these people?" Whoever is ticked is shut out before anybody is told, so an answer is asked for:
 * somebody of the list, or none of them. The rest are typed. With the principal ticked the page names the Local Committee,
 * and with everybody who could read the complaint ticked, or nobody there to read it, where to go outside the college.
 * An ordinary complaint shuts out only by a tick, so there no name is typed. `before`: what was answered already.
 */
export function AboutFields({ kind, people, before }: { kind: Kind | "ORDINARY"; people: readonly ComplaintPerson[]; before?: readonly string[] }) {
  const t = useT();
  const tt = (key: string) => t(key as TranslationKey);
  const [ticked, setTicked] = useState<readonly string[]>(before ?? []);
  const [none, setNone] = useState(before?.length === 0);
  const { error } = useFormFeedback("about");
  const id = useId();
  const readers = people.filter((p) => p.reads);
  const nobodyReads = readers.length === 0;
  const nobodyLeft = !nobodyReads && readers.every((p) => ticked.includes(p.membershipId));
  const principal = kind === "HARASSMENT" && people.some((p) => p.post === "PRINCIPAL" && ticked.includes(p.membershipId));
  return (
    <div className="space-y-4">
      <fieldset className="space-y-2" aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`} aria-invalid={Boolean(error) || undefined} tabIndex={-1}>
        <legend className="text-sm font-medium text-fg">{t("voiceCase.aboutTitle")}</legend>
        <p id={`${id}-hint`} className="text-xs text-fg-muted">
          {t("voiceCase.aboutHint")}
        </p>
        {people.map((p) => (
          <CheckboxField
            key={p.membershipId}
            name="about"
            value={p.membershipId}
            label={p.name}
            description={tt(`voiceCase.post.${p.post}`)}
            checked={ticked.includes(p.membershipId)}
            onChange={(event) => {
              const on = event.target.checked;
              setTicked((before) => (on ? [...before, p.membershipId] : before.filter((x) => x !== p.membershipId)));
              if (on) setNone(false);
            }}
          />
        ))}
        <CheckboxField
          name="noneOfThese"
          label={t("voiceCase.noneOfThese")}
          checked={none}
          onChange={(event) => {
            setNone(event.target.checked);
            if (event.target.checked) setTicked([]);
          }}
        />
        {error ? (
          <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
            {error}
          </p>
        ) : null}
      </fieldset>
      {nobodyReads || nobodyLeft ? <Note>{tt(`voiceCase.${nobodyReads ? "nobodyReads" : "everybodyNamed"}.${kind}`)}</Note> : principal ? <Note>{t("voiceCase.principalNamed")}</Note> : null}
      {kind === "ORDINARY" ? null : <TextAreaField name="names" label={t("voiceCase.namesField")} hint={t("voiceCase.namesHint")} rows={2} maxLength={2400} />}
    </div>
  );
}

function Fields({ kinds, asked, people, today }: { kinds: readonly GrievanceKind[]; asked: readonly Asked[]; people: readonly ComplaintPerson[]; today: string }) {
  const t = useT();
  const typed = useFormFeedback("kind").value;
  const [kind, setKind] = useState<GrievanceKind>(() => kinds.find((k) => k === typed) ?? kinds[0]!);
  const own = asked.find((a) => a.kind === kind);
  return (
    <>
      <SelectField name="kind" label={t("iqac.grievanceKindField")} value={kind} onChange={(event) => setKind(event.target.value as GrievanceKind)}>
        {kinds.map((k) => (
          <option key={k} value={k}>
            {t(`iqac.grievanceKind.${k}` as TranslationKey)}
          </option>
        ))}
      </SelectField>
      {own ? <DateField name="incidentOn" label={t("voiceCase.incidentField")} hint={t("voiceCase.incidentHint")} max={today} /> : null}
      <TextAreaField name="text" required minLength={10} maxLength={4000} rows={5} label={t("iqac.grievanceTextField")} />
      <FileField name="file" label={t("iqac.fileField")} accept="application/pdf,image/*" />
      {own ? (
        <>
          {/* Another kind goes to another committee, so its question starts unanswered. */}
          <AboutFields key={own.kind} kind={own.kind} people={own.people} />
          {/* In harassment the other side is given the complaint; in ragging the rules protect whoever reports it. */}
          <Note>{t(own.kind === "RAGGING" ? "voiceCase.copyNoteRagging" : "voiceCase.copyNote")}</Note>
        </>
      ) : (
        <>
          <AboutFields key="ORDINARY" kind="ORDINARY" people={people} />
          <CheckboxField name="anonymousToStaff" label={t("iqac.anonymousToStaff")} />
        </>
      )}
    </>
  );
}

/** The complaint form: a student's of every kind, a member of staff's of harassment and ragging. */
export function ComplaintForm({ action, back, kinds, asked, people = [], today }: { action: Action; back: string; kinds: readonly GrievanceKind[]; asked: readonly Asked[]; /** Whom an ordinary complaint asks about. */ people?: readonly ComplaintPerson[]; today: string }) {
  const t = useT();
  return (
    <ActionForm action={action} className="space-y-4">
      <input type="hidden" name="back" value={back} />
      <Fields kinds={kinds} asked={asked} people={people} today={today} />
      <Button type="submit">{t("iqac.fileButton")}</Button>
    </ActionForm>
  );
}

/** The same question for a complaint made before the form asked it, or from an older phone. */
export function AboutForm({ action, caseId, kind, people }: { action: Action; caseId: string; kind: Kind; people: ComplaintPerson[] }) {
  const t = useT();
  return (
    <ActionForm action={action} className="space-y-4">
      <input type="hidden" name="caseId" value={caseId} />
      <AboutFields kind={kind} people={people} />
      <Button type="submit">{t("voiceCase.askSend")}</Button>
    </ActionForm>
  );
}

/** The same question of an ordinary complaint already sent: asked where the form did not ask it, or its answer put right. */
export function OrdinaryAboutForm({ action, back, grievanceId, people, before }: { action: Action; back: string; grievanceId: string; people: readonly ComplaintPerson[]; before?: readonly string[] }) {
  const t = useT();
  return (
    <ActionForm action={action} className="space-y-4">
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="grievanceId" value={grievanceId} />
      <AboutFields kind="ORDINARY" people={people} before={before} />
      <Button type="submit" size="sm">{t("voiceCase.askSend")}</Button>
    </ActionForm>
  );
}
