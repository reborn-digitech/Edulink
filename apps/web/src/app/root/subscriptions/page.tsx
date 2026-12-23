import Link from "next/link";
import { BuildingsIcon, StarIcon, WarningIcon } from "@phosphor-icons/react/ssr";
import { isCollegeKind, subscriptionsQuerySchema } from "@edulink/contracts";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { DataToolbar } from "@/components/ui/data-toolbar";
import { requireSuperuser } from "@/lib/tenancy";
import { getT } from "@/lib/i18n/server";
import { listSubscriptions, plansOpenForSchools, readOfferAnswer } from "@/lib/school-terms";
import { notCountedLine, offerLines, partCell, stateLabel, stateTone } from "@/lib/terms-sentences";
import { consoleFmt } from "./fmt";
import { SubscriptionsHeader } from "./header";
import { SchoolsTable, type SchoolRow } from "./schools-table";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("subs.meta"), robots: { index: false, follow: false } };
}

/**
 * THE SCHOOLS TAB (/root/subscriptions; decision 0010, the brief's §2.1, phase 5): every school not removed with what it pays
 * a student a year for its Shalaghar subscription, who may enroll there (decision 0012), its renewal and its state, narrowed
 * by filters kept in the address. Above it, the sentence the operator must read where the act is made (C2): schools with no
 * terms set pay what was agreed before. And our offer for all schools, with the year billed at today's prices, last count,
 * and what that leaves out. The words are the server's (src/lib/terms-sentences.ts).
 */
export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getT();
  const f = await consoleFmt();
  const session = await requireSuperuser();
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  const parsed = subscriptionsQuerySchema.safeParse({ q: one("q") || undefined, terms: one("terms"), renewal: one("renewal") });
  const query = parsed.success ? parsed.data : {};

  const [list, offer] = await Promise.all([listSubscriptions(session, query), readOfferAnswer(session)]);

  // Who may enroll at each school listed (decision 0012, decision 6).
  const plans = await plansOpenForSchools(session, list.rows.map((r) => r.schoolId));
  const rows: SchoolRow[] = list.rows.map((r) => ({
    id: r.schoolId,
    name: r.name,
    college: isCollegeKind(r.kind),
    termsSet: r.termsSet,
    pays: r.termsSet ? (r.subscriptionFigure ? partCell(f, r.subscriptionFigure) : t("operatorCollege.noTierChosen")) : null,
    renews: r.renewsOn ? f.day(r.renewsOn) : null,
    state: stateLabel(f, r),
    tone: stateTone(r.state),
    plans: plans.get(r.schoolId) ?? { students: false, teachers: false },
  }));
  const notSet = offer.groups.notSet;
  const notCounted = notCountedLine(f, offer.totals);

  return (
    <div className="space-y-5" data-testid="subscriptions-schools">
      <SubscriptionsHeader current="schools" />

      {notSet > 0 && (
        <p className="flex flex-wrap items-center gap-2 rounded-[var(--radius-md)] border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-fg">
          <WarningIcon weight="bold" className="size-4 shrink-0 text-warn" />
          <span>{notSet === 1 ? t("subs.notSetOne") : t("subs.notSetMany", { count: notSet })}</span>
          <Link href="/root/subscriptions?terms=notset" className="font-semibold text-accent-strong hover:underline">
            {t("subs.showThem")}
          </Link>
        </p>
      )}

      <Card>
        <CardBody className="space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{t("subs.forAllSchools")}</p>
              {offerLines(f, offer.offer).map((line, i) => (
                <p key={line} className="flex items-center gap-1.5 text-fg">
                  {i === 0 && <BuildingsIcon weight="duotone" className="size-4 shrink-0 text-fg-muted" />}
                  {i === 1 && <StarIcon weight="duotone" className="size-4 shrink-0 text-fg-muted" />}
                  {line}
                </p>
              ))}
            </div>
            <Button asChild size="sm" variant="secondary">
              <Link href="/root/subscriptions/prices">{t("subs.change")}</Link>
            </Button>
          </div>
          <p className="text-sm text-fg">{t("subs.totals", { amount: f.money(offer.totals.billedYearPaise) })}</p>
          {notCounted && <p className="text-xs text-fg-muted">{notCounted}</p>}
          <details className="text-xs text-fg-muted">
            <summary className="tap inline-flex cursor-pointer items-center font-semibold text-accent-strong">{t("subs.why")}</summary>
            <p className="mt-1 leading-relaxed">{t("subs.whyBody")}</p>
          </details>
        </CardBody>
      </Card>

      <DataToolbar
        search={{ value: query.q ?? "", placeholder: t("subs.search"), label: t("subs.search") }}
        facets={[
          {
            showLabel: true, key: "terms",
            label: t("subs.filterTerms"),
            value: query.terms ?? "all",
            defaultValue: "all",
            options: [{ value: "all", label: t("subs.optAll") }, { value: "ours", label: t("subs.optOurs") }, { value: "own", label: t("subs.optOwn") }, { value: "notset", label: t("subs.optNotSet") }],
          },
          { showLabel: true, key: "renewal", label: t("subs.filterRenewal"), value: query.renewal ?? "any", defaultValue: "any", options: [{ value: "any", label: t("subs.optAny") }, { value: "30", label: t("subs.opt30") }, { value: "passed", label: t("subs.optPassed") }] },
        ]}
        labels={{ clearAll: t("common.clearAll"), clearSearch: t("common.clearSearch"), activeFilters: t("common.activeFilters") }}
        resultCount={rows.length}
      />

      {rows.length === 0 ? <p className="text-sm text-fg-muted">{t("subs.noSchools")}</p> : <SchoolsTable rows={rows} />}
    </div>
  );
}
