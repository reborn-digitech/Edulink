import type { Metadata } from "next";
import { qualityPlanQuerySchema, type QualityPlan } from "@edulink/contracts";
import { ActionList, AuditForm, PlanTabs, QualityActionForm, ReviewedCard, YearForm } from "@/components/iqac/quality-plan";
import { day, DeskNav } from "@/components/iqac/parts";
import { ModuleOff } from "@/components/module-off";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextAreaField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import { todayKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { yearLabel } from "@/lib/iqac-filings";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { qualityPlan, zoneOf } from "@/lib/quality-plan";
import { requireRole } from "@/lib/tenancy";
import { removeDevelopmentPlanAction, saveDevelopmentPlanAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("qualityPlan.title"), robots: { index: false, follow: false } };
}

const span = (p: { year: number; toYear: number }) => (p.year === p.toYear ? yearLabel(p.year) : `${yearLabel(p.year)} – ${yearLabel(p.toYear)}`);
const FOLD = "min-h-11 cursor-pointer py-2.5 text-accent-strong";

/** The development plan with its goals, the quality cell's own targets, and what each audit and review found (29 December 2026). The office and the quality desk write, the principal reads. */
export default async function QualityPlanPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale, sp] = await Promise.all([getT(), getLocale(), searchParams]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("qualityPlan.title")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  const asked = qualityPlanQuerySchema.safeParse({ year: sp.year || undefined });
  const [d, today] = await Promise.all([qualityPlan(ctx, asked.success ? asked.data : {}), zoneOf(ctx.schoolId).then((z) => todayKey(z))]);
  const plan = d.plan;
  const list = { t, locale, lists: d, canWrite: d.canWrite, today };
  return (
    <div className="space-y-5">
      <PageHeader title={t("qualityPlan.title")} description={t("qualityPlan.intro")} back={{ href: "/iqac", label: t("peerVisit.backIqac") }} />
      <DeskNav t={t} here="/iqac/plan" />
      <PlanTabs t={t} here="/iqac/plan" />

      <Card data-testid="plan">
        <CardHeader title={plan ? t("qualityPlan.planOf", { years: span(plan) }) : t("qualityPlan.planTitle")} description={t("qualityPlan.planBody")} />
        <CardBody className="space-y-4 text-sm">
          {d.plans.length > 1 && plan ? <YearForm t={t} action="/iqac/plan" year={plan.year} years={d.plans.map((p) => ({ value: p.year, label: span(p) }))} label={t("qualityPlan.whichPlan")} /> : null}
          {plan ? (
            <>
              <p className={plan.approvedOn ? "text-fg-muted" : "text-warn"}>{plan.approvedOn ? t("qualityPlan.approvedOn", { date: day(plan.approvedOn, locale) }) : t("qualityPlan.notApproved")}</p>
              {plan.vision ? <div><h3 className="font-semibold text-fg">{t("qualityPlan.vision")}</h3><p className="whitespace-pre-line break-words">{plan.vision}</p></div> : null}
              {plan.mission ? <div><h3 className="font-semibold text-fg">{t("qualityPlan.mission")}</h3><p className="whitespace-pre-line break-words">{plan.mission}</p></div> : null}
              <h3 className="font-semibold text-fg">{t("qualityPlan.goals")}</h3>
              {plan.goals.length ? <ActionList {...list} items={plan.goals} planYears={plan} /> : <p className="text-fg-muted">{t("qualityPlan.goalsNone")}</p>}
            </>
          ) : (
            <p className="text-fg-muted">{t(asked.success && asked.data.year !== undefined && d.plans.length ? "qualityPlan.planNoneThen" : "qualityPlan.planNone")}</p>
          )}
          {d.canWrite && plan ? (
            <div className="space-y-1">
              <details>
                <summary className={FOLD}>{t("qualityPlan.addGoal")}</summary>
                <QualityActionForm key={plan.goals.length} t={t} lists={d} plan={plan} goal />
              </details>
              <details>
                <summary className={FOLD}>{t("qualityPlan.changePlan")}</summary>
                <PlanForm key={plan.version} t={t} d={d} plan={plan} />
              </details>
              {plan.goals.length ? null : (
                <ActionForm action={removeDevelopmentPlanAction}>
                  <input type="hidden" name="year" value={plan.year} />
                  <ConfirmSubmit size="sm" variant="ghost" confirm={t("qualityPlan.removeConfirm", { title: t("qualityPlan.planOf", { years: span(plan) }) })}>{t("qualityPlan.removePlan")}</ConfirmSubmit>
                </ActionForm>
              )}
            </div>
          ) : null}
          {d.canWrite ? (
            <details open={d.plans.length === 0}>
              <summary className={FOLD}>{t("qualityPlan.newPlan")}</summary>
              <PlanForm key={d.plans.length} t={t} d={d} />
            </details>
          ) : null}
        </CardBody>
      </Card>

      <Card data-testid="targets">
        <CardHeader title={t("qualityPlan.targetsTitle")} description={t("qualityPlan.targetsBody")} />
        <CardBody className="space-y-3 text-sm">
          {d.targets.length ? <ActionList {...list} items={d.targets} /> : <p className="text-fg-muted">{t("qualityPlan.targetsNone")}</p>}
          {d.canWrite ? (
            <details>
              <summary className={FOLD}>{t("qualityPlan.addTarget")}</summary>
              <QualityActionForm key={d.targets.length} t={t} lists={d} goal />
            </details>
          ) : null}
        </CardBody>
      </Card>

      <Card data-testid="reviews">
        <CardHeader title={t("qualityPlan.reviewsTitle")} description={t("qualityPlan.reviewsBody")} />
        <CardBody className="space-y-4 text-sm">
          {d.reviews.length ? d.reviews.map((r) => <ReviewedCard key={r.id} t={t} locale={locale} r={r} lists={d} canWrite={d.canWrite} today={today} />) : <p className="text-fg-muted">{t("qualityPlan.reviewsNone")}</p>}
          {d.loose.length ? (
            <div className="space-y-2" data-testid="loose">
              <h3 className="font-semibold text-fg">{t("qualityPlan.looseTitle")}</h3>
              <ActionList {...list} items={d.loose} />
            </div>
          ) : null}
          {d.canWrite ? (
            <details>
              <summary className={FOLD}>{t("qualityPlan.addAudit")}</summary>
              <AuditForm key={d.reviews.length} t={t} lists={d} />
            </details>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}

function PlanForm({ t, d, plan }: { t: Translate; d: QualityPlan; plan?: NonNullable<QualityPlan["plan"]> }) {
  const from = plan?.year ?? d.thisYear;
  const firsts = Array.from({ length: 16 }, (_, i) => d.thisYear + 5 - i);
  const lasts = plan ? Array.from({ length: 15 }, (_, i) => from + i) : Array.from({ length: 30 }, (_, i) => d.thisYear - 10 + i);
  return (
    <ActionForm action={saveDevelopmentPlanAction} className="grid items-start gap-4 sm:grid-cols-2">
      {plan ? (
        <><input type="hidden" name="year" value={plan.year} /><input type="hidden" name="version" value={plan.version} /></>
      ) : (
        <SelectField name="year" label={t("qualityPlan.fieldFirstYear")} defaultValue={String(from)}>
          {firsts.map((y) => <option key={y} value={y}>{yearLabel(y)}</option>)}
        </SelectField>
      )}
      <SelectField name="toYear" label={t("qualityPlan.fieldLastYear")} hint={t("qualityPlan.fieldLastYearHint")} defaultValue={String(plan?.toYear ?? from + 4)}>
        {lasts.map((y) => <option key={y} value={y}>{yearLabel(y)}</option>)}
      </SelectField>
      <TextAreaField name="vision" label={t("qualityPlan.vision")} rows={3} maxLength={2000} defaultValue={plan?.vision} className="sm:col-span-2" />
      <TextAreaField name="mission" label={t("qualityPlan.mission")} rows={4} maxLength={4000} defaultValue={plan?.mission} className="sm:col-span-2" />
      <DateField name="approvedOn" label={t("qualityPlan.fieldApproved")} hint={t("qualityPlan.fieldApprovedHint")} defaultValue={plan?.approvedOn ?? ""} />
      <div className="sm:col-span-2"><Button type="submit" size="sm">{t(plan ? "qualityPlan.save" : "qualityPlan.newPlan")}</Button></div>
    </ActionForm>
  );
}
