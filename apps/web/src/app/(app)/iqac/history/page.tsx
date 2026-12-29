import type { Metadata } from "next";
import { requireRole } from "@/lib/tenancy";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { isCollegeKind } from "@/lib/institution";
import { getLocale, getT } from "@/lib/i18n/server";
import { accreditationHistory } from "@/lib/accreditation-history";
import { PageHeader } from "@/components/ui/page-header";
import { ModuleOff } from "@/components/module-off";
import { DeskNav } from "@/components/iqac/parts";
import { NaacNotice } from "@/components/iqac/naac-notice";
import { AccreditationHistoryView } from "@/components/iqac/accreditation-history";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("accreditationHistory.title"), robots: { index: false, follow: false } };
}

/** The accreditations the college has had, and what NAAC's notice says of the one in force (24 December 2026). */
export default async function AccreditationHistoryPage() {
  const ctx = await requireRole("IQAC", "ADMIN", "PRINCIPAL");
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  if (!(await isModuleOn(ctx.schoolId, "IQAC"))) {
    return (
      <div className="space-y-5">
        <PageHeader title={t("accreditationHistory.title")} />
        <ModuleOff module="IQAC" t={t} college={isCollegeKind(await institutionKindOf(ctx.schoolId))} />
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <PageHeader title={t("accreditationHistory.title")} description={t("accreditationHistory.intro")} back={{ href: "/iqac", label: t("peerVisit.backIqac") }} />
      <DeskNav t={t} here="/iqac/history" />
      <NaacNotice t={t} locale={locale} />
      <AccreditationHistoryView t={t} locale={locale} history={await accreditationHistory(ctx)} />
    </div>
  );
}
