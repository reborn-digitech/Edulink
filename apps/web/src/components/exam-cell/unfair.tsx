import { UNFAIR_OFFENCES, type MyUnfairMeans, type UnfairOffence, type UnfairStepKind } from "@edulink/contracts";
import { myUnfairAction } from "@/app/(app)/exam-cell/actions";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { SelectField, TextAreaField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { isoToDisplayDate } from "@/lib/dates";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { MALPRACTICE_KEY } from "./parts";

/** The words and forms of an unfair-means case that more than one page draws: its offence, its steps, and the student's own card. */
export const OFFENCE_KEY: Record<UnfairOffence, TranslationKey> = {
  CHIT: "examCell.offenceCHIT",
  DEVICE: "examCell.offenceDEVICE",
  COPYING: "examCell.offenceCOPYING",
  TALKING: "examCell.offenceTALKING",
  IMPERSONATION: "examCell.offenceIMPERSONATION",
  BOOK_TAMPERED: "examCell.offenceBOOK_TAMPERED",
  MISCONDUCT: "examCell.offenceMISCONDUCT",
  OTHER: "examCell.offenceOTHER",
};
export const UNFAIR_STEP_KEY: Record<UnfairStepKind, TranslationKey> = {
  SEIZED: "examCell.unfairStepSEIZED",
  NOTICE: "examCell.unfairStepNOTICE",
  REPLY: "examCell.unfairStepREPLY",
  HEARING: "examCell.unfairStepHEARING",
  DECISION: "examCell.unfairStepDECISION",
  APPEAL: "examCell.unfairStepAPPEAL",
  APPEAL_DECISION: "examCell.unfairStepAPPEAL_DECISION",
  OTHER: "examCell.unfairStepOTHER",
};
export const UNFAIR_ACCEPT = "application/pdf,image/*";

/** The offence in words; a case from before there were codes has none. */
export const offenceText = (t: Translate, code: string | null | undefined) => (code && code in OFFENCE_KEY ? t(OFFENCE_KEY[code as UnfairOffence]) : null);
export const stepFile = (caseId: string, stepId: string) => `/api/v1/exam-cell/malpractice/${caseId}/file?step=${stepId}`;

export function OffenceField({ t, value }: { t: Translate; value?: string | null }) {
  return (
    <SelectField label={t("examCell.unfairOffence")} name="offenceCode" defaultValue={value ?? ""}>
      <option value="">{t("examCell.unfairOffenceNone")}</option>
      {UNFAIR_OFFENCES.map((o) => (
        <option key={o} value={o}>
          {t(OFFENCE_KEY[o])}
        </option>
      ))}
    </SelectField>
  );
}

/** A student's own cases, for their exams page alone: a guardian's page draws the same exams and never this. */
export function MyUnfair({ items, t }: { items: MyUnfairMeans["items"]; t: Translate }) {
  return items.map((c) => (
    <Card key={c.id} data-testid="my-unfair">
      <CardHeader title={t("examCell.unfairMineTitle")} description={t("examCell.unfairMineIntro")} />
      <CardBody className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="min-w-0 break-words font-medium text-fg">{[c.number, c.courseCode, c.courseName, isoToDisplayDate(c.paperOn)].filter(Boolean).join(" · ")}</span>
          {c.decision ? <Badge tone="warn">{t(MALPRACTICE_KEY[c.decision]!)}</Badge> : <Badge tone="neutral">{t("examCell.unfairWaiting")}</Badge>}
        </div>
        {offenceText(t, c.offenceCode) ? <p className="text-fg">{offenceText(t, c.offenceCode)}</p> : null}
        {c.note ? (
          <div>
            <p className="font-medium text-fg">{t("examCell.unfairReport")}</p>
            <p className="whitespace-pre-line break-words text-fg-muted">{c.note}</p>
          </div>
        ) : null}
        {c.emptied ? <p className="text-fg-muted">{t("examCell.unfairEmptied")}</p> : null}
        {c.steps.length > 0 ? (
          <ol className="divide-y divide-border">
            {c.steps.map((s) => (
              <li key={s.id} className="space-y-1 py-3 first:pt-0">
                <p className="font-medium text-fg">{[t(UNFAIR_STEP_KEY[s.kind]), isoToDisplayDate(s.onDay), s.decision ? t(MALPRACTICE_KEY[s.decision]!) : null].filter(Boolean).join(" · ")}</p>
                {s.text ? <p className="whitespace-pre-line break-words text-fg-muted">{s.text}</p> : null}
                {s.hasFile ? (
                  <a href={stepFile(c.id, s.id)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-medium text-accent underline">
                    {t("examCell.unfairOpenPaper")}
                  </a>
                ) : null}
              </li>
            ))}
          </ol>
        ) : null}
        {c.mayReply || c.mayAppeal ? (
          <ActionForm action={myUnfairAction} className="space-y-3 border-t border-border pt-4">
            <input type="hidden" name="malpracticeId" value={c.id} />
            <input type="hidden" name="act" value={c.mayReply ? "REPLY" : "APPEAL"} />
            <TextAreaField label={t(c.mayReply ? "examCell.unfairMineReply" : "examCell.unfairMineAppeal")} hint={t(c.mayReply ? "examCell.unfairMineReplyHint" : "examCell.unfairMineAppealHint")} name="text" minLength={3} maxLength={4000} rows={5} required />
            <FileField label={t("examCell.unfairPaper")} name="file" accept={UNFAIR_ACCEPT} />
            <Button type="submit">{t(c.mayReply ? "examCell.unfairSendReply" : "examCell.unfairSendAppeal")}</Button>
          </ActionForm>
        ) : null}
      </CardBody>
    </Card>
  ));
}
