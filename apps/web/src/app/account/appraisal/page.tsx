import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppraisalSheet } from "@/components/appraisal/sheet";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/states";
import { myAppraisalSheets } from "@/lib/appraisal-rounds";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("appraisalRound.mineTitle"), robots: { index: false, follow: false } };
}

/** My own yearly appraisal at a college (26 Dec 2026): a teacher's, a head of department's and a librarian's, the newest year first. */
export default async function MyYearlyAppraisalPage() {
  const ctx = await requireRole("FACULTY", "HOD", "LIBRARIAN");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const [t, locale, { sheets }] = await Promise.all([getT(), getLocale(), myAppraisalSheets(ctx)]);
  return (
    <div className="space-y-8">
      <PageHeader title={t("appraisalRound.mineTitle")} description={t("appraisalRound.mineIntro")} />
      {sheets.length === 0 ? <EmptyState title={t("appraisalRound.mineNoneTitle")} description={t("appraisalRound.mineNoneBody")} /> : null}
      {sheets.map((v) => <AppraisalSheet key={v.id} t={t} locale={locale} v={v} own />)}
    </div>
  );
}
