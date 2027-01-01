import type { Metadata } from "next";
import Link from "next/link";
import { BankIcon } from "@phosphor-icons/react/ssr";
import { isCollegeKind } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf } from "@/lib/modules";
import { universityDues } from "@/lib/university-dues";
import { getLocale, getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { Hidden, NotCollege, Table, day, money } from "@/components/college-office/parts";
import { universityPaymentAction, universityVoidAction } from "../actions";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeOffice.navUniversity") };
}

/**
 * MONEY COLLECTED FOR THE UNIVERSITY (EXTRA-M16): for one academic year, what was asked and collected under each head of
 * the university's, what was paid on and what is left, and every payment noted with its day and reference. The college
 * pays from its own bank and notes it here; no money moves (decision 0003).
 */
export default async function UniversityPage({ searchParams }: { searchParams: Promise<{ year?: string; undo?: string }> }) {
  const ctx = await requireRole("ACCOUNTS", "ADMIN", "PRINCIPAL");
  const [t, locale, kind] = await Promise.all([getT(), getLocale(), institutionKindOf(ctx.schoolId)]);
  if (!isCollegeKind(kind ?? "SCHOOL")) return <NotCollege t={t} />;
  const sp = await searchParams;
  const now = await universityDues(ctx);
  const o = sp.year && sp.year !== now.year?.id && now.years.some((y) => y.id === sp.year) ? await universityDues(ctx, sp.year) : now;
  const back = `/accounts/university${o.year ? `?year=${o.year.id}` : ""}`;
  const wrong = o.canNote ? (o.notes.find((n) => n.id === sp.undo && !n.voided) ?? null) : null;
  return (
    <div className="space-y-6">
      <PageHeader title={t("collegeOffice.navUniversity")} description={t("collegeOffice.universityIntro")} />
      {o.years.length > 1 ? (
        <form className="flex flex-wrap items-end gap-3">
          <SelectField name="year" label={t("collegeOffice.sheetYear")} defaultValue={o.year?.id}>
            {o.years.map((y) => (
              <option key={y.id} value={y.id}>{y.name}</option>
            ))}
          </SelectField>
          <Button type="submit" variant="secondary">{t("collegeOffice.filter")}</Button>
        </form>
      ) : null}
      {o.heads.length === 0 ? (
        <EmptyState icon={<BankIcon weight="duotone" className="size-8" />} title={t("collegeOffice.universityNone")} description={t(ctx.role === "PRINCIPAL" ? "collegeOffice.universityNoneRead" : "collegeOffice.universityNoneBody")} action={ctx.role === "PRINCIPAL" ? <Button asChild size="sm" variant="secondary"><Link href="/accounts">{t("role.accounts")}</Link></Button> : <Button asChild size="sm"><Link href="/admin/fees/heads">{t("collegeOffice.universityHeadsOpen")}</Link></Button>} />
      ) : (
        <>
          <Card>
            <CardHeader icon={<BankIcon weight="duotone" className="size-5" />} title={t("collegeOffice.universityByHead", { year: o.year?.name ?? "" })} description={t("collegeOffice.universityCounts")} />
            <CardBody>
              <Table head={[t("collegeOffice.universityColHead"), t("collegeOffice.universityColAsked"), t("collegeOffice.colStudents"), t("collegeOffice.colCollected"), t("collegeOffice.universityColPaidOn"), t("collegeOffice.universityColLeft")]} testId="university-heads">
                {o.heads.map((h) => (
                  <tr key={h.headId}>
                    <td className="py-2 pr-3">{h.name}</td>
                    <td className="py-2 pr-3 tabular-nums">{h.students === 0 ? t("collegeOffice.universityNotAsked") : money(h.askedPaise, locale)}</td>
                    <td className="py-2 pr-3">{h.students === 0 ? "—" : t(h.students === 1 ? "collegeOffice.universityStudentsOne" : "collegeOffice.universityStudents", { n: h.students, paid: h.studentsPaid })}</td>
                    <td className="py-2 pr-3 tabular-nums">{money(h.collectedPaise, locale)}</td>
                    <td className="py-2 pr-3 tabular-nums">{money(h.paidOnPaise, locale)}</td>
                    <td className="py-2 pr-3 tabular-nums">{h.aheadPaise > 0 ? t("collegeOffice.universityAhead", { amount: money(h.aheadPaise, locale) }) : money(h.leftPaise, locale)}</td>
                  </tr>
                ))}
              </Table>
            </CardBody>
          </Card>
          {o.canNote ? (
            <Card>
              <CardHeader title={t("collegeOffice.universityNoteTitle")} description={t("collegeOffice.universityNoteIntro")} />
              <CardBody>
                <ActionForm action={universityPaymentAction} className="grid gap-3 sm:grid-cols-3">
                  <Hidden fields={{ back, academicYearId: o.year!.id }} />
                  <SelectField name="headId" required label={t("collegeOffice.universityColHead")}>
                    {o.heads.map((h) => (
                      <option key={h.headId} value={h.headId}>{h.name}</option>
                    ))}
                  </SelectField>
                  <TextField name="amount" required inputMode="decimal" label={t("collegeOffice.universityAmount")} />
                  <TextField name="students" type="number" min={1} label={t("collegeOffice.universityForStudents")} hint={t("collegeOffice.universityForStudentsHint")} />
                  <DateField name="paidOn" required label={t("collegeOffice.universityPaidOn")} />
                  <TextField name="reference" required maxLength={80} label={t("collegeOffice.depositReference")} />
                  <TextField name="note" maxLength={300} label={t("collegeOffice.universityNote")} hint={t("collegeOffice.universityNoteHint")} />
                  <div className="sm:col-span-3">
                    <Button type="submit">{t("collegeOffice.universityNoteSave")}</Button>
                  </div>
                </ActionForm>
              </CardBody>
            </Card>
          ) : ctx.role === "ADMIN" ? (
            <p className="text-sm text-fg-muted">{t("collegeOffice.refuseUniversityAccounts")}</p>
          ) : null}
          {wrong ? (
            <Card>
              <CardHeader title={t("collegeOffice.universityVoidTitle")} description={t("collegeOffice.universityVoidIntro", { amount: money(wrong.amountPaise, locale), head: wrong.headName, date: day(wrong.paidOn, locale), reference: wrong.reference })} />
              <CardBody>
                <ActionForm key={wrong.id} action={universityVoidAction} className="flex flex-wrap items-end gap-3">
                  <Hidden fields={{ back, remittanceId: wrong.id }} />
                  <TextField name="reason" required minLength={3} maxLength={300} label={t("collegeOffice.colReason")} />
                  <Button type="submit">{t("collegeOffice.universityVoidDo")}</Button>
                  <Button asChild variant="ghost"><Link href={back}>{t("common.cancel")}</Link></Button>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title={t("collegeOffice.universityNotes", { year: o.year?.name ?? "" })} />
            <CardBody>
              {o.notes.length === 0 ? (
                <p className="text-sm text-fg-muted">{t("collegeOffice.universityNotesNone")}</p>
              ) : (
                <Table head={[t("collegeOffice.universityPaidOn"), t("collegeOffice.universityColHead"), t("collegeOffice.depositColAmount"), t("collegeOffice.colStudents"), t("collegeOffice.depositReference"), t("collegeOffice.universityNote")]} testId="university-notes">
                  {o.notes.map((n) => (
                    <tr key={n.id} className={n.voided ? "text-fg-muted" : undefined}>
                      <td className="py-2 pr-3 whitespace-nowrap">{day(n.paidOn, locale)}</td>
                      <td className="py-2 pr-3">{n.headName}</td>
                      <td className="py-2 pr-3 tabular-nums">{n.voided ? <s>{money(n.amountPaise, locale)}</s> : money(n.amountPaise, locale)}</td>
                      <td className="py-2 pr-3 tabular-nums">{n.students ?? "—"}</td>
                      <td className="py-2 pr-3">{n.reference}</td>
                      <td className="py-2 pr-3">
                        {n.note ? <span className="block">{n.note}</span> : null}
                        {n.voided ? <span className="block text-xs">{t("collegeOffice.universityVoided", { reason: n.voidReason ?? "" })}</span> : null}
                        {!n.voided && o.canNote ? (
                          <Link className="inline-flex min-h-11 items-center text-accent-strong hover:underline" href={`${back}&undo=${n.id}`}>
                            {t("collegeOffice.universityVoidDo")}
                          </Link>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );
}
