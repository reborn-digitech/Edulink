import Link from "next/link";
import type { IqacEnteredInput, IqacPredictor } from "@edulink/contracts";
import type { Translate } from "@/lib/i18n/dictionary";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckboxField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { ActionForm } from "@/components/ui/action-form";
import { figuresTooLarge, spentTooLarge, type TooLarge } from "@/lib/iqac-facts/parts";
import { greenAnswered } from "@/components/iqac/entered-options";
import { saveInputsAction } from "@/app/(app)/iqac/actions";

/** What was spent: typed a financial year at a time, in a form of its own. */
const SPENDING = [
  ["NON_SALARY_EXPENDITURE_LAKHS", "iqac.spendingTotal", "total"],
  ["INFRA_EXPENDITURE_LAKHS", "iqac.spendingInfra", "infra"],
  ["MAINTENANCE_EXPENDITURE_LAKHS", "iqac.spendingMaintenance", "maintenance"],
] as const satisfies readonly (readonly [IqacEnteredInput, string, string])[];

type Shared = { t: Translate; predictor: IqacPredictor; back: string };

/** Beside a figure typed before the rule that cannot be right: that it cannot, and why. */
const wrong = (t: Translate, over: TooLarge | null | undefined) => (over ? <span className="text-danger">{[t("iqac.typedCannotBe"), t(over.why, { total: over.total })].join(" ")}</span> : undefined);

/** The figures the platform does not hold, typed with their document: those of the cycle, and what was spent in each year. */
export function EnteredFigures({ t, predictor: p, back }: Shared) {
  const counted = new Map([...p.criteria.flatMap((c) => c.kis.flatMap((k) => k.metrics.flatMap((m) => m.inputs))), ...(p.records ?? [])].map((i) => [i.key, i.value]));
  const tooLarge = figuresTooLarge((key) => p.entered.find((e) => e.key === key)?.value ?? null, { courses: counted.get("totalCourses") ?? null, seats: counted.get("sanctionedSeats") ?? null });
  return (
    <>
      <Card>
        <CardHeader id="entered" title={t("iqac.enteredTitle")} description={t("iqac.enteredIntro")} />
        <CardBody>
          <ActionForm action={saveInputsAction} className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="cycleId" value={p.cycle.id} />
            <fieldset disabled={!p.canEdit} className="contents">
              {/* The one number for the green campus is asked no more: it can be corrected until its first tick (entered-options.tsx). */}
              {p.entered
                .filter((e) => !SPENDING.some(([key]) => key === e.key) && (e.key !== "GREEN_OPTIONS" || (e.value !== null && !greenAnswered(p))))
                .map((e) => (
                  <div key={e.key}>
                    <input type="hidden" name={`was_in_${e.key}`} value={e.value ?? ""} />
                    <TextField name={`in_${e.key}`} type="number" min={0} step="any" label={e.label} hint={wrong(t, tooLarge.find((x) => x.key === e.key)) ?? (e.key === "SANCTIONED_POSTS" ? t("posts.typedHint") : undefined)} defaultValue={e.value ?? ""} />
                  </div>
                ))}
              <FileField name="file" label={t("iqac.enteredFileField")} accept="application/pdf,image/*" />
              {p.canEdit ? (
                <div className="sm:col-span-2">
                  <Button type="submit">{t("iqac.enteredButton")}</Button>
                </div>
              ) : null}
            </fieldset>
          </ActionForm>
        </CardBody>
      </Card>
      <SpendingByYear t={t} predictor={p} back={back} />
    </>
  );
}

type Offered = NonNullable<NonNullable<IqacPredictor["spendingYears"]>[number]["accounts"]>;
/**
 * What the accounts office typed for the year by head, added up. It is offered and never counted: one tick takes it into
 * the boxes that are empty, and an amount typed there stands. Before the auditor's day is typed there is nothing to take.
 */
function FromAccounts({ t, year, accounts: a, canTake, empty }: { t: Translate; year: number; accounts: Offered; canTake: boolean; empty: (key: IqacEnteredInput) => boolean }) {
  const amount = (lakhs: number | null) => (lakhs === null ? t("iqac.spendingAccountsPart") : `₹${lakhs}`);
  const takes = SPENDING.filter(([key, , part]) => empty(key) && a[part] !== null);
  return (
    <div className="space-y-1">
      <p className="text-sm text-fg-muted">
        {t(a.audited ? "iqac.spendingAccounts" : "iqac.spendingAccountsNotAudited", { total: amount(a.total), infra: amount(a.infra), maintenance: amount(a.maintenance) })}{" "}
        <Link className="text-accent-strong underline" href={`/accounts/year?year=${year}`}>{t("iqac.spendingAccountsOpen")}</Link>
      </p>
      {canTake && a.audited && takes.length ? (
        <>
          {takes.map(([key, , part]) => <input key={key} type="hidden" name={`accounts_${key}_${year}`} value={a[part]!} />)}
          <CheckboxField name={`take_${year}`} value="1" label={t("iqac.spendingAccountsTake")} />
        </>
      ) : null}
    </div>
  );
}

/** The audited amounts of each financial year that is over. The bills recorded in it stand beside them as a help, under that name. */
function SpendingByYear({ t, predictor: p, back }: Shared) {
  const years = p.spendingYears ?? [];
  const typed = (key: IqacEnteredInput, year: number) => p.enteredByYear?.find((e) => e.key === key && e.year === year)?.value ?? null;
  const whole = (key: IqacEnteredInput) => p.entered.find((e) => e.key === key)?.value ?? null;
  const byYear = SPENDING.some(([key]) => (p.enteredByYear ?? []).some((e) => e.key === key && e.value !== null));
  const typedWhole = !byYear && SPENDING.some(([key]) => whole(key) !== null);
  return (
    <Card>
      <CardHeader id="spending" title={t("iqac.spendingTitle")} description={t("iqac.spendingIntro")} />
      <CardBody className="space-y-4">
        {typedWhole ? <p className="text-sm text-fg-muted">{t("iqac.spendingWhole", { total: whole("NON_SALARY_EXPENDITURE_LAKHS") ?? "—", infra: whole("INFRA_EXPENDITURE_LAKHS") ?? "—", maintenance: whole("MAINTENANCE_EXPENDITURE_LAKHS") ?? "—" })} {wrong(t, spentTooLarge(whole))}</p> : null}
        {years.length === 0 ? (
          <p className="text-sm text-fg-muted">{t("iqac.spendingNoYear")}</p>
        ) : (
          <ActionForm action={saveInputsAction} className="space-y-4">
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="cycleId" value={p.cycle.id} />
            {years.map((y) => {
              const over = spentTooLarge((key) => typed(key, y.year));
              return (
              <fieldset key={y.year} disabled={!p.canEdit} className="space-y-2">
                <legend className="text-sm font-semibold text-fg">{t("iqac.spendingYear", { from: y.year, to: y.year + 1 })}</legend>
                <div className="grid gap-3 sm:grid-cols-3">
                  {SPENDING.map(([key, label]) => {
                    const name = `yr_${key}_${y.year}`;
                    const value = typed(key, y.year) ?? "";
                    return (
                      <div key={key}>
                        <input type="hidden" name={`was_${name}`} value={value} />
                        <TextField name={name} type="number" min={0} step="any" label={t(label)} hint={wrong(t, over?.key === key ? over : null)} defaultValue={value} />
                      </div>
                    );
                  })}
                </div>
                {y.accounts ? <FromAccounts t={t} year={y.year} accounts={y.accounts} canTake={p.canEdit} empty={(key) => typed(key, y.year) === null} /> : null}
                {y.billsLakhs !== null ? <p className="text-sm text-fg-muted">{t("iqac.spendingBills", { lakhs: y.billsLakhs })}</p> : null}
              </fieldset>
              );
            })}
            {p.canEdit ? (
              <>
                <FileField name="file" label={t("iqac.spendingFile")} accept="application/pdf,image/*" />
                <Button type="submit">{t("iqac.enteredButton")}</Button>
              </>
            ) : null}
          </ActionForm>
        )}
      </CardBody>
    </Card>
  );
}
