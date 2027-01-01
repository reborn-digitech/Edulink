import type { ReactNode } from "react";
import { requireRole } from "@/lib/tenancy";
import { isCollegeKind } from "@/lib/institution";
import { isModuleOn } from "@/lib/modules";
import { db } from "@/lib/db";
import { getLocale, getT } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/page-header";
import { TabBar } from "@/components/ui/tabs";
import { ModuleOff } from "@/components/module-off";
import type { Translate } from "@/lib/i18n/dictionary";
import { Flash } from "./parts";

/**
 * The library desk's frame (module LIBRARY, 3 Oct 2026): the librarian, the
 * office and the head on /library and its pages. The librarian's home is
 * /library, so the session's gate already lets that role through every page
 * under it; the office and the head arrive from their own NAV entries.
 * Switched off, every desk page says so and draws nothing else.
 *
 * AT A COLLEGE (29 Dec 2026) the desk has two pages more, the accession
 * register and the stock beside the numbers asked of it, and its quality
 * coordinator reads the pages of figures, which name no borrower (`figures`).
 */
export async function deskContext(figures = false) {
  const ctx = await requireRole("LIBRARIAN", "ADMIN", "PRINCIPAL", ...(figures ? (["IQAC"] as const) : []));
  const [t, locale, on, school] = await Promise.all([getT(), getLocale(), isModuleOn(ctx.schoolId, "LIBRARY"), db.school.findUnique({ where: { id: ctx.schoolId }, select: { timezone: true, kind: true } })]);
  return { ctx, t, locale, on, canWrite: ctx.role === "LIBRARIAN" || ctx.role === "ADMIN", timeZone: school?.timezone ?? "Asia/Kolkata", viewer: viewerOf(ctx.role, school?.kind) };
}

export type DeskViewer = { college: boolean; figures: boolean };
export const viewerOf = (role: string, kind: string | null | undefined): DeskViewer => ({ college: isCollegeKind(kind ?? "SCHOOL"), figures: role === "IQAC" });

const TABS = [
  ["desk", "/library", "library.tabDesk"],
  ["catalogue", "/library/catalogue", "library.tabCatalogue"],
  ["overdue", "/library/overdue", "library.tabOverdue"],
  ["reservations", "/library/reservations", "library.tabReservations"],
  ["fines", "/library/fines", "library.tabFines"],
  ["stocktake", "/library/stocktake", "library.tabStockTake"],
  ["reports", "/library/reports", "library.tabReports"],
  // The reading-room register (risks batch 5A, 5 Oct 2026).
  ["readingRoom", "/library/reading-room", "readingRoom.tab"],
  // The e-resources: listed, added, corrected and opened at the desk (owner-batch-item9, 27 Oct 2026).
  ["eresources", "/library/e-resources", "collegeOffice.eResourcesTitle"],
  ["register", "/library/register", "library.registerTitle"],
  ["stock", "/library/stock", "library.stockTitle"],
  ["college", "/library/college", "library.tabYear"],
] as const;
type Tab = (typeof TABS)[number][0];
/** A college's own pages, and those the quality coordinator reads: none names who borrowed or who sat in the reading room. */
const COLLEGE_TABS: readonly Tab[] = ["register", "stock", "college"];
const FIGURE_TABS: readonly Tab[] = ["reports", "stocktake", "readingRoom", "eresources", ...COLLEGE_TABS];

export function DeskFrame({ viewer, t, on, current, title, description, ok, error, children, back }: { viewer: DeskViewer; t: Translate; on: boolean; current: Tab | null; title: string; description?: string; ok?: string; error?: string; children: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="space-y-5">
      <PageHeader title={title} description={on ? description : undefined} back={back} />
      {on ? (
        <>
          <TabBar wrap ariaLabel={t("library.deskNav")} current={current ?? ""} tabs={TABS.filter(([key]) => (viewer.college || !COLLEGE_TABS.includes(key)) && (!viewer.figures || FIGURE_TABS.includes(key))).map(([key, href, label]) => ({ key, href, label: t(label) }))} />
          <Flash ok={ok} error={error} />
          {children}
        </>
      ) : (
        <ModuleOff module="LIBRARY" t={t} />
      )}
    </div>
  );
}
