import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppraisalSheet } from "@/components/appraisal/sheet";
import { PageHeader } from "@/components/ui/page-header";
import { AccessError } from "@/lib/access-error";
import { oneAppraisalSheet } from "@/lib/appraisal-rounds";
import { getLocale, getT } from "@/lib/i18n/server";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf } from "@/lib/modules";
import { requireRole } from "@/lib/tenancy";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("appraisalRound.title"), robots: { index: false, follow: false } };
}

/** One person's appraisal, as the principal reads and settles it (26 Dec 2026). */
export default async function SheetPage({ params }: { params: Promise<{ sheetId: string }> }) {
  const ctx = await requireRole("PRINCIPAL");
  if (!isCollegeKind(await institutionKindOf(ctx.schoolId))) notFound();
  const [{ sheetId }, t, locale] = await Promise.all([params, getT(), getLocale()]);
  const v = await oneAppraisalSheet(ctx, sheetId).catch((error: unknown) => {
    if (error instanceof AccessError && error.code === "NOT_FOUND") notFound();
    throw error;
  });
  return (
    <div className="space-y-5">
      <PageHeader title={t("appraisalRound.title")} actions={<Link href="/principal/appraisals" className="text-sm text-accent-strong underline underline-offset-4">{t("appraisalRound.backToList")}</Link>} />
      <AppraisalSheet t={t} locale={locale} v={v} own={false} desk="REVIEWER" />
    </div>
  );
}
