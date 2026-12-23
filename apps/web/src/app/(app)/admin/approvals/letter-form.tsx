"use client";

import { useState } from "react";
import { APPROVAL_BODIES_OF, APPROVAL_KINDS, APPROVAL_KINDS_WITH_COURSES, APPROVAL_PURPOSES, YEARLY_APPROVAL_KINDS, type Approval, type ApprovalBody, type ApprovalKind } from "@edulink/contracts";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { CheckboxField, DateField, SelectField, TextAreaField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { useT } from "@/lib/i18n";
import { saveLetterAction } from "./actions";

export type LetterCourse = { id: string; code: string; name: string; closed: boolean };
type Props = { letter?: Approval; courses: LetterCourse[]; sessions: { year: number; label: string }[]; now: number; /** The council of the college's own programmes; none: the office chooses. */ council?: ApprovalBody | null };

/** A letter entered or put right. The boxes follow what the paper is: a fire certificate names no programme, an NBA award no number. */
export function LetterForm(props: Props) {
  return (
    <ActionForm action={saveLetterAction} className="grid gap-4 sm:grid-cols-2">
      <LetterFields {...props} />
    </ActionForm>
  );
}

function LetterFields({ letter, courses, sessions, now, council }: Props) {
  const t = useT();
  const word = (group: string, code: string) => t(`approvals.${group}.${code}` as TranslationKey);
  const [kind, setKind] = useState<ApprovalKind>((letter?.kind as ApprovalKind) ?? "COUNCIL_YEARLY");
  const [state, setState] = useState(letter?.state ?? "GRANTED");
  const [named, setNamed] = useState<ReadonlySet<string>>(new Set(letter?.seats.map((s) => s.programmeId)));
  const bodies = APPROVAL_BODIES_OF[kind];
  const yearly = YEARLY_APPROVAL_KINDS.includes(kind);
  const award = kind === "NBA_AWARD";
  const own = letter?.kind === kind ? letter : undefined;
  // Where a council gives the paper, the first of the list would be a guess.
  const giver = own?.body ?? (bodies[0] === "AICTE" ? (council ?? "") : bodies[0]!);
  const tick = (id: string, on: boolean) => setNamed((was) => new Set(on ? [...was, id] : [...was].filter((x) => x !== id)));
  return (
    <>
      {letter ? <input type="hidden" name="approvalId" value={letter.id} /> : null}
      <SelectField name="kind" required label={t("approvals.fieldKind")} value={kind} onChange={(e) => setKind(e.target.value as ApprovalKind)}>
        {APPROVAL_KINDS.map((k) => (
          <option key={k} value={k}>
            {word("kind", k)}
          </option>
        ))}
      </SelectField>
      <SelectField key={`body-${kind}`} name="body" required label={t("approvals.fieldBody")} defaultValue={giver}>
        {giver ? null : <option value="">{t("approvalPoints.choose")}</option>}
        {bodies.map((b) => (
          <option key={b} value={b}>
            {word("body", b)}
          </option>
        ))}
      </SelectField>
      <TextField name="title" maxLength={160} required={kind === "OTHER"} minLength={kind === "OTHER" ? 3 : undefined} label={t("approvals.fieldTitle")} hint={t("approvals.fieldTitleHint")} defaultValue={letter?.title} className="sm:col-span-2" />
      <SelectField name="state" required label={t("approvals.fieldState")} value={state} onChange={(e) => setState(e.target.value)}>
        {["PLANNED", "APPLIED", "GRANTED", "REFUSED"].map((s) => (
          <option key={s} value={s}>
            {word("state", s)}
          </option>
        ))}
      </SelectField>
      <SelectField name="purpose" required label={t("approvals.fieldPurpose")} defaultValue={letter?.purpose ?? "YEARLY"}>
        {APPROVAL_PURPOSES.map((p) => (
          <option key={p} value={p}>
            {word("purpose", p)}
          </option>
        ))}
      </SelectField>
      <SelectField key={`from-${yearly}`} name="fromSession" required={yearly || (named.size > 0 && !award)} label={t("approvals.fieldFrom")} defaultValue={letter ? (letter.fromSession ?? "") : yearly ? now : ""}>
        <option value="">{t("approvals.fieldFromAny")}</option>
        {sessions.map((s) => (
          <option key={s.year} value={s.year}>
            {s.label}
          </option>
        ))}
      </SelectField>
      <SelectField key={`to-${yearly}`} name="toSession" required={yearly} label={t("approvals.fieldTo")} hint={!yearly && !award && APPROVAL_KINDS_WITH_COURSES.includes(kind) ? t("approvals.fieldToHint") : undefined} defaultValue={letter ? (letter.toSession ?? "") : yearly ? now : ""}>
        <option value="">{t("approvals.fieldToOpen")}</option>
        {sessions.map((s) => (
          <option key={s.year} value={s.year}>
            {s.label}
          </option>
        ))}
      </SelectField>
      <TextField name="applicationNumber" maxLength={80} label={t("approvals.fieldApplicationNumber")} defaultValue={letter?.applicationNumber ?? ""} />
      <DateField name="appliedOn" required={state === "APPLIED"} label={t("approvals.fieldAppliedOn")} defaultValue={letter?.appliedOn ?? ""} />
      <TextField name="letterNumber" maxLength={120} label={t("approvals.fieldLetterNumber")} defaultValue={letter?.letterNumber ?? ""} />
      <DateField name="letterDate" label={t("approvals.fieldLetterDate")} hint={t("approvals.fieldLetterDateHint")} defaultValue={letter?.letterDate ?? ""} />
      <DateField name="validUntil" label={t("approvals.fieldValidUntil")} hint={t("approvals.fieldValidUntilHint")} defaultValue={letter?.validUntil ?? ""} />
      <FileField name="file" accept="application/pdf,image/*" label={t("approvals.fieldPaper")} />
      {APPROVAL_KINDS_WITH_COURSES.includes(kind) && courses.length > 0 ? (
        <fieldset className="space-y-3 sm:col-span-2">
          <legend className="text-sm font-medium text-fg">{t("approvals.seatsTitle")}</legend>
          <p className="text-xs text-fg-muted">{t(award ? "approvals.awardHint" : "approvals.seatsHint")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {courses.map((c) => {
              const name = `${c.name} (${c.code})`;
              return (
                <div key={c.id} className="space-y-2">
                  <CheckboxField name={`course_${c.id}`} label={c.closed ? t("approvals.closedCourse", { course: name }) : name} checked={named.has(c.id)} onChange={(e) => tick(c.id, e.target.checked)} />
                  {named.has(c.id) && !award ? <TextField name={`seats_${c.id}`} type="number" min={0} max={5000} step={1} required label={t("approvals.seatsOf", { course: c.code })} defaultValue={letter?.seats.find((s) => s.programmeId === c.id)?.seats ?? ""} /> : null}
                </div>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      <TextAreaField name="note" maxLength={2000} label={t("approvals.fieldNote")} hint={t("approvals.fieldNoteHint")} defaultValue={letter?.note} className="sm:col-span-2" />
      <p className="text-sm text-fg-muted sm:col-span-2">{t("approvals.noStudents")}</p>
      <div className="sm:col-span-2">
        <Button type="submit">{t("approvals.save")}</Button>
      </div>
    </>
  );
}
