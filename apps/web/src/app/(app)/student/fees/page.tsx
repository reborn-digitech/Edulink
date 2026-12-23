import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon, HandIcon, ReceiptIcon, WalletIcon } from "@phosphor-icons/react/ssr";
import { requireRole } from "@/lib/tenancy";
import { db } from "@/lib/db";
import { pupilFees } from "@/lib/fees-family";
import { formatDateKey } from "@/lib/dates";
import { formatPaise } from "@edulink/i18n";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { getLocale, getT } from "@/lib/i18n/server";
import { FEE_DEMAND_STATUS_KEY, demandTone } from "../../parent/fees/labels";
import { PayChooser } from "../../parent/fees/pay-chooser";
import { PaymentList } from "../../parent/fees/payment-list";
import { TableScroll } from "@/components/ui/table-scroll";
import { FeeCredits } from "@/components/fee-credits";
import { FeeInstalments } from "@/components/fee-instalments";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("meta.pupilFees") };
}

/**
 * A student's own fees, as far as own-fees.ts lets them see. For a pupil: dues,
 * what is paid and the next due date, with NO WAY TO PAY, by design, and the
 * page says so in one sentence. A college student of 18 pays here, straight to
 * the college as a guardian does, and reads their payments. See docs/decisions/0003.
 */
export default async function StudentFeesPage({ searchParams }: { searchParams?: Promise<{ checkout?: string }> } = {}) {
  const ctx = await requireRole("STUDENT");
  const t = await getT();
  const locale = await getLocale();
  const view = await pupilFees(ctx);
  const dueDate = (key: string) => formatDateKey(key, { day: "numeric", month: "short", year: "numeric" }, locale);
  const money = (paise: number) => formatPaise(paise, locale);
  const pay = view.pay;
  // `?checkout=<paymentId>`: an online order the phone app started, finished here in the gateway's own checkout, as on a guardian's page.
  const checkout = (await searchParams)?.checkout;
  const resumePaymentId = checkout && /^[A-Za-z0-9_-]{8,64}$/.test(checkout) ? checkout : null;
  const timezone = pay ? ((await db.school.findUnique({ where: { id: ctx.schoolId }, select: { timezone: true } }))?.timezone ?? "UTC") : "UTC";
  const payable = view.demands.filter((d) => (d.status === "OPEN" || d.status === "PART") && d.outstandingPaise > 0);
  const status = (d: { status: string; overdue: boolean }) => (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={demandTone(d.status, d.overdue)} size="sm">
        {FEE_DEMAND_STATUS_KEY[d.status] ? t(FEE_DEMAND_STATUS_KEY[d.status]!) : d.status}
      </Badge>
      {d.overdue && (
        <Badge tone="danger" size="sm" dot>
          {t("fees.overdue")}
        </Badge>
      )}
    </span>
  );
  const owed = (d: { outstandingPaise: number; awaitedPaise?: number }) => (
    <>
      {money(d.outstandingPaise)}
      {d.awaitedPaise ? <span className="block text-xs font-normal text-fg-muted">{t("fees.scholarshipAwaited", { amount: money(d.awaitedPaise) })}</span> : null}
    </>
  );

  return (
    <div className="space-y-5">
      <Link href="/student" className="inline-flex items-center gap-1.5 text-sm font-medium text-fg-muted hover:text-fg">
        <ArrowLeftIcon weight="bold" className="size-4" />
        {t("nav.today")}
      </Link>

      <PageHeader title={t("fees.myFeesTitle")} description={[view.schoolName, view.year?.name].filter(Boolean).join(" · ") || t("fees.pupilIntro")} />

      {!view.allowed ? (
        <EmptyState
          icon={<ReceiptIcon weight="duotone" className="size-8" />}
          title={t("fees.myFeesTitle")}
          description={view.reason === "UNDER_AGE" ? t(view.college ? "fees.pupilNotAllowedAgeCollege" : "fees.pupilNotAllowedAge", { age: view.fromAge ?? 0 }) : view.reason === "NO_BIRTHDATE" ? t(view.college ? "fees.ownNoBirthdate" : "fees.pupilNotAllowedBirthdate") : t("fees.pupilNotAllowedOff")}
        />
      ) : (
        <>
          {!pay && (
            <Card>
              <CardBody className="flex items-start gap-3 text-sm text-fg" data-testid="fees-pupil-note">
                <HandIcon weight="duotone" className="mt-0.5 size-5 shrink-0 text-accent" />
                <p>{t("fees.pupilAskGrownUp")}</p>
              </CardBody>
            </Card>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <StatTile label={t("fees.parentOutstanding")} value={money(view.totals.outstandingPaise)} tone={view.totals.outstandingPaise > 0 ? "warn" : "ok"} icon={<WalletIcon weight="duotone" className="size-5" />} />
            <StatTile label={t("fees.parentOverdue")} value={money(view.totals.overduePaise)} tone={view.totals.overduePaise > 0 ? "danger" : "neutral"} />
            <StatTile label={t("fees.pupilNextDue")} value={view.nextDue ? dueDate(view.nextDue.dueDateKey) : "—"} hint={view.nextDue ? `${view.nextDue.label} · ${money(view.nextDue.amountPaise)}` : t("fees.pupilNothingDue")} tone="neutral" />
          </div>

          <Card>
            <CardHeader icon={<ReceiptIcon weight="duotone" className="size-5" />} title={t("fees.pupilDemandsTitle")} description={view.year?.name} />
            <CardBody className="p-0">
              {view.demands.length === 0 ? (
                <div className="px-5 py-6">
                  <EmptyState className="border-0 bg-transparent py-6" title={t("fees.pupilNothingDue")} />
                </div>
              ) : (
                <>
                <FeeInstalments
                  className="px-5"
                  items={view.demands.map((d) => ({
                    id: d.id,
                    label: (
                      <>
                        {d.label}
                        <FeeCredits t={t} locale={locale} credits={d.credits} askedPaise={d.netPaise} paidPaise={d.paidPaise} />
                      </>
                    ),
                    status: status(d),
                    overdue: d.overdue,
                    owedLabel: t("fees.duesColOutstanding"),
                    owed: owed(d),
                    figures: [
                      { label: t("fees.structureDueDate"), value: dueDate(d.dueDateKey) },
                      { label: t("fees.lineNet"), value: money(d.netPaise) },
                      { label: t("fees.duesColPaid"), value: money(d.paidPaise) },
                    ],
                  }))}
                />
                <TableScroll className="hidden sm:block">
                  <table className="w-full text-sm" data-testid="fees-pupil-demands">
                    <thead>
                      <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-fg-muted">
                        <th className="px-5 py-2.5 font-medium">{t("fees.structureInstalmentLabel")}</th>
                        <th className="px-3 py-2.5 font-medium">{t("fees.structureDueDate")}</th>
                        <th className="px-3 py-2.5 text-right font-medium">{t("fees.lineNet")}</th>
                        <th className="px-3 py-2.5 text-right font-medium">{t("fees.duesColPaid")}</th>
                        <th className="px-3 py-2.5 text-right font-medium">{t("fees.duesColOutstanding")}</th>
                        <th className="px-5 py-2.5 font-medium">{t("fees.parentColStatus")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {view.demands.map((d) => (
                        <tr key={d.id} className={d.overdue ? "bg-danger-soft/40" : undefined}>
                          <td className="px-5 py-2.5 font-medium text-fg">
                            {d.label}
                            <FeeCredits t={t} locale={locale} credits={d.credits} askedPaise={d.netPaise} paidPaise={d.paidPaise} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-fg-muted">{dueDate(d.dueDateKey)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-fg">{money(d.netPaise)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-fg">{money(d.paidPaise)}</td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-fg">
                            {owed(d)}
                          </td>
                          <td className="whitespace-nowrap px-5 py-2.5">
                            {status(d)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableScroll>
                </>
              )}
            </CardBody>
          </Card>

          {pay && (
            <>
              <Card>
                <CardHeader icon={<WalletIcon weight="duotone" className="size-5" />} title={t("fees.parentPickTitle")} />
                <CardBody className="space-y-4">
                  {payable.length === 0 ? (
                    <p className="py-4 text-center text-sm text-fg-muted">{t("fees.parentNothingDue")}</p>
                  ) : (
                    <PayChooser college={view.college} studentMembershipId={pay.studentMembershipId} demands={payable.map((d) => ({ id: d.id, label: d.label, dueDateKey: d.dueDateKey, outstandingPaise: d.outstandingPaise, overdue: d.overdue }))} options={pay.options} resumePaymentId={resumePaymentId} />
                  )}
                  <p className="text-xs leading-relaxed text-fg-subtle" data-testid="fees-payee-note">
                    {t(view.college ? "fees.parentPayeeNoteCollege" : "fees.parentPayeeNote", { school: view.schoolName })}
                  </p>
                </CardBody>
              </Card>

              <Card>
                <CardHeader icon={<ReceiptIcon weight="duotone" className="size-5" />} title={t("fees.parentHistory")} />
                <CardBody className="p-0">
                  <PaymentList payments={pay.payments} timezone={timezone} locale={locale} t={t} />
                </CardBody>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
