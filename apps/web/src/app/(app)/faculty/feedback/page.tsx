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
  return { title: t("surveyDesk.feedbackOwn"), robots: { index: false, follow: false } };
}

/** A lecturer's own course feedback, every term's (29 Dec 2026). A head reads theirs with the department's, at /hod/feedback. */
export default async function CourseFeedbackPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const ctx = await requireRole("FACULTY");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) return <ModuleOff page module="IQAC" t={t} college />;
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number((await searchParams).page)) || 1));
  return (
    <div className="space-y-5">
      <PageHeader title={t("surveyDesk.feedbackOwn")} description={t("surveyDesk.feedbackOwnIntro")} />
      <CourseFeedbackList t={t} locale={locale} list={await courseFeedback(ctx, page)} base="/faculty/feedback" page={page} head={false} />
    </div>
  );
}
