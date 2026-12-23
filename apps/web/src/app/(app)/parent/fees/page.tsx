import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftIcon, CalendarBlankIcon, ListChecksIcon, ReceiptIcon, WalletIcon, WarningIcon } from "@phosphor-icons/react/ssr";
import { isCollegeKind } from "@edulink/contracts";
import { requireParent, AccessError } from "@/lib/tenancy";
import { db } from "@/lib/db";
import { familyFees, type FamilyFees } from "@/lib/fees-payments";
import { familyPlans, paymentCalendar, type FamilyCalendar, type FamilyPlans } from "@/lib/fees-family";
import { formatDateKey } from "@/lib/dates";
import { formatPaise } from "@edulink/i18n";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { PageHeader } from "@/components/ui/page-header";
import { ChildSwitcher } from "../child-switcher";
import { getLocale, getT } from "@/lib/i18n/server";
import { PayChooser } from "./pay-chooser";
import { PlanChooser } from "./plan-chooser";
// R-61 Q2 (10 Oct 2026): the outcome of the office's settlement on leaving.
import { LeavingOutcomeCard } from "./leaving-outcome";
import { familyLeavingOutcome } from "@/lib/leaving-settlement";
import { PaymentList } from "./payment-list";
import { FEE_CALENDAR_KIND_KEY, FEE_CALENDAR_STATUS_KEY, FEE_DEMAND_STATUS_KEY, calendarTone, demandTone } from "./labels";
import { TableScroll } from "@/components/ui/table-scroll";
// Vidura pass 2 (17 Oct 2026): "Explain this to me" beside each fee demand.
import { ExplainThis } from "@/components/assistant/explain-this";
import { FeeCredits } from "@/components/fee-credits";
import { FeeInstalments } from "@/components/fee-instalments";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("fees.parentTitle") };
}

/**
 * The family's fees page: what the school asked for this year, what has
 * arrived, and how to pay the rest.
 *
 * THE MONEY GOES TO THE SCHOOL. The payee note under the chooser says so on
 * every render, whatever the options: a parent paying from here is paying
 * the school's own gateway account or the school's own UPI id, and Shalaghar
 * neither receives nor holds it. See docs/decisions/0003.
 */
export default async function ParentFeesPage({ searchParams }: { searchParams: Promise<{ child?: string; childId?: string; checkout?: string }> }) {
  const session = await requireParent();
  const t = await getT();
  const locale = await getLocale();
  const { child: childParam, childId: childIdParam, checkout: checkoutParam } = await searchParams;
  // `?checkout=<paymentId>`: an online order the phone app started, to be
  // finished here in the gateway's own checkout. Just a payment id; the page
  // asks the server whether it is really this parent's and still open.
  const resumePaymentId = checkoutParam && /^[A-Za-z0-9_-]{8,64}$/.test(checkoutParam) ? checkoutParam : null;
  const requested = childParam ?? childIdParam;

  let fees: FamilyFees;
  let refused: string | null = null;
  try {
    fees = await familyFees(session, requested);
  } catch (error) {
    if (!(error instanceof AccessError)) throw error;
    if (error.key === "consent.refuseNotGranted") {
      // An adult who keeps their fees to themself is named, and the other children stay within reach.
      const all = await familyFees(session);
      fees = { ...all, child: null, notShared: all.notShared?.filter((c) => c.studentMembershipId === requested) };
    } else {
      refused = t(error.key, error.vars);
      fees = { children: [], child: null };
    }
  }
  const { children, child } = fees;
  const notShared = fees.notShared ?? [];
  const place = child ? await db.school.findUnique({ where: { id: child.schoolId }, select: { timezone: true, kind: true } }) : null;
  const timezone = place?.timezone ?? "UTC";
  const college = isCollegeKind(place?.kind ?? "SCHOOL");
  // The plans the office opened to families, and the year's dates — read beside the ledger, never from it.
  let plans: FamilyPlans | null = null;
  let calendar: FamilyCalendar | null = null;
  if (child) {
    [plans, calendar] = await Promise.all([familyPlans(session, child.studentMembershipId).catch(() => null), paymentCalendar(session, child.studentMembershipId).catch(() => null)]);
  }
  const leftChild = child ? children.find((c) => c.studentMembershipId === child.studentMembershipId)?.leftAt ?? null : null;
  const leaving = child && leftChild ? await familyLeavingOutcome(session, child.studentMembershipId).catch(() => null) : null;

  const dueDate = (key: string) => formatDateKey(key, { day: "numeric", month: "short", year: "numeric" }, locale);
  const money = (paise: number) => formatPaise(paise, locale);
  const payable = child ? child.demands.filter((d) => (d.status === "OPEN" || d.status === "PART") && d.outstandingPaise > 0) : [];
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
      <Link href="/parent" className="inline-flex items-center gap-1.5 text-sm font-medium text-fg-muted hover:text-fg">
        <ArrowLeftIcon weight="bold" className="size-4" />
        {t("parent.overview")}
      </Link>

      {(child ? children.length > 1 : notShared.length > 0 && children.length > 0) && <ChildSwitcher pupils={children} selectedId={child?.studentMembershipId ?? ""} basePath="/parent/fees" />}

      {child && notShared.map((c) => <p key={c.studentMembershipId} className="text-sm text-fg-muted">{t("familyGaps.notSharedBody", { name: c.name })}</p>)}

      <PageHeader
        title={t("fees.parentTitle")}
        description={child ? [child.name, child.schoolName, child.year?.name].filter(Boolean).join(" · ") : t("fees.parentIntro")}
      />

      {refused && (
        <Card>
          <CardBody className="flex items-center gap-2 text-sm text-danger">
            <WarningIcon weight="fill" className="size-4 shrink-0" />
            {refused}
          </CardBody>
        </Card>
      )}

      {!child ? (
        !refused &&
        (notShared.length > 0 ? (
          notShared.map((c) => <EmptyState key={c.studentMembershipId} icon={<ReceiptIcon weight="duotone" className="size-8" />} title={t("familyGaps.notSharedTitle")} description={t("familyGaps.notSharedBody", { name: c.name })} />)
        ) : (
          <EmptyState icon={<ReceiptIcon weight="duotone" className="size-8" />} title={t("fees.parentNoChild")} />
        ))
      ) : (
        <>
          {!child.year && (
            <Card>
              <CardBody className="text-sm text-fg-muted">{t(college ? "fees.parentNoYearCollege" : "fees.parentNoYear")}</CardBody>
            </Card>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <StatTile label={t("fees.parentOutstanding")} value={money(child.totals.outstandingPaise)} tone={child.totals.outstandingPaise > 0 ? "warn" : "ok"} icon={<WalletIcon weight="duotone" className="size-5" />} />
            <StatTile label={t("fees.parentOverdue")} value={money(child.totals.overduePaise)} tone={child.totals.overduePaise > 0 ? "danger" : "neutral"} />
            <StatTile label={t("fees.parentPaidSoFar")} value={money(child.totals.paidPaise)} tone="neutral" />
          </div>

          {leaving && <LeavingOutcomeCard outcome={leaving} college={college} />}

          {plans && child.year && !plans.current && (
            <Card>
              <CardHeader icon={<ListChecksIcon weight="duotone" className="size-5" />} title={t("fees.plansTitle")} />
              <CardBody>
                <PlanChooser plans={plans} childName={child.name} />
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader icon={<ReceiptIcon weight="duotone" className="size-5" />} title={t("fees.pupilDemandsTitle")} description={child.year?.name} />
            <CardBody className="p-0">
              {child.demands.length === 0 ? (
                <div className="px-5 py-6">
                  <EmptyState className="border-0 bg-transparent py-6" title={t("fees.parentNothingDue")} />
                </div>
              ) : (
                <>
                <FeeInstalments
                  className="px-5"
                  items={child.demands.map((d) => ({
                    id: d.id,
                    label: (
                      <>
                        {d.label}
                        <FeeCredits t={t} locale={locale} credits={d.credits} askedPaise={d.netPaise} paidPaise={d.paidPaise} />
                        <ExplainThis className="flex" about={{ kind: "FEE_DEMAND", id: d.id, childId: child.studentMembershipId }} label={d.label} />
                      </>
                    ),
                    status: status(d),
                    overdue: d.overdue,
                    owedLabel: t("fees.duesColOutstanding"),
                    owed: owed(d),
                    figures: [
                      { label: t("fees.structureDueDate"), value: dueDate(d.dueDateKey) },
                      { label: t("fees.lineGross"), value: money(d.grossPaise) },
                      { label: t("fees.lineConcession"), value: d.concessionPaise > 0 ? `−${money(d.concessionPaise)}` : "—" },
                      { label: t("fees.lineNet"), value: money(d.netPaise) },
                      { label: t("fees.duesColPaid"), value: money(d.paidPaise) },
                    ],
                  }))}
                />
                <TableScroll className="hidden sm:block">
                  <table className="w-full text-sm" data-testid="fees-demands">
                    <thead>
                      <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-fg-muted">
                        <th className="px-5 py-2.5 font-medium">{t("fees.structureInstalmentLabel")}</th>
                        <th className="px-3 py-2.5 font-medium">{t("fees.structureDueDate")}</th>
                        <th className="px-3 py-2.5 text-right font-medium">{t("fees.lineGross")}</th>
                        <th className="px-3 py-2.5 text-right font-medium">{t("fees.lineConcession")}</th>
                        <th className="px-3 py-2.5 text-right font-medium">{t("fees.lineNet")}</th>
                        <th className="px-3 py-2.5 text-right font-medium">{t("fees.duesColPaid")}</th>
                        <th className="px-3 py-2.5 text-right font-medium">{t("fees.duesColOutstanding")}</th>
                        <th className="px-5 py-2.5 font-medium">{t("fees.parentColStatus")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {child.demands.map((d) => (
                        <tr key={d.id} className={d.overdue ? "bg-danger-soft/40" : undefined} data-testid="fees-demand" data-demand-id={d.id} data-status={d.status}>
                          <td className="px-5 py-2.5 font-medium text-fg">
                            {d.label}
                            <FeeCredits t={t} locale={locale} credits={d.credits} askedPaise={d.netPaise} paidPaise={d.paidPaise} />
                            <ExplainThis className="flex" about={{ kind: "FEE_DEMAND", id: d.id, childId: child.studentMembershipId }} label={d.label} />
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-fg-muted">{dueDate(d.dueDateKey)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-fg-muted">{money(d.grossPaise)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-fg-muted">{d.concessionPaise > 0 ? `−${money(d.concessionPaise)}` : "—"}</td>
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

          {calendar && child.year && (
            <Card>
              <CardHeader icon={<CalendarBlankIcon weight="duotone" className="size-5" />} title={t("fees.calendarTitle")} description={t("fees.calendarIntro")} />
              <CardBody className="p-0">
                {calendar.rows.length === 0 ? (
                  <div className="px-5 py-6">
                    <EmptyState className="border-0 bg-transparent py-6" title={t("fees.calendarEmpty", { name: child.name })} />
                  </div>
                ) : (
                  <ol className="divide-y divide-border" data-testid="fees-calendar">
                    {calendar.rows.map((row, index) => (
                      <li key={`${row.kind}-${row.demandId ?? row.title}-${row.date}-${index}`} className={`flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 ${row.date === calendar!.todayKey ? "bg-accent-soft/40" : ""}`} data-kind={row.kind} data-status={row.status}>
                        <span className="flex min-w-0 items-center gap-3">
                          <span className="w-28 shrink-0 text-sm tabular-nums text-fg-muted">{dueDate(row.date)}</span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-fg">{row.title}</span>
                            <span className="block text-xs text-fg-muted">{FEE_CALENDAR_KIND_KEY[row.kind] ? t(FEE_CALENDAR_KIND_KEY[row.kind]!) : row.kind}</span>
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="text-sm font-semibold tabular-nums text-fg">{money(row.amount)}</span>
                          <Badge tone={calendarTone(row.status)} size="sm">
                            {FEE_CALENDAR_STATUS_KEY[row.status] ? t(FEE_CALENDAR_STATUS_KEY[row.status]!) : row.status}
                          </Badge>
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
                {calendar.rows.length > 0 && (
                  <p className="border-t border-border px-5 py-3 text-sm text-fg" data-testid="fees-calendar-total">
                    {t("fees.calendarTotal", { amount: money(calendar.totalPaise) })}
                  </p>
                )}
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader icon={<WalletIcon weight="duotone" className="size-5" />} title={t("fees.parentPickTitle")} />
            <CardBody className="space-y-4">
              {payable.length === 0 ? (
                <p className="py-4 text-center text-sm text-fg-muted">{t("fees.parentNothingDue")}</p>
              ) : (
                <PayChooser
                  college={college}
                  studentMembershipId={child.studentMembershipId}
                  demands={payable.map((d) => ({ id: d.id, label: d.label, dueDateKey: d.dueDateKey, outstandingPaise: d.outstandingPaise, overdue: d.overdue }))}
                  options={child.options}
                  resumePaymentId={resumePaymentId}
                />
              )}
              <p className="text-xs leading-relaxed text-fg-subtle" data-testid="fees-payee-note">
                {t(college ? "fees.parentPayeeNoteCollege" : "fees.parentPayeeNote", { school: child.schoolName })}
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader icon={<ReceiptIcon weight="duotone" className="size-5" />} title={t("fees.parentHistory")} />
            <CardBody className="p-0">
              <PaymentList payments={child.payments} timezone={timezone} locale={locale} t={t} />
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );
}
