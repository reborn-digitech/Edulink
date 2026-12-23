import type { Metadata } from "next";
import Link from "next/link";
import { WalletIcon } from "@phosphor-icons/react/ssr";
import { isCollegeKind } from "@edulink/contracts";
import { requireParent } from "@/lib/tenancy";
import { listContexts } from "@/lib/session";
import { institutionKindOf } from "@/lib/modules";
import { AccessError } from "@/lib/access-error";
import { myLedger } from "@/lib/college-fees";
import { db } from "@/lib/db";
import { feeWays } from "@/lib/fees-payments";
import { getLocale, getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, StatTile } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { CLAIM_STATUS_KEY, SCHEME_KEY, Table, day, money } from "@/components/college-office/parts";
import { ChildSwitcher } from "../child-switcher";
import { FeeCredits } from "@/components/fee-credits";
import { FeeInstalments } from "@/components/fee-instalments";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("collegeOffice.childMoneyTitle"), robots: { index: false, follow: false } };
}

/**
 * A COLLEGE CHILD'S MONEY, FOR THE GUARDIAN (the integration builder, 4 Oct
 * 2026; the office builder built the door GET /api/v1/student/ledger?childId=
 * and left the web page): the year's ledger by term net of the scholarship,
 * and the claims behind it. A minor's guardian always reads it; an adult's only
 * while the student grants MONEY (myLedger → assertGuardianAccess). Read only;
 * paying is the fee module's own page (decision 0003).
 */
export default async function ParentMoneyPage({ searchParams }: { searchParams: Promise<{ child?: string }> }) {
  const session = await requireParent();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const { child } = await searchParams;
  const { children } = await listContexts(session.user.id);
  const kinds = await Promise.all(children.map(async (c) => ({ c, college: isCollegeKind((await institutionKindOf(c.schoolId)) ?? "SCHOOL") })));
  const atCollege = kinds.filter((k) => k.college).map((k) => k.c);
  const selected = atCollege.find((c) => c.studentMembershipId === child) ?? atCollege[0];
  if (!selected) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("collegeOffice.childMoneyTitle")} />
        <EmptyState title={t("collegeHub.parentMoneyNoChild")} description={t("collegeHub.parentMoneyNoChildBody")} action={<Button asChild size="sm" variant="secondary"><Link href="/parent/fees">{t("collegeHub.parentMoneyFees")}</Link></Button>} />
      </div>
    );
  }
  const switcher = atCollege.length > 1 ? <ChildSwitcher pupils={atCollege} selectedId={selected.studentMembershipId} basePath="/parent/money" /> : null;
  const l = await myLedger(session, selected.studentMembershipId).catch((error: unknown) => {
    if (error instanceof AccessError) return error;
    throw error;
  });
  if (l instanceof AccessError) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("collegeOffice.childMoneyTitle")} />
        {switcher}
        <EmptyState title={t("collegeHub.parentMoneyNotGranted")} description={l.key === "consent.refuseNotGranted" ? t("familyGaps.notSharedBody", { name: selected.name }) : t(l.key, l.vars)} action={<Button asChild size="sm" variant="secondary"><Link href="/parent">{t("collegeOffice.goHome")}</Link></Button>} />
      </div>
    );
  }
  const ways = await feeWays(await db.school.findUniqueOrThrow({ where: { id: selected.schoolId }, select: { id: true, feeUpiId: true, feeUpiPayee: true, feeBankNote: true } }));
  const fromHome = ways.online || ways.upi !== null;
  return (
    <div className="space-y-6">
      <PageHeader title={t("collegeOffice.childMoneyTitle")} description={l.year ? t("collegeOffice.childMoneyIntro", { name: selected.name, college: selected.schoolName, year: l.year.name }) : `${selected.name} · ${selected.schoolName}`} />
      {switcher}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={t("collegeOffice.colDemand")} value={money(l.totals.demandPaise, locale)} />
        <StatTile label={t("collegeOffice.colScholarship")} value={money(l.totals.scholarshipReceivablePaise, locale)} tone="accent" />
        <StatTile label={t("collegeOffice.colPaid")} value={money(l.totals.paidPaise, locale)} tone="ok" />
        <StatTile label={t("collegeOffice.colStillOwed")} value={money(l.totals.netDuePaise, locale)} tone={l.totals.netDuePaise > 0 ? "warn" : "neutral"} />
      </div>
      <Card>
        <CardHeader icon={<WalletIcon weight="duotone" className="size-5" />} title={t("collegeOffice.byTerm")} />
        <CardBody>
          {l.terms.length === 0 ? (
            <EmptyState title={t("collegeOffice.moneyEmpty")} description={t("collegeOffice.childMoneyEmptyBody", { name: selected.name })} action={<Button asChild size="sm" variant="secondary"><Link href="/parent">{t("collegeOffice.goHome")}</Link></Button>} />
          ) : (
            <>
              <FeeInstalments
                items={l.terms.map((x) => ({
                  id: x.demandId,
                  label: (
                    <>
                      {x.label}
                      <FeeCredits t={t} locale={locale} credits={x.credits} askedPaise={x.demandPaise} paidPaise={x.paidPaise} />
                    </>
                  ),
                  owedLabel: t("collegeOffice.colStillOwed"),
                  owed: money(x.netDuePaise, locale),
                  figures: [
                    { label: t("collegeOffice.colDue"), value: day(x.dueDateKey, locale) },
                    { label: t("collegeOffice.colDemand"), value: money(x.demandPaise, locale) },
                    { label: t("collegeOffice.colScholarship"), value: money(x.scholarshipReceivablePaise, locale) },
                    { label: t("collegeOffice.colPaid"), value: money(x.paidPaise, locale) },
                  ],
                }))}
              />
              <div className="hidden sm:block">
                <Table head={[t("collegeOffice.colTerm"), t("collegeOffice.colDue"), t("collegeOffice.colDemand"), t("collegeOffice.colScholarship"), t("collegeOffice.colPaid"), t("collegeOffice.colStillOwed")]} testId="parent-ledger">
                  {l.terms.map((x) => (
                    <tr key={x.demandId}>
                      <td className="py-2 pr-3">{x.label}<FeeCredits t={t} locale={locale} credits={x.credits} askedPaise={x.demandPaise} paidPaise={x.paidPaise} /></td>
                      <td className="py-2 pr-3">{day(x.dueDateKey, locale)}</td>
                      <td className="py-2 pr-3 tabular-nums">{money(x.demandPaise, locale)}</td>
                      <td className="py-2 pr-3 tabular-nums">{money(x.scholarshipReceivablePaise, locale)}</td>
                      <td className="py-2 pr-3 tabular-nums">{money(x.paidPaise, locale)}</td>
                      <td className="py-2 pr-3 font-medium tabular-nums">{money(x.netDuePaise, locale)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            </>
          )}
          {l.claims.length > 0 ? (
            <ul className="mt-4 space-y-1 text-sm">
              {l.claims.map((c) => (
                <li key={c.id}>
                  {t(SCHEME_KEY(c.scheme))}: {t(CLAIM_STATUS_KEY(c.status))}
                  {c.academicYear ? ` · ${c.academicYear}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-4 text-xs text-fg-muted">{t(fromHome ? "collegeOffice.moneyHowToPay" : "collegeOffice.moneyHowToPayCounter")}</p>
        </CardBody>
      </Card>
    </div>
  );
}
