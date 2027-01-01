import type { Metadata } from "next";
import { ChartBarIcon, FileCsvIcon } from "@phosphor-icons/react/ssr";
import { isCollegeKind, PURCHASE_HEADS, ACCOUNT_HEAD_OF_PURCHASE, type YearAccountView } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf } from "@/lib/modules";
import { yearAccount } from "@/lib/year-accounts";
import { getLocale, getT } from "@/lib/i18n/server";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckboxField, DateField, SelectField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { Hidden, NotCollege, Table, day, money } from "@/components/college-office/parts";
import { ActionForm } from "@/components/ui/action-form";
import { yearAccountAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeOffice.navYear") };
}

type Head = YearAccountView["heads"][number];
const GROUPS = [["INCOME", "RUNNING"], ["INCOME", "CAPITAL"], ["SPENDING", "RUNNING"], ["SPENDING", "CAPITAL"]] as const;
const headName = (t: Translate, code: string) => t(`collegeOffice.yearHead_${code}` as TranslationKey);
/** An amount as the box takes it back: whole rupees, or with its paise. */
const typedAs = (paise: number | null) => (paise === null ? "" : paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));

/** What the records here add up to for a head, and out of what. */
function recordedLine(t: Translate, locale: string, h: Head): string | undefined {
  const heads = PURCHASE_HEADS.filter((p) => ACCOUNT_HEAD_OF_PURCHASE[p] === h.code);
  if (h.code !== "FEES" && h.code !== "SALARIES" && !heads.length) return undefined;
  if (h.platformPaise === null) return t("collegeOffice.yearRecordedNone");
  const amount = money(h.platformPaise, locale);
  if (h.code === "FEES") return t("collegeOffice.yearRecordedFees", { amount });
  if (h.code === "SALARIES") return t("collegeOffice.yearRecordedSalaries", { amount });
  return t("collegeOffice.yearRecordedBills", { amount, heads: heads.map((p) => t(`inventory.head${p}` as TranslationKey)).join(", ") });
}

/** One of the three amounts, or which heads it still waits for. */
function Amount({ t, locale, label, of }: { t: Translate; locale: string; label: string; of: YearAccountView["accreditation"]["total"] }) {
  if (of.paise !== null) return <StatTile label={label} value={money(of.paise, locale)} />;
  const hint = of.empty.length > 3 ? t("collegeOffice.yearHeadsEmpty", { n: of.empty.length }) : t("collegeOffice.yearHeadsWanting", { heads: of.empty.map((c) => headName(t, c)).join(", ") });
  return <StatTile label={label} value="—" hint={hint} />;
}

/**
 * THE YEAR'S ACCOUNTS BY HEAD (MONEY-04): for one April to March, the audited amount of every head, typed by the accounts
 * office from the auditor's paper, beside what the fees, the payroll and the bills recorded here add up to. The office,
 * the principal and the quality cell read it.
 */
export default async function YearAccountPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const ctx = await requireRole("ACCOUNTS", "ADMIN", "PRINCIPAL", "IQAC");
  const [t, locale, kind] = await Promise.all([getT(), getLocale(), institutionKindOf(ctx.schoolId)]);
  if (!isCollegeKind(kind ?? "SCHOOL")) return <NotCollege t={t} />;
  const sp = await searchParams;
  const now = await yearAccount(ctx);
  const asked = Number(sp.year);
  const o = asked !== now.year && now.years.includes(asked) ? await yearAccount(ctx, asked) : now;
  const back = `/accounts/year?year=${o.year}`;
  const name = (year: number) => t("collegeOffice.yearSheetColumn", { from: year, to: year + 1 });
  const typedSoFar = (of: { typedPaise: number; empty: number }) => [money(of.typedPaise, locale), of.empty === 0 ? null : t(of.empty === 1 ? "collegeOffice.yearHeadsEmptyOne" : "collegeOffice.yearHeadsEmpty", { n: of.empty })];
  const paper = o.fileId ? <a className="inline-flex min-h-11 items-center text-accent-strong underline" href={`/api/files/${o.fileId}`} target="_blank" rel="noreferrer">{t("collegeOffice.yearPaperOpen")}</a> : null;
  return (
    <div className="space-y-6">
      <PageHeader title={t("collegeOffice.navYear")} description={t("collegeOffice.yearIntro")} />
      <div className="flex flex-wrap items-end gap-3">
        <form className="flex flex-wrap items-end gap-3">
          <SelectField name="year" label={t("collegeOffice.yearPick")} defaultValue={String(o.year)}>
            {o.years.map((y) => (
              <option key={y} value={y}>{name(y)}</option>
            ))}
          </SelectField>
          <Button type="submit" variant="secondary">{t("collegeOffice.filter")}</Button>
        </form>
        <Button asChild variant="secondary">
          <a href="/accounts/export/year-heads" download><FileCsvIcon weight="duotone" className="size-5" />{t("collegeOffice.yearSheet")}</a>
        </Button>
      </div>
      <Card>
        <CardHeader icon={<ChartBarIcon weight="duotone" className="size-5" />} title={t("collegeOffice.yearSums", { year: name(o.year) })} description={t("collegeOffice.yearSumsIntro")} />
        <CardBody className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {([["yearIncome", o.income], ["yearSpending", o.spending]] as const).map(([key, of]) => {
              const [value, hint] = typedSoFar(of);
              const none = of.empty === o.heads.filter((h) => h.side === (key === "yearIncome" ? "INCOME" : "SPENDING")).length;
              return <StatTile key={key} label={t(`collegeOffice.${key}`)} value={none ? "—" : value!} hint={none ? t("collegeOffice.yearNothingTyped") : (hint ?? undefined)} />;
            })}
            <Amount t={t} locale={locale} label={t("collegeOffice.yearTotalNoSalaries")} of={o.accreditation.total} />
            <Amount t={t} locale={locale} label={t("collegeOffice.yearInfra")} of={o.accreditation.infra} />
            <Amount t={t} locale={locale} label={t("collegeOffice.yearMaintenance")} of={o.accreditation.maintenance} />
          </div>
          {o.auditedOn ? null : <p className="text-sm text-warn">{t("collegeOffice.yearNotAudited")}</p>}
          {o.unheadedBillsPaise > 0 ? <p className="text-sm text-fg-muted">{t("collegeOffice.yearUnheaded", { amount: money(o.unheadedBillsPaise, locale) })}</p> : null}
        </CardBody>
      </Card>
      {o.canType ? (
        <Card>
          <CardHeader title={t("collegeOffice.yearTypeTitle")} description={t("collegeOffice.yearTypeIntro")} />
          <CardBody>
            <ActionForm key={o.year} action={yearAccountAction} className="space-y-6">
              <Hidden fields={{ back, year: String(o.year), wasAuditorName: o.auditorName ?? "", wasAuditedOn: o.auditedOn ?? "", wasFile: o.fileId ?? "" }} />
              {GROUPS.map(([side, kindOf]) => (
                <fieldset key={`${side}${kindOf}`} className="space-y-3">
                  <legend className="text-sm font-semibold text-fg">{t(`collegeOffice.yearGroup_${side}_${kindOf}`)}</legend>
                  {o.heads.filter((h) => h.side === side && h.kind === kindOf).map((h) => (
                    <div key={h.code} className="grid gap-3 border-b border-border pb-3 sm:grid-cols-2">
                      <Hidden fields={{ [`was_${h.code}`]: h.paise === null ? "" : String(h.paise), [`wasnote_${h.code}`]: h.note }} />
                      <TextField name={`amount_${h.code}`} inputMode="decimal" label={`${headName(t, h.code)} (₹)`} hint={recordedLine(t, locale, h)} defaultValue={typedAs(h.paise)} />
                      <TextField name={`note_${h.code}`} maxLength={200} label={t("collegeOffice.yearNote", { head: headName(t, h.code) })} defaultValue={h.note} />
                    </div>
                  ))}
                </fieldset>
              ))}
              <fieldset className="space-y-3">
                <legend className="text-sm font-semibold text-fg">{t("collegeOffice.yearAuditorTitle")}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField name="auditorName" maxLength={120} label={t("collegeOffice.yearAuditor")} defaultValue={o.auditorName ?? ""} />
                  <DateField name="auditedOn" label={t("collegeOffice.yearAuditedOn")} defaultValue={o.auditedOn ?? ""} />
                  <FileField name="file" accept="application/pdf,image/*" label={t(o.fileId ? "collegeOffice.yearPaperNew" : "collegeOffice.yearPaper")} />
                  {o.fileId ? <CheckboxField name="noFile" value="1" label={t("collegeOffice.yearPaperOff")} /> : null}
                </div>
                {paper}
              </fieldset>
              <Button type="submit">{t("collegeOffice.yearSave")}</Button>
            </ActionForm>
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardHeader title={t("collegeOffice.yearByHead")} description={ctx.role === "ADMIN" ? t("collegeOffice.refuseYearAccounts") : t("collegeOffice.yearByHeadIntro")} />
          <CardBody className="space-y-3">
            <Table head={[t("collegeOffice.sheetHead"), t("collegeOffice.yearSheetKind"), t("collegeOffice.yearColAudited"), t("collegeOffice.yearColRecorded"), t("collegeOffice.yearColNote")]} testId="year-heads">
              {o.heads.map((h) => (
                <tr key={h.code}>
                  <td className="py-2 pr-3">{headName(t, h.code)}</td>
                  <td className="py-2 pr-3">{t(`collegeOffice.yearGroup_${h.side}_${h.kind}`)}</td>
                  <td className="py-2 pr-3 tabular-nums">{h.paise === null ? t("collegeOffice.yearNotTyped") : money(h.paise, locale)}</td>
                  <td className="py-2 pr-3 text-fg-muted">{recordedLine(t, locale, h) ?? "—"}</td>
                  <td className="py-2 pr-3">{h.note || "—"}</td>
                </tr>
              ))}
            </Table>
            {o.auditedOn ? <p className="text-sm">{t("collegeOffice.yearAuditedLine", { name: o.auditorName ?? "", date: day(o.auditedOn, locale) })}</p> : null}
            {paper}
          </CardBody>
        </Card>
      )}
    </div>
  );
}
