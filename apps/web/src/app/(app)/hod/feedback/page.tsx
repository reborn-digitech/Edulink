import type { Metadata } from "next";
import { requireRole } from "@/lib/tenancy";
import { isModuleOn } from "@/lib/modules";
import { getLocale, getT } from "@/lib/i18n/server";
import { courseFeedback } from "@/lib/iqac-surveys";
import { PageHeader } from "@/components/ui/page-header";
import { ModuleOff } from "@/components/module-off";
import { CourseFeedbackList } from "@/components/iqac/survey-desk";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("surveyDesk.feedbackHead"), robots: { index: false, follow: false } };
}

/** The course feedback of the department's teachers and of the head's own courses, every term's (29 Dec 2026). */
export default async function CourseFeedbackPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await requireRole("HOD");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) return <ModuleOff page module="IQAC" t={t} college />;
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number((await searchParams).page)) || 1));
  return (
    <div className="space-y-5">
      <PageHeader title={t("surveyDesk.feedbackHead")} description={t("surveyDesk.feedbackHeadIntro")} />
      <CourseFeedbackList t={t} locale={locale} list={await courseFeedback(ctx, page)} base="/hod/feedback" page={page} head={true} />
    </div>
  );
}
