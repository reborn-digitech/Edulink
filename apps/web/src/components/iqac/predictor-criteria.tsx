import { CaretDownIcon } from "@phosphor-icons/react/ssr";
import type { IqacMetricView, IqacPredictor } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SelectField, TextAreaField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { ActionForm } from "@/components/ui/action-form";
import { keyed } from "@/components/iqac/parts";
import { scoreMetricAction } from "@/app/(app)/iqac/actions";

/** A register's row the coordinator may cite as evidence: its value in the form and its words. */
export type EvidenceOption = { v: string; l: string };

type Shared = { t: Translate; cycleId: string; rows: EvidenceOption[]; back: string };

const SCORES = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4];

/** One criterion of the predictor, folded to its title and score: its key indicators, and their metrics. */
export function CriterionCard({ t, criterion: c, cycleId, canEdit, rows, back }: Shared & { criterion: IqacPredictor["criteria"][number]; canEdit: boolean }) {
  return (
    <Card data-testid={`criterion-${c.code}`}>
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 p-5 [&::-webkit-details-marker]:hidden">
          <h2 className="min-w-0 text-base font-semibold text-fg">{c.code + ". " + c.name}</h2>
          <span className="flex items-center gap-2 text-sm text-fg-muted">
            {[t("iqac.metricWeight", { weight: c.weight }), " · ", t("iqac.criterionScore", { score: c.score.toFixed(2) })].join("")}
            <CaretDownIcon weight="bold" className="size-4 transition-transform group-open:rotate-180" aria-hidden />
          </span>
        </summary>
      <CardBody className="space-y-5 pt-0">
        {c.kis.map((k) => (
          <section key={k.code} className="space-y-3">
            <h3 className="text-sm font-semibold text-fg">
              {k.code} {k.name} · {t("iqac.metricWeight", { weight: k.weight })} · {k.noScore ? t("iqac.noScore") : t("iqac.criterionScore", { score: k.score.toFixed(2) })}
            </h3>
            {k.metrics.map((m) => (
              <MetricCard key={m.code} t={t} metric={m} cycleId={cycleId} canEdit={canEdit} rows={rows} back={back} />
            ))}
          </section>
        ))}
      </CardBody>
      </details>
    </Card>
  );
}

/** One metric: its value and score, the figures it was counted from and why it reads what it reads, and its evidence. */
function MetricCard({ t, metric: m, cycleId, canEdit, rows, back }: Shared & { metric: IqacMetricView; canEdit: boolean }) {
  const tt = keyed(t);
  return (
    <details id={`metric-${m.code.replace(/\./g, "-")}`} className="group/line rounded-[var(--radius-md)] border border-border p-3" data-testid={`metric-${m.code}`}>
      <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 text-sm">
        <span>
          <span className="font-mono text-fg-muted">{m.code}</span> {m.text}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <Badge>{t(m.kind === "QN" ? "iqac.kindQN" : "iqac.kindQL")}</Badge>
          <Badge tone={m.score === null ? "neutral" : m.score >= 3 ? "ok" : m.score >= 1.5 ? "warn" : "danger"}>{m.score === null ? t("iqac.notScored") : `${m.score.toFixed(2)} / 4`}</Badge>
          <CaretDownIcon weight="bold" className="size-4 shrink-0 text-fg-muted transition-transform group-open/line:rotate-180" aria-hidden />
        </span>
      </summary>
      <div className="mt-3 space-y-3 text-sm">
        <p>{m.why}</p>
        <p className="text-fg-muted">
          {t("iqac.metricWeight", { weight: m.weight })} · {tt("iqac.window." + m.window)}
          {m.value !== null ? [" · ", t("iqac.valueLabel"), " ", m.value].join("") : ""}
        </p>
        {m.inputs.length ? (
          <div>
            <p className="font-medium">{t("iqac.inputsTitle")}</p>
            <ul className="list-disc pl-5">
              {m.inputs.map((i) => (
                <li key={i.key}>
                  {i.label}: {i.value === null ? tt("iqac.source" + i.source) : `${i.value} (${tt("iqac.source" + i.source)})`}{i.reason ? ` — ${i.reason}` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <CitedEvidence t={t} of={m} />
        {canEdit && m.kind === "QL" ? <ScoreMetricForm t={t} metric={m} cycleId={cycleId} rows={rows} back={back} /> : null}
      </div>
    </details>
  );
}

/** What a described answer cites, and the answer. */
export function CitedEvidence({ t, of: m }: { t: Translate; of: Pick<IqacMetricView, "evidence" | "files" | "note"> }) {
  return (
    <div>
      <p className="font-medium">{t("iqac.evidenceTitle")}</p>
      {m.evidence.length || m.files.length ? (
        <ul className="list-disc pl-5">
          {m.evidence.map((e) => (
            <li key={`${e.type}:${e.id}`}>{e.label}</li>
          ))}
          {m.files.map((f) => (
            <li key={f.fileId}>
              <a className="text-accent-strong underline" href={`/api/files/${f.fileId}`} target="_blank" rel="noreferrer">
                {f.title}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-fg-muted">{t("iqac.noEvidence")}</p>
      )}
      {m.note ? <p className="mt-2 whitespace-pre-line">{m.note}</p> : null}
    </div>
  );
}

/** A row of the college's registers, cited as evidence. */
export function EvidenceRowField({ t, rows }: { t: Translate; rows: EvidenceOption[] }) {
  return (
    <SelectField name="evidenceRow" label={t("iqac.evidenceRowField")} defaultValue="">
      <option value="">{t("iqac.evidenceRowNone")}</option>
      {rows.map((r) => (
        <option key={r.v} value={r.v}>
          {r.l}
        </option>
      ))}
    </SelectField>
  );
}

/** The coordinator's score of a described metric, with its note and its evidence. */
function ScoreMetricForm({ t, metric: m, cycleId, rows, back }: Shared & { metric: IqacMetricView }) {
  return (
    <ActionForm action={scoreMetricAction} className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="cycleId" value={cycleId} />
      <input type="hidden" name="metricCode" value={m.code} />
      <SelectField name="score" label={t("iqac.scoreField")} defaultValue={String(m.score ?? 2)}>
        {SCORES.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </SelectField>
      <EvidenceRowField t={t} rows={rows} />
      <TextAreaField name="note" label={t("iqac.noteField")} defaultValue={m.note} className="sm:col-span-2" />
      <FileField name="file" label={t("iqac.evidenceFileField")} accept="application/pdf,image/*" />
      <div className="sm:col-span-2">
        <Button type="submit">{t("iqac.scoreButton")}</Button>
      </div>
    </ActionForm>
  );
}
