import type { Metadata } from "next";
import Link from "next/link";
import { FileCsvIcon, HandCoinsIcon } from "@phosphor-icons/react/ssr";
import { DEPOSIT_STATES, DEPOSIT_UNCLAIMED_DAYS, isCollegeKind, type DepositState } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf } from "@/lib/modules";
import { depositsList } from "@/lib/deposits";
import { getLocale, getT } from "@/lib/i18n/server";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { Hidden, NotCollege, Table, day, money } from "@/components/college-office/parts";
import { depositReturnAction } from "../actions";
import { ActionForm } from "@/components/ui/action-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeOffice.navDeposits") };
}

/** How many students the page names; the sheet names them all. */
const SHOWN = 200;
const TO_RETURN: readonly DepositState[] = ["DUE", "UNCLAIMED"];
const STATE_KEY = (s: DepositState) => `collegeOffice.deposit${s}` as TranslationKey;

/**
 * REFUNDABLE DEPOSITS (EXTRA-M15): each year's deposits by where they stand,
 * the students behind any one figure, and the return of a leaver's deposit
 * recorded with its day and reference whenever the bank has paid it. The page
 * opens on what is still to be given back. No money moves here (decision 0003).
 */
export default async function DepositsPage({ searchParams }: { searchParams: Promise<{ year?: string; state?: string; correct?: string }> }) {
  const ctx = await requireRole("ACCOUNTS", "ADMIN", "PRINCIPAL");
  const [t, locale, kind] = await Promise.all([getT(), getLocale(), institutionKindOf(ctx.schoolId)]);
  if (!isCollegeKind(kind ?? "SCHOOL")) return <NotCollege t={t} />;
  const sp = await searchParams;
  const { items, years } = await depositsList(ctx);
  const year = years.some((y) => y.year === sp.year) ? sp.year! : "";
  const state = DEPOSIT_STATES.find((s) => s === sp.state) ?? null;
  const listed = items.filter((r) => (!year || r.year === year) && (state === "KEPT" ? r.keptPaise > 0 : state ? r.state === state : TO_RETURN.includes(r.state)));
  const writes = ctx.role !== "PRINCIPAL";
  const wrong = writes ? (items.find((r) => r.studentMembershipId === sp.correct && r.state === "RETURNED") ?? null) : null;
  const waiting = items.filter((r) => TO_RETURN.includes(r.state));
  const query = new URLSearchParams({ ...(year ? { year } : {}), ...(state ? { state } : {}) }).toString();
  const back = `/accounts/deposits${query ? `?${query}` : ""}`;
  const who = (r: { name: string; studentCode: string | null; year: string; amountPaise: number }) => `${r.name}${r.studentCode ? ` (${r.studentCode})` : ""} · ${r.year} · ${money(r.amountPaise, locale)}`;
  return (
    <div className="space-y-6">
      <PageHeader title={t("collegeOffice.navDeposits")} description={t("collegeOffice.depositsIntro", { days: DEPOSIT_UNCLAIMED_DAYS })} />
      {items.length === 0 ? (
        <EmptyState icon={<HandCoinsIcon weight="duotone" className="size-8" />} title={t("collegeOffice.depositsNone")} description={t("collegeOffice.depositsNoneBody")} action={<Button asChild size="sm" variant="secondary"><Link href="/accounts/structures">{t("collegeOffice.navStructures")}</Link></Button>} />
      ) : (
        <>
          <Card>
            <CardHeader
              title={t("collegeOffice.depositsByYear")}
              action={
                <Button asChild variant="secondary" size="sm">
                  <a href="/accounts/export/deposits" download>
                    <FileCsvIcon weight="duotone" className="size-5" />
                    {t("collegeOffice.report_deposits")}
                  </a>
                </Button>
              }
            />
            <CardBody>
              <Table head={[t("collegeOffice.sheetYear"), t("collegeOffice.colPaid"), ...DEPOSIT_STATES.map((s) => t(STATE_KEY(s)))]} testId="deposits-by-year">
                {years.map((y) => (
                  <tr key={y.year}>
                    <td className="py-2 pr-3">{y.year}</td>
                    <td className="py-2 pr-3 tabular-nums">{money(y.paidPaise, locale)}</td>
                    {DEPOSIT_STATES.map((s) => (
                      <td key={s} className="py-2 pr-3 tabular-nums">
                        <Link className="text-accent-strong hover:underline" href={`/accounts/deposits?year=${y.year}&state=${s}`}>
                          {money(y[s], locale)}
                        </Link>
                      </td>
                    ))}
                  </tr>
                ))}
              </Table>
            </CardBody>
          </Card>
          {writes && (waiting.length > 0 || wrong) ? (
            <Card>
              <CardHeader title={t(wrong ? "collegeOffice.depositCorrectTitle" : "collegeOffice.depositRecordTitle")} description={t("collegeOffice.depositRecordIntro")} />
              <CardBody>
                <ActionForm key={wrong?.studentMembershipId ?? "new"} action={depositReturnAction} className="grid gap-3 sm:grid-cols-3">
                  <Hidden fields={{ back, correct: wrong ? "1" : undefined }} />
                  <SelectField name="studentMembershipId" required label={t("collegeOffice.colName")} defaultValue={wrong?.studentMembershipId ?? ""}>
                    {wrong ? (
                      <option value={wrong.studentMembershipId}>{who(wrong)}</option>
                    ) : (
                      <>
                        <option value="" disabled>
                          {t("collegeOffice.pickStudent")}
                        </option>
                        {waiting.map((r) => (
                          <option key={r.studentMembershipId} value={r.studentMembershipId}>
                            {who(r)}
                          </option>
                        ))}
                      </>
                    )}
                  </SelectField>
                  <DateField name="paidOn" required label={t("collegeOffice.depositPaidOn")} defaultValue={wrong?.returnedOnKey ?? undefined} />
                  <TextField name="reference" required maxLength={80} label={t("collegeOffice.depositReference")} defaultValue={wrong?.reference ?? undefined} />
                  <div className="sm:col-span-3">
                    <Button type="submit">{t("collegeOffice.depositRecord")}</Button>
                  </div>
                </ActionForm>
              </CardBody>
            </Card>
          ) : null}
          <Card>
            <CardHeader title={[state ? t(STATE_KEY(state)) : t("collegeOffice.depositsToReturn"), year].filter(Boolean).join(" · ")} description={listed.length > SHOWN ? t("collegeOffice.depositsShown", { shown: SHOWN, total: listed.length }) : undefined} />
            <CardBody>
              {listed.length === 0 ? (
                <p className="text-sm text-fg-muted">{t("collegeOffice.depositsNobody")}</p>
              ) : (
                <Table head={[t("collegeOffice.colName"), t("collegeOffice.sheetYear"), t("collegeOffice.depositColStands"), t("collegeOffice.depositColAmount"), t("collegeOffice.leftOn"), t("collegeOffice.depositPaidOn"), t("collegeOffice.depositReference")]} testId="deposits-list">
                  {listed.slice(0, SHOWN).map((r) => (
                    <tr key={r.studentMembershipId}>
                      <td className="py-2 pr-3">
                        {r.name}
                        {r.studentCode ? <span className="block text-xs text-fg-muted">{r.studentCode}</span> : null}
                      </td>
                      <td className="py-2 pr-3">{r.year}</td>
                      <td className="py-2 pr-3">
                        {t(STATE_KEY(r.state))}
                        {r.keptPaise > 0 && state !== "KEPT" ? <span className="block text-xs text-fg-muted">{t("collegeOffice.depositKeptLine", { amount: money(r.keptPaise, locale) })}</span> : null}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{money(state === "KEPT" ? r.keptPaise : r.amountPaise, locale)}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{r.leftOnKey ? day(r.leftOnKey, locale) : "—"}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{r.returnedOnKey ? day(r.returnedOnKey, locale) : "—"}</td>
                      <td className="py-2 pr-3">
                        {r.reference ?? "—"}
                        {writes && r.state === "RETURNED" ? (
                          <Link className="ml-2 inline-flex min-h-11 items-center text-accent-strong hover:underline" href={`/accounts/deposits?${new URLSearchParams({ ...(year ? { year } : {}), state: "RETURNED", correct: r.studentMembershipId }).toString()}`}>
                            {t("collegeOffice.depositCorrect")}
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
