import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import { WELFARE_FILES_MOST, WELFARE_FOR, welfareQuerySchema, type StaffWelfare } from "@edulink/contracts";
import { removeWelfareAction, saveWelfareAction } from "@/app/(app)/iqac/registers/welfare-actions";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { SelectField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { TableScroll } from "@/components/ui/table-scroll";
import { formatPaise } from "@edulink/i18n";
import type { Translate } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { RuleRefusal } from "@/lib/rule-refusal";
import type { ActiveContext } from "@/lib/session";
import { staffWelfare } from "@/lib/staff-welfare";
import { keyed } from "./parts";

/** THE WELFARE MEASURES FOR STAFF (STAFF-21, 26 Dec 2026), on the registers' page: a year's list with how many used each, never who. */
type Measure = StaffWelfare["measures"][number];
export async function StaffWelfareCard({ ctx, t, locale, back, asked }: { ctx: ActiveContext; t: Translate; locale: string; back: string; /** The year in the page's address, as it was typed. */ asked?: string }): Promise<ReactNode> {
  const query = welfareQuerySchema.safeParse({ year: asked || undefined });
  const v = await staffWelfare(ctx, query.success ? query.data.year : undefined).catch((error: unknown) => {
    // A year not begun, written into the address by hand: the running one is shown.
    if (error instanceof RuleRefusal) return staffWelfare(ctx);
    throw error;
  });
  const tt = keyed(t);
  return (
    <Card id="staff-welfare" data-testid="staff-welfare">
      <CardHeader title={t("staffWelfare.title")} description={t("staffWelfare.intro")} />
      <CardBody className="space-y-4">
        <form method="get" action={`${back}#staff-welfare`} className="flex flex-wrap items-end gap-3">
          <SelectField name="welfare" label={t("staffWelfare.fieldYear")} defaultValue={String(v.year)}>
            {v.years.map((y) => <option key={y.year} value={y.year}>{y.label}</option>)}
          </SelectField>
          <Button type="submit" variant="secondary">{t("staffWelfare.showYear")}</Button>
        </form>
        {v.measures.length === 0 ? (
          <p className="text-sm text-fg-muted">{t("staffWelfare.none", { year: v.yearLabel })}</p>
        ) : (
          <TableScroll label={t("staffWelfare.title")}>
            <table className="w-full text-sm">
              <thead className="text-left text-fg-muted">
                <tr className="border-b border-border">
                  <th scope="col" className="py-2 pr-3 font-medium">{t("staffWelfare.fieldName")}</th>
                  <th scope="col" className="py-2 pr-3 font-medium">{t("staffWelfare.fieldFor")}</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">{t("staffWelfare.colUsed")}</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">{t("staffWelfare.colAmount")}</th>
                  <th scope="col" className="py-2 pr-3 font-medium">{t("staffWelfare.colPapers")}</th>
                </tr>
              </thead>
              <tbody>
                {v.measures.map((m) => (
                  <tr key={m.key} className="border-b border-border align-top">
                    <th scope="row" className="py-2 pr-3 text-left font-medium">
                      <span className="break-words">{m.name}</span>
                      {v.canWrite ? <Change t={t} m={m} year={v.year} /> : null}
                    </th>
                    <td className="py-2 pr-3">{tt(`staffWelfare.for.${m.kind}`)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{m.staffUsed}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{m.amountPaise === null ? t("staffWelfare.notSaid") : formatPaise(m.amountPaise, locale as Locale)}</td>
                    <td className="py-2 pr-3">
                      {m.files.length === 0 ? t("staffWelfare.noPapers") : (
                        <ul className="space-y-1">
                          {m.files.map((f, i) => (
                            <li key={f.fileId}>
                              <a className="text-accent-strong underline underline-offset-4" href={`/api/files/${f.fileId}`} target="_blank" rel="noreferrer">{t("staffWelfare.paper", { n: i + 1 })}</a>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
        {v.canWrite ? (
          <details open={v.measures.length === 0}>
            <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium text-accent-strong">{t("staffWelfare.addTitle")}</summary>
            <MeasureForm key={`${v.year}:${v.measures.length}`} t={t} year={v.year} formKey={randomUUID()} />
          </details>
        ) : null}
      </CardBody>
    </Card>
  );
}

function MeasureForm({ t, year, formKey, m }: { t: Translate; year: number; formKey: string; m?: Measure }) {
  const tt = keyed(t);
  return (
    <ActionForm key={m?.version} action={saveWelfareAction} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="key" value={formKey} />
      {m ? <input type="hidden" name="version" value={m.version} /> : null}
      <TextField name="name" required maxLength={160} label={t("staffWelfare.fieldName")} hint={t("staffWelfare.fieldNameHint")} defaultValue={m?.name} />
      <SelectField name="kind" required label={t("staffWelfare.fieldFor")} defaultValue={m?.kind ?? "ALL"}>
        {WELFARE_FOR.map((f) => <option key={f} value={f}>{tt(`staffWelfare.for.${f}`)}</option>)}
      </SelectField>
      <TextField name="staffUsed" required type="number" min={0} max={100000} step={1} label={t("staffWelfare.fieldUsed")} hint={t("staffWelfare.fieldUsedHint")} defaultValue={m?.staffUsed} />
      <TextField name="amount" inputMode="decimal" maxLength={20} label={t("staffWelfare.fieldAmount")} hint={t("staffWelfare.fieldAmountHint")} defaultValue={m?.amountPaise == null ? undefined : String(m.amountPaise / 100)} />
      {(m?.files.length ?? 0) < WELFARE_FILES_MOST ? <FileField name="file" accept="application/pdf,image/*" label={t(m?.files.length ? "staffWelfare.fieldAnotherPaper" : "staffWelfare.fieldPaper")} /> : null}
      <div className="sm:col-span-2">
        <Button type="submit">{t(m ? "staffWelfare.saveButton" : "staffWelfare.addButton")}</Button>
      </div>
    </ActionForm>
  );
}

function Change({ t, m, year }: { t: Translate; m: Measure; year: number }) {
  const remove = (label: string, confirm: string, fileId?: string) => (
    <ActionForm key={`${m.version}:${fileId ?? ""}`} action={removeWelfareAction}>
      <input type="hidden" name="year" value={year} />
      <input type="hidden" name="key" value={m.key} />
      <input type="hidden" name="version" value={m.version} />
      {fileId ? <input type="hidden" name="fileId" value={fileId} /> : null}
      <ConfirmSubmit variant="secondary" size="sm" confirm={confirm}>{label}</ConfirmSubmit>
    </ActionForm>
  );
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium text-accent-strong">{t("staffWelfare.change")}</summary>
      <div className="space-y-4 py-2 font-normal">
        <MeasureForm t={t} year={year} formKey={m.key} m={m} />
        <div className="flex flex-wrap gap-3">
          {m.files.map((f, i) => <span key={f.fileId}>{remove(t("staffWelfare.paperOffButton", { n: i + 1 }), t("staffWelfare.paperOffConfirm"), f.fileId)}</span>)}
          {remove(t("staffWelfare.removeButton"), t("staffWelfare.removeConfirm", { name: m.name }))}
        </div>
      </div>
    </details>
  );
}
