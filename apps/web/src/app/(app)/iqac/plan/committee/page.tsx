import type { Metadata } from "next";
import Link from "next/link";
import { COMMITTEE_REPORT_HEADINGS, qualityPlanQuerySchema } from "@edulink/contracts";
import { PlanTabs, YearForm } from "@/components/iqac/quality-plan";
import { day, DeskNav } from "@/components/iqac/parts";
import { ModuleOff } from "@/components/module-off";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DateField, TextAreaField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { todayKey } from "@/lib/dates";
import { committeeReport, committeeYearOn, planWords } from "@/lib/development-committee";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { zoneOf } from "@/lib/quality-plan";
import { requireRole } from "@/lib/tenancy";
import { saveCommitteeReportAction } from "../actions";

const LINK = "inline-flex min-h-11 items-center text-accent-strong underline underline-offset-4";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("qualityPlan.committeeTitle"), robots: { index: false, follow: false } };
}

/** The Development Committee's report of a year to 30 June: its meetings as they were held, the plan, what the committee did under the Act's own tasks, and the day the report was sent (29 December 2026). */
export default async function CommitteeReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale, sp] = await Promise.all([getT(), getLocale(), searchParams]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("qualityPlan.committeeTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  const asked = qualityPlanQuerySchema.safeParse({ year: sp.year || undefined });
  const [d, zone] = await Promise.all([committeeReport(ctx, asked.success ? asked.data : {}), zoneOf(ctx.schoolId)]);
  const running = committeeYearOn(todayKey(zone));
  const years = [...new Set([...Array.from({ length: 6 }, (_, i) => running - i), d.year])].sort((a, b) => b - a);
  const short = d.meetings.length < d.leastMeetings;
  return (
    <div className="space-y-5">
      <PageHeader title={t("qualityPlan.committeeTitle")} description={t("qualityPlan.committeeIntro")} back={{ href: "/iqac", label: t("peerVisit.backIqac") }} />
      <DeskNav t={t} here="/iqac/plan" />
      <PlanTabs t={t} here="/iqac/plan/committee" />
      <Card data-testid="committee-facts">
        <CardHeader title={t("qualityPlan.committeePeriod", { from: day(d.from, locale), to: day(d.to, locale) })} />
        <CardBody className="space-y-3 text-sm">
          <YearForm t={t} action="/iqac/plan/committee" year={d.year} years={years.map((y) => ({ value: y, label: t("qualityPlan.yearTo", { year: y + 1 }) }))} label={t("qualityPlan.whichYear")} />
          <p>
            {d.asked === null ? t("qualityPlan.actNoState") : d.asked ? t("qualityPlan.actAsked", { least: d.leastMeetings }) : t("qualityPlan.actNotAsked")}{" "}
            <a className={LINK} href={d.source} target="_blank" rel="noreferrer noopener">{t("qualityPlan.actSource")}</a>
          </p>
          <div className="space-y-1">
            <h3 className="font-semibold text-fg">{t("qualityPlan.meetingsTitle")}</h3>
            <p className={short && d.asked ? "text-warn" : ""}>{d.asked ? t("qualityPlan.meetingsHeldOf", { held: d.meetings.length, least: d.leastMeetings }) : t("qualityPlan.meetingsHeld", { held: d.meetings.length })}</p>
            {d.meetings.length ? <p className="text-fg-muted">{d.meetings.map((m) => day(m, locale)).join("; ")}</p> : null}
            {d.committee ? null : <p className="text-fg-muted">{t("qualityPlan.committeeMissing")}</p>}
            {/* The committees' page is the office's and the principal's; the quality cell's own lists its own committee alone. */}
            {ctx.role === "IQAC" ? <p className="text-fg-muted">{t("qualityPlan.committeeKept")}</p> : <Link className={LINK} href="/admin/committees">{t("qualityPlan.toCommittees")}</Link>}
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-fg">{t("qualityPlan.planTitle")}</h3>
            <p>{d.plan ? planWords(d.plan, t, (k) => day(k, locale)) : t("qualityPlan.planNoneThen")}</p>
          </div>
        </CardBody>
      </Card>
      <Card data-testid="committee-report">
        <CardHeader title={t("qualityPlan.reportTitle")} description={t("qualityPlan.committeeReportBody")} />
        <CardBody className="space-y-4 text-sm">
          {d.sentOn ? <p><Badge tone="ok">{t("qualityPlan.sentOnLine", { date: day(d.sentOn, locale) })}</Badge></p> : null}
          {d.canWrite && !d.sentOn ? (
            <ActionForm key={d.version} action={saveCommitteeReportAction} className="space-y-4">
              <input type="hidden" name="year" value={d.year} />
              <input type="hidden" name="version" value={d.version} />
              {COMMITTEE_REPORT_HEADINGS.map((h) => <TextAreaField key={h} name={`text.${h}`} label={t(`qualityPlan.committeeHeading.${h}`)} rows={5} maxLength={6000} defaultValue={d.text[h]} />)}
              {d.over ? <DateField name="sentOn" label={t("qualityPlan.fieldSentOn")} hint={t("qualityPlan.fieldSentOnHint")} defaultValue="" /> : <p className="text-fg-muted">{t("qualityPlan.notOver", { date: day(d.to, locale) })}</p>}
              <Button type="submit" size="sm">{t("qualityPlan.saveReport")}</Button>
            </ActionForm>
          ) : (
            <>
              {COMMITTEE_REPORT_HEADINGS.map((h) => (
                <div key={h} className="space-y-1">
                  <h3 className="font-semibold text-fg">{t(`qualityPlan.committeeHeading.${h}`)}</h3>
                  <p className={d.text[h] ? "whitespace-pre-line break-words" : "text-fg-muted"}>{d.text[h] || t("qualityPlan.nothingWritten")}</p>
                </div>
              ))}
              {d.canWrite ? (
                <ActionForm key={d.version} action={saveCommitteeReportAction}>
                  <input type="hidden" name="year" value={d.year} />
                  <input type="hidden" name="version" value={d.version} />
                  {COMMITTEE_REPORT_HEADINGS.map((h) => <input key={h} type="hidden" name={`text.${h}`} value={d.text[h] ?? ""} />)}
                  <Button type="submit" size="sm" variant="secondary">{t("qualityPlan.takeSentOff")}</Button>
                </ActionForm>
              ) : null}
            </>
          )}
          <a className={LINK} href={`/api/v1/iqac/committee-report/export?year=${d.year}`}>{t("qualityPlan.print")}</a>
        </CardBody>
      </Card>
    </div>
  );
}
