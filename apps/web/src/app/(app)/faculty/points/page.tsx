import type { Metadata } from "next";
import Link from "next/link";
import { HandHeartIcon } from "@phosphor-icons/react/ssr";
import { ClaimsToDecide } from "@/components/academics/activity-points";
import { ModuleOff } from "@/components/module-off";
import { LINK } from "@/components/module-flash";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Pager } from "@/components/ui/pager";
import { EmptyState } from "@/components/ui/states";
import { pointClaims } from "@/lib/activity-points";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";
import { decidePointsAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("activityPoints.decideTitle") };
}

/** The claims for activity points sent to me, a teacher or a head (WELFARE-22): those that wait, or with `?show=decided` those I have decided. */
export default async function FacultyPointsPage({ searchParams }: { searchParams: Promise<{ show?: string; page?: string }> }) {
  const ctx = await requireRole("FACULTY", "HOD");
  const [t, locale, on, kind] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "ACADEMICS"), institutionKindOf(ctx.schoolId)]);
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={isCollegeKind(kind)} />;
  const params = await searchParams;
  const decided = params.show === "decided";
  const claims = await pointClaims(ctx, { status: decided ? "DECIDED" : "WAITING", page: Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1) });
  const from = (claims.page - 1) * claims.pageSize + 1;
  const to = from + claims.items.length - 1;
  const pages = Math.max(1, Math.ceil(claims.total / claims.pageSize));
  return (
    <div className="space-y-6">
      <PageHeader title={t("activityPoints.decideTitle")} description={t("activityPoints.decideIntro")} />
      <Card>
        <CardHeader icon={<HandHeartIcon weight="duotone" className="size-5" />} title={t(decided ? "activityPoints.decidedTitle" : "activityPoints.waitTitle")} action={<Link className={LINK} href={decided ? "/faculty/points" : "/faculty/points?show=decided"}>{t(decided ? "activityPoints.showWaiting" : "activityPoints.showDecided")}</Link>} />
        <CardBody className="space-y-4">
          {claims.items.length === 0 ? <EmptyState className="border-0 bg-transparent py-4" title={t(decided ? "activityPoints.decidedNone" : "activityPoints.waitNone")} description={t(decided ? "activityPoints.decidedNoneBody" : "activityPoints.waitNoneBody")} /> : <ClaimsToDecide t={t} locale={locale} claims={claims.items} action={decidePointsAction} />}
          <Pager page={claims.page} pages={pages} from={from} to={to} total={claims.total} hrefFor={(n) => `/faculty/points?${new URLSearchParams({ ...(decided ? { show: "decided" } : {}), page: String(n) })}`} labels={{ previous: t("people.previous"), next: t("people.next"), range: t("people.showingRange", { from, to, total: claims.total }), pageOf: t("people.pageOf", { page: claims.page, pages }) }} />
        </CardBody>
      </Card>
    </div>
  );
}
