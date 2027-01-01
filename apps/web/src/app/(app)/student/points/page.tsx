import type { Metadata } from "next";
import { HandHeartIcon, PlusIcon } from "@phosphor-icons/react/ssr";
import { ACTIVITY_POINT_KINDS, ACTIVITY_POINTS_MOST, type ActivityPointView, type MyActivityPoints } from "@edulink/contracts";
import { ClaimFacts, kindWord } from "@/components/academics/activity-points";
import { ModuleOff } from "@/components/module-off";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { DateField, SelectField, TextField } from "@/components/ui/field";
import { FileField } from "@/components/ui/file-field";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { zoneOf } from "@/lib/academics";
import { myPoints } from "@/lib/activity-points";
import { todayKey } from "@/lib/dates";
import type { Translate } from "@/lib/i18n/dictionary";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";
import { claimPointsAction, withdrawPointsAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("activityPoints.title") };
}

/** A student's activity points of the technical council (WELFARE-22): the total beside what is asked, a claim with its proof, and what became of each. */
export default async function StudentPointsPage() {
  const ctx = await requireRole("STUDENT");
  const [t, locale, on, kind] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "ACADEMICS"), institutionKindOf(ctx.schoolId)]);
  if (!on) return <ModuleOff page module="ACADEMICS" t={t} college={isCollegeKind(kind)} />;
  const [p, zone] = await Promise.all([myPoints(ctx), zoneOf(ctx.schoolId ?? "")]);
  if (!p.applies) {
    return (
      <div className="space-y-6">
        <PageHeader title={t("activityPoints.title")} back={{ href: "/student/academics", label: t("academics.studentTitle") }} />
        <EmptyState title={t("activityPoints.notAskedTitle")} description={t("activityPoints.notAskedBody")} />
      </div>
    );
  }
  const today = todayKey(zone);
  return (
    <div className="space-y-6">
      <PageHeader title={t("activityPoints.title")} description={t("activityPoints.intro")} back={{ href: "/student/academics", label: t("academics.studentTitle") }} />
      <Card>
        <CardHeader icon={<HandHeartIcon weight="duotone" className="size-5" />} title={p.target === null ? t("activityPoints.total", { n: p.total }) : t("activityPoints.totalOf", { n: p.total, asked: p.target })} description={standing(t, p)} />
        <CardBody>
          {p.items.length === 0 ? (
            <EmptyState className="border-0 bg-transparent py-4" title={t("activityPoints.none")} description={t("activityPoints.noneBody")} />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {p.items.map((x) => (
                <li key={`${x.id} ${x.status}`} className="space-y-3 py-3">
                  <ClaimFacts t={t} locale={locale} claim={x} />
                  {x.status === "CLAIMED" ? (
                    <ActionForm action={withdrawPointsAction}>
                      <input type="hidden" name="id" value={x.id} />
                      <ConfirmSubmit size="sm" variant="ghost" confirm={t("activityPoints.withdrawAsk", { title: x.title })} aria-label={t("activityPoints.withdrawOf", { title: x.title })}>{t("activityPoints.withdraw")}</ConfirmSubmit>
                    </ActionForm>
                  ) : null}
                  {x.status === "REFUSED" || x.status === "WITHDRAWN" ? (
                    <details>
                      <summary className="cursor-pointer font-medium text-accent-strong">{t("activityPoints.again")}</summary>
                      <div className="pt-3"><ClaimForm t={t} points={p} today={today} was={x} /></div>
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader icon={<PlusIcon weight="bold" className="size-5" />} title={t("activityPoints.claimTitle")} description={t("activityPoints.claimBody", { most: ACTIVITY_POINTS_MOST, from: p.hours!.from, to: p.hours!.to })} />
        <CardBody>
          <ClaimForm t={t} points={p} today={today} />
        </CardBody>
      </Card>
    </div>
  );
}

/** What is still to go; why no figure is asked where there is none. */
function standing(t: Translate, p: MyActivityPoints): string {
  const waiting = p.waiting ? ` ${t(p.waiting === 1 ? "activityPoints.waitingNOne" : "activityPoints.waitingN", { n: p.waiting })}` : "";
  if (!p.entrySaid) return t("activityPoints.entryNotSaid") + waiting;
  if (p.target === null) return t("activityPoints.noTarget") + waiting;
  const short = p.target - p.total;
  return t(short > 0 ? "activityPoints.toGo" : "activityPoints.reached", { n: short }) + waiting;
}

function ClaimForm({ t, points, today, was }: { t: Translate; points: MyActivityPoints; today: string; was?: ActivityPointView }) {
  const named = was ? (points.teachers.some((x) => x.membershipId === was.teacherMembershipId) ? was.teacherMembershipId! : "") : (points.teachers.find((x) => x.mentor)?.membershipId ?? "");
  return (
    <ActionForm action={claimPointsAction} className="grid gap-3 sm:grid-cols-2">
      {was ? <input type="hidden" name="id" value={was.id} /> : null}
      <SelectField label={t("activityPoints.fieldKind")} name="kind" required defaultValue={was?.kind ?? ACTIVITY_POINT_KINDS[0]}>
        {ACTIVITY_POINT_KINDS.map((k) => <option key={k} value={k}>{kindWord(t, k)}</option>)}
      </SelectField>
      <TextField label={t("activityPoints.fieldTitle")} name="title" required minLength={3} maxLength={160} defaultValue={was?.title ?? ""} hint={t("activityPoints.fieldTitleHint")} />
      <DateField label={t("activityPoints.fieldDay")} name="onDay" required max={today} defaultValue={was?.onDay ?? ""} />
      <TextField label={t("activityPoints.fieldHours")} name="hours" type="number" min={1} max={400} defaultValue={was?.hours ?? ""} />
      <TextField label={t("activityPoints.fieldAsked")} name="asked" type="number" required min={1} max={ACTIVITY_POINTS_MOST} defaultValue={was?.asked ?? ""} />
      <SelectField label={t("activityPoints.fieldTeacher")} name="teacherMembershipId" defaultValue={named}>
        <option value="">{t("activityPoints.office")}</option>
        {points.teachers.map((x) => <option key={x.membershipId} value={x.membershipId}>{x.mentor ? t("activityPoints.mentorName", { name: x.name }) : x.name}</option>)}
      </SelectField>
      <FileField label={t(was?.hasProof ? "activityPoints.fieldProofNew" : "activityPoints.fieldProof")} name="proof" accept="image/*,application/pdf" hint={t("activityPoints.fieldProofHint")} className="sm:col-span-2" />
      <div>
        <Button type="submit">{t(was ? "activityPoints.sendAgain" : "activityPoints.send")}</Button>
      </div>
    </ActionForm>
  );
}
