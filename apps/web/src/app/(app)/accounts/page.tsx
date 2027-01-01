import type { Metadata } from "next";
import Link from "next/link";
import { ArrowCounterClockwiseIcon, BankIcon, ChartBarIcon, FileCsvIcon, FileTextIcon, HandCoinsIcon, ListChecksIcon, PercentIcon, ReceiptIcon, StackIcon, UsersThreeIcon } from "@phosphor-icons/react/ssr";
import { isCollegeKind } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { accountsOverview } from "@/lib/accounts";
import { refundsAwaiting } from "@/lib/college-admissions";
import { formatDate, safeTimeZone } from "@/lib/dates";
import { getLocale, getT } from "@/lib/i18n/server";
import { db } from "@/lib/db";
import type { TranslationKey } from "@/lib/i18n/dictionary";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { NotCollege, Table, money, day } from "@/components/college-office/parts";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("role.accounts") };
}

/**
 * THE ACCOUNTS HOME (4 October 2026; role ACCOUNTS, which hangs on no module;
 * the office and the principal read it too). This term's collection against
 * demand by programme, the defaulters, what the state still owes in
 * scholarships by age, income and expense, the concessions waiting for the
 * principal, and the way to every desk the accounts office keeps: fee
 * structures, concessions, scholarships, no-dues, the fee ledger, payroll,
 * purchases and the fixed-asset register, and the auditor's schedules as
 * sheets. No money moves here (decision 0003).
 */
export default async function AccountsPage() {
  const ctx = await requireRole("ACCOUNTS", "ADMIN", "PRINCIPAL");
  const [t, locale, kind] = await Promise.all([getT(), getLocale(), institutionKindOf(ctx.schoolId)]);
  if (!isCollegeKind(kind ?? "SCHOOL")) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("role.accounts")} />
        <NotCollege t={t} />
      </div>
    );
  }
  const [o, programmes, scholarshipsOn, payrollOn, inventoryOn, admissionsOn, school] = await Promise.all([
    accountsOverview(ctx),
    db.programme.findMany({ where: { schoolId: ctx.schoolId }, select: { id: true, code: true } }),
    isModuleOn(ctx.schoolId, "SCHOLARSHIPS"),
    isModuleOn(ctx.schoolId, "PAYROLL"),
    isModuleOn(ctx.schoolId, "INVENTORY"),
    isModuleOn(ctx.schoolId, "ADMISSIONS"),
    db.school.findUnique({ where: { id: ctx.schoolId }, select: { timezone: true } }),
  ]);
  // The cancelled seats whose refund the bank has not paid yet (R-60): the office's and the accounts desk's, not the head's.
  const awaiting = admissionsOn && ctx.role !== "PRINCIPAL" ? (await refundsAwaiting(ctx)).items : null;
  const zone = safeTimeZone(school?.timezone);
  const code = new Map(programmes.map((p) => [p.id, p.code]));
  const totals = o.collection.reduce((a, r) => ({ demand: a.demand + r.demandPaise, collected: a.collected + r.collectedPaise, outstanding: a.outstanding + r.outstandingPaise }), { demand: 0, collected: 0, outstanding: 0 });
  const receivable = o.receivableAgeing.reduce((a, r) => a + r.receivablePaise, 0);
  const links: { href: string; label: string; icon: React.ReactNode; show: boolean }[] = [
    { href: "/accounts/structures", label: t("collegeOffice.navStructures"), icon: <StackIcon weight="duotone" className="size-5" />, show: true },
    { href: "/accounts/concessions", label: t("collegeOffice.navConcessions"), icon: <PercentIcon weight="duotone" className="size-5" />, show: true },
    { href: "/accounts/scholarships", label: t("collegeOffice.navScholarships"), icon: <HandCoinsIcon weight="duotone" className="size-5" />, show: scholarshipsOn },
    { href: "/accounts/no-dues", label: t("collegeOffice.navNoDues"), icon: <ListChecksIcon weight="duotone" className="size-5" />, show: true },
    { href: "/accounts/students", label: t("collegeOffice.navStudents"), icon: <UsersThreeIcon weight="duotone" className="size-5" />, show: true },
    { href: "/accounts/deposits", label: t("collegeOffice.navDeposits"), icon: <HandCoinsIcon weight="duotone" className="size-5" />, show: true },
    { href: "/accounts/university", label: t("collegeOffice.navUniversity"), icon: <BankIcon weight="duotone" className="size-5" />, show: true },
    { href: "/accounts/year", label: t("collegeOffice.navYear"), icon: <ChartBarIcon weight="duotone" className="size-5" />, show: true },
    { href: "/accounts/fee-proposal", label: t("collegeOffice.navProposal"), icon: <FileTextIcon weight="duotone" className="size-5" />, show: true },
    { href: "/admin/fees", label: t("collegeOffice.navFeeLedger"), icon: <ReceiptIcon weight="duotone" className="size-5" />, show: true },
    { href: "/admin/payroll", label: t("collegeOffice.navPayroll"), icon: <BankIcon weight="duotone" className="size-5" />, show: payrollOn },
    { href: "/admin/inventory/purchases", label: t("collegeOffice.navPurchases"), icon: <ReceiptIcon weight="duotone" className="size-5" />, show: inventoryOn },
    { href: "/admin/inventory/assets", label: t("collegeOffice.navAssets"), icon: <ChartBarIcon weight="duotone" className="size-5" />, show: inventoryOn },
    { href: "#refunds-awaiting", label: t("risksWeb.refundsAwaitingLink", { n: awaiting?.length ?? 0 }), icon: <ArrowCounterClockwiseIcon weight="duotone" className="size-5" />, show: awaiting !== null },
  ];
  const reports = ["collection", "defaulters", "receivable", "income-expense", "finance-table", "deposits"] as const;
  return (
    <div className="space-y-6">
      <PageHeader title={t("role.accounts")} description={t("collegeOffice.accountsIntro", { year: o.year?.name ?? "—" })} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={t("collegeOffice.tileDemand")} value={money(totals.demand, locale)} />
        <StatTile label={t("collegeOffice.tileCollected")} value={money(totals.collected, locale)} tone="ok" />
        <StatTile label={t("collegeOffice.tileOutstanding")} value={money(totals.outstanding, locale)} tone={totals.outstanding > 0 ? "warn" : "neutral"} />
        <StatTile label={t("collegeOffice.tileReceivable")} value={money(receivable, locale)} tone="accent" hint={o.pendingConcessions > 0 ? t(o.pendingConcessions === 1 ? "collegeOffice.tilePendingConcessionsOne" : "collegeOffice.tilePendingConcessions", { n: o.pendingConcessions }) : undefined} />
      </div>
      {o.depositsInFees.demandedPaise > 0 ? <p className="text-sm text-fg-muted" data-testid="deposits-in-fees">{t("collegeOffice.depositsInFees", { demanded: money(o.depositsInFees.demandedPaise, locale), collected: money(o.depositsInFees.collectedPaise, locale) })}</p> : null}
      {o.universityInFees.demandedPaise > 0 ? <p className="text-sm text-fg-muted" data-testid="university-in-fees">{t("collegeOffice.universityInFees", { demanded: money(o.universityInFees.demandedPaise, locale), collected: money(o.universityInFees.collectedPaise, locale) })}</p> : null}
      <Card>
        <CardBody className="flex flex-wrap gap-2 pt-5">
          {links.filter((l) => l.show).map((l) => (
            <Button key={l.href} asChild variant="secondary" size="sm">
              <Link href={l.href}>
                {l.icon}
                {l.label}
              </Link>
            </Button>
          ))}
        </CardBody>
      </Card>
      {awaiting !== null ? (
        <Card id="refunds-awaiting" className="scroll-mt-20" data-testid="refunds-awaiting">
          <CardHeader icon={<ArrowCounterClockwiseIcon weight="duotone" className="size-5" />} title={t("riskDecisions.refundsAwaitingTitle")} description={t("risksWeb.refundsAwaitingIntro")} />
          <CardBody>
            {awaiting.length === 0 ? (
              <p className="text-sm text-fg-muted">{t("riskDecisions.refundsAwaitingNone")}</p>
            ) : (
              <Table head={[t("risksWeb.refundsColApplicant"), t("collegeOffice.colProgramme"), t("risksWeb.refundsColCancelled"), t("risksWeb.refundsColFee"), t("risksWeb.refundsColRefund"), t("risksWeb.refundsColPayBy")]}>
                {awaiting.map((r) => (
                  <tr key={r.applicationId}>
                    <td className="py-2 pr-3">
                      <Link className="inline-flex min-h-11 items-center text-accent-strong hover:underline" href={`/admin/college-admissions/${r.applicationId}`}>
                        {r.applicantName} · {r.number}
                      </Link>
                      {r.askStatus === "ASKED" ? <span className="block text-xs text-warn">{t("risksWeb.refundsAskWaiting")}</span> : null}
                    </td>
                    <td className="py-2 pr-3">{r.programmeName || "—"}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{r.cancelledAt ? formatDate(new Date(r.cancelledAt), zone) : "—"}</td>
                    <td className="py-2 pr-3 tabular-nums">{money(r.admissionFeePaise, locale)}</td>
                    <td className="py-2 pr-3 tabular-nums">{money(r.refundPaise, locale)}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {r.payByKey ? day(r.payByKey, locale) : "—"}
                      {r.overdue ? <span className="block text-xs font-medium text-danger">{t("risksWeb.refundsOverdue")}</span> : null}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </CardBody>
        </Card>
      ) : null}
      <Card>
        <CardHeader icon={<ChartBarIcon weight="duotone" className="size-5" />} title={t("collegeOffice.collectionTitle")} description={t("collegeOffice.collectionIntro")} />
        <CardBody>
          {o.collection.length === 0 ? (
            <EmptyState title={t("collegeOffice.collectionEmpty")} description={t("collegeOffice.collectionEmptyBody")} action={<Button asChild size="sm"><Link href="/accounts/structures">{t("collegeOffice.navStructures")}</Link></Button>} />
          ) : (
            <Table head={[t("collegeOffice.colProgramme"), t("collegeOffice.colTerm"), t("collegeOffice.colDemand"), t("collegeOffice.colCollected"), t("collegeOffice.colOutstanding")]} testId="accounts-collection">
              {o.collection.map((r, i) => (
                <tr key={i}>
                  <td className="py-2 pr-3">{r.programmeId ? (code.get(r.programmeId) ?? "—") : "—"}</td>
                  <td className="py-2 pr-3">{r.term}</td>
                  <td className="py-2 pr-3 tabular-nums">{money(r.demandPaise, locale)}</td>
                  <td className="py-2 pr-3 tabular-nums">{money(r.collectedPaise, locale)}</td>
                  <td className="py-2 pr-3 tabular-nums">{money(r.outstandingPaise, locale)}</td>
                </tr>
              ))}
            </Table>
          )}
        </CardBody>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={t("collegeOffice.defaultersTitle")} />
          <CardBody>
            {o.defaulters.length === 0 ? (
              <p className="text-sm text-fg-muted">{t("collegeOffice.defaultersNone")}</p>
            ) : (
              <Table head={[t("collegeOffice.colName"), t("collegeOffice.colOverdue"), t("collegeOffice.colOldestDue")]}>
                {o.defaulters.slice(0, 20).map((d) => (
                  <tr key={d.studentMembershipId}>
                    <td className="py-2 pr-3">
                      <Link className="text-accent-strong hover:underline" href={`/accounts/students?student=${d.studentMembershipId}`}>
                        {d.name}
                      </Link>
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{money(d.overduePaise, locale)}</td>
                    <td className="py-2 pr-3">{day(d.oldestDueKey, locale)}</td>
                  </tr>
                ))}
              </Table>
            )}
            {(o.defaultersTotal ?? 0) > 20 ? <p className="mt-2 text-sm text-fg-muted">{t("collegeOffice.defaultersShown", { shown: 20, total: o.defaultersTotal ?? 0 })}</p> : null}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("collegeOffice.ageingTitle")} description={t("collegeOffice.ageingIntro")} />
          <CardBody>
            <Table head={[t("collegeOffice.colAge"), t("collegeOffice.colClaims"), t("collegeOffice.colReceivable")]}>
              {o.receivableAgeing.map((r) => (
                <tr key={r.bucket}>
                  <td className="py-2 pr-3">{t(`collegeOffice.ageing${r.bucket}`)}</td>
                  <td className="py-2 pr-3 tabular-nums">{r.claims}</td>
                  <td className="py-2 pr-3 tabular-nums">{money(r.receivablePaise, locale)}</td>
                </tr>
              ))}
            </Table>
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title={t("collegeOffice.incomeTitle")} description={t("collegeOffice.incomeIntro")} />
        <CardBody className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile label={t("collegeOffice.sheetFromFamilies")} value={money(o.incomeExpense.feesCollectedPaise, locale)} />
          <StatTile label={t("collegeOffice.sheetScholarships")} value={money(o.incomeExpense.scholarshipsDisbursedPaise, locale)} />
          <StatTile label={t("collegeOffice.sheetPurchases")} value={money(o.incomeExpense.purchasesPaise, locale)} />
          <StatTile label={t("collegeOffice.sheetSalaries")} value={money(o.incomeExpense.payrollGrossPaise, locale)} />
          <StatTile label={t("collegeOffice.sheetDepositsReceived")} value={money(o.incomeExpense.depositsReceivedPaise, locale)} hint={t("collegeOffice.depositsApart")} />
          <StatTile label={t("collegeOffice.sheetDepositsReturned")} value={money(o.incomeExpense.depositsReturnedPaise, locale)} />
          <StatTile label={t("collegeOffice.sheetUniversityCollected")} value={money(o.incomeExpense.universityCollectedPaise, locale)} hint={t("collegeOffice.universityApart")} />
          <StatTile label={t("collegeOffice.sheetUniversityPaidOn")} value={money(o.incomeExpense.universityPaidOnPaise, locale)} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<FileCsvIcon weight="duotone" className="size-5" />} title={t("collegeOffice.schedulesTitle")} description={t("collegeOffice.schedulesIntro")} />
        <CardBody className="flex flex-wrap gap-2">
          {reports.map((r) => (
            <Button key={r} asChild variant="secondary" size="sm">
              <a href={`/accounts/export/${r}`} download>
                {t(`collegeOffice.report_${r.replace("-", "_")}` as TranslationKey)}
              </a>
            </Button>
          ))}
        </CardBody>
      </Card>
    </div>
  );
}
