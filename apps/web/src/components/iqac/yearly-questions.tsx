import Link from "next/link";
import { CaretDownIcon } from "@phosphor-icons/react/ssr";
import { yearlyNumber, type IqacPredictor, type IqacYearlyQuestion } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TextAreaField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { ActionForm } from "@/components/ui/action-form";
import { CitedEvidence, EvidenceRowField, type EvidenceOption } from "@/components/iqac/predictor-criteria";
import { saveYearlyAnswerAction } from "@/app/(app)/iqac/actions";

/**
 * The described questions the yearly report asks and the cycle's metrics do not hold, with the coordinator's answers:
 * no score, and no place in the estimate. Their numbers are the older list's, so each says that it is the yearly report's.
 */
export function YearlyQuestionsCard({ t, predictor: p, rows, back }: { t: Translate; predictor: IqacPredictor; rows: EvidenceOption[]; back: string }) {
  if (!p.yearly?.length) return null;
  return (
    <Card data-testid="yearly-questions">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 p-5 [&::-webkit-details-marker]:hidden">
          <h2 className="min-w-0 text-base font-semibold text-fg">{t("iqac.yearlyTitle")}</h2>
          <span className="flex items-center gap-2 text-sm text-fg-muted">
            {t("iqac.yearlyWritten", { n: p.yearly.filter((q) => q.note || q.evidence.length || q.files.length).length, of: p.yearly.length })}
            <CaretDownIcon weight="bold" className="size-4 transition-transform group-open:rotate-180" aria-hidden />
          </span>
        </summary>
        <CardBody className="space-y-3 pt-0">
          <p className="text-sm text-fg-muted">{t(p.cycle.ownManual ? "iqac.yearlyOwnIntro" : "iqac.yearlyIntro")}</p>
          <Link className="text-sm text-accent-strong underline" href="/iqac/documents/yearly">{t("iqac.aqarOpenPage")}</Link>
          {p.yearly.map((q) => (
            <YearlyQuestion key={q.code} t={t} question={q} cycleId={p.cycle.id} canEdit={p.canEdit} rows={rows} back={back} />
          ))}
        </CardBody>
      </details>
    </Card>
  );
}

function YearlyQuestion({ t, question: q, cycleId, canEdit, rows, back }: { t: Translate; question: IqacYearlyQuestion; cycleId: string; canEdit: boolean; rows: EvidenceOption[]; back: string }) {
  return (
    <details id={`yearly-${q.code.replace(/\./g, "-")}`} className="group/line rounded-[var(--radius-md)] border border-border p-3" data-testid={`yearly-${q.code}`}>
      <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 text-sm">
        <span>
          <span className="font-mono text-fg-muted">{yearlyNumber(q.code)}</span> {q.text}
        </span>
        <span className="flex items-center gap-2">
          <Badge>{t("iqac.yearlyBadge")}</Badge>
          <CaretDownIcon weight="bold" className="size-4 shrink-0 text-fg-muted transition-transform group-open/line:rotate-180" aria-hidden />
        </span>
      </summary>
      <div className="mt-3 space-y-3 text-sm">
        <CitedEvidence t={t} of={q} />
        {canEdit ? (
          <ActionForm action={saveYearlyAnswerAction} className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="cycleId" value={cycleId} />
            <input type="hidden" name="metricCode" value={q.code} />
            <TextAreaField name="note" label={t("iqac.yearlyNoteField")} defaultValue={q.note} required maxLength={4000} className="sm:col-span-2" />
            <EvidenceRowField t={t} rows={rows} />
            <FileField name="file" label={t("iqac.evidenceFileField")} hint={q.evidence.length || q.files.length ? t("iqac.yearlyEvidenceHint") : undefined} accept="application/pdf,image/*" />
            <div className="sm:col-span-2">
              <Button type="submit">{t("iqac.yearlySave")}</Button>
            </div>
          </ActionForm>
        ) : null}
      </div>
    </details>
  );
}
