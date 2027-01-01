import type { Metadata } from "next";
import { COMMITTEE_STAFF_ROLES } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { sitsOnGrievances } from "@/lib/committee-members";
import { grievanceBench } from "@/lib/grievance-committee";
import { kindOf } from "@/lib/grievance-kinds";
import { getLocale, getT } from "@/lib/i18n/server";
import { todayKey } from "@/lib/dates";
import { schoolZone } from "@/lib/school-zone";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { ModuleOff } from "@/components/module-off";
import { IqacFlash, complaintWords, day, keyed } from "@/components/iqac/parts";
import { AppealLine, BenchForms, BenchLines, GrievanceSteps, questionLine } from "@/components/voice/grievance-steps";
import { benchGrievanceAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.benchTitle"), robots: { index: false, follow: false } };
}

/**
 * The students' complaints as the grievance committee works them (24 December 2026): a member of any staff role who sits
 * with a confirmed seat reads each that is not about them, asks the student, fixes a hearing and makes the report that
 * decides it (lib/grievance-committee.ts).
 */
export default async function GrievanceCommitteePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await requireRole(...COMMITTEE_STAFF_ROLES);
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const tt = keyed(t);
  const { ok, error } = await searchParams;
  const on = await isModuleOn(ctx.schoolId, "IQAC");
  // The office, the head and the quality cell reach this page by their post, and read here only what a seat opens.
  const sits = on && (await sitsOnGrievances(ctx));
  if (!on || !sits) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.benchTitle")} />
        {on ? <EmptyState title={t("iqac.benchNoSeat")} description={t("iqac.benchNoSeatBody")} /> : <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />}
      </div>
    );
  }
  const [bench, zone] = await Promise.all([grievanceBench(ctx), schoolZone(ctx.schoolId)]);
  const today = todayKey(zone);
  const back = "/iqac/grievances/committee";
  return (
    <div className="space-y-5">
      <PageHeader title={t("iqac.benchTitle")} description={t("iqac.benchIntro")} />
      <IqacFlash ok={ok} error={error} />
      {bench.items.length === 0 ? <EmptyState title={t("iqac.benchEmpty")} description={t("iqac.benchEmptyBody")} /> : null}
      {bench.items.map((x) => {
        const words = complaintWords(t, x);
        return (
          <Card key={x.id} data-testid={`bench-${x.id}`}>
            <CardHeader
              title={[tt("iqac.grievanceKind." + kindOf(x)), " · ", x.by].join("")}
              description={[day(x.filedOn!, locale), " · ", words.due(day(x.dueOn, locale))].join("")}
              action={
                <span className="flex flex-wrap gap-2">
                  {x.overdue ? <Badge tone="danger">{t("iqac.overdueBadge")}</Badge> : null}
                  <Badge tone={x.withdrawnOn ? "neutral" : x.status === "RESOLVED" || x.appeal?.compliedOn ? "ok" : x.status === "ESCALATED" ? "warn" : "neutral"}>{words.status}</Badge>
                </span>
              }
            />
            <CardBody className="space-y-3 text-sm">
              <p className="whitespace-pre-line">{x.text}</p>
              {x.fileId ? (
                <a className="text-accent-strong underline" href={`/api/files/${x.fileId}`} target="_blank" rel="noreferrer">
                  {t("iqac.view")}
                </a>
              ) : null}
              <GrievanceSteps t={t} locale={locale} back={back} g={x} takeBack={{ action: benchGrievanceAction, reason: true, fields: { action: "TAKE_BACK" } }} />
              <AppealLine t={t} locale={locale} g={x} />
              <BenchLines t={t} locale={locale} g={x} />
              {x.question ? <p className="font-medium">{questionLine(t, locale, x)}</p> : null}
              <BenchForms t={t} back={back} g={x} action={benchGrievanceAction} needed={bench.needed} today={today} />
            </CardBody>
          </Card>
        );
      })}
      {bench.older > 0 ? <p className="text-sm text-fg-muted">{t("iqac.benchOlder", { n: bench.older })}</p> : null}
    </div>
  );
}
