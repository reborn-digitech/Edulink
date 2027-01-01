import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { appraisalYearQuerySchema, type AppraisalRounds, type AppraisalRoundView } from "@edulink/contracts";
import { saveRoundAction, stepRoundAction } from "@/components/appraisal/actions";
import { PeopleTable } from "@/components/appraisal/people";
import { word } from "@/components/appraisal/words";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField } from "@/components/ui/field";
import { BESIDE_BOX } from "@/components/ui/field-class";
import { PageHeader } from "@/components/ui/page-header";
import { appraisalRounds } from "@/lib/appraisal-rounds";
import { formatDateKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("appraisalRound.title"), robots: { index: false, follow: false } };
}

const PAGE = "/principal/appraisals";

/** THE YEARLY APPRAISAL OF A COLLEGE (26 Dec 2026): the principal opens a year's round, reads who is due, and settles the last stage. */
export default async function AppraisalsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requireRole("PRINCIPAL");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const asked = appraisalYearQuerySchema.safeParse({ year: (await searchParams).year || undefined });
  const [t, locale, a] = await Promise.all([getT(), getLocale(), appraisalRounds(ctx, asked.success ? asked.data.year : undefined)]);
  return (
    <div className="space-y-5">
      <PageHeader title={t("appraisalRound.title")} description={t("appraisalRound.intro")} />
      <form method="get" action={PAGE} className="flex flex-wrap items-end gap-3">
        <SelectField name="year" label={t("appraisalRound.fieldYear")} defaultValue={String(a.year)}>
          {a.years.map((y) => <option key={y.year} value={y.year}>{y.label}</option>)}
        </SelectField>
        <Button type="submit" variant="secondary">{t("appraisalRound.showYear")}</Button>
      </form>
      {a.rounds.map((r) => <Round key={r.id} t={t} locale={locale} r={r} year={a.year} />)}
      {a.mayOpen.length ? <OpenForm t={t} a={a} /> : a.rounds.length ? null : <p className="text-sm text-fg-muted">{t("appraisalRound.noneThatYear")}</p>}
    </div>
  );
}

function OpenForm({ t, a }: { t: Translate; a: AppraisalRounds }) {
  const label = a.years.find((y) => y.year === a.year)?.label ?? "";
  return (
    <Card data-testid="appraisal-open">
      <CardHeader title={t("appraisalRound.openTitle", { year: label })} description={t("appraisalRound.openBody")} />
      <CardBody>
        <ActionForm key={`${a.year}:${a.mayOpen.join()}`} action={saveRoundAction} className="grid gap-4 sm:grid-cols-3">
          <input type="hidden" name="year" value={a.year} />
          <SelectField name="form" required label={t("appraisalRound.fieldForm")} hint={t("appraisalRound.fieldFormHint")} className="sm:col-span-3" defaultValue="">
            <option value="" disabled>{t("appraisalRound.chooseForm")}</option>
            {a.mayOpen.map((f) => <option key={f} value={f}>{word(t, "form", f)}</option>)}
          </SelectField>
          <DateField name="opensOn" required label={t("appraisalRound.fieldOpens")} />
          <DateField name="closesOn" required label={t("appraisalRound.fieldCloses")} hint={t("appraisalRound.fieldClosesHint")} />
          <div className="sm:col-span-3">
            <Button type="submit">{t("appraisalRound.openButton")}</Button>
          </div>
        </ActionForm>
      </CardBody>
    </Card>
  );
}

function Round({ t, locale, r, year }: { t: Translate; locale: string; r: AppraisalRoundView; year: number }) {
  const day = (key: string) => formatDateKey(key, { dateStyle: "medium" }, locale);
  const step = (name: "CLOSE" | "REOPEN" | "REMOVE", label: string, confirm: string) => (
    <ActionForm action={stepRoundAction}>
      <input type="hidden" name="roundId" value={r.id} />
      <input type="hidden" name="step" value={name} />
      <ConfirmSubmit variant="secondary" confirm={confirm}>{label}</ConfirmSubmit>
    </ActionForm>
  );
  return (
    <Card data-testid={`appraisal-round-${r.form}`}>
      <CardHeader title={word(t, "form", r.form)} description={t("appraisalRound.daysOpen", { from: day(r.opensOn), to: day(r.closesOn) })} action={r.closed ? <Badge>{t("appraisalRound.closedBadge")}</Badge> : r.late ? <Badge tone="warn">{t("appraisalRound.lateBadge")}</Badge> : undefined} />
      <CardBody className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {(["SELF", "HEAD", "REVIEWER", "DONE"] as const).map((s) => (
            <div key={s}>
              <dt className="text-fg-muted">{word(t, "stage", s)}</dt>
              <dd className="text-lg font-semibold tabular-nums">{r.due[s]}</dd>
            </div>
          ))}
        </dl>
        {r.left ? <p className="text-sm text-fg-muted">{t("appraisalRound.leftCount", { count: r.left })}</p> : null}
        <PeopleTable t={t} round={r} base={PAGE} />
        {r.closed ? null : (
          <details>
            <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium text-accent-strong">{t("appraisalRound.changeDays")}</summary>
            <ActionForm key={`${r.opensOn}:${r.closesOn}`} action={saveRoundAction} className="grid items-start gap-4 sm:grid-cols-3">
              <input type="hidden" name="roundId" value={r.id} />
              <input type="hidden" name="form" value={r.form} />
              <input type="hidden" name="year" value={year} />
              <DateField name="opensOn" required label={t("appraisalRound.fieldOpens")} defaultValue={r.opensOn} />
              <DateField name="closesOn" required label={t("appraisalRound.fieldCloses")} defaultValue={r.closesOn} />
              <Button type="submit" variant="secondary" className={BESIDE_BOX}>{t("appraisalRound.saveDays")}</Button>
            </ActionForm>
          </details>
        )}
        <div className="flex flex-wrap gap-3">
          {r.closed ? step("REOPEN", t("appraisalRound.reopenButton"), t("appraisalRound.reopenConfirm")) : step("CLOSE", t("appraisalRound.closeButton"), t("appraisalRound.closeConfirm"))}
          {r.canRemove ? step("REMOVE", t("appraisalRound.removeButton"), t("appraisalRound.removeConfirm")) : null}
        </div>
      </CardBody>
    </Card>
  );
}
