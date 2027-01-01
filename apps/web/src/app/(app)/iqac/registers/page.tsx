import type { Metadata } from "next";
import { activityYearQuerySchema, listPageQuerySchema } from "@edulink/contracts";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { listActivities, researchRegister } from "@/lib/iqac";
import { getLocale, getT } from "@/lib/i18n/server";
import { db } from "@/lib/db";
import { todayKey } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { ModuleOff } from "@/components/module-off";
import { DeskNav, IqacFlash } from "@/components/iqac/parts";
import { ActivityRegister, ResearchRegister } from "@/components/iqac/registers";
import { StaffWelfareCard } from "@/components/iqac/staff-welfare";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("iqac.registersTitle"), robots: { index: false, follow: false } };
}

/** The college's research and activity registers (module IQAC, 4 Oct 2026), the desk's to keep and the principal's to read. */
export default async function RegistersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; edit?: string; year?: string; activity?: string; welfare?: string; page?: string; list?: string }> }) {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const { ok, error, edit, year: asked, activity, welfare, page: askedPage, list: askedList } = await searchParams;
  const year = activityYearQuerySchema.safeParse({ year: asked || undefined }).data?.year;
  const pageIn = (page?: string) => listPageQuerySchema.safeParse({ page: page || undefined }).data?.page;
  const kind = await institutionKindOf(ctx.schoolId);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("iqac.registersTitle")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(kind)} />
      </div>
    );
  }
  const [research, activities, people, { timezone }] = await Promise.all([
    researchRegister(ctx, pageIn(askedPage), edit),
    listActivities(ctx, year, pageIn(askedList), activity),
    db.membership.findMany({ where: { schoolId: ctx.schoolId, role: { notIn: ["STUDENT", "ALUMNUS", "PARENT"] }, status: "ACTIVE", leftAt: null }, orderBy: { user: { name: "asc" } }, select: { id: true, role: true, user: { select: { name: true } } } }),
    db.school.findUniqueOrThrow({ where: { id: ctx.schoolId }, select: { timezone: true } }),
  ]);
  const back = "/iqac/registers";
  const place = { page: research.paging.page, year, list: activities.paging.page };
  const desk = ctx.role !== "PRINCIPAL";
  return (
    <div className="space-y-5">
      <PageHeader title={t("iqac.registersTitle")} description={t("iqac.researchIntro")} />
      <DeskNav t={t} here={back} />
      <IqacFlash ok={ok} error={error} />
      <ResearchRegister t={t} back={back} place={place} register={research} edit={edit} me={ctx.membershipId ?? ""} teachers={people.filter((p) => p.role === "FACULTY" || p.role === "HOD").map((p) => ({ id: p.id, name: p.user.name }))} canAdd={desk} locale={locale} today={todayKey(timezone)} />
      <ActivityRegister t={t} back={back} items={activities.items} canEdit={activities.canEdit} staff={people.map((p) => ({ id: p.id, name: p.user.name }))} agreements={activities.agreements} coursesNotCounted={activities.coursesNotCounted} trainingsNotCounted={activities.trainingsNotCounted} years={activities.years} year={year} place={place} paging={activities.paging} editing={activity} locale={locale} />
      {await StaffWelfareCard({ ctx, t, locale, back, asked: welfare })}
    </div>
  );
}
