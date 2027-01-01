import { PageHeader } from "@/components/ui/page-header";
import { TabBar } from "@/components/ui/tabs";
import { ModuleFlash } from "@/components/module-flash";
import { requireRole } from "@/lib/tenancy";
import { isCollegeKind } from "@/lib/institution";
import { institutionKindOf, isModuleOn } from "@/lib/modules";
import { schoolZone } from "@/lib/school-zone";
import { getLocale, getT } from "@/lib/i18n/server";
import type { Translate, TranslationKey } from "@/lib/i18n/dictionary";

/**
 * The payroll pages' common top. The office runs payroll — the admin, and at a
 * college its accounts desk, which the doors and payroll.ts's `keeps()` name
 * (A3-inventory-2) — the head reads the summary and the runs (their slips only
 * once a run is shared), so the head's tabs are the overview alone and every
 * other page asks for the office.
 */
export async function payrollGate(adminOnly = false) {
  const ctx = adminOnly ? await requireRole("ADMIN", "ACCOUNTS") : await requireRole("ADMIN", "PRINCIPAL", "ACCOUNTS");
  const [t, locale, on, kind, zone] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "PAYROLL"), institutionKindOf(ctx.schoolId), schoolZone(ctx.schoolId)]);
  return { ctx, t, locale, on, zone, college: isCollegeKind(kind ?? "SCHOOL"), canEdit: ctx.role === "ADMIN" || ctx.role === "ACCOUNTS" };
}

/** The post a pay line stands under where the person has no department; a school's head is the principal of a college. */
export const payPostKey = (department: string, college: boolean) => (college && department === "PRINCIPAL" ? "iqac.designation.PRINCIPAL" : `payroll.dept${department}`) as TranslationKey;

const TABS: { key: string; href: string; labelKey: TranslationKey; admin: boolean }[] = [
  { key: "overview", href: "/admin/payroll", labelKey: "payroll.tabOverview", admin: false },
  { key: "salaries", href: "/admin/payroll/salaries", labelKey: "payroll.tabSalaries", admin: true },
  { key: "structures", href: "/admin/payroll/structures", labelKey: "payroll.tabStructures", admin: true },
  { key: "advances", href: "/admin/payroll/advances", labelKey: "payroll.tabAdvances", admin: true },
  { key: "settings", href: "/admin/payroll/settings", labelKey: "payroll.tabSettings", admin: true },
];

export function PayrollTop({ t, current, params, admin, title, description }: { t: Translate; current: string; params: Record<string, string | string[] | undefined>; admin: boolean; title?: string; description?: string }) {
  return (
    <>
      <PageHeader title={title ?? t("payroll.title")} description={description ?? t("payroll.intro")} />
      <TabBar ariaLabel={t("payroll.title")} current={current} tabs={TABS.filter((tab) => admin || !tab.admin).map((tab) => ({ key: tab.key, href: tab.href, label: t(tab.labelKey) }))} />
      <ModuleFlash t={t} params={params} />
    </>
  );
}

/** "September 2026" in the reader's language. */
export function monthName(month: string, locale: string, short = false): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat(locale === "en" ? "en-IN" : `${locale}-IN`, { month: short ? "short" : "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}
